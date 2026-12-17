import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Case, type Customer, type Me } from "../api";
import { CustomerCase } from "./CustomerCase";
import { lineObservations, lineTotals, patternHolds, signalValue, skuGroups, windowCells, type Line } from "./case/lines";

// who is signed in and which run is shown come from the app shell; the page is tested without it
const session = vi.hoisted(() => ({ permissions: ["read", "export", "review"] as string[] }));
vi.mock("../App", () => ({
  useWorkspace: () => ({
    health: null, runs: [], dataset: null, experiment: null, fallback: false, reload: () => {}, reloading: false, choose: () => {},
    run: { run_id: "run-1", model_id: "m-1", world_id: "W5401", cutoff: "2026-09-09T18:29:59Z", eligible_count: 9000, mean_return_rate: 0.21, heavy_returner_cutoff: 0.5, threshold_score: 96 },
  }),
  useSession: () => ({
    me: { user_id: "usr-1", display_name: "Ravi", roles: ["reviewer"] } as Me,
    can: (permission: string) => session.permissions.includes(permission),
    signOut: () => {},
  }),
}));

const signal = (code: string, value: number, unit: string, denominator: number | null = null) => ({ code, label: "label of " + code, value, unit, denominator, source_refs: [] });
const customer = (over: Record<string, unknown> = {}) =>
  ({
    customer_id: "W5401-C08645", eligibility_status: "eligible", selected_for_review: true, cleared_reason: null, absent_signals: [], risk_score: 98.4, tier: "HIGH", rank: 12,
    gate_outcome: "HOLD", evidence_tags: ["late_returns"], refunded_inr: 18250, claim_refunded_inr: 2400, contact: { region: "south", email: null, phone: null }, community: null, previous: null, earlier_decision: null,
    primary_signals: [{ tag: "late_returns", label: "Two or more late returns", family: "timing", value: 3, denominator: 12, unit: "of item-return lines" }],
    workflow: { state: "in_review", opened_by: "Ravi", opened_by_user_id: "usr-1", opened_at: "2026-09-10T05:00:00Z", decided_by: null, decided_at: null, outcome: null },
    basket_expectation: { actual_units: 33, purchased_units: 56, expected_units: 10.9, band_low: 4.9, band_high: 16.8, z: 4.2 },
    support_counts: { mature_sale_lines: 40, mature_requested_units: 33, mature_purchased_units: 56 },
    ...over,
  }) as unknown as Customer;

const line = (over: Partial<Line>): Line => ({
  source_ref: "ref-" + Math.random(), event_type: "return_request", observed_at: "2026-08-03T10:00:00+05:30", description: "", amount_inr: 1200, style_id: "BB-JKT-02",
  sku: "BB-JKT-02-M", order_id: "O-1", order_line_no: 1, quantity: 1, size: "M", reason_code: "changed_mind", reason_group: "discretionary", day_in_window: 5, window_days: 30,
  line_status: "refunded", item_received: true, linked_claim: false, ...over,
});
const timeline: Line[] = [
  line({ source_ref: "p1", event_type: "purchase", observed_at: "2026-07-20", reason_code: null, reason_group: null, day_in_window: null, item_received: null, linked_claim: null, line_status: "delivered" }),
  line({ source_ref: "p2", event_type: "purchase", observed_at: "2026-08-01", sku: "BD-JNS-01-32", style_id: "BD-JNS-01", reason_code: null, reason_group: null, day_in_window: null, item_received: null, linked_claim: null, line_status: "delivered" }),
  line({ source_ref: "r1", sku: "BD-JNS-01-32", style_id: "BD-JNS-01", day_in_window: 5 }),                                   // an ordinary return
  line({ source_ref: "r2", sku: "BB-JKT-02-M", day_in_window: 27 }),                                                         // late: day 27 of 30
  line({ source_ref: "r3", sku: "BB-JKT-02-L", event_type: "transaction_claim", reason_code: "empty_package", reason_group: "transaction_claim", item_received: null, linked_claim: true, day_in_window: 2 }),
  line({ source_ref: "r4", sku: "BB-JKT-02-S", day_in_window: 29, line_status: "withdrawn" }),                                // withdrawn: listed, never counted
  line({ source_ref: "r5", sku: "BD-JNS-01-34", style_id: "BD-JNS-01", day_in_window: 34, observed_at: "2026-08-20T10:00:00+05:30" }), // after the window closed
];

const fixture = (over: Record<string, unknown> = {}) =>
  ({
    world_id: "W5401", run_id: "run-1", dataset_id: "ds-1", model_id: "m-1", cutoff: "2026-09-09T18:29:59Z", customer: customer(), score_breakdown: null, rules_fired: [],
    signals: [signal("raw_return_rate", 0.59, "share"), signal("expected_return_rate", 0.19, "share"), signal("median_return_day", 9, "days"),
      signal("median_window_ratio", 0.267, "share of window"), signal("damage_reason_share", 0.171, "share of requested units"), signal("late_return_lines", 3, "of item-return lines", 12)],
    styles: [{ style_id: "BB-JKT-02", name: "Brand B Jacket", category: "jacket", state: "targeting" }, { style_id: "BD-JNS-01", name: "Brand D Jeans", category: "jeans", state: "no_elevated_signal" }],
    wardrobing: { status: "no_elevated_signal", indicator_score: 10, signals: [], limitation: "An indicator cannot establish intent." },
    timeline, community: null, neighbors: [], reviews: [], history: [],
    memo: { status: "not_selected", reason: null, attempts: 0, model: null, generated_at: null },
    ...over,
  }) as unknown as Case;

const breakdown = {
  method: "family_at_typical_values", typical_from: "training", threshold_raw_score: 0.5,
  families: [
    { family: "timing", label: "Return timing", feature_count: 9, raw_score_without: 0.2, score_without: 89.2, delta_points: -9.2, in_queue_without: false, tier_without: "LOW" },
    { family: "volume", label: "Volume", feature_count: 6, raw_score_without: 0.7, score_without: 99.1, delta_points: 0.7, in_queue_without: true, tier_without: "HIGH" },
  ],
};
const community = {
  id: "G-7", kind: "ring", method: "components", size: 3, selected_count: 2, requested_units: 60, purchased_units: 100, coordinated_claim_matches: 2,
  members: [
    { customer_id: "W5401-C08645", risk_score: 98.4, rank: 12, selected_for_review: true, eligibility_status: "eligible", mature_requested_units: 33, mature_purchased_units: 56, evidence_tags: [] },
    { customer_id: "W5401-C00077", risk_score: 97.0, rank: 30, selected_for_review: true, eligibility_status: "eligible", mature_requested_units: 20, mature_purchased_units: 30, evidence_tags: [] },
    { customer_id: "W5401-C00078", risk_score: 40.5, rank: 4000, selected_for_review: false, eligibility_status: "eligible", mature_requested_units: 7, mature_purchased_units: 14, evidence_tags: [] },
  ],
  edges: [
    { a: "W5401-C00077", b: "W5401-C08645", types: ["address", "payment"], coordinated_claim_matches: 2 },
    { a: "W5401-C00077", b: "W5401-C00078", types: ["address", "device"], coordinated_claim_matches: 0 },
  ],
};
const noWorkflow = { opened_by: null, opened_by_user_id: null, opened_at: null, decided_by: null, decided_at: null, outcome: null };

const show = async (data: Case, at = "/runs/run-1/customers/W5401-C08645", open: Customer[] = []) => {
  vi.spyOn(api, "customerCase").mockResolvedValue(data);
  vi.spyOn(api, "scoreDistribution").mockRejectedValue(new Error("not needed"));
  vi.spyOn(api, "customers").mockResolvedValue({ items: open, next_cursor: null });
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/runs/:runId/customers/:customerId" element={<CustomerCase />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole("tablist");
};

afterEach(() => {
  vi.restoreAllMocks();
  session.permissions = ["read", "export", "review"];
});

describe("Investigation details", () => {
  it("names the case in its head, draws its progress and opens on the evidence", async () => {
    await show(fixture());
    expect(screen.getByRole("heading", { level: 1, name: "CASE-260909-08645" })).toBeInTheDocument();
    expect(screen.getByText(/Customer W5401-C08645/)).toHaveTextContent(/south \/ Data as of 09 Sept? 2026/);
    expect(screen.getByRole("img", { name: "Case progress: In Review" })).toHaveTextContent("Not startedIn ReviewEscalatedClosed");
    expect(screen.getByText("opened by Ravi")).toBeInTheDocument();
    expect(screen.queryByText(/You opened this case/)).not.toBeInTheDocument(); // the steps and the caption already say it
    expect(screen.getByRole("button", { name: /it is not a finding of misconduct/ })).toBeInTheDocument(); // behind the title's "i"
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Evidence", "Linked accounts", "History", "Notes0", "Returns5"]);
    expect(screen.getByRole("tab", { name: "Evidence" })).toHaveAttribute("aria-selected", "true");
    for (const title of ["What drives the score", "Observed patterns", "Return lines to check", "Investigation memo"]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    for (const title of document.querySelectorAll(".case-page .panel-head h2")) expect(title.tagName).toBe("H2");
  });

  it("keeps the wardrobing indicator as one row of the observed patterns until one of its signals fires", async () => {
    await show(fixture());
    expect(screen.queryByRole("heading", { name: "Wardrobing indicator" })).not.toBeInTheDocument(); // no tall card for one figure
    const patterns = within(screen.getByRole("heading", { name: "Observed patterns" }).closest("section")!);
    expect(patterns.getByText("Wardrobing indicator").closest(".pair")).toHaveTextContent("10 / 100 · no elevated signal");
    expect(patterns.getByRole("button", { name: /An indicator cannot establish intent\.$/ })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Investigation memo" }).closest(".grid")).toBeNull(); // the memo has the row to itself
  });

  it("gives the wardrobing indicator its own panel beside the memo when a signal fired", async () => {
    const wardrobing = { status: "elevated", indicator_score: 70, signals: [signal("worn_return_share", 0.5, "share")], limitation: "An indicator cannot establish intent." };
    await show(fixture({ wardrobing }));
    const panel = screen.getByRole("heading", { name: "Wardrobing indicator" }).closest("section")!;
    expect(within(panel).getByText("label of worn_return_share")).toBeInTheDocument();
    expect(panel.parentElement).toBe(screen.getByRole("heading", { name: "Investigation memo" }).closest("section")!.parentElement);
    const patterns = within(screen.getByRole("heading", { name: "Observed patterns" }).closest("section")!);
    expect(patterns.queryByText("Wardrobing indicator")).not.toBeInTheDocument(); // one home
  });

  it("draws a passed step as passed and only the current one as current", async () => {
    await show(fixture());
    const steps = screen.getByRole("img", { name: "Case progress: In Review" });
    expect(steps.closest(".case-bar")).not.toBeNull(); // the passed step's quieter look is scoped to the head (case.css)
    expect([...steps.children].map((step) => step.className)).toEqual(["done", "now", "", ""]);
  });

  it("colours the progress green for a confirmed outcome, and repeats nothing under the head", async () => {
    const workflow = { state: "closed", opened_by: "Ravi", opened_by_user_id: "usr-1", opened_at: "2026-09-10T05:00:00Z", decided_by: "Meera", decided_at: "2026-09-11T05:00:00Z", outcome: "confirmed" };
    await show(fixture({ customer: customer({ workflow }) }));
    expect(screen.getByRole("img", { name: "Case progress: Closed: confirmed" })).toHaveClass("closed");
    expect(screen.getByText("confirmed after escalation, by Meera")).toBeInTheDocument();
    expect(document.querySelector(".callout")).toBeNull();
  });

  it("keeps the customer's headline figures above every tab, each opening the tab that explains it", async () => {
    await show(fixture());
    const strip = within(screen.getByRole("region", { name: "Customer at a glance" }));
    const score = strip.getByRole("button", { name: /^Risk score 98\.4 of 100, High, rank 12 of 9,000/ });
    expect(score).toHaveTextContent("98.4 / 100");
    expect(score).toHaveTextContent("rank 12 · queue from 96.0");
    expect(score.getAttribute("aria-label")).toMatch(/the line on the bar, a score of 96\.0 in this dataset/);
    expect(score.getAttribute("aria-label")).toMatch(/The level follows the rank, not the score alone/);
    expect(strip.getByRole("button", { name: /^Return rate 59%, expected 19%/ })).toHaveTextContent("line: expected 19%");
    expect(strip.getByRole("button", { name: /^Returned 33 of 56 units/ })).toBeInTheDocument();
    const refunded = strip.getByRole("button", { name: /^Refunded INR 18,250, INR 2,400 of it on claims/ });
    expect(refunded).toHaveTextContent("on claims: INR 2,400 (13%)");
    expect(refunded.querySelector(".meter-fill")).not.toHaveClass("flag"); // a neutral amount, not a flag
    // five tiles, each with one line of note
    const tiles = [...document.querySelectorAll(".case-strip .tile")];
    expect(tiles.length).toBe(5);
    for (const tile of tiles) expect(tile.querySelectorAll(".tile-note").length).toBe(1);
    expect(tiles.map((tile) => tile.querySelector(".tile-note")!.textContent)).toEqual([
      "rank 12 · queue from 96.0", "line: expected 19%", "on mature sale lines", "on claims: INR 2,400 (13%)", "no shared identifiers",
    ]);
    await userEvent.click(strip.getByRole("button", { name: /^Linked accounts: none/ }));
    expect(screen.getByRole("tab", { name: "Linked accounts" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("No account shares two identifier types with this customer.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Customer at a glance" })).toBeInTheDocument(); // still there on another tab
    await userEvent.click(strip.getByRole("button", { name: /^Return rate/ }));
    expect(screen.getByRole("tab", { name: /^Returns/ })).toHaveAttribute("aria-selected", "true");
  });

  it("lists the analyst rules under model detail only", async () => {
    const rules_fired = [{ rule_id: "late_half", label: "Half of item returns are late", fired: true }];
    window.localStorage.removeItem("arai.modelDetail");
    const data = fixture({ score_breakdown: breakdown, rules_fired });
    await show(data);
    expect(screen.queryByText("Analyst rules that would have fired")).not.toBeInTheDocument();
    expect(screen.queryByText("Half of item returns are late")).not.toBeInTheDocument();
    cleanup();
    window.localStorage.setItem("arai.modelDetail", "1");
    try {
      await show(data);
      const drivers = within(screen.getByRole("heading", { name: "What drives the score" }).closest("section")!);
      expect(drivers.getByText("Half of item returns are late").closest("li")).toHaveTextContent("fired");
    } finally {
      window.localStorage.removeItem("arai.modelDetail");
    }
  });

  it("draws what the score leans on, the patterns that hold with their base, the other measures behind a closed disclosure, and the suggested next step", async () => {
    await show(fixture({ score_breakdown: breakdown, rules_fired: [{ rule_id: "late_half", label: "Half of item returns are late", fired: true }] }));
    const drivers = within(screen.getByRole("heading", { name: "What drives the score" }).closest("section")!);
    expect(drivers.getByText("Return timing").closest("div")).toHaveTextContent("score 89.2 without it");
    expect(drivers.getByText("leaves the queue without it")).toBeInTheDocument();
    expect(drivers.getByText("Volume").closest("div")).toHaveTextContent("score 99.1 without it");
    const patterns = within(screen.getByRole("heading", { name: "Observed patterns" }).closest("section")!);
    expect(patterns.getByText("Two or more late returns").closest(".pair")).toHaveTextContent("3 of 12 item-return lines");
    expect(patterns.queryByText("label of late_return_lines")).not.toBeInTheDocument(); // the same figure is not drawn twice
    expect(patterns.getByText("label of median_window_ratio").closest(".pair")).toHaveTextContent("day 9 of 30");
    expect(patterns.getByText("label of damage_reason_share").closest(".pair")).toHaveTextContent("17.1%");
    // the pattern that holds is on show; the neutral measures wait behind "Other measures"
    const more = patterns.getByText("Other measures (2)").closest("details")!;
    expect(more.open).toBe(false);
    expect(patterns.getByText("Two or more late returns").closest("details")).toBeNull();
    for (const name of ["label of median_window_ratio", "label of damage_reason_share"]) expect(patterns.getByText(name).closest("details")).toBe(more);
    const memo = within(screen.getByRole("heading", { name: "Investigation memo" }).closest("section")!);
    expect(memo.getByText("Hold")).toBeInTheDocument();
  });

  it("says a share with its base, and returns above expected in units, with no empty bar", async () => {
    expect(signalValue({ value: 0.6667, denominator: 3, unit: "share of claim lines" })).toBe("2 of 3 claim lines");
    expect(signalValue({ value: 1, denominator: null, unit: "accounts" })).toBe("1 account");
    const above = { tag: "returns_above_expected", label: "Returns well above basket expectation", family: "expected_vs_actual", value: 4.2, denominator: null, unit: "score" };
    await show(fixture({ customer: customer({ primary_signals: [above] }) }));
    const row = screen.getByText("Returns well above basket expectation").closest(".pair")!;
    expect(row).toHaveTextContent("33 units vs 10.9 expected (3.0×), usual range up to 16.8");
    expect(row.parentElement!.querySelector(":scope > .meter")).toBeNull();
  });

  it("counts return lines and money, not SKUs, and draws an observation orange only where the customer's pattern holds", async () => {
    await show(fixture());
    const panel = within(screen.getByRole("heading", { name: "Return lines to check" }).closest("section")!);
    expect(panel.getByText("3 of 4 return lines carry an observation").parentElement).toHaveTextContent("INR 3,600 of INR 4,800 refunded");
    expect(panel.getByText("Late in the return window")).toHaveClass("flag");            // the run found "two or more late returns"
    expect(panel.getByText("Claim, no item back")).not.toHaveClass("flag");               // one claim: a single observation, grey
    expect(panel.getByText("Claim matched by a linked account")).not.toHaveClass("flag");
    expect(panel.getByText("After the window closed")).not.toHaveClass("flag");
    expect(panel.getByText("BD-JNS-01-32")).toHaveClass("chip");          // nothing noted: a compact chip
    const sku = panel.getByText("BB-JKT-02-L").closest("li")!;             // one line per SKU: the chips are the row's own children
    expect([...sku.children].map((child) => child.textContent)).toEqual(["BB-JKT-02-L", "Brand B Jacket", "Claim matched by a linked account", "Claim, no item back", "1 of 1 line"]);
    expect(panel.queryByText("BB-JKT-02-S")).not.toBeInTheDocument();      // its only request was withdrawn
    expect(panel.queryByText(/flagged|normal/i)).not.toBeInTheDocument();
    await userEvent.click(panel.getByRole("button", { name: "See the lines to check" }));
    const lines = within(screen.getByRole("heading", { name: "Return lines" }).closest("section")!);
    expect(lines.getByRole("button", { name: "To check 3" })).toHaveAttribute("aria-pressed", "true");
    expect(lines.getAllByRole("row")).toHaveLength(4);
    await userEvent.click(lines.getByRole("button", { name: "All 5" }));
    expect(lines.getAllByRole("row")).toHaveLength(6);
    expect(lines.getByRole("columnheader", { name: "Observation" })).toBeInTheDocument();
    expect(lines.getByRole("columnheader", { name: "Status" })).toBeInTheDocument();
    expect(lines.getByText("not counted")).toBeInTheDocument();
    expect(lines.getByText("nothing noted")).toBeInTheDocument();
  });

  it("still reads the old address of the lines filter", async () => {
    await show(fixture(), "/runs/run-1/customers/W5401-C08645?tab=returns&lines=flagged");
    expect(screen.getByRole("button", { name: "To check 3" })).toHaveAttribute("aria-pressed", "true");
  });

  it("notes a late return, a claim and a request after the window closed, and never a withdrawn request", () => {
    expect(lineObservations(line({ day_in_window: 22, window_days: 30 }))).toEqual([]);
    expect(lineObservations(line({ day_in_window: 23, window_days: 30 }))).toEqual(["late"]);
    expect(lineObservations(line({ day_in_window: 30, window_days: 30 }))).toEqual(["late"]);
    expect(lineObservations(line({ day_in_window: 31, window_days: 30 }))).toEqual(["after"]);
    expect(lineObservations(line({ event_type: "transaction_claim", day_in_window: 29 }))).toEqual(["claim"]);
    expect(lineObservations(line({ event_type: "transaction_claim", linked_claim: true, day_in_window: 40 }))).toEqual(["linked", "claim", "after"]);
    expect(lineObservations(line({ event_type: "transaction_claim", linked_claim: true, line_status: "withdrawn" }))).toEqual([]);
    expect(patternHolds({ evidence_tags: ["late_returns"] }, "late")).toBe(true);
    expect(patternHolds({ evidence_tags: ["late_returns"] }, "claim")).toBe(false);
    expect(patternHolds({ evidence_tags: ["repeat_claims", "linked_claims", "late_returns"] }, "after")).toBe(false); // no pattern of the run counts it
    expect(lineTotals(timeline, { evidence_tags: ["late_returns"] })).toEqual({ lines: 4, toCheck: 3, inPattern: 1, refunded: 4800, refundedToCheck: 3600 });
    expect(skuGroups(timeline).toCheck.map((g) => g.sku)).toEqual(["BB-JKT-02-L", "BB-JKT-02-M", "BD-JNS-01-34"]);
    expect(skuGroups(timeline).nothing.map((g) => g.sku)).toEqual(["BD-JNS-01-32"]);
    expect(windowCells(timeline)).toMatchObject({ timed: 4, after: 1 });
  });

  it("shows the returns against expected, the charts, the styles and every line", async () => {
    await show(fixture(), "/runs/run-1/customers/W5401-C08645?tab=returns");
    const expected = within(screen.getByRole("heading", { name: "Returned against expected" }).closest("section")!);
    expect(expected.getByText(/3\.0× expected/).parentElement).toHaveTextContent("above the usual range");
    expect(expected.getByRole("img", { name: "Requested 33 units against 10.9 expected, usual range 4.9 - 16.8" })).toBeInTheDocument();
    expect(expected.getByText("Usual range").closest("span")).toHaveTextContent("4.9 - 16.8");
    expect(expected.getByText("Mean of ranked customers").closest(".pair")).toHaveTextContent("21%");
    expect(expected.getByText("Heavy-returner line").closest(".pair")).toHaveTextContent("50%");
    const months = within(screen.getByRole("heading", { name: "Orders and returns by month" }).closest("section")!);
    expect(months.getByText(/^Return request lines/)).toHaveTextContent("Return request lines 4 (200% of order lines, counted by line)");
    expect(months.getByRole("list", { name: "Order lines and return request lines by month" })).toHaveTextContent("Aug 26: 1 order line, 4 return request lines");
    expect(screen.getByRole("img", { name: "4 timed return requests: 1 in the last quarter of the window, 1 after it closed" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Return requests by reason code: changed mind 3, empty package 1/ })).toBeInTheDocument();
    const styles = within(screen.getByRole("heading", { name: "Styles returned or claimed on" }).closest("section")!);
    expect(styles.getByRole("link", { name: "Brand B Jacket" })).toHaveAttribute("href", "/runs/run-1/styles/BB-JKT-02");
    expect(styles.getByText("Customer-driven")).toHaveClass("gray"); // a reading of the product, not a flag
    expect(styles.getByText("Normal")).toBeInTheDocument();
    expect(styles.getAllByText("jacket")[0].closest(".pair")).toHaveTextContent("2 of 4 requests");
    expect(screen.getByRole("heading", { name: "Order lines" })).toBeInTheDocument();
  });

  it("marks the return lines that are new since the previous dataset, with their total", async () => {
    const previous = { cutoff: "2026-08-09T18:29:59Z", run_id: "run-0", present: true, rank: 400, risk_score: 86.5, selected_for_review: false, workflow_state: null };
    await show(fixture({ customer: customer({ previous }) }), "/runs/run-1/customers/W5401-C08645?tab=returns");
    const lines = within(screen.getByRole("heading", { name: "Return lines" }).closest("section")!);
    expect(lines.getByText(/1 new line since the 09 Aug 2026 dataset · INR 1,200 refunded/)).toBeInTheDocument();
    expect(lines.getAllByText("new")).toHaveLength(1);
  });

  it("says so when a customer returned within the usual range, and when there is nothing to expect yet", async () => {
    await show(fixture({ customer: customer({ basket_expectation: { actual_units: 9, purchased_units: 56, expected_units: 10.9, band_low: 4.9, band_high: 16.8, z: -0.3 } }) }),
      "/runs/run-1/customers/W5401-C08645?tab=returns");
    expect(screen.getByText(/0\.8× expected/).parentElement).toHaveTextContent("within the usual range");
  });

  it("draws the linked group as a graph whose nodes open the other accounts, and lists what they share", async () => {
    await show(fixture({ community, customer: customer({ community: { id: "G-7", kind: "ring", size: 3 } }) }), "/runs/run-1/customers/W5401-C08645?tab=linked");
    expect(screen.getByRole("link", { name: "Open W5401-C00077, score 97.0, in the review queue" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C00077");
    expect(screen.getByRole("img", { name: /^This customer: W5401-C08645/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See the group in Cases" })).toHaveAttribute("href", "/runs/run-1/customers?view=groups&community_id=G-7");
    expect(screen.getAllByText("coordinated group").length).toBeGreaterThan(0);
    expect(screen.queryByText(/\bring\b/i)).not.toBeInTheDocument();
    const inQueue = screen.getByText("Accounts in the review queue").closest(".pair")!;
    expect(inQueue).toHaveTextContent("2 of 3");
    expect(inQueue.parentElement!.querySelector(".meter-fill")).toHaveClass("flag");
    const rate = screen.getByText("Group return rate").closest(".pair")!;
    expect(rate).toHaveTextContent("60% / all customers 21%");
    expect(rate.parentElement!.querySelector(".meter-fill")).toHaveClass("accent");
    const table = within(screen.getByRole("heading", { name: "What the accounts share" }).closest("section")!);
    expect(table.getAllByRole("columnheader").slice(0, 4).map((th) => th.textContent)).toEqual(["Account", "Address (3)", "Device (2)", "Payment (2)"]);
    const row = within(table.getByRole("link", { name: "W5401-C00078" }).closest("tr")!);
    expect(row.getAllByRole("img").map((dot) => dot.getAttribute("aria-label"))).toEqual(["shared", "shared", "not shared"]);
  });

  it("draws the history as a tile per dataset, and says so when there is only one", async () => {
    const entry = (over: Record<string, unknown>) => ({
      dataset_id: "ds-0", cutoff: "2026-08-09T18:29:59Z", run_id: "run-0", current: false, present: true, rank: 400, risk_score: 86.5, gate_outcome: "LOW", selected_for_review: false,
      mature_requested_units: 20, mature_purchased_units: 50, refunded_inr: 9000, community_kind: null, notes: 1,
      workflow: { state: "closed", outcome: "not_confirmed", opened_by: "Ravi", decided_by: "Meera" }, ...over,
    });
    await show(fixture({ history: [entry({}), entry({ dataset_id: "ds-1", cutoff: "2026-09-09T18:29:59Z", run_id: "run-1", current: true, rank: 12, risk_score: 98.4, gate_outcome: "HOLD", selected_for_review: true, notes: 0,
      workflow: { state: "in_review", outcome: null, opened_by: "Ravi", decided_by: null } })] }), "/runs/run-1/customers/W5401-C08645?tab=history");
    const drawn = within(screen.getByRole("heading", { name: "Score and review, dataset by dataset" }).closest("section")!);
    const [before, now] = drawn.getAllByRole("listitem");
    expect(before).toHaveTextContent("09 Aug 202686.5 not in queueClosed: not confirmed after escalation, by Meera / 1 note");
    expect(within(before).getByRole("link", { name: "open this case there" })).toHaveAttribute("href", "/runs/run-0/customers/W5401-C08645");
    expect(now).toHaveTextContent(/09 Sept? 2026 \(this dataset\)98\.4 in queueIn Review, opened by Ravi/);
    expect(drawn.getByText("in 2 of 2 datasets / in the review queue on 1")).toBeInTheDocument();
  });

  it("renders the history and notes tabs of a case with neither, and adds a note from the notes tab", async () => {
    const append = vi.spyOn(api, "appendReview").mockResolvedValue({} as never);
    await show(fixture());
    await userEvent.click(screen.getByRole("tab", { name: "History" }));
    expect(screen.getByText(/This is the only scored dataset\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /^Notes/ }));
    expect(screen.getByRole("heading", { name: "No entry yet" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(append).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Write the note before adding it.");
    await userEvent.type(screen.getByLabelText("Add a note"), "Asked the warehouse about the jacket.");
    await userEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(append).toHaveBeenCalledWith("run-1", "W5401-C08645", expect.objectContaining({ kind: "note", disposition: "needs_investigation", note: "Asked the warehouse about the jacket." }));
    await waitFor(() => expect(screen.getByText("Note added.")).toBeInTheDocument());
    expect(screen.queryByRole("link", { name: /^Next:/ })).not.toBeInTheDocument(); // a note is not a decision
  });

  it("lists notes and decisions in one timeline, saying how a close ended and which dataset a note is from", async () => {
    const review = (over: Record<string, unknown>) => ({
      review_id: "rv-1", run_id: "run-1", model_id: "m-1", dataset_id: "ds-1", reviewer_name: "Ravi", kind: "open", disposition: "needs_investigation", note: "Taking this case.",
      created_at: "2026-09-10T05:00:00Z", snapshot_cutoff: "2026-09-09T18:29:59Z", author: { user_id: "usr-1", display_name: "Ravi", verified: true }, ...over,
    });
    await show(fixture({ reviews: [
      review({ review_id: "rv-0", kind: "close", disposition: "likely_legitimate", note: "Courier confirmed.", dataset_id: "ds-0", run_id: "run-0", snapshot_cutoff: "2026-08-09T18:29:59Z" }),
      review({}),
      review({ review_id: "rv-2", kind: "note", note: "Two sizes of one jacket.", author: { user_id: null, display_name: "Ravi", verified: false } }),
      review({ review_id: "rv-3", kind: "close", note: "Confirmed by the team." }),
    ] }), "/runs/run-1/customers/W5401-C08645?tab=notes");
    expect(screen.getByRole("heading", { name: "4 entries, oldest first" })).toBeInTheDocument();
    const [earlier, opened, note, closed] = screen.getAllByRole("listitem");
    expect(earlier).toHaveTextContent("written on the 09 Aug 2026 dataset (an earlier dataset)");
    expect(within(earlier).getByText("Closed: not confirmed")).toHaveClass("gray");
    expect(opened).toHaveTextContent("Review started");
    expect(opened).toHaveTextContent("Taking this case.");
    expect(opened).toHaveTextContent("Ravi (signed in)");
    expect(opened).toHaveTextContent(/written on the 09 Sept? 2026 dataset \(this run\)/);
    expect(note).toHaveTextContent("unverified name");
    expect(within(closed).getByText("Closed: confirmed")).toHaveClass("green");
  });

  it("records a decision from the head's action button, in a side panel that needs a note and leaves the page in reach", async () => {
    const append = vi.spyOn(api, "appendReview").mockResolvedValue({} as never);
    await show(fixture());
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear or escalate" }));
    const panel = screen.getByRole("dialog", { name: "Decision: CASE-260909-08645" });
    expect(panel).toHaveAttribute("aria-modal", "false"); // not modal: the evidence behind stays in reach
    expect(document.querySelector(".dialog-backdrop")).toBeNull();
    const dialog = within(panel);
    expect(dialog.getByLabelText("Note (required with every action)")).toHaveFocus();
    expect(dialog.getByRole("button", { name: "Clear case" }).className).toBe(dialog.getByRole("button", { name: "Escalate case" }).className); // equal weight
    await userEvent.click(dialog.getByRole("button", { name: "Escalate case" }));
    expect(append).not.toHaveBeenCalled();
    expect(dialog.getByRole("alert")).toHaveTextContent("A note is required");
    await userEvent.click(dialog.getByRole("button", { name: "Repeated claims" }));
    expect(dialog.getByRole("button", { name: "Repeated claims" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.type(dialog.getByLabelText("Note (required with every action)"), " Three claims in a week.");
    await userEvent.click(dialog.getByRole("button", { name: "Escalate case" }));
    expect(append).toHaveBeenCalledWith("run-1", "W5401-C08645", expect.objectContaining({ kind: "escalate", disposition: "needs_investigation", note: "Repeated claims. Three claims in a week." }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("Case escalated.");
  });

  it("starts a review with a ready note, and shows the reading only with the actions that store it", async () => {
    const append = vi.spyOn(api, "appendReview").mockResolvedValue({} as never);
    await show(fixture({ customer: customer({ workflow: { state: "new", ...noWorkflow } }) }));
    expect(screen.getByRole("img", { name: "Case progress: Not started" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Start review" }));
    const dialog = within(screen.getByRole("dialog"));
    expect(dialog.getByLabelText("Note (required with every action)")).toHaveValue("Opened for review");
    expect(dialog.getAllByLabelText("Your reading")).toHaveLength(1);
    expect(dialog.queryByRole("button", { name: "Within policy" })).not.toBeInTheDocument();
    await userEvent.click(dialog.getByRole("button", { name: "Start review" }));
    expect(append).toHaveBeenCalledWith("run-1", "W5401-C08645", expect.objectContaining({ kind: "open", note: "Opened for review" }));
  });

  it("closes the panel on Escape without recording anything, and gives focus back", async () => {
    const append = vi.spyOn(api, "appendReview");
    await show(fixture());
    await userEvent.click(screen.getByRole("button", { name: "Clear or escalate" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(append).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Clear or escalate" })).toHaveFocus();
  });

  it("says once why a customer is outside the queue, names no case, and keeps the actions in the same place", async () => {
    const outside = customer({ selected_for_review: false, cleared_reason: "below_threshold", tier: "LOW", gate_outcome: "LOW", risk_score: 83.8, rank: 22, evidence_tags: [], primary_signals: [],
      absent_signals: ["late_returns"], workflow: { state: "auto_logged", ...noWorkflow } });
    await show(fixture({ customer: outside }));
    expect(screen.getByRole("heading", { level: 1, name: "Customer W5401-C08645" })).toBeInTheDocument();
    expect(screen.getAllByText(/Not in the review queue/)).toHaveLength(1);
    expect(screen.getByText("Not in the review queue, although a heavy returner").parentElement).toHaveTextContent("Not in the review queue, although a heavy returner: below the review threshold");
    expect(screen.getByRole("button", { name: /Not observed for this customer: no late returns/ })).toBeInTheDocument(); // behind the "i"
    expect(document.querySelector(".callout")).toBeNull();
    expect(screen.getByRole("button", { name: "Agree or disagree" }).closest(".case-bar")).not.toBeNull();
    expect(screen.getByRole("button", { name: /^Risk score 83\.8 of 100, Low/ })).toHaveTextContent("queue from 96.0"); // why 83.8 reads Low
  });

  it("shows no case id for a customer who is not ranked", async () => {
    await show(fixture({ customer: customer({ eligibility_status: "insufficient_history", selected_for_review: false, risk_score: null, tier: null, rank: null, gate_outcome: null, evidence_tags: [],
      primary_signals: [], workflow: { state: "new", ...noWorkflow } }) }));
    expect(screen.getByRole("heading", { level: 1, name: "Customer W5401-C08645" })).toBeInTheDocument();
    expect(screen.queryByText(/CASE-/)).not.toBeInTheDocument();
    expect(screen.getByText("Not ranked: too little history")).toBeInTheDocument();
  });

  it("lets a reader without the reviewer role read the case and offers no decision", async () => {
    session.permissions = ["read"];
    await show(fixture(), "/runs/run-1/customers/W5401-C08645?tab=notes");
    expect(screen.getByText(/you can read this case/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Clear or escalate" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add note" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download case summary" })).not.toBeInTheDocument();
    expect(api.customers).not.toHaveBeenCalled();
  });

  it("pages through the reader's active cases, and goes back to the list for any other case", async () => {
    const open = ["W5401-C00001", "W5401-C08645", "W5401-C00003"].map((id) => customer({ customer_id: id }));
    await show(fixture(), "/runs/run-1/customers/W5401-C08645?tab=returns", open);
    const pager = within(await screen.findByRole("navigation", { name: "Cases in My active cases" }));
    expect(pager.getByText("2 of 3 in My active cases")).toBeInTheDocument();
    expect(pager.getByRole("link", { name: "Previous: CASE-260909-00001" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C00001?tab=returns");
    expect(pager.getByRole("link", { name: "Next: CASE-260909-00003" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C00003?tab=returns");
    expect(screen.getByRole("link", { name: /My cases/ })).toHaveAttribute("href", "/runs/run-1/customers?view=mine");
  });

  it("goes back to Cases for a case that is not one of the reader's active ones, and still reads an old tab address", async () => {
    await show(fixture(), "/runs/run-1/customers/W5401-C08645?tab=linked%20accounts");
    await waitFor(() => expect(api.customers).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: /^← Cases/ })).toHaveAttribute("href", "/runs/run-1/customers");
    expect(screen.queryByRole("navigation", { name: /^Cases in/ })).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Linked accounts" })).toHaveAttribute("aria-selected", "true");
  });

  it("goes back to the list it was opened from, walks that list with its filters, and offers the next case after a decision", async () => {
    const append = vi.spyOn(api, "appendReview").mockResolvedValue({} as never);
    const listed = ["W5401-C00001", "W5401-C08645", "W5401-C00003"].map((id) => customer({ customer_id: id }));
    const from = encodeURIComponent("view=queue&state=in_review&tier=HIGH");
    await show(fixture(), `/runs/run-1/customers/W5401-C08645?from=${from}`, listed);
    expect(screen.getByRole("link", { name: "← Review queue (filtered)" })).toHaveAttribute("href", "/runs/run-1/customers?view=queue&state=in_review&tier=HIGH");
    const pager = within(await screen.findByRole("navigation", { name: "Cases in Review queue (filtered)" }));
    // read the way the Cases page reads it: a state filter looks at every customer, not only the review set
    expect(api.customers).toHaveBeenCalledWith("run-1", expect.objectContaining({ review_only: false, state: "in_review", tier: "HIGH" }), null, 100);
    expect(api.customers).toHaveBeenCalledTimes(1);
    expect(pager.getByRole("link", { name: "Next: CASE-260909-00003" })).toHaveAttribute("href", `/runs/run-1/customers/W5401-C00003?from=${from}`);
    await userEvent.click(screen.getByRole("tab", { name: /^Returns/ }));
    expect(pager.getByRole("link", { name: "Next: CASE-260909-00003" })).toHaveAttribute("href", `/runs/run-1/customers/W5401-C00003?tab=returns&from=${from}`); // the tab and the list are kept
    await userEvent.click(screen.getByRole("button", { name: "Clear or escalate" }));
    await userEvent.click(screen.getByRole("button", { name: "Within policy" }));
    await userEvent.click(screen.getByRole("button", { name: "Clear case" }));
    expect(append).toHaveBeenCalledWith("run-1", "W5401-C08645", expect.objectContaining({ kind: "clear", disposition: "likely_legitimate", note: "Within policy." }));
    const next = await screen.findByRole("link", { name: "Next: CASE-260909-00003 →" });
    expect(next).toHaveAttribute("href", `/runs/run-1/customers/W5401-C00003?tab=returns&from=${from}`);
    expect(screen.getByRole("navigation", { name: "Cases in Review queue (filtered)" })).toBeInTheDocument(); // the pager stays after the decision
    expect(api.customers).toHaveBeenCalledTimes(1);                                                        // and the list is not read again
  });

  it("names the back link for the view it came from", async () => {
    await show(fixture(), `/runs/run-1/customers/W5401-C08645?from=${encodeURIComponent("view=all")}`);
    expect(screen.getByRole("link", { name: "← All customers" })).toHaveAttribute("href", "/runs/run-1/customers?view=all");
    await waitFor(() => expect(api.customers).toHaveBeenCalledWith("run-1", expect.objectContaining({ review_only: false, search: "" }), null, 100));
  });
});
