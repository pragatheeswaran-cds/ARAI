import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Customer, type Dataset, type Run, type RunInsights } from "../api";
import { MIN_DECIDED, Overview, clearedShare, funnel, funnelValue, reviewOutcomes, type ClosedCase } from "./Overview";

const day = (date: string, return_lines: number, flagged_return_lines: number, refunded_inr: number, flagged_refunded_inr: number): RunInsights["daily"][number] => ({
  date, order_lines: 100, ordered_units: 120, order_value_inr: 90000, return_lines, returned_units: return_lines, refunded_inr, flagged_return_lines, flagged_refunded_inr,
});
const daily = [day("2026-08-01", 60, 12, 60000, 15000), day("2026-08-02", 40, 8, 40000, 5000)];
const closedCase = (outcome: ClosedCase["workflow"]["outcome"], refunded_inr: number | null, over: Partial<ClosedCase> = {}): ClosedCase => ({
  selected_for_review: true, refunded_inr, workflow: { state: "closed", outcome }, ...over,
});
const queue = { customers: 20, refunded_inr: 20000 };

describe("refunds by where the customer's review stands", () => {
  it("counts customers on every row and takes each row's share of all refunds", () => {
    const closed = [closedCase("confirmed", 6000), closedCase("cleared", 3000), closedCase("not_confirmed", 1000)];
    const steps = funnel({ customers: 430, daily, queue, closed, outcomes: { cleared: 1, confirmed: 1, not_confirmed: 1 } });
    expect(steps.map((s) => [s.key, s.customers, s.inr, s.share])).toEqual([
      ["all", 430, 100000, 1],
      ["queue", 20, 20000, 0.2],
      ["decided", 3, 10000, 0.1],
      ["confirmed", 1, 6000, 0.06],
    ]);
    expect(steps.map(funnelValue)).toEqual([
      "430 customers · INR 1,00,000",
      "20 customers · INR 20,000 · 20.0% of all refunds",
      "3 customers · INR 10,000 · 10.0% of all refunds",
      "1 customer · INR 6,000 · 6.0% of all refunds",
    ]);
  });

  it("counts only cases a reviewer closed", () => {
    const closed = [
      closedCase("confirmed", 6000),
      closedCase(null, 9000, { workflow: { state: "in_review", outcome: null } }), // opened, not decided
      closedCase(null, 9000, { workflow: { state: "escalated", outcome: null } }),
      closedCase("cleared", 9000, { selected_for_review: false }), // not in this queue
    ];
    const steps = funnel({ customers: 430, daily, queue, closed, outcomes: { cleared: 0, confirmed: 1, not_confirmed: 0 } });
    expect(steps[2]).toMatchObject({ customers: 1, inr: 6000 });
    expect(steps[3]).toMatchObject({ customers: 1, inr: 6000 });
  });

  it("leaves a refund total out instead of estimating or understating it", () => {
    // the closed cases could not all be read: counts come from the served outcome counts
    const unread = funnel({ customers: 430, daily, queue, closed: null, outcomes: { cleared: 4, confirmed: 2, not_confirmed: 1 } });
    expect(unread[2]).toMatchObject({ customers: 7, inr: null, share: null });
    expect(unread[3]).toMatchObject({ customers: 2, inr: null, share: null });
    expect(funnelValue(unread[2])).toBe("7 customers · refunds not totalled");
    // one closed case of a run scored before refunds were stored
    const missing = funnel({ customers: 430, daily, queue, closed: [closedCase("confirmed", 6000), closedCase("cleared", null)], outcomes: { cleared: 1, confirmed: 1, not_confirmed: 0 } });
    expect(missing[2]).toMatchObject({ customers: 2, inr: null, share: null });
    expect(missing[3]).toMatchObject({ customers: 1, inr: 6000, share: 0.06 });
    // a run without daily figures or queue refunds: counts only
    const bare = funnel({ customers: null, daily: null, queue: { customers: 20, refunded_inr: null }, closed: [], outcomes: { cleared: 0, confirmed: 0, not_confirmed: 0 } });
    expect(bare.map(funnelValue)).toEqual(["customers not counted · refunds not totalled", "20 customers · refunds not totalled", "0 customers · INR 0", "0 customers · INR 0"]);
    expect(bare.map((s) => s.share)).toEqual([null, null, null, null]);
  });

  it("has no share when nothing was refunded, and never draws more than the whole", () => {
    const none = { cleared: 0, confirmed: 0, not_confirmed: 0 };
    expect(funnel({ customers: 5, daily: [day("2026-08-01", 5, 1, 0, 0)], queue: { customers: 1, refunded_inr: 0 }, closed: [], outcomes: none }).map((s) => s.share)).toEqual([null, null, null, null]);
    expect(funnel({ customers: 430, daily, queue, closed: [closedCase("confirmed", 250000)], outcomes: { cleared: 0, confirmed: 1, not_confirmed: 0 } })[3].share).toBe(1);
  });
});

describe("review outcomes", () => {
  it("counts cleared and not confirmed together, the rest of the queue as undecided, and carries the escalated", () => {
    expect(reviewOutcomes({ cleared: 3, confirmed: 5, not_confirmed: 2 }, 40, 6)).toEqual({ confirmed: 5, notConfirmed: 5, decided: 10, escalated: 6, undecided: 30, rate: 0.5, enough: false });
  });

  it("gives no rate before any case is decided", () => {
    const none = reviewOutcomes({ cleared: 0, confirmed: 0, not_confirmed: 0 }, 12, 1);
    expect(none).toMatchObject({ decided: 0, undecided: 12, rate: null, enough: false });
    expect(clearedShare(none)).toEqual({ value: "n/a", note: "no case decided yet · 1 escalated awaits an outcome" });
  });

  it("prints no percentage below thirty decided cases, and says the counts in words", () => {
    expect(MIN_DECIDED).toBe(30);
    const five = clearedShare(reviewOutcomes({ cleared: 2, confirmed: 2, not_confirmed: 1 }, 14, 2));
    expect(five).toEqual({ value: "n/a", note: "3 of 5 decided were cleared or not confirmed · 2 escalated await an outcome · too few for a rate (needs 30)" });
    const almost = clearedShare(reviewOutcomes({ cleared: 10, confirmed: 14, not_confirmed: 5 }, 60, 0));
    expect(almost.value + almost.note).not.toMatch(/%/);
    expect(clearedShare(reviewOutcomes({ cleared: 1, confirmed: 3, not_confirmed: 0 }, 9, 0)).note).toMatch(/^1 of 4 decided was cleared or not confirmed/);
  });

  it("gives the share from thirty decided cases on, with the escalated still stated", () => {
    expect(clearedShare(reviewOutcomes({ cleared: 10, confirmed: 15, not_confirmed: 5 }, 60, 4))).toEqual({ value: "50.0%", note: "15 of 30 decided were cleared or not confirmed · 4 escalated await an outcome" });
  });
});

// ---------------------------------------------------------------- the page
const run = {
  run_id: "RUN1", dataset_id: "DS1", world_id: "W5401", status: "succeeded", cutoff: "2026-08-02T18:29:59Z", completed_at: "2026-08-03T04:00:00Z", model_kind: "hgb",
  eligible_count: 400, excluded_count: 30, selected_count: 20, review_budget: 20, model_only_count: 6, baseline_only_count: 6, warnings: [],
  mean_return_rate: 0.25, eligible_requested_units: 300, eligible_purchased_units: 1200,
  refunds: { review_set: { customers: 20, refunded_inr: 20000, claim_refunded_inr: 4000 }, rule_set: { customers: 20, refunded_inr: 12000, claim_refunded_inr: 1000 } },
  previous_snapshot: null,
} as unknown as Run;
const earlierRun = { ...run, run_id: "RUN0", cutoff: "2026-07-02T18:29:59Z", mean_return_rate: 0.2 } as Run;
const dataset = { dataset_id: "DS1", history_start: "2025-01-01", cutoff: run.cutoff, customer_count: 430 } as unknown as Dataset;
const workspace = { health: null, runs: [run, earlierRun], run, dataset, experiment: null, fallback: false, reload: () => {}, reloading: false, choose: () => {} };
vi.mock("../App", () => ({ useWorkspace: () => workspace }));

const insights = (outcomes: RunInsights["counts"]["outcomes"], days = daily): RunInsights => ({
  run_id: "RUN1", cutoff: run.cutoff, available: true, daily: days,
  channels: [{ channel: "store", return_lines: 50, flagged_return_lines: 5, refunded_inr: 50000, flagged_refunded_inr: 5000 }, { channel: "courier", return_lines: 50, flagged_return_lines: 15, refunded_inr: 50000, flagged_refunded_inr: 15000 }],
  categories: [{ category: "dresses", purchased_units: 400, requested_units: 160, return_rate: 0.4 }, { category: "denim", purchased_units: 800, requested_units: 140, return_rate: 0.175 }],
  counts: { outcomes, tiers: { CRITICAL: 4, HIGH: 16, MEDIUM: 30, LOW: 350 }, states: { new: 11, in_review: 4, escalated: 2, closed: 3 }, in_ring: 4, wardrobing_elevated: 2, tags: { repeat_claims: 9, late_returns: 5, above_expected: 1 } },
});
const FUNNEL = /^Refunds paid, by where the customer's review stands/;
const show = async (outcomes: RunInsights["counts"]["outcomes"], closed: ClosedCase[], earlier?: RunInsights) => {
  vi.spyOn(api, "insights").mockImplementation(async (runId) => (runId === "RUN0" && earlier ? earlier : insights(outcomes)));
  vi.spyOn(api, "customers").mockImplementation(async (_runId, filters) => ({ items: filters.state === "closed" ? (closed as unknown as Customer[]) : [], next_cursor: null }));
  render(
    <MemoryRouter>
      <Overview />
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { name: FUNNEL });
};
const panel = (title: string | RegExp) => screen.getByRole("heading", { name: title }).closest("section") as HTMLElement;
const three = [closedCase("confirmed", 6000), closedCase("cleared", 3000), closedCase("not_confirmed", 1000)];

describe("Dashboard", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    workspace.run = run;
    localStorage.clear();
  });

  it("heads the page with exactly five tiles, the period said once above them", async () => {
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three);
    expect(screen.getByText("Whole dataset: 01 Jan 2025 to 02 Aug 2026")).toBeInTheDocument();
    const headline = screen.getByRole("region", { name: "Headline figures over the whole dataset" });
    const tiles = [...headline.querySelectorAll(".tile")];
    expect(tiles.map((tile) => tile.querySelector(".tile-name")?.firstChild?.textContent)).toEqual(["Return rate", "Refunded", "In the review queue", "Not started", "Refunded to customers in the queue"]);
    expect(tiles.map((tile) => tile.querySelector(".tile-value")?.textContent)).toEqual(["25.0%", "INR 1,00,000", "20", "11", "INR 20,000"]);
    expect(tiles.map((tile) => tile.querySelector(".tile-note")?.textContent)).toEqual(["300 of 1,200 units", "all customers", "5.0% of ranked customers", "no reviewer has opened them", "all refunds paid to them"]);
    expect(headline).not.toHaveTextContent(/whole dataset|previous dataset/); // the period is in the caption; nothing to compare with
    expect(document.querySelectorAll(".tile")).toHaveLength(5);
  });

  it("links each queue figure to the cases it counts, and calls a new case not started", async () => {
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three);
    const tiles = within(screen.getByRole("region", { name: "Headline figures over the whole dataset" }));
    const href = (name: RegExp) => tiles.getByRole("link", { name }).getAttribute("href");
    expect(href(/In the review queue/)).toBe("/runs/RUN1/customers");
    expect(href(/Not started/)).toBe("/runs/RUN1/customers?show=review&state=new");
    expect(href(/Refunded to customers in the queue/)).toBe("/runs/RUN1/customers");
    const progress = within(panel("Case progress"));
    expect(["Not started", "In review", "Escalated", "Closed"].map((name) => progress.getByRole("link", { name }).getAttribute("href"))).toEqual(
      ["new", "in_review", "escalated", "closed"].map((state) => `/runs/RUN1/customers?show=review&state=${state}`),
    );
    expect(panel("Case progress")).toHaveTextContent(/Not started11 · 55%.*In review4 · 20%.*Escalated2 · 10%.*Closed3 · 15%/);
  });

  it("draws the refunds by review stage in customers, with the caveat on the panel", async () => {
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three);
    const stages = within(panel(FUNNEL));
    expect(stages.getByText("All refunds paid to these customers, not the amount in question.")).toBeInTheDocument();
    expect(stages.getByText("430 customers · INR 1,00,000")).toBeInTheDocument();
    expect(stages.getByText("20 customers · INR 20,000 · 20.0% of all refunds")).toBeInTheDocument();
    expect(stages.getByText("3 customers · INR 10,000 · 10.0% of all refunds")).toBeInTheDocument();
    expect(stages.getByText("1 customer · INR 6,000 · 6.0% of all refunds")).toBeInTheDocument();
    // neutral ink on every bar: no verdict colour
    expect(panel(FUNNEL).querySelector(".meter-fill.ok, .meter-fill.flag, .meter-fill.accent")).toBeNull();
  });

  it("gives the outcomes as three figures, a bar and one sentence, with no percentage for three decided cases", async () => {
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, []);
    const outcomes = within(panel("Review outcomes so far"));
    const figures = [...panel("Review outcomes so far").querySelectorAll(".dash-figures > div")].map((figure) => figure.textContent);
    expect(figures).toEqual(["Confirmed1", "Cleared or not confirmed2", "Undecided17"]);
    expect(outcomes.getByText("2 of 3 decided were cleared or not confirmed · 2 escalated await an outcome · too few for a rate (needs 30)")).toBeInTheDocument();
    expect(panel("Review outcomes so far")).not.toHaveTextContent("%");
    expect(outcomes.getByRole("img", { name: "1 confirmed, 2 cleared or not confirmed, 17 undecided" })).toBeInTheDocument();
    expect(panel("Review outcomes so far").querySelector(".stats, .stat")).toBeNull(); // no nested boxes
  });

  it("gives the share from thirty decided cases on", async () => {
    await show({ cleared: 10, confirmed: 15, not_confirmed: 5 }, []);
    expect(panel("Review outcomes so far")).toHaveTextContent("50.0% · 15 of 30 decided were cleared or not confirmed · 2 escalated await an outcome");
  });

  it("shows three cards and the first cases, and keeps the first four patterns in view", async () => {
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Refunds paid, by where the customer's review stands", "Review outcomes so far", "Risk level", "Case progress", "Patterns in the queue", "Start here", "Returns over time", "Returns by channel"]);
    const patterns = panel("Patterns in the queue");
    expect(patterns.querySelectorAll(":scope > .stack > div")).toHaveLength(4);
    const rest = patterns.querySelector("details") as HTMLDetailsElement;
    expect(rest.open).toBe(false);
    expect(rest).toHaveTextContent(/^1 more pattern/);
    expect(within(rest).getAllByRole("link")).toHaveLength(1); // the fifth pattern opens in place
  });

  it("keeps the trend and the channels under one closed disclosure", async () => {
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three);
    const more = screen.getByText("More: trend and channels").closest("details") as HTMLDetailsElement;
    expect(more.open).toBe(false);
    expect(within(more).getByRole("heading", { name: "Returns over time" })).toBeInTheDocument();
    expect(within(more).getByRole("heading", { name: "Returns by channel" })).toBeInTheDocument();
    expect(within(more).getByText("15 lines · 75%")).toBeInTheDocument();
    expect(within(more).getByRole("heading", { name: "Refunds paid to customers in the queue, by day, last 30 days" })).toBeInTheDocument();
    expect(panel("Returns over time").querySelector(".stat, .meter")).toBeNull(); // the chart and its period only
    for (const heading of ["Start here", "Risk level", FUNNEL]) expect(more).not.toContainElement(screen.getByRole("heading", { name: heading }));
  });

  it("no longer shows the category rates, the dataset facts, the investigation paths or the dropped tiles", async () => {
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three);
    for (const gone of [/Return rate by category/, "This dataset", "Investigation paths", /^Since the previous dataset/, "Model and return-rate rule compared"]) expect(screen.queryByRole("heading", { name: gone })).toBeNull();
    for (const gone of ["My active cases", "Dataset and run lifecycle"]) expect(screen.queryByRole("link", { name: gone })).toBeNull();
    expect(document.body).not.toHaveTextContent(/Return lines, |share of order value|Customers ranked|dresses|Evaluation status/);
  });

  it("says a customer is in the queue, never that a line or money is flagged", async () => {
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three);
    expect(document.body).not.toHaveTextContent(/Flagged|[Ff]alse.alarm|Still open|first look|lakh|\(s\)/);
  });

  it("compares with the previous dataset when there is one, inside the disclosure", async () => {
    workspace.run = { ...run, previous_snapshot: { dataset_id: "DS0", run_id: "RUN0", cutoff: earlierRun.cutoff, repeat: 12, new: 8, left: 48, confirmed_before: 1, cleared_before: 2 } } as Run;
    const earlier = insights({ cleared: 10, confirmed: 15, not_confirmed: 5 }, [day("2026-07-01", 50, 10, 80000, 9000)]);
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three, earlier);
    const headline = screen.getByRole("region", { name: "Headline figures over the whole dataset" });
    expect(headline).toHaveTextContent("INR 1,00,000+25% vs. previous dataset");
    const more = screen.getByText("More: trend, channels and changes since the previous dataset").closest("details") as HTMLDetailsElement;
    expect(more.open).toBe(false);
    const since = within(more).getByRole("heading", { name: "Since the previous dataset (02 Jul 2026)" }).closest("section") as HTMLElement;
    expect(since).toHaveTextContent("New to the queue8 · 40%");
    expect(since).toHaveTextContent("Review outcomes then: 50.0% · 15 of 30 decided were cleared or not confirmed · 2 escalated await an outcome");
    expect(panel("Review outcomes so far")).not.toHaveTextContent("Review outcomes then");
  });

  it("adds the comparison with the return-rate rule to the disclosure only with Model detail on", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation((key) => (/detail/i.test(key) ? "1" : null));
    await show({ cleared: 1, confirmed: 1, not_confirmed: 1 }, three);
    const compared = await screen.findByRole("heading", { name: "Model and return-rate rule compared" });
    expect(screen.getByText("More: trend and channels").closest("details")).toContainElement(compared);
  });
});
