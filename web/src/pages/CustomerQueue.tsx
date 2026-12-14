import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ApiError, api, newKey, queueExportUrl, type BulkReviewResult, type Customer, type CustomerFilters } from "../api";
import { useSession, useWorkspace } from "../App";
import { CustomerTable, SCORE_HELP, TAGS, tagLabel, type Selection } from "../components/CustomerTable";
import { Callout, ErrorBox, PageTitle, Panel, Stat, label, number, percent, useLoad, useModelDetail } from "../components/ui";
import { GATE_HELP, GATE_LABEL, HISTORY_LABEL, STATE_LABEL, TIER_HELP, TIER_LABEL, snapshotDate } from "../derive";

const COMPARISONS: Record<CustomerFilters["comparison"], string> = {
  all: "All",
  model_only: "Selected by the model, not by the rule",
  baseline_only: "Selected by the rule, not by the model",
  both: "Selected by both",
};
const EMPTY: CustomerFilters = {
  review_only: true, eligibility: "all", search: "", evidence: "", disposition: "all", comparison: "all", wardrobing: "all", community: "all",
  community_id: "", tier: "all", gate: "all", state: "all", history: "all",
};

/** Escalated cases waiting for a lead to record the investigation team's outcome. */
function EscalatedBand({ runId }: { runId: string }) {
  const { can } = useSession();
  const { fallback } = useWorkspace();
  const band = useLoad(() => api.customers(runId, { ...EMPTY, review_only: false, state: "escalated" }, null, 20), [runId]);
  const items = band.data?.items ?? [];
  if (!items.length || !can("decide")) return null;
  return (
    <div className="band" role="region" aria-label="Escalated cases awaiting an outcome">
      <h3>
        Escalated, awaiting an outcome: {number(items.length)}
        {band.data?.next_cursor ? "+" : ""} case(s)
      </h3>
      <p className="small">An escalated case stays open until a lead records the investigation team's outcome and closes it.</p>
      <CustomerTable runId={runId} customers={items} fallback={fallback} compact />
    </div>
  );
}

/** The four counts above the queue (Penpot board 2), counted by the server for the whole run. */
function QueueTiles({ runId, version }: { runId: string; version: number }) {
  const insights = useLoad(() => api.insights(runId), [runId, version]);
  const tiers = insights.data?.counts.tiers;
  if (!tiers) return null;
  return (
    <div className="stats">
      <Stat name="Cases in queue" value={number(tiers.CRITICAL + tiers.HIGH)} note="customers selected for review in this snapshot" />
      <Stat name="Critical / High" value={`${number(tiers.CRITICAL)} / ${number(tiers.HIGH)}`} note="Critical: selected and in a detected ring" />
      <Stat name="Medium" value={number(tiers.MEDIUM)} note="score 90 or above, not selected" />
      <Stat name="Low" value={number(tiers.LOW)} note="every other ranked customer" />
    </div>
  );
}

type BulkKind = "open" | "clear" | "escalate";

/** One action on the selected cases. The server handles each case under the single-case rules and says what happened to each. */
function BulkBar({ runId, chosen, onDone, clear }: { runId: string; chosen: string[]; onDone: () => void; clear: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkReviewResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const act = async (kind: BulkKind) => {
    if (!note.trim()) {
      setError(new ApiError(422, { error_code: "note_required", message: "A note is required with every action.", request_id: "", details: [] }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const reading = kind === "clear" ? "likely_legitimate" : kind === "escalate" ? "needs_investigation" : "unresolved";
      const done = await api.bulkReviews(runId, { customer_ids: chosen, kind, disposition: reading, note: note.trim(), idempotency_key: newKey() });
      setResult(done);
      setNote("");
      onDone();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : new ApiError(0, null));
    } finally {
      setBusy(false);
    }
  };
  const refused = result?.results.filter((r) => r.status === "refused") ?? [];
  return (
    <div className="band" role="region" aria-label="Bulk actions">
      <h3>{number(chosen.length)} case(s) selected</h3>
      <div className="filters">
        <label>
          Note for every selected case (required)
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} size={50} placeholder="What you looked at and why" />
        </label>
        <button type="button" disabled={busy || !chosen.length} onClick={() => act("open")}>
          Open
        </button>
        <button type="button" disabled={busy || !chosen.length} onClick={() => act("clear")}>
          Clear
        </button>
        <button type="button" className="primary" disabled={busy || !chosen.length} onClick={() => act("escalate")}>
          Escalate
        </button>
        <button type="button" className="quiet" disabled={busy} onClick={clear}>
          Deselect all
        </button>
      </div>
      {result && (
        <p className="small" role="status">
          {label(result.kind)}: recorded for {number(result.recorded)} case(s)
          {refused.length ? `; refused for ${number(refused.length)}: ${[...new Set(refused.map((r) => label(r.error_code ?? "refused")))].join(", ")}` : ""}.
        </p>
      )}
      {error && <ErrorBox error={error} />}
    </div>
  );
}

export function CustomerQueue() {
  const { runId = "" } = useParams();
  const { run, fallback } = useWorkspace();
  const session = useSession();
  const canExport = session.can("export"); // reviewers and above (contract 1.16.0)
  const canReview = session.can("review");
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const selection: Selection = {
    chosen,
    toggle: (id) =>
      setChosen((current) => {
        const next = new Set(current);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    setAll: (ids, on) =>
      setChosen((current) => {
        const next = new Set(current);
        for (const id of ids) {
          if (on) next.add(id);
          else next.delete(id);
        }
        return next;
      }),
  };
  const [params, setParams] = useSearchParams();
  const comparison = (params.get("comparison") ?? "all") as CustomerFilters["comparison"];
  const [detail] = useModelDetail(); // the comparison with the return-rate rule is model detail (AM-80)
  // the queue opens on the review set; a comparison view, a community, a cleared view or a state filter needs every customer
  const view = params.get("show") ?? (comparison !== "all" || params.get("community_id") || params.get("state") ? "all" : "review");
  const filters: CustomerFilters = {
    ...EMPTY,
    review_only: view === "review",
    eligibility: view === "insufficient" ? "insufficient_history" : view === "eligible" || view === "cleared" ? "eligible" : "all",
    cleared_heavy: view === "cleared",
    search: params.get("search") ?? "",
    evidence: params.get("evidence") ?? "",
    disposition: (params.get("disposition") ?? "all") as CustomerFilters["disposition"],
    comparison: fallback ? "all" : comparison,
    wardrobing: (params.get("wardrobing") ?? "all") as CustomerFilters["wardrobing"],
    community: (params.get("community") ?? "all") as CustomerFilters["community"],
    community_id: params.get("community_id") ?? "",
    tier: (params.get("tier") ?? "all") as CustomerFilters["tier"],
    gate: (params.get("gate") ?? "all") as CustomerFilters["gate"],
    state: (params.get("state") ?? "all") as CustomerFilters["state"],
    history: (params.get("history") ?? "all") as NonNullable<CustomerFilters["history"]>,
  };
  const grouped = params.get("group") === "ring";
  const key = JSON.stringify([runId, filters]);
  const [items, setItems] = useState<Customer[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [searchText, setSearchText] = useState(filters.search);

  const current = useRef(key);
  current.current = key;
  const load = (after: string | null) => {
    setLoading(true);
    setError(null);
    let cancelled = false;
    const issuedFor = key; // a page that arrives after the filters changed belongs to the old list and is dropped
    api.customers(runId, filters, after, 50).then(
      (page) => {
        if (cancelled || issuedFor !== current.current) return;
        setItems((previous) => (after ? [...previous, ...page.items] : page.items));
        setCursor(page.next_cursor);
        setLoading(false);
      },
      (failure) => {
        if (cancelled || issuedFor !== current.current) return;
        setError(failure instanceof ApiError ? failure : new ApiError(0, null));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => load(null), [key]);

  const set = (name: string, value: string) => {
    const next = new URLSearchParams(params);
    // each filter has its own "no filter" value: the review set for Show, "all" or empty for the others
    const isDefault = name === "show" ? value === "review" : !value || value === "all";
    if (isDefault) next.delete(name);
    else next.set(name, value);
    if (name === "show" && value !== "all") {
      next.delete("comparison"); // a comparison view needs every customer
      next.delete("community_id");
    }
    setParams(next); // every filter change is a history entry, so Back returns to the previous view
  };
  const shown = items; // the cleared view is filtered by the server (cleared_heavy), so every page is full

  return (
    <>
      <PageTitle title="Risk Queue">
        Investigate high-risk customers and take action. Filters change what is shown; they never change a score or the run's review selection.
      </PageTitle>
      <QueueTiles runId={runId} version={version} />
      <EscalatedBand runId={runId} />
      {canReview && chosen.size > 0 && (
        <BulkBar
          runId={runId}
          chosen={[...chosen]}
          clear={() => setChosen(new Set())}
          onDone={() => {
            setChosen(new Set());
            setVersion((value) => value + 1);
            load(null);
          }}
        />
      )}
      <Panel>
        <form
          className="filters"
          onSubmit={(event) => {
            event.preventDefault();
            set("search", searchText.trim());
          }}
        >
          <label>
            Search customer ID
            <input value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="e.g. C00219" />
          </label>
          <button type="submit">Search</button>
          <label title={TIER_HELP}>
            Risk Level
            <select value={filters.tier} onChange={(e) => set("tier", e.target.value)}>
              <option value="all">Any</option>
              {(Object.keys(TIER_LABEL) as (keyof typeof TIER_LABEL)[]).map((tier) => (
                <option key={tier} value={tier}>
                  {TIER_LABEL[tier]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Pattern
            <select value={filters.evidence} onChange={(e) => set("evidence", e.target.value)}>
              <option value="">Any</option>
              {TAGS.map((tag) => (
                <option key={tag} value={tag}>
                  {tagLabel(tag)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Status
            <select value={filters.state} onChange={(e) => set("state", e.target.value)}>
              <option value="all">Any</option>
              {(Object.keys(STATE_LABEL) as (keyof typeof STATE_LABEL)[]).map((state) => (
                <option key={state} value={state}>
                  {STATE_LABEL[state]}
                </option>
              ))}
            </select>
          </label>
          {run?.previous_snapshot && (
            <label title={`Against the previous snapshot of ${run.world_id}, cutoff ${snapshotDate(run.previous_snapshot.cutoff)}. The same customer keeps its identifier across snapshots.`}>
              History
              <select value={filters.history} onChange={(e) => set("history", e.target.value)}>
                {(Object.keys(HISTORY_LABEL) as (keyof typeof HISTORY_LABEL)[]).map((value) => (
                  <option key={value} value={value}>
                    {HISTORY_LABEL[value]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Wardrobing indicator
            <select value={filters.wardrobing} onChange={(e) => set("wardrobing", e.target.value)}>
              <option value="all">Any</option>
              <option value="elevated">Elevated</option>
              <option value="possible">Possible</option>
              <option value="no_elevated_signal">No elevated signal</option>
              <option value="insufficient_evidence">Insufficient evidence</option>
              <option value="incomplete">Incomplete</option>
            </select>
          </label>
          <span className="filters-more">More filters</span>
          <label>
            Show
            <select value={view} onChange={(e) => set("show", e.target.value)}>
              <option value="review">Selected for review</option>
              <option value="cleared">Cleared heavy returners</option>
              <option value="all">All customers</option>
              <option value="eligible">Eligible (ranked)</option>
              <option value="insufficient">Insufficient history</option>
            </select>
          </label>
          <label title={GATE_HELP}>
            Next step
            <select value={filters.gate} onChange={(e) => set("gate", e.target.value)}>
              <option value="all">Any</option>
              {(Object.keys(GATE_LABEL) as (keyof typeof GATE_LABEL)[]).map((gate) => (
                <option key={gate} value={gate}>
                  {GATE_LABEL[gate]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Linked accounts
            <select value={filters.community} onChange={(e) => set("community", e.target.value)}>
              <option value="all">Any</option>
              <option value="ring">In a ring</option>
              <option value="household">In a household</option>
              <option value="none">No supported link</option>
            </select>
          </label>
          <label>
            Review note
            <select value={filters.disposition} onChange={(e) => set("disposition", e.target.value)}>
              <option value="all">Any</option>
              <option value="unreviewed">No note yet</option>
              <option value="needs_investigation">Needs investigation</option>
              <option value="likely_legitimate">Likely legitimate</option>
              <option value="unresolved">Unresolved</option>
            </select>
          </label>
          {!fallback && (detail || comparison !== "all") && (
            <label>
              Model and return-rate rule
              <select
                value={comparison}
                onChange={(e) => {
                  const next = new URLSearchParams(params);
                  if (e.target.value === "all") next.delete("comparison");
                  else {
                    next.set("comparison", e.target.value);
                    next.set("show", "all");
                  }
                  setParams(next);
                }}
              >
                {Object.entries(COMPARISONS).map(([value, text]) => (
                  <option key={value} value={value}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Group rows
            <select value={grouped ? "ring" : "none"} onChange={(e) => set("group", e.target.value === "ring" ? "ring" : "")}>
              <option value="none">By rank</option>
              <option value="ring">By linked-account group</option>
            </select>
          </label>
        </form>
        {filters.community_id && (
          <p className="small">
            Showing the members of linked-account group {filters.community_id}.{" "}
            <Link to={`/runs/${runId}/customers`}>Back to the queue</Link>
          </p>
        )}
        <p className="small" role="status">
          {loading && items.length === 0 ? "Loading..." : error ? "Nothing to show." : `${number(shown.length)} customer(s) shown${cursor ? ", more available" : ""}`}
          {run && !error && run.run_id === runId ? ` / ${number(run.selected_count)} selected of ${number(run.eligible_count)} eligible in this run` : ""}
          {view === "cleared" && run && run.heavy_returner_cutoff !== null
            ? ` / heavy means a raw return rate at or above ${percent(run.heavy_returner_cutoff, 0)}, this run's 90th percentile`
            : ""}
        </p>
        {!error && run && run.run_id === runId && canExport && (
          <p className="actions">
            <a className="button" href={queueExportUrl(runId, filters)} download>
              Export this view as CSV
            </a>{" "}
            <span className="small muted">every row of the current filters, for the returns-policy or service team; no note text is exported</span>
          </p>
        )}
        {error && <ErrorBox error={error} retry={() => load(null)} />}
        {!error && !loading && shown.length === 0 && (
          <div className="empty">
            {view === "cleared"
              ? "No heavy returner outside the queue in this run."
              : run && run.run_id === runId && run.eligible_count === 0
                ? "Nobody in this snapshot has three mature sale lines yet, so nobody is ranked or selected for review. Show all customers to see them."
                : "No customer matches. Clear the search or change a filter."}
          </div>
        )}
        {shown.length > 0 && (
          <CustomerTable runId={runId} customers={shown} fallback={fallback} run={run} grouped={grouped} selection={canReview ? selection : undefined} showRule={comparison !== "all"} />
        )}
        {cursor && (
          <p>
            <button type="button" onClick={() => load(cursor)} disabled={loading}>
              {loading ? "Loading..." : "Load more"}
            </button>
          </p>
        )}
      </Panel>
      <Callout>
        One line per case: point at a pattern, an amount, a return rate or a status for the numbers behind it, and open the case for the evidence.{" "}
        {SCORE_HELP} Rank is the position in this batch. Tier is anchored to the queue and the next step is a stated rule over the run's
        results, not a model output. Customers with fewer than three mature sale lines are not ranked; their evidence can still be opened.
        {!detail && " Switch on Model detail (top right) to compare with the return-rate rule."}
      </Callout>
    </>
  );
}
