// The Evidence tab: what the score rests on, the patterns that hold for the customer (the neutral measures behind a
// closed "Other measures"), which return lines carry an observation, the memo and the wardrobing indicator: a panel of
// its own when one of its signals fired, a row of the observed patterns when none did. With model detail on, the analyst
// rules and the threshold slider too.
import { useState } from "react";
import { Link } from "react-router-dom";
import type { Case, Curves, ScoreDistribution, Signal } from "../../api";
import { useWorkspace } from "../../App";
import { GateBadge } from "../../components/CustomerTable";
import { Badge, Info, MeterRow, Panel, Row, Split, ist, label, number, plural, rupees, useModelDetail } from "../../components/ui";
import { GATE_HELP, GATE_LABEL, GATE_MEANING } from "../../derive";
import { OBSERVATION_HELP, OBSERVATION_LABEL, canTellLines, commonWindow, expectedPhrase, lineTotals, patternHolds, signalOf, signalShare, signalValue, skuGroups, valueOf, type Observation } from "./lines";

/** A family counts as carrying the score when a typical customer's values there move it by a point or more. */
const LEANS_ON = 1;

// ---------------------------------------------------------------- what drives the score
export function Drivers({ data }: { data: Case }) {
  const [detail] = useModelDetail();
  const b = data.score_breakdown;
  const score = data.customer.risk_score;
  // the rulebook is a report-only reference: it shows with model detail, beside the other internals
  const rules = detail && data.rules_fired.length > 0 && (
    <>
      <h3>
        Analyst rules that would have fired
        <Info text="The rulebook is a report-only reference. It is not part of the score." />
      </h3>
      <ul className="case-rules">
        {data.rules_fired.map((rule) => (
          <li key={rule.rule_id}>
            <Badge text={rule.fired === null ? "n/a" : rule.fired ? "fired" : "not fired"} tone={rule.fired ? "amber" : "gray"} /> {rule.label}
          </li>
        ))}
      </ul>
    </>
  );
  if (!b || score === null) {
    return (
      <Panel title="What drives the score">
        <p className="muted">{score === null ? "No score: this customer is not ranked." : "No breakdown was recorded for this run."}</p>
        {rules}
      </Panel>
    );
  }
  const widest = Math.max(1, ...b.families.map((f) => Math.abs(f.delta_points)));
  const selected = data.customer.selected_for_review;
  const ordered = [...b.families].sort((x, y) => x.delta_points - y.delta_points);
  // a selected case that would leave the queue without a family leans on it, however small the move in points
  const decisive = (f: (typeof ordered)[number]) => selected && !f.in_queue_without && f.delta_points < 0;
  const leans = ordered.filter((f) => f.delta_points <= -LEANS_ON || decisive(f));
  return (
    <Panel
      title="What drives the score"
      help={`Each line asks one question: if this customer looked like a typical customer on this group of evidence alone (${b.typical_from === "training" ? "the training median" : "this dataset's median"}), and everything else stayed as it is, where would the score be? A bar to the right is evidence the score leans on; a bar to the left counts in the customer's favour. These are not parts that add up to the score.`}
    >
      <div className="stack">
        {ordered.map((f) => {
          const width = (Math.abs(f.delta_points) / widest) * 50;
          const raises = f.delta_points < 0;
          return (
            <div key={f.family}>
              <div className="pair">
                <strong>{f.label}</strong>
                <span className="small num">
                  score {f.score_without.toFixed(1)} without it
                  {decisive(f) && (
                    <>
                      {" "}
                      <span className="chip">leaves the queue without it</span>
                      <Info text="With a typical customer's values here, and everyone else unchanged, this case would be outside the review queue." />
                    </>
                  )}
                </span>
              </div>
              <span className="case-diverge" aria-hidden="true">
                {f.delta_points !== 0 && <span className={"case-diverge-bar" + (raises ? "" : " favour")} style={{ left: raises ? "50%" : `${50 - width}%`, width: `${width}%` }} />}
                <span className="case-diverge-centre" />
              </span>
              {detail && (
                <small className="muted">
                  {f.delta_points > 0 ? "+" : f.delta_points < 0 ? "\u2212" : ""}
                  {Math.abs(f.delta_points).toFixed(1)} points &middot; {f.feature_count ? plural(f.feature_count, "feature") : "not read by this bundle"}
                </small>
              )}
            </div>
          );
        })}
      </div>
      <div className="pair small case-diverge-axis">
        <span>&larr; in the customer's favour</span>
        <span>raises the score &rarr;</span>
      </div>
      {leans.length === 0 && <p className="small">No single group of evidence holds this score up: each moves it by less than a point.</p>}
      {rules}
    </Panel>
  );
}

// ---------------------------------------------------------------- observed patterns
/** The signal each pattern chip is built from, so a figure is drawn once. */
const TAG_CODE: Record<string, string> = { repeat_claims: "claim_lines", linked_claims: "coordinated_claim_share", late_returns: "late_return_lines" };
const OTHER_SIGNALS = ["late_return_lines", "claim_lines", "claim_share", "coordinated_claim_share", "damage_reason_share", "requested_refund_ratio", "open_window_share"];

/** One pattern: its name, its figure with the base it is a share of, and a bar only where there is a share to draw. */
function PatternRow({ name, value, share, tone, help }: { name: string; value: string; share: number | null; tone?: "flag"; help?: string }) {
  if (share !== null) return <MeterRow name={name} value={value} share={share} tone={tone} help={help} />;
  return (
    <div className="pair case-plain">
      <strong>
        {name}
        {help && <Info text={help} />}
      </strong>
      <span className="num">{value}</span>
    </div>
  );
}

/** The wardrobing indicator has a panel of its own only when one of its signals fired; otherwise it is one row of the
 *  observed patterns, so a card with a single figure never sits as a tall empty box. */
export const wardrobingFired = (data: Case) => data.wardrobing.signals.length > 0;
const WARDROBING_EMPTY: Record<string, string> = {
  insufficient_evidence: "No item return to assess.",
  incomplete: "Too few other customers in this dataset to compare with.",
};

export function Patterns({ data }: { data: Case }) {
  const primary = data.customer.primary_signals;
  const basket = data.customer.basket_expectation;
  const drawn = new Set(primary.map((p) => TAG_CODE[p.tag]).filter(Boolean));
  const others = OTHER_SIGNALS.map((code) => signalOf(data, code)).filter((s): s is Signal => s !== null && s.value !== null && !drawn.has(s.code));
  const window = signalOf(data, "median_window_ratio");
  const medianDay = valueOf(data, "median_return_day");
  const sameWindow = commonWindow(data.timeline);
  const day = medianDay === null ? null : number(medianDay, Number.isInteger(medianDay) ? 0 : 1);
  // the day against the window where every request has the same one; otherwise the day, and how far into its own window
  const timing =
    day !== null && sameWindow !== null
      ? `day ${day} of ${sameWindow}`
      : [day !== null ? `day ${day} after delivery` : null, window && window.value !== null ? `${(window.value * 100).toFixed(0)}% into the window` : null].filter(Boolean).join(", ");
  const w = data.wardrobing;
  const inline = !wardrobingFired(data);
  const measures = (timing ? 1 : 0) + others.length;
  return (
    <Panel
      title="Observed patterns"
      help="Counts from this customer's own lines, each with what it is a share of. The rows in orange are the patterns the run found for this customer and the queue lists, the one the score leans on most first. Other measures are the neutral figures behind them. A request the customer withdrew is not counted; a rejected one is."
    >
      <div className="stack">
        {primary.map((p) =>
          p.tag === "returns_above_expected" && basket ? (
            // the same units, expectation and range the Returns tab draws, in place of a bare z-score
            <PatternRow key={p.tag} name={p.label} value={expectedPhrase(basket)} share={null} help="Units requested for return on mature sale lines against what other customers buying the same products request. The Returns tab draws it." />
          ) : (
            <PatternRow key={p.tag} name={p.label} value={signalValue(p)} share={signalShare(p)} tone="flag" help={p.family ? undefined : "Shown as evidence; not an input to the model."} />
          ),
        )}
        {primary.length === 0 && (
          <p className="small case-plain">
            {measures === 0 ? "No return request to describe." : "None of the listed patterns: repeated claims, linked claims, late returns, returns well above expected, shared identifiers."}
          </p>
        )}
        {inline && (
          <PatternRow
            name="Wardrobing indicator"
            value={`${w.indicator_score === null ? "not available" : `${w.indicator_score} / 100`} · ${WARDROBING_EMPTY[w.status] ?? label(w.status)}`}
            share={null}
            help={["Integer points from the indicator's own signals; separate from the model score. None of them fired for this customer.", w.limitation].filter(Boolean).join(" ")}
          />
        )}
        {measures > 0 && (
          <details className="case-more">
            <summary>Other measures ({measures})</summary>
            <div className="stack">
              {timing && <PatternRow name={window?.label ?? "Median return time"} value={timing} share={window?.value ?? null} help="The median over this customer's counted, timed return requests. Return windows differ by product, so the position is a share of each line's own window." />}
              {others.map((s) => (
                <PatternRow key={s.code} name={s.label} value={signalValue(s)} share={signalShare(s)} />
              ))}
            </div>
          </details>
        )}
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------- return lines to check
/** The chips of a line or a SKU: orange where the pattern holds for this customer, grey where it is a single observation. */
export function ObservationChips({ customer, observations }: { customer: Case["customer"]; observations: Observation[] }) {
  return (
    <>
      {observations.map((o) => (
        <span key={o} className={"chip" + (patternHolds(customer, o) ? " flag" : "")}>
          {OBSERVATION_LABEL[o]}
        </span>
      ))}
    </>
  );
}

const NOTHING_SHOWN = 14;
export function LinesToCheck({ data, runId, onSeeLines }: { data: Case; runId: string; onSeeLines: () => void }) {
  if (!canTellLines(data.timeline)) return null;
  const c = data.customer;
  const totals = lineTotals(data.timeline, c);
  const { toCheck, nothing } = skuGroups(data.timeline);
  const nameOf = new Map(data.styles.map((s) => [s.style_id, s.name]));
  const headline = `${number(totals.toCheck)} of ${plural(totals.lines, "return line")} ${totals.toCheck === 1 ? "carries" : "carry"} an observation`;
  return (
    <Panel title="Return lines to check" help={OBSERVATION_HELP}>
      {totals.lines === 0 ? (
        <p className="muted">No counted return request.</p>
      ) : (
        <>
          <p className="case-headline">
            <strong>{headline}</strong>
            {totals.refunded > 0 && (
              <>
                {" "}
                &middot; <span className="num">{rupees(totals.refundedToCheck) || "INR 0"}</span> of <span className="num">{rupees(totals.refunded)}</span> refunded
              </>
            )}
          </p>
          <Split
            label={`${headline}; ${totals.inPattern} of them in a pattern the run found for this customer`}
            format={(value) => number(value)}
            parts={[
              { name: "Lines in a pattern found for this customer", value: totals.inPattern, color: "var(--flag)" },
              { name: "Lines with a single observation", value: totals.toCheck - totals.inPattern, color: "var(--muted)" },
              { name: "Lines with nothing noted", value: totals.lines - totals.toCheck, color: "var(--calm)" },
            ]}
          />
          <div className="grid even case-skus">
            <div>
              <h3>SKUs with lines to check</h3>
              {toCheck.length === 0 ? (
                <p className="muted">No return line carries an observation.</p>
              ) : (
                <ul className="case-skulist">
                  {toCheck.map((g) => (
                    <li key={g.sku}>
                      <strong className="mono">{g.sku}</strong>
                      {g.style_id && <Link to={`/runs/${runId}/styles/${g.style_id}`}>{nameOf.get(g.style_id) ?? g.style_id}</Link>}
                      <ObservationChips customer={c} observations={g.observations} />
                      <span className="small num">
                        {g.toCheck} of {plural(g.lines, "line")}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div>
              <h3>SKUs with nothing noted</h3>
              {nothing.length === 0 ? (
                <p className="muted">Every returned SKU has a line to check.</p>
              ) : (
                <div className="rowline">
                  {nothing.slice(0, NOTHING_SHOWN).map((g) => (
                    <span key={g.sku} className="chip mono">
                      {g.sku}
                      {g.lines > 1 ? ` \u00d7${g.lines}` : ""}
                    </span>
                  ))}
                  {nothing.length > NOTHING_SHOWN && <span className="small">+{nothing.length - NOTHING_SHOWN} more, in Returns</span>}
                </div>
              )}
            </div>
          </div>
          {totals.toCheck > 0 && (
            <p className="actions case-after">
              <button type="button" onClick={onSeeLines}>
                See the lines to check
              </button>
            </p>
          )}
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- wardrobing indicator
/** Shown when a signal of the indicator fired (wardrobingFired); otherwise the indicator is a row of the observed patterns. */
export function Wardrobing({ data }: { data: Case }) {
  const w = data.wardrobing;
  return (
    <Panel title="Wardrobing indicator" help={w.limitation || undefined} aside={<Badge text={w.status} tone={w.status === "elevated" ? "amber" : "gray"} />}>
      <div className="stack">
        <MeterRow
          name="Indicator score"
          help="Integer points from the signals below; separate from the model score."
          value={w.indicator_score === null ? "not available" : `${w.indicator_score} / 100`}
          share={w.indicator_score === null ? null : w.indicator_score / 100}
          tone={w.status === "elevated" ? "flag" : "ink"}
        />
        {w.signals.map((signal) => (
          <MeterRow key={signal.code} name={signal.label} value={signalValue(signal)} share={signalShare(signal)} />
        ))}
      </div>
      {w.signals.length === 0 && (
        <p className="muted case-after">
          {w.status === "insufficient_evidence" ? "No item return to assess." : w.status === "incomplete" ? "Too few other customers in this dataset to compare with." : "No signal fired."}
        </p>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- memo
const PANEL_LABEL = { expected: "Expected vs actual", returns: "Return behaviour", linked: "Linked accounts", wardrobing: "Wardrobing" } as const;
const MEMO_REASON: Record<string, string> = {
  no_api_key: "This deployment has no key for the drafting model.",
  declined: "The drafting model declined this case twice.",
  not_json: "The draft was not valid JSON twice.",
  api_unreachable: "The drafting model could not be reached.",
  error: "Drafting failed.",
};

export function MemoPanel({ data }: { data: Case }) {
  const [detail] = useModelDetail();
  const m = data.memo;
  const gate = data.customer.gate_outcome;
  const nextStep = (
    <div>
      <h3>
        Suggested next step
        <Info text={`${gate ? GATE_MEANING[gate] : "No suggestion: this customer is not ranked."} ${GATE_HELP}`} />
      </h3>
      <GateBadge gate={gate} />
      {m.status === "ok" && m.recommended_action && gate && m.recommended_action !== gate && (
        <>
          <small className="muted"> the memo reads {GATE_LABEL[m.recommended_action]}</small>
          <Info text="The two can differ. The suggested next step is a stated rule over the run's results: in the review queue or not, a coordinated group, the wardrobing indicator. The memo's reading is the drafting model's own suggestion from the same case. The memo is a draft and changes nothing; the rule is what the queue shows." />
        </>
      )}
    </div>
  );
  return (
    <Panel
      title="Investigation memo"
      help="A draft written from the case as shown and checked against it: every number cited is a value or denominator of the case. A draft for a reviewer, never a decision."
      aside={<Badge text={m.status === "ok" ? "draft" : m.status} tone="gray" />}
    >
      {m.status === "ok" ? (
        <div className="case-memo">
          <div className="wide">
            <h3>Summary</h3>
            <p>{m.summary}</p>
          </div>
          <div>
            <h3>Key evidence</h3>
            <ul className="facts">
              {m.key_evidence.map((item, i) => (
                <li key={i}>
                  {item.statement}
                  <small>
                    {PANEL_LABEL[item.panel]} / {number(item.value, Number.isInteger(item.value) ? 0 : 2)}
                    {item.denominator !== null ? ` of ${number(item.denominator, Number.isInteger(item.denominator) ? 0 : 2)}` : ""}
                  </small>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3>Alternative explanations</h3>
            <ul className="facts">
              {m.alternative_explanations.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          </div>
          {nextStep}
          <p className="small wide">
            Drafted {ist(m.generated_at)}
            {detail ? ` / ${m.model} / attempt ${m.attempts}` : ""}
          </p>
        </div>
      ) : (
        <>
          {m.status === "pending" ? (
            <p className="muted" role="status">
              Being drafted; it arrives after the run.
            </p>
          ) : m.status === "not_selected" ? (
            <p className="muted">No memo: memos are drafted for customers in the review queue only.</p>
          ) : (
            <p className="muted">
              Memo unavailable. {MEMO_REASON[m.reason ?? ""] ?? `The draft did not pass the check (${m.reason}).`}
              {m.attempts ? ` ${plural(m.attempts, "attempt")}.` : ""}
            </p>
          )}
          {nextStep}
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- threshold slider (model detail)
export function Slider({ data, distribution, curves }: { data: Case; distribution: ScoreDistribution | null; curves: Curves | null }) {
  const { run } = useWorkspace();
  const [threshold, setThreshold] = useState<number | null>(null);
  if (!distribution) return null;
  const edges = distribution.bins.map((b) => b.lower);
  const budgetEdge = distribution.threshold_score !== null ? edges.filter((e) => e <= (distribution.threshold_score as number)).at(-1) ?? 0 : 0;
  const t = threshold ?? budgetEdge;
  const bin = distribution.bins.find((b) => b.lower === t) ?? distribution.bins[0];
  const size = bin.at_or_above;
  const score = data.customer.risk_score;
  const inQueue = score !== null && score >= t;
  const heavy = curves ? [...curves.points].sort((a, b) => Math.abs(a.k - size) - Math.abs(b.k - size))[0] : null;
  const maxCount = Math.max(1, ...distribution.bins.map((b) => b.count));
  return (
    <Panel title="If the threshold moved" help="Counts over this run's stored scores. Moving the slider changes nothing about the run." aside={<span className="small">queue at any score</span>}>
      <div className="histogram" aria-hidden="true">
        {distribution.bins.map((b) => (
          <span key={b.lower} className={b.lower >= t ? "above" : ""} style={{ height: `${(b.count / maxCount) * 100}%` }} title={`${b.lower}-${b.upper}: ${b.count}`} />
        ))}
      </div>
      <input
        type="range"
        className="slider"
        min={0}
        max={100 - distribution.bin_width}
        step={distribution.bin_width}
        value={t}
        onChange={(e) => setThreshold(Number(e.target.value))}
        aria-label="Score threshold"
      />
      <Row
        name={`Queue at a threshold of ${t}`}
        help={`Customers scoring at or above the threshold, of the eligible customers of this run.${distribution.review_budget !== null ? ` The run's budget is ${number(distribution.review_budget)}${run && run.threshold_score !== null ? `, which cuts at a score of ${run.threshold_score.toFixed(1)}` : ""}.` : ""}`}
      >
        {number(size)} of {number(distribution.eligible_count)} eligible customers
      </Row>
      <Row name="This customer">{score === null ? "has no score" : inQueue ? "would be in the queue" : "would be outside the queue"}</Row>
      {heavy && (
        <Row
          name={`Benchmark labels at a queue of ${number(heavy.k)}`}
          help={`Evaluation only, from the benchmark's own labels: how many of the customers it labels as abuse, and how many legitimate heavy returners, a queue of this size would hold.${heavy.k !== size ? " The nearest published point to the queue size above." : ""}`}
        >
          {number(heavy.model_abusers_caught)} of {number(curves!.abusers)} labelled as abuse / {number(heavy.model_legitimate_heavy_reviewed)} of {number(curves!.legitimate_heavy_returners)} legitimate heavy returners
        </Row>
      )}
      {threshold !== null && threshold !== budgetEdge && (
        <button type="button" onClick={() => setThreshold(null)}>
          Back to the budget cut
        </button>
      )}
    </Panel>
  );
}

