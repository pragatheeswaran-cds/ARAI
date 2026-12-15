import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ApiError, allPages, api, newKey, type Case, type Community, type Curves, type Disposition, type ReviewKind, type ScoreDistribution, type Signal } from "../api";
import { useSession, useWorkspace } from "../App";
import { Chips, GateBadge, SCORE_HELP, StateBadge, TierBadge, workflowNote } from "../components/CustomerTable";

import { Badge, Callout, CopyId, ErrorBox, LoadState, PageTitle, Panel, Row, ist, label, number, percent, rupees, shortId, useLoad, useModelDetail } from "../components/ui";
import { CLEARED_REASON, GATE_HELP, GATE_LABEL, GATE_MEANING, OUTCOME_LABEL, STATE_LABEL, TIER_LABEL, VERDICT, caseId, caseSummary, clearedHeavyReturner, earlierDecisionNote, hasCase, historyNote, notObserved, rawRate, snapshotDate } from "../derive";

/** A family counts as carrying the score when a typical customer's values there move it by a point or more. */
const LEANS_ON = 1;
const TABS = ["evidence", "returns", "linked accounts", "history", "notes"] as const;
type Tab = (typeof TABS)[number];
const SHARES = new Set(["share", "share of requested units", "share of claim lines", "share of window", "share of item-return lines"]);
const PANEL_LABEL = { expected: "Expected vs actual", returns: "Return behaviour", linked: "Linked accounts", wardrobing: "Wardrobing" } as const;
const MEMO_REASON: Record<string, string> = {
  no_api_key: "This deployment has no key for the drafting model, so no memo is drafted. The evidence panels are complete without it.",
  declined: "The drafting model declined this case twice.",
  not_json: "The draft was not valid JSON twice.",
  api_unreachable: "The drafting model could not be reached.",
  error: "Drafting failed.",
};

function signalValue(signal: Signal): string {
  if (signal.value === null) return "not available";
  if (SHARES.has(signal.unit) || signal.unit === "share") return percent(signal.value);
  if (signal.unit === "score") return signal.value.toFixed(2);
  const value = number(signal.value, Number.isInteger(signal.value) ? 0 : 1);
  return signal.denominator === null ? `${value} ${signal.unit}` : `${value} / ${number(signal.denominator)} ${signal.unit.replace(/^(units )?of /, "")}`;
}
const signalOf = (data: Case, code: string) => data.signals.find((s) => s.code === code) ?? null;
const valueOf = (data: Case, code: string) => signalOf(data, code)?.value ?? null;

// ---------------------------------------------------------------- building blocks of this page
/** The tab icons: plain line drawings, hidden from assistive technology (the tab's text names it). */
const TAB_ICON: Record<Tab, ReactNode> = {
  evidence: <path d="M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5" />,
  returns: <path d="M4 11a8 8 0 0 1 14-4.3L20 9M20 4v5h-5M20 13a8 8 0 0 1-14 4.3L4 15M4 20v-5h5" />,
  "linked accounts": (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1M16 4.6a3.5 3.5 0 0 1 0 6.8M21 20v-1a4 4 0 0 0-3-3.9" />
    </>
  ),
  history: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  notes: <path d="M6 3h9l4 4v14H6zM9 9h6M9 13h6M9 17h4" />,
};

type Kpi = { name: string; value: ReactNode; note?: ReactNode; title?: string };
/** The strip of headline figures at the top of a tab. */
function Kpis({ caption, items }: { caption: string; items: Kpi[] }) {
  return (
    <section className="kpis" aria-label={caption}>
      {items.map((item) => (
        <div className="kpi" key={item.name}>
          <div className="kpi-name">{item.name}</div>
          <div className="kpi-value" title={item.title}>
            {item.value}
          </div>
          {item.note && <small>{item.note}</small>}
        </div>
      ))}
    </section>
  );
}

/** A modal dialog: focus moves in and stays in, Escape or a click outside closes it, and focus goes back where it was. */
function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    (box.current?.querySelector<HTMLElement>("textarea") ?? box.current?.querySelector<HTMLElement>("button"))?.focus();
    return () => before?.focus();
  }, []);
  const keys = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== "Tab") return;
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>("button:not(:disabled), select, textarea, a[href]") ?? []);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title" ref={box} onKeyDown={keys}>
        <div className="panel-head">
          <h2 id="dialog-title">{title}</h2>
          <button type="button" className="quiet" onClick={onClose}>
            Cancel
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- header
/** One sentence for a customer outside the queue: the templated cleared reason, never generated text. */
function ClearedHeader({ data }: { data: Case }) {
  const { run } = useWorkspace();
  const c = data.customer;
  if (c.eligibility_status !== "eligible" || c.selected_for_review || !c.cleared_reason) return null;
  const heavy = run ? clearedHeavyReturner(c, run) : false;
  const rate = rawRate(c);
  return (
    <Callout>
      <strong>Not in the review queue{heavy ? ", although a heavy returner" : ""}.</strong> {CLEARED_REASON[c.cleared_reason]}.
      {heavy && run?.heavy_returner_cutoff !== null && run && rate !== null && (
        <> Raw return rate {percent(rate, 0)}, at or above this run's heavy-returner cutoff of {percent(run.heavy_returner_cutoff, 0)}.</>
      )}{" "}
      {c.absent_signals?.length ? <>Not observed for this customer: {notObserved(c)}. </> : null}
      The model read the basket, the claims and the timing, not the rate alone.
    </Callout>
  );
}

// ---------------------------------------------------------------- evidence: why this score
function Breakdown({ data }: { data: Case }) {
  const [detail] = useModelDetail();
  const b = data.score_breakdown;
  const score = data.customer.risk_score;
  if (!b || score === null) {
    return (
      <Panel title="Why this score">
        <p className="muted">{score === null ? "No score: this customer is not ranked." : "No breakdown was recorded for this run."}</p>
      </Panel>
    );
  }
  const widest = Math.max(1, ...b.families.map((f) => Math.abs(f.delta_points)));
  const selected = data.customer.selected_for_review;
  const ordered = [...b.families].sort((x, y) => x.delta_points - y.delta_points);
  // a selected case that would leave the queue without a family leans on it, however small the move in points
  const decisive = (f: (typeof ordered)[number]) => selected && !f.in_queue_without && f.delta_points < 0;
  const leans = ordered.filter((f) => f.delta_points <= -LEANS_ON || decisive(f));
  const favour = ordered.filter((f) => f.delta_points >= LEANS_ON);
  const quiet = ordered.filter((f) => Math.abs(f.delta_points) < LEANS_ON && !decisive(f));
  return (
    <Panel title="Why this score" aside={<span className="small">score {score.toFixed(1)}</span>}>
      <p className="muted">
        What the score rests on for this customer. Each line asks one question: if this customer looked like a typical customer on this group of
        evidence alone, and everything else stayed as it is, where would the score be?
      </p>
      <ul className="drivers">
        {leans.map((f) => (
          <li key={f.family}>
            <strong>{f.label}</strong>: the score leans on this.
            <small>
              With a typical customer's values here the score would be {f.score_without.toFixed(1)} instead of {score.toFixed(1)}
              {selected ? (f.in_queue_without ? ", and the case would still be in the queue." : ", and the case would leave the queue.") : "."}
            </small>
          </li>
        ))}
        {leans.length === 0 && (
          <li>
            No single group of evidence holds this score up.
            <small>Setting any one group to a typical customer's values lowers the score by less than a point{selected ? " and leaves the case in the queue" : ""}.</small>
          </li>
        )}
        {favour.map((f) => (
          <li key={f.family}>
            <strong>{f.label}</strong>: this counts in the customer's favour.
            <small>With a typical customer's values here the score would be higher, {f.score_without.toFixed(1)} instead of {score.toFixed(1)}.</small>
          </li>
        ))}
        {quiet.length > 0 && leans.length > 0 && (
          <li>
            Little or no effect on this score: {quiet.map((f) => f.label.toLowerCase()).join(", ")}.
          </li>
        )}
      </ul>
      {detail && (
        <>
      <p className="muted">
        Model detail. The score the frozen model gives when one feature family sits at typical values ({b.typical_from === "training" ? "the training median" : "this snapshot's median"}) and
        everything else stays as observed. A family that lowers the score when set to typical is one the score leans on. These are not parts that add
        up to the score.
      </p>
      <div className="tablewrap">
        <table className="breakdown">
          <thead>
            <tr>
              <th scope="col">Feature family</th>
              <th scope="col">Score with it at typical values</th>
              <th scope="col">Change</th>
              <th scope="col" title="The counterfactual: would this customer still be in the queue, everyone else unchanged?">
                Without it
              </th>
            </tr>
          </thead>
          <tbody>
            {b.families.map((f) => (
              <tr key={f.family}>
                <th scope="row">
                  {f.label}
                  <small>{f.feature_count ? `${f.feature_count} feature(s)` : "not read by this bundle"}</small>
                </th>
                <td>{f.score_without.toFixed(1)}</td>
                <td>
                  <span className="delta-track" aria-hidden="true">
                    <span
                      className="delta-bar"
                      style={{
                        left: f.delta_points < 0 ? `${50 - (Math.abs(f.delta_points) / widest) * 50}%` : "50%",
                        width: `${(Math.abs(f.delta_points) / widest) * 50}%`,
                      }}
                    />
                  </span>{" "}
                  {f.delta_points > 0 ? "+" : ""}
                  {f.delta_points.toFixed(1)}
                </td>
                <td>
                  {f.in_queue_without ? "still in the queue" : "out of the queue"}
                  <small>tier {TIER_LABEL[f.tier_without]}</small>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
        </>
      )}
      <h3>Analyst rules that would have fired</h3>
      <ul className="facts">
        {data.rules_fired.map((rule) => (
          <li key={rule.rule_id}>
            {rule.fired === null ? "n/a" : rule.fired ? "Fired" : "Not fired"}: {rule.label}
          </li>
        ))}
      </ul>
      <p className="muted">The rulebook is a report-only reference. It is not part of the score.</p>
    </Panel>
  );
}

// ---------------------------------------------------------------- evidence: expected vs actual, in three lines
function ExpectedSummary({ data, onOpenReturns }: { data: Case; onOpenReturns: () => void }) {
  const [detail] = useModelDetail();
  const b = data.customer.basket_expectation;
  if (!b) return <Panel title="Expected vs actual returns"><p className="muted">No mature purchase yet, so there is no expectation.</p></Panel>;
  return (
    <Panel title="Expected vs actual returns" aside={<span className="small">units on mature sale lines</span>}>
      <Row name="Actual units requested for return" note="Rejected requests count, because an attempt is evidence; withdrawn requests do not">
        {number(b.actual_units)} of {number(b.purchased_units)} bought
      </Row>
      <Row name="Expected for this basket" note="From other customers who bought the same products">
        {b.expected_units.toFixed(1)}
      </Row>
      <Row name="Usual range for this basket" note={detail ? "Expected plus or minus two standard deviations" : "A rule-of-thumb range around the expected figure, from how much buyers of the same products vary"}>
        {b.band_low !== null && b.band_high !== null ? `${b.band_low.toFixed(1)} to ${b.band_high.toFixed(1)} units` : "not available"}
      </Row>
      <p className="actions">
        <button type="button" onClick={onOpenReturns}>
          See the chart, timing and styles in Returns
        </button>
      </p>
    </Panel>
  );
}

function Wardrobing({ data }: { data: Case }) {
  const w = data.wardrobing;
  return (
    <Panel title="Wardrobing indicator" aside={<Badge text={w.status} tone={w.status === "elevated" ? "amber" : "gray"} />}>
      <Row name="Indicator score" note="Integer points from the signals below; separate from the model score">
        {w.indicator_score === null ? "not available" : `${w.indicator_score} / 100`}
      </Row>
      {w.signals.length === 0 ? (
        <p className="muted">{w.status === "insufficient_evidence" ? "No item return to assess." : w.status === "incomplete" ? "Too few other customers in this snapshot to compare with." : "No signal fired."}</p>
      ) : (
        w.signals.map((signal) => (
          <Row key={signal.code} name={signal.label}>
            {signalValue(signal)}
          </Row>
        ))
      )}
      <p className="muted">{w.limitation}</p>
    </Panel>
  );
}

// ---------------------------------------------------------------- returns: the figures, the chart, timing and styles
/** Where the requested units sit against the usual range for this basket. */
function againstRange(b: NonNullable<Case["customer"]["basket_expectation"]>): "above" | "within" | "below" | null {
  if (b.band_low === null || b.band_high === null) return null;
  return b.actual_units > b.band_high ? "above" : b.actual_units < b.band_low ? "below" : "within";
}

function ReturnFigures({ data }: { data: Case }) {
  const b = data.customer.basket_expectation;
  const counts = data.customer.support_counts;
  const requested = b ? b.actual_units : counts.mature_requested_units;
  const purchased = b ? b.purchased_units : counts.mature_purchased_units;
  const rate = valueOf(data, "raw_return_rate") ?? (purchased ? requested / purchased : null);
  const expectedRate = valueOf(data, "expected_return_rate") ?? (b && purchased ? b.expected_units / purchased : null);
  const ratio = b && b.expected_units > 0 ? b.actual_units / b.expected_units : null;
  const where = b ? againstRange(b) : null;
  return (
    <Kpis
      caption="Returns at a glance"
      items={[
        {
          name: "Return Requests",
          value: (
            <>
              {number(requested)} / {number(purchased)} <span className="unit">units</span>
            </>
          ),
          note: "requested of bought, on mature sale lines",
        },
        { name: "Observed Return Rate", value: percent(rate, 0), note: "rejected requests count; withdrawn ones do not" },
        { name: "Expected Return Rate", value: percent(expectedRate, 0), note: "from other customers who bought the same products" },
        {
          name: "vs Expected",
          value: ratio === null ? "n/a" : <span className={"pill" + (where === "above" ? " amber" : "")}>{ratio.toFixed(1)}&times; expected</span>,
          note: where ? `${where} the usual range for this basket` : b ? "no usual range available" : "no mature purchase yet",
        },
      ]}
    />
  );
}

function ExpectedChart({ data }: { data: Case }) {
  const [detail] = useModelDetail();
  const b = data.customer.basket_expectation;
  if (!b) return <Panel title="Expected vs Actual Returns"><p className="muted">No mature purchase yet, so there is no expectation.</p></Panel>;
  const top = Math.max(b.actual_units, b.band_high ?? b.expected_units, b.expected_units) * 1.15 || 1;
  const pct = (v: number) => `${Math.min(100, (v / top) * 100)}%`;
  const range = b.band_low !== null && b.band_high !== null ? `${b.band_low.toFixed(1)} - ${b.band_high.toFixed(1)}` : "n/a";
  const bracketing = signalOf(data, "bracketing_units");
  const kept = signalOf(data, "bracketing_kept_units");
  return (
    <Panel
      title="Expected vs Actual Returns"
      aside={<span className="small" title="Expected values come from other customers who bought the same products; the usual range is a rule of thumb around that figure">units on mature sale lines</span>}
    >
      <div className="legend" aria-hidden="true">
        <span>
          <i style={{ background: "#cfe3d4" }} />
          Usual range (expected)
        </span>
        <span>
          <i style={{ background: "#5a8a6c" }} />
          Expected units
        </span>
        <span>
          <i style={{ background: "var(--ink)" }} />
          Requested units
        </span>
      </div>
      <div className="band-chart" role="img" aria-label={`Requested ${b.actual_units} units against ${b.expected_units.toFixed(1)} expected, usual range ${range}`}>
        {b.band_low !== null && b.band_high !== null && <span className="band-range" style={{ left: pct(b.band_low), width: `calc(${pct(b.band_high)} - ${pct(b.band_low)})` }} />}
        <span className="band-expected" style={{ left: pct(b.expected_units) }} title={`expected ${b.expected_units.toFixed(1)}`} />
        <span className="band-mark" style={{ left: pct(b.actual_units) }} title={`requested ${b.actual_units}`} />
      </div>
      <div className="band-scale" aria-hidden="true">
        <span>0</span>
        <span>
          {b.expected_units.toFixed(1)} expected / {number(b.actual_units)} requested
        </span>
        <span>{top.toFixed(0)}</span>
      </div>
      <div className="trio">
        <div>
          <strong>{number(b.actual_units)}</strong>
          <span>Requested units</span>
        </div>
        <div>
          <strong>{b.expected_units.toFixed(1)}</strong>
          <span>Expected units</span>
        </div>
        <div>
          <strong>{range}</strong>
          <span>Usual peer range</span>
        </div>
      </div>
      {data.customer.refunded_inr !== null && data.customer.refunded_inr !== undefined && (
        <Row
          name="Refunds paid"
          note={`${rupees(data.customer.claim_refunded_inr ?? 0)} of it on transaction claims, where no item comes back to inspect; withdrawn and rejected requests carry none`}
        >
          {rupees(data.customer.refunded_inr) || "INR 0"}
        </Row>
      )}
      {bracketing && bracketing.value !== null && bracketing.denominator ? (
        <Row name="Bought as two or more sizes of one style in one order" note={kept && kept.value !== null ? `${number(kept.value)} of those units were kept` : undefined}>
          {number(bracketing.value)} of {number(bracketing.denominator)} units
        </Row>
      ) : null}
      {detail && (
        <Row name="Residual z" note="Heuristic, not a significance test">
          {b.z === null ? "n/a" : b.z.toFixed(2)}
        </Row>
      )}
    </Panel>
  );
}

const TIMING_ORDER = ["median_window_ratio", "late_return_lines", "damage_reason_share", "requested_refund_ratio", "open_window_share", "claim_lines", "claim_share",
  "coordinated_claim_share"];
function Timing({ data }: { data: Case }) {
  const byCode = Object.fromEntries(data.signals.map((s) => [s.code, s]));
  const medianDay = valueOf(data, "median_return_day");
  const rows = TIMING_ORDER.filter((code) => byCode[code]);
  return (
    <Panel title="Return Timing & Composition">
      {medianDay !== null && <Row name="Median return time">Day {number(medianDay)} after delivery</Row>}
      {rows.map((code) => (
        <Row key={code} name={byCode[code].label} note={byCode[code].source_refs.length ? `${byCode[code].source_refs.length} source line(s) in the timeline` : undefined}>
          {signalValue(byCode[code])}
        </Row>
      ))}
      {medianDay === null && rows.length === 0 && <p className="muted">No return request to describe.</p>}
    </Panel>
  );
}

function StylesReturned({ data, runId }: { data: Case; runId: string }) {
  return (
    <Panel title="Styles This Customer Returned or Claimed On">
      {data.styles.length === 0 ? (
        <p className="muted">No return request on any style.</p>
      ) : (
        <div className="tablewrap">
          <table>
            <thead>
              <tr>
                <th scope="col">Style</th>
                <th scope="col">Category</th>
                <th scope="col" title="What the style's own returns say about it, over every buyer">
                  Signal
                </th>
              </tr>
            </thead>
            <tbody>
              {data.styles.map((style) => (
                <tr key={style.style_id}>
                  <td>
                    <Link className="link" to={`/runs/${runId}/styles/${style.style_id}`}>
                      {style.name}
                    </Link>
                    <small>{style.style_id}</small>
                  </td>
                  <td>{label(style.category)}</td>
                  <td>
                    <Badge
                      text={VERDICT[style.state].label}
                      tone={style.state === "targeting" || style.state === "mixed_or_uncertain" || style.state === "quality" ? "amber" : "gray"}
                      title={VERDICT[style.state].sentence}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Callout>
        Expected values come from other customers who bought the same products. Evidence about a product never clears, or condemns, a customer by
        itself.
      </Callout>
    </Panel>
  );
}

function Returns({ data, runId }: { data: Case; runId: string }) {
  return (
    <>
      <ReturnFigures data={data} />
      <div className="grid">
        <ExpectedChart data={data} />
        <Timing data={data} />
      </div>
      <StylesReturned data={data} runId={runId} />
      <ReturnLines data={data} runId={runId} />
    </>
  );
}

// ---------------------------------------------------------------- return behaviour: every request line and order
function ReturnLines({ data, runId }: { data: Case; runId: string }) {
  const [detail] = useModelDetail();
  const returns = data.timeline.filter((e) => e.event_type !== "purchase");
  const withdrawn = returns.filter((e) => e.line_status === "withdrawn").length; // listed, never counted in the evidence
  const purchases = data.timeline.filter((e) => e.event_type === "purchase");
  const orders = new Map<string, typeof purchases>();
  for (const p of purchases) if (p.order_id) orders.set(p.order_id, [...(orders.get(p.order_id) ?? []), p]);
  const bracketed = Array.from(orders.values()).filter((lines) => new Set(lines.map((l) => l.style_id)).size < lines.length);
  return (
    <>
      <Panel
        title="Return behaviour"
        aside={
          <span className="small">
            {returns.length} request line(s)
            {withdrawn ? `, ${withdrawn} withdrawn and not counted` : ""}
          </span>
        }
      >
        {returns.length === 0 ? (
          <p className="muted">No return request is recorded for this customer.</p>
        ) : (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Requested</th>
                  <th scope="col">Order / line</th>
                  <th scope="col">Style / SKU / size</th>
                  <th scope="col">Units</th>
                  <th scope="col">Reason code</th>
                  <th scope="col">Day in window</th>
                  <th scope="col">Item received</th>
                  <th scope="col">Refund</th>
                </tr>
              </thead>
              <tbody>
                {returns.map((e) => (
                  <tr key={e.source_ref}>
                    <td>
                      {ist(e.observed_at)}
                      <small>
                        {e.event_type === "transaction_claim" ? "transaction claim" : "return request"}
                        {e.line_status === "withdrawn" ? " / withdrawn by the customer, not counted" : e.line_status ? ` / ${label(e.line_status)}` : ""}
                      </small>
                    </td>
                    <td>
                      {e.order_id ?? ""}
                      <small>line {e.order_line_no ?? ""}</small>
                    </td>
                    <td>
                      {e.style_id && <Link to={`/runs/${runId}/styles/${e.style_id}`}>{e.style_id}</Link>}
                      <small>
                        {e.sku} {e.size ? `/ size ${e.size}` : ""}
                      </small>
                    </td>
                    <td>{e.quantity ?? ""}</td>
                    <td>
                      {e.reason_code ? label(e.reason_code) : ""}
                      <small>
                        {e.reason_group ? label(e.reason_group) : ""}
                        {e.linked_claim ? " / a linked account claimed on this style within 7 days" : ""}
                      </small>
                    </td>
                    <td>{e.day_in_window !== null && e.window_days !== null ? `day ${e.day_in_window} of ${e.window_days}` : ""}</td>
                    <td>{e.item_received === null ? <span className="muted">no item due back</span> : e.item_received ? "yes" : "no"}</td>
                    <td>{e.amount_inr ? rupees(e.amount_inr) : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Callout>
          Reason codes come from the codebook. The customer's free-text reason is never read or shown. Every request line is listed; the counts in
          the evidence leave out requests the customer withdrew and keep rejected ones.
        </Callout>
      </Panel>
      <Panel title="Orders" aside={<span className="small">{purchases.length} sale line(s) in {orders.size} order(s)</span>}>
        {bracketed.length > 0 && (
          <p className="small">
            {bracketed.length} order(s) hold two or more sizes of one style (size bracketing):{" "}
            {bracketed.map((lines) => lines[0].order_id).join(", ")}.
          </p>
        )}
        <ol className="timeline">
          {purchases.map((e) => (
            <li className="event" key={e.source_ref}>
              <strong>
                {ist(e.observed_at, false)} / order {e.order_id} line {e.order_line_no}
              </strong>
              <small>
                {e.quantity} x {e.style_id ? <Link to={`/runs/${runId}/styles/${e.style_id}`}>{e.style_id}</Link> : ""} {e.sku} size {e.size} / {e.line_status ? label(e.line_status) : ""}
                {e.window_days ? ` / ${e.window_days}-day window` : ""} {e.amount_inr ? `/ ${rupees(e.amount_inr)}` : ""}
              </small>
              {detail && <small>{e.source_ref}</small>}
            </li>
          ))}
        </ol>
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- linked accounts
function Group({ community, self, runId }: { community: Community; self: string; runId: string }) {
  const { run } = useWorkspace();
  const ringRate = community.purchased_units ? community.requested_units / community.purchased_units : null;
  const mean = run?.mean_return_rate ?? null;
  return (
    <Panel title={`Linked accounts: ${community.kind === "ring" ? "ring pattern" : "household pattern"}`} aside={<Badge text={community.kind} tone={community.kind === "ring" ? "amber" : "gray"} />}>
      <p className="muted">
        {community.size} accounts linked by two or more shared identifier types.{" "}
        {community.kind === "ring"
          ? `Ring pattern: ${community.coordinated_claim_matches ? `${community.coordinated_claim_matches} coordinated claim match(es) on the same style within 7 days` : ""}${
              community.coordinated_claim_matches && community.selected_count >= 2 ? ", and " : ""
            }${community.selected_count >= 2 ? `${community.selected_count} members selected for review` : ""}.`
          : "Household pattern: no coordinated claim, at most one member selected for review."}{" "}
        {ringRate !== null && (
          <>
            Across the group {percent(ringRate, 0)} of mature units came back
            {mean !== null ? `, against ${percent(mean, 0)} for the run` : ""}.
          </>
        )}
      </p>
      <div className="nodes" aria-label="Members">
        {community.members.map((m) => (
          <div key={m.customer_id} className={"node" + (m.customer_id === self ? " self" : "")}>
            {m.customer_id === self ? <strong>{m.customer_id}</strong> : <Link to={`/runs/${runId}/customers/${m.customer_id}`}>{m.customer_id}</Link>}
            <small>
              {m.risk_score === null ? "unranked" : `score ${m.risk_score.toFixed(1)}`}
              {m.rank ? ` / rank ${number(m.rank)}` : ""} / {m.selected_for_review ? "selected" : "not selected"}
            </small>
            <small>
              {m.mature_requested_units} of {m.mature_purchased_units} units returned
            </small>
          </div>
        ))}
      </div>
      <h3>Edges between members</h3>
      <ul className="facts">
        {community.edges.map((e) => (
          <li key={e.a + e.b}>
            {e.a} and {e.b}: {e.types.join(" + ")}
            {e.coordinated_claim_matches ? ` / ${e.coordinated_claim_matches} coordinated claim match(es)` : ""}
          </li>
        ))}
      </ul>
      <p className="muted">
        Method: {community.method === "louvain" ? "one part of a large component, split by Louvain" : "a whole connected component"}. The kind is a stated rule over observed
        evidence; membership is not guilt, and a household shares identifiers too.
      </p>
    </Panel>
  );
}

function Linked({ data, runId }: { data: Case; runId: string }) {
  const { run } = useWorkspace();
  const count = signalOf(data, "supported_neighbor_count");
  const fanout = signalOf(data, "max_identifier_fanout");
  const group = data.community;
  const groupRate = group && group.purchased_units ? group.requested_units / group.purchased_units : null;
  return (
    <>
      <Kpis
        caption="Linked accounts at a glance"
        items={[
          { name: "Accounts in the group", value: group ? number(group.size) : "none", note: group ? "linked by two or more shared identifier types" : "no account shares two identifier types" },
          { name: "Pattern", value: group ? <Badge text={group.kind} tone={group.kind === "ring" ? "amber" : "gray"} /> : "n/a", note: "a stated rule over observed evidence; membership is not guilt" },
          { name: "Members in the queue", value: group ? `${number(group.selected_count)} of ${number(group.size)}` : "n/a", note: "selected for review in this snapshot" },
          { name: "Matched claims", value: group ? number(group.coordinated_claim_matches) : "n/a", note: "on the same style within 7 days" },
          {
            name: "Group return rate",
            value: percent(groupRate, 0),
            note: run && run.mean_return_rate !== null ? `against ${percent(run.mean_return_rate, 0)} for the run` : "of mature units bought",
          },
        ]}
      />
      {data.community ? (
        <Group community={data.community} self={data.customer.customer_id} runId={runId} />
      ) : (
        <Panel title="Linked accounts">
          <p className="muted">No account shares two identifier types with this customer.</p>
        </Panel>
      )}
      <Panel title="Observed relationship support">
        <Callout>
          A link needs at least two shared identifier types (address, device, payment). A value used by more than 25 accounts is ignored. Sharing
          is not guilt: households share too. These counts are shown as evidence and are not inputs to the model.
        </Callout>
        {count && <Row name={count.label}>{count.value ?? 0}</Row>}
        {fanout && <Row name={fanout.label}>{fanout.value ?? 0}</Row>}
        {data.neighbors.length > 0 && (
          <div className="tablewrap">
            <table>
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Score / rank</th>
                  <th scope="col">Shared identifier types</th>
                  <th scope="col">Largest group on one value</th>
                  <th scope="col">Same-style claims within 7 days</th>
                </tr>
              </thead>
              <tbody>
                {data.neighbors.map((n) => (
                  <tr key={n.customer_id}>
                    <td>
                      <Link className="link" to={`/runs/${runId}/customers/${n.customer_id}`}>
                        {n.customer_id}
                      </Link>
                    </td>
                    <td>
                      {n.risk_score === null ? "unranked" : n.risk_score.toFixed(1)}
                      <small>{n.rank ? `rank ${number(n.rank)} / ${n.selected_for_review ? "selected" : "not selected"}` : ""}</small>
                    </td>
                    <td>{n.shared_types.join(" + ")}</td>
                    <td>{n.max_value_fanout} accounts</td>
                    <td>{n.coordinated_claim_matches ? `${n.coordinated_claim_matches} of this customer's claims` : "none"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
}

// ---------------------------------------------------------------- memo
function MemoPanel({ data }: { data: Case }) {
  const m = data.memo;
  const gate = data.customer.gate_outcome;
  return (
    <Panel title="Investigation memo" aside={<Badge text={m.status === "ok" ? "draft" : m.status} tone={m.status === "ok" ? "green" : "gray"} />}>
      {m.status === "ok" ? (
        <div className="memo">
          <h3>Summary</h3>
          <p>{m.summary}</p>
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
          <h3>Alternative explanations</h3>
          <ul className="facts">
            {m.alternative_explanations.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
          <h3>Recommended action</h3>
          <p>
            {m.recommended_action ? GATE_LABEL[m.recommended_action] : "n/a"}
            {gate && m.recommended_action && m.recommended_action !== gate ? <small> (the gate rule says {GATE_LABEL[gate]}; read the summary for why)</small> : null}
          </p>
          <p className="small">
            A draft from the case as shown, checked against it: every number cited is a value or denominator of the case. {m.model} / {ist(m.generated_at)} / attempt {m.attempts}.
          </p>
        </div>
      ) : m.status === "pending" ? (
        <p className="muted" role="status">
          Being drafted. The evidence panels are complete; the memo arrives after the run.
        </p>
      ) : m.status === "not_selected" ? (
        <p className="muted">No memo: memos are drafted for customers in the review queue only.</p>
      ) : (
        <p className="muted">
          Memo unavailable. {MEMO_REASON[m.reason ?? ""] ?? `The draft did not pass the check (${m.reason}).`}
          {m.attempts ? ` ${m.attempts} attempt(s).` : ""}
        </p>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- decision
/** The kinds this screen writes; the list still shows the kinds of the earlier two-person workflow. */
type ActionKind = Exclude<ReviewKind, "request_approval" | "approve" | "reject">;
/** Whether the signed-in person opened this case: by user id (contract 1.16.0); an open written before sign-in existed has only its typed name. */
function openedByMe(w: Case["customer"]["workflow"], me: { user_id: string; display_name: string }): boolean {
  return w.opened_by_user_id ? w.opened_by_user_id === me.user_id : !!w.opened_by && w.opened_by === me.display_name;
}

/** The decision form, shown in the dialog the header's status button opens. `onDone` is told what was recorded. */
function Decision({ data, runId, onDone }: { data: Case; runId: string; onDone: (kind: string) => void }) {
  const { me, can } = useSession();
  const w = data.customer.workflow;
  const selected = data.customer.selected_for_review;
  const [disposition, setDisposition] = useState<Disposition>("needs_investigation");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<ActionKind | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const decide = can("decide");
  const act = async (kind: ActionKind, override?: Disposition, text?: string) => {
    const body = text ?? note.trim();
    if (!body) {
      setError(new ApiError(422, { error_code: "note_required", message: "A note is required with every action.", request_id: "", details: [] }));
      return;
    }
    setBusy(kind);
    setError(null);
    try {
      await api.appendReview(runId, data.customer.customer_id, { kind, disposition: override ?? disposition, note: body, idempotency_key: newKey() });
      onDone(kind);
    } catch (failure) {
      setError(failure instanceof ApiError ? failure : new ApiError(0, null));
    } finally {
      setBusy(null);
    }
  };
  return (
    <>
      <Row name="Status" note={w.opened_at ? `opened by ${w.opened_by} / ${ist(w.opened_at)}` : undefined}>
        {STATE_LABEL[w.state]}
      </Row>
      {w.decided_by && (
        <Row name={w.outcome === "cleared" ? "Cleared by" : "Closed by"} note={ist(w.decided_at)}>
          {w.decided_by}
          {w.outcome && w.outcome !== "cleared" ? ` (${OUTCOME_LABEL[w.outcome]})` : ""}
        </Row>
      )}
      <form
        className="decision"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
        }}
      >
        <div className="filters">
          <p className="small">
            Acting as <strong>{me.display_name}</strong>
          </p>
          <label>
            Your reading
            <select value={disposition} onChange={(e) => setDisposition(e.target.value as Disposition)}>
              <option value="needs_investigation">Needs investigation</option>
              <option value="likely_legitimate">Likely legitimate</option>
              <option value="unresolved">Unresolved</option>
            </select>
          </label>
          <p className="small">The reading is stored with a note. Clear, Escalate and the two outcomes set their own.</p>
        </div>
        <label>
          Note (required with every action)
          <textarea value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} placeholder="What you looked at and why" />
        </label>
        {selected ? (
          <>
            {(w.state === "new" || w.state === "closed" || w.state === "auto_logged") && (
              <button type="button" className="primary" disabled={busy !== null} onClick={() => act("open")}>
                {w.state === "closed" ? "Reopen case" : "Open case"}
              </button>
            )}
            {w.state === "in_review" && (
              <>
                <button type="button" disabled={busy !== null} onClick={() => act("clear", "likely_legitimate")}>
                  Clear Case
                </button>
                <button type="button" className="primary" disabled={busy !== null} onClick={() => act("escalate", "needs_investigation")}>
                  Escalate Case
                </button>
              </>
            )}
            {w.state === "escalated" && decide && (
              <>
                <button type="button" className="primary" disabled={busy !== null} onClick={() => act("close", "needs_investigation")}>
                  Close: confirmed
                </button>
                <button type="button" disabled={busy !== null} onClick={() => act("close", "likely_legitimate")}>
                  Close: not confirmed
                </button>
              </>
            )}
            {w.state === "escalated" && !decide && <p className="small">Closing an escalated case needs the approver (lead) role.</p>}
          </>
        ) : (
          <>
            <p className="small">Outside the queue: record whether you agree with the run leaving this customer in the log.</p>
            <button type="button" disabled={busy !== null} onClick={() => act("feedback", "likely_legitimate", note.trim() || "Agree: left in the log.")}>
              Agree
            </button>
            <button type="button" disabled={busy !== null} onClick={() => act("feedback", "needs_investigation", note.trim() || "Disagree: this deserves a look.")}>
              Disagree
            </button>
          </>
        )}
        <button type="button" disabled={busy !== null} onClick={() => act("note")}>
          Add a note only
        </button>
        <span role="status" className="small">
          {busy ? " Saving..." : ""}
        </span>
      </form>
      {error && <ErrorBox error={error} />}
      <p className="small">
        <b>What a decision means.</b> Open takes the case into review. Clear Case closes it as likely legitimate. Escalate Case hands it to the
        investigation team; a lead later closes it with their outcome, confirmed or not confirmed. None of these approves, refuses or reverses a return
        or a refund: nothing here reaches the order or refund system.
      </p>
      <p className="muted">
        The suggested next step for this case is {data.customer.gate_outcome ? GATE_LABEL[data.customer.gate_outcome] : "n/a"}. It is a stated rule, not a decision;
        the decision is yours. Every action is appended, never edited.
      </p>
    </>
  );
}

// ---------------------------------------------------------------- threshold slider
function Slider({ data, distribution, curves }: { data: Case; distribution: ScoreDistribution | null; curves: Curves | null }) {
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
    <Panel title="If the threshold moved" aside={<span className="small">queue at any score</span>}>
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
      <p>
        At a threshold of <strong>{t}</strong> the queue holds <strong>{number(size)}</strong> of {number(distribution.eligible_count)} eligible customers
        {distribution.review_budget !== null ? ` (budget ${number(distribution.review_budget)}${run?.threshold_score !== null && run ? `, cut at ${run.threshold_score.toFixed(1)}` : ""})` : ""}.
        This customer {score === null ? "has no score" : inQueue ? "would be in the queue" : "would be outside the queue"}.
      </p>
      {heavy && (
        <p className="small">
          Synthetic truth, evaluation only: a queue of {number(heavy.k)} would hold {number(heavy.model_abusers_caught)} of {number(curves!.abusers)} abusers and{" "}
          {number(heavy.model_legitimate_heavy_reviewed)} of {number(curves!.legitimate_heavy_returners)} legitimate heavy returners
          {heavy.k !== size ? ` (nearest published point)` : ""}.
        </p>
      )}
      {threshold !== null && threshold !== budgetEdge && (
        <button type="button" onClick={() => setThreshold(null)}>
          Back to the budget cut
        </button>
      )}
      <p className="muted">Counts over this run's stored scores. Moving the slider changes nothing about the run.</p>
    </Panel>
  );
}

// ---------------------------------------------------------------- history across snapshots (contract 1.15.0)
type HistoryEntry = Case["history"][number];

/** One sentence over the snapshots: how often the customer was in the queue and how its reviews ended. */
export function historySummary(history: HistoryEntry[], worldId: string): string {
  const present = history.filter((h) => h.present);
  const queued = present.filter((h) => h.selected_for_review).map((h) => snapshotDate(h.cutoff));
  const decided = present.filter((h) => h.workflow && h.workflow.state === "closed");
  const parts = [`${present.length} of ${history.length} scored snapshot(s) of ${worldId} include this customer`];
  parts.push(queued.length ? `selected for review on ${queued.length}: ${queued.join(", ")}` : "never selected for review");
  for (const h of decided) parts.push(`${h.workflow!.outcome ? OUTCOME_LABEL[h.workflow!.outcome] : "closed"} on ${snapshotDate(h.cutoff)} by ${h.workflow!.decided_by}`);
  return parts.join("; ") + ".";
}

function History({ data }: { data: Case }) {
  const history = data.history;
  if (history.length < 2) {
    return (
      <Panel title="History across snapshots">
        <p className="muted">
          This is the only scored snapshot of {data.world_id}. When a later export of the same customers is registered and scored, this tab shows the
          customer in each snapshot: rank, recommendation, returns, refunds and how its review ended.
        </p>
      </Panel>
    );
  }
  const present = history.filter((h) => h.present);
  const decided = present.filter((h) => h.workflow && h.workflow.state === "closed");
  const first = present[0];
  return (
    <>
    <Kpis
      caption="History at a glance"
      items={[
        { name: "Snapshots with this customer", value: `${present.length} of ${history.length}`, note: `scored snapshots of ${data.world_id}` },
        { name: "Selected for review", value: `${present.filter((h) => h.selected_for_review).length} of ${present.length}`, note: "snapshots where the customer was in the queue" },
        { name: "Reviews closed", value: number(decided.length), note: decided.length ? `latest: ${snapshotDate(decided[decided.length - 1].cutoff)}` : "no review of this customer has been closed" },
        { name: "First seen", value: first ? snapshotDate(first.cutoff) : "n/a", note: "the earliest scored snapshot that has the account" },
      ]}
    />
    <Panel title="History across snapshots" aside={<span className="small">same customer, same identifier, each snapshot scored on its own</span>}>
      <p>{historySummary(history, data.world_id)}</p>
      <div className="tablewrap">
        <table>
          <thead>
            <tr>
              <th scope="col">Snapshot (cutoff)</th>
              <th scope="col">Rank / score</th>
              <th scope="col">Recommendation</th>
              <th scope="col">Returns and refunds</th>
              <th scope="col">Review there</th>
            </tr>
          </thead>
          <tbody>
            {history.map((h) => (
              <tr key={h.dataset_id} className={h.current ? "current" : undefined}>
                <td>
                  <strong>{snapshotDate(h.cutoff)}</strong>
                  <small>{h.current ? "this snapshot" : h.present ? <Link to={`/runs/${h.run_id}/customers/${data.customer.customer_id}`}>open this case there</Link> : ""}</small>
                </td>
                {!h.present ? (
                  <td colSpan={4} className="muted">
                    Not in this snapshot: the account did not exist yet at that cutoff.
                  </td>
                ) : (
                  <>
                    <td>
                      {h.rank ? `Rank ${number(h.rank)}` : "not ranked"}
                      <small>{h.risk_score === null ? "" : `score ${h.risk_score.toFixed(1)}`}{h.selected_for_review ? " / selected for review" : ""}</small>
                    </td>
                    <td>
                      <GateBadge gate={h.gate_outcome} />
                      <small>{h.community_kind ? `in a ${h.community_kind}` : "no linked group"}</small>
                    </td>
                    <td>
                      {h.mature_requested_units} / {h.mature_purchased_units} units
                      <small>{h.refunded_inr === null ? "refunds n/a" : `${rupees(h.refunded_inr)} refunded`}</small>
                    </td>
                    <td>
                      {h.workflow ? STATE_LABEL[h.workflow.state] : "n/a"}
                      <small>
                        {h.workflow?.decided_by ? `by ${h.workflow.decided_by}` : h.workflow?.opened_by ? `opened by ${h.workflow.opened_by}` : ""}
                        {h.notes ? `${h.workflow?.decided_by || h.workflow?.opened_by ? " / " : ""}${h.notes} note(s)` : ""}
                      </small>
                    </td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="small muted">
        Each row is read from that snapshot's own stored results; nothing is recomputed or carried between snapshots. The review runs per snapshot, so a
        decision on an earlier snapshot does not decide this one.
      </p>
    </Panel>
    </>
  );
}

// ---------------------------------------------------------------- notes
function Notes({ data, runId, onAdd }: { data: Case; runId: string; onAdd?: () => void }) {
  const [detail] = useModelDetail();
  return (
    <Panel
      title={data.reviews.length ? `${data.reviews.length} ${data.reviews.length === 1 ? "entry" : "entries"}, oldest first` : "No entry yet"}
      aside={
        onAdd && (
          <button type="button" onClick={onAdd}>
            Add a note
          </button>
        )
      }
    >
      <p className="muted">
        Entries are append only and stay with this customer across runs and snapshots of the same world. To correct one, add another. Each is
        recorded under the person who was signed in; entries from before sign-in existed carry a typed, unverified name.
      </p>
      {data.reviews.map((review) => (
        <article className="note" key={review.review_id}>
          <Badge text={review.kind} tone={review.kind === "clear" || review.kind === "close" || review.kind === "approve" ? "green" : review.kind === "escalate" || review.kind === "reject" ? "amber" : "gray"} /> <Badge text={review.disposition} tone="green" />
          <p>{review.note}</p>
          <small>
            {review.reviewer_name} {review.author.verified ? "(signed in)" : <Badge text="unverified name" tone="gray" />} / {ist(review.created_at)} / written on the{" "}
            {snapshotDate(review.snapshot_cutoff)} snapshot
            {review.dataset_id === data.dataset_id ? (review.run_id === runId ? " (this run)" : " (another run of this snapshot)") : " (an earlier or later snapshot)"}
            {detail ? ` / run ${shortId(review.run_id, 12)} / bundle ${shortId(review.model_id, 14)}` : ""}
          </small>
        </article>
      ))}
    </Panel>
  );
}

// ---------------------------------------------------------------- page
const tabId = (name: Tab) => `tab-${name.replace(" ", "-")}`;

/** What the workflow asks of the reader now, in a line under the header. */
function WorkflowNote({ data, recorded }: { data: Case; recorded: string | null }) {
  const { me, can } = useSession();
  const w = data.customer.workflow;
  const lines: ReactNode[] = [];
  if (recorded) lines.push(<span role="status">Recorded ({label(recorded)}).</span>);
  if (!can("review")) {
    lines.push(
      <>
        Signed in as {me.display_name} ({me.roles.join(", ")}): you can read this case. Notes and decisions need the reviewer or approver role.
      </>,
    );
  } else if (w.state === "in_review" && openedByMe(w, me)) {
    lines.push("You opened this case. Clear it or escalate it when you have read the evidence.");
  }
  if (w.state === "escalated") {
    lines.push(
      <>
        Escalated to the investigation team.{" "}
        {can("decide") ? "Record their outcome to close the case." : can("review") ? "Closing an escalated case needs the approver (lead) role." : "A lead records their outcome to close the case."}
      </>,
    );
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

export function CustomerCase() {
  const { runId = "", customerId = "" } = useParams();
  const { fallback, run, experiment, dataset } = useWorkspace();
  const { can } = useSession();
  const [detail] = useModelDetail();
  const [params, setParams] = useSearchParams();
  const tab = (TABS as readonly string[]).includes(params.get("tab") ?? "") ? (params.get("tab") as Tab) : "evidence";
  const openTab = (name: Tab) => setParams(name === "evidence" ? {} : { tab: name }, { replace: true });
  const state = useLoad(() => api.customerCase(runId, customerId), [runId, customerId]);
  const extras = useLoad(async () => {
    const distribution = await api.scoreDistribution(runId).catch(() => null);
    const curves = experiment && run ? await api.curves(experiment.experiment_id, runId).catch(() => null) : null;
    return { distribution, curves };
  }, [runId, experiment?.experiment_id]);
  const data = state.data;
  const c = data?.customer;
  // the reader's own open cases, for the pager; read again when this case changes state, because that changes the list
  const reviewer = can("review");
  const workflowState = c?.workflow.state;
  const mine = useLoad(
    () => (reviewer && workflowState ? allPages((cursor) => api.customers(runId, { review_only: false, mine: true }, cursor, 100), 5).catch(() => []) : Promise.resolve([])),
    [runId, reviewer, workflowState],
  );
  const [deciding, setDeciding] = useState(false);
  const [recorded, setRecorded] = useState<string | null>(null);
  useEffect(() => {
    setDeciding(false);
    setRecorded(null);
  }, [runId, customerId]);
  const configHash = experiment && run && experiment.selected_model_id === run.model_id ? experiment.config_hash : null;
  const open = mine.data ?? [];
  const at = open.findIndex((item) => item.customer_id === customerId);
  const investigations = `/runs/${runId}/investigations`;
  const neighbour = (step: number) => (at >= 0 && open[at + step] ? `/runs/${runId}/customers/${open[at + step].customer_id}${tab === "evidence" ? "" : `?tab=${encodeURIComponent(tab)}`}` : null);
  const previous = neighbour(-1);
  const next = neighbour(1);
  const named = c && data && hasCase(c) ? caseId(customerId, data.cutoff) : null;
  return (
    <>
      <div className="case-top">
        <Link className="button back" to={at >= 0 ? investigations : `/runs/${runId}/customers`}>
          &larr; Back to {at >= 0 ? "Investigations" : "Risk Queue"}
        </Link>
        {at >= 0 && (
          <nav className="pager" aria-label="Your open investigations">
            {previous ? (
              <Link className="button" to={previous} aria-label="Previous investigation">
                &larr;
              </Link>
            ) : (
              <span className="button" aria-disabled="true">
                &larr;
              </span>
            )}
            <span>
              {at + 1} of {open.length} investigations
            </span>
            {next ? (
              <Link className="button" to={next} aria-label="Next investigation">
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
      <div className="case-head">
        <div>
          <div className="crumbs small">
            <Link to={investigations}>Investigations</Link> / {named ?? customerId}
          </div>
          <PageTitle title="Investigation Details">
            {named ? `${named} | Customer ${customerId}` : `Customer ${customerId}`} <CopyId id={customerId} showId={false} />
            {data ? ` | Snapshot: ${snapshotDate(data.cutoff)}` : ""}. Observed evidence for a human reviewer; it is not a finding of misconduct.
          </PageTitle>
        </div>
        {data && c && (
          <div className="case-actions">
            {reviewer ? (
              <button
                type="button"
                className={`status state-${c.workflow.state}`}
                aria-haspopup="dialog"
                aria-label={`Case status: ${STATE_LABEL[c.workflow.state]}. Record a decision or a note`}
                onClick={() => setDeciding(true)}
              >
                {STATE_LABEL[c.workflow.state]} <span aria-hidden="true">&#9662;</span>
              </button>
            ) : (
              <StateBadge customer={c} compact />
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
        )}
      </div>
      <LoadState state={state} />
      {data && c && (
        <>
          <WorkflowNote data={data} recorded={recorded} />
          <ClearedHeader data={data} />
          {c.earlier_decision && (
            <Callout>
              {earlierDecisionNote(c)?.replace(/^./, (x) => x.toUpperCase())}. That decision belongs to that snapshot; this snapshot's review starts on
              its own. See the History tab and the notes.
            </Callout>
          )}
          <div
            className="tabs underline"
            role="tablist"
            aria-label="Case sections"
            onKeyDown={(event) => {
              // the tabs pattern: Left and Right move between tabs and select the one that gets focus
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "Home" && event.key !== "End") return;
              const here = TABS.indexOf(tab);
              const to = event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : (here + (event.key === "ArrowRight" ? 1 : TABS.length - 1)) % TABS.length;
              event.preventDefault();
              openTab(TABS[to]);
              document.getElementById(tabId(TABS[to]))?.focus();
            }}
          >
            {TABS.map((name) => (
              <button
                key={name}
                type="button"
                role="tab"
                id={tabId(name)}
                aria-controls="case-panel"
                aria-selected={tab === name}
                tabIndex={tab === name ? 0 : -1}
                className={tab === name ? "active" : ""}
                onClick={() => openTab(name)}
              >
                <svg className="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  {TAB_ICON[name]}
                </svg>
                {name}
                {name === "notes" && data.reviews.length ? ` (${data.reviews.length})` : ""}
              </button>
            ))}
          </div>
          <div id="case-panel" role="tabpanel" aria-labelledby={tabId(tab)}>
            {tab === "evidence" && (
              <>
                <Kpis
                  caption="Case at a glance"
                  items={[
                    {
                      name: fallback ? "Return-rate percentile" : "Risk Score",
                      title: SCORE_HELP,
                      value: (
                        <>
                          {c.risk_score === null ? "n/a" : c.risk_score.toFixed(1)} {c.risk_score !== null && <span className="unit">/ 100</span>} <TierBadge tier={c.tier} />
                        </>
                      ),
                      note: detail ? "a percentile against the training scores, not a probability" : "0 to 100; higher is more unusual among customers seen before. Not a probability.",
                    },
                    {
                      name: "Place in the queue",
                      value: c.rank ? (
                        <>
                          Rank {number(c.rank)} <span className="unit">of {number(run?.eligible_count ?? 0)}</span>
                        </>
                      ) : (
                        "Not ranked"
                      ),
                      note:
                        [c.selected_for_review ? "selected for review" : c.eligibility_status === "eligible" ? "not selected: in the log" : `${c.support_counts.mature_sale_lines} mature sale line(s): too little history to rank`, historyNote(c)]
                          .filter(Boolean)
                          .join(" / "),
                    },
                    {
                      name: "Suggested next step",
                      title: GATE_HELP,
                      value: <GateBadge gate={c.gate_outcome} />,
                      note: `${c.gate_outcome ? GATE_MEANING[c.gate_outcome] : "No suggestion: this customer is not ranked."} A stated rule, not a model output.`,
                    },
                    {
                      name: "Refund Amount",
                      value: c.refunded_inr === null || c.refunded_inr === undefined ? "n/a" : rupees(c.refunded_inr) || "INR 0",
                      note: "refunds paid on this customer's refunded return lines in the snapshot",
                    },
                  ]}
                />
                <div className="grid">
                  <div>
                    <Panel title="Primary signals">
                      <Chips signals={c.primary_signals} />
                    </Panel>
                    <Breakdown data={data} />
                  </div>
                  <div>
                    <MemoPanel data={data} />
                    <Panel title="Case Summary" aside={<StateBadge customer={c} compact />}>
                      <Row name="Case ID">{named ?? <span className="muted">none: not in this snapshot's review queue</span>}</Row>
                      <Row name="Customer ID">{c.customer_id}</Row>
                      {(c.contact.region || detail) && <Row name="Region">{c.contact.region ? label(c.contact.region) : "not in this snapshot"}</Row>}
                      <Row name="Status" note={workflowNote(c) ?? undefined}>
                        <StateBadge customer={c} compact />
                      </Row>
                      <Row name="Linked accounts" note={c.community ? "Membership is evidence, not guilt" : "No account shares two identifier types"}>
                        {c.community ? `${c.community.size} / ${c.community.kind}` : "none"}
                      </Row>
                      <Row name="Units returned" note="requested for return on mature sale lines, of the units bought on them">
                        {c.support_counts.mature_requested_units} / {c.support_counts.mature_purchased_units}
                      </Row>
                      <Row name="Refunds on transaction claims" note="where no item comes back to inspect">
                        {c.claim_refunded_inr === null || c.claim_refunded_inr === undefined ? "n/a" : rupees(c.claim_refunded_inr) || "INR 0"}
                      </Row>
                      <Row name="Snapshot" note={run && detail ? `world ${run.world_id}` : undefined}>
                        {run ? snapshotDate(run.cutoff) : "n/a"}
                      </Row>
                    </Panel>
                  </div>
                </div>
                <div className="grid even">
                  <ExpectedSummary data={data} onOpenReturns={() => openTab("returns")} />
                  <Wardrobing data={data} />
                </div>
                {detail && <Slider data={data} distribution={extras.data?.distribution ?? null} curves={extras.data?.curves ?? null} />}
                {!detail && <p className="small muted">Model detail (top right) adds the score breakdown table, the threshold slider and the run's identifiers.</p>}
                <p className="small manifest" hidden={!detail}>
                  Run {run?.run_id ?? runId} / bundle {run?.model_id ?? ""}
                  {configHash ? ` / config ${configHash.slice(0, 16)}` : ""}
                  {dataset ? ` / dataset ${dataset.manifest_hash.slice(0, 16)}` : ""}
                  {data.memo.generated_at ? ` / memo ${ist(data.memo.generated_at)}` : ""}
                </p>
              </>
            )}
            {tab === "returns" && <Returns data={data} runId={runId} />}
            {tab === "linked accounts" && <Linked data={data} runId={runId} />}
            {tab === "history" && <History data={data} />}
            {tab === "notes" && <Notes data={data} runId={runId} onAdd={reviewer ? () => setDeciding(true) : undefined} />}
          </div>
          {deciding && (
            <Dialog title={`Decision: ${named ?? c.customer_id}`} onClose={() => setDeciding(false)}>
              <Decision
                data={data}
                runId={runId}
                onDone={(kind) => {
                  setDeciding(false);
                  setRecorded(kind);
                  state.reload();
                }}
              />
            </Dialog>
          )}
        </>
      )}
    </>
  );
}
