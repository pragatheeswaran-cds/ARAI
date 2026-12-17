// What the case page works out from the customer's own order and return lines. Every rule reads fields the case payload
// carries; none changes a score, a rank or a selection.
import type { Case, Signal } from "../../api";
import { number, percent } from "../../components/ui";

export type Line = Case["timeline"][number];

export const isReturn = (line: Line) => line.event_type !== "purchase";
/** A request the customer withdrew is listed and never counted, as in the evidence. */
export const counted = (line: Line) => isReturn(line) && line.line_status !== "withdrawn";

// ---------------------------------------------------------------- what a return line carries
/** The server's own line for a late return (features.py, LATE_FROM): an item return requested in the last quarter of its window. */
export const LATE_FROM = 0.75;

/** Something a single return line shows. An observation is about the line; only a customer is ever "flagged". */
export type Observation = "linked" | "claim" | "after" | "late";
export const OBSERVATION_LABEL: Record<Observation, string> = {
  linked: "Claim matched by a linked account",
  claim: "Claim, no item back",
  after: "After the window closed",
  late: "Late in the return window",
};
/** The customer-level pattern (one of `Customer.evidence_tags`, set by the run) each observation belongs to. A request made
 *  after the window closed belongs to none: the run's late-returns pattern counts only requests still inside the window. */
export const OBSERVATION_TAG: Record<Observation, string | null> = { linked: "linked_claims", claim: "repeat_claims", late: "late_returns", after: null };
export const OBSERVATION_HELP =
  "An observation is something one return line shows; it is not a finding. Four are noted. Claim, no item back: a transaction claim, so nothing comes back to inspect. Claim matched by a linked account: a linked account claimed on the same style within 7 days. Late in the return window: an item return requested in the last quarter of its window, inside policy. After the window closed: requested after the last day of the line's window. A chip is orange only when the run found the matching pattern for this customer: two or more transaction claims, claims matched by a linked account, two or more late returns. Otherwise it is grey: a single observation. A request after the window closed is always grey, because no pattern of the run counts it. A request the customer withdrew is never counted.";

const isClaim = (line: Line) => line.event_type === "transaction_claim" || line.reason_group === "transaction_claim";

/** The observations one return line carries. Empty for a purchase and for a withdrawn request. */
export function lineObservations(line: Line): Observation[] {
  if (!counted(line)) return [];
  const seen: Observation[] = [];
  if (line.linked_claim) seen.push("linked");
  if (isClaim(line)) seen.push("claim");
  if (line.day_in_window !== null && line.window_days) {
    if (line.day_in_window > line.window_days) seen.push("after");
    else if (!isClaim(line) && line.day_in_window >= LATE_FROM * line.window_days) seen.push("late");
  }
  return seen;
}

type Tagged = { evidence_tags?: string[] | null };
/** Whether the pattern an observation belongs to holds for this customer, which is what makes its chip orange. */
export function patternHolds(customer: Tagged, observation: Observation): boolean {
  const tag = OBSERVATION_TAG[observation];
  return tag !== null && (customer.evidence_tags ?? []).includes(tag);
}

/** Whether the payload says enough about its return lines to tell them apart (a run scored before contract 1.4.0 carries no line facts). */
export function canTellLines(lines: Line[]): boolean {
  return lines.filter(isReturn).some((line) => isClaim(line) || line.linked_claim !== null || line.day_in_window !== null);
}

/** The refund paid on a return line: its amount when the line's status is refunded, as the run's own refund totals count it. */
export const refundOf = (line: Line) => (isReturn(line) && line.line_status === "refunded" ? line.amount_inr ?? 0 : 0);

export type LineTotals = { lines: number; toCheck: number; inPattern: number; refunded: number; refundedToCheck: number };
/** Counted return lines and the refunds paid on them: all, those that carry an observation, and those whose observation
 *  belongs to a pattern the run found for this customer. Lines and money, never SKUs. */
export function lineTotals(lines: Line[], customer: Tagged): LineTotals {
  const totals: LineTotals = { lines: 0, toCheck: 0, inPattern: 0, refunded: 0, refundedToCheck: 0 };
  for (const line of lines) {
    if (!counted(line)) continue;
    const seen = lineObservations(line);
    totals.lines += 1;
    totals.refunded += refundOf(line);
    if (!seen.length) continue;
    totals.toCheck += 1;
    totals.refundedToCheck += refundOf(line);
    if (seen.some((o) => patternHolds(customer, o))) totals.inPattern += 1;
  }
  return totals;
}

export type SkuGroup = { sku: string; style_id: string | null; size: string | null; lines: number; toCheck: number; observations: Observation[] };
/** The SKUs with a counted return line, as a breakdown of the lines: those with lines to check (most such lines first)
 *  and those with nothing noted. */
export function skuGroups(lines: Line[]): { toCheck: SkuGroup[]; nothing: SkuGroup[] } {
  const groups = new Map<string, SkuGroup>();
  for (const line of lines) {
    if (!counted(line) || !line.sku) continue;
    const group = groups.get(line.sku) ?? { sku: line.sku, style_id: line.style_id, size: line.size, lines: 0, toCheck: 0, observations: [] };
    const seen = lineObservations(line);
    group.lines += 1;
    if (seen.length) group.toCheck += 1;
    for (const o of seen) if (!group.observations.includes(o)) group.observations.push(o);
    groups.set(line.sku, group);
  }
  const all = [...groups.values()].sort((a, b) => b.toCheck - a.toCheck || b.lines - a.lines || a.sku.localeCompare(b.sku));
  return { toCheck: all.filter((g) => g.toCheck > 0), nothing: all.filter((g) => g.toCheck === 0) };
}

/** Whether a line was observed after the previous dataset's cutoff, so it is new since then. */
export function isNewSince(line: Line, cutoff: string | null | undefined): boolean {
  if (!cutoff) return false;
  const at = new Date(line.observed_at).getTime();
  const edge = new Date(cutoff).getTime();
  return !Number.isNaN(at) && !Number.isNaN(edge) && at > edge;
}

// ---------------------------------------------------------------- counts for the charts
/** Order lines and return requests by calendar month, every month between the first and the last present. */
export function monthly(lines: Line[]): { month: string; orders: number; returns: number }[] {
  const counts = new Map<string, { orders: number; returns: number }>();
  for (const line of lines) {
    if (isReturn(line) && !counted(line)) continue;
    const month = line.observed_at.slice(0, 7);
    const entry = counts.get(month) ?? { orders: 0, returns: 0 };
    if (isReturn(line)) entry.returns += 1;
    else entry.orders += 1;
    counts.set(month, entry);
  }
  const months = [...counts.keys()].sort();
  if (!months.length) return [];
  const out = [];
  const [endYear, endMonth] = months[months.length - 1].split("-").map(Number);
  let [year, month] = months[0].split("-").map(Number);
  while (year < endYear || (year === endYear && month <= endMonth)) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    out.push({ month: key, ...(counts.get(key) ?? { orders: 0, returns: 0 }) });
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return out;
}

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-08" as "Aug 26". */
export const monthName = (key: string) => `${MONTH[Number(key.slice(5, 7)) - 1] ?? key} ${key.slice(2, 4)}`;

export const WINDOW_CELLS = 20;
/** Counted return requests by where in their own return window they were made: twenty equal parts of the window, and
 *  the requests made after it closed. Windows differ by line, so the position is a share of the window, not a day. */
export function windowCells(lines: Line[]): { cells: number[]; after: number; timed: number; meanDay: number | null } {
  const cells = Array.from({ length: WINDOW_CELLS }, () => 0);
  let after = 0;
  let timed = 0;
  let days = 0;
  for (const line of lines) {
    if (!counted(line) || line.day_in_window === null || !line.window_days) continue;
    timed += 1;
    days += line.day_in_window;
    const at = line.day_in_window / line.window_days;
    if (at > 1) after += 1;
    else cells[Math.min(WINDOW_CELLS - 1, Math.max(0, Math.ceil(at * WINDOW_CELLS) - 1))] += 1;
  }
  return { cells, after, timed, meanDay: timed ? days / timed : null };
}

/** Most frequent first. */
export function countBy<T>(items: T[], key: (item: T) => string | null | undefined): [string, number][] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const name = key(item);
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].sort((x, y) => y[1] - x[1]);
}

// ---------------------------------------------------------------- signals as text and as a share
const SHARES = new Set(["share", "share of requested units", "share of claim lines", "share of window", "share of item-return lines"]);
type Measured = Pick<Signal, "value" | "denominator" | "unit">;
const whole = (value: number) => number(value, Number.isInteger(value) ? 0 : 1);
/** "1 account", "3 accounts": the unit's own noun in the right number. */
const counted_as = (value: number, noun: string) => `${whole(value)} ${value === 1 ? noun.replace(/s$/, "") : noun}`;

/** A signal with its base: "2 of 3 claim lines" where the payload carries the denominator, a percentage only where it does not. */
export function signalValue(signal: Measured): string {
  if (signal.value === null) return "not available";
  if (SHARES.has(signal.unit)) {
    const base = signal.unit.replace(/^share( of )?/, "");
    if (!signal.denominator || !base || base === "window") return percent(signal.value);
    const part = signal.value * signal.denominator;
    // the share was served rounded to four places, so the count behind it is the nearest whole number
    const exact = Math.abs(part - Math.round(part)) <= Math.max(0.01, signal.denominator * 0.0001);
    return exact ? `${number(Math.round(part))} of ${number(signal.denominator)} ${base}` : `${percent(signal.value)} of ${number(signal.denominator)} ${base}`;
  }
  if (signal.unit === "score") return signal.value.toFixed(2);
  if (signal.denominator === null) return counted_as(signal.value, signal.unit);
  return `${whole(signal.value)} of ${number(signal.denominator)} ${signal.unit.replace(/^(units )?of /, "")}`;
}
/** The signal as a share from 0 to 1 for a meter; null when it is a plain count with nothing to be a share of. */
export function signalShare(signal: Measured): number | null {
  if (signal.value === null) return null;
  if (SHARES.has(signal.unit)) return signal.value;
  return signal.denominator ? signal.value / signal.denominator : null;
}
export const signalOf = (data: Case, code: string) => data.signals.find((s) => s.code === code) ?? null;
export const valueOf = (data: Case, code: string) => signalOf(data, code)?.value ?? null;

// ---------------------------------------------------------------- returned against expected, in one phrase for both tabs
type Basket = NonNullable<Case["customer"]["basket_expectation"]>;
/** Requested over expected units; null when nothing was expected. */
export const expectedRatio = (b: Basket) => (b.expected_units > 0 ? b.actual_units / b.expected_units : null);
/** "9 units vs 2.9 expected (3.1x), usual range up to 5.8": the same figures the Returns tab draws. */
export function expectedPhrase(b: Basket): string {
  const ratio = expectedRatio(b);
  return `${number(b.actual_units)} ${b.actual_units === 1 ? "unit" : "units"} vs ${b.expected_units.toFixed(1)} expected${ratio !== null ? ` (${ratio.toFixed(1)}\u00d7)` : ""}${b.band_high !== null ? `, usual range up to ${b.band_high.toFixed(1)}` : ""}`;
}

/** The return window all the customer's timed, counted requests share, in days; null when their windows differ or none is timed. */
export function commonWindow(lines: Line[]): number | null {
  const windows = new Set(lines.filter((line) => counted(line) && line.day_in_window !== null && line.window_days).map((line) => line.window_days as number));
  return windows.size === 1 ? [...windows][0] : null;
}
