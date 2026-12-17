import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type CommunityGroup, type Customer, type CustomerFilters, type Me, type RunInsights } from "../api";
import { Cases, bulkResultText, groupFacts, listOrigin } from "./Cases";

// who is signed in and which run is shown come from the app shell; the page is tested without it
const session = vi.hoisted(() => ({ permissions: ["read", "export", "review"] as string[] }));
vi.mock("../App", () => {
  const run = {
    run_id: "run-1", model_id: "m-1", world_id: "W5401", cutoff: "2026-09-09T18:29:59Z", eligible_count: 9000, excluded_count: 500, selected_count: 120,
    heavy_returner_cutoff: 0.5, previous_snapshot: null, community_count: 7, mean_return_rate: 0.2,
  };
  return {
    useWorkspace: () => ({ health: null, runs: [run], run, dataset: null, experiment: null, fallback: false, reload: () => {}, reloading: false, choose: () => {} }),
    useSession: () => ({
      me: { user_id: "usr-1", display_name: "Ravi", roles: ["reviewer"] } as Me,
      can: (permission: string) => session.permissions.includes(permission),
      signOut: () => {},
    }),
  };
});

const customer = (over: Record<string, unknown> = {}) =>
  ({
    customer_id: "W5401-C08645", eligibility_status: "eligible", selected_for_review: true, cleared_reason: null, absent_signals: [], raw_score: 1, risk_score: 98.4, tier: "HIGH", rank: 12,
    baseline_rank: 40, baseline_selected: false, gate_outcome: "HOLD", refunded_inr: 18250, claim_refunded_inr: 2400, primary_signals: [], evidence_tags: [],
    wardrobing_status: "no_elevated_signal", latest_disposition: null, contact: { region: "south", email: "a@example.test", phone: null }, community: null, previous: null, earlier_decision: null,
    workflow: { state: "new", opened_by: null, opened_by_user_id: null, opened_at: null, decided_by: null, decided_at: null, outcome: null },
    basket_expectation: { actual_units: 33, purchased_units: 56, expected_units: 10.9, sd: 3, band_low: 4.9, band_high: 16.8, z: 4.2 },
    support_counts: { mature_sale_lines: 40, mature_requested_units: 33, mature_purchased_units: 56, all_requested_units: 33 },
    ...over,
  }) as unknown as Customer;

const insights = {
  run_id: "run-1", cutoff: "2026-09-09T18:29:59Z", available: true, daily: [], channels: [], categories: [],
  counts: { outcomes: { cleared: 1, confirmed: 2, not_confirmed: 1 }, tiers: { CRITICAL: 20, HIGH: 100, MEDIUM: 300, LOW: 8580 }, states: { new: 90, in_review: 20, escalated: 6, closed: 4 }, in_ring: 20, wardrobing_elevated: 3, tags: {} },
} as RunInsights;

const group: CommunityGroup = {
  id: "W5401-L1", kind: "ring", method: "components", size: 2, selected_count: 1, requested_units: 12, purchased_units: 30, coordinated_claim_matches: 3,
  members: [
    { customer_id: "W5401-C00001", risk_score: 99.1, rank: 2, selected_for_review: true, eligibility_status: "eligible", mature_requested_units: 9, mature_purchased_units: 15, evidence_tags: ["linked_claims"] },
    { customer_id: "W5401-C00002", risk_score: 55, rank: 4000, selected_for_review: false, eligibility_status: "eligible", mature_requested_units: 3, mature_purchased_units: 15, evidence_tags: [] },
  ],
  edges: [{ a: "W5401-C00001", b: "W5401-C00002", types: ["address", "payment"], coordinated_claim_matches: 3 }],
};

function Address() {
  const location = useLocation();
  return <output data-testid="address">{location.pathname + location.search}</output>;
}

// what the case list serves for the group's members, and the escalated band's cases
const members = [
  customer({ customer_id: "W5401-C00001", refunded_inr: 1200, workflow: { state: "in_review", opened_by: "Priya", opened_by_user_id: "usr-2", opened_at: null, decided_by: null, decided_at: null, outcome: null } }),
  customer({ customer_id: "W5401-C00002", refunded_inr: 300, selected_for_review: false, workflow: { state: "auto_logged", opened_by: null, opened_by_user_id: null, opened_at: null, decided_by: null, decided_at: null, outcome: null } }),
];
let escalated: Customer[] = [];
const calls = () => vi.mocked(api.customers).mock.calls.map((call) => call[1] as Partial<CustomerFilters>);
const show = (at = "/runs/run-1/customers", mine: Customer[] = []) => {
  vi.spyOn(api, "customers").mockImplementation(async (_run, filters) => ({
    items: filters.mine ? mine : filters.community_id ? members : filters.state === "escalated" && !filters.review_only ? escalated : [customer()],
    next_cursor: null,
  }));
  vi.spyOn(api, "insights").mockResolvedValue(insights);
  vi.spyOn(api, "communities").mockResolvedValue({ run_id: "run-1", items: [group] });
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/runs/:runId/customers" element={<><Cases /><Address /></>} />
      </Routes>
    </MemoryRouter>,
  );
};
const address = () => screen.getByTestId("address").textContent;

afterEach(() => {
  vi.restoreAllMocks();
  session.permissions = ["read", "export", "review"];
  escalated = [];
});

describe("Cases", () => {
  it("opens on the review queue, with the four views and the counts the API gives", async () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Cases" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Review queue/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /Review queue/ })).toHaveTextContent("120");
    expect(screen.getByRole("tab", { name: /All customers/ })).toHaveTextContent("9,500");
    await waitFor(() => expect(screen.getByRole("tab", { name: /My cases/ })).toHaveTextContent("0"));
    expect(await screen.findByRole("link", { name: "CASE-260909-08645" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C08645?from=view%3Dqueue");
    expect(calls().some((f) => f.review_only === true && !f.mine)).toBe(true);
    expect(screen.getByRole("tab", { name: /Linked groups/ })).toHaveTextContent("7"); // every tab has its count from the start
    expect(api.communities).not.toHaveBeenCalled(); // the groups are asked for only when their view is opened
    expect(screen.queryByText(/fraud|abuser|suspect|guilty|caught/i)).toBeNull();
    expect(document.body.textContent).not.toMatch(/\(s\)|\bring\b/);
  });

  it("tells the case page which list a row was opened from", async () => {
    show("/runs/run-1/customers?state=new&tier=HIGH");
    expect(await screen.findByRole("link", { name: "CASE-260909-08645" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C08645?from=view%3Dqueue%26state%3Dnew%26tier%3DHIGH");
    expect(listOrigin(new URLSearchParams("view=all&search=C1"), "all")).toBe("view=all&search=C1");
    expect(listOrigin(new URLSearchParams(""), "queue")).toBe("view=queue");
  });

  it("counts the escalated band's cases in words", async () => {
    session.permissions = ["read", "review", "decide"];
    escalated = [customer({ customer_id: "W5401-C00009", workflow: { state: "escalated", opened_by: "Priya", opened_by_user_id: "usr-2", opened_at: null, decided_by: null, decided_at: null, outcome: null } })];
    show();
    const band = within(await screen.findByRole("region", { name: "Escalated cases awaiting an outcome" }));
    expect(band.getByRole("heading", { name: "Escalated, awaiting an outcome: 1 case" })).toBeInTheDocument();
    expect(band.getByText("Priya")).toBeInTheDocument(); // who holds it, in place of a next step nobody needs
    expect(band.queryByRole("columnheader", { name: /^Next step/ })).toBeNull();
  });

  it("draws the queue's progress as tiles that filter the queue, and the levels as chips with their counts", async () => {
    show();
    const tiles = within(await screen.findByRole("group", { name: "Review queue by progress" }));
    expect(tiles.getByRole("button", { name: /^Not started: 90 of 120 cases in the queue/ })).toBeInTheDocument();
    expect(tiles.queryByText("Open")).toBeNull();
    expect(document.querySelectorAll(".tiles .tile").length).toBe(4); // four at most, one row
    expect(document.querySelector(".tiles")).toHaveClass("four");
    await userEvent.click(tiles.getByRole("button", { name: /^Escalated: 6 of 120 cases in the queue/ }));
    expect(address()).toBe("/runs/run-1/customers?state=escalated&show=review");
    await waitFor(() => expect(calls().some((f) => f.review_only === true && f.state === "escalated")).toBe(true));
    const levels = within(screen.getByRole("group", { name: "Level" }));
    expect(levels.getByRole("button", { name: /^Critical/ })).toHaveTextContent("20");
    await userEvent.click(levels.getByRole("button", { name: /^Critical/ }));
    expect(levels.getByRole("button", { name: /^Critical/ })).toHaveAttribute("aria-pressed", "true");
    await waitFor(() => expect(calls().some((f) => f.tier === "CRITICAL" && f.state === "escalated")).toBe(true));
  });

  it("looks outside the review set when a level that is never in it is asked for", async () => {
    show();
    await userEvent.click(await screen.findByRole("button", { name: /^Medium/ }));
    expect(address()).toBe("/runs/run-1/customers?tier=MEDIUM&show=all");
    await waitFor(() => expect(calls().some((f) => f.tier === "MEDIUM" && f.review_only === false)).toBe(true));
  });

  it("keeps every filter: the less used ones behind More filters, opened by a link that carries one", async () => {
    show();
    await screen.findByRole("link", { name: "CASE-260909-08645" });
    for (const name of ["Pattern", "Status", "Show"]) expect(screen.getByLabelText(name)).toBeVisible();
    const more = screen.getByRole("button", { name: "More filters" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(more);
    for (const name of ["Wardrobing indicator", "Next step", "Linked accounts", "Review note", "Group rows"]) expect(screen.getByLabelText(name)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Linked accounts"), "ring");
    expect(address()).toBe("/runs/run-1/customers?community=ring");
    expect(screen.getByText("In a coordinated group")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "More filters (1)" })); // closed, it still says how many are on
    expect(screen.getByRole("button", { name: "More filters (1)" })).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(address()).toBe("/runs/run-1/customers");
  });

  it("offers the CSV export of the current filters to those who may export, and bulk actions to reviewers", async () => {
    show("/runs/run-1/customers?evidence=late_returns");
    const link = await screen.findByRole("link", { name: "Export this view as CSV" });
    expect(link.getAttribute("href")).toContain("/runs/run-1/customers/export?");
    expect(link.getAttribute("href")).toContain("evidence=late_returns");
    expect(screen.getByRole("button", { name: /^Help: Every row of the current filters/ })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select CASE-260909-08645" }));
    const region = screen.getByRole("region", { name: "Bulk actions" });
    const bulk = within(region);
    expect(region.closest(".panel")).toBe(document.querySelector("table.cases-table")!.closest(".panel")); // on the table it acts on
    expect(region.compareDocumentPosition(document.querySelector("table.cases-table")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bulk.getByRole("heading", { name: "1 case selected" })).toBeInTheDocument();
    const send = vi.spyOn(api, "bulkReviews").mockResolvedValue({ run_id: "run-1", kind: "open", recorded: 1, results: [{ customer_id: "W5401-C08645", status: "recorded", review_id: "r1", error_code: null, message: null }] });
    await userEvent.click(bulk.getByRole("button", { name: "Start review" }));
    expect(send).not.toHaveBeenCalled(); // a note is required
    expect(bulk.getByRole("alert")).toHaveTextContent("A note is required with every action.");
    await userEvent.type(bulk.getByLabelText(/Note for every selected case/), "r");
    expect(bulk.queryByRole("alert")).toBeNull(); // the complaint goes once a note is typed
    await userEvent.type(bulk.getByLabelText(/Note for every selected case/), "ead the timeline");
    await userEvent.click(bulk.getByRole("button", { name: "Start review" }));
    expect(send).toHaveBeenCalledWith("run-1", expect.objectContaining({ customer_ids: ["W5401-C08645"], kind: "open", note: "read the timeline", idempotency_key: expect.any(String) }));
    expect(await screen.findByText("Started the review of 1 case.")).toBeInTheDocument();
  });

  it("asks once more before clearing or escalating the selected cases", async () => {
    show();
    await userEvent.click(await screen.findByRole("checkbox", { name: "Select CASE-260909-08645" }));
    const bulk = within(screen.getByRole("region", { name: "Bulk actions" }));
    for (const name of ["Start review", "Clear cases", "Escalate cases", "Deselect all"]) expect(bulk.getByRole("button", { name })).toBeInTheDocument();
    const send = vi.spyOn(api, "bulkReviews").mockResolvedValue({ run_id: "run-1", kind: "clear", recorded: 0, results: [{ customer_id: "W5401-C08645", status: "refused", review_id: null, error_code: "case_not_open", message: null }] });
    const ask = vi.spyOn(window, "confirm");
    await userEvent.type(bulk.getByLabelText(/Note for every selected case/), "basket explains it");
    await userEvent.click(bulk.getByRole("button", { name: "Clear cases" }));
    expect(send).not.toHaveBeenCalled();
    expect(ask).not.toHaveBeenCalled(); // the question is in the page
    expect(bulk.getByText("Clear 1 case as likely legitimate?")).toBeInTheDocument();
    await userEvent.click(bulk.getByRole("button", { name: "Cancel" }));
    expect(send).not.toHaveBeenCalled();
    await userEvent.click(bulk.getByRole("button", { name: "Escalate cases" }));
    expect(bulk.getByText("Escalate 1 case to the investigation team?")).toBeInTheDocument();
    await userEvent.click(bulk.getByRole("button", { name: "Cancel" }));
    await userEvent.click(bulk.getByRole("button", { name: "Clear cases" }));
    await userEvent.click(bulk.getByRole("button", { name: "Confirm" }));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("run-1", expect.objectContaining({ kind: "clear", disposition: "likely_legitimate", note: "basket explains it" }));
    expect(await screen.findByText("Cleared 0 cases. 1 refused (CASE-260909-08645: review not started).")).toBeInTheDocument();
  });

  it("says what a bulk action did in a sentence", () => {
    const row = (customer_id: string, error_code: string | null) => ({ customer_id, status: error_code ? ("refused" as const) : ("recorded" as const), review_id: null, error_code, message: null });
    expect(bulkResultText({ run_id: "r", kind: "clear", recorded: 1, results: [row("W1-C00001", null), row("W1-C00002", "case_not_open")] }, "2026-09-09T18:29:59Z")).toBe(
      "Cleared 1 case. 1 refused (CASE-260909-00002: review not started).",
    );
    expect(bulkResultText({ run_id: "r", kind: "escalate", recorded: 3, results: [] }, null)).toBe("Escalated 3 cases.");
  });

  it("gives a viewer neither the export nor row selection", async () => {
    session.permissions = ["read"];
    show();
    await screen.findByRole("link", { name: "CASE-260909-08645" });
    expect(screen.queryByRole("link", { name: "Export this view as CSV" })).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("lists the signed-in person's open cases with their counts", async () => {
    const open = [
      customer({ workflow: { state: "in_review", opened_by: "Ravi", opened_by_user_id: "usr-1", opened_at: null, decided_by: null, decided_at: null, outcome: null } }),
      customer({ customer_id: "W5401-C00077", workflow: { state: "escalated", opened_by: "Ravi", opened_by_user_id: "usr-1", opened_at: null, decided_by: null, decided_at: null, outcome: null } }),
    ];
    show("/runs/run-1/customers?view=mine", open);
    const tiles = within(await screen.findByRole("group", { name: "My active cases" }));
    expect(tiles.queryByText("My active cases")).toBeNull(); // the total is the tab's count, not a tile as well
    expect(tiles.getByText("In Review").closest(".tile")).toHaveTextContent("50% of my active cases");
    expect(tiles.getByText("Escalated").closest(".tile")).toHaveTextContent("50% of my active cases");
    expect(document.querySelectorAll(".tiles .tile").length).toBe(2);
    for (const tile of document.querySelectorAll(".tiles .tile")) expect(tile.querySelector(".meter")).not.toBeNull(); // the two read alike
    expect(screen.queryByText(/Open cases/)).toBeNull();
    expect(screen.getByRole("tab", { name: /My cases/ })).toHaveTextContent("2");
    expect(screen.getByRole("link", { name: "CASE-260909-00077" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C00077?from=view%3Dmine");
  });

  it("finds any customer by search, with the contact under the customer and no tile", async () => {
    show("/runs/run-1/customers?view=all");
    expect((await screen.findByText("a@example.test")).closest("small")).toHaveTextContent("a@example.test · south");
    expect(screen.queryByRole("columnheader", { name: /Email|Region/ })).toBeNull();
    for (const name of [/^Status/, /^Next step/, /^Return rate/, /^Refunded/, /^Linked/]) expect(screen.getByRole("columnheader", { name })).toBeInTheDocument();
    expect(document.querySelector(".tiles")).toBeNull();
    expect(calls().some((f) => f.review_only === false && !f.mine && f.search === "")).toBe(true);
    await userEvent.type(screen.getByLabelText("Search by customer ID, email or phone"), "C08645{Enter}");
    expect(address()).toBe("/runs/run-1/customers?view=all&search=C08645");
    await waitFor(() => expect(calls().some((f) => f.review_only === false && f.search === "C08645")).toBe(true));
    expect(screen.queryByLabelText("Show")).toBeNull();
  });

  it("shows a linked-account group as a graph whose nodes and members open the case page", async () => {
    show("/runs/run-1/customers?view=groups&group=W5401-L1");
    expect(await screen.findByRole("img", { name: "Linked accounts of group W5401-L1: 2 accounts, 1 link" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Linked groups/ })).toHaveTextContent("1");
    const from = "?from=view%3Dgroups%26group%3DW5401-L1";
    expect(screen.getByRole("link", { name: "Open W5401-C00001" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C00001" + from);
    expect(screen.getByRole("link", { name: "W5401-C00002" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C00002" + from);
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    expect(screen.getByText("12 of 30 (40%)")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the members as a case list" })).toHaveAttribute("href", "/runs/run-1/customers?show=all&community_id=W5401-L1");
    // the list across the top, then the graph beside the figures and links, then the members
    const titles = [...document.querySelectorAll(".groups h2")].map((h) => h.textContent);
    expect(titles).toEqual(["Groups (1)", "Group W5401-L1", "Group figures", "Members"]);
    expect(document.querySelector(".groups .grid.even")!.querySelectorAll(":scope > .panel").length).toBe(2);
  });

  it("gives what is needed to tell a coordinated group from a household", async () => {
    show("/runs/run-1/customers?view=groups&group=W5401-L1");
    await screen.findByRole("img", { name: /Linked accounts of group/ });
    // the kind in the page's words, and what it rests on
    expect(screen.getAllByText("coordinated group").length).toBeGreaterThan(0);
    expect(screen.queryByText("ring")).toBeNull();
    expect(screen.getByText(/shares an address and a payment method · 3 matched claims · 1 of 2 accounts in the review queue/)).toBeInTheDocument();
    // the links between members as a table, not only in the drawing
    const links = within(screen.getByRole("heading", { name: "Links between the accounts" }).nextElementSibling as HTMLElement);
    expect(links.getByText("address, payment method")).toBeInTheDocument();
    expect(links.getByRole("row", { name: /W5401-C00001 W5401-C00002 address, payment method 3/ })).toBeInTheDocument();
    // the group's rate against all customers
    expect(screen.getByText("Line on the bar: all customers of this dataset, 20%")).toBeInTheDocument();
    expect(document.querySelectorAll(".group-figures .meter-mark").length).toBe(1);
    expect(document.querySelector(".group-figures .meter-fill.flag")).not.toBeNull(); // accounts in the queue
    expect(document.querySelector(".group-figures .meter-fill.accent")).not.toBeNull(); // the group's own rate
    // each member's status and refund from the case list, and the group's total
    await waitFor(() => expect(calls().some((f) => f.community_id === "W5401-L1" && f.review_only === false)).toBe(true));
    const table = within(screen.getByRole("heading", { name: "Members" }).closest("section") as HTMLElement);
    expect(await table.findByText("In Review")).toBeInTheDocument();
    expect(table.getByText("Priya")).toBeInTheDocument();
    expect(table.getByText("1,200")).toBeInTheDocument();
    expect(table.getByText("300")).toBeInTheDocument();
    expect(screen.getByText("INR 1,500")).toBeInTheDocument();
    // six columns: in the queue or not under the account, the rank under the score, the units under the rate
    expect(table.getAllByRole("columnheader").map((th) => th.textContent)).toEqual(["Account", "Score", "Status", "Patterns", "Return rate", "Refunded (INR)"]);
    const first = within(table.getByRole("link", { name: "W5401-C00001" }).closest("tr") as HTMLElement);
    expect(first.getByText("in the review queue")).toBeInTheDocument();
    expect(first.getByText("rank 2")).toBeInTheDocument();
    expect(first.getByText("60%").closest("td")).toHaveTextContent("9 of 15 units");
    expect(table.getByText("not in the review queue")).toBeInTheDocument();
    expect(table.getByText("Linked claims").closest("td")).toHaveClass("patterns");
    expect(table.getByText("Linked claims").closest(".tip")).toHaveTextContent("claims matched by a linked account");
  });

  it("states a group's facts from the served fields alone", () => {
    expect(groupFacts({ ...group, kind: "household", selected_count: 0, coordinated_claim_matches: 0, edges: [{ a: "a", b: "b", types: ["address"], coordinated_claim_matches: 0 }] })).toEqual([
      "shares an address",
      "no matched claims",
      "0 of 2 accounts in the review queue",
    ]);
  });
});
