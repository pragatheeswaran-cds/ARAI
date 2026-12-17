// The Returns tab: the customer's returns against what the basket predicts and against other customers, the charts
// (by month, by place in the return window, by reason and category), then every request line and every order line.
import { Link } from "react-router-dom";
import type { Case } from "../../api";
import { useWorkspace } from "../../App";
import { SLATE } from "../../components/charts";
import { Badge, Info, Meter, MeterRow, Panel, Row, Split, ist, label, number, percent, plural, rupees, useModelDetail } from "../../components/ui";
import { VERDICT, rawRate, snapshotDate } from "../../derive";
import { ObservationChips } from "./Evidence";
import { LATE_FROM, OBSERVATION_HELP, WINDOW_CELLS, canTellLines, countBy, counted, expectedRatio, isNewSince, isReturn, lineObservations, lineTotals, monthName, monthly, patternHolds, refundOf, signalOf, windowCells } from "./lines";

// ---------------------------------------------------------------- against expected, and against other customers
function ExpectedPanel({ data }: { data: Case }) {
  const [detail] = useModelDetail();
  const { run } = useWorkspace();
  const b = data.customer.basket_expectation;
  const rate = rawRate(data.customer);
  const peers = run && rate !== null && (run.mean_return_rate !== null || run.heavy_returner_cutoff !== null) && (
    <>
      <h3>This customer's return rate against other customers</h3>
      <div className="stack">
        {run.mean_return_rate !== null && (
          <MeterRow name="Mean of ranked customers" value={percent(run.mean_return_rate, 0)} share={rate} mark={run.mean_return_rate} markLabel="line; the bar is this customer" tone="accent" help="Bar: this customer's return rate. Line: the mean across the ranked customers of this dataset." />
        )}
        {run.heavy_returner_cutoff !== null && (
          <MeterRow name="Heavy-returner line" value={percent(run.heavy_returner_cutoff, 0)} share={rate} mark={run.heavy_returner_cutoff} markLabel="line; the bar is this customer" tone="accent" help="Bar: this customer's return rate. Line: the 90th percentile of return rates in this dataset." />
        )}
      </div>
    </>
  );
  if (!b) {
    return (
      <Panel title="Returned against expected">
        <p className="muted">No mature purchase yet, so there is no expectation.</p>
        {peers}
      </Panel>
    );
  }
  const top = Math.max(b.actual_units, b.band_high ?? b.expected_units, b.expected_units) * 1.15 || 1;
  const pct = (v: number) => `${Math.min(100, (v / top) * 100)}%`;
  const range = b.band_low !== null && b.band_high !== null ? `${b.band_low.toFixed(1)} - ${b.band_high.toFixed(1)}` : "n/a";
  const where = b.band_low === null || b.band_high === null ? null : b.actual_units > b.band_high ? "above" : b.actual_units < b.band_low ? "below" : "within";
  const ratio = expectedRatio(b);
  // orange only where the run found the pattern "returns well above expected" for this customer
  const pattern = (data.customer.evidence_tags ?? []).includes("returns_above_expected");
  const bracketing = signalOf(data, "bracketing_units");
  const kept = signalOf(data, "bracketing_kept_units");
  return (
    <Panel
      title="Returned against expected"
      help={`Units requested for return on mature sale lines. Rejected requests count, because an attempt is evidence; withdrawn requests do not. Expected comes from other customers who bought the same products. ${detail ? "The usual range is expected plus or minus two standard deviations." : "The usual range is a rule of thumb around the expected figure, from how much buyers of the same products vary."}`}
      aside={
        ratio !== null && (
          <span className="case-ratio">
            <span className={"pill" + (pattern ? " amber" : "")}>{ratio.toFixed(1)}&times; expected</span>
            <small className="muted">{where ? `${where} the usual range` : "no usual range available"}</small>
          </span>
        )
      }
    >
      <div className="legend">
        <span>
          <i style={{ background: "var(--accent)" }} />
          Requested <strong className="num">{number(b.actual_units)}</strong>
        </span>
        <span>
          <i style={{ background: "var(--ink)" }} />
          Expected <strong className="num">{b.expected_units.toFixed(1)}</strong>
        </span>
        <span>
          <i style={{ background: "var(--calm)" }} />
          Usual range <strong className="num">{range}</strong>
        </span>
      </div>
      <div className="band-chart case-band" role="img" aria-label={`Requested ${b.actual_units} units against ${b.expected_units.toFixed(1)} expected, usual range ${range}`}>
        {b.band_low !== null && b.band_high !== null && <span className="band-range" style={{ left: pct(b.band_low), width: `calc(${pct(b.band_high)} - ${pct(b.band_low)})` }} />}
        <span className="band-expected" style={{ left: pct(b.expected_units) }} />
        <span className="band-mark" style={{ left: pct(b.actual_units) }} />
      </div>
      <div className="band-scale" aria-hidden="true">
        <span>0 units</span>
        <span>{top.toFixed(0)}</span>
      </div>
      {bracketing && bracketing.value !== null && bracketing.denominator ? (
        <div className="case-after">
          <MeterRow
            name="Bought as two or more sizes of one style in one order"
            help="Size bracketing: ordering several sizes to keep one explains returns without anything unusual."
            value={`${number(bracketing.value)} of ${number(bracketing.denominator)} units${kept && kept.value !== null ? ` / ${number(kept.value)} kept` : ""}`}
            share={bracketing.value / bracketing.denominator}
          />
        </div>
      ) : null}
      {detail && (
        <Row name="Residual z" help="Heuristic, not a significance test.">
          {b.z === null ? "n/a" : b.z.toFixed(2)}
        </Row>
      )}
      {peers}
    </Panel>
  );
}

// ---------------------------------------------------------------- by month
function MonthChart({ data }: { data: Case }) {
  const months = monthly(data.timeline);
  const orders = data.timeline.filter((e) => !isReturn(e)).length;
  const returns = data.timeline.filter(counted);
  const last = returns.map((e) => e.observed_at.slice(0, 10)).sort().at(-1);
  const top = Math.max(1, ...months.map((m) => Math.max(m.orders, m.returns)));
  return (
    <Panel
      title="Orders and returns by month"
      help="Lines, not units: order lines by the month of the order and return request lines by the month of the request. The return rate above the tabs counts units on mature sale lines, so the two shares differ. A request the customer withdrew is left out."
      aside={last && <span className="small">last return {ist(last + "T12:00:00Z", false)}</span>}
    >
      {months.length === 0 ? (
        <p className="muted">No order line in this dataset.</p>
      ) : (
        <>
          <div className="legend">
            <span>
              <i style={{ background: "var(--muted)" }} />
              Order lines <strong className="num">{number(orders)}</strong>
            </span>
            <span>
              <i style={{ background: "var(--accent)" }} />
              Return request lines <strong className="num">{number(returns.length)}</strong>
              {orders > 0 && <> ({percent(returns.length / orders, 0)} of order lines, counted by line)</>}
            </span>
          </div>
          <div className="tablewrap">
            <ol className="case-months" aria-label="Order lines and return request lines by month">
              {months.map((m) => (
                <li key={m.month}>
                  <span className="case-months-bars" aria-hidden="true">
                    <span className="case-months-bar">
                      <b>{m.orders}</b>
                      <i style={{ height: `${(m.orders / top) * 100}%` }} />
                    </span>
                    <span className="case-months-bar returned">
                      <b>{m.returns}</b>
                      <i style={{ height: `${(m.returns / top) * 100}%` }} />
                    </span>
                  </span>
                  <span className="small">{monthName(m.month)}</span>
                  <span className="case-sr">
                    : {plural(m.orders, "order line")}, {plural(m.returns, "return request line")}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- when in the return window, and why
function WindowAndReasons({ data }: { data: Case }) {
  const returns = data.timeline.filter(counted);
  const { cells, after, timed, meanDay } = windowCells(data.timeline);
  const most = Math.max(1, ...cells, after);
  const lateFrom = Math.round(LATE_FROM * WINDOW_CELLS);
  const late = cells.slice(lateFrom).reduce((sum, n) => sum + n, 0);
  const reasons = countBy(returns, (e) => e.reason_code);
  const parts = [
    ...reasons.slice(0, 4).map(([name, value], index) => ({ name: label(name), value, color: SLATE[index] })),
    ...(reasons.length > 4 ? [{ name: "other", value: reasons.slice(4).reduce((sum, [, value]) => sum + value, 0), color: SLATE[4] }] : []),
  ];
  const shade = (n: number) => (n === 0 ? "" : ` l${Math.min(3, Math.ceil((n / most) * 3))}`);
  return (
    <Panel
      title="When in the return window"
      help="Each box is a twentieth of the line's own return window, from delivery to the last day, with the number of requests made in it. Windows differ by product, so the position is a share of the window. The underlined last quarter is where an item return counts as late."
      aside={meanDay !== null && <span className="small">mean: day {meanDay.toFixed(1)} after delivery</span>}
    >
      {timed === 0 ? (
        <p className="muted">No return request with a day in its return window.</p>
      ) : (
        <>
          <div className="case-window" role="img" aria-label={`${timed} timed return requests: ${late} in the last quarter of the window${after ? `, ${after} after it closed` : ""}`}>
            {cells.map((n, index) => (
              <span key={index} className={"case-cell" + shade(n) + (index >= lateFrom ? " late" : "")}>
                {n || ""}
              </span>
            ))}
            {after > 0 && <span className={"case-cell after" + shade(after)}>{after}</span>}
          </div>
          <div className="pair small case-window-axis">
            <span>delivery</span>
            <span>
              last quarter: <strong className="num">{late}</strong> of {timed}
            </span>
            <span>{after > 0 ? "after the window" : "window closes"}</span>
          </div>
        </>
      )}
      <h3>Reasons</h3>
      {parts.length === 0 ? (
        <p className="muted">No return request with a reason code in this dataset.</p>
      ) : (
        <Split parts={parts} format={(value) => number(value)} label={`Return requests by reason code: ${parts.map((p) => `${p.name} ${p.value}`).join(", ")}`} />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- what was returned: categories and styles
function StylesReturned({ data, runId }: { data: Case; runId: string }) {
  const returns = data.timeline.filter(counted);
  const categoryOf = new Map(data.styles.map((s) => [s.style_id, s.category]));
  const categories = countBy(returns, (e) => (e.style_id ? categoryOf.get(e.style_id) ?? "other" : null));
  return (
    <Panel
      title="Styles returned or claimed on"
      help="The style reading is what the style's own returns say about it, over every buyer. Evidence about a product never clears, or condemns, a customer by itself."
    >
      {data.styles.length === 0 ? (
        <p className="muted">No return request on any style.</p>
      ) : (
        <>
          {categories.length > 0 && (
            <div className="stack case-categories" aria-label="Categories by share of this customer's return requests">
              {categories.slice(0, 6).map(([name, value]) => (
                <MeterRow key={name} name={label(name)} value={`${number(value)} of ${number(returns.length)} requests`} share={value / returns.length} />
              ))}
            </div>
          )}
          <div className="tablewrap small-table">
            <table>
              <thead>
                <tr>
                  <th scope="col">Style</th>
                  <th scope="col">Category</th>
                  <th scope="col">
                    Style reading
                    <Info text="What the style's own returns say about it, over every buyer. A reading of the product, not an observation about this customer." />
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
                      <Badge text={VERDICT[style.state].label} tone="gray" />
                      <Info text={VERDICT[style.state].sentence} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------- every request line, then every order line
function ReturnLines({ data, runId, checkOnly, onFilter }: { data: Case; runId: string; checkOnly: boolean; onFilter: (checkOnly: boolean) => void }) {
  const c = data.customer;
  const returns = data.timeline.filter(isReturn);
  const withdrawn = returns.filter((e) => e.line_status === "withdrawn").length; // listed, never counted in the evidence
  const tell = canTellLines(data.timeline);
  const toCheck = returns.filter((e) => lineObservations(e).length > 0);
  const totals = lineTotals(data.timeline, c);
  const shown = tell && checkOnly ? toCheck : returns;
  // new since the previous dataset: lines observed after its cutoff (nothing to mark on a first dataset or a new account)
  const since = c.previous?.present ? c.previous.cutoff : null;
  const fresh = returns.filter((e) => isNewSince(e, since));
  const freshRefund = fresh.reduce((sum, e) => sum + refundOf(e), 0);
  return (
    <Panel
      title="Return lines"
      help={`Reason codes come from the codebook; the customer's free-text reason is never read or shown. Every request line is listed; the counts in the evidence leave out requests the customer withdrew and keep rejected ones.${tell ? " " + OBSERVATION_HELP : ""}`}
      aside={
        tell ? (
          <span className="rowline" role="group" aria-label="Lines shown">
            <button type="button" className="chip" aria-pressed={!checkOnly} onClick={() => onFilter(false)}>
              All {returns.length}
            </button>
            <button type="button" className="chip" aria-pressed={checkOnly} onClick={() => onFilter(true)}>
              To check {toCheck.length}
            </button>
          </span>
        ) : (
          <span className="small">{plural(returns.length, "request line")}</span>
        )
      }
    >
      {(tell && totals.lines > 0) || since || withdrawn > 0 ? (
        <p className="small case-linefacts">
          {tell && totals.lines > 0 && (
            <span>
              {number(totals.toCheck)} of {plural(totals.lines, "return line")} {totals.toCheck === 1 ? "carries" : "carry"} an observation
              {totals.refunded > 0 ? ` \u00b7 ${rupees(totals.refundedToCheck) || "INR 0"} of ${rupees(totals.refunded)} refunded` : ""}
            </span>
          )}
          {since && (
            <span>
              {plural(fresh.length, "new line")} since the {snapshotDate(since)} dataset
              {fresh.length > 0 ? ` \u00b7 ${rupees(freshRefund) || "INR 0"} refunded` : ""}
            </span>
          )}
          {withdrawn > 0 && <span>{number(withdrawn)} withdrawn by the customer and not counted</span>}
        </p>
      ) : null}
      {returns.length === 0 ? (
        <p className="muted">No return request is recorded for this customer.</p>
      ) : shown.length === 0 ? (
        <p className="muted">No return line carries an observation.</p>
      ) : (
        <div className="tablewrap">
          <table className="case-lines">
            <thead>
              <tr>
                <th scope="col">Requested</th>
                <th scope="col">Order / line</th>
                <th scope="col">Style / SKU / size</th>
                <th scope="col">Units</th>
                <th scope="col">Reason code</th>
                <th scope="col">
                  Day in window
                  <Info text="The bar runs from delivery to the last day of the line's return window; the line marks the start of the last quarter. A day past the window's length is a request made after it closed." />
                </th>
                <th scope="col">Item received</th>
                <th scope="col">Status</th>
                <th scope="col">Refund</th>
                {tell && <th scope="col">Observation</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((e) => {
                const seen = lineObservations(e);
                return (
                  <tr key={e.source_ref}>
                    <td className="nowrap">
                      {ist(e.observed_at)}
                      {isNewSince(e, since) && <span className="chip case-new">new</span>}
                      <small>{e.event_type === "transaction_claim" ? "transaction claim" : "return request"}</small>
                    </td>
                    <td className="nowrap">
                      {e.order_id ?? ""}
                      <small>line {e.order_line_no ?? ""}</small>
                    </td>
                    <td className="nowrap">
                      {e.style_id && <Link to={`/runs/${runId}/styles/${e.style_id}`}>{e.style_id}</Link>}
                      <small className="mono">
                        {e.sku} {e.size ? `/ size ${e.size}` : ""}
                      </small>
                    </td>
                    <td className="num">{e.quantity ?? ""}</td>
                    <td>
                      {e.reason_code ? label(e.reason_code) : ""}
                      <small>{e.reason_group ? label(e.reason_group) : ""}</small>
                    </td>
                    <td className="nowrap">
                      {e.day_in_window !== null && e.window_days !== null ? (
                        <>
                          <Meter inline value={e.window_days ? e.day_in_window / e.window_days : null} mark={LATE_FROM} tone={seen.includes("late") && patternHolds(c, "late") ? "flag" : "ink"} />
                          day {e.day_in_window} of {e.window_days}
                        </>
                      ) : (
                        ""
                      )}
                    </td>
                    <td>{e.item_received === null ? <span className="muted">no item due back</span> : e.item_received ? "yes" : "no"}</td>
                    <td className="nowrap">{e.line_status ? label(e.line_status) : ""}</td>
                    <td className="num nowrap">{e.amount_inr ? rupees(e.amount_inr) : ""}</td>
                    {tell && (
                      <td>
                        {e.line_status === "withdrawn" ? (
                          <span className="muted">not counted</span>
                        ) : seen.length ? (
                          <ObservationChips customer={c} observations={seen} />
                        ) : (
                          <span className="muted">nothing noted</span>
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
  );
}

function Orders({ data, runId }: { data: Case; runId: string }) {
  const [detail] = useModelDetail();
  const purchases = data.timeline.filter((e) => !isReturn(e));
  const orders = new Map<string, typeof purchases>();
  for (const p of purchases) if (p.order_id) orders.set(p.order_id, [...(orders.get(p.order_id) ?? []), p]);
  const bracketed = new Set(Array.from(orders.values()).filter((lines) => new Set(lines.map((l) => l.style_id)).size < lines.length).map((lines) => lines[0].order_id));
  return (
    <Panel
      title="Order lines"
      help="Every sale line of this customer in the dataset. An order marked size bracketing holds two or more sizes of one style."
      aside={
        <span className="small">
          {plural(purchases.length, "sale line")} in {plural(orders.size, "order")}
          {bracketed.size ? `, ${bracketed.size} with size bracketing` : ""}
        </span>
      }
    >
      {purchases.length === 0 ? (
        <p className="muted">No order line in this dataset.</p>
      ) : (
        <div className="tablewrap small-table">
          <table>
            <thead>
              <tr>
                <th scope="col">Ordered</th>
                <th scope="col">Order / line</th>
                <th scope="col">Style / SKU / size</th>
                <th scope="col">Units</th>
                <th scope="col">Status</th>
                <th scope="col">Return window</th>
                <th scope="col">Amount</th>
              </tr>
            </thead>
            <tbody>
              {purchases.map((e) => (
                <tr key={e.source_ref}>
                  <td className="nowrap">{ist(e.observed_at, false)}</td>
                  <td>
                    {e.order_id ?? ""} {e.order_id && bracketed.has(e.order_id) && <span className="chip">size bracketing</span>}
                    <small>
                      line {e.order_line_no ?? ""}
                      {detail ? ` / ${e.source_ref}` : ""}
                    </small>
                  </td>
                  <td className="nowrap">
                    {e.style_id && <Link to={`/runs/${runId}/styles/${e.style_id}`}>{e.style_id}</Link>}
                    <small className="mono">
                      {e.sku} {e.size ? `/ size ${e.size}` : ""}
                    </small>
                  </td>
                  <td className="num">{e.quantity ?? ""}</td>
                  <td>{e.line_status ? label(e.line_status) : ""}</td>
                  <td>{e.window_days ? `${e.window_days} days` : ""}</td>
                  <td className="num">{e.amount_inr ? rupees(e.amount_inr) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export function ReturnsTab({ data, runId, checkOnly, onFilter }: { data: Case; runId: string; checkOnly: boolean; onFilter: (checkOnly: boolean) => void }) {
  return (
    <>
      <div className="grid even case-start">
        <ExpectedPanel data={data} />
        <MonthChart data={data} />
        <WindowAndReasons data={data} />
        <StylesReturned data={data} runId={runId} />
      </div>
      <ReturnLines data={data} runId={runId} checkOnly={checkOnly} onFilter={onFilter} />
      <Orders data={data} runId={runId} />
    </>
  );
}
