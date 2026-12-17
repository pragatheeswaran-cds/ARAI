import { useMemo, useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { allPages, api, stylesExportUrl, type Returner, type Style, type StyleDetail } from "../api";
import { useSession, useWorkspace } from "../App";
import { BLUE, LineChart, REFERENCE } from "../components/charts";
import { TierBadge } from "../components/CustomerTable";
import { Badge, Fold, Info, LoadState, Meter, MeterRow, PageTitle, Panel, Row, Split, Tile, label, number, percent, plural, rupees, useLoad, useTypedParam } from "../components/ui";
import { VERDICT, headlinePair, lowVolume } from "../derive";
import "../styles/products.css";

type State = Style["state"];
const STATES = ["all", "quality", "targeting", "mixed_or_uncertain", "no_elevated_signal", "insufficient_support", "no_return_evidence"] as const;
/** The three readings the page leads with, each a tile that filters the list; the other verdicts are chips beside "All". */
const LEAD: State[] = ["quality", "targeting", "no_elevated_signal"];
const REST: State[] = ["mixed_or_uncertain", "insufficient_support", "no_return_evidence"];
// orange belongs to a reading about the customers; a product reading is neither a flag nor a pass, so it is grey
const tone = (state: State) => (state === "targeting" || state === "mixed_or_uncertain" ? "amber" : "gray");

const RISK = { CRITICAL: "Critical", HIGH: "High", MEDIUM: "Medium", LOW: "Low" } as const;
const RISK_SHADE = { CRITICAL: "var(--ink)", HIGH: "var(--muted)", MEDIUM: "var(--control)", LOW: "var(--row)" } as const;
const RISK_NAME = "Returner-pattern priority";
const RISK_HELP =
  "Ranks the pattern of the style's returners, not its return rate, by a stated rule and not a model: Critical is a customer-driven reading with returners in a coordinated group; High is a customer-driven or a mixed reading; Medium is a quality reading; Low is every other style. A style with a high return rate and a quality reading is therefore Medium.";

const VERDICT_HELP =
  "Quality issue: quality-reason share of 30% or more. Customer-driven: at least three linked claimants and a linked-claim share of 7.5% or more. Mixed: both. Styles with fewer than 20 mature sale lines carry no verdict. " +
  (Object.keys(VERDICT) as State[]).map((state) => `${VERDICT[state].label}: ${VERDICT[state].sentence}`).join(" ");
// the two stated thresholds of the verdict rule, drawn as the reference line on their meters
const QUALITY_FIRES_AT = 0.3;
const TARGETING_FIRES_AT = 0.075;

const BANDS = { top_1: "Top 1% of returners", top_5: "Top 5% of returners", top_10: "Top 10% of returners", others: "Everyone else" } as const;

/** The top of a rate scale shared by a set of bars: the next 10% above the largest rate, so small rates are still readable. */
const scaleOf = (rates: (number | null | undefined)[]) =>
  Math.min(1, Math.max(0.1, Math.ceil(Math.max(0, ...rates.map((r) => r ?? 0)) * 10 - 1e-9) / 10));
const on = (rate: number | null | undefined, scale: number) => (rate === null || rate === undefined ? null : rate / scale);
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-03" as "Mar 26", as the case page writes a month. */
const monthName = (key: string) => `${MONTH[Number(key.slice(5, 7)) - 1] ?? key} ${key.slice(2, 4)}`;
/** A linked-account group in the screens' words: the API's kind "ring" reads "coordinated group". */
const groupKind = (kind: string) => (kind === "ring" ? "coordinated group" : kind);

/** The other styles of a style's category in the loaded list. With none, a comparison with "similar styles" would compare
 *  the style with itself, so the screens say it is the only one instead. Null while the list is not loaded. */
export function categoryPeers(style: Style, styles: Style[] | null | undefined): Style[] | null {
  return styles ? styles.filter((other) => other.category === style.category && other.style_id !== style.style_id) : null;
}
/** Quality-reason share of the whole category: each style's share weighted by its requested units (the share's own
 *  denominator). Null when no style of the category has a share. */
export function categoryQualityShare(category: string, styles: Style[]): { share: number; styles: number } | null {
  const rated = styles.filter((s) => s.category === category && s.damage_share !== null && s.requested_units > 0);
  const units = rated.reduce((sum, s) => sum + s.requested_units, 0);
  return units ? { share: rated.reduce((sum, s) => sum + (s.damage_share as number) * s.requested_units, 0) / units, styles: rated.length } : null;
}
/** The search of the list: style id, name or category; a SKU typed in full finds the style whose id it starts with. */
export function matchesStyle(style: Style, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const id = style.style_id.toLowerCase();
  return id.includes(q) || style.name.toLowerCase().includes(q) || style.category.toLowerCase().includes(q) || q.startsWith(id);
}
const points = (deviation: number) => `${deviation >= 0 ? "+" : ""}${(deviation * 100).toFixed(1)} pp`;

export function RiskBadge({ level }: { level: Style["risk_level"] }) {
  return <Badge text={RISK[level]} className={`tier-${level}`} />;
}

export function Verdict({ state }: { state: State }) {
  return <Badge text={VERDICT[state].label} tone={tone(state)} />;
}

/** Background to the list, closed until asked for: the pooled return rate and the categories that return most, the
 *  styles by priority, and how much of the returned units came from the top tenth of each style's returners. */
function ProductSummary({ styles }: { styles: Style[] }) {
  const purchased = styles.reduce((sum, s) => sum + s.purchased_units, 0);
  const requested = styles.reduce((sum, s) => sum + s.requested_units, 0);
  const overall = purchased ? requested / purchased : null;
  const risky = styles.filter((s) => s.risk_level === "CRITICAL" || s.risk_level === "HIGH").length;
  const top = styles.reduce((sum, s) => sum + (s.concentration?.find((b) => b.band === "top_10")?.share ?? 0) * s.requested_units, 0);
  const withBands = styles.reduce((sum, s) => sum + (s.concentration ? s.requested_units : 0), 0);
  const byCategory = new Map<string, { purchased: number; requested: number }>();
  for (const s of styles) {
    const entry = byCategory.get(s.category) ?? { purchased: 0, requested: 0 };
    entry.purchased += s.purchased_units;
    entry.requested += s.requested_units;
    byCategory.set(s.category, entry);
  }
  const categories = [...byCategory.entries()]
    .map(([name, v]) => ({ name, value: v.purchased ? v.requested / v.purchased : 0 }))
    .sort((x, y) => y.value - x.value)
    .slice(0, 7);
  const scale = scaleOf([overall, ...categories.map((c) => c.value)]);
  return (
    <Fold
      title="Return rate by category"
      note={`all styles ${percent(overall)} / ${number(risky)} of ${plural(styles.length, "style")} Critical or High`}
      help={`Requested over purchased units on mature lines; the seven categories that return most. The line on each bar is the rate across all styles. Bars run from 0 to ${percent(scale, 0)}.`}
    >
      <div className="grid even">
        <div className="stack">
          <MeterRow name="All styles" value={`${percent(overall)} · ${number(requested)} of ${number(purchased)} units`} share={on(overall, scale)} tone="quiet" />
          {categories.map((c) => (
            <MeterRow key={c.name} name={label(c.name)} value={percent(c.value, 0)} share={on(c.value, scale)} mark={on(overall, scale)} markLabel={`all styles ${percent(overall)}`} />
          ))}
        </div>
        <div className="stack">
          <h3 className="titled">
            Styles by {RISK_NAME.toLowerCase()}
            <Info text={RISK_HELP} />
          </h3>
          <Split
            label={`${plural(styles.length, "style")} by ${RISK_NAME.toLowerCase()}`}
            format={(value) => number(value)}
            parts={(["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const).map((level) => ({
              name: RISK[level],
              value: styles.filter((s) => s.risk_level === level).length,
              color: RISK_SHADE[level],
            }))}
          />
          <Row name="Critical or High" help="Styles with sale lines in this dataset whose returner-pattern priority is Critical or High.">
            {number(risky)} of {plural(styles.length, "style")}
          </Row>
          <MeterRow
            name="Returned units from the top 10% of returners"
            value={withBands ? percent(top / withBands, 0) : "n/a"}
            share={withBands ? top / withBands : null}
            help="Share of returned units that came from the top tenth of each style's returners, across styles."
          />
        </div>
      </div>
    </Fold>
  );
}

function TopReason({ style }: { style: Style }) {
  const top = style.reason_codes[0];
  if (!top) return <span className="muted">no return</span>;
  return (
    <>
      {label(top.code)}
      <small>
        {label(top.group)} / {number(top.units)} of {number(style.requested_units)} units
      </small>
    </>
  );
}

function PairSide({ style, runId, alone }: { style: Style; runId: string; alone: boolean }) {
  const flagged = style.flagged_returner_share;
  return (
    <div className="stack">
      <div className="rowline">
        <Link className="link" to={`/runs/${runId}/styles/${style.style_id}`}>
          {style.name}
        </Link>
        <Verdict state={style.state} />
        <span className="small">Owner: {VERDICT[style.state].owner}</span>
      </div>
      <MeterRow
        name="Return rate"
        value={`${percent(style.raw_return_rate)} · ${number(style.requested_units)} of ${number(style.purchased_units)} units${alone ? " · only style in its category" : ""}`}
        share={style.raw_return_rate}
        mark={alone ? null : style.category_return_rate}
        markLabel={alone ? undefined : `category ${percent(style.category_return_rate)}`}
        tone="accent"
      />
      <MeterRow
        name="Returners in the review queue"
        value={flagged ? `${percent(flagged.share, 0)} · ${number(flagged.numerator)} of ${number(flagged.denominator)}` : "n/a"}
        share={flagged?.share}
        tone="flag"
      />
    </div>
  );
}

function Headline({ styles, runId }: { styles: Style[]; runId: string }) {
  const pair = headlinePair(styles);
  if (!pair) return null;
  return (
    <Panel
      title="Two styles with similar return rates and different stories"
      help="The highest-rate style with a quality reading beside a customer-driven style of lower rate. The line on a return-rate bar is the rate of the style's category; a style that is the only one in its category has no line."
    >
      <div className="grid even pair-sides">
        <PairSide style={pair.quality} runId={runId} alone={categoryPeers(pair.quality, styles)?.length === 0} />
        <PairSide style={pair.targeting} runId={runId} alone={categoryPeers(pair.targeting, styles)?.length === 0} />
      </div>
    </Panel>
  );
}

export function StyleQueue() {
  const { runId = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const state = (STATES as readonly string[]).includes(params.get("state") ?? "") ? (params.get("state") as "all" | State) : "all";
  // one load of every style: the tiles count all of them, and a tile pressed keeps its place while the list changes
  const all = useLoad(() => allPages<Style>((cursor) => api.styles(runId, "all", cursor)), [runId]);
  const query = params.get("q") ?? "";
  const shown = useMemo(
    () => (all.data ? all.data.filter((s) => (state === "all" || s.state === state) && matchesStyle(s, query)) : null),
    [all.data, state, query],
  );
  const total = all.data?.length ?? 0;
  const count = (value: State) => (all.data ? all.data.filter((s) => s.state === value).length : 0);
  const ofAll = (value: State) => `${number(count(value))} of ${plural(total, "style")}`;
  /** The reading and the search are both kept in the address, so a filtered list can be bookmarked and sent. */
  const address = (next: { state?: "all" | State; q?: string }) => {
    const to = new URLSearchParams(params);
    const set = (key: string, value: string) => (value ? to.set(key, value) : to.delete(key));
    if (next.state !== undefined) set("state", next.state === "all" ? "" : next.state);
    if (next.q !== undefined) set("q", next.q);
    setParams(to, { replace: true });
  };
  const choose = (value: "all" | State) => address({ state: value });
  const search = useTypedParam(query, (q) => address({ q }));
  const canExport = useSession().can("export");
  const scale = scaleOf((shown ?? []).flatMap((s) => [s.raw_return_rate, s.category_return_rate]));
  return (
    <div className="products">
      <PageTitle
        title="Products / SKU"
        help="Rows are styles, with their SKUs inside. A verdict describes the product evidence, never a customer; product evidence never clears a customer automatically."
      >
        Tell genuine product issues from styles that returns are aimed at.
      </PageTitle>
      <LoadState state={all} />
      {all.data && shown && (
        <>
          <div className="tiles n3" role="group" aria-label="Styles by reading; choose one to filter the list">
            {LEAD.map((value) => (
              <Tile
                key={value}
                name={VERDICT[value].label}
                value={ofAll(value)}
                note={`Owner: ${VERDICT[value].owner}`}
                help={VERDICT[value].sentence}
                label={`${VERDICT[value].label}: ${ofAll(value)}. ${state === value ? "Show all styles" : "Show only these"}`}
                pressed={state === value}
                onClick={() => choose(state === value ? "all" : value)}
              />
            ))}
          </div>
          <Headline styles={all.data} runId={runId} />
          <Panel>
            <div className="filters">
              <div className="rowline" role="group" aria-label="Reading">
                <button type="button" className="chip" aria-pressed={state === "all"} onClick={() => choose("all")}>
                  All {number(all.data.length)}
                </button>
                {REST.map((value) => (
                  <button key={value} type="button" className="chip" aria-pressed={state === value} onClick={() => choose(state === value ? "all" : value)}>
                    {VERDICT[value].label} {number(count(value))}
                  </button>
                ))}
                {state !== "all" && LEAD.includes(state) && <Badge text={`Showing: ${VERDICT[state].label}`} tone={tone(state)} />}
                <Info text={VERDICT_HELP} />
              </div>
              <label className="style-search">
                Search
                <input
                  type="search"
                  {...search}
                  placeholder="Style id, name or SKU"
                  aria-describedby="style-search-count"
                />
              </label>
              <span id="style-search-count" className="small muted" role="status">
                {query.trim() || state !== "all" ? `${number(shown.length)} of ${plural(total, "style")} shown` : ""}
              </span>
              {canExport && (
                <a className="button export" href={stylesExportUrl(runId, state)} download>
                  Export
                </a>
              )}
            </div>
            {shown.length === 0 ? (
              <div className="empty">{query.trim() ? `No style matches "${query.trim()}"${state === "all" ? "" : " with this reading"}.` : "No style has this reading in this dataset."}</div>
            ) : (
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Style</th>
                      <th scope="col">
                        Reading
                        <Info text={VERDICT_HELP} />
                      </th>
                      <th scope="col">
                        {RISK_NAME}
                        <Info text={RISK_HELP} />
                      </th>
                      <th scope="col">
                        Return rate vs similar styles
                        <Info
                          text={`Requested over purchased units on mature lines. The line is the pooled return rate of the style's category; the points beside it are how far the style's own estimate (shrunk toward the category) is from it. A style that is the only one in its category has nothing to be compared with, and says so. Bars run from 0 to ${percent(scale, 0)}.`}
                        />
                      </th>
                      <th scope="col">
                        Returners in the review queue
                        <Info text="Returners selected for review, over all customers who returned this style; then how many returners belong to a coordinated group of linked accounts. A share of returners, not a statement about the product." />
                      </th>
                      <th scope="col">Top reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((s) => {
                      const alone = categoryPeers(s, all.data)?.length === 0;
                      const grouped = s.ring_returners ? ` / ${number(s.ring_returners)} in a coordinated group` : "";
                      return (
                      <tr key={s.style_id}>
                        <td>
                          <Link className="link" to={`/runs/${runId}/styles/${s.style_id}`}>
                            {s.name}
                          </Link>
                          <small>
                            <span className="mono">{s.style_id}</span> / {s.category}
                          </small>
                          {lowVolume(s) && <small>low volume: estimate leans on the category</small>}
                        </td>
                        <td>
                          <Verdict state={s.state} />
                          <small>Owner: {VERDICT[s.state].owner}</small>
                        </td>
                        <td>
                          <RiskBadge level={s.risk_level} />
                        </td>
                        <td className="num">
                          <Meter inline width={96} value={on(s.raw_return_rate, scale)} mark={alone ? null : on(s.category_return_rate, scale)} tone="accent" />
                          {percent(s.raw_return_rate)}
                          <small>
                            {number(s.requested_units)} / {number(s.purchased_units)} units / {number(s.mature_sale_lines)} lines
                          </small>
                          <small>
                            {alone
                              ? "only style in its category"
                              : `category ${percent(s.category_return_rate)} / ${s.deviation === null ? "expected " + percent(s.shrunk_return_rate) : `${points(s.deviation)} against it`}`}
                          </small>
                        </td>
                        <td className="num">
                          {s.flagged_returner_share ? (
                            <>
                              <Meter inline value={s.flagged_returner_share.share} tone="flag" />
                              {percent(s.flagged_returner_share.share, 0)}
                              <small>
                                {number(s.flagged_returner_share.numerator)} of {number(s.flagged_returner_share.denominator)} returners
                                {grouped}
                              </small>
                            </>
                          ) : (
                            <span className="muted">n/a{grouped}</span>
                          )}
                        </td>
                        <td>
                          <TopReason style={s} />
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
          <ProductSummary styles={all.data} />
        </>
      )}
    </div>
  );
}

const RETURNERS_SHOWN = 10;
/** Who returned the style, the customers with most lines returned first (then most units): the order says who drives the
 *  returns, whether or not they are in the review queue. The first ten are shown, the rest on request. */
function ReturnersTable({ returners, runId }: { returners: Returner[]; runId: string }) {
  const [every, setEvery] = useState(false);
  if (!returners.length) return <p className="muted">No customer has a return request on this style.</p>;
  const ordered = [...returners].sort((a, b) => (b.return_lines ?? -1) - (a.return_lines ?? -1) || b.requested_units - a.requested_units);
  const rows = every ? ordered : ordered.slice(0, RETURNERS_SHOWN);
  return (
    <>
    <div className="tablewrap">
      <table>
        <thead>
          <tr>
            <th scope="col">Customer</th>
            <th scope="col">Risk score / level</th>
            <th scope="col">Linked accounts</th>
            <th scope="col">
              Lines returned / bought
              <Info text="Sale lines of this style the customer asked to return, over the lines of it they bought. The list is ordered by lines returned, most first." />
            </th>
            <th scope="col">Last reason</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.customer_id}>
              <td>
                <Link className="link mono" to={`/runs/${runId}/customers/${r.customer_id}`}>
                  {r.customer_id}
                </Link>
                {r.selected_for_review ? <span className="chip flag">in the review queue</span> : <small>not in the review queue</small>}
              </td>
              <td className="num">
                {r.risk_score === null ? "unranked" : r.risk_score.toFixed(1)} <TierBadge tier={r.tier} />
              </td>
              <td>{r.community ? `${groupKind(r.community.kind)} of ${r.community.size}` : <span className="muted">none</span>}</td>
              <td className="num">
                {r.return_lines !== null && r.purchased_lines ? <Meter inline value={r.return_lines / r.purchased_lines} tone="accent" /> : null}
                {r.return_lines ?? "?"} / {r.purchased_lines ?? "?"}
                <small>
                  {plural(r.requested_units, "unit")} requested{r.linked_claim_lines ? ` / ${plural(r.linked_claim_lines, "linked claim line")}` : ""}
                </small>
              </td>
              <td>{r.last_reason_code ? label(r.last_reason_code) : ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    {ordered.length > RETURNERS_SHOWN && (
      <p className="more">
        <button type="button" aria-expanded={every} onClick={() => setEvery((value) => !value)}>
          {every ? `Show the first ${RETURNERS_SHOWN}` : `Show all ${number(ordered.length)}`}
        </button>
      </p>
    )}
    </>
  );
}

/** Requested over purchased units by size, the colours of a size added up; the order is the catalogue's. */
function Sizes({ detail }: { detail: StyleDetail }) {
  const bySize = new Map<string, { purchased: number; requested: number }>();
  for (const sku of detail.skus) {
    const entry = bySize.get(sku.size) ?? { purchased: 0, requested: 0 };
    entry.purchased += sku.purchased_units;
    entry.requested += sku.requested_units;
    bySize.set(sku.size, entry);
  }
  if (!bySize.size) return <p className="muted">No variant in this dataset.</p>;
  return (
    <div className="stack">
      {[...bySize.entries()].map(([size, v]) => (
        <MeterRow
          key={size}
          name={`Size ${size}`}
          value={`${percent(v.purchased ? v.requested / v.purchased : null, 0)} · ${number(v.requested)} of ${number(v.purchased)} units`}
          share={v.purchased ? v.requested / v.purchased : null}
          mark={detail.style.raw_return_rate}
          markLabel={`whole style ${percent(detail.style.raw_return_rate)}`}
          tone="accent"
        />
      ))}
    </div>
  );
}

const Named = ({ name, note }: { name: string; note: string }): ReactNode => (
  <>
    {name} <span className="chip">{note}</span>
  </>
);

export function StyleDetailPage() {
  const { runId = "", styleId = "" } = useParams();
  const { run } = useWorkspace();
  const state = useLoad(() => api.style(runId, styleId), [runId, styleId]);
  const detail = state.data;
  const s = detail?.style;
  const flagged = s?.flagged_returner_share ?? null;
  const median = run?.median_score ?? null;
  // the loaded list of styles says whether the style has a category to be compared with, and what the category's
  // quality-reason share is; without it (still loading, or failed) the page shows what the style itself carries
  const list = useLoad(() => allPages<Style>((cursor) => api.styles(runId, "all", cursor)), [runId]);
  const peers = s ? categoryPeers(s, list.data) : null;
  const alone = peers?.length === 0;
  const ofCategory = s && list.data && !alone ? categoryQualityShare(s.category, list.data) : null;
  const categoryQuality = ofCategory && ofCategory.styles > 1 ? ofCategory : null; // one style with a share is this style again
  return (
    <div className="products">
      <PageTitle
        title={s ? s.name : `Style ${styleId}`}
        crumbs={
          <>
            <Link to={`/runs/${runId}/styles`}>Products / SKU</Link> / {styleId}
          </>
        }
      >
        {s ? (
          <>
            {styleId} / {s.category} / {plural(detail.skus.length, "variant")} <Verdict state={s.state} />
            <Info text={VERDICT[s.state].sentence} /> Suggested owner: {VERDICT[s.state].owner}
          </>
        ) : (
          ""
        )}
      </PageTitle>
      <LoadState state={state} />
      {detail && s && (
        <>
          {/* the reading first, then the rate it rests on and the reasons given, then who to open */}
          <Panel
            title="Product or customer pattern"
            help="Written by fixed rules from the numbers on this page; no model writes it."
            aside={
              <span className="priority">
                <span className="small">{RISK_NAME}</span>
                <Info text={RISK_HELP} />
                <RiskBadge level={s.risk_level} />
              </span>
            }
          >
            <p>{s.assessment.summary}</p>
            <div className="grid even">
              <div>
                <h3>Supporting signals</h3>
                <ul className="checklist one">
                  {s.assessment.supporting.length ? s.assessment.supporting.map((text) => <li key={text} className="present">{text}</li>) : <li className="missing">none</li>}
                </ul>
              </div>
              <div>
                <h3>Contradictory signals</h3>
                <ul className="checklist one">
                  {s.assessment.contradicting.length ? s.assessment.contradicting.map((text) => <li key={text} className="missing">{text}</li>) : <li className="missing">none</li>}
                </ul>
              </div>
            </div>
          </Panel>
          <div className="grid even">
            <Panel title="Rate against similar styles" help="Requested over purchased units on mature sale lines. The line on the first bar is the pooled return rate of the style's category; a style that is the only one in its category has nothing to be compared with.">
              <div className="stack">
                <MeterRow
                  name="Return rate"
                  value={`${percent(s.raw_return_rate)} · ${alone ? "only style in its category" : `similar styles ${percent(s.category_return_rate)}`}`}
                  share={s.raw_return_rate}
                  mark={alone ? null : s.category_return_rate}
                  tone="accent"
                />
                <div>
                  <Row name="Units requested / purchased">
                    {number(s.requested_units)} / {number(s.purchased_units)}
                  </Row>
                  <Row name="Expected rate" help="The style's own rate shrunk toward its category: the estimate the comparison uses. A style with few sales leans on the category.">
                    {percent(s.shrunk_return_rate)}
                    {s.deviation !== null && !alone && <span className="muted"> ({points(s.deviation)} against the category)</span>}
                  </Row>
                  <Row name="Mature sale lines" help="At least 20 are needed for a verdict.">
                    {number(s.mature_sale_lines)} {lowVolume(s) && <Badge text="low volume: leans on the category" tone="gray" />}
                  </Row>
                </div>
                <MeterRow
                  name="Quality-reason share"
                  value={percent(s.damage_share)}
                  share={s.damage_share}
                  mark={QUALITY_FIRES_AT}
                  markLabel="the quality signal fires at 30%"
                  tone="accent"
                  help="Share of the style's requested units that name a quality reason; carrier damage excluded. The line is where the quality signal fires: 30%."
                />
                {categoryQuality && (
                  <MeterRow
                    name={`Quality-reason share, ${label(s.category)} category`}
                    value={percent(categoryQuality.share)}
                    share={categoryQuality.share}
                    mark={QUALITY_FIRES_AT}
                    markLabel="the quality signal fires at 30%"
                    tone="quiet"
                    help={`The same share over the ${plural(categoryQuality.styles, "style")} of the category that have one, this style included, weighted by requested units. The line is the same 30%.`}
                  />
                )}
                <MeterRow
                  name="Linked-claim share"
                  value={`${percent(s.linked_claim_share)} · ${plural(s.linked_claimers, "linked claimant")}`}
                  share={s.linked_claim_share}
                  mark={TARGETING_FIRES_AT}
                  markLabel="the customer-driven signal fires at 7.5%"
                  tone="accent"
                  help="The line is where the customer-driven signal fires: 7.5%, with at least 3 linked claimants."
                />
              </div>
            </Panel>
            <Panel title="Reasons given" help="Share of the style's requested units by reason, from the codebook; the customer's free text is never shown.">
              {s.reason_codes.length === 0 ? (
                <p className="muted">No return request on mature lines.</p>
              ) : (
                <div className="stack">
                  {s.reason_codes.map((r) => (
                    <MeterRow
                      key={r.code}
                      name={<Named name={label(r.code)} note={label(r.group)} />}
                      value={`${percent(s.requested_units ? r.units / s.requested_units : null, 0)} · ${plural(r.units, "unit")} / ${plural(r.lines, "line")}`}
                      share={s.requested_units ? r.units / s.requested_units : null}
                    />
                  ))}
                </div>
              )}
            </Panel>
          </div>
          <Panel title="Who returned it" help="Each customer opens their case page. Product evidence never clears a customer automatically, and being on this list does not put a customer in the review queue.">
            <div className="grid even who">
              <MeterRow
                name="Returners in the review queue"
                value={flagged ? `${percent(flagged.share, 0)} · ${number(flagged.numerator)} of ${number(flagged.denominator)} returners` : `n/a · ${number(s.unique_returners)} returners`}
                share={flagged?.share}
                tone="flag"
                help="A share of returners, not a statement about the product."
              />
              <MeterRow
                name="Returners in a coordinated group"
                value={s.ring_returners === null ? "n/a" : `${number(s.ring_returners)} of ${plural(s.unique_returners, "returner")}`}
                share={s.ring_returners === null || !s.unique_returners ? null : s.ring_returners / s.unique_returners}
                tone="flag"
                help="Returners whose group of linked accounts shows coordinated claims. Evidence about the group, not a finding about any member."
              />
            </div>
            <ReturnersTable returners={detail.returners} runId={runId} />
          </Panel>
          {/* background, closed until asked for; two to a row */}
          <div className="grid even">
            <Fold title="Sizes" help="Return rate of each size, its colours added up. The line is the style's own return rate, so a size that stands out from the rest can be seen.">
              <Sizes detail={detail} />
            </Fold>
            <Fold
              title="Customer concentration"
              help="Share of returned units from the style's heaviest returners (cumulative; at least one account), and from everyone outside the top 10%. A high share from few accounts can mean the returns come from the customers rather than the product."
            >
              {s.concentration ? (
                <div className="stack">
                  {s.concentration.map((band) => (
                    <MeterRow key={band.band} name={BANDS[band.band]} value={`${percent(band.share, 0)} · ${plural(band.returners, "returner")}`} share={band.share} tone={band.band === "others" ? "quiet" : "ink"} />
                  ))}
                </div>
              ) : (
                <p className="muted">Not stored for this run; score the dataset again to see it.</p>
              )}
            </Fold>
            <Fold title="When in the window" note={`${percent(s.share_in_last_five_days, 0)} in the last five days`}>
              <div className="stack">
                <Row name="Median return day" note="Days after delivery">
                  {s.median_return_day === null ? "n/a" : number(s.median_return_day)}
                </Row>
                <MeterRow name="Requests in the last five days of the window" value={percent(s.share_in_last_five_days, 0)} share={s.share_in_last_five_days} />
              </div>
            </Fold>
            <Fold
              title="Scores of the returners"
              note={s.median_returner_score === null ? undefined : `median ${s.median_returner_score.toFixed(1)}`}
              help="Scores are training reference percentiles from 0 to 100, not probabilities. The line is the median score of the dataset's eligible customers."
            >
              <div className="stack">
                <MeterRow
                  name="Median score of the returners"
                  value={`${s.median_returner_score === null ? "n/a" : s.median_returner_score.toFixed(1)} · dataset median ${median === null ? "n/a" : median.toFixed(1)}`}
                  share={s.median_returner_score === null ? null : s.median_returner_score / 100}
                  mark={median === null ? null : median / 100}
                  tone="accent"
                />
                {s.median_returner_score !== null && median !== null && (
                  <div>
                    {s.median_returner_score > median + 10 ? (
                      <Badge text="Well above the dataset's median" tone="gray" />
                    ) : (
                      <Badge text="About like everyone else" tone="gray" />
                    )}
                  </div>
                )}
              </div>
            </Fold>
          </div>
          <Fold title="Return rate by month" help="Requested over purchased units on mature sale lines, by the month of the order. The units behind each month's rate are in the table under the chart: a rate on a handful of units moves a lot.">
              {s.monthly && s.monthly.length > 1 ? (
                <>
                <LineChart
                  label="Return rate of this style and of its category, by order month"
                  format={(value) => percent(value, 0)}
                  series={[
                    { name: "Style return rate", color: BLUE[0], points: s.monthly.map((m) => ({ x: monthName(m.month), y: m.purchased_units ? m.requested_units / m.purchased_units : 0 })) },
                    ...(s.category_return_rate !== null
                      ? [{ name: "Category average", color: REFERENCE, dashed: true, points: s.monthly.map((m) => ({ x: monthName(m.month), y: s.category_return_rate as number })) }]
                      : []),
                  ]}
                />
                <div className="tablewrap">
                  <table aria-label="Units by order month">
                    <thead>
                      <tr>
                        <th scope="col">Order month</th>
                        <th scope="col">Requested / purchased units</th>
                        <th scope="col" className="r">Return rate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.monthly.map((m) => (
                        <tr key={m.month}>
                          <th scope="row">{monthName(m.month)}</th>
                          <td className="num">
                            {number(m.requested_units)} / {number(m.purchased_units)}
                          </td>
                          <td className="r">{m.purchased_units ? percent(m.requested_units / m.purchased_units) : "n/a"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </>
              ) : (
                <p className="muted">{s.monthly ? "One month of mature sale lines: no trend to draw." : "Not stored for this run; score the dataset again to see it."}</p>
              )}
          </Fold>
          <Fold title="Evidence and SKUs" note={plural(detail.skus.length, "variant")}>
              {detail.signals.map((signal) => (
                <Row key={signal.code} name={signal.label}>
                  {signal.value === null ? "n/a" : number(signal.value)}
                  {signal.denominator !== null ? ` / ${number(signal.denominator)}` : ""} <span className="muted">{signal.unit.replace(/^units of /, "")}</span>
                </Row>
              ))}
              <div className="tablewrap">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">SKU</th>
                      <th scope="col">Size / colour</th>
                      <th scope="col" className="r">Catalog price</th>
                      <th scope="col">Requested / purchased units</th>
                      <th scope="col">Support</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.skus.map((sku) => (
                      <tr key={sku.sku}>
                        <td className="mono">{sku.sku}</td>
                        <td>
                          {sku.size} / {sku.colour}
                        </td>
                        <td className="r">{rupees(sku.unit_price_inr)}</td>
                        <td className="num">
                          {sku.purchased_units ? <Meter inline value={sku.requested_units / sku.purchased_units} mark={s.raw_return_rate} tone="accent" /> : null}
                          {number(sku.requested_units)} / {number(sku.purchased_units)}
                          <small>{number(sku.mature_sale_lines)} mature sale lines</small>
                        </td>
                        <td>
                          <Badge text={sku.support_status} tone="gray" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
          </Fold>
        </>
      )}
    </div>
  );
}
