import { useState } from "react";
import { useParams } from "react-router-dom";
import { ApiError, allPages, api, type Candidate, type Curves, type Experiment, type ExperimentSummary, type Metric, type TruthExample } from "../api";
import { useWorkspace } from "../App";
import type { ReactNode } from "react";
import { Badge, Callout, Info, LoadState, Meter, MeterRow, PageTitle, Panel, Row, Tile, label, number, percent, useLoad, type Tone } from "../components/ui";
import "../styles/analytics.css";

// A metric is identified by code, ranking and slice (API contract 1.3.0). Its name and scope are display text:
// this page shows them and never selects by them, so the report can be reworded without a column going blank.
const RULE = "raw_return_rate";
const SEGMENTS = [
  ["review_rate.legit_heavy_returner", "Heavy returners"],
  ["review_rate.defective_product_buyer", "Defective-product buyers"],
  ["review_rate.benign_household", "Household members"],
  ["review_rate.repeat_genuine_claimant", "Repeat genuine claimants"],
  ["review_rate.one_genuine_failure", "One genuine failure"],
] as const;
const ACTIONS = [
  ["recall.deceptive_nonreceipt_claim", "Deceptive non-receipt claims"],
  ["recall.deceptive_contents_claim", "Deceptive contents claims"],
  ["recall.temporary_use_return", "Temporary-use returns"],
  ["recall.coordinated_action", "Coordinated group claims"],
] as const;
const BUDGETS = [
  ["0.01", "1%"],
  ["0.05", "5%"],
  ["0.1", "10%"],
] as const;
const HONEST_GROUPS = [
  ["repeat_genuine_claimant", "Two or more genuinely failed deliveries"],
  ["one_genuine_failure", "Exactly one genuinely failed delivery"],
  ["no_genuine_failure", "No genuine delivery failure"],
  ["legit_heavy_returner", "Heavy returners"],
  ["defective_product_buyer", "Defective-product buyers"],
  ["benign_household", "Household members"],
] as const;
const TEST_MEASURES: Record<string, string> = {
  precision: "precision",
  recall: "recall",
  "review_rate.legit_heavy_returner": "heavy returners reviewed",
  "review_rate.defective_product_buyer": "defective-product buyers reviewed",
  "review_rate.benign_household": "household members reviewed",
  "review_rate.repeat_genuine_claimant": "repeat genuine claimants reviewed",
  "review_rate.one_genuine_failure": "customers with one genuine failure reviewed",
};
const NAMES: Record<string, string> = {
  raw_return_rate: "Return-rate rule (baseline)",
  logreg_c1: "Logistic regression",
  hgb_leaf15: "Boosted trees, 15 leaves",
  hgb_leaf31: "Boosted trees, 31 leaves",
  hgb_leaf15_w4: "Boosted trees, repeat claimants weighted x4",
  hgb_leaf15_w6: "Boosted trees, repeat claimants weighted x6",
  hgb_leaf15_w8: "Boosted trees, repeat claimants weighted x8",
  hgb_leaf15_w6_s2: "Boosted trees, repeat claimants x6, one failure x2",
  hgb_leaf15_w6_s3: "Boosted trees, repeat claimants x6, one failure x3",
  hgb_leaf15_w8_s3: "Boosted trees, repeat claimants x8, one failure x3",
  iforest_256: "Isolation forest, 256 samples",
  iforest_1024: "Isolation forest, 1,024 samples",
  analyst_rulebook: "Analyst rulebook",
  volume_only_logreg: "Volume-only model",
};
const HEADLINE = [
  ["precision", "Precision at the 5% budget", "Of the customers the selected model sends for review, the share labelled as return abuse in the benchmark. The line is the return-rate rule on the same data."],
  ["recall", "Recall at the 5% budget", "Of the customers labelled as return abuse in the benchmark, the share the selected model sends for review. The line is the return-rate rule on the same data."],
] as const;
// blue is the subject's own value, grey a comparison; orange is kept for a customer-level flag and is not used here.
// The rule's line is dashed as well, so the two are told apart without colour.
const ROLE_COLOR = { baseline: "var(--muted)", reference: "var(--ink)", candidate: "var(--accent)" } as const;
const RULE_DASH = "7 4";
const ROLE_LABEL = { baseline: "Return-rate rule", reference: "Report-only reference", candidate: "Candidate model" } as const;

type RowData = { id: string; name: string; role: keyof typeof ROLE_COLOR; metrics: Metric[]; status: string; reasons: string[] };

const find = (metrics: Metric[], code: string) => metrics.find((m) => m.code === code) ?? null;
const pick = (metrics: Metric[], slice: string, code: string, ranking?: string) =>
  metrics.find((m) => m.slice === slice && m.code === code && (ranking === undefined || m.ranking === ranking)) ?? null;
const fraction = (m: Metric | null) => (m && m.numerator !== null && m.denominator !== null ? `${number(m.numerator)} / ${number(m.denominator)}` : "");
const slices = (metrics: Metric[], prefix: string) =>
  Array.from(new Set(metrics.map((m) => m.slice ?? "").filter((slice) => slice.startsWith(prefix))));

function rows(experiment: Experiment): RowData[] {
  const reference = (id: string): Metric[] =>
    experiment.reference_metrics.filter((m) => m.ranking === id && (m.slice === "validation" || m.slice === "dry_run"));
  return [
    { id: RULE, name: NAMES[RULE], role: "baseline", metrics: experiment.baseline_metrics, status: "comparison", reasons: [] },
    { id: "analyst_rulebook", name: NAMES.analyst_rulebook, role: "reference", metrics: reference("analyst_rulebook"), status: "report only", reasons: [] },
    { id: "volume_only_logreg", name: NAMES.volume_only_logreg, role: "reference", metrics: reference("volume_only_logreg"), status: "report only", reasons: [] },
    ...experiment.candidates.map((c: Candidate) => ({
      id: c.candidate_id,
      name: NAMES[c.candidate_id] ?? c.candidate_id,
      role: "candidate" as const,
      metrics: c.metrics,
      status: c.status,
      reasons: c.reasons,
    })),
  ];
}

/** What the bars on this page mean, said once per panel: the bar is the selected model, the line the return-rate rule. */
function Key({ model = "selected model" }: { model?: string }) {
  return (
    <p className="small an-key">
      <span>
        <i className="swatch" style={{ background: "var(--accent)" }} />
        {model}
      </span>
      <span>
        <i className="an-line" />
        return-rate rule
      </span>
    </p>
  );
}

/** One measure for the model and the rule: the model's bar with the rule as the reference line, both numbers written.
 *  With no model to show, the rule's own bar. */
function Versus({ name, model, rule, children }: { name: ReactNode; model: number | null | undefined; rule: number | null | undefined; children?: ReactNode }) {
  const has = model !== undefined;
  return (
    <MeterRow
      name={name}
      value={
        <>
          {has && (
            <>
              <strong>{percent(model)}</strong>{" "}
            </>
          )}
          <span className="muted">rule {percent(rule)}</span>
          {children}
        </>
      }
      share={has ? model : rule}
      mark={has ? rule : null}
      tone={has ? "accent" : "quiet"}
    />
  );
}

/** A table cell that draws its share: the ranking's own bar, with the rule's value as the line where there is one. */
function Share({ metric, mark, tone, width }: { metric: Metric | null; mark?: number | null; tone: Tone; width?: number }) {
  return (
    <>
      {metric && metric.value !== null && <Meter inline value={metric.value} mark={mark} tone={tone} width={width} />}
      {percent(metric?.value)}
    </>
  );
}

/** Every ranking at the review budget, as two tables so neither is cut off at laptop width: how often each is right, and
 *  which honest groups each would send for review. Each share is drawn; on a ranking other than the rule, the line is the
 *  rule's value. */
function Scorecard({ data }: { data: RowData[] }) {
  const segments = SEGMENTS.filter(([code]) => data.some((row) => find(row.metrics, code)));
  const rule = (code: string, row: RowData) => (row.role === "baseline" ? null : find(data[0].metrics, code)?.value ?? null);
  const tone = (row: RowData): Tone => (row.role === "candidate" ? "accent" : "quiet");
  return (
    <>
      <div className="tablewrap">
        <table aria-label="Precision, recall and gate of each ranking">
          <thead>
            <tr>
              <th scope="col">Ranking</th>
              <th scope="col">
                Precision at 5%
                <Info text="Of the customers each ranking sends for review, the share labelled as return abuse in the benchmark. The line on a bar is the return-rate rule." />
              </th>
              <th scope="col">
                Recall
                <Info text="Of the customers labelled as return abuse in the benchmark, the share each ranking sends for review." />
              </th>
              <th scope="col">Gate</th>
            </tr>
          </thead>
          <tbody>
            {data.map((row) => {
              const precision = find(row.metrics, "precision");
              const recall = find(row.metrics, "recall");
              return (
                <tr key={row.id}>
                  <th scope="row">
                    {row.name}
                    <small>{ROLE_LABEL[row.role]}</small>
                  </th>
                  <td className="num">
                    <Share metric={precision} mark={rule("precision", row)} tone={tone(row)} />
                    <small>
                      {fraction(precision)}
                      {precision?.lower_95 !== null && precision?.lower_95 !== undefined ? ` / spread ${percent(precision.lower_95)} to ${percent(precision.upper_95)}` : ""}
                    </small>
                  </td>
                  <td className="num">
                    <Share metric={recall} mark={rule("recall", row)} tone={tone(row)} />
                    <small>{fraction(recall)}</small>
                  </td>
                  <td>
                    <Badge text={row.status} tone={row.status === "passed" ? "green" : row.status === "rejected" || row.status === "error" ? "amber" : "gray"} />
                    {row.reasons.map((reason) => (
                      <small key={reason}>{reason}</small>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {segments.length > 0 && (
        <>
          <h3 className="titled">
            Who gets reviewed
            <Info text="Share of each honest group that the ranking would send for review at the 5% budget. Lower is better; the line on a bar is the return-rate rule." />
          </h3>
          <div className="tablewrap">
            <table aria-label="Honest groups each ranking would send for review">
              <thead>
                <tr>
                  <th scope="col">Ranking</th>
                  {segments.map(([, text]) => (
                    <th scope="col" key={text}>
                      {text} reviewed
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.map((row) => (
                  <tr key={row.id}>
                    <th scope="row">{row.name}</th>
                    {segments.map(([code]) => {
                      const m = find(row.metrics, code);
                      return (
                        <td key={code} className="num">
                          <Share metric={m} mark={rule(code, row)} tone={tone(row)} width={40} />
                          <small>{fraction(m)}</small>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </>
  );
}

/** A list of report metrics, each drawn: a share is a bar with its number, a count is a number. `mark` gives a metric
 *  its reference line (the rule's value for the same measure). A calibration metric carries its target as a band. */
function MetricRows({ metrics, mark, tone }: { metrics: Metric[]; mark?: (m: Metric) => number | null | undefined; tone?: (m: Metric) => Tone }) {
  if (!metrics.length) return <p className="muted">Not available for this experiment yet.</p>;
  return (
    <div className="stack an-metrics">
      {metrics.map((m, i) => {
        const isCount = m.code?.endsWith(".count") ?? false;
        if (isCount || m.value === null) {
          return (
            <Row key={i} name={m.name} note={m.scope}>
              {m.value === null ? "n/a" : number(m.value)}
              {fraction(m) ? <span className="muted"> ({fraction(m)})</span> : null}
            </Row>
          );
        }
        const target = m.slice === "calibration" && m.lower_95 !== null && m.upper_95 !== null ? { low: m.lower_95, high: m.upper_95 } : null;
        const line = target ? null : mark?.(m);
        return (
          <div key={i}>
            <div className="pair">
              <span>
                <strong>{m.name}</strong>
                <small>
                  {target ? `target ${percent(target.low, 0)} to ${percent(target.high, 0)} / ` : ""}
                  {m.scope}
                </small>
              </span>
              <span className="num">
                {percent(m.value)}
                {fraction(m) ? <span className="muted"> ({fraction(m)})</span> : null}
                {target && (
                  <>
                    {" "}
                    {m.value < target.low ? (
                      <Badge text="not met (below)" tone="amber" />
                    ) : m.value > target.high ? (
                      <Badge text="not met (above)" tone="amber" />
                    ) : (
                      <Badge text="met" tone="green" />
                    )}
                  </>
                )}
              </span>
            </div>
            {target ? (
              <span className="meter" aria-hidden="true">
                <span className="meter-fill accent" style={{ width: `${Math.max(0, Math.min(1, m.value)) * 100}%` }} />
                <span className="an-band" style={{ left: `${target.low * 100}%`, width: `${(target.high - target.low) * 100}%` }} />
              </span>
            ) : (
              <Meter value={m.value} mark={line} tone={tone?.(m) ?? "ink"} />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Honest groups: how much of each the model and the rule would send for review. The first row is not a gate group. */
function HonestGroups({ experiment }: { experiment: Experiment }) {
  const gated = (group: string) => experiment.baseline_metrics.some((m) => m.code === `review_rate.${group}`);
  const metrics = experiment.reference_metrics.filter((m) => m.slice === "honest_groups");
  if (!metrics.length) return <p className="muted">Not measured for this experiment yet (run the ablation step and publish again).</p>;
  const cell = (group: string, rule: boolean) =>
    metrics.find((m) => m.code === `group_review_rate.${group}` && (m.ranking === RULE) === rule) ?? null;
  return (
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Honest customers</th>
            <th scope="col">Reviewed by the model</th>
            <th scope="col">Reviewed by the rule</th>
          </tr>
        </thead>
        <tbody>
          {HONEST_GROUPS.map(([group, text]) => {
            const model = cell(group, false);
            const rule = cell(group, true);
            if (!model || !rule) return null;
            const worse = model.value !== null && rule.value !== null && model.value > rule.value;
            return (
              <tr key={group}>
                <th scope="row">
                  {text}
                  {gated(group) ? " (gate group)" : ""}
                  {worse && <small>model reviews this group more often than the rule</small>}
                </th>
                <td className="num">
                  <Share metric={model} mark={rule.value} tone="accent" />
                  <small>{fraction(model)}</small>
                </td>
                <td className="num">
                  <Share metric={rule} tone="quiet" />
                  <small>{fraction(rule)}</small>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Stress worlds: one simulation setting changed per world, scored with the frozen models. Precision at the budget, the
 *  model's bar against the rule's line, and whether the gate against the rule passed. */
function StressWorlds({ experiment, selectedId }: { experiment: Experiment; selectedId: string | null }) {
  const worlds = slices(experiment.reference_metrics, "stress:");
  if (!worlds.length) return <p className="muted">Not measured for this experiment yet (run the stress step and publish again).</p>;
  return (
    <>
      <Key />
      <div className="stack">
        {worlds.map((slice) => {
          const rule = pick(experiment.reference_metrics, slice, "precision", RULE);
          const model = selectedId ? pick(experiment.reference_metrics, slice, "precision", selectedId) : null;
          const gate = selectedId ? pick(experiment.reference_metrics, slice, "gate_passed", selectedId) : null;
          const name = rule?.scope ?? slice.slice("stress:".length);
          return (
            <div key={slice} role="group" aria-label={name}>
              <Versus name={name} model={model ? model.value : undefined} rule={rule?.value}>
                {gate && (
                  <>
                    {" "}
                    <Badge text={gate.value === 1 ? "passed" : "not passed"} tone={gate.value === 1 ? "green" : "amber"} />
                  </>
                )}
              </Versus>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Labelled customers reached against alerts used, both rankings, from the published truth joined to the workspace run (synthetic only).
 *  One measure per axis; the budget is a marker, the two statements at it are text; hover reads the nearest point. */
function HeroCurves({ experimentId }: { experimentId: string }) {
  const { run } = useWorkspace();
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const state = useLoad<{ curves: Curves | null; mismatch: boolean }>(async () => {
    if (!run || run.status !== "succeeded") return { curves: null, mismatch: false };
    try {
      return { curves: await api.curves(experimentId, run.run_id, 400), mismatch: false };
    } catch (failure) {
      if (failure instanceof ApiError && failure.code === "world_mismatch") return { curves: null, mismatch: true };
      throw failure;
    }
  }, [experimentId, run?.run_id]);
  if (!run) return <p className="muted">Curves need a scored run on the benchmark dataset; none is selected.</p>;
  if (state.data?.mismatch) return <p className="muted">No curve: the selected run is not on the benchmark dataset whose labels were published.</p>;
  const curves = state.data?.curves ?? null;
  if (!curves) return <LoadState state={state} />;
  const W = 640, H = 300, L = 48, R = 16, T = 12, B = 36;
  const points = curves.points;
  const maxK = curves.eligible_count || 1;
  const maxY = Math.max(1, curves.abusers);
  const x = (k: number) => L + ((W - L - R) * k) / maxK;
  const y = (v: number) => T + (H - T - B) * (1 - v / maxY);
  const path = (pick: (p: Curves["points"][number]) => number) => points.map((p, i) => `${i ? "L" : "M"}${x(p.k).toFixed(1)},${y(pick(p)).toFixed(1)}`).join(" ");
  const budget = curves.review_budget;
  const at = (k: number) => [...points].sort((a, b) => Math.abs(a.k - k) - Math.abs(b.k - k))[0];
  const atBudget = budget ? at(budget) : null;
  const shown = hover !== null ? at(hover) : atBudget;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(maxK * f));
  return (
    <>
      <figure className="chart" aria-label="Customers labelled as return abuse in the benchmark reached against alerts used, model and return-rate rule">
        <figcaption>Of {number(curves.abusers)} customers labelled as return abuse in the benchmark among {number(curves.eligible_count)} eligible customers, how many the first k alerts of each ranking contain</figcaption>
        <div className="legend">
          <span>
            <i style={{ background: ROLE_COLOR.candidate }} aria-hidden="true" /> Selected model
          </span>
          <span>
            <i style={{ background: `repeating-linear-gradient(90deg, ${ROLE_COLOR.baseline} 0 4px, transparent 4px 6px)`, height: 3, borderRadius: 0, verticalAlign: "middle" }} aria-hidden="true" /> Return-rate rule (dashed)
          </span>
          <span className="muted">dotted marker: the review budget of {number(budget)}</span>
        </div>
        <svg
          className="curve"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          onMouseMove={(e) => {
            const box = e.currentTarget.getBoundingClientRect();
            const k = Math.round(((e.clientX - box.left) / box.width * W - L) / (W - L - R) * maxK);
            setHover(Math.max(1, Math.min(maxK, k)));
          }}
          onMouseLeave={() => setHover(null)}
        >
          {[0, 0.5, 1].map((f) => (
            <g key={f}>
              <line x1={L} x2={W - R} y1={y(maxY * f)} y2={y(maxY * f)} stroke="var(--line)" />
              <text x={L - 6} y={y(maxY * f) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">
                {number(Math.round(maxY * f))}
              </text>
            </g>
          ))}
          {ticks.map((k) => (
            <text key={k} x={x(k)} y={H - B + 16} textAnchor="middle" fontSize="11" fill="var(--muted)">
              {number(k)}
            </text>
          ))}
          <text x={(L + W - R) / 2} y={H - 4} textAnchor="middle" fontSize="11" fill="var(--ink-2)">
            alerts used (queue size k)
          </text>
          <line x1={L} x2={W - R} y1={y(0)} y2={y(0)} stroke="var(--control)" />
          {budget && <line x1={x(budget)} x2={x(budget)} y1={T} y2={y(0)} stroke="var(--ink-2)" strokeDasharray="1 4" strokeLinecap="round" />}
          <path d={path((p) => p.baseline_abusers_caught)} fill="none" stroke={ROLE_COLOR.baseline} strokeWidth="2" strokeDasharray={RULE_DASH} />
          <path d={path((p) => p.model_abusers_caught)} fill="none" stroke={ROLE_COLOR.candidate} strokeWidth="2" />
          {shown && (
            <g>
              <line x1={x(shown.k)} x2={x(shown.k)} y1={T} y2={y(0)} stroke="var(--muted)" strokeWidth="1" />
              <circle cx={x(shown.k)} cy={y(shown.model_abusers_caught)} r="4" fill={ROLE_COLOR.candidate} stroke="var(--surface)" strokeWidth="2" />
              <circle cx={x(shown.k)} cy={y(shown.baseline_abusers_caught)} r="4" fill={ROLE_COLOR.baseline} stroke="var(--surface)" strokeWidth="2" />
            </g>
          )}
        </svg>
        {shown && (
          <p className="small" role="status">
            At {number(shown.k)} alerts{budget === shown.k ? " (the budget)" : ""}: the model's queue holds {number(shown.model_abusers_caught)} customers labelled as return abuse in the benchmark and{" "}
            {number(shown.model_legitimate_heavy_reviewed)} legitimate heavy returners; the rule's holds {number(shown.baseline_abusers_caught)} so labelled and{" "}
            {number(shown.baseline_legitimate_heavy_reviewed)} legitimate heavy returners.
          </p>
        )}
      </figure>
      {atBudget && (
        <div className="tiles">
          <Tile
            name="Customers labelled as return abuse reached at the budget"
            value={`${number(atBudget.model_abusers_caught)} of ${number(curves.abusers)}`}
            note={`model / the rule reaches ${number(atBudget.baseline_abusers_caught)}`}
          >
            <Meter value={atBudget.model_abusers_caught / maxY} mark={atBudget.baseline_abusers_caught / maxY} tone="accent" />
          </Tile>
          <Tile
            name="Alerts spent on legitimate heavy returners"
            value={`${number(atBudget.model_legitimate_heavy_reviewed)} of ${number(curves.legitimate_heavy_returners)}`}
            note={`model / the rule spends ${number(atBudget.baseline_legitimate_heavy_reviewed)}; heavy means a rate at or above ${percent(curves.heavy_returner_cutoff, 0)}`}
          >
            <Meter
              value={atBudget.model_legitimate_heavy_reviewed / Math.max(1, curves.legitimate_heavy_returners)}
              mark={atBudget.baseline_legitimate_heavy_reviewed / Math.max(1, curves.legitimate_heavy_returners)}
              tone="accent"
            />
          </Tile>
        </div>
      )}
      <button type="button" onClick={() => setTable((t) => !t)}>
        {table ? "Hide the table" : "Show the points as a table"}
      </button>
      {table && (
        <div className="tablewrap small-table">
          <table>
            <thead>
              <tr>
                <th scope="col">k</th>
                <th scope="col">Model: labelled as return abuse</th>
                <th scope="col">Model: legitimate heavy returners</th>
                <th scope="col">Rule: labelled as return abuse</th>
                <th scope="col">Rule: legitimate heavy returners</th>
              </tr>
            </thead>
            <tbody>
              {points.map((p) => (
                <tr key={p.k}>
                  <th scope="row">{number(p.k)}</th>
                  <td>{number(p.model_abusers_caught)}</td>
                  <td>{number(p.model_legitimate_heavy_reviewed)}</td>
                  <td>{number(p.baseline_abusers_caught)}</td>
                  <td>{number(p.baseline_legitimate_heavy_reviewed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Manifest({ summary }: { summary: ExperimentSummary }) {
  const { run, dataset } = useWorkspace();
  const seeds = (list: number[]) => (list.length ? list.join(", ") : "not in this report");
  return (
    <Panel title="Run manifest">
      <div className="manifest">
        <Row name="Experiment">{summary.experiment_id}</Row>
        <Row name="Config hash">
          <code>{summary.config_hash}</code>
        </Row>
        <Row name="Publishing commit" help="Recorded when the report was published; verification only, no refit.">
          <code>{summary.git_sha ?? "not in this report (republish to record it)"}</code>
        </Row>
        <Row name="Training seeds">{seeds(summary.train_seeds)}</Row>
        <Row name="Validation seeds">{seeds(summary.validation_seeds)}</Row>
        <Row name="Test seeds">{seeds(summary.test_seeds)}</Row>
        <Row name="Demonstration seed">{seeds(summary.demo_seeds)}</Row>
        {run && (
          <Row name="Scored run" note={`bundle ${run.model_id}`}>
            <code>{run.run_id}</code>
          </Row>
        )}
        {dataset && (
          <Row name="Dataset hash" note={`${dataset.world_id} / schema ${dataset.schema_version}`}>
            <code>{dataset.manifest_hash}</code>
          </Row>
        )}
      </div>
    </Panel>
  );
}

function TruthReveal({ experimentId }: { experimentId: string }) {
  const { run } = useWorkspace();
  const [shown, setShown] = useState(false);
  const truth = useLoad(async () => {
    if (!shown) return null;
    // the export lists abusers first, so paging stops at the first page that reaches honest customers
    const examples: TruthExample[] = [];
    let cursor: string | null = null;
    let world: string | null = null;
    for (let page = 0; page < 200; page++) {
      const result = await api.truth(experimentId, cursor);
      world = result.world_id;
      examples.push(...result.items);
      cursor = result.next_cursor;
      if (!cursor || result.items.some((item) => item.y_abuse === 0)) break;
    }
    let selected: Set<string> | null = null;
    let ruleSelected: Set<string> | null = null;
    if (run && run.status === "succeeded" && run.world_id === world) {
      const [model, rule] = await Promise.all([
        allPages((cursor) => api.customers(run.run_id, { review_only: true }, cursor, 100)),
        allPages((cursor) => api.customers(run.run_id, { review_only: false, comparison: "baseline_only" }, cursor, 100)),
      ]);
      selected = new Set(model.map((c) => c.customer_id));
      ruleSelected = new Set([...rule.map((c) => c.customer_id), ...model.filter((c) => c.baseline_selected).map((c) => c.customer_id)]);
    }
    return { examples, world, selected, ruleSelected };
  }, [shown, experimentId, run?.run_id]);
  const data = truth.data;
  const abusers = data ? data.examples.filter((e) => e.y_abuse === 1) : [];
  const hit = (set: Set<string> | null) => (set ? abusers.filter((e) => set.has(e.customer_id)).length : 0);
  return (
    <Panel
      title="Benchmark labels"
      help="Private labels of the benchmark dataset. They are shown on this page only, never on a customer or style page."
    >
      {!shown && (
        <button type="button" onClick={() => setShown(true)}>
          Reveal benchmark labels
        </button>
      )}
      {shown && <LoadState state={truth} empty={!!data && data.examples.length === 0}>No labels were published for this experiment.</LoadState>}
      {data && data.examples.length > 0 && (
        <>
          <Row name="Benchmark dataset">{data.world}</Row>
          <Row name="Customers labelled as return abuse in the benchmark" help="Including customers with too little history to rank.">
            {number(abusers.length)}
          </Row>
          {data.selected && data.ruleSelected ? (
            <div className="stack an-truth">
              <MeterRow
                name="Selected by the model in the current run, and labelled as return abuse"
                value={`${number(hit(data.selected))} of ${number(data.selected.size)} · ${percent(hit(data.selected) / Math.max(1, data.selected.size))}`}
                share={hit(data.selected) / Math.max(1, data.selected.size)}
                tone="accent"
              />
              <MeterRow
                name="Selected by the return-rate rule in the current run, and labelled as return abuse"
                value={`${number(hit(data.ruleSelected))} of ${number(data.ruleSelected.size)} · ${percent(hit(data.ruleSelected) / Math.max(1, data.ruleSelected.size))}`}
                share={hit(data.ruleSelected) / Math.max(1, data.ruleSelected.size)}
                tone="quiet"
              />
            </div>
          ) : (
            <p className="muted">Open a run of {data.world} to compare its review list with these labels.</p>
          )}
          <div className="tablewrap small-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Label</th>
                  <th scope="col">Labelled behaviour</th>
                  {data.selected && <th scope="col">Current run</th>}
                </tr>
              </thead>
              <tbody>
                {abusers.slice(0, 40).map((e) => (
                  <tr key={e.customer_id}>
                    <td>{e.customer_id}</td>
                    <td>return abuse (benchmark label)</td>
                    <td>{e.action_types.map(label).join(", ")}</td>
                    {data.selected && <td>{data.selected.has(e.customer_id) ? "selected by the model" : "not selected"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {abusers.length > 40 && <p className="small">First 40 of {number(abusers.length)} customers labelled as return abuse in the benchmark shown.</p>}
        </>
      )}
    </Panel>
  );
}

export function Evaluation() {
  const { experimentId = "" } = useParams();
  const state = useLoad(() => (experimentId === "none" ? Promise.resolve(null) : api.experiment(experimentId)), [experimentId]);
  const experiment = state.data;
  if (experimentId === "none") {
    return (
      <>
        <PageTitle title="Analytics">No experiment has been published to this service.</PageTitle>
        <Panel>
          <div className="empty">Model selection has not been completed. The return-rate ranking is the only scoring mode available.</div>
        </Panel>
      </>
    );
  }
  const data = experiment ? rows(experiment) : [];
  const summary = experiment?.summary;
  const selected = data.find((row) => row.id === summary?.selected_candidate_id) ?? null;
  const baseline = data[0];
  const scope = experiment?.baseline_metrics[0]?.scope ?? "";
  const references = experiment?.reference_metrics ?? [];
  const testMetrics = experiment ? experiment.sensitivity_metrics.filter((m) => m.slice === "test" && m.code !== null && m.code in TEST_MEASURES) : [];
  const worlds = experiment ? slices(experiment.per_world_metrics, "world:") : [];
  // what the result depends on (training worlds, out of fold)
  const noTiming = pick(references, "ablation", "ablation.without_timing");
  const neither = pick(references, "ablation", "ablation.without_claims_and_timing");
  const ablationRule = pick(references, "ablation", "ablation.rule");
  const floor = neither ?? noTiming;
  const repeatModel = references.find((m) => m.slice === "honest_groups" && m.code === "group_review_rate.repeat_genuine_claimant" && m.ranking !== RULE) ?? null;
  const repeatRule = pick(references, "honest_groups", "group_review_rate.repeat_genuine_claimant", RULE);
  const repeatGated = !!experiment?.baseline_metrics.some((m) => m.code === "review_rate.repeat_genuine_claimant");
  const stress = selected
    ? slices(references, "stress:")
        .map((slice) => pick(references, slice, "precision", selected.id)?.value)
        .filter((value): value is number => typeof value === "number")
    : [];
  // what the page used to say in a paragraph above the figures, now beside the figures it is about
  const repeatNote =
    repeatModel && repeatRule && repeatModel.value !== null && repeatRule.value !== null
      ? repeatModel.value > repeatRule.value
        ? ` Here the model sends honest customers whose deliveries genuinely failed more than once for review more often than the rule does, and ${repeatGated ? "the gate checks this group on validation and test data" : "the gate has no check for them"}.`
        : " Honest customers whose deliveries genuinely failed more than once are a gate group, and the model was trained to weigh them more heavily, which uses benchmark labels that live data would not have."
      : "";
  const stressNote = stress.length > 0 ? ` Across these tests the model's precision runs from ${percent(Math.min(...stress), 0)} to ${percent(Math.max(...stress), 0)} as benchmark settings change.` : "";
  return (
    <div className="analytics">
      <PageTitle title="Analytics" help="Measured offline on a labelled benchmark generated by simulation, not on live customers. This is the only page that uses those labels.">
        Model validation on a labelled benchmark.
      </PageTitle>
      <LoadState state={state} />
      {experiment && summary && (
        <>
          <div className="tiles">
            <Tile
              name="Validation"
              value={summary.selection_status === "selected" ? "Model selected" : summary.selection_status === "no_selected_model" ? "No winner" : "Not completed"}
              note={summary.selected_candidate_id ? NAMES[summary.selected_candidate_id] ?? summary.selected_candidate_id : "Point-estimate gate at the 5% budget"}
            />
            <Tile name="Final test" value={label(summary.final_test_status)} help="Run once on untouched benchmark data; no runner-up." />
            <Tile
              name="Promoted to scoring"
              value={summary.selected_model_id ? "Yes" : "No"}
              note={summary.selected_model_id ? `Bundle ${summary.selected_model_id.slice(0, 16)}...` : "The return-rate baseline is active"}
            />
            {selected &&
              HEADLINE.map(([code, name, help]) => {
                const model = find(selected.metrics, code);
                const rule = find(baseline.metrics, code);
                return (
                  <Tile key={code} name={name} value={percent(model?.value)} note={`return-rate rule ${percent(rule?.value)}`} help={help}>
                    <Meter value={model?.value} mark={rule?.value} tone="accent" />
                  </Tile>
                );
              })}
            <Tile
              name={neither ? "Without claim and timing features" : "Without timing features"}
              value={percent(floor?.value)}
              note={ablationRule ? `return-rate rule ${percent(ablationRule.value)}` : undefined}
              help="Precision of the same model family on training data: what is left without the signals this benchmark makes sharp. The line is the return-rate rule on the same data."
            >
              <Meter value={floor?.value} mark={ablationRule?.value} tone="accent" />
            </Tile>
          </div>
          <Callout>Benchmark result, not live performance: quote the gap to the rule, not the level.</Callout>
          <Panel
            title="Customers labelled as return abuse reached, against alerts used"
            help="Benchmark labels joined to the selected run. The marker is the review budget; the two figures at it are what the queue buys and what it costs, each with the return-rate rule as the line."
          >
            <HeroCurves experimentId={experimentId} />
          </Panel>
          <Panel
            title="How often each ranking is right"
            help="The gate: strictly higher precision than the return-rate rule and no higher review rate in each honest group shown, at the 5% budget. The heavy-returner group is defined on return rate itself, so the rule always does worst there; the other groups are the informative checks. The rulebook and the volume-only model are references and can never be selected. Spreads come from resampling whole benchmark datasets; they are not significance tests."
            aside={<span className="small">Measured on: {scope}</span>}
          >
            <Scorecard data={data} />
          </Panel>
          <div className="grid even">
            <Panel
              title="Which labelled behaviours are found"
              help="Share of the customers the benchmark labels with each kind of return abuse that the 5% budget reaches. One customer can be in more than one row."
            >
              <Key model={selected ? selected.name : "selected model"} />
              <div className="stack">
                {ACTIONS.map(([code, text]) => (
                  <Versus key={code} name={text} model={selected ? find(selected.metrics, code)?.value ?? null : undefined} rule={find(baseline.metrics, code)?.value} />
                ))}
              </div>
              <h3>Other review budgets</h3>
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Budget</th>
                      <th scope="col">Rule precision / recall</th>
                      <th scope="col">Model precision / recall</th>
                    </tr>
                  </thead>
                  <tbody>
                    {BUDGETS.map(([budget, text]) => {
                      const value = (id: string, code: string) => pick(experiment.sensitivity_metrics, `budget:${budget}`, code, id)?.value;
                      return (
                        <tr key={budget}>
                          <th scope="row">Top {text}</th>
                          <td className="num">
                            {percent(value(RULE, "precision"))} / {percent(value(RULE, "recall"))}
                          </td>
                          <td className="num">{selected ? `${percent(value(selected.id, "precision"))} / ${percent(value(selected.id, "recall"))}` : "n/a"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
            <Panel title="By benchmark dataset" help="Precision at the 5% budget on each validation dataset. The line on the model's bar is the rule on the same dataset.">
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Benchmark dataset</th>
                      <th scope="col">Rule precision</th>
                      <th scope="col">Model precision</th>
                    </tr>
                  </thead>
                  <tbody>
                    {worlds.map((world) => {
                      const rule = pick(experiment.per_world_metrics, world, "precision", RULE);
                      return (
                        <tr key={world}>
                          <th scope="row">{world.slice("world:".length)}</th>
                          <td className="num">
                            <Share metric={rule} tone="quiet" />
                          </td>
                          <td className="num">
                            {selected ? <Share metric={pick(experiment.per_world_metrics, world, "precision", selected.id)} mark={rule?.value} tone="accent" /> : "n/a"}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <h3>Final test</h3>
              {testMetrics.length === 0 ? (
                <p className="muted">The final test has not been run. A model is promoted only after it passes.</p>
              ) : (
                <MetricRows
                  metrics={testMetrics.map((m) => ({ ...m, name: `${NAMES[m.ranking ?? ""] ?? m.ranking ?? ""}: ${TEST_MEASURES[m.code ?? ""]}` }))}
                  mark={(m) => (m.ranking === RULE ? null : testMetrics.find((other) => other.ranking === RULE && other.code === m.code)?.value)}
                  tone={(m) => (m.ranking === RULE ? "quiet" : "accent")}
                />
              )}
            </Panel>
          </div>
          <Panel
            title="Where the model is wrong, and how it differs from the rule"
            help="Groups overlap and are not added up. Most false positives are honest customers with repeated genuine delivery failures. Most missed customers labelled as return abuse in the benchmark acted only once."
          >
            <div className="grid even">
              <div>
                <MetricRows metrics={experiment.error_account.filter((m) => m.slice === "validation")} />
              </div>
              <div>
                {experiment.error_account.some((m) => m.slice === "test") && <MetricRows metrics={experiment.error_account.filter((m) => m.slice === "test")} />}
              </div>
            </div>
          </Panel>
          <div className="grid even">
            <Panel
              title="Honest customers sent for review"
              help={"Share of each honest group that would be sent for review at the 5% budget, on training data. The line on the model's bar is the rule. Groups overlap; rows marked gate group are checked by the gate. Honest customers whose parcels genuinely went missing or arrived wrong more than once have a record that looks like repeated deceptive claims, so a claim-driven model is most likely to send them for review wrongly. Treat a claim-driven selection as a reason to look at the deliveries, not as a finding." + repeatNote}
            >
              <HonestGroups experiment={experiment} />
            </Panel>
            <Panel
              title="Stress tests: one setting changed per test"
              help={"Precision at the 5% budget of the frozen models on benchmark datasets that took no part in training. Diagnostic only; nothing is selected from them. The level moves with how often customers labelled as return abuse in the benchmark act; the ordering of rule and model does not. The gap is the result, not the percentage. The badge on a row is the gate against the rule on that dataset." + stressNote}
            >
              <StressWorlds experiment={experiment} selectedId={selected?.id ?? null} />
            </Panel>
          </div>
          <div className="grid even">
            <Panel
              title="Difficulty and what the result depends on"
              help="The difficulty of the benchmark is a design setting with stated targets; these checks were made on training data before any validation data existed. A calibration figure is drawn against its target range; the line on the other bars is the return-rate rule. The model leans on two things this benchmark makes sharp, and how sharp is a setting of the benchmark: customers labelled as return abuse in the benchmark claim far more often than deliveries really fail, and honest customers rarely return in the last quarter of the window. Real customers blur both, so on real data both signals would be weaker. The figure without either family is the floor to keep in mind. The calibration levers changed, if any, are listed under the bars."
            >
              <MetricRows
                metrics={references.filter((m) => m.slice === "calibration" || m.slice === "ablation")}
                mark={(m) => (m.slice === "ablation" && m.code !== "ablation.rule" ? ablationRule?.value : null)}
                tone={(m) => (m.code === "ablation.rule" ? "quiet" : "accent")}
              />
              <Row name="Calibration levers changed">{experiment.difficulty_calibration.calibrated ? experiment.difficulty_calibration.levers.join(", ") : "None"}</Row>
              <Row name="Calibration record">{experiment.difficulty_calibration.record_ref ?? "n/a"}</Row>
            </Panel>
            <Panel
              title="Style signals and wardrobing indicator (report only)"
              help="These are reported, never gated. They are shown to an analyst as evidence and are not part of the model score."
            >
              <MetricRows metrics={[...experiment.style_metrics, ...experiment.wardrobing_metrics]} />
            </Panel>
          </div>
          <div className="grid even">
            <Panel title="Limits">
              <ul className="facts">
                {experiment.coverage_limitations.map((text) => (
                  <li key={text}>{text}</li>
                ))}
              </ul>
            </Panel>
            <TruthReveal experimentId={experimentId} />
          </div>
          <Manifest summary={summary} />
        </>
      )}
    </div>
  );
}
