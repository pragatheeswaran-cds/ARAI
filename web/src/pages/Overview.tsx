import { useState } from "react";
import { Link } from "react-router-dom";
import { api, type Customer, type RunInsights } from "../api";
import { useWorkspace } from "../App";
import { LineChart, SLATE } from "../components/charts";
import { CustomerTable, tagLabel } from "../components/CustomerTable";
import { Badge, Callout, Info, LoadState, MeterRow, PageTitle, Panel, Row, Split, Stat, Tile, ist, label, number, percent, plural, rupees, useLoad, useModelDetail } from "../components/ui";
import { TIER_HELP, TIER_LABEL, change, inrShort, mayHaveCurves, periods, snapshotDate } from "../derive";
import "../styles/dashboard.css";

const RANGES: [number, string][] = [
  [30, "Last 30 days"],
  [90, "Last 90 days"],
  [180, "Last 180 days"],
  [365, "Last 365 days"],
  [0, "Whole history"],
];
const FLAG = "#b8520a"; // --flag, as a literal: an SVG stroke attribute does not read a custom property
const CLOSED_PAGES = 40; // closed cases read for the funnel's refund values: 40 pages of 50

// ---------------------------------------------------------------- arithmetic (pure, tested in Overview.test.tsx)
type Daily = RunInsights["daily"];
export type OutcomeCounts = RunInsights["counts"]["outcomes"];
/** A closed case as the funnel reads it: how it ended and what the customer was refunded. */
export type ClosedCase = { selected_for_review: boolean; refunded_inr?: number | null; workflow: Pick<Customer["workflow"], "state" | "outcome"> };

/** Below this many decided cases a share of them is noise, and the screen gives the counts in words instead of a percentage. */
export const MIN_DECIDED = 30;

export type Outcomes = { confirmed: number; notConfirmed: number; decided: number; escalated: number; undecided: number; rate: number | null; enough: boolean };
/** Review outcomes of one queue. A case counts only once a reviewer closed it: confirmed (closed as confirmed after an
 *  escalation) or not (cleared by the analyst, or closed as not confirmed after an escalation). Everything else in the
 *  queue is undecided and in neither side of the rate; that includes the escalated cases, which are the ones most likely
 *  to end as confirmed, so their count is always stated beside the decided ones. */
export function reviewOutcomes(outcomes: OutcomeCounts, queue: number, escalated = 0): Outcomes {
  const confirmed = outcomes.confirmed;
  const notConfirmed = outcomes.cleared + outcomes.not_confirmed;
  const decided = confirmed + notConfirmed;
  return { confirmed, notConfirmed, decided, escalated, undecided: Math.max(0, queue - decided), rate: decided ? notConfirmed / decided : null, enough: decided >= MIN_DECIDED };
}

/** "Cleared or not confirmed, share of decided" as the screen states it: a percentage only from MIN_DECIDED decided cases
 *  on, the counts in words below that. */
export function clearedShare(o: Outcomes): { value: string; note: string } {
  const waiting = o.escalated === 1 ? "1 escalated awaits an outcome" : `${number(o.escalated)} escalated await an outcome`;
  if (!o.decided) return { value: "n/a", note: `no case decided yet · ${waiting}` };
  const counted = `${number(o.notConfirmed)} of ${number(o.decided)} decided ${o.notConfirmed === 1 ? "was" : "were"} cleared or not confirmed`;
  if (!o.enough) return { value: "n/a", note: `${counted} · ${waiting} · too few for a rate (needs ${MIN_DECIDED})` };
  return { value: percent(o.rate), note: `${counted} · ${waiting}` };
}

export type FunnelStep = { key: "all" | "queue" | "decided" | "confirmed"; name: string; customers: number | null; inr: number | null; share: number | null; help: string };

/** Customers, and the refunds paid to them over the dataset's whole history, by where their review stands. One unit on
 *  every row. `daily` gives all refunds (null when the run stored no daily figures); `queue` is the review queue with the
 *  refunds the run totalled for it; `closed` is every closed case, or null when they could not all be read: the counts
 *  then come from `outcomes` and the refunds are left out rather than understated. A share is of all refunds. */
export function funnel(input: { customers: number | null; daily: Daily | null; queue: { customers: number; refunded_inr: number | null }; closed: ClosedCase[] | null; outcomes: OutcomeCounts }): FunnelStep[] {
  const { daily, queue, closed, outcomes } = input;
  const refunded = daily ? daily.reduce((total, d) => total + d.refunded_inr, 0) : null;
  const share = (inr: number | null) => (inr === null || refunded === null || refunded <= 0 ? null : Math.min(1, inr / refunded));
  const decidedCases = closed?.filter((c) => c.selected_for_review && c.workflow.state === "closed") ?? null;
  const confirmedCases = decidedCases?.filter((c) => c.workflow.outcome === "confirmed") ?? null;
  // one case without a refund figure (a run scored before refunds were stored) makes the total unknown, not smaller
  const paid = (cases: ClosedCase[] | null) =>
    cases === null || cases.some((c) => c.refunded_inr === null || c.refunded_inr === undefined) ? null : cases.reduce((total, c) => total + (c.refunded_inr as number), 0);
  const decided = paid(decidedCases);
  const confirmed = paid(confirmedCases);
  return [
    { key: "all", name: "All customers", customers: input.customers, inr: refunded, share: share(refunded), help: "Every customer in this dataset, ranked or not, and every refund paid on their return lines." },
    { key: "queue", name: "In the review queue", customers: queue.customers, inr: queue.refunded_inr, share: share(queue.refunded_inr), help: "Customers selected for review in this dataset, and all refunds paid to them. Selected means worth a look, not proven." },
    {
      key: "decided", name: "Decided by a reviewer", customers: decidedCases ? decidedCases.length : outcomes.cleared + outcomes.confirmed + outcomes.not_confirmed, inr: decided, share: share(decided),
      help: "Customers in the queue whose case a reviewer closed, whatever the outcome, and all refunds paid to them.",
    },
    {
      key: "confirmed", name: "Closed as confirmed", customers: confirmedCases ? confirmedCases.length : outcomes.confirmed, inr: confirmed, share: share(confirmed),
      help: "Of the decided, the customers whose case was closed as confirmed after an escalation, and all refunds paid to them over the dataset's history. Not a measured loss.",
    },
  ];
}

/** A funnel row's figures in words: customers, refunds, share of all refunds. Nothing is estimated. */
export function funnelValue(step: FunnelStep): string {
  return [
    step.customers === null ? "customers not counted" : plural(step.customers, "customer"),
    step.inr === null ? "refunds not totalled" : rupees(step.inr),
    step.key === "all" || step.share === null ? null : `${percent(step.share)} of all refunds`,
  ].filter(Boolean).join(" · ");
}

/** Every closed case of the queue, or null when more remain than are read (the funnel then shows counts without refunds). */
async function closedCases(runId: string): Promise<Customer[] | null> {
  const items: Customer[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < CLOSED_PAGES; page++) {
    const result = await api.customers(runId, { review_only: true, state: "closed" }, cursor, 50);
    items.push(...result.items);
    cursor = result.next_cursor;
    if (!cursor) return items;
  }
  return null;
}

// ---------------------------------------------------------------- pieces
const points = (delta: number | null) => (delta === null ? null : (delta >= 0 ? "+" : "") + (delta * 100).toFixed(1) + " pp");
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null);
const total = (daily: Daily, pick: (d: Daily[number]) => number) => daily.reduce((sum, d) => sum + pick(d), 0);

export function Overview() {
  const { run, runs, dataset, experiment, fallback, health } = useWorkspace();
  const lists = useLoad(async () => {
    if (!run || run.status !== "succeeded") return null;
    const [next, modelOnly, baselineOnly] = await Promise.all([
      api.customers(run.run_id, { review_only: true, state: "new" }, null, 5),
      fallback ? null : api.customers(run.run_id, { review_only: false, comparison: "model_only" }, null, 5),
      fallback ? null : api.customers(run.run_id, { review_only: false, comparison: "baseline_only" }, null, 5),
    ]);
    return { next: next.items, modelOnly: modelOnly?.items ?? [], baselineOnly: baselineOnly?.items ?? [] };
  }, [run?.run_id, run?.status, fallback]);

  const [range, setRange] = useState(30);
  const [detail] = useModelDetail(); // the comparison with benchmark labels is model detail, not day-to-day operation
  const dashboard = useLoad(async () => {
    if (!run || run.status !== "succeeded") return null;
    const [insights, curves, closed, earlier] = await Promise.all([
      api.insights(run.run_id),
      experiment && mayHaveCurves(experiment, run.world_id) ? api.curves(experiment.experiment_id, run.run_id, 2000).catch(() => null) : null,
      closedCases(run.run_id).catch(() => null), // without them the funnel still shows its counts
      run.previous_snapshot ? api.insights(run.previous_snapshot.run_id).catch(() => null) : null, // the previous dataset, for the comparisons only
    ]);
    return { insights, curves, closed, earlier };
  }, [run?.run_id, run?.status, run?.previous_snapshot?.run_id, experiment?.experiment_id]);

  if (!run) {
    const waiting = runs.filter((r) => r.status === "queued" || r.status === "running").length;
    return (
      <>
        <PageTitle title="Dashboard">No scored run is available yet.</PageTitle>
        <Panel>
          <div className="empty">
            {waiting ? `${plural(waiting, "run")} ${waiting === 1 ? "is" : "are"} still being scored.` :"Register a dataset and score it to see customers, styles and evidence."}
            <p>
              <Link className="button primary" to="/datasets">
                Open datasets &amp; runs
              </Link>
            </p>
            {health && !health.scoring_ready && <p>No valid scoring bundle is active, so scoring is blocked.</p>}
          </div>
        </Panel>
      </>
    );
  }

  const cases = `/runs/${run.run_id}/customers`;
  const eligible = run.eligible_count ?? 0;
  const selected = run.selected_count ?? 0;
  const evaluation = !experiment ? "No experiment published" : `${label(experiment.selection_status)} / final test ${label(experiment.final_test_status)}`;
  const insights = dashboard.data?.insights ?? null;
  const earlier = dashboard.data?.earlier ?? null;
  const curves = dashboard.data?.curves ?? null;
  const counts = insights?.counts ?? null;
  const end = (insights?.daily.at(-1)?.date ?? run.cutoff.slice(0, 10)) as string;
  const period = insights ? periods(insights.daily, end, range) : null;
  const now = period?.current ?? null;
  const before = period?.previous ?? null;
  const lineRate = now ? ratio(now.flagged_return_lines, now.return_lines) : null;
  const lineRateBefore = before ? ratio(before.flagged_return_lines, before.return_lines) : null;
  const refundRate = now ? ratio(now.flagged_refunded_inr, now.refunded_inr) : null;
  const refundRateBefore = before ? ratio(before.flagged_refunded_inr, before.refunded_inr) : null;
  const rangeText = (RANGES.find(([days]) => days === range)?.[1] ?? "").toLowerCase();
  const versus = range ? `vs. previous ${range} days` : "";
  const against = (text: string | null) => [text, text ? versus : ""].filter(Boolean).join(" ") || undefined;
  const short = (date: string) => new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
  const previous = run.previous_snapshot;
  const previousRun = previous ? runs.find((r) => r.run_id === previous.run_id) ?? null : null;
  const refunds = run.refunds ?? null;
  const refundTop = refunds ? Math.max(refunds.review_set.refunded_inr, fallback ? 0 : refunds.rule_set.refunded_inr) : 0;
  // the whole dataset: its first day to the day the data is as of
  const history = dataset ? `${ist(dataset.history_start + "T12:00:00Z", false)} to ${snapshotDate(run.cutoff)}` : `up to ${snapshotDate(run.cutoff)}`;
  const sums = (daily: Daily) => ({ lines: total(daily, (d) => d.return_lines), refunded: total(daily, (d) => d.refunded_inr), ordered: total(daily, (d) => d.order_value_inr), queueRefunded: total(daily, (d) => d.flagged_refunded_inr) });
  const whole = insights?.available ? sums(insights.daily) : null;
  const wholeBefore = earlier?.available ? sums(earlier.daily) : null;
  const since = (text: string | null) => (text && previous ? `${text} vs. previous dataset (${snapshotDate(previous.cutoff)})` : null);
  const notes = (...parts: (string | null)[]) => parts.filter(Boolean).join(" · ") || undefined;
  const refundShare = whole ? ratio(whole.refunded, whole.ordered) : null;
  const refundShareBefore = wholeBefore ? ratio(wholeBefore.refunded, wholeBefore.ordered) : null;
  const outcomes = counts ? reviewOutcomes(counts.outcomes, selected, counts.states.escalated ?? 0) : null;
  const cleared = outcomes ? clearedShare(outcomes) : null;
  const outcomesBefore = earlier && previous ? reviewOutcomes(earlier.counts.outcomes, previous.left + previous.repeat, earlier.counts.states.escalated ?? 0) : null;
  const clearedBefore = outcomesBefore ? clearedShare(outcomesBefore) : null;
  const allCustomers = run.eligible_count !== null && run.excluded_count !== null ? run.eligible_count + run.excluded_count : dataset?.customer_count ?? null;
  const steps = counts
    ? funnel({
        customers: allCustomers,
        daily: insights?.available ? insights.daily : null,
        queue: { customers: selected, refunded_inr: refunds ? refunds.review_set.refunded_inr : whole ? whole.queueRefunded : null },
        closed: dashboard.data?.closed ?? null,
        outcomes: counts.outcomes,
      })
    : null;
  const atBudget = curves && curves.review_budget ? [...curves.points].filter((p) => p.k <= (curves.review_budget as number)).at(-1) ?? null : null;
  const ranked = counts ? (["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).reduce((sum, tier) => sum + (counts.tiers[tier] ?? 0), 0) : 0;
  const patterns = counts
    ? [
        ...Object.entries(counts.tags)
          .sort((x, y) => y[1] - x[1])
          .map(([tag, value]) => ({ name: tagLabel(tag), value, to: `${cases}?evidence=${encodeURIComponent(tag)}` })),
        { name: "in a coordinated group", value: counts.in_ring, to: `${cases}?community=ring` },
        { name: "wardrobing indicator elevated", value: counts.wardrobing_elevated, to: `${cases}?wardrobing=elevated` },
      ]
    : [];
  const queueLines = insights ? insights.channels.reduce((sum, c) => sum + c.flagged_return_lines, 0) : 0;
  const categories = insights ? [...insights.categories].sort((x, y) => (y.return_rate ?? -1) - (x.return_rate ?? -1)) : [];

  return (
    <>
      <PageTitle title="Dashboard" help="Counts describe this dataset; they are not accuracy figures. A customer flagged for review is worth a look, not proven.">
        How much is returned and refunded, where the review queue stands and where to look first.
      </PageTitle>
      {run.warnings.length > 0 && (
        <div className="banner" role="status">
          {run.warnings.join(" ")}
        </div>
      )}
      <p className="dash-period">Whole dataset: {history}</p>
      <section className="tiles" aria-label="Returns and refunds over the whole dataset">
        <Tile
          name="Return rate, whole dataset"
          value={percent(run.mean_return_rate)}
          note={notes(
            run.eligible_requested_units !== null && run.eligible_purchased_units !== null ? `${number(run.eligible_requested_units)} of ${number(run.eligible_purchased_units)} units` : null,
            since(run.mean_return_rate !== null && previousRun && previousRun.mean_return_rate !== null ? points(run.mean_return_rate - previousRun.mean_return_rate) : null),
          )}
          help="Units requested back over units purchased, on the mature sale lines of the ranked customers. A customer's own rate is read against this figure."
        />
        {whole && (
          <>
            <Tile
              name="Return lines, whole dataset"
              value={number(whole.lines)}
              note={notes(since(change(whole.lines, wholeBefore?.lines)))}
              help="Every return line requested in this dataset, withdrawn requests left out."
            />
            <Tile
              name="Refunded, whole dataset"
              value={rupees(whole.refunded)}
              note={notes(since(change(whole.refunded, wholeBefore?.refunded)))}
              help="Refunds paid on return lines whose status is refunded, all customers."
            />
            <Tile
              name="Refunds as a share of order value, whole dataset"
              value={percent(refundShare)}
              note={notes(`${rupees(whole.refunded)} of ${rupees(whole.ordered)} ordered`, since(refundShare !== null && refundShareBefore !== null ? points(refundShare - refundShareBefore) : null))}
              help="Refunds paid over the value of all order lines, both summed over the dataset's days."
            />
          </>
        )}
      </section>
      <nav className="tiles" aria-label="Headline figures, each opening the cases it counts">
        <Tile
          to={`${cases}?show=eligible`}
          name="Customers ranked"
          value={number(eligible)}
          note={`${number(run.excluded_count)} more have too little history`}
          help="Customers with at least 3 mature sale lines; only they are ranked. The others are not ranked and never treated as low risk."
        />
        <Tile
          to={cases}
          name="In the review queue"
          value={number(selected)}
          note={eligible ? `${percent(selected / eligible)} of ranked customers` : "No ranked customer"}
          help={`Customers selected for review in this dataset.${run.review_budget !== null && eligible ? ` The review budget is ${number(run.review_budget)} of the ${number(eligible)} ranked customers.` : ""}`}
        />
        {counts && (
          <>
            <Tile to={`${cases}?show=review&state=new`} name="Not started" value={number(counts.states.new ?? 0)} note="no reviewer has opened them" help="Cases in the queue that no reviewer has opened yet." />
            <Tile to={`${cases}?show=review&state=in_review`} name="In review" value={number(counts.states.in_review ?? 0)} note="opened by a reviewer" help="Cases a reviewer has opened and not yet cleared or escalated." />
            <Tile to={`${cases}?show=review&state=escalated`} name="Escalated" value={number(counts.states.escalated ?? 0)} note="waiting for an outcome" help="Cases handed to the investigation team and not yet closed." />
          </>
        )}
        {refunds && (
          <Tile
            to={cases}
            name="Refunds paid to customers in the queue, whole dataset"
            value={rupees(refunds.review_set.refunded_inr)}
            note={`${rupees(refunds.review_set.claim_refunded_inr)} on transaction claims`}
            help="All refunds paid to the customers in the queue: observed money, not the amount in question and not a loss. A refund on a transaction claim (item not received, empty package, missing parts, wrong item sent) is money paid where no item came back to inspect; it is not proof of anything."
          />
        )}
      </nav>
      <LoadState state={dashboard} />
      {insights && counts && outcomes && cleared && (
        <>
          {!insights.available && (
            <Callout>This run was scored before daily figures were stored. Score the dataset again (Datasets) to see refund totals, trends and channels.</Callout>
          )}
          <div className="grid even">
            {steps && (
              <Panel
                title={`Refunds paid, by where the customer's review stands (${history})`}
                help="Every row counts customers and the refunds paid to them over the dataset's whole history. Each bar is that row's refunds as a share of all refunds in the dataset. A row is a part of the row above it."
              >
                <p className="dash-caveat">All refunds paid to these customers, not the amount in question.</p>
                <div className="stack dash-funnel">
                  {steps.map((step) => (
                    <MeterRow key={step.key} name={step.name} help={step.help} share={step.share} value={funnelValue(step)} />
                  ))}
                </div>
              </Panel>
            )}
            <Panel
              title="Review outcomes so far"
              help="Only cases a reviewer closed are decided: confirmed after an escalation, cleared by the analyst, or closed as not confirmed after an escalation. Undecided cases, the escalated ones among them, are in neither side of the share; the escalated are the likeliest to end as confirmed, so a share read early leans towards cleared."
            >
              <div className="stats dash-outcomes">
                <Stat name="Confirmed" value={number(outcomes.confirmed)} note={<Link to={`${cases}?show=review&state=closed`}>closed cases</Link>} help="Cases closed as confirmed after an escalation." />
                <Stat
                  name="Cleared or not confirmed"
                  value={number(outcomes.notConfirmed)}
                  note={outcomes.notConfirmed ? `${number(counts.outcomes.cleared)} cleared, ${number(counts.outcomes.not_confirmed)} not confirmed` : undefined}
                  help="Cases cleared by the analyst, or closed as not confirmed after an escalation."
                />
                <Stat
                  name="Undecided"
                  value={number(outcomes.undecided)}
                  note={`${number(outcomes.escalated)} escalated, awaiting an outcome`}
                  help="Cases in the queue with no decision yet: not started, in review or escalated."
                />
                <Stat
                  name="Cleared or not confirmed, share of decided"
                  value={cleared.value}
                  note={cleared.note}
                  help={`Cases cleared or not confirmed as a share of the decided cases. With fewer than ${MIN_DECIDED} decided cases no percentage is given.`}
                />
              </div>
              <Split
                label={`${outcomes.confirmed} confirmed, ${outcomes.notConfirmed} cleared or not confirmed, ${outcomes.undecided} undecided`}
                format={(value) => number(value)}
                parts={[
                  { name: "confirmed", value: outcomes.confirmed, color: "var(--ok)" },
                  { name: "cleared or not confirmed", value: outcomes.notConfirmed, color: "var(--muted)" },
                  { name: "undecided", value: outcomes.undecided, color: "var(--control)" },
                ]}
              />
              {previous && outcomesBefore && clearedBefore && (
                <p className="dash-versus">
                  Previous dataset ({snapshotDate(previous.cutoff)}): {outcomesBefore.enough ? `${clearedBefore.value} · ` : ""}
                  {clearedBefore.note}
                </p>
              )}
              {detail && curves && atBudget && atBudget.k > 0 && (
                <p className="dash-versus">
                  Benchmark precision at the review budget: {percent(atBudget.model_abusers_caught / atBudget.k)} ({number(atBudget.model_abusers_caught)} of the first {number(atBudget.k)} ranked customers carry a benchmark label). Measured on
                  benchmark data, not on reviewers' decisions.
                </p>
              )}
            </Panel>
          </div>
        </>
      )}
      <Panel title="Start here" help="The highest-ranked cases in the queue that no reviewer has opened yet.">
        <LoadState state={lists} empty={!!lists.data && lists.data.next.length === 0}>
          {selected ? "Every case in the queue has been started." : "No customer was selected for review in this run."}
        </LoadState>
        {lists.data && lists.data.next.length > 0 && <CustomerTable runId={run.run_id} customers={lists.data.next} fallback={fallback} compact />}
        <p className="dash-more">
          <Link className="button primary" to={cases}>
            Open the review queue
          </Link>
        </p>
      </Panel>
      {insights && counts && (
        <>
          <div className="grid auto">
            <Panel title="Risk level" help={`Every ranked customer by level, as a share of the ${number(ranked)} ranked. ${TIER_HELP}`}>
              <div className="stack">
                {(["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).map((tier) => (
                  <MeterRow
                    key={tier}
                    name={
                      <Link to={`${cases}?show=all&tier=${tier}`} aria-label={`${TIER_LABEL[tier]}: open these customers`}>
                        <Badge text={TIER_LABEL[tier]} className={`tier-${tier}`} />
                      </Link>
                    }
                    value={`${number(counts.tiers[tier] ?? 0)} · ${percent(ratio(counts.tiers[tier] ?? 0, ranked))}`}
                    share={ratio(counts.tiers[tier] ?? 0, ranked)}
                  />
                ))}
              </div>
            </Panel>
            <Panel title="Patterns in the queue" help={`Share of the ${number(selected)} customers selected for review with each observed pattern; a customer can show several.`}>
              <div className="stack">
                {patterns.map((pattern) => (
                  <MeterRow
                    key={pattern.name}
                    name={<Link to={pattern.to}>{pattern.name}</Link>}
                    value={`${number(pattern.value)} · ${percent(ratio(pattern.value, selected), 0)}`}
                    share={ratio(pattern.value, selected)}
                    tone="flag"
                  />
                ))}
              </div>
            </Panel>
            <Panel title="Returns by customers in the queue, by channel, whole dataset" help="Every return line of the customers in the review queue, over the dataset's whole history, by the channel of the return. Each bar is the channel's share of those lines; the last figure is the share of that channel's own return lines that came from customers in the queue.">
              {insights.channels.length ? (
                <div className="stack">
                  {insights.channels.map((channel) => (
                    <MeterRow
                      key={channel.channel}
                      name={label(channel.channel)}
                      value={`${plural(channel.flagged_return_lines, "line")} · ${percent(ratio(channel.flagged_return_lines, queueLines), 0)} · ${percent(ratio(channel.flagged_return_lines, channel.return_lines))} of the channel`}
                      share={ratio(channel.flagged_return_lines, queueLines)}
                      tone="flag"
                    />
                  ))}
                </div>
              ) : (
                <p className="muted">No channel figures are stored for this run.</p>
              )}
            </Panel>
            {categories.length > 0 && (
              <Panel
                title="Return rate by category, whole dataset"
                help={`Units requested back over units purchased, by product category.${run.mean_return_rate !== null ? ` The line on each bar is the overall return rate, ${percent(run.mean_return_rate)}.` : ""}`}
              >
                <div className="stack">
                  {categories.map((category) => (
                    <MeterRow
                      key={category.category}
                      name={label(category.category)}
                      value={`${percent(category.return_rate)} · ${number(category.requested_units)} of ${plural(category.purchased_units, "unit")}`}
                      share={category.return_rate}
                      mark={run.mean_return_rate}
                    />
                  ))}
                </div>
              </Panel>
            )}
          </div>
          <Panel
            title="Returns over time"
            help={`The period sets the figures and the chart, up to ${ist(end + "T12:00:00Z", false)}, the dataset's last day. "Customers in the queue" are the customers in this dataset's queue, applied to every day of the period: a change against the previous period shows how much of each period's returns came from today's queue, not who was in a queue at the time. The line on a bar is the previous period.`}
            aside={
              <label className="period">
                Period
                <select value={range} onChange={(e) => setRange(Number(e.target.value))}>
                  {RANGES.map(([days, text]) => (
                    <option key={days} value={days}>
                      {text}
                    </option>
                  ))}
                </select>
              </label>
            }
          >
            <div className="dash-trend">
              <div className="stats two">
                <Stat name={`Return lines, ${rangeText}`} value={number(now?.return_lines ?? 0)} help="Return lines requested in the period." note={against(change(now?.return_lines ?? 0, before?.return_lines))} />
                <Stat name={`Refunded, ${rangeText}`} value={rupees(now?.refunded_inr ?? 0)} help="Refunds paid on the period's return lines." note={against(change(now?.refunded_inr ?? 0, before?.refunded_inr))} />
              </div>
              <div className="stack">
                <MeterRow
                  name="Share of return lines from customers in the queue"
                  help="Share of the period's return lines that came from customers in this dataset's queue."
                  value={[plural(now?.flagged_return_lines ?? 0, "line"), percent(lineRate), lineRate !== null && lineRateBefore !== null ? `${points(lineRate - lineRateBefore)} ${versus}` : null].filter(Boolean).join(" · ")}
                  share={lineRate}
                  mark={lineRateBefore}
                  tone="flag"
                />
                <MeterRow
                  name="Share of refunds paid to customers in the queue"
                  help="Share of the period's refunds that went to customers in the queue: all refunds paid to them, not the amount in question."
                  value={[rupees(now?.flagged_refunded_inr ?? 0), percent(refundRate), refundRate !== null && refundRateBefore !== null ? `${points(refundRate - refundRateBefore)} ${versus}` : null].filter(Boolean).join(" · ")}
                  share={refundRate}
                  mark={refundRateBefore}
                  tone="flag"
                />
              </div>
            </div>
            <h3>
              Refunds paid to customers in the queue, by day, {rangeText}
              <Info text="All refunds paid to customers in the queue, by day; not the amount in question." />
            </h3>
            {period && (
              <LineChart
                label="Refunds paid to customers selected for review, by day"
                format={inrShort}
                series={[
                  { name: "Current period", color: FLAG, points: period.current.days.map((d) => ({ x: short(d.date), y: d.flagged_refunded_inr })) },
                  ...(period.previous ? [{ name: "Previous period", color: SLATE[2], dashed: true, points: period.previous.days.map((d) => ({ x: short(d.date), y: d.flagged_refunded_inr })) }] : []),
                ]}
              />
            )}
          </Panel>
          {detail && curves && atBudget && (
            <Panel
              title="Measured against benchmark labels"
              help="These figures exist only where labels were published for this dataset, with the evaluation. Live data carries no labels; the figures above this panel are what day-to-day operation shows."
            >
              <div className="stack">
                <MeterRow
                  name="Labelled as return abuse, all ranked customers"
                  value={`${number(curves.abusers)} of ${number(curves.eligible_count)} · ${percent(ratio(curves.abusers, curves.eligible_count))}`}
                  share={ratio(curves.abusers, curves.eligible_count)}
                />
                <MeterRow
                  name="Labelled as return abuse, in the queue"
                  help="Of the first customers by rank, up to the review budget, those the benchmark labels mark. The line is the return-rate rule at the same budget."
                  value={`${number(atBudget.model_abusers_caught)} of the first ${number(atBudget.k)} · ${percent(ratio(atBudget.model_abusers_caught, atBudget.k))}`}
                  share={ratio(atBudget.model_abusers_caught, atBudget.k)}
                  mark={ratio(atBudget.baseline_abusers_caught, atBudget.k)}
                  tone="ok"
                />
                <MeterRow
                  name="Not labelled, benchmark"
                  help="Customers in the queue the benchmark labels do not mark, as a share of the queue. Another definition than the review outcomes above, which count reviewers' decisions."
                  value={percent(atBudget.k ? 1 - atBudget.model_abusers_caught / atBudget.k : null)}
                  share={atBudget.k ? 1 - atBudget.model_abusers_caught / atBudget.k : null}
                />
                <MeterRow
                  name="Return-rate rule, same budget"
                  help="Labelled customers the rule's queue would hold at the same budget."
                  value={`${number(atBudget.baseline_abusers_caught)} of ${number(atBudget.k)} · ${percent(ratio(atBudget.baseline_abusers_caught, atBudget.k))}`}
                  share={ratio(atBudget.baseline_abusers_caught, atBudget.k)}
                  tone="quiet"
                />
              </div>
            </Panel>
          )}
        </>
      )}
      <div className="grid even">
        {previous && (
          <Panel
            title={`Since the previous dataset (${snapshotDate(previous.cutoff)})`}
            help="The same customers keep their identifiers from one dataset to the next, so their notes and earlier decisions stay with them. Each dataset is scored and reviewed on its own: a case decided last month comes back as a new case when it is selected again, with the earlier decision shown on it. The first three bars are shares of this queue; the last is a share of the previous queue."
          >
            <div className="stack">
              <MeterRow
                name={<Link to={`${cases}?history=repeat_in_queue`}>Also in the previous queue</Link>}
                value={`${number(previous.repeat)} · ${percent(ratio(previous.repeat, selected), 0)}`}
                share={ratio(previous.repeat, selected)}
              />
              <MeterRow
                name={<Link to={`${cases}?history=new_in_queue`}>New to the queue</Link>}
                value={`${number(previous.new)} · ${percent(ratio(previous.new, selected), 0)}`}
                share={ratio(previous.new, selected)}
                tone="flag"
              />
              <MeterRow
                name={<Link to={`${cases}?history=decided_before`}>Closed on an earlier dataset</Link>}
                value={`${number(previous.confirmed_before + previous.cleared_before)} · ${number(previous.confirmed_before)} confirmed, ${number(previous.cleared_before)} cleared`}
                share={ratio(previous.confirmed_before + previous.cleared_before, selected)}
              />
              <MeterRow
                name="Left the queue"
                help="Selected then, not now, as a share of the previous queue."
                value={`${number(previous.left)} · ${percent(ratio(previous.left, previous.left + previous.repeat), 0)}`}
                share={ratio(previous.left, previous.left + previous.repeat)}
                tone="quiet"
              />
            </div>
          </Panel>
        )}
        <Panel title="This dataset">
          <Row name="Data as of" help="Fixed for this run; evidence is never recomputed for another date.">
            {ist(run.cutoff)}
          </Row>
          <Row name="Scope / currency">Apparel / INR</Row>
          <Row name="Scored">{ist(run.completed_at)}</Row>
          <Row name="Scoring mode" note={fallback ? "Return-rate ranking" : label(run.model_kind)}>
            {fallback ? "Baseline" : "Model"}
          </Row>
          <Row name="Insufficient history" help="Not ranked; never treated as low risk.">
            <Link to={`${cases}?show=insufficient`}>{number(run.excluded_count)}</Link>
          </Row>
          <Row name="Evaluation status" help="Measured offline on benchmark data.">
            {evaluation}
          </Row>
          <p className="dash-more">
            <Link to="/datasets">Dataset and run lifecycle</Link>
          </p>
        </Panel>
      </div>
      {!fallback && (refunds || lists.data) && (
        <Panel
          title="Model and return-rate rule compared"
          help={`Both rankings were given the same review budget of ${number(selected)} customers. These lists compare two rankings of the same run; they say nothing about who actually abused returns. Refunds are observed money from the dataset, not losses. Benchmark labels appear only on the Evaluation page.`}
        >
          {refunds && (
            <div className="stack dash-compare">
              {(
                [
                  ["Refunds paid over the whole dataset, selected by the model", refunds.review_set, "accent"],
                  ["Refunds paid over the whole dataset, would be selected by the return-rate rule", refunds.rule_set, "quiet"],
                ] as const
              ).map(([name, set, tone]) => (
                <MeterRow
                  key={name}
                  name={name}
                  value={`${plural(set.customers, "customer")} · ${rupees(set.refunded_inr)} · ${rupees(set.claim_refunded_inr)} on transaction claims`}
                  share={ratio(set.refunded_inr, refundTop)}
                  mark={ratio(set.claim_refunded_inr, refundTop)}
                  tone={tone}
                  help="The bar is refunds paid, against the larger of the two queues; the line is the part paid on transaction claims, where no item came back to inspect."
                />
              ))}
            </div>
          )}
          {lists.data && (
            <>
              <h3>Selected by the model, not by the return-rate rule ({number(run.model_only_count)})</h3>
              {lists.data.modelOnly.length ? <CustomerTable runId={run.run_id} customers={lists.data.modelOnly} fallback={false} showRule /> : <p className="muted">None in this run.</p>}
              <p className="dash-more">
                <Link to={`${cases}?comparison=model_only&show=all`}>See all {number(run.model_only_count)}</Link>
              </p>
              <h3>Selected by the return-rate rule, not by the model ({number(run.baseline_only_count)})</h3>
              {lists.data.baselineOnly.length ? <CustomerTable runId={run.run_id} customers={lists.data.baselineOnly} fallback={false} showRule /> : <p className="muted">None in this run.</p>}
              <p className="dash-more">
                <Link to={`${cases}?comparison=baseline_only&show=all`}>See all {number(run.baseline_only_count)}</Link>
              </p>
            </>
          )}
        </Panel>
      )}
      <Panel title="Investigation paths">
        <div className="rowline">
          <Link className="button" to={`${cases}?view=mine`}>
            My active cases
          </Link>
          <Link className="button" to={cases}>
            Investigate customers
          </Link>
          <Link className="button" to={`${cases}?view=groups`}>
            Linked accounts
          </Link>
          <Link className="button" to={`/runs/${run.run_id}/styles`}>
            Investigate styles
          </Link>
          {experiment ? (
            <Link className="button" to={`/experiments/${experiment.experiment_id}`}>
              Review evaluation
            </Link>
          ) : (
            <span className="muted">No experiment published.</span>
          )}
        </div>
      </Panel>
    </>
  );
}
