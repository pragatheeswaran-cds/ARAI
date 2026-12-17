import { Link } from "react-router-dom";
import { api } from "../api";
import { useWorkspace } from "../App";
import { CustomerTable } from "../components/CustomerTable";
import { useState } from "react";
import { BLUE, Donut, LineChart, SLATE, VBars } from "../components/charts";
import { tagLabel } from "../components/CustomerTable";
import { Callout, Info, LoadState, PageTitle, Panel, Row, Stat, ist, label, number, percent, useLoad, useModelDetail } from "../components/ui";
import { TIER_LABEL, change, inrLakh, inrShort, mayHaveCurves, periods, snapshotDate } from "../derive";

const RANGES: [number, string][] = [
  [30, "Last 30 days"],
  [90, "Last 90 days"],
  [180, "Last 180 days"],
  [365, "Last 365 days"],
  [0, "Whole history"],
];

export function Overview() {
  const { run, runs, experiment, fallback, health } = useWorkspace();
  const lists = useLoad(async () => {
    if (!run || run.status !== "succeeded") return null;
    const [next, modelOnly, baselineOnly] = await Promise.all([
      api.customers(run.run_id, { review_only: true }, null, 5),
      fallback ? null : api.customers(run.run_id, { review_only: false, comparison: "model_only" }, null, 5),
      fallback ? null : api.customers(run.run_id, { review_only: false, comparison: "baseline_only" }, null, 5),
    ]);
    return { next: next.items, modelOnly: modelOnly?.items ?? [], baselineOnly: baselineOnly?.items ?? [] };
  }, [run?.run_id, run?.status, fallback]);

  const [range, setRange] = useState(30);
  const [detail] = useModelDetail(); // the comparison with benchmark labels is model detail, not day-to-day operation
  const dashboard = useLoad(async () => {
    if (!run || run.status !== "succeeded") return null;
    const [insights, curves] = await Promise.all([
      api.insights(run.run_id),
      experiment && mayHaveCurves(experiment, run.world_id) ? api.curves(experiment.experiment_id, run.run_id, 2000).catch(() => null) : null,
    ]);
    return { insights, curves };
  }, [run?.run_id, run?.status, experiment?.experiment_id]);

  if (!run) {
    const waiting = runs.filter((r) => r.status === "queued" || r.status === "running").length;
    return (
      <>
        <PageTitle title="Overview Dashboard">No scored run is available yet.</PageTitle>
        <Panel>
          <div className="empty">
            {waiting ? `${waiting} run(s) are still being scored.` : "Register a dataset and score it to see customers, styles and evidence."}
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

  const eligible = run.eligible_count ?? 0;
  const selected = run.selected_count ?? 0;
  const evaluation = !experiment
    ? "No experiment published"
    : `${label(experiment.selection_status)} / final test ${label(experiment.final_test_status)}`;
  const insights = dashboard.data?.insights ?? null;
  const curves = dashboard.data?.curves ?? null;
  const end = (insights?.daily.at(-1)?.date ?? run.cutoff.slice(0, 10)) as string;
  const period = insights ? periods(insights.daily, end, range) : null;
  const rate = (p: { return_lines: number; flagged_return_lines: number } | null) => (p && p.return_lines ? p.flagged_return_lines / p.return_lines : null);
  const points = (delta: number | null) => (delta === null ? null : (delta >= 0 ? "+" : "") + (delta * 100).toFixed(1) + " pp");
  const currentRate = rate(period?.current ?? null);
  const previousRate = rate(period?.previous ?? null);
  const outcomes = insights?.counts.outcomes;
  const closed = outcomes ? outcomes.cleared + outcomes.confirmed + outcomes.not_confirmed : 0;
  const atBudget = curves && curves.review_budget ? [...curves.points].filter((p) => p.k <= (curves.review_budget as number)).at(-1) ?? null : null;
  const versus = range ? `vs. previous ${range} days` : "";
  const short = (date: string) => new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
  return (
    <>
      <PageTitle title="Overview Dashboard" help="Counts describe this dataset; they are not accuracy figures.">
        Return patterns, risk levels and the review queue.
      </PageTitle>
      <LoadState state={dashboard} />
      {insights && (
        <>
          {!insights.available && (
            <Callout>This run was scored before daily figures were stored. Score the dataset again (Configuration) to see trends, channels and categories.</Callout>
          )}
          {/* as of the snapshot: the queue and the closed cases, whatever period is chosen below */}
          <div className="stats two">
            <Stat name="Cases in queue" value={number(selected)} help="Customers selected for review in this dataset." />
            <Stat
              name="False Positive Rate"
              help="Of the cases closed so far, the share that were cleared or not confirmed."
              value={closed ? percent((outcomes!.cleared + outcomes!.not_confirmed) / closed) : "n/a"}
              note={closed ? `${number(outcomes!.cleared + outcomes!.not_confirmed)} of ${number(closed)} closed cases` : "no case closed yet"}
            />
          </div>
          <Panel
            title="Returns over time"
            help={`The period sets the two figures and the chart, up to ${ist(end + "T12:00:00Z", false)}, the dataset's last day. "Suspected" means the customers in this dataset's queue, applied to every day of the period: a change against the previous period shows how much of each period's returns came from today's queue, not what was flagged at the time.`}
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
            <div className="stats two">
              <Stat
                name="Total Returns"
                value={number(period?.current.return_lines ?? 0)}
                help="Return lines requested in the period."
                note={[change(period?.current.return_lines ?? 0, period?.previous?.return_lines), versus].filter(Boolean).join(" ") || undefined}
              />
              <Stat
                name="Suspected Return Rate"
                value={percent(currentRate)}
                help="Share of the period's return lines that came from customers in this dataset's queue."
                note={currentRate !== null && previousRate !== null ? `${points(currentRate - previousRate)} ${versus}` : undefined}
              />
            </div>
            <h3>
              Suspected loss by day
              <Info text="Refunds paid to customers in the queue, by day. A refund to a selected customer is not a confirmed loss." />
            </h3>
            {period && (
              <LineChart
                label="Refunds paid to customers selected for review, by day"
                format={inrShort}
                series={[
                  { name: "Current period", color: BLUE[0], points: period.current.days.map((d) => ({ x: short(d.date), y: d.flagged_refunded_inr })) },
                  ...(period.previous
                    ? [{ name: "Previous period", color: SLATE[2], dashed: true, points: period.previous.days.map((d) => ({ x: short(d.date), y: d.flagged_refunded_inr })) }]
                    : []),
                ]}
              />
            )}
            <p className="small muted">
              {inrShort(period?.current.flagged_refunded_inr ?? 0)} of {inrShort(period?.current.refunded_inr ?? 0)} refunded in the period went to
              customers in the queue.
            </p>
          </Panel>
          <div className="three">
            <Panel title="Risk Level Distribution">
              <Donut
                center={number(insights.counts.tiers.CRITICAL + insights.counts.tiers.HIGH)}
                sub="in the queue"
                format={(value) => number(value)}
                slices={(["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).map((tier, index) => ({ name: TIER_LABEL[tier], value: insights.counts.tiers[tier] ?? 0, color: SLATE[index] }))}
              />
            </Panel>
            <Panel title="Pattern Distribution" help={`Share of the ${number(selected)} customers selected for review with each observed pattern; a customer can show several.`}>
              <VBars
                label="Share of the customers selected for review with each observed pattern"
                format={(value) => percent(selected ? value / selected : null, 0)}
                bars={[
                  ...Object.entries(insights.counts.tags)
                    .sort((x, y) => y[1] - x[1])
                    .map(([tag, value]) => ({ name: tagLabel(tag), value })),
                  { name: "in a ring", value: insights.counts.in_ring },
                  { name: "wardrobing indicator elevated", value: insights.counts.wardrobing_elevated },
                ]}
              />
            </Panel>
            <Panel title="Suspected Returns by Channel" help="Return lines of customers selected for review, whole history, by the channel of the return.">
              <Donut
                center={number(insights.channels.reduce((sum, c) => sum + c.flagged_return_lines, 0))}
                sub="return lines"
                format={(value) => number(value)}
                slices={insights.channels.map((c, index) => ({ name: label(c.channel), value: c.flagged_return_lines, color: BLUE[Math.min(index, BLUE.length - 1)] }))}
              />
            </Panel>
          </div>
          {detail && curves && atBudget && (
            <Panel
              title="Measured against benchmark labels"
              help="These four numbers exist only where labels were published for this dataset, with the evaluation. Live data carries no labels; the numbers above this panel are what day-to-day operation shows."
            >
              <div className="stats">
                <Stat name="True abuse rate" value={percent(curves.eligible_count ? curves.abusers / curves.eligible_count : null)} note={`${number(curves.abusers)} of ${number(curves.eligible_count)} ranked customers`} />
                <Stat name="Abusers in the queue" value={number(atBudget.model_abusers_caught)} note={`of the first ${number(atBudget.k)} customers by rank`} />
                <Stat name="True false positive rate" value={percent(atBudget.k ? 1 - atBudget.model_abusers_caught / atBudget.k : null)} help="Queued customers who are not abusers in the truth." />
                <Stat name="Return-rate rule, same budget" value={number(atBudget.baseline_abusers_caught)} help="Abusers the rule's queue would hold at the same budget." />
              </div>
            </Panel>
          )}
        </>
      )}
      <div className="stats">
        <Stat name="Eligible customers" value={number(eligible)} help="Customers with at least 3 mature sale lines; only they are ranked." />
        <Stat
          name="Cases in queue"
          value={number(selected)}
          help="The top 5% of eligible customers, rounded up."
          note={eligible ? `${percent(selected / eligible)} of eligible` : "No eligible customer"}
        />
        <Stat name="Insufficient history" value={number(run.excluded_count)} help="Not ranked; never treated as low risk." />
        <Stat name="Scoring mode" value={fallback ? "Baseline" : "Model"} note={fallback ? "Return-rate ranking" : label(run.model_kind)} />
      </div>
      {run.warnings.length > 0 && (
        <div className="banner" role="status">
          {run.warnings.join(" ")}
        </div>
      )}
      <div className="grid">
        <Panel title="Next customers to investigate">
          <LoadState state={lists} empty={!!lists.data && lists.data.next.length === 0}>
            No customer was selected for review in this run.
          </LoadState>
          {lists.data && lists.data.next.length > 0 && <CustomerTable runId={run.run_id} customers={lists.data.next} fallback={fallback} compact />}
          <Link className="button primary" to={`/runs/${run.run_id}/customers`}>
            Open customer queue
          </Link>
        </Panel>
        <Panel title="Workspace context">
          <Row name="Data cutoff" help="Fixed for this run; evidence is never recomputed for another date.">
            {ist(run.cutoff)}
          </Row>
          <Row name="Scope / currency">Apparel / INR</Row>
          <Row name="Scored">{ist(run.completed_at)}</Row>
          <Row name="Evaluation status" help="Measured offline on benchmark data.">
            {evaluation}
          </Row>
          <p>
            <Link to="/datasets">Dataset and run lifecycle</Link>
          </p>
          {experiment && (
            <p>
              <Link to={`/experiments/${experiment.experiment_id}`}>Model comparison and evaluation</Link>
            </p>
          )}
        </Panel>
      </div>
      {run.previous_snapshot && (
        <Panel
          title={`Since the previous dataset (${snapshotDate(run.previous_snapshot.cutoff)})`}
          help="The same customers keep their identifiers from one dataset to the next, so their notes and earlier decisions stay with them. Each dataset is scored and reviewed on its own: a case decided last month comes back as a new case when it is selected again, with the earlier decision shown on it."
        >
          <div className="stats">
            <Stat
              name="Also in the previous queue"
              value={number(run.previous_snapshot.repeat)}
              note={<Link to={`/runs/${run.run_id}/customers?history=repeat_in_queue`}>open them</Link>}
            />
            <Stat
              name="New to the queue"
              value={number(run.previous_snapshot.new)}
              note={<Link to={`/runs/${run.run_id}/customers?history=new_in_queue`}>open them</Link>}
            />
            <Stat name="Left the queue" value={number(run.previous_snapshot.left)} help="Selected then, not now." />
            <Stat
              name="Closed on an earlier dataset"
              value={number(run.previous_snapshot.confirmed_before + run.previous_snapshot.cleared_before)}
              note={
                <Link to={`/runs/${run.run_id}/customers?history=decided_before`}>
                  {number(run.previous_snapshot.confirmed_before)} confirmed, {number(run.previous_snapshot.cleared_before)} cleared
                </Link>
              }
            />
          </div>
        </Panel>
      )}
      {run.refunds && (
        <Panel
          title="Refunds paid to the customers in each queue"
          help="Observed refunds from the dataset, not losses. A refund on a transaction claim (item not received, empty package, missing parts, wrong item sent) is money paid where no item came back to inspect; it is not proof of abuse."
        >
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Queue</th>
                  <th scope="col">Customers</th>
                  <th scope="col">Refunds paid</th>
                  <th scope="col">Of which on transaction claims</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>{fallback ? "Review set (return-rate ranking)" : "Selected by the model"}</td>
                  <td>{number(run.refunds.review_set.customers)}</td>
                  <td>{inrLakh(run.refunds.review_set.refunded_inr)}</td>
                  <td>{inrLakh(run.refunds.review_set.claim_refunded_inr)}</td>
                </tr>
                {!fallback && (
                  <tr>
                    <td>Would be selected by the return-rate rule</td>
                    <td>{number(run.refunds.rule_set.customers)}</td>
                    <td>{inrLakh(run.refunds.rule_set.refunded_inr)}</td>
                    <td>{inrLakh(run.refunds.rule_set.claim_refunded_inr)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
      {!fallback && lists.data && (
        <Panel
          title="Model and return-rate rule compared"
          help={`Both rankings were given the same review budget of ${number(selected)} customers. These lists compare two rankings of the same run; they say nothing about who actually abused returns. Benchmark labels appear only on the Evaluation page.`}
        >
          <h3>Selected by the model, not by the return-rate rule ({number(run.model_only_count)})</h3>
          {lists.data.modelOnly.length ? (
            <CustomerTable runId={run.run_id} customers={lists.data.modelOnly} fallback={false} showRule />
          ) : (
            <p className="muted">None in this run.</p>
          )}
          <p>
            <Link to={`/runs/${run.run_id}/customers?comparison=model_only&show=all`}>See all {number(run.model_only_count)}</Link>
          </p>
          <h3>Selected by the return-rate rule, not by the model ({number(run.baseline_only_count)})</h3>
          {lists.data.baselineOnly.length ? (
            <CustomerTable runId={run.run_id} customers={lists.data.baselineOnly} fallback={false} showRule />
          ) : (
            <p className="muted">None in this run.</p>
          )}
          <p>
            <Link to={`/runs/${run.run_id}/customers?comparison=baseline_only&show=all`}>See all {number(run.baseline_only_count)}</Link>
          </p>
        </Panel>
      )}
      <Panel title="Investigation paths">
        <div className="three">
          <div>
            <h3>Customer context</h3>

            <Link className="button" to={`/runs/${run.run_id}/customers`}>
              Investigate customers
            </Link>
          </div>
          <div>
            <h3>Product explanations</h3>

            <Link className="button" to={`/runs/${run.run_id}/styles`}>
              Investigate styles
            </Link>
          </div>
          <div>
            <h3>Evaluation</h3>
            {experiment ? (
              <Link className="button" to={`/experiments/${experiment.experiment_id}`}>
                Review evaluation
              </Link>
            ) : (
              <span className="muted">No experiment published.</span>
            )}
          </div>
        </div>
      </Panel>
    </>
  );
}
