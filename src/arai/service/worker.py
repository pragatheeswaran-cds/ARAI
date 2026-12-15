"""The single scoring worker and startup reconciliation (final-spec components 11 and 14)."""
from __future__ import annotations

import logging
import shutil
import threading
import time
import uuid

from arai import bundles
from arai.service import datasets, ingest, memo, results, scoring, views
from arai.service.config import ServiceConfig
from arai.service.store import Cancelled, Store

log = logging.getLogger("arai.worker")


STALE_UPLOAD_SECONDS = 3600


def reconcile(config: ServiceConfig, store: Store) -> dict:
    """Bring the database back into agreement with what happened, after a stop or a crash, and load offline files.

    - a run this worker still holds as running belonged to its own earlier process, which died: it becomes
      interrupted. It has no results, because results are written in the transaction that marks success;
    - published experiment reports and the truth export are loaded into the database;
    - earlier succeeded runs whose results exist only as files are imported once; if the files are gone the run
      is marked failed instead of pointing at nothing.
    No file or directory of a run is ever deleted here. Notes, bindings and earlier results are never touched.
    """
    interrupted = store.interrupt_running(config.worker_id)
    experiments = ingest.sync_published(config, store)
    legacy = ingest.import_legacy_runs(config, store)
    incoming, stale = datasets.datasets_root(config.artifact_root), 0
    if incoming.is_dir():
        for path in incoming.glob(".incoming-*"):               # an abandoned upload; a fresh one may still be in flight
            if time.time() - path.stat().st_mtime > STALE_UPLOAD_SECONDS:
                shutil.rmtree(path, ignore_errors=True)
                stale += 1
    for run_id in interrupted:
        log.warning("run=%s was running when the worker last stopped; marked interrupted", run_id)
    log.info("reconciled: interrupted=%d experiments=%d imported=%d output_missing=%d stale_uploads_removed=%d", len(interrupted),
             len(experiments), len(legacy["imported"]), len(legacy["output_missing"]), stale)
    return {"interrupted": interrupted, "experiments": experiments, **legacy}


def process_one(config: ServiceConfig, store: Store, hook=None) -> str | None:
    """Claim and process one queued run. Returns its id, or None if the queue was empty.

    `hook(stage)` is called at each stage; tests use it to simulate a crash.
    """
    run = store.claim_next_run(config.worker_id)
    if run is None:
        return None
    run_id, started = run["id"], time.time()
    log.info("run=%s claimed: dataset=%s model=%s worker=%s", run_id, run["dataset_id"], run["model_id"], config.worker_id)
    reached = {"name": None}

    def stage(name: str, progress: float) -> None:
        if name != reached["name"]:                              # a stage may report progress more than once
            reached["name"] = name
            log.info("run=%s stage=%s elapsed=%.1fs", run_id, name, time.time() - started)
        store.update_stage(run_id, name, progress)
        store.heartbeat(config.worker_id)
        if hook:
            hook(name)

    try:
        stage("validate", 0.05)
        bundle = bundles.load_bundle(run["model_id"], config.artifact_root)        # the bound bundle, verified again
        tables, manifest = datasets.load(config.artifact_root, store.get_dataset(run["dataset_id"]))
        output = scoring.score_snapshot(tables, manifest, bundle, on_stage=stage)
        stage("publish", 0.9)
        counts = results.counts(output.summary)
        if not store.finish_run(run_id, config.worker_id, dict(output.summary, run_id=run_id), counts, results.tables(output)):
            log.warning("run=%s was no longer owned by this worker; nothing was published", run_id)
        else:
            log.info("run=%s stage=done duration=%.1fs eligible=%d selected=%d model=%s", run_id, time.time() - started,
                     counts["eligible_count"], counts["selected_count"], run["model_id"])
            keep_refunds(store, run_id)                                # so the list of runs never adds them up in a request
            keep_comparison(store, run_id)                             # nor reads the result rows to compare review sets
            write_memos(config, store, run_id)                         # after success: the results are served while memos arrive
    except Cancelled:
        store.cancel_run(run_id, config.worker_id)
        log.info("run=%s cancelled at stage=%s elapsed=%.1fs", run_id, reached["name"], time.time() - started)
    except Exception as error:                                   # any failure fails the run, never the worker
        request_id = uuid.uuid4().hex
        code = "model_invalid" if isinstance(error, bundles.BundleError) else "scoring_failed"
        message = ("The bound model bundle failed verification." if code == "model_invalid"
                   else "Scoring failed before results were published. No partial result was kept.")
        store.fail_run(run_id, code, message, request_id)
        log.exception("run=%s failed at stage=%s elapsed=%.1fs error_code=%s request_id=%s", run_id, reached["name"],
                      time.time() - started, code, request_id)
    return run_id


def keep_refunds(store: Store, run_id: str) -> bool:
    """Add up one succeeded run's refund totals and keep them with the run. Nothing here can fail the run or the worker."""
    started = time.time()
    try:
        store.save_run_refunds(run_id)
    except Exception:                                                # the API adds them up itself for a run that has none kept
        log.exception("run=%s refund totals could not be kept", run_id)
        return False
    log.info("run=%s refund totals kept: elapsed=%.1fs", run_id, time.time() - started)
    return True


def backfill_refunds(store: Store) -> bool:
    """Keep the refund totals of one earlier run that has none (scored before schema version 17). True if there was one
    and it worked: the caller then looks at the queue again before the next, so a queued run never waits for more than one."""
    waiting = store.runs_without_refunds(1)
    return bool(waiting) and keep_refunds(store, waiting[0])


def keep_comparison(store: Store, run_id: str) -> bool:
    """Work out one succeeded run's review set against the previous snapshot's and keep it with the run. Nothing here can
    fail the run or the worker."""
    started = time.time()
    try:
        run = store.get_run(run_id)
        views.review_set_comparison(store, dict(run, comparison=None), views.previous_snapshot(store, run))
    except Exception:                                                # the API works it out itself for a run that has none kept
        log.exception("run=%s comparison with the previous snapshot could not be kept", run_id)
        return False
    log.info("run=%s comparison with the previous snapshot kept: elapsed=%.1fs", run_id, time.time() - started)
    return True


def backfill_comparison(store: Store) -> bool:
    """Keep the comparison of one earlier run that has none (scored before schema version 18). True if there was one and
    it worked, as backfill_refunds."""
    waiting = store.runs_without_comparison(1)
    return bool(waiting) and keep_comparison(store, waiting[0])


def write_memos(config: ServiceConfig, store: Store, run_id: str) -> dict | None:
    """Draft the investigation memos of a succeeded run from each case as the API serves it. Nothing here can fail the run."""
    try:
        run = store.get_run(run_id)
        case_of = lambda customer_id: views.case_body(store, run, store.run_customer(run_id, customer_id, run["world_id"], run["dataset_id"]),
                                                      lambda r: r)
        return memo.write_memos(config, store, run_id, case_of)
    except Exception:                                                # the run has succeeded; memos are a draft on top
        log.exception("run=%s memos could not be drafted", run_id)
        return None


def run_forever(config: ServiceConfig, store: Store, stop: threading.Event | None = None) -> None:
    """Process the queue until told to stop. A database or filesystem hiccup is logged and retried, never fatal."""
    stop = stop or threading.Event()
    failures = 0
    log.info("worker started: id=%s poll_seconds=%.1f", config.worker_id, config.poll_seconds)
    while not stop.is_set():
        try:
            store.heartbeat(config.worker_id)
            idle = process_one(config, store) is None
            failures = 0
        except Exception:                                        # e.g. the database is briefly unreachable
            failures += 1
            log.exception("worker loop error (%d in a row); retrying", failures)
            stop.wait(min(30.0, config.poll_seconds * 2 ** min(failures, 4)))
            continue
        if idle:
            try:
                more = backfill_refunds(store) or backfill_comparison(store)   # one earlier run at a time, only when the queue is empty
            except Exception:
                log.exception("what is kept with earlier runs could not be looked up")
                more = False
            if not more:
                stop.wait(config.poll_seconds)
    log.info("worker stopped: id=%s", config.worker_id)


def start_thread(config: ServiceConfig, store: Store) -> tuple:
    """Run the worker inside the serving process (local profile). Returns (thread, stop event)."""
    stop = threading.Event()
    thread = threading.Thread(target=run_forever, args=(config, store, stop), name="arai-worker", daemon=True)
    thread.start()
    return thread, stop
