import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Customer, PrimarySignal, Run } from "../api";
import { CLEARED_REASON, GATE_HELP, GATE_LABEL, OUTCOME_LABEL, STATE_LABEL, TIER_HELP, TIER_LABEL, caseId, clearedHeavyReturner, earlierDecisionNote, groupByCommunity, hasCase, historyNote, notObserved, rawRate } from "../derive";
import { useWorkspace } from "../App";
import { Badge, Info, Meter, label, number, percent, plural, rupees, useModelDetail } from "./ui";
import "../styles/cases.css";

export const SCORE_HELP =
  "Position of this customer's score among the frozen training scores (0-100). It is not a probability of abuse and not the rank in this batch.";

const TAG_LABELS: Record<string, string> = {
  repeat_claims: "two or more claims",
  linked_claims: "claims matched by a linked account",
  late_returns: "two or more late returns",
  returns_above_expected: "returns well above expected",
  supported_links: "shares identifiers with other accounts",
};
export const tagLabel = (tag: string) => TAG_LABELS[tag] ?? label(tag);
export const TAGS = Object.keys(TAG_LABELS);

const SHARE_UNITS = new Set(["share", "share of claim lines", "share of requested units"]);
/** The value behind a chip, for its help bubble. */
export function signalTooltip(signal: PrimarySignal): string {
  if (signal.value === null) return signal.label;
  const value = SHARE_UNITS.has(signal.unit) ? percent(signal.value, 0) : signal.unit === "score" ? signal.value.toFixed(2) : number(signal.value);
  const of = signal.denominator !== null && !SHARE_UNITS.has(signal.unit) ? ` of ${number(signal.denominator)} ${signal.unit.replace(/^of /, "")}` : "";
  const family = signal.family ? ` / family: ${label(signal.family)}` : " / evidence only, not a model input";
  return `${signal.label}: ${value}${of} / tag ${signal.tag}${family}`;
}

/** The same observations in two or three words, for a queue row; the help bubble has the full phrase and its numbers. */
const SHORT_LABELS: Record<string, string> = {
  repeat_claims: "Repeat claims",
  linked_claims: "Linked claims",
  late_returns: "Late returns",
  returns_above_expected: "Above expected",
  supported_links: "Shared identifiers",
};
export const shortTag = (tag: string) => SHORT_LABELS[tag] ?? tagLabel(tag);

/** How a linked-account group's kind is written on the screens; the API's values are unchanged. */
export const KIND_LABEL: Record<"ring" | "household", string> = { ring: "coordinated group", household: "household" };

/** Help on something that is not a button of its own (a row's chips, a figure, a badge). Like `Info`, the text shows on
 *  hover, on keyboard focus and on a tap; it is also in the page for a screen reader, after what it explains. */
export function Tip({ text, children }: { text: string | string[]; children: ReactNode }) {
  const lines = (Array.isArray(text) ? text : [text]).filter(Boolean);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const show = () => {
    const rect = box.current?.getBoundingClientRect();
    if (rect) setAt({ left: Math.max(8, Math.min(rect.left, window.innerWidth - 352)), top: rect.bottom + 6 });
  };
  const hide = () => setAt(null);
  useEffect(() => {
    if (!at) return;
    window.addEventListener("scroll", hide, true); // the bubble is fixed: it would stay behind as the page moves
    return () => window.removeEventListener("scroll", hide, true);
  }, [at]);
  if (!lines.length) return <>{children}</>;
  return (
    <span ref={box} className="tip" tabIndex={0} onMouseEnter={show} onMouseLeave={hide} onFocus={show} onBlur={hide} onClick={show} onKeyDown={(event) => event.key === "Escape" && hide()}>
      {children}
      <span className="sr-only"> ({lines.join("; ")})</span>
      {at && (
        <span className="info-tip" style={at} aria-hidden="true">
          {lines.map((line) => (
            <span key={line} className="tip-line">
              {line}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}

const ROW_CHIPS = 2;
/** Up to three plain-language chips, in the order the score breakdown ranks their families. The numbers behind them are
 *  one help bubble for the set, reached by hover, focus or tap. */
export function Chips({ signals, short = false }: { signals: PrimarySignal[]; short?: boolean }) {
  if (!signals.length) return <span className="muted">{short ? "none listed" : "none of the listed observations"}</span>;
  // a row of a list shows the first two and counts the rest; the bubble (and a screen reader) has them all
  const shown = short ? signals.slice(0, ROW_CHIPS) : signals;
  return (
    <Tip text={signals.map(signalTooltip)}>
      {shown.map((signal) => (
        <span key={signal.tag} className={`chip family-${signal.family ?? "none"}`}>
          {short ? SHORT_LABELS[signal.tag] ?? signal.label : signal.label}
        </span>
      ))}
      {signals.length > shown.length && (
        <span className="chip more" aria-hidden="true">
          +{signals.length - shown.length}
        </span>
      )}
    </Tip>
  );
}

/** `help` is off where a column heading beside the badge already explains it. */
export function TierBadge({ tier, help = true }: { tier: Customer["tier"]; help?: boolean }) {
  if (!tier) return <span className="muted">not ranked</span>;
  const badge = <Badge text={TIER_LABEL[tier]} className={`tier-${tier}`} />;
  return help ? <Tip text={TIER_HELP}>{badge}</Tip> : badge;
}
export function GateBadge({ gate, help = true }: { gate: Customer["gate_outcome"]; help?: boolean }) {
  if (!gate) return <span className="muted">n/a</span>;
  const badge = <Badge text={GATE_LABEL[gate]} className={`gate-${gate}`} />;
  return help ? <Tip text={GATE_HELP}>{badge}</Tip> : badge;
}
export function workflowNote(customer: Customer): string | null {
  const w = customer.workflow;
  if (w.state === "in_review" || w.state === "escalated") return `opened by ${w.opened_by}`;
  return w.decided_by ? `${w.outcome ? OUTCOME_LABEL[w.outcome] + ", " : ""}by ${w.decided_by}` : null;
}
export function StateBadge({ customer, compact = false }: { customer: Customer; compact?: boolean }) {
  const note = workflowNote(customer);
  const history = historyNote(customer);
  const decided = earlierDecisionNote(customer);
  return (
    <>
      <Badge text={STATE_LABEL[customer.workflow.state]} className={`state-${customer.workflow.state}`} tone="gray" />
      {!compact && note && <small>{note}</small>}
      {!compact && decided && <small className="history decided">{decided}</small>}
      {!compact && history && <small className="history">{history}</small>}
    </>
  );
}

export function reviewBadge(customer: Customer) {
  if (customer.eligibility_status !== "eligible") return <Badge text="insufficient history" tone="gray" />;
  return customer.selected_for_review ? <Badge text="selected for review" tone="amber" /> : <Badge text="not selected" tone="gray" />;
}

/** How long ago a case was opened, in whole days ("today", "1 day", "6 days"); null without a time. */
export function ageOf(at: string | null | undefined, now = Date.now()): string | null {
  if (!at) return null;
  const then = Date.parse(at);
  if (Number.isNaN(then)) return null;
  const days = Math.floor((now - then) / 86_400_000);
  return days <= 0 ? "today" : plural(days, "day");
}

/** Who holds a case that is in review or escalated, and for how long ("Priya · 6 days"); who decided a closed one. */
export function holderNote(customer: Pick<Customer, "workflow">, now = Date.now()): string | null {
  const w = customer.workflow;
  if (w.state === "in_review" || w.state === "escalated") return [w.opened_by, ageOf(w.opened_at, now)].filter(Boolean).join(" · ") || null;
  return w.state === "closed" && w.decided_by ? `by ${w.decided_by}` : null;
}

/** What changed since the previous dataset, where the API serves one: "new" for a customer in this queue that was not in
 *  the previous one, "was #3" for a rank that moved. */
export function changeMarks(customer: Pick<Customer, "previous" | "selected_for_review" | "rank">): string[] {
  const before = customer.previous;
  if (!before) return [];
  const marks: string[] = [];
  if (customer.selected_for_review && !before.selected_for_review) marks.push("new");
  if (before.rank && before.rank !== customer.rank) marks.push(`was #${number(before.rank)}`);
  return marks;
}

/** The next step is advice for a case nobody has started: once a case is in review, escalated or closed it is not shown. */
export const hasAdvice = (customer: Pick<Customer, "workflow" | "gate_outcome">) =>
  !!customer.gate_outcome && customer.workflow.state !== "in_review" && customer.workflow.state !== "escalated" && customer.workflow.state !== "closed";

const SHORT_OUTCOME: Record<NonNullable<Customer["workflow"]["outcome"]>, string> = { cleared: "cleared", confirmed: "confirmed", not_confirmed: "not confirmed" };

/** Row selection for bulk actions: the chosen customers and how to change them. */
export type Selection = { chosen: Set<string>; toggle: (customerId: string) => void; setAll: (customerIds: string[], on: boolean) => void };
type Props = {
  runId: string;
  customers: Customer[];
  fallback: boolean;
  compact?: boolean;
  run?: Run | null;
  grouped?: boolean;
  selection?: Selection;
  showRule?: boolean;
  /** Adds the account's email, phone and region under the customer: the list a customer is looked up in. */
  contact?: boolean;
  /** The Cases page's query string, without the "?", of the list these rows are shown in: every link to a case page carries
   *  it as `from`, so the case page can lead back to this list and on to its next case. */
  from?: string;
};

/** Everything the status cell leaves out, for its help bubble. */
function statusLines(c: Customer, holder: string | null): string[] {
  return [holder, workflowNote(c), earlierDecisionNote(c), historyNote(c), c.latest_disposition ? `latest note: ${label(c.latest_disposition)}` : "no note yet"].filter((line): line is string => !!line);
}

/** The share of mature units a customer buying the same products would be expected to ask to return; null when the API
 *  serves no basket expectation for the customer. Nothing is computed beyond the division of two served numbers. */
export function expectedRate(customer: Pick<Customer, "basket_expectation">): number | null {
  const b = customer.basket_expectation;
  return b && b.purchased_units > 0 ? b.expected_units / b.purchased_units : null;
}

/** The numbers behind the return-rate bar, for its help bubble. */
function rateTooltip(c: Customer): string {
  const s = c.support_counts;
  const b = c.basket_expectation;
  const band = b && b.band_low !== null && b.band_high !== null ? `, normal band ${b.band_low.toFixed(1)} to ${b.band_high.toFixed(1)}` : "";
  return `${s.mature_requested_units} of ${s.mature_purchased_units} units on ${s.mature_sale_lines} mature sale lines${b ? ` / ${b.expected_units.toFixed(1)} units expected for this basket${band}` : " / no expectation for this basket"}`;
}

/** A column heading with its help beside it. The "i" stays on the line of the heading's last word, so a heading that
 *  wraps never leaves it alone on a line. */
function Head({ text, help, className }: { text: string; help?: string; className?: string }) {
  const cut = text.lastIndexOf(" ");
  return (
    <th scope="col" className={className}>
      {cut >= 0 && text.slice(0, cut + 1)}
      <span className="nowrap">
        {text.slice(cut + 1)}
        {help && <Info text={help} />}
      </span>
    </th>
  );
}

/** The case list: one row per case (AM-80), two lines a row at most. The case and its customer are one column: a case is
 *  named by the dataset's date and the customer's own number, and a customer without a case is listed by its ID; under it,
 *  muted, what changed since the previous dataset and, with `contact`, the account's email, phone and region. Status and next step come before
 *  the money, so who holds a case is on screen at 1366 wide. What a row leaves out is in its help bubbles (hover, focus or
 *  tap) and on the case page, which every row opens. The score and the return rate are drawn as bars with their numbers;
 *  the line on the return-rate bar is the rate expected for the customer's basket, shown only where the API serves one.
 *  The return-rate rule's rank is model detail: it shows with `showRule` (a list that compares the two rankings) or when
 *  the reader has switched model detail on, and never under baseline fallback, where the model and the rule are one ranking.
 *  With `grouped`, members of one community sit under their first member so a group reads as one block.
 *  `compact` (a short list inside a band or a card) keeps rank, case, score, level, patterns and return rate, and one more
 *  column: the next step while a listed case still has one, otherwise the status. */
export function CustomerTable({ runId, customers, fallback, compact = false, run = null, grouped = false, selection, showRule = false, contact = false, from }: Props) {
  const [detail] = useModelDetail();
  const cutoff = useWorkspace().runs.find((r) => r.run_id === runId)?.cutoff; // the dataset that names the cases
  const rule = !fallback && !compact && (showRule || detail);
  const selectable = customers.filter((c) => c.selected_for_review).map((c) => c.customer_id);
  const allChosen = !!selection && selectable.length > 0 && selectable.every((id) => selection.chosen.has(id));
  const rows = grouped ? groupByCommunity(customers).flatMap((g) => [{ c: g.lead, member: false }, ...g.members.map((c) => ({ c, member: true }))]) : customers.map((c) => ({ c, member: false }));
  const advice = customers.some(hasAdvice);
  const showGate = !compact || advice;
  const showStatus = !compact || !advice;
  const origin = from === undefined ? "" : `?from=${encodeURIComponent(from)}`;
  const now = Date.now();
  return (
    <div className="tablewrap">
      <table className="dense cases-table">
        <thead>
          <tr>
            {selection && (
              <th scope="col">
                <input type="checkbox" aria-label="Select all listed cases" checked={allChosen} onChange={(e) => selection.setAll(selectable, e.target.checked)} />
              </th>
            )}
            <Head text="Rank" help="Position in this dataset's ranking; 1 is the first case to read. n/a: not ranked, because the customer has fewer than 3 mature sale lines." />
            <Head
              text="Case"
              help={
                'A case is the review of a customer in this dataset: everyone in the review queue, and anyone a reviewer acted on. It is named by the dataset\'s date and the customer\'s own number; a customer without a case is listed by its customer ID. Select it to open the case. Under it, in grey: "insufficient history" for a customer who is not ranked, "cleared heavy returner" for a heavy returner left out of the queue, and, where there is a previous dataset, "new" means the customer was not in that dataset\'s review queue, "was #3" is its rank there.'
              }
            />
            <Head text={fallback ? "Return-rate percentile" : "Score"} help={SCORE_HELP} />
            <Head text="Level" help={TIER_HELP} />
            <Head className="col-patterns" text="Patterns" help="Up to three observations, the one the score leans on most first; a row shows two and counts the rest. Hover, focus or tap a row's patterns for all of them and their numbers." />
            {showStatus && (
              <Head text="Status" help="Where the review stands in this dataset; under it, who holds a case in review or escalated and for how long, and a decision on an earlier dataset. Hover, focus or tap it for who opened or decided it, earlier datasets and the latest note." />
            )}
            {showGate && <Head text="Next step" help={`${GATE_HELP} Shown until somebody starts the review.`} />}
            <Head
              text="Return rate"
              help="Bar: units requested for return on mature sale lines (rejected requests count, withdrawn ones do not) over the units bought on them. Line and second figure: the rate expected for a customer buying the same products, where one is known. Hover, focus or tap a row's rate for the units."
            />
            {!compact && <Head className="amount" text="Refunded (INR)" help="Refunds paid on refunded return lines in this dataset. An asterisk marks an amount partly paid on transaction claims; hover, focus or tap it for the part." />}
            {!compact && <Head text="Linked" help="Accounts in this customer's linked-account group, the customer included, and the kind of group. Select the number to see the group." />}
            {rule && <Head text="Return-rate rule" help="Rank of the same customer when customers are ordered by raw return rate alone" />}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ c, member }) => {
            const rate = rawRate(c);
            const expected = expectedRate(c);
            const cleared = run ? clearedHeavyReturner(c, run) : false;
            const why = c.cleared_reason ? `${CLEARED_REASON[c.cleared_reason]}${c.absent_signals?.length ? ` · ${notObserved(c)}` : ""}` : undefined;
            const to = `/runs/${runId}/customers/${c.customer_id}${origin}`;
            const cased = hasCase(c);
            const marks = changeMarks(c);
            const holder = holderNote(c, now);
            // the second line of the case cell: why a customer stands out of the queue, what changed, how to reach the account
            const under: string[] = [
              ...(!c.rank ? ["insufficient history"] : []),
              ...(cleared ? ["cleared heavy returner"] : []),
              ...marks,
              ...(contact ? [c.contact.email, c.contact.phone, c.contact.region ? label(c.contact.region) : null].filter((part): part is string => !!part) : []),
            ];
            const second = [holder, c.earlier_decision ? `earlier: ${SHORT_OUTCOME[c.earlier_decision.outcome]}` : null].filter(Boolean).join(" · ");
            return (
              <tr key={c.customer_id} className={member ? "member" : undefined}>
                {selection && (
                  <td>
                    {c.selected_for_review && (
                      <input type="checkbox" aria-label={`Select ${caseId(c.customer_id, cutoff)}`} checked={selection.chosen.has(c.customer_id)} onChange={() => selection.toggle(c.customer_id)} />
                    )}
                  </td>
                )}
                <td className="rank">{c.rank ? number(c.rank) : <span className="muted">n/a</span>}</td>
                <td className="case">
                  <Link className="link mono" to={to}>
                    {cased ? caseId(c.customer_id, cutoff) : c.customer_id}
                  </Link>
                  {why && <Info text={`Not selected: ${why}`} />}
                  {under.length > 0 && (
                    <small className="under">
                      {under.map((part, index) => (
                        <span key={index}>
                          {index > 0 && " · "}
                          <span className="nowrap">{part}</span>
                        </span>
                      ))}
                    </small>
                  )}
                </td>
                <td className="num">
                  {c.risk_score === null ? (
                    <span className="muted">n/a</span>
                  ) : (
                    <>
                      <Meter inline width={48} value={c.risk_score / 100} tone={c.selected_for_review ? "flag" : "ink"} />
                      {c.risk_score.toFixed(1)}
                    </>
                  )}
                </td>
                <td>
                  <TierBadge tier={c.tier} help={false} />
                </td>
                <td className="patterns col-patterns">
                  <Chips signals={c.primary_signals} short />
                </td>
                {showStatus && (
                  <td className="status">
                    <Tip text={statusLines(c, holder)}>
                      <Badge text={STATE_LABEL[c.workflow.state]} className={`state-${c.workflow.state}`} tone="gray" />
                      {c.workflow.outcome && (
                        <>
                          {" "}
                          <Badge text={SHORT_OUTCOME[c.workflow.outcome]} tone={c.workflow.outcome === "confirmed" ? "green" : "gray"} />
                        </>
                      )}
                      {second && <small aria-hidden="true">{second}</small>}
                    </Tip>
                  </td>
                )}
                {showGate && <td>{hasAdvice(c) && <GateBadge gate={c.gate_outcome} help={false} />}</td>}
                <td className="num rate">
                  {rate === null ? (
                    <span className="muted">n/a</span>
                  ) : (
                    <Tip text={rateTooltip(c)}>
                      <Meter inline width={48} value={rate} mark={expected} tone="accent" />
                      {percent(rate, 0)}
                      {expected !== null && <small>expected {percent(expected, 0)}</small>}
                    </Tip>
                  )}
                </td>
                {!compact && (
                  <td className="num amount">
                    {c.refunded_inr === null || c.refunded_inr === undefined ? (
                      <span className="muted">n/a</span>
                    ) : c.claim_refunded_inr ? (
                      <Tip text={`${rupees(c.claim_refunded_inr)} of it on transaction claims`}>{number(c.refunded_inr)} *</Tip>
                    ) : (
                      number(c.refunded_inr)
                    )}
                  </td>
                )}
                {!compact && (
                  <td className="linked">
                    {c.community ? (
                      <>
                        <Link to={`/runs/${runId}/customers?view=groups&group=${encodeURIComponent(c.community.id)}`} aria-label={`${plural(c.community.size, "account")}: open linked-account group ${c.community.id}`}>
                          {plural(c.community.size, "account")}
                        </Link>
                        <small className={`kind-${c.community.kind}`}>{KIND_LABEL[c.community.kind]}</small>
                      </>
                    ) : (
                      <span className="muted">none</span>
                    )}
                  </td>
                )}
                {rule && (
                  <td>
                    {c.baseline_rank ? `Rank ${number(c.baseline_rank)}` : "n/a"}
                    {c.baseline_rank ? <span className="muted"> {c.baseline_selected ? "selected by the rule" : "not selected by the rule"}</span> : null}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
