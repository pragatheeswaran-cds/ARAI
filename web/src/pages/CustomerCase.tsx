// Investigation details: one case. A head (the case, the customer, where the review stands, what can be done), a strip
// of the customer's five headline figures (one note line each) that stays on every tab, and five tabs: Evidence, Linked accounts, History, Notes,
// Returns. Each figure has one home; a tile of the strip opens the tab that explains it.
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { allPages, api, type Case, type Customer, type CustomerFilters } from "../api";
import { useSession, useWorkspace } from "../App";
import { SCORE_HELP, TierBadge, workflowNote } from "../components/CustomerTable";
import { Badge, Callout, CopyId, Info, LoadState, Meter, PageTitle, Steps, Tile, ist, label, number, percent, plural, rupees, useLoad, useModelDetail } from "../components/ui";
import { CLEARED_REASON, STATE_LABEL, TIER_LABEL, caseId, caseSummary, clearedHeavyReturner, earlierDecisionNote, hasCase, historyNote, mayHaveCurves, notObserved, rawRate, snapshotDate } from "../derive";
import { Decision, NoteForm, RECORDED, SidePanel, actionLabel } from "./case/Decision";
import { Drivers, LinesToCheck, MemoPanel, Patterns, Slider, Wardrobing, wardrobingFired } from "./case/Evidence";
import { HistoryTab, NotesTab } from "./case/HistoryNotes";
import { LinkedTab, kindLabel } from "./case/LinkedTab";
import { ReturnsTab } from "./case/ReturnsTab";
import { isReturn, valueOf } from "./case/lines";
import "../styles/case.css";

const TABS = ["evidence", "linked", "history", "notes", "returns"] as const;
type Tab = (typeof TABS)[number];
const TAB_LABEL: Record<Tab, string> = { evidence: "Evidence", linked: "Linked accounts", history: "History", notes: "Notes", returns: "Returns" };
/** Addresses written before the revamp named the tab in words. */
const TAB_ALIAS: Record<string, Tab> = { "linked accounts": "linked" };
const tabId = (name: Tab) => `tab-${name}`;

// ---------------------------------------------------------------- where the reader came from
type Origin = { query: string; view: "queue" | "mine" | "all" | "groups"; name: string; filtered: boolean };
const VIEW_NAME: Record<Origin["view"], string> = { queue: "Review queue", mine: "My cases", all: "All customers", groups: "Linked groups" };
/** The Cases list a link to this page came from: its query string, carried in `from` (written by Cases.tsx, listOrigin). */
export function originOf(from: string | null): Origin | null {
  if (from === null) return null;
  const query = new URLSearchParams(from);
  const asked = query.get("view") ?? "queue";
  const view = (asked in VIEW_NAME ? asked : "queue") as Origin["view"];
  // the chosen group is which list is shown, not a filter on it
  const filtered = [...query.keys()].some((name) => name !== "view" && !(view === "groups" && (name === "group" || name === "community_id")));
  return { query: query.toString(), view, name: VIEW_NAME[view], filtered };
}

type Listed = { id: string; hasCase: boolean };
const NO_FILTER: CustomerFilters = {
  review_only: true, eligibility: "all", search: "", evidence: "", disposition: "all", comparison: "all", wardrobing: "all", community: "all",
  community_id: "", tier: "all", gate: "all", state: "all", history: "all",
};
/** The customers of that list, in its order, read with the filters the Cases page reads them with (Cases.tsx, CaseList,
 *  MyCases and Groups; kept in step with it by hand). At most 500 are read. */
export async function originList(runId: string, origin: Origin, fallback: boolean): Promise<Listed[]> {
  const q = new URLSearchParams(origin.query);
  const customers = (filters: Partial<CustomerFilters>) =>
    allPages((cursor) => api.customers(runId, filters, cursor, 100), 5).then((items) => items.map((c) => ({ id: c.customer_id, hasCase: isCase(c) })));
  if (origin.view === "mine") return customers({ review_only: false, mine: true });
  const tier = (q.get("tier") ?? "all") as CustomerFilters["tier"];
  if (origin.view === "all") return customers({ ...NO_FILTER, review_only: false, search: q.get("search") ?? "", tier });
  if (origin.view === "groups") {
    const groups = (await api.communities(runId)).items;
    const wanted = q.get("group") ?? q.get("community_id");
    const chosen = groups.find((g) => g.id === wanted) ?? groups[0];
    return (chosen?.members ?? []).map((m) => ({ id: m.customer_id, hasCase: m.selected_for_review }));
  }
  const comparison = (q.get("comparison") ?? "all") as CustomerFilters["comparison"];
  const show = q.get("show") ?? (comparison !== "all" || q.get("community_id") || q.get("state") ? "all" : "review");
  return customers({
    ...NO_FILTER,
    review_only: show === "review",
    eligibility: show === "insufficient" ? "insufficient_history" : show === "eligible" || show === "cleared" ? "eligible" : "all",
    cleared_heavy: show === "cleared",
    search: q.get("search") ?? "",
    evidence: q.get("evidence") ?? "",
    disposition: (q.get("disposition") ?? "all") as CustomerFilters["disposition"],
    comparison: fallback ? "all" : comparison,
    wardrobing: (q.get("wardrobing") ?? "all") as CustomerFilters["wardrobing"],
    community: (q.get("community") ?? "all") as CustomerFilters["community"],
    community_id: q.get("community_id") ?? "",
    tier,
    gate: (q.get("gate") ?? "all") as CustomerFilters["gate"],
    state: (q.get("state") ?? "all") as CustomerFilters["state"],
    history: (q.get("history") ?? "all") as NonNullable<CustomerFilters["history"]>,
  });
}

// ---------------------------------------------------------------- head: where the review stands
/** A case exists for a customer in the review queue, or one a reviewer acted on. An unranked or logged customer has none. */
const isCase = (c: Pick<Customer, "selected_for_review" | "workflow">) => hasCase(c) && (c.selected_for_review || c.workflow.state !== "new");

/** The case's progress as steps with one caption. A case cleared from review never passed through an escalation, so that
 *  step is left out. A customer without a case gets one sentence instead, with why it is not in the queue. */
function Progress({ data }: { data: Case }) {
  const { run } = useWorkspace();
  const c = data.customer;
  const w = c.workflow;
  const earlier = earlierDecisionNote(c);
  const note = [workflowNote(c), historyNote(c), earlier ? `earlier: ${earlier}` : null].filter(Boolean).join(" / ");
  const caption = note && (
    <small className="muted">
      {note}
      {earlier && <Info text="A decision on an earlier dataset belongs to that dataset; this dataset's review starts on its own." />}
    </small>
  );
  if (!isCase(c)) {
    const ranked = c.eligibility_status === "eligible";
    const heavy = ranked && run ? clearedHeavyReturner(c, run) : false;
    const absent = c.absent_signals?.length ? `Not observed for this customer: ${notObserved(c)}.` : "";
    return (
      <div className="case-progress">
        <span className="case-outside">
          <strong>{ranked ? `Not in the review queue${heavy ? ", although a heavy returner" : ""}` : "Not ranked: too little history"}</strong>
          {ranked && c.cleared_reason ? `: ${CLEARED_REASON[c.cleared_reason]}` : ""}
          <Info
            text={
              ranked
                ? `The run left this customer outside the review queue, so there is no case. ${absent} You can still record whether you agree.`.replace(/ {2,}/g, " ")
                : `Fewer than three mature sale lines (${plural(c.support_counts.mature_sale_lines, "mature sale line")} here), so the run gives no score and there is no case. The evidence can still be read.`
            }
          />
        </span>
        {caption}
      </div>
    );
  }
  const cleared = w.state === "closed" && w.outcome === "cleared";
  const closed = w.state === "closed" ? (w.outcome === "confirmed" ? "Closed: confirmed" : w.outcome === "not_confirmed" ? "Closed: not confirmed" : w.outcome === "cleared" ? "Closed: cleared" : "Closed") : "Closed";
  const steps = cleared ? [STATE_LABEL.new, "In Review", closed] : [STATE_LABEL.new, "In Review", "Escalated", closed];
  const current = w.state === "new" || w.state === "auto_logged" ? 0 : w.state === "in_review" ? 1 : w.state === "escalated" ? 2 : steps.length - 1;
  // green for a confirmed outcome only, orange while escalated; cleared and not confirmed stay neutral
  const tone = w.state === "escalated" ? "flag" : w.state === "closed" && w.outcome === "confirmed" ? "ok" : undefined;
  return (
    <div className="case-progress">
      <Steps steps={steps} current={current} label={`Case progress: ${w.state === "closed" ? closed : STATE_LABEL[w.state]}`} tone={tone} />
      {caption}
    </div>
  );
}

const DECIDED = new Set(["clear", "escalate", "close", "feedback"]);
/** A callout only for what was just recorded (with the way on to the next case) or for a permission the reader lacks. */
function HeadNotice({ data, recorded, next }: { data: Case; recorded: string | null; next: { to: string; name: string } | null }) {
  const { me, can } = useSession();
  const w = data.customer.workflow;
  const lines: ReactNode[] = [];
  if (recorded) {
    lines.push(
      <span role="status" className="case-recorded">
        <strong>{RECORDED[recorded] ?? `Recorded: ${label(recorded)}`}.</strong>
        {DECIDED.has(recorded) && next && (
          <Link className="button primary" to={next.to}>
            Next: {next.name} &rarr;
          </Link>
        )}
      </span>,
    );
  }
  if (!can("review")) {
    lines.push(
      <>
        Signed in as {me.display_name} ({me.roles.join(", ")}): you can read this case. Notes and decisions need the reviewer or approver role.
      </>,
    );
  } else if (w.state === "escalated" && !can("decide")) {
    lines.push("Closing an escalated case needs the approver (lead) role.");
  }
  if (!lines.length) return null;
  return (
    <Callout>
      {lines.map((line, index) => (
        <div key={index}>{line}</div>
      ))}
    </Callout>
  );
}

// ---------------------------------------------------------------- the customer strip
function CustomerStrip({ data, open }: { data: Case; open: (tab: Tab) => void }) {
  const { fallback, run } = useWorkspace();
  const c = data.customer;
  const b = c.basket_expectation;
  const counts = c.support_counts;
  const requested = b ? b.actual_units : counts.mature_requested_units;
  const purchased = b ? b.purchased_units : counts.mature_purchased_units;
  const rate = valueOf(data, "raw_return_rate") ?? rawRate(c);
  const expected = valueOf(data, "expected_return_rate") ?? (b && purchased ? b.expected_units / purchased : null);
  const refunded = c.refunded_inr ?? null;
  const onClaims = c.claim_refunded_inr ?? null;
  const claimShare = refunded && onClaims !== null ? onClaims / refunded : null;
  const group = data.community;
  const scoreName = fallback ? "Return-rate percentile" : "Risk score";
  const place = c.rank
    ? `rank ${number(c.rank)}${run?.eligible_count ? ` of ${number(run.eligible_count)}` : ""}`
    : `${plural(counts.mature_sale_lines, "mature sale line")}: too little history to rank`;
  // every tile carries one short note line; the longer wording is read out with the tile and is in its help
  const shortPlace = c.rank ? `rank ${number(c.rank)}` : "too little history to rank";
  // where the queue starts, on the same 0 to 100 scale, when this is the workspace's run and it has a cut
  const cut = run && run.run_id === data.run_id && !fallback ? run.threshold_score : null;
  return (
    <section className="tiles case-strip" aria-label="Customer at a glance">
      <Tile
        name={scoreName}
        help={`${SCORE_HELP} Higher is more unusual among customers seen before. The level follows the rank, not the score alone: Critical and High are the customers in the review queue, which is filled from rank 1 down to the review budget${cut !== null && cut !== undefined ? ` (the line on the bar, a score of ${cut.toFixed(1)} in this dataset)` : ""}, so a high score outside the queue still reads Medium or Low.`}
        label={`${scoreName} ${c.risk_score === null ? "not available" : c.risk_score.toFixed(1) + " of 100"}${c.tier ? `, ${TIER_LABEL[c.tier]}` : ""}, ${place}. Open Evidence`}
        value={
          <>
            {c.risk_score === null ? "n/a" : c.risk_score.toFixed(1)} {c.risk_score !== null && <span className="unit">/ 100</span>} <TierBadge tier={c.tier} />
          </>
        }
        note={cut !== null && cut !== undefined && c.rank ? `${shortPlace} · queue from ${cut.toFixed(1)}` : shortPlace}
        onClick={() => open("evidence")}
      >
        <Meter value={c.risk_score === null ? null : c.risk_score / 100} mark={cut !== null && cut !== undefined ? cut / 100 : null} />
      </Tile>
      <Tile
        name="Return rate"
        help="Units requested for return over units bought, on mature sale lines. The line is the rate expected from other customers who bought the same products."
        label={`Return rate ${percent(rate, 0)}, expected ${percent(expected, 0)}. Open Returns`}
        value={percent(rate, 0)}
        note={expected === null ? "no expectation yet" : `line: expected ${percent(expected, 0)}`}
        onClick={() => open("returns")}
      >
        <Meter value={rate} mark={expected} tone="accent" />
      </Tile>
      <Tile
        name="Returned of ordered"
        help="Units requested for return of the units bought, on mature sale lines. Rejected requests count; withdrawn ones do not."
        label={`Returned ${number(requested)} of ${number(purchased)} units ordered. Open Returns`}
        value={
          <>
            {number(requested)} / {number(purchased)} <span className="unit">units</span>
          </>
        }
        note="on mature sale lines"
        onClick={() => open("returns")}
      >
        <Meter value={purchased ? requested / purchased : null} />
      </Tile>
      <Tile
        name="Refunded"
        help="Refunds paid on this customer's refunded return lines in the dataset. The bar is the part paid on transaction claims, where no item comes back to inspect. Withdrawn and rejected requests carry no refund."
        label={`Refunded ${refunded === null ? "not available" : rupees(refunded) || "INR 0"}${onClaims !== null ? `, ${rupees(onClaims) || "INR 0"} of it on claims` : ""}. Open Returns`}
        value={refunded === null ? "n/a" : rupees(refunded) || "INR 0"}
        note={onClaims === null ? "on claims: not available" : `on claims: ${rupees(onClaims) || "INR 0"}${claimShare !== null ? ` (${percent(claimShare, 0)})` : ""}`}
        onClick={() => open("returns")}
      >
        <Meter value={claimShare} />
      </Tile>
      <Tile
        name="Linked accounts"
        help="Accounts that share two or more identifier types with this one, this customer included. Membership is evidence about a relationship."
        label={`Linked accounts: ${group ? `${group.size}, ${kindLabel(group.kind)}, ${group.selected_count} in the review queue` : c.community ? `${c.community.size}, ${kindLabel(c.community.kind)}` : "none"}. Open Linked accounts`}
        value={
          group || c.community ? (
            <>
              {number((group ?? c.community)!.size)} <Badge text={kindLabel((group ?? c.community)!.kind)} tone={(group ?? c.community)!.kind === "ring" ? "amber" : "gray"} />
            </>
          ) : (
            "None"
          )
        }
        note={group ? "orange: in the review queue" : c.community ? "members not listed" : "no shared identifiers"}
        onClick={() => open("linked")}
      >
        <span className="case-dots" aria-hidden="true">
          {(group?.members ?? []).slice(0, 14).map((m) => (
            <span key={m.customer_id} className={"dot" + (m.selected_for_review ? " on" : "")} />
          ))}
        </span>
      </Tile>
    </section>
  );
}

// ---------------------------------------------------------------- page
export function CustomerCase() {
  const { runId = "", customerId = "" } = useParams();
  const { run, experiment, dataset, fallback } = useWorkspace();
  const { can } = useSession();
  const [detail] = useModelDetail();
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab") ?? "";
  const tab: Tab = (TABS as readonly string[]).includes(asked) ? (asked as Tab) : TAB_ALIAS[asked] ?? "evidence";
  const from = params.get("from");
  const origin = originOf(from);
  // "flagged" is the word an older address used for the same filter
  const checkOnly = params.get("lines") === "check" || params.get("lines") === "flagged";
  /** The address of a tab of a case, keeping where the reader came from. */
  const query = (name: Tab, check = false) => {
    const next: Record<string, string> = {};
    if (name !== "evidence") next.tab = name;
    if (check) next.lines = "check";
    if (from !== null) next.from = from;
    return next;
  };
  const openTab = (name: Tab, check = false) => setParams(query(name, check), { replace: true });
  const state = useLoad(() => api.customerCase(runId, customerId), [runId, customerId]);
  const extras = useLoad(async () => {
    const distribution = await api.scoreDistribution(runId).catch(() => null);
    // the open run is the workspace's when their ids agree; only then is its world known here
    const world = run?.run_id === runId ? run.world_id : null;
    const curves = experiment && mayHaveCurves(experiment, world) ? await api.curves(experiment.experiment_id, runId).catch(() => null) : null;
    return { distribution, curves };
  }, [runId, experiment?.experiment_id, run?.run_id]);
  const data = state.data;
  const c = data?.customer;
  const reviewer = can("review");
  const workflowState = c?.workflow.state;
  // with `from`: the list the reader came from, read once, so the pager stays after a decision takes this case out of it
  const listed = useLoad(() => (origin ? originList(runId, origin, fallback).catch(() => []) : Promise.resolve([])), [runId, from, fallback]);
  // without it: the reader's own active cases, read again when this case changes state, because that changes the list
  const mine = useLoad(
    () =>
      !origin && reviewer && workflowState
        ? allPages((cursor) => api.customers(runId, { review_only: false, mine: true }, cursor, 100), 5).then((items) => items.map((item) => ({ id: item.customer_id, hasCase: true })), () => [])
        : Promise.resolve([] as Listed[]),
    [runId, reviewer, workflowState, from],
  );
  const [deciding, setDeciding] = useState(false);
  const [recorded, setRecorded] = useState<string | null>(null);
  useEffect(() => {
    setDeciding(false);
    setRecorded(null);
  }, [runId, customerId]);
  const configHash = experiment && run && experiment.selected_model_id === run.model_id ? experiment.config_hash : null;
  const list = (origin ? listed.data : mine.data) ?? [];
  const at = list.findIndex((item) => item.id === customerId);
  const cases = `/runs/${runId}/customers`;
  const neighbour = (step: number) => {
    const item = at >= 0 ? list[at + step] : undefined;
    if (!item) return null;
    const search = new URLSearchParams(query(tab)).toString();
    return { to: `${cases}/${item.id}${search ? `?${search}` : ""}`, name: item.hasCase && data ? caseId(item.id, data.cutoff) : `Customer ${item.id}` };
  };
  const previous = neighbour(-1);
  const next = neighbour(1);
  const back = origin
    ? { to: origin.query ? `${cases}?${origin.query}` : cases, name: origin.name + (origin.filtered ? " (filtered)" : "") }
    : at >= 0
      ? { to: `${cases}?view=mine`, name: "My cases" }
      : { to: cases, name: "Cases" };
  const pagerName = origin ? origin.name + (origin.filtered ? " (filtered)" : "") : "My active cases";
  const named = c && data && isCase(c) ? caseId(customerId, data.cutoff) : null;
  const contact = c ? [c.contact.region ? label(c.contact.region) : null, c.contact.email, c.contact.phone].filter(Boolean) : [];
  const done = (kind: string) => {
    setDeciding(false);
    setRecorded(kind);
    state.reload();
  };
  const tabKeys = (event: KeyboardEvent) => {
    // the tabs pattern: Left and Right move between tabs and select the one that gets focus
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
    const here = TABS.indexOf(tab);
    const to = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : (here + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
    event.preventDefault();
    openTab(TABS[to]);
    document.getElementById(tabId(TABS[to]))?.focus();
  };
  const counts: Partial<Record<Tab, number>> = data ? { notes: data.reviews.length, returns: data.timeline.filter(isReturn).length } : {};
  return (
    <div className={"case-page" + (deciding ? " deciding" : "")}>
      <div className="case-top">
        <Link className="button back" to={back.to}>
          &larr; {back.name}
        </Link>
        {at >= 0 && (
          <nav className="pager" aria-label={`Cases in ${pagerName}`}>
            {previous ? (
              <Link className="button" to={previous.to} aria-label={`Previous: ${previous.name}`}>
                &larr;
              </Link>
            ) : (
              <span className="button" aria-disabled="true">
                &larr;
              </span>
            )}
            <span>
              {at + 1} of {number(list.length)} in {pagerName}
            </span>
            {next ? (
              <Link className="button" to={next.to} aria-label={`Next: ${next.name}`}>
                &rarr;
              </Link>
            ) : (
              <span className="button" aria-disabled="true">
                &rarr;
              </span>
            )}
          </nav>
        )}
      </div>
      <PageTitle
        title={named ?? `Customer ${customerId}`}
        help="Investigation details: observed evidence for a human reviewer; it is not a finding of misconduct."
        crumbs={
          <>
            <Link to={back.to}>{origin ? back.name : "Cases"}</Link> / Investigation details
          </>
        }
      >
        {named ? `Customer ${customerId}` : "No case"} <CopyId id={customerId} showId={false} />
        {contact.length ? ` / ${contact.join(" / ")}` : c && detail ? " / region, email and phone are not in this dataset" : ""}
        {data ? ` / Data as of ${snapshotDate(data.cutoff)}` : ""}
      </PageTitle>
      <LoadState state={state} />
      {data && c && (
        <>
          <div className="case-bar">
            <Progress data={data} />
            <div className="case-bar-actions">
              {reviewer && (
                <button type="button" className="primary" aria-haspopup="dialog" aria-expanded={deciding} onClick={() => setDeciding(true)}>
                  {actionLabel(c, can("decide"))}
                </button>
              )}
              {can("export") && (
                <button
                  type="button"
                  onClick={() => {
                    // a plain-text hand-off for the returns-policy or service team, built from what this page shows
                    const blob = new Blob([caseSummary(data)], { type: "text/plain;charset=utf-8" });
                    const link = document.createElement("a");
                    link.href = URL.createObjectURL(blob);
                    link.download = `arai-${named ?? c.customer_id}.txt`;
                    link.click();
                    URL.revokeObjectURL(link.href);
                  }}
                >
                  Download case summary
                </button>
              )}
            </div>
          </div>
          <HeadNotice data={data} recorded={recorded} next={next} />
          <CustomerStrip data={data} open={openTab} />
          <div className="tabs" role="tablist" aria-label="Investigation details" onKeyDown={tabKeys}>
            {TABS.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                id={tabId(name)}
                aria-controls="case-panel"
                aria-selected={tab === name}
                tabIndex={tab === name ? 0 : -1}
                className={tab === name ? "active" : undefined}
                onClick={() => openTab(name)}
              >
                {TAB_LABEL[name]}
                {counts[name] !== undefined && <span className="tab-count">{counts[name]}</span>}
              </button>
            ))}
          </div>
          <div id="case-panel" role="tabpanel" aria-labelledby={tabId(tab)}>
            {tab === "evidence" && (
              <>
                <div className="grid even">
                  <Drivers data={data} />
                  <Patterns data={data} />
                </div>
                <LinesToCheck data={data} runId={runId} onSeeLines={() => openTab("returns", true)} />
                {wardrobingFired(data) ? (
                  <div className="grid even case-start">
                    <MemoPanel data={data} />
                    <Wardrobing data={data} />
                  </div>
                ) : (
                  <MemoPanel data={data} />
                )}
                {detail && <Slider data={data} distribution={extras.data?.distribution ?? null} curves={extras.data?.curves ?? null} />}
                <p className="small manifest" hidden={!detail}>
                  Run {run?.run_id ?? runId} / bundle {run?.model_id ?? ""} / source {data.world_id}
                  {configHash ? ` / config ${configHash.slice(0, 16)}` : ""}
                  {dataset ? ` / dataset ${dataset.manifest_hash.slice(0, 16)}` : ""}
                  {data.memo.generated_at ? ` / memo ${ist(data.memo.generated_at)}` : ""}
                </p>
              </>
            )}
            {tab === "linked" && <LinkedTab data={data} runId={runId} />}
            {tab === "history" && <HistoryTab data={data} />}
            {tab === "notes" && <NotesTab data={data} runId={runId} form={reviewer ? <NoteForm data={data} runId={runId} onDone={done} /> : undefined} />}
            {tab === "returns" && <ReturnsTab data={data} runId={runId} checkOnly={checkOnly} onFilter={(on) => openTab("returns", on)} />}
          </div>
          {deciding && (
            <SidePanel title={`Decision: ${named ?? c.customer_id}`} onClose={() => setDeciding(false)}>
              <Decision data={data} runId={runId} onDone={done} />
            </SidePanel>
          )}
        </>
      )}
    </div>
  );
}
