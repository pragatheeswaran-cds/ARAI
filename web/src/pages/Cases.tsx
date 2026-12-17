// Cases: one page for the four lists a case is reached from. The view is in the address (?view=):
//   queue  (default) the review queue, with every filter, bulk actions and the CSV export
//   mine   the cases the signed-in person has open
//   all    every customer of the dataset, found by id, email or phone
//   groups linked-account groups, the graph of one group and its members
// Every row and every graph node opens the case page. Nothing here changes a score, a rank or a selection.
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ApiError, allPages, api, newKey, queueExportUrl, type BulkReviewResult, type CommunityGroup, type Customer, type CustomerFilters, type Tier, type WorkflowState } from "../api";
import { useSession, useWorkspace } from "../App";
import { CustomerTable, KIND_LABEL, TAGS, Tip, holderNote, shortTag, tagLabel, type Selection } from "../components/CustomerTable";
import { Badge, ErrorBox, Info, LoadState, Meter, MeterRow, PageTitle, Panel, TabBar, Tile, label, number, percent, plural, rupees, useLoad, useModelDetail, type Loaded, type Tone } from "../components/ui";
import { GATE_LABEL, HISTORY_LABEL, STATE_LABEL, TIER_HELP, TIER_LABEL, caseId, snapshotDate } from "../derive";
import "../styles/cases.css";

export type CasesView = "queue" | "mine" | "all" | "groups";
const VIEWS: CasesView[] = ["queue", "mine", "all", "groups"];
const VIEW_HELP: Record<CasesView, string> = {
  queue:
    "Filters change what is shown; they never change a score or the dataset's review selection. The i beside a column heading explains the column; hover, focus or tap a row's patterns, status, return rate or refund for the numbers behind it, and open the case for the evidence. Customers with fewer than three mature sale lines are not ranked; their evidence can still be opened.",
  mine: "Your active cases: the ones you opened that are still in review or escalated.",
  all: "Every customer of this dataset, in rank order. Search by customer ID, email or phone; a row opens the customer's evidence, whether or not it is in the review queue.",
  groups:
    "Groups of accounts that share two or more of an address, a device, a payment method and, where the data carries them, a phone number or a mailbox. Membership is evidence for a reviewer, not proof of anything, and no score reads the phone or the mailbox.",
};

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
const TIERS = Object.keys(TIER_LABEL) as Tier[];
/** The filters behind "More filters": a link that carries one of them opens the disclosure. */
const MORE = ["history", "wardrobing", "gate", "community", "disposition", "comparison", "group"];

/** Where a link to a case page says it came from: this page's query string without the "?", the view always named, so the
 *  case page can lead back to the same list and on to its next case (`?from=view%3Dqueue%26state%3Dnew`). */
export function listOrigin(params: URLSearchParams, view: CasesView): string {
  const origin = new URLSearchParams({ view });
  params.forEach((value, name) => {
    if (name !== "view" && name !== "from") origin.append(name, value);
  });
  return origin.toString();
}

// ---------------------------------------------------------------- review queue and all customers
/** Escalated cases waiting for a lead to record the investigation team's outcome. */
function EscalatedBand({ runId, version, from }: { runId: string; version: number; from: string }) {
  const { can } = useSession();
  const { fallback } = useWorkspace();
  const band = useLoad(() => api.customers(runId, { ...EMPTY, review_only: false, state: "escalated" }, null, 20), [runId, version]);
  const items = band.data?.items ?? [];
  if (!items.length || !can("decide")) return null;
  return (
    <div className="band" role="region" aria-label="Escalated cases awaiting an outcome">
      <h3>Escalated, awaiting an outcome: {band.data?.next_cursor ? `${number(items.length)}+ cases` : plural(items.length, "case")}</h3>
      <CustomerTable runId={runId} customers={items} fallback={fallback} compact from={from} />
    </div>
  );
}

const PROGRESS: { state: WorkflowState; tone: Tone; help: string }[] = [
  { state: "new", tone: "ink", help: "In the queue and not opened by anyone yet." },
  { state: "in_review", tone: "accent", help: "Opened by a reviewer, not decided yet." },
  { state: "escalated", tone: "flag", help: "With the investigation team; a lead records the outcome." },
  { state: "closed", tone: "ok", help: "Decided: cleared by the analyst, or closed by a lead after an escalation." },
];

type BulkKind = "open" | "clear" | "escalate";
const BULK_DONE: Record<string, string> = { open: "Started the review of", clear: "Cleared", escalate: "Escalated" };
/** Why the server refused a case, from its error code (contract 3.0.0: the workflow's 409s). */
const REFUSED: Record<string, string> = {
  case_not_open: "review not started",
  case_already_open: "already in review",
  case_escalated: "already escalated",
  case_decided: "already closed",
  out_of_scope: "not in the review queue",
};

/** What a bulk action did, in a sentence: "Cleared 1 case. 1 refused (CASE-260909-08645: review not started)." */
export function bulkResultText(result: BulkReviewResult, cutoff: string | null | undefined): string {
  const done = `${BULK_DONE[result.kind] ?? label(result.kind) + ":"} ${plural(result.recorded, "case")}.`;
  const refused = result.results.filter((r) => r.status === "refused");
  if (!refused.length) return done;
  const named = refused.slice(0, 5).map((r) => `${caseId(r.customer_id, cutoff)}: ${REFUSED[r.error_code ?? ""] ?? label(r.error_code ?? "refused")}`);
  if (refused.length > named.length) named.push(`and ${number(refused.length - named.length)} more`);
  return `${done} ${number(refused.length)} refused (${named.join("; ")}).`;
}

/** One action on the selected cases, shown on the table it acts on. The server handles each case under the single-case
 *  rules and says what happened to each. Starting a review is one click; clearing and escalating are decisions, so they
 *  ask once more before anything is sent. */
function BulkBar({ runId, chosen, cutoff, onDone, clear }: { runId: string; chosen: string[]; cutoff: string | null | undefined; onDone: () => void; clear: () => void }) {
  const [note, setNote] = useState("");
  const [noteMissing, setNoteMissing] = useState(false);
  const [pending, setPending] = useState<"clear" | "escalate" | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<BulkReviewResult | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const send = async (kind: BulkKind) => {
    if (!note.trim()) {
      setNoteMissing(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const reading = kind === "clear" ? "likely_legitimate" : kind === "escalate" ? "needs_investigation" : "unresolved";
      const done = await api.bulkReviews(runId, { customer_ids: chosen, kind, disposition: reading, note: note.trim(), idempotency_key: newKey() });
      setResult(done);
      setNote("");
      setPending(null);
      onDone();
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : new ApiError(0, null));
    } finally {
      setBusy(false);
    }
  };
  const ask = (kind: BulkKind) => {
    if (!note.trim()) {
      setNoteMissing(true);
      return;
    }
    if (kind === "open") void send(kind);
    else setPending(kind);
  };
  const cases = plural(chosen.length, "case");
  return (
    <div className="band bulk-bar" role="region" aria-label="Bulk actions">
      {chosen.length > 0 && (
        <>
          <h3>{cases} selected</h3>
          <div className="filters">
            <label>
              Note for every selected case (required)
              <input
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                  setNoteMissing(false); // the complaint goes as soon as there is something to send
                }}
                maxLength={4000}
                size={50}
                placeholder="What you looked at and why"
                aria-invalid={noteMissing || undefined}
              />
            </label>
            {pending ? (
              <div className="bulk-confirm" role="group" aria-label="Confirm the bulk action">
                <strong>{pending === "clear" ? `Clear ${cases} as likely legitimate?` : `Escalate ${cases} to the investigation team?`}</strong>
                <button type="button" className="primary" disabled={busy} onClick={() => send(pending)}>
                  Confirm
                </button>
                <button type="button" className="quiet" disabled={busy} onClick={() => setPending(null)}>
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <button type="button" disabled={busy} onClick={() => ask("open")}>
                  Start review
                </button>
                <button type="button" disabled={busy} onClick={() => ask("clear")}>
                  Clear cases
                </button>
                <button type="button" className="primary" disabled={busy} onClick={() => ask("escalate")}>
                  Escalate cases
                </button>
                <button type="button" className="quiet" disabled={busy} onClick={clear}>
                  Deselect all
                </button>
              </>
            )}
          </div>
          {noteMissing && (
            <p className="small bulk-note-error" role="alert">
              A note is required with every action.
            </p>
          )}
        </>
      )}
      {result && (
        <p className="small bulk-result" role="status">
          {bulkResultText(result, cutoff)}
        </p>
      )}
      {error && <ErrorBox error={error} />}
    </div>
  );
}

/** The list behind two views. `queue`: the review queue with its progress tiles, the escalated band, bulk actions and every
 *  filter. `all`: every customer, by search and level, with the account's contact columns. */
function CaseList({ runId, mode, onChanged }: { runId: string; mode: "queue" | "all"; onChanged: () => void }) {
  const { run, fallback } = useWorkspace();
  const session = useSession();
  const canExport = session.can("export"); // reviewers and above (contract 1.16.0)
  const canReview = session.can("review");
  const queue = mode === "queue";
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [acted, setActed] = useState(false); // a bulk action was made: its result stays on show after the selection is emptied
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
  const comparison = (queue ? params.get("comparison") ?? "all" : "all") as CustomerFilters["comparison"];
  const [detail] = useModelDetail(); // the comparison with the return-rate rule is model detail (AM-80)
  // the queue opens on the review set; a comparison view, a community, a cleared view or a state filter needs every customer
  const impliedShow = (from: URLSearchParams) => ((from.get("comparison") ?? "all") !== "all" || from.get("community_id") || from.get("state") ? "all" : "review");
  const show = queue ? params.get("show") ?? impliedShow(params) : "all";
  const tier = (params.get("tier") ?? "all") as CustomerFilters["tier"];
  const filters: CustomerFilters = queue
    ? {
        ...EMPTY,
        review_only: show === "review",
        eligibility: show === "insufficient" ? "insufficient_history" : show === "eligible" || show === "cleared" ? "eligible" : "all",
        cleared_heavy: show === "cleared",
        search: params.get("search") ?? "",
        evidence: params.get("evidence") ?? "",
        disposition: (params.get("disposition") ?? "all") as CustomerFilters["disposition"],
        comparison: fallback ? "all" : comparison,
        wardrobing: (params.get("wardrobing") ?? "all") as CustomerFilters["wardrobing"],
        community: (params.get("community") ?? "all") as CustomerFilters["community"],
        community_id: params.get("community_id") ?? "",
        tier,
        gate: (params.get("gate") ?? "all") as CustomerFilters["gate"],
        state: (params.get("state") ?? "all") as CustomerFilters["state"],
        history: (params.get("history") ?? "all") as NonNullable<CustomerFilters["history"]>,
      }
    : { ...EMPTY, review_only: false, search: params.get("search") ?? "", tier };
  const grouped = queue && params.get("group") === "ring";
  const from = listOrigin(params, mode);
  const key = JSON.stringify([runId, filters]);
  const [items, setItems] = useState<Customer[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<ApiError | null>(null);
  const [searchText, setSearchText] = useState(filters.search);
  useEffect(() => setSearchText(filters.search), [filters.search]); // Back, or Clear filters, changes the search from outside the box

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

  // counted by the server for the whole dataset: every customer by level, the queue by where its review stands
  const insights = useLoad(() => api.insights(runId), [runId, version]);
  const counts = insights.data?.counts ?? null;
  const inQueue = counts ? PROGRESS.reduce((sum, step) => sum + (counts.states[step.state] ?? 0), 0) : 0;

  /** Every filter change is a history entry, so Back returns to the previous list. */
  const change = (edit: (next: URLSearchParams) => void) => {
    const next = new URLSearchParams(params);
    edit(next);
    if (next.get("show") === impliedShow(next)) next.delete("show"); // the address carries Show only where it differs from what the other filters imply
    setParams(next);
  };
  const set = (name: string, value: string) =>
    change((next) => {
      if (!value || value === "all") next.delete(name); // "all" or empty is each filter's "no filter"
      else next.set(name, value);
      if (name === "show") {
        next.set("show", value);
        if (value !== "all") {
          next.delete("comparison"); // a comparison view needs every customer
          next.delete("community_id");
        }
      }
    });
  const pickLevel = (value: CustomerFilters["tier"]) =>
    change((next) => {
      if (value === "all") next.delete("tier");
      else next.set("tier", value);
      // nobody in the review set is Medium or Low: asking for one of them means looking outside it
      if (queue && (value === "MEDIUM" || value === "LOW") && show === "review") next.set("show", "all");
    });
  const pickProgress = (state: WorkflowState) =>
    change((next) => {
      if (filters.state === state && show === "review") {
        next.delete("state");
        next.delete("show");
      } else {
        next.set("state", state);
        next.set("show", "review"); // the tile counts the queue, so its list is the queue
        next.delete("comparison");
        next.delete("community_id");
      }
    });
  const moreActive = MORE.filter((name) => params.get(name) && (name !== "comparison" || !fallback)).length;
  const [more, setMore] = useState(moreActive > 0);
  const moreId = useId();
  const filtered = [...params.keys()].some((name) => name !== "view");
  const sameRun = !!run && run.run_id === runId;

  return (
    <>
      {queue && counts && inQueue > 0 && (
        <div className="tiles" role="group" aria-label="Review queue by progress">
          {PROGRESS.map((step) => {
            const count = counts.states[step.state] ?? 0;
            return (
              <Tile
                key={step.state}
                name={STATE_LABEL[step.state]}
                value={number(count)}
                help={`${step.help} Select to list them.`}
                label={`${STATE_LABEL[step.state]}: ${number(count)} of ${number(inQueue)} cases in the queue`}
                pressed={filters.state === step.state && show === "review"}
                onClick={() => pickProgress(step.state)}
              >
                <Meter value={count / inQueue} tone={step.tone} />
                <span className="tile-note">{percent(count / inQueue, 0)} of the queue</span>
              </Tile>
            );
          })}
        </div>
      )}
      {queue && <EscalatedBand runId={runId} version={version} from={from} />}
      <Panel>
        <form
          className="filters"
          onSubmit={(event: FormEvent) => {
            event.preventDefault();
            set("search", searchText.trim());
          }}
        >
          <label>
            Search by customer ID, email or phone
            <input type="search" value={searchText} onChange={(e) => setSearchText(e.target.value)} placeholder="e.g. C00219" size={30} />
          </label>
          <button type="submit">Search</button>
          {queue && (
            <>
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
                  {(Object.keys(STATE_LABEL) as WorkflowState[]).map((state) => (
                    <option key={state} value={state}>
                      {STATE_LABEL[state]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Show
                <select value={show} onChange={(e) => set("show", e.target.value)}>
                  <option value="review">Selected for review</option>
                  <option value="cleared">Cleared heavy returners</option>
                  <option value="all">All customers</option>
                  <option value="eligible">Eligible (ranked)</option>
                  <option value="insufficient">Insufficient history</option>
                </select>
              </label>
              <button type="button" className="quiet" aria-expanded={more} aria-controls={moreId} onClick={() => setMore(!more)}>
                More filters{moreActive ? ` (${moreActive})` : ""}
              </button>
            </>
          )}
          {filtered && (
            <button type="button" className="quiet" onClick={() => setParams(queue ? {} : { view: "all" })}>
              Clear filters
            </button>
          )}
          {queue && (
            <div className="filters more-filters" id={moreId} hidden={!more}>
              {run?.previous_snapshot && (
                <label>
                  History, against the {snapshotDate(run.previous_snapshot.cutoff)} dataset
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
              <label>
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
                  <option value="ring">In a coordinated group</option>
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
                    onChange={(e) =>
                      change((next) => {
                        if (e.target.value === "all") next.delete("comparison");
                        else {
                          next.set("comparison", e.target.value);
                          next.set("show", "all");
                        }
                      })
                    }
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
            </div>
          )}
        </form>
        <div className="rowline level-row" role="group" aria-label="Level">
          <span className="small">
            Level
            <Info text={TIER_HELP} />
          </span>
          <button type="button" className="chip" aria-pressed={tier === "all"} onClick={() => pickLevel("all")}>
            All
          </button>
          {TIERS.map((value) => (
            <button key={value} type="button" className="chip" aria-pressed={tier === value} onClick={() => pickLevel(value)}>
              {TIER_LABEL[value]}
              {counts && counts.tiers[value] !== undefined && <span className="num chip-count">{number(counts.tiers[value])}</span>}
            </button>
          ))}
          <span className="small level-status" role="status">
            {loading && items.length === 0 ? "Loading..." : error ? "Nothing to show." : `${number(items.length)} shown${cursor ? ", more available" : ""}`}
            {show === "cleared" && run && run.heavy_returner_cutoff !== null
              ? ` / heavy means a raw return rate at or above ${percent(run.heavy_returner_cutoff, 0)}, this dataset's 90th percentile`
              : ""}
          </span>
          {!error && sameRun && canExport && (
            <span className="level-export">
              <a className="button" href={queueExportUrl(runId, filters)} download>
                Export this view as CSV
              </a>
              <Info text="Every row of the current filters, for the returns-policy or service team. No note text is exported." />
            </span>
          )}
        </div>
        {filters.community_id && (
          <p className="small">
            Showing the members of linked-account group <span className="mono">{filters.community_id}</span>.{" "}
            <Link to={`/runs/${runId}/customers?view=groups&group=${encodeURIComponent(filters.community_id)}`}>See the group's graph</Link> /{" "}
            <Link to={`/runs/${runId}/customers`}>Back to the queue</Link>
          </p>
        )}
        {error && <ErrorBox error={error} retry={() => load(null)} />}
        {!error && !loading && items.length === 0 && (
          <div className="empty">
            {show === "cleared"
              ? "No heavy returner outside the queue in this dataset."
              : queue && sameRun && run.eligible_count === 0
                ? "Nobody in this dataset has three mature sale lines yet, so nobody is ranked or selected for review. Show all customers to see them."
                : "No customer matches. Clear the search or change a filter."}
          </div>
        )}
        {queue && canReview && (chosen.size > 0 || acted) && (
          <BulkBar
            runId={runId}
            chosen={[...chosen]}
            cutoff={sameRun ? run.cutoff : null}
            clear={() => setChosen(new Set())}
            onDone={() => {
              setChosen(new Set());
              setActed(true);
              setVersion((value) => value + 1);
              load(null);
              onChanged();
            }}
          />
        )}
        {items.length > 0 && (
          <CustomerTable
            runId={runId}
            from={from}
            customers={items}
            fallback={fallback}
            run={run}
            grouped={grouped}
            contact={!queue}
            selection={queue && canReview ? selection : undefined}
            showRule={comparison !== "all"}
          />
        )}
        {cursor && (
          <p className="load-more">
            <button type="button" onClick={() => load(cursor)} disabled={loading}>
              {loading ? "Loading..." : "Load more"}
            </button>
          </p>
        )}
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- my cases
function MyCases({ runId, mine }: { runId: string; mine: Loaded<Customer[]> }) {
  const { fallback, run } = useWorkspace();
  const [params] = useSearchParams();
  const items = mine.data ?? [];
  const count = (state: WorkflowState) => items.filter((c) => c.workflow.state === state).length;
  // the first tile's bar: how much of this dataset's review queue the signed-in person holds
  const queueSize = run && run.run_id === runId ? run.selected_count : null;
  const inQueue = items.filter((c) => c.selected_for_review).length;
  return (
    <>
      {items.length > 0 && (
        <div className="tiles" role="group" aria-label="My active cases">
          <Tile name="My active cases" value={number(items.length)} help="Cases you opened that are not decided yet: in review or escalated.">
            {queueSize ? (
              <>
                <Meter value={inQueue / queueSize} tone="ink" />
                <span className="tile-note">
                  {number(inQueue)} of the {plural(queueSize, "case")} in the review queue
                </span>
              </>
            ) : null}
          </Tile>
          <Tile name={STATE_LABEL.in_review} value={number(count("in_review"))} help="Yours to clear or escalate.">
            <Meter value={count("in_review") / items.length} tone="accent" />
            <span className="tile-note">{percent(count("in_review") / items.length, 0)} of my active cases</span>
          </Tile>
          <Tile name={STATE_LABEL.escalated} value={number(count("escalated"))} help="With the investigation team; a lead closes them.">
            <Meter value={count("escalated") / items.length} tone="flag" />
            <span className="tile-note">{percent(count("escalated") / items.length, 0)} of my active cases</span>
          </Tile>
        </div>
      )}
      <Panel>
        <LoadState state={mine} empty={!!mine.data && items.length === 0}>
          You have no active case in this dataset. Start a review from the <Link to={`/runs/${runId}/customers`}>review queue</Link>.
        </LoadState>
        {items.length > 0 && <CustomerTable runId={runId} customers={items} fallback={fallback} run={run} from={listOrigin(params, "mine")} />}
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- linked-account groups
const SIZE = 420;
type GroupsData = { run_id: string; items: CommunityGroup[] } | null;
type IdentifierType = CommunityGroup["edges"][number]["types"][number];
/** The identifier types an edge can share, in the words of the page's help. */
const IDENTIFIER: Record<IdentifierType, string> = { address: "address", device: "device", payment: "payment method", phone: "phone number", email: "mailbox" };
const AN_IDENTIFIER: Record<IdentifierType, string> = { address: "an address", device: "a device", payment: "a payment method", phone: "a phone number", email: "a mailbox" };
const GROUP_RULE =
  "A coordinated group is a group whose claims matched or whose members sit in the review queue together; a group that shares an address and no payment method is a household unless two claims match or two members are in the queue. Coordinated groups are listed first.";

/** What the kind of a group rests on, from the served fields alone: the identifier types its links share, the claims its
 *  members matched and how many of them are in the review queue. */
export function groupFacts(group: CommunityGroup): string[] {
  const shared = (Object.keys(IDENTIFIER) as IdentifierType[]).filter((type) => group.edges.some((edge) => edge.types.includes(type))).map((type) => AN_IDENTIFIER[type]);
  const list = shared.length > 1 ? `${shared.slice(0, -1).join(", ")} and ${shared[shared.length - 1]}` : shared[0];
  return [
    ...(list ? [`shares ${list}`] : []),
    group.coordinated_claim_matches ? plural(group.coordinated_claim_matches, "matched claim") : "no matched claims",
    `${number(group.selected_count)} of ${plural(group.size, "account")} in the review queue`,
  ];
}

/** Members on a circle, an edge for every pair that shares identifiers; a heavier edge where their claims matched.
 *  A node opens the member's case page. */
function GroupGraph({ group, runId, origin }: { group: CommunityGroup; runId: string; origin: string }) {
  const radius = SIZE / 2 - 54;
  const place = new Map(
    group.members.map((member, index) => {
      const angle = (index / group.members.length) * 2 * Math.PI - Math.PI / 2;
      return [member.customer_id, { x: SIZE / 2 + radius * Math.cos(angle), y: SIZE / 2 + radius * Math.sin(angle) }];
    }),
  );
  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="network" role="img" aria-label={`Linked accounts of group ${group.id}: ${plural(group.members.length, "account")}, ${plural(group.edges.length, "link")}`}>
      {group.edges.map((edge) => {
        const a = place.get(edge.a);
        const b = place.get(edge.b);
        if (!a || !b) return null;
        return (
          <line key={edge.a + edge.b} x1={a.x} y1={a.y} x2={b.x} y2={b.y} className={edge.coordinated_claim_matches ? "edge matched" : "edge"}>
            <title>
              {edge.a} and {edge.b} share: {edge.types.map((type) => IDENTIFIER[type] ?? label(type)).join(", ")}
              {edge.coordinated_claim_matches ? ` / ${plural(edge.coordinated_claim_matches, "matched claim")}` : ""}
            </title>
          </line>
        );
      })}
      {group.members.map((member) => {
        const at = place.get(member.customer_id)!;
        return (
          <Link key={member.customer_id} to={`/runs/${runId}/customers/${member.customer_id}${origin}`} aria-label={`Open ${member.customer_id}`}>
            <circle cx={at.x} cy={at.y} r="13" className={member.selected_for_review ? "node on" : "node"}>
              <title>
                {member.customer_id}: {member.selected_for_review ? "in the review queue" : "not in the review queue"}
                {member.risk_score !== null ? ` / score ${member.risk_score.toFixed(1)}` : ""}
              </title>
            </circle>
            <text x={at.x} y={at.y + 28} textAnchor="middle" className="node-name">
              {member.customer_id.split("-").pop()}
            </text>
          </Link>
        );
      })}
    </svg>
  );
}

const rateOf = (requested: number, purchased: number) => (purchased ? requested / purchased : null);

function Groups({ runId, groups }: { runId: string; groups: Loaded<GroupsData> }) {
  const [params, setParams] = useSearchParams();
  const { run } = useWorkspace();
  const items = groups.data?.items ?? [];
  const wanted = params.get("group") ?? params.get("community_id");
  const chosen = items.find((g) => g.id === wanted) ?? items[0] ?? null;
  const chosenId = chosen?.id ?? null;
  // the members as the case list serves them: where each one's review stands and what was refunded
  const cases = useLoad<Customer[]>(
    () => (chosenId ? allPages((cursor) => api.customers(runId, { review_only: false, community_id: chosenId }, cursor, 100), 5) : Promise.resolve([])),
    [runId, chosenId],
  );
  const caseOf = new Map((cases.data ?? []).map((c) => [c.customer_id, c]));
  const refunds = chosen ? chosen.members.map((m) => caseOf.get(m.customer_id)?.refunded_inr).filter((value): value is number => value !== null && value !== undefined) : [];
  const groupRate = chosen ? rateOf(chosen.requested_units, chosen.purchased_units) : null;
  const allRate = run && run.run_id === runId ? run.mean_return_rate : null; // every eligible customer of the dataset, pooled
  const origin = chosen ? `?from=${encodeURIComponent(new URLSearchParams({ view: "groups", group: chosen.id }).toString())}` : "";
  return (
    <>
      <LoadState state={groups} empty={!!groups.data && items.length === 0}>
        No account in this dataset shares identifiers with another one.
      </LoadState>
      {chosen && (
        <div className="grid groups-grid">
          <Panel title={`Groups (${number(items.length)})`} help={GROUP_RULE}>
            <div className="tablewrap small-table">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Group</th>
                    <th scope="col">Kind</th>
                    <th scope="col">Accounts</th>
                    <th scope="col">Accounts in the review queue</th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((g) => (
                    <tr key={g.id} className={g.id === chosen.id ? "current" : undefined}>
                      <td>
                        <button type="button" className="quiet mono" aria-pressed={g.id === chosen.id} onClick={() => setParams({ view: "groups", group: g.id }, { replace: true })}>
                          {g.id}
                        </button>
                      </td>
                      <td>
                        <Badge text={KIND_LABEL[g.kind]} tone={g.kind === "ring" ? "amber" : "gray"} />
                      </td>
                      <td className="num">{number(g.size)}</td>
                      <td className="num nowrap">
                        <Meter inline width={48} value={g.size ? g.selected_count / g.size : null} tone="flag" />
                        {number(g.selected_count)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title={`Group ${chosen.id}`} aside={<Badge text={KIND_LABEL[chosen.kind]} tone={chosen.kind === "ring" ? "amber" : "gray"} />}>
            <p className="small group-why">
              <strong>Why "{KIND_LABEL[chosen.kind]}":</strong> {groupFacts(chosen).join(" · ")}
              <Info text={GROUP_RULE} />
            </p>
            <GroupGraph group={chosen} runId={runId} origin={origin} />
            <p className="legend">
              <span>
                <i className="dot on" /> in the review queue
              </span>
              <span>
                <i className="dot" /> not in the review queue
              </span>
              <span>
                <i className="edge-key matched" /> claims matched
              </span>
              <span>
                <i className="edge-key" /> shares identifiers
              </span>
            </p>
            <h3>Links between the accounts</h3>
            <div className="tablewrap">
              <table className="links-table">
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                    <th scope="col">Account</th>
                    <th scope="col">They share</th>
                    <th scope="col">
                      Matched claims
                      <Info text="Claim lines of one account that the other matched on the same style within 7 days." />
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {chosen.edges.map((edge) => (
                    <tr key={edge.a + edge.b}>
                      <td className="mono nowrap">{edge.a}</td>
                      <td className="mono nowrap">{edge.b}</td>
                      <td>{edge.types.map((type) => IDENTIFIER[type] ?? label(type)).join(", ")}</td>
                      <td className="num">{edge.coordinated_claim_matches ? number(edge.coordinated_claim_matches) : <span className="muted">none</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="stack group-figures">
              <MeterRow name="Accounts in the review queue" value={`${number(chosen.selected_count)} of ${number(chosen.size)}`} share={chosen.size ? chosen.selected_count / chosen.size : null} tone="flag" />
              <div>
                <MeterRow
                  name="Units returned of units bought"
                  value={`${number(chosen.requested_units)} of ${number(chosen.purchased_units)} (${percent(groupRate, 0)})`}
                  share={groupRate}
                  mark={allRate}
                  markLabel={allRate !== null && allRate !== undefined ? `all customers of this dataset: ${percent(allRate, 0)}` : undefined}
                  tone="accent"
                  help="Across every member, on mature sale lines."
                />
                {allRate !== null && allRate !== undefined && <span className="small" aria-hidden="true">Line on the bar: all customers of this dataset, {percent(allRate, 0)}</span>}
              </div>
              <div className="pair">
                <strong>
                  Matched claims between members
                  <Info text="Claim lines of one account that another member matched on the same style within 7 days." />
                </strong>
                <span className="num">{number(chosen.coordinated_claim_matches)}</span>
              </div>
              {refunds.length > 0 && (
                <div className="pair">
                  <strong>
                    Refunded to the group in this dataset
                    <Info text="The sum of the refunds paid on each member's refunded return lines. Observed money, not a loss." />
                  </strong>
                  <span className="num">
                    {rupees(refunds.reduce((sum, value) => sum + value, 0))}
                    {refunds.length < chosen.members.length && <span className="muted"> ({number(refunds.length)} of {plural(chosen.members.length, "account")})</span>}
                  </span>
                </div>
              )}
            </div>
          </Panel>
          <div className="wide">
            <Panel
              title="Members"
              aside={
                <Link className="button" to={`/runs/${runId}/customers?show=all&community_id=${encodeURIComponent(chosen.id)}`}>
                  Open the members as a case list
                </Link>
              }
            >
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Account</th>
                      <th scope="col">Rank</th>
                      <th scope="col">Score</th>
                      <th scope="col">In the review queue</th>
                      <th scope="col">Status</th>
                      <th scope="col">Patterns</th>
                      <th scope="col">Units returned of bought</th>
                      <th scope="col">Refunded (INR)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {chosen.members.map((m) => {
                      const rate = rateOf(m.mature_requested_units, m.mature_purchased_units);
                      const served = caseOf.get(m.customer_id);
                      const holder = served ? holderNote(served) : null;
                      const pending = <span className="muted">{cases.loading ? "..." : "n/a"}</span>;
                      return (
                        <tr key={m.customer_id}>
                          <td>
                            <Link className="link mono" to={`/runs/${runId}/customers/${m.customer_id}${origin}`}>
                              {m.customer_id}
                            </Link>
                          </td>
                          <td className="num">{m.rank ? number(m.rank) : <span className="muted">n/a</span>}</td>
                          <td className="num nowrap">
                            {m.risk_score === null ? (
                              <span className="muted">n/a</span>
                            ) : (
                              <>
                                <Meter inline width={56} value={m.risk_score / 100} tone={m.selected_for_review ? "flag" : "ink"} />
                                {m.risk_score.toFixed(1)}
                              </>
                            )}
                          </td>
                          <td>{m.selected_for_review ? <Badge text="yes" tone="amber" /> : <span className="muted">no</span>}</td>
                          <td className="nowrap">
                            {served ? (
                              <>
                                <Badge text={STATE_LABEL[served.workflow.state]} className={`state-${served.workflow.state}`} tone="gray" />
                                {holder && <small>{holder}</small>}
                              </>
                            ) : (
                              pending
                            )}
                          </td>
                          <td className="patterns">
                            {m.evidence_tags.length ? (
                              <Tip text={m.evidence_tags.map(tagLabel)}>
                                {m.evidence_tags.map((tag) => (
                                  <span key={tag} className="chip">
                                    {shortTag(tag)}
                                  </span>
                                ))}
                              </Tip>
                            ) : (
                              <span className="muted">none listed</span>
                            )}
                          </td>
                          <td className="num nowrap">
                            <Meter inline width={84} value={rate} tone="accent" />
                            {m.mature_requested_units} of {m.mature_purchased_units}
                            {rate !== null && <span className="muted"> ({percent(rate, 0)})</span>}
                          </td>
                          <td className="num">{served ? served.refunded_inr === null || served.refunded_inr === undefined ? <span className="muted">n/a</span> : number(served.refunded_inr) : pending}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {cases.error && <ErrorBox error={cases.error} retry={cases.reload} />}
            </Panel>
          </div>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- the page
export function Cases() {
  const { runId = "" } = useParams();
  const { run } = useWorkspace();
  const [params, setParams] = useSearchParams();
  const asked = params.get("view") as CasesView | null;
  const view: CasesView = asked && VIEWS.includes(asked) ? asked : "queue";
  // the signed-in person's open cases: the list of one view and the count on its tab
  const mine = useLoad(() => allPages((cursor) => api.customers(runId, { review_only: false, mine: true }, cursor, 100), 5), [runId]);
  // every group comes in one answer with its members and links, so it is asked for only when the view is opened;
  // until then the tab's count is the run's own (community_count), so every tab carries its count from the start
  const onGroups = view === "groups";
  const groups = useLoad<GroupsData>(() => (onGroups ? api.communities(runId) : Promise.resolve(null)), [runId, onGroups]);
  const sameRun = !!run && run.run_id === runId;
  return (
    <>
      <PageTitle title="Cases" help={VIEW_HELP[view]} />
      <TabBar<CasesView>
        label="Views"
        current={view}
        onChange={(id) => setParams(id === "queue" ? {} : { view: id })}
        tabs={[
          { id: "queue", label: "Review queue", count: sameRun && run.selected_count !== null ? number(run.selected_count) : null },
          { id: "mine", label: "My cases", count: mine.data ? number(mine.data.length) : null },
          { id: "all", label: "All customers", count: sameRun && run.eligible_count !== null && run.excluded_count !== null ? number(run.eligible_count + run.excluded_count) : null },
          { id: "groups", label: "Linked groups", count: groups.data ? number(groups.data.items.length) : sameRun && run.community_count !== null && run.community_count !== undefined ? number(run.community_count) : null },
        ]}
      />
      {(view === "queue" || view === "all") && <CaseList key={view} runId={runId} mode={view} onChanged={mine.reload} />}
      {view === "mine" && <MyCases runId={runId} mine={mine} />}
      {view === "groups" && <Groups runId={runId} groups={groups} />}
    </>
  );
}
