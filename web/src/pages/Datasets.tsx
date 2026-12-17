import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, allPages, api, newKey, type Dataset, type Run } from "../api";
import { useSession, useWorkspace } from "../App";
import { Badge, ErrorBox, Info, LoadState, Meter, PageTitle, Panel, ist, label, number, plural, shortId, useLoad, useModelDetail } from "../components/ui";
import { STEPPER, seconds, snapshotDate, stepper } from "../derive";
import "../styles/datasets.css";

const TABLES = ["customer_master", "sku_master", "reason_code", "sales_order", "sales_order_line", "return_order", "return_order_line"];
/** The eight files of a dataset: the manifest and the seven operational tables. */
export const REQUIRED = ["manifest.json", ...TABLES.map((name) => name + ".csv")];
const FLOW = [
  { name: "Upload", id: "datasets-upload" },
  { name: "Score", id: "datasets-score" },
  { name: "View results", id: "datasets-results" },
] as const;

/** Where the flow stands, from what exists and not from what was clicked: 0 (Upload) with nothing registered; 1 (Score)
 *  while a run is waiting or being scored, while any registered dataset has no run yet (a dataset just registered is the
 *  next thing to score, whatever older datasets were scored), or while nothing has succeeded; 2 (View results) once
 *  every registered dataset has a run and one has succeeded. */
export function flowStage(datasets: Pick<Dataset, "dataset_id">[], runs: Pick<Run, "status" | "dataset_id">[]): 0 | 1 | 2 {
  if (runs.some((run) => run.status === "queued" || run.status === "running")) return 1;
  if (datasets.some((dataset) => !runs.some((run) => run.dataset_id === dataset.dataset_id))) return 1;
  if (runs.some((run) => run.status === "succeeded")) return 2;
  return datasets.length > 0 || runs.length > 0 ? 1 : 0;
}

/** What each file must contain: the columns of final-spec/contracts/data-schema.yaml (spec 1.2) and the required fields of
 *  manifest.schema.json. The server validates against those files; this list is their copy for the reader, so a change of
 *  the contract is a change here. A column in `optional` may be left out; any other column not listed is refused. */
export const CONTRACT: { file: string; holds: string; columns: string[]; optional?: string[] }[] = [
  { file: "manifest.json", holds: "what the other seven files are", columns: ["schema_version", "world_id", "cutoff", "history_start", "timezone", "currency", "purpose", "files (filename, sha256 and row_count of each table)"] },
  { file: "customer_master.csv", holds: "one row per account", columns: ["customer_id", "signup_date", "account_status", "loyalty_tier", "marketing_channel"], optional: ["region", "email", "phone"] },
  { file: "sku_master.csv", holds: "one row per sellable SKU", columns: ["sku", "style_id", "brand", "category", "size", "colour", "colour_id", "unit_price", "price_band", "return_window_days", "is_occasion_wear", "launch_date", "active_flag"] },
  { file: "reason_code.csv", holds: "the return reason codebook", columns: ["reason_code", "description", "claim_class", "intent_class", "fault_attribution", "requires_item_return", "is_high_risk"] },
  { file: "sales_order.csv", holds: "one row per order", columns: ["order_id", "customer_id", "order_date", "channel", "address_id", "device_id", "payment_id", "currency", "order_subtotal", "order_shipping", "order_total"] },
  { file: "sales_order_line.csv", holds: "one row per ordered SKU line", columns: ["order_id", "order_line_no", "sku", "quantity", "unit_price", "line_discount", "line_total", "return_window_days", "line_status", "shipped_date", "delivered_date"] },
  { file: "return_order.csv", holds: "one row per return submission", columns: ["return_order_id", "customer_id", "return_created_at", "return_channel", "refund_method", "refund_total", "available_at"] },
  { file: "return_order_line.csv", holds: "one row per requested return of a sale line", columns: ["return_order_id", "return_line_no", "order_id", "order_line_no", "sku", "quantity_returned", "reason_code", "requested_at", "available_at", "line_status", "refund_amount", "return_received_flag", "reason_text", "disposition"] },
];

type Detail = NonNullable<ApiError["body"]>["details"][number];
const ROW_NOUN: Record<string, [string, string?]> = {
  customer_master: ["customer"], sku_master: ["SKU"], reason_code: ["reason code"], sales_order: ["order"], sales_order_line: ["order line"],
  return_order: ["return"], return_order_line: ["return line"],
};
const TOGETHER = "Re-export all eight files together, from the same moment.";
const SEE_CONTRACT = 'See "What each file must contain".';
/** The validator's rule ids (src/arai/validation.py and the upload checks of the API), each as what is wrong and what to
 *  do about it. One id covers several checks of a kind and the answer carries no message, so a sentence names every
 *  check the id stands for in that file. */
const RULES: Record<string, (d: Detail, rows: string, file: string) => [string, string]> = {
  "upload.unknown_part": () => ["The upload carried a part that is not one of the eight files", "Send only manifest.json and the seven CSV files."],
  "upload.missing_part": (_d, _rows, file) => [`${file} was not in the upload`, "Add it and upload again."],
  "upload.path": (_d, _rows, file) => [`The name of ${file} carries a folder path`, "Choose the file itself."],
  M001: () => ["manifest.json is missing, does not have the fields of a manifest, or names a cutoff in the future", "Correct manifest.json and upload again. " + SEE_CONTRACT],
  M002: (_d, _rows, file) => [`${file} is not the file manifest.json describes: its hash or its row count differs, or it cannot be read as CSV`, "Do not edit a file after the manifest is written. " + TOGETHER],
  M003: () => ["A required file is missing from the upload, or a file that is not expected is in it", "Upload exactly manifest.json and the seven CSV files."],
  M004: (d) => [`${plural(d.count, "customer id")} in customer_master.csv ${d.count === 1 ? "carries" : "carry"} another source id than manifest.json names`, "Upload the files of one source with that source's manifest."],
  L001: () => ["The upload is over the size or row limit", "Export a shorter history."],
  S001: (d, _rows, file) => [`${plural(d.count, "column")} of ${file} ${d.count === 1 ? "is" : "are"} not part of the dataset contract`, "Leave them out of the export. " + SEE_CONTRACT],
  S002: (d, _rows, file) => [`${plural(d.count, "required column")} ${d.count === 1 ? "is" : "are"} missing from ${file}`, "Add them to the export. " + SEE_CONTRACT],
  T001: (_d, rows, file) => [`${rows} in ${file} hold a value that is not of its column's type (a date, a timestamp, a number or yes/no)`, "Correct the format in the export."],
  T002: (_d, rows, file) => [`${rows} in ${file} hold a value outside the values its column allows`, "Map the value to an allowed one in the export."],
  T003: (_d, rows, file) => [`${rows} in ${file} leave a required value empty`, "Fill the value in the export."],
  T004: (_d, rows, file) => [`${rows} in ${file} hold a number below its column's minimum`, "Correct the value in the export."],
  K001: (_d, rows, file) => [`${rows} in ${file} repeat a key that must be unique`, "Export each row once."],
  G001: () => ["reason_code.csv differs from the reason codebook this service works with", "Export the codebook unchanged."],
  G002: () => ["sku_master.csv differs from the catalog this service works with", "Export the catalog unchanged."],
  F001: (d, rows) => [
    d.table === "return_order_line"
      ? `${rows} point to a return that is not in return_order.csv, a reason code that is not in reason_code.csv, or an order line that is not in sales_order_line.csv`
      : d.table === "sales_order_line"
        ? `${rows} point to an order that is not in sales_order.csv or a SKU that is not in sku_master.csv`
        : d.table === "return_order"
          ? `${rows} name a customer that is not in customer_master.csv, or have no line in return_order_line.csv`
          : d.table === "sales_order"
            ? `${rows} name a customer that is not in customer_master.csv, or have no line in sales_order_line.csv`
            : `${rows} point to a row that is not in the file it refers to`,
    TOGETHER,
  ],
  F002: (_d, rows) => [`${rows} belong to a return of another customer than the order's`, "Check the customer on the return and on the order."],
  F003: (_d, rows) => [`${rows} name another SKU than the order line they return, or an order line that was not delivered`, "Check the SKU and the order line's status."],
  C001: (_d, rows) => [`${rows} carry an order date before the customer signed up, before the SKU was launched, or outside the history the manifest names`, "Check the dates, and history_start in manifest.json."],
  C002: (_d, rows) => [`${rows} have shipping and delivery dates inconsistent with the line's status or with each other`, "Check shipped_date and delivered_date against line_status."],
  C003: (_d, rows) => [`${rows} carry a request made before delivery, or a date after the cutoff the manifest names`, "Export only what was known at the cutoff."],
  A001: (_d, rows) => [`${rows} have amounts that fail to add up (line total, order subtotal or order total)`, "Check the amounts in the export."],
  A002: (_d, rows) => [`${rows} have a refund that does not add up: on a line that is not refunded, above the requested value, or a total that is not the sum of its lines`, "Check the refund amounts in the export."],
  Q001: (_d, rows) => [`${rows} ask back more units than the order line bought`, "Check quantity_returned against the order line."],
  R001: (_d, rows) => [`${rows} were refunded on a request made outside the return window`, "Check the line's status and its dates."],
  R002: (_d, rows) => [`${rows} fill return_received_flag where the reason needs no item back, or leave it empty where it does`, "Check return_received_flag against the reason code."],
  R003: (_d, rows) => [`${rows} have a return_channel that does not fit whether any line needs an item back`, "Check return_channel against the lines' reason codes."],
};
const SINGULAR: Record<string, string> = { point: "points", hold: "holds", leave: "leaves", repeat: "repeats", belong: "belongs", name: "names", carry: "carries", have: "has", ask: "asks", were: "was", fill: "fills" };
const ONE_ROW = new RegExp(`\\b(${Object.keys(SINGULAR).join("|")})\\b`, "g");
/** A reason of a refusal as a sentence and an action; null for a rule id this page does not know, which keeps its plain text. */
export function refusalReason(d: Detail): { what: string; action: string } | null {
  const rule = RULES[d.rule_id];
  if (!rule) return null;
  const noun = ROW_NOUN[d.table ?? ""] ?? ["row"];
  const rows = plural(d.count, noun[0], noun[1]);
  const [said, action] = rule(d, rows, d.table ? d.table + ".csv" : "the dataset");
  // the sentences are written for several rows; for one row the verbs that follow the count agree with it
  const what = d.count === 1 && said.startsWith(rows) ? rows + said.slice(rows.length).replace(ONE_ROW, (verb) => SINGULAR[verb]) : said;
  return { what: what + (d.row_key ? ` (first: ${d.row_key})` : "") + ".", action };
}
const POLL_MS = 2000;
const WORKER_QUIET_SECONDS = 60;
const REASONS_SHOWN = 60;

/** The worker may be a separate process; it reports in every couple of seconds and at each stage of a run. */
export function workerState(secondsSinceSeen: number | null): string {
  if (secondsSinceSeen === null) return "No worker has reported: submitted runs will wait";
  if (secondsSinceSeen > WORKER_QUIET_SECONDS) return `Not seen for ${number(Math.round(secondsSinceSeen))} seconds: runs may be waiting`;
  return "Running";
}

const fileSize = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const asApiError = (failure: unknown) => (failure instanceof ApiError ? failure : new ApiError(0, null));

// ---------------------------------------------------------------- 1 Upload
/** The server's answer to a dataset it did not take: its message, then its reasons grouped by file and rule. */
function Refusal({ error }: { error: ApiError }) {
  const details = error.body?.details ?? [];
  const sorted = [...details].sort((a, b) => (a.table ?? "").localeCompare(b.table ?? "") || a.rule_id.localeCompare(b.rule_id));
  return (
    <div className="error refusal" role="alert">
      <strong>{error.code === "network" ? "The API could not be reached. Check that the service is running." : error.message}</strong>
      <div className="small">
        Nothing was stored. Error code {error.code}
        {error.body?.request_id ? ` / request ${error.body.request_id}` : ""}
      </div>
      {sorted.length > 0 && (
        <div className="tablewrap">
          <table aria-label="Why the dataset was refused">
            <thead>
              <tr>
                <th scope="col">File</th>
                <th scope="col">What is wrong, and what to do</th>
                <th scope="col">Example row</th>
                <th scope="col" className="r">Count</th>
              </tr>
            </thead>
            <tbody>
              {sorted.slice(0, REASONS_SHOWN).map((d, index) => (
                <tr key={index}>
                  <td className="mono">{d.table ? d.table + ".csv" : "whole dataset"}</td>
                  <td>
                    {refusalReason(d) ? (
                      <>
                        {refusalReason(d)!.what}
                        <small>
                          {refusalReason(d)!.action} <span className="mono">Rule {d.rule_id}</span>
                        </small>
                      </>
                    ) : (
                      label(d.rule_id).replaceAll(".", ": ")
                    )}
                  </td>
                  <td className="mono">{d.row_key ?? ""}</td>
                  <td className="r">{number(d.count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {sorted.length > REASONS_SHOWN && <div className="small">and {number(sorted.length - REASONS_SHOWN)} more reasons.</div>}
    </div>
  );
}

function Upload({ onRegistered, onScore, scoreBlocked }: { onRegistered: () => void; onScore: (dataset: Dataset) => void; scoreBlocked: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const sending = useRef(false); // a second click before the first re-renders is the same upload
  const [files, setFiles] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Dataset | null>(null);

  const names = files.map((file) => file.name);
  const missing = REQUIRED.filter((name) => !names.includes(name));
  const extra = files.filter((file) => !REQUIRED.includes(file.name));
  const have = REQUIRED.length - missing.length;
  const complete = missing.length === 0 && extra.length === 0 && files.length === REQUIRED.length;
  /** How many of the server's reasons name this file, after a refusal. */
  const problems = (name: string) => (error?.body?.details ?? []).filter((d) => d.table && name === d.table + ".csv").length;

  const changed = () => {
    setError(null);
    setMessage(null);
    setDone(null);
  };
  /** Files arrive in one go or several; a file chosen again replaces the one of the same name. */
  const add = (list: FileList | File[] | null | undefined) => {
    const incoming = Array.from(list ?? []);
    if (!incoming.length || busy) return;
    setFiles((previous) => [...previous.filter((file) => !incoming.some((next) => next.name === file.name)), ...incoming]);
    changed();
  };
  const remove = (name: string) => {
    setFiles((previous) => previous.filter((file) => file.name !== name));
    changed();
  };
  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setOver(false);
    add(event.dataTransfer?.files);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending.current) return;
    setError(null);
    setMessage(null);
    if (!complete) {
      setMessage("Nothing was uploaded."); // what is missing and what is not expected is in the two lists above
      return;
    }
    sending.current = true;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("manifest", await files.find((file) => file.name === "manifest.json")!.text());
      for (const table of TABLES) form.set(table, files.find((file) => file.name === table + ".csv")!, table + ".csv");
      const dataset = await api.registerDataset(form);
      setDone(dataset);
      setFiles([]);
      onRegistered();
    } catch (failure) {
      setError(asApiError(failure));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="upload" aria-label="Upload a dataset">
      <div
        className={"dropzone" + (over ? " over" : "") + (busy ? " off" : "")}
        onDragEnter={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={drop}
        data-testid="dropzone"
      >
        <strong>Drop the eight dataset files here</strong>
        <label className="button pick">
          Choose dataset files
          <input
            ref={input}
            type="file"
            multiple
            accept=".csv,.json"
            disabled={busy}
            aria-describedby="upload-hint"
            onChange={(event) => {
              add(event.target.files);
              event.target.value = ""; // the same file can be chosen again after it was removed
            }}
          />
        </label>
        <small id="upload-hint">manifest.json and the seven operational CSV files, in one go or several.</small>
      </div>
      <details className="contract">
        <summary>What each file must contain</summary>
        <p className="small">
          The export that writes the seven CSV files also writes manifest.json, last: it names the source and the cutoff and records each file's SHA-256 and row
          count, so a file changed afterwards is refused. ARAI does not write or repair it. Column names are exact; a column not listed here is refused.
        </p>
        <dl>
          {CONTRACT.map((entry) => (
            <div key={entry.file}>
              <dt>
                <span className="mono">{entry.file}</span> <span className="muted">{entry.holds}</span>
              </dt>
              <dd className="mono">
                {entry.columns.join(", ")}
                {entry.optional && <span className="muted">; optional: {entry.optional.join(", ")}</span>}
              </dd>
            </div>
          ))}
        </dl>
      </details>

      <div className="pair">
        <strong>Required files</strong>
        <span className="num" role="status">
          {files.length === 0 ? "No file chosen yet" : `${have} of ${REQUIRED.length} added`}
          {extra.length > 0 && ` / ${extra.length} not expected`}
        </span>
      </div>
      <Meter value={have / REQUIRED.length} tone={complete ? "ok" : "accent"} />
      <ul className="filelist" aria-label="Required files">
        {REQUIRED.map((name) => {
          const file = files.find((f) => f.name === name);
          const refused = problems(name);
          return (
            <li key={name} className={file ? "present" : "missing"}>
              <span className={"state-dot" + (refused ? " flag" : file ? " ok" : "")} aria-hidden="true" />
              <span className="file-name mono">{name}</span>
              {refused > 0 && <span className="chip flag">{refused === 1 ? "1 reason below" : `${refused} reasons below`}</span>}
              <span className="file-state">{file ? `added / ${fileSize(file.size)}` : files.length ? "missing" : "needed"}</span>
              {file && (
                <button type="button" className="quiet" disabled={busy} aria-label={`Remove ${name}`} onClick={() => remove(name)}>
                  Remove
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {extra.length > 0 && (
        <ul className="filelist" aria-label="Files not expected">
          {extra.map((file) => (
            <li key={file.name}>
              <span className="state-dot flag" aria-hidden="true" />
              <span className="file-name mono">{file.name}</span>
              <span className="chip flag">not expected</span>
              <button type="button" className="quiet" disabled={busy} aria-label={`Remove ${file.name}`} onClick={() => remove(file.name)}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {busy && (
        <p className="upload-busy" role="status">
          Uploading the files; the server is validating them. <progress aria-label="Upload and validation in progress" />
        </p>
      )}
      {done && (
        <div className="registered" role="status">
          <p>
            <strong>
              {done.world_id}, data as of {snapshotDate(done.cutoff)}, is registered
            </strong>{" "}
            ({number(done.customer_count)} customers). Next: score it.
          </p>
          <button
            type="button"
            className="primary"
            disabled={scoreBlocked}
            onClick={() => {
              onScore(done);
              setDone(null);
            }}
          >
            Score it now
          </button>
        </div>
      )}
      {message && <p role="alert">{message}</p>}
      {error && <Refusal error={error} />}
      <div className="actions">
        <button className="primary" type="submit" disabled={busy || !complete}>
          {busy ? "Validating..." : "Validate and register"}
        </button>
        {files.length > 0 && (
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => {
              setFiles([]);
              changed();
            }}
          >
            Clear all
          </button>
        )}
      </div>
    </form>
  );
}

// ---------------------------------------------------------------- 2 Score
/** One line of scoring readiness: a dot, what is checked, and how it stands in words (never the dot alone). */
function Ready({ name, state, help, children }: { name: string; state: "ok" | "flag" | "busy" | "unknown"; help?: string; children: string }) {
  return (
    <div className="ready-row">
      <span className={"state-dot" + (state === "unknown" ? "" : " " + state)} aria-hidden="true" />
      <span>
        <span className="ready-name">
          {name}
          {help && <Info text={help} />}
        </span>
        <strong>{children}</strong>
      </span>
    </div>
  );
}

const STAGES_HELP = "The stages of a run. " + STEPPER.map((step) => `${step.title}: ${step.detail.toLowerCase()}.`).join(" ") + " They are drawn for a run that is going on or that stopped; a run that succeeded says how many stages it took and how long.";
/** How long a finished run took, from its first stage to its end: "6 stages · 1m 24s". Empty for a run without a stage log. */
export function stagesTaken(run: Pick<Run, "stage_log" | "completed_at">): string {
  if (!run.stage_log.length) return "";
  const began = Math.min(...run.stage_log.map((entry) => new Date(entry.at).getTime()));
  const took = run.completed_at ? Math.max(0, Math.round((new Date(run.completed_at).getTime() - began) / 1000)) : null;
  return plural(run.stage_log.length, "stage") + (took === null ? "" : " · " + seconds(took));
}

function Stepper({ run }: { run: Run }) {
  return (
    <div className="stepper" aria-label="Stages">
      {stepper(run).map((step) => (
        <div key={step.name} className={"step " + step.status}>
          <strong>{step.title}</strong>
          {step.status === "done" ? `done ${seconds(step.seconds)}` : step.status === "active" ? `running ${seconds(step.seconds)}` : step.status === "stopped" ? "stopped" : "waiting"}
        </div>
      ))}
    </div>
  );
}

/** A dataset's row while its run is waiting or being scored: where it is, in place of the Score button. */
function RunProgress({ run }: { run: Run }) {
  return (
    <div role="status">
      <Badge text={run.status === "queued" ? "waiting to score" : "scoring"} tone="gray" />
      <small>
        {run.status === "queued" ? "Waiting for the scoring worker" : `stage: ${label(run.stage)}`}
        <progress value={run.progress} max={1} aria-label="Scoring progress" />
      </small>
    </div>
  );
}

/** The run this page started, followed from accepted to its end: what is happening, then where its results are. */
function ScoringNotice({ run, onClose }: { run: Run; onClose: () => void }) {
  const name = `${run.world_id} (${snapshotDate(run.cutoff)})`;
  const active = run.status === "queued" || run.status === "running";
  return (
    <div className="callout scoring-notice" role="status">
      {active ? (
        <>
          <strong>Scoring {name}</strong> / {run.status === "queued" ? "waiting for the scoring worker" : `stage: ${label(run.stage)}`}
          <progress value={run.progress} max={1} aria-label="Scoring progress" />
          <small>This takes a minute or two. You can leave this page; the run carries on.</small>
        </>
      ) : run.status === "succeeded" ? (
        <>
          <strong>{name} is scored</strong> / {number(run.selected_count)} customers selected for review of {number(run.eligible_count)} eligible.{" "}
          <Link to={`/runs/${run.run_id}/customers`}>View results</Link>
        </>
      ) : (
        <>
          <strong>Scoring {name} stopped</strong> / {run.error?.message ?? run.status}. Retry it under View results.
        </>
      )}{" "}
      {!active && (
        <button type="button" className="quiet" onClick={onClose}>
          Dismiss
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 3 View results
function RunRow({ run, onRetry, onCancel, manage, detail }: { run: Run; onRetry: (run: Run) => void; onCancel: (run: Run) => void; manage: boolean; detail: boolean }) {
  const cancelled = run.status === "interrupted" && run.error?.error_code === "cancelled"; // stopped on purpose, not a failure
  const tone = run.status === "succeeded" ? "green" : cancelled ? "gray" : run.status === "failed" || run.status === "interrupted" ? "amber" : "gray";
  const active = run.status === "running" || run.status === "queued";
  return (
    <tr>
      <td>
        <strong>
          {run.world_id} ({snapshotDate(run.cutoff)})
        </strong>
        <small>submitted {ist(run.created_at)}</small>
        {detail && <small className="mono">{shortId(run.run_id, 14)}</small>}
      </td>
      <td>
        <Badge text={cancelled ? "cancelled" : run.status} tone={tone} />
        <small>
          {active ? (
            <>
              stage: {label(run.stage)}
              <progress value={run.progress} max={1} aria-label="Scoring progress" />
            </>
          ) : run.completed_at ? (
            "finished " + ist(run.completed_at)
          ) : (
            ""
          )}
        </small>
        {run.status === "succeeded" ? stagesTaken(run) && <small>{stagesTaken(run)}</small> : (active || run.stage_log.length > 0) && <Stepper run={run} />}
      </td>
      <td>
        {run.model_kind === "baseline_fallback" ? "Return-rate baseline" : label(run.model_kind) + " model"}
        {detail && <small className="mono">bundle {shortId(run.model_id, 16)}</small>}
      </td>
      <td className="run-result">
        {run.status === "succeeded" ? (
          <>
            <Meter inline tone="flag" value={run.eligible_count ? (run.selected_count ?? 0) / run.eligible_count : null} />
            {number(run.eligible_count)} scored / {number(run.selected_count)} cases in queue
            <small>
              {number(run.excluded_count)} unranked / {plural(run.ring_count ?? 0, "coordinated group")} among {plural(run.community_count ?? 0, "linked group")} /{" "}
              {plural(run.styles_with_verdict ?? 0, "style")} with a verdict
            </small>
            {run.memos && (
              <small>
                memos: {run.memos.complete ? `${run.memos.ok} drafted, ${run.memos.unavailable} unavailable` : `${run.memos.ok + run.memos.unavailable} of ${run.memos.selected} decided`}
              </small>
            )}
          </>
        ) : run.error ? (
          <>
            {run.error.message}
            <small>
              {run.error.error_code} / request {shortId(run.error.request_id, 12)}
            </small>
          </>
        ) : (
          <span className="muted">no results until the run succeeds</span>
        )}
      </td>
      <td className="row-actions">
        {run.status === "succeeded" && (
          <Link className="button primary" to={`/runs/${run.run_id}/customers`}>
            View results
          </Link>
        )}
        {manage && (run.status === "failed" || run.status === "interrupted") && !cancelled && (
          <button type="button" onClick={() => onRetry(run)}>
            Retry
          </button>
        )}
        {manage && active && (
          <button type="button" onClick={() => onCancel(run)}>
            {run.status === "queued" ? "Cancel" : "Stop at the next stage"}
          </button>
        )}
      </td>
    </tr>
  );
}

type Asking = { action: "score" | "remove"; dataset: Dataset };

export function Datasets() {
  const workspace = useWorkspace();
  const { runs, reload, reloading } = workspace;
  const manage = useSession().can("manage"); // datasets and runs are the admin's (contract 1.16.0)
  const datasets = useLoad(() => allPages<Dataset>((cursor) => api.datasets(cursor)), []);
  // readiness asked here on its own: the workspace's answer waits for every run and dataset page and is not asked again
  const checked = useLoad(() => api.health(), []);
  const health = checked.data ?? workspace.health;
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false); // a second click before the first re-renders is the same submission
  const [starting, setStarting] = useState<string | null>(null); // the dataset whose run is being submitted
  const [launched, setLaunched] = useState<Run | null>(null); // the run this page started last, followed until it ends
  const [asking, setAsking] = useState<Asking | null>(null); // a question to answer on the page before anything is sent
  const [detail] = useModelDetail(); // schema, hashes, run and bundle identifiers are model detail (AM-80)
  const keys = useRef(new Map<string, string>()); // one idempotency key per intended submission, reused if it is retried
  const active = runs.some((run) => run.status === "queued" || run.status === "running");
  useEffect(() => {
    if (!active || reloading) return; // the next look starts two seconds after the last one answered, never on top of it
    const timer = setTimeout(reload, POLL_MS);
    return () => clearTimeout(timer);
  }, [active, reloading, reload]);

  const submit = async (datasetId: string, modelId?: string) => {
    if (submitting.current) return; // a double click is one submission
    submitting.current = true;
    const slot = `${datasetId}|${modelId ?? "active"}`;
    if (!keys.current.has(slot)) keys.current.set(slot, newKey());
    setBusy(true);
    setStarting(datasetId);
    setError(null);
    try {
      setLaunched(await api.submitRun(datasetId, keys.current.get(slot)!, modelId));
      keys.current.delete(slot); // accepted: the next click is a new submission
      reload();
    } catch (failure) {
      setError(asApiError(failure));
    } finally {
      submitting.current = false;
      setBusy(false);
      setStarting(null);
    }
  };
  /** The run of a dataset being scored now: from the run list, or the one just accepted that the list does not show yet. */
  const scoring = (datasetId: string): Run | null => {
    const live = runs.find((run) => run.dataset_id === datasetId && (run.status === "queued" || run.status === "running"));
    if (live) return live;
    return launched && launched.dataset_id === datasetId && !runs.some((run) => run.run_id === launched.run_id) ? launched : null;
  };
  const lastScored = (datasetId: string) => runs.find((run) => run.dataset_id === datasetId && run.status === "succeeded"); // newest first
  const nameOf = (dataset: Dataset) => `${dataset.world_id} (${snapshotDate(dataset.cutoff)})`;
  /** Scoring a dataset that was already scored is asked about first; a first scoring goes straight in. */
  const score = (dataset: Dataset) => {
    if (lastScored(dataset.dataset_id)) setAsking({ action: "score", dataset });
    else void submit(dataset.dataset_id);
  };
  const followed = launched ? runs.find((run) => run.run_id === launched.run_id) ?? launched : null;
  const ready = !!health?.scoring_ready;
  const blocked = !!health && !ready; // unknown is not blocked: the server refuses a run itself when nothing can score it
  useEffect(() => {
    if (ready || checked.loading) return; // not reached or not ready yet: ask again, once the last answer is in
    const timer = setTimeout(checked.reload, POLL_MS);
    return () => clearTimeout(timer);
  }, [ready, checked.loading, checked.reload]);
  const scored = new Set(runs.map((run) => run.dataset_id)); // a dataset with a run is kept; the server refuses otherwise too
  const remove = async (dataset: Dataset) => {
    setError(null);
    try {
      await api.deleteDataset(dataset.dataset_id);
      datasets.reload();
    } catch (failure) {
      setError(asApiError(failure));
    }
  };
  const cancel = async (run: Run) => {
    setError(null);
    try {
      await api.cancelRun(run.run_id);
      reload();
    } catch (failure) {
      setError(asApiError(failure));
    }
  };
  const confirmed = () => {
    if (!asking) return;
    const { action, dataset } = asking;
    setAsking(null);
    if (action === "score") void submit(dataset.dataset_id);
    else void remove(dataset);
  };

  const list = datasets.data ?? [];
  // where the flow stands, from what exists: nothing registered, something to score, or results to read
  const stage = flowStage(list, followed && !runs.some((run) => run.run_id === followed.run_id) ? [...runs, followed] : runs);
  const go = (id: string) => {
    const panel = document.getElementById(id);
    panel?.scrollIntoView?.({ block: "start" });
    panel?.focus?.();
  };
  const worker = health ? health.worker_seconds_since_seen : null;

  return (
    <div className="datasets-page">
      <PageTitle title="Datasets" help="Register a dataset, score it with the active bundle, then read its results. Scoring uses the active bundle's frozen artifacts; nothing is trained here." />
      <nav className="steps flow-steps" aria-label={`Steps; now at step ${stage + 1} of 3, ${FLOW[stage].name}`}>
        {FLOW.map((step, index) => (
          <a
            key={step.id}
            href={"#" + step.id}
            className={index === stage ? "now" : index < stage ? "done" : undefined}
            aria-current={index === stage ? "step" : undefined}
            onClick={(event) => {
              event.preventDefault();
              go(step.id);
            }}
          >
            {index + 1} {step.name}
          </a>
        ))}
      </nav>

      <div id="datasets-upload" tabIndex={-1}>
      {manage ? (
        <Panel
          title="1. Upload a dataset"
          help="The files are validated on the server (columns, keys, references, money, chronology, hashes against the manifest). A dataset that fails is rejected whole with its reasons grouped by rule; nothing is repaired, quarantined or stored. Once registered its content cannot change; a later export of the same customers registers as a new dataset of the same source."
        >
          <Upload onRegistered={datasets.reload} onScore={score} scoreBlocked={blocked || busy} />
        </Panel>
      ) : (
        <p className="callout">Uploading and scoring datasets need the admin role.</p>
      )}
      </div>

      {error && <ErrorBox error={error} />}
      {followed && <ScoringNotice run={followed} onClose={() => setLaunched(null)} />}

      <div id="datasets-score" tabIndex={-1}>
      <Panel
        title="2. Score"
        help={
          "A run keeps the dataset and the bundle it was submitted with, whatever is promoted later." +
          (manage ? " Scoring again adds a new run and keeps the earlier one. Remove is offered only for a dataset nothing was scored on. While no valid scoring bundle is there, scoring is blocked." : "")
        }
      >
        <div className="ready" role="group" aria-label="Scoring readiness">
          <Ready name="Service" state={health ? "ok" : checked.loading ? "busy" : "flag"}>
            {health ? "Reachable" : checked.loading ? "Checking..." : "Not reachable"}
          </Ready>
          <Ready name="Scoring bundle" state={!health ? "unknown" : ready ? "ok" : "flag"} help="A run binds this bundle when it is submitted.">
            {!health ? "unknown" : !ready ? "None valid: scoring blocked" : health.model_kind === "baseline_fallback" ? "Return-rate baseline" : `Promoted ${label(health.model_kind ?? "")} model`}
          </Ready>
          <Ready
            name="Scoring worker"
            state={!health ? "unknown" : worker !== null && worker <= WORKER_QUIET_SECONDS ? "ok" : "flag"}
            help="Runs wait in the queue until a worker takes them."
          >
            {!health ? "unknown" : workerState(worker)}
          </Ready>
          <Ready name="Runs waiting or being scored" state={!health ? "unknown" : health.queue_depth > 0 ? "busy" : "ok"}>
            {health ? number(health.queue_depth) : "unknown"}
          </Ready>
        </div>

        {asking && (
          <form
            className="confirm"
            aria-label={asking.action === "score" ? "Confirm scoring again" : "Confirm removing the dataset"}
            onSubmit={(event) => {
              event.preventDefault();
              confirmed();
            }}
          >
            <p>
              {asking.action === "score"
                ? `${nameOf(asking.dataset)} was already scored on ${ist(lastScored(asking.dataset.dataset_id)?.completed_at)}. Score it again? A new run is added; the earlier results stay. Everyone will then see the new results, and who is in the review queue can change under cases already in review.`
                : `Remove the registered dataset ${nameOf(asking.dataset)}? Its files are deleted; nothing was scored on it.`}
            </p>
            <div className="actions">
              <button type="submit" className="primary" autoFocus>
                {asking.action === "score" ? "Score again" : "Remove"}
              </button>
              <button type="button" onClick={() => setAsking(null)}>
                Cancel
              </button>
            </div>
          </form>
        )}

        <LoadState state={datasets} empty={!!datasets.data && list.length === 0}>
          No dataset is registered yet.
        </LoadState>
        {list.length > 0 && (
          <div className="tablewrap">
            <table aria-label="Registered datasets">
              <thead>
                <tr>
                  <th scope="col">Dataset / data as of</th>
                  <th scope="col" className="r">Customers</th>
                  <th scope="col">History / cutoff</th>
                  <th scope="col">Validation</th>
                  {detail && <th scope="col">Manifest hash</th>}
                  <th scope="col">Scoring</th>
                  {manage && <th scope="col">Action</th>}
                </tr>
              </thead>
              <tbody>
                {/* the snapshots of one world together, latest cutoff first (AM-68) */}
                {[...list]
                  .sort((a, b) => a.world_id.localeCompare(b.world_id) || new Date(b.cutoff).getTime() - new Date(a.cutoff).getTime())
                  .map((dataset) => {
                    const live = scoring(dataset.dataset_id);
                    const last = lastScored(dataset.dataset_id);
                    return (
                      <tr key={dataset.dataset_id}>
                        <td>
                          {dataset.world_id} <strong>{snapshotDate(dataset.cutoff)}</strong>
                          {detail && (
                            <small>
                              {label(dataset.purpose)} / schema {dataset.schema_version} / INR
                            </small>
                          )}
                        </td>
                        <td className="r">{number(dataset.customer_count)}</td>
                        <td>
                          {ist(dataset.history_start, false)} to {ist(dataset.cutoff)}
                        </td>
                        <td>
                          <Badge text={dataset.validation_status} tone="green" />
                        </td>
                        {detail && <td className="mono">{shortId(dataset.manifest_hash, 16)}</td>}
                        <td>
                          {live ? (
                            <RunProgress run={live} />
                          ) : last ? (
                            <>
                              <Badge text="scored" tone="green" />
                              <small>
                                {ist(last.completed_at)} / <Link to={`/runs/${last.run_id}/customers`}>View results</Link>
                              </small>
                            </>
                          ) : (
                            <Badge text="not scored yet" tone="gray" />
                          )}
                        </td>
                        {manage && (
                          <td className="row-actions">
                            {!live && (
                              <button
                                type="button"
                                className={last ? undefined : "primary"}
                                disabled={blocked || busy}
                                onClick={() => score(dataset)}
                              >
                                {starting === dataset.dataset_id ? "Starting..." : last ? "Score again" : "Score with the active bundle"}
                              </button>
                            )}
                            {!scored.has(dataset.dataset_id) && !live && (
                              <button type="button" className="quiet" onClick={() => setAsking({ action: "remove", dataset })}>
                                Remove
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      </div>

      <div id="datasets-results" tabIndex={-1}>
      <Panel
        title="3. View results"
        help="A failed or interrupted run publishes nothing. Retry adds a new run with the same dataset and the same scoring bundle; the stopped run stays in the list."
      >
        {runs.length === 0 ? (
          <div className="empty">No run has been submitted.</div>
        ) : (
          <div className="tablewrap">
            <table aria-label="Runs">
              <thead>
                <tr>
                  <th scope="col">Run</th>
                  <th scope="col">
                    Status
                    <Info text={STAGES_HELP} />
                  </th>
                  <th scope="col">Scored with</th>
                  <th scope="col">Result</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <RunRow key={run.run_id} run={run} onRetry={(failed) => submit(failed.dataset_id, failed.model_id)} onCancel={cancel} manage={manage} detail={detail} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      </div>
    </div>
  );
}
