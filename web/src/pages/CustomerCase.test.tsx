import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Case, type Customer, type Me } from "../api";
import { CustomerCase } from "./CustomerCase";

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
    gate_outcome: "HOLD", refunded_inr: 18250, claim_refunded_inr: 2400, primary_signals: [], contact: { region: "south" }, community: null, previous: null, earlier_decision: null,
    workflow: { state: "in_review", opened_by: "Ravi", opened_by_user_id: "usr-1", opened_at: "2026-09-10T05:00:00Z", decided_by: null, decided_at: null, outcome: null },
    basket_expectation: { actual_units: 33, purchased_units: 56, expected_units: 10.9, band_low: 4.9, band_high: 16.8, z: 4.2 },
    support_counts: { mature_sale_lines: 40, mature_requested_units: 33, mature_purchased_units: 56 },
    ...over,
  }) as unknown as Customer;
const fixture = (over: Record<string, unknown> = {}) =>
  ({
    world_id: "W5401", run_id: "run-1", dataset_id: "ds-1", model_id: "m-1", cutoff: "2026-09-09T18:29:59Z", customer: customer(), score_breakdown: null, rules_fired: [],
    signals: [signal("raw_return_rate", 0.59, "share"), signal("expected_return_rate", 0.19, "share"), signal("median_return_day", 9, "days"),
      signal("median_window_ratio", 0.267, "share of window"), signal("damage_reason_share", 0.171, "share of requested units")],
    styles: [{ style_id: "BB-JKT-02", name: "Brand B Jacket", category: "jacket", state: "targeting" }, { style_id: "BD-JNS-01", name: "Brand D Jeans", category: "jeans", state: "no_elevated_signal" }],
    wardrobing: { status: "no_elevated_signal", indicator_score: 10, signals: [], limitation: "An indicator cannot establish intent." },
    timeline: [], community: null, neighbors: [], reviews: [], history: [],
    memo: { status: "not_selected", reason: null, attempts: 0, model: null, generated_at: null },
    ...over,
  }) as unknown as Case;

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

describe("Investigation Details", () => {
  it("names the case in its header and opens on the evidence", async () => {
    await show(fixture());
    expect(screen.getByRole("heading", { level: 1, name: "Investigation Details" })).toBeInTheDocument();
    expect(screen.getAllByText(/CASE-260909-08645/).length).toBeGreaterThan(0);
    expect(screen.getByRole("tab", { name: "evidence" })).toHaveAttribute("aria-selected", "true");
    const glance = within(screen.getByRole("region", { name: "Case at a glance" }));
    expect(glance.getByText("Risk Score")).toBeInTheDocument();
    expect(glance.getByText(/Rank 12/)).toBeInTheDocument();
    for (const title of ["Why this score", "Investigation memo", "Expected vs actual returns", "Wardrobing indicator", "Case Summary"]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: /it is not a finding of misconduct/ })).toBeInTheDocument(); // behind the title's "i"
  });

  it("shows the returns as figures, a chart, timing and styles", async () => {
    await show(fixture(), "/runs/run-1/customers/W5401-C08645?tab=returns");
    const figures = within(screen.getByRole("region", { name: "Returns at a glance" }));
    expect(figures.getByText("Return Requests").parentElement).toHaveTextContent("33 / 56 units");
    expect(figures.getByText("Observed Return Rate").parentElement).toHaveTextContent("59%");
    expect(figures.getByText("Expected Return Rate").parentElement).toHaveTextContent("19%");
    expect(figures.getByText("vs Expected").parentElement).toHaveTextContent("3.0× expected");
    expect(figures.getByText("vs Expected").parentElement).toHaveTextContent("above the usual range");
    expect(screen.getByRole("img", { name: "Requested 33 units against 10.9 expected, usual range 4.9 - 16.8" })).toBeInTheDocument();
    expect(screen.getByText("Usual peer range").parentElement).toHaveTextContent("4.9 - 16.8");
    expect(screen.getByText("Median return time").closest(".signal")).toHaveTextContent("Day 9 after delivery");
    expect(screen.getByText("label of median_window_ratio").closest(".signal")).toHaveTextContent("26.7%");
    const styles = within(screen.getByRole("heading", { name: "Styles This Customer Returned or Claimed On" }).closest("section")!);
    expect(styles.getByRole("link", { name: "Brand B Jacket" })).toHaveAttribute("href", "/runs/run-1/styles/BB-JKT-02");
    expect(styles.getByText("Abuse target")).toBeInTheDocument();
    expect(styles.getByText("Normal")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Return behaviour" })).toBeInTheDocument();
  });

  it("says so when a customer returned within the usual range, and when there is nothing to expect yet", async () => {
    await show(fixture({ customer: customer({ basket_expectation: { actual_units: 9, purchased_units: 56, expected_units: 10.9, band_low: 4.9, band_high: 16.8, z: -0.3 } }) }),
      "/runs/run-1/customers/W5401-C08645?tab=returns");
    expect(screen.getByText("vs Expected").parentElement).toHaveTextContent("0.8× expected");
    expect(screen.getByText("vs Expected").parentElement).toHaveTextContent("within the usual range");
  });

  it("renders the linked accounts, history and notes tabs", async () => {
    await show(fixture());
    await userEvent.click(screen.getByRole("tab", { name: "linked accounts" }));
    expect(within(screen.getByRole("region", { name: "Linked accounts at a glance" })).getByText("Accounts in the group").parentElement).toHaveTextContent("none");
    await userEvent.click(screen.getByRole("tab", { name: "history" }));
    expect(screen.getByText(/This is the only scored dataset\./)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "notes" }));
    expect(screen.getByRole("heading", { name: "No entry yet" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add a note" })).toBeInTheDocument();
  });

  it("records a decision from the header's status button, in a dialog that needs a note", async () => {
    const append = vi.spyOn(api, "appendReview").mockResolvedValue({} as never);
    await show(fixture());
    expect(screen.getByText(/You opened this case/)).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /^Case status: In Review/ }));
    const dialog = within(screen.getByRole("dialog", { name: "Decision: CASE-260909-08645" }));
    expect(dialog.getByLabelText("Note (required with every action)")).toHaveFocus();
    await userEvent.click(dialog.getByRole("button", { name: "Escalate Case" }));
    expect(append).not.toHaveBeenCalled();
    expect(dialog.getByRole("alert")).toHaveTextContent("A note is required");
    await userEvent.type(dialog.getByLabelText("Note (required with every action)"), "Three claims in a week.");
    await userEvent.click(dialog.getByRole("button", { name: "Escalate Case" }));
    expect(append).toHaveBeenCalledWith("run-1", "W5401-C08645", expect.objectContaining({ kind: "escalate", disposition: "needs_investigation", note: "Three claims in a week." }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("Recorded (escalate).");
  });

  it("closes the dialog on Escape without recording anything", async () => {
    const append = vi.spyOn(api, "appendReview");
    await show(fixture());
    await userEvent.click(screen.getByRole("button", { name: /^Case status/ }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(append).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /^Case status/ })).toHaveFocus();
  });

  it("lets a reader without the reviewer role read the case and offers no decision", async () => {
    session.permissions = ["read"];
    await show(fixture());
    expect(screen.getByText(/you can read this case/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Case status/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Download case summary" })).not.toBeInTheDocument();
    expect(api.customers).not.toHaveBeenCalled();
  });

  it("pages through the reader's open investigations, and goes back to the queue for any other case", async () => {
    const open = ["W5401-C00001", "W5401-C08645", "W5401-C00003"].map((id) => customer({ customer_id: id }));
    await show(fixture(), "/runs/run-1/customers/W5401-C08645?tab=returns", open);
    const pager = within(await screen.findByRole("navigation", { name: "Your open investigations" }));
    expect(pager.getByText("2 of 3 investigations")).toBeInTheDocument();
    expect(pager.getByRole("link", { name: "Previous investigation" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C00001?tab=returns");
    expect(pager.getByRole("link", { name: "Next investigation" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C00003?tab=returns");
    expect(screen.getByRole("link", { name: /Back to Investigations/ })).toHaveAttribute("href", "/runs/run-1/investigations");
  });

  it("goes back to the Risk Queue for a case that is not one of the reader's open ones", async () => {
    await show(fixture());
    await waitFor(() => expect(api.customers).toHaveBeenCalled());
    expect(screen.getByRole("link", { name: /Back to Risk Queue/ })).toHaveAttribute("href", "/runs/run-1/customers");
    expect(screen.queryByRole("navigation", { name: "Your open investigations" })).not.toBeInTheDocument();
  });
});
