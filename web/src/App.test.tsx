import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import type { Customer, ExperimentSummary, Health } from "./api";
import { fallbackReason, signInMessage } from "./App";
import { eventDetail } from "./pages/People";
import { CustomerTable } from "./components/CustomerTable";
import { ist, percent } from "./components/ui";

const health = (over: Partial<Health>): Health => ({
  alive: true, scoring_ready: true, promoted_model_ready: false, model_kind: "baseline_fallback", queue_depth: 0, worker_seconds_since_seen: 1, ...over,
});
const summary = (over: Partial<ExperimentSummary>): ExperimentSummary => ({
  experiment_id: "EXP", config_hash: "h", selection_status: "selected", selected_model_id: null, selected_candidate_id: "hgb_leaf15",
  final_test_status: "not_run", git_sha: null, train_seeds: [], validation_seeds: [], test_seeds: [], demo_seeds: [], stress_seeds: [], ...over,
});
const customer = (over: Partial<Customer>): Customer => ({
  customer_id: "W1-C1", eligibility_status: "eligible", raw_score: 1.2, risk_score: 97.3, rank: 3, selected_for_review: true, baseline_rank: 40,
  baseline_selected: false, support_counts: { mature_sale_lines: 9, mature_purchased_units: 10, mature_requested_units: 4, all_requested_units: 5 },
  evidence_tags: ["repeat_claims"], wardrobing_status: "no_elevated_signal", latest_disposition: null, basket_expectation: null, cleared_reason: null, community: null, tier: "HIGH", gate_outcome: "HOLD", primary_signals: [],
  workflow: { state: "new", outcome: null, opened_by: null, opened_by_user_id: null, opened_at: null, decided_by: null, decided_at: null }, previous: null, earlier_decision: null, contact: { region: null, email: null, phone: null }, ...over,
});

describe("fallback banner", () => {
  it("is absent when a promoted model is ready", () => {
    expect(fallbackReason(health({ promoted_model_ready: true, model_kind: "supervised" }), summary({}))).toBeNull();
  });
  it("tells a missing selection from a failed gate and from a failed test", () => {
    expect(fallbackReason(health({}), null)).toMatch(/selection has not been completed/);
    expect(fallbackReason(health({}), summary({ selection_status: "no_selected_model" }))).toMatch(/No candidate passed/);
    expect(fallbackReason(health({}), summary({ final_test_status: "failed" }))).toMatch(/failed its final test/);
    expect(fallbackReason(health({}), summary({ final_test_status: "not_run" }))).toMatch(/final test has not been run/);
  });
  it("says scoring is blocked when no bundle is valid", () => {
    expect(fallbackReason(health({ scoring_ready: false, model_kind: null }), summary({}))).toMatch(/Scoring is blocked/);
  });
});

describe("customer table", () => {
  const show = (fallback: boolean, rows: Customer[], showRule = true, more: { compact?: boolean; from?: string } = {}) =>
    render(
      <MemoryRouter>
        <CustomerTable runId="run-1" customers={rows} fallback={fallback} showRule={showRule} {...more} />
      </MemoryRouter>,
    );
  const heading = (name: RegExp) => screen.queryByRole("columnheader", { name });
  const headings = () => screen.getAllByRole("columnheader").map((th) => (th.textContent ?? "").replace(/i$/, ""));
  const inReview = (over: Partial<Customer["workflow"]> = {}): Customer["workflow"] => ({
    state: "in_review", outcome: null, opened_by: "Priya", opened_by_user_id: "usr-priya", opened_at: new Date(Date.now() - 6 * 86_400_000 - 3_600_000).toISOString(), decided_by: null, decided_at: null, ...over,
  });

  it("shows the return-rate rule beside the model rank with neutral wording", () => {
    show(false, [customer({})]);
    expect(heading(/^Return-rate rule/)).toBeInTheDocument();
    expect(screen.getByText("not selected by the rule")).toBeInTheDocument();
    expect(screen.queryByText(/caught|missed|fraud|suspect|abuser/i)).toBeNull();
  });
  it("leaves the return-rate rule out of the analyst view until model detail is switched on (AM-80)", () => {
    window.localStorage.removeItem("arai.modelDetail");
    const first = show(false, [customer({})], false);
    expect(heading(/^Return-rate rule/)).toBeNull();
    first.unmount();
    window.localStorage.setItem("arai.modelDetail", "1");
    show(false, [customer({})], false);
    expect(heading(/^Return-rate rule/)).toBeInTheDocument();
    window.localStorage.removeItem("arai.modelDetail");
  });
  it("puts case and customer in one column, and status and next step before the money, with 48px bars", () => {
    show(false, [customer({ refunded_inr: 100 })], false);
    expect(headings()).toEqual(["Rank", "Case", "Score", "Level", "Patterns", "Status", "Next step", "Return rate", "Refunded (INR)", "Linked"]);
    expect(document.querySelector("table.cases-table")?.closest(".tablewrap")).not.toBeNull();
    const bars = [...document.querySelectorAll<HTMLElement>("tbody .meter.inline")];
    expect(bars.length).toBe(2);
    for (const bar of bars) expect(bar.style.width).toBe("48px");
    // the phone layout drops this column by its class
    expect(document.querySelectorAll(".col-patterns").length).toBe(2);
  });
  it("gives every column heading its help as a button, never as a title attribute", () => {
    show(false, [customer({ claim_refunded_inr: 50, refunded_inr: 100, primary_signals: [{ tag: "late_returns", label: "Two or more late returns", family: "timing", value: 4, denominator: 13, unit: "of return lines" }] })]);
    for (const th of screen.getAllByRole("columnheader")) expect(within(th).getByRole("button", { name: /^Help: / })).toBeInTheDocument();
    expect(document.querySelectorAll("table [title]").length).toBe(0);
  });
  it("keeps a row short: short pattern names, their numbers in a bubble that keyboard and touch reach (AM-80)", async () => {
    show(false, [
      customer({
        primary_signals: [{ tag: "late_returns", label: "Two or more late returns", family: "timing", value: 4, denominator: 13, unit: "of return lines" }],
      }),
    ]);
    const chip = screen.getByText("Late returns");
    const tip = chip.closest(".tip") as HTMLElement;
    expect(tip).toHaveAttribute("tabindex", "0");
    expect(tip).toHaveTextContent(/Two or more late returns: 4 of 13/); // in the page for a screen reader
    expect(document.querySelector(".info-tip")).toBeNull();
    await userEvent.tab();
    while (document.activeElement !== tip && document.activeElement !== document.body) await userEvent.tab();
    expect(document.activeElement).toBe(tip);
    expect(document.querySelector(".info-tip")).toHaveTextContent(/Two or more late returns: 4 of 13/);
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector(".info-tip")).toBeNull();
    await userEvent.click(chip); // a tap
    expect(document.querySelector(".info-tip")).toHaveTextContent(/Two or more late returns: 4 of 13/);
  });
  it("opens the case page from the case, and from the customer ID where there is no case", () => {
    show(false, [customer({}), customer({ customer_id: "W1-C2", selected_for_review: false, workflow: { ...customer({}).workflow, state: "auto_logged" } })], false);
    expect(screen.getByRole("link", { name: /^CASE-/ })).toHaveAttribute("href", "/runs/run-1/customers/W1-C1");
    expect(screen.getByRole("link", { name: "W1-C2" })).toHaveAttribute("href", "/runs/run-1/customers/W1-C2");
    expect(screen.queryByText("W1-C1")).toBeNull(); // the case's name carries the customer's number
  });
  it("carries the list it is shown in to the case page as from", () => {
    show(false, [customer({})], false, { from: "view=queue&state=new" });
    expect(screen.getByRole("link", { name: /^CASE-/ })).toHaveAttribute("href", "/runs/run-1/customers/W1-C1?from=view%3Dqueue%26state%3Dnew");
  });
  it("draws the return rate against the basket's expected rate only where the API serves one", () => {
    const first = show(false, [customer({ basket_expectation: { actual_units: 4, purchased_units: 10, expected_units: 2.1, sd: 1, band_low: 0.1, band_high: 4.1, z: 1.9 } })], false);
    expect(heading(/^Return rate/)).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText("expected 21%")).toBeInTheDocument();
    expect(screen.getByText("40%")).toHaveTextContent(/4 of 10 units on 9 mature sale lines \/ 2\.1 units expected/);
    expect(document.querySelectorAll("tbody .meter-mark").length).toBe(1);
    first.unmount();
    show(false, [customer({})], false);
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.queryByText(/expected \d+%/)).toBeNull();
    expect(document.querySelectorAll("tbody .meter-mark").length).toBe(0);
  });
  it("puts the contact under the customer, muted, for the list a customer is looked up in: no extra column", () => {
    render(
      <MemoryRouter>
        <CustomerTable runId="run-1" customers={[customer({ contact: { region: "south", email: "a@example.test", phone: "9000000001" } })]} fallback={false} contact />
      </MemoryRouter>,
    );
    const under = document.querySelector("tbody td.case small.under")!;
    expect(under).toHaveTextContent("a@example.test · 9000000001 · south");
    expect(screen.getByText("a@example.test")).toHaveClass("nowrap"); // the line breaks between its parts, never inside one
    expect(headings()).toEqual(["Rank", "Case", "Score", "Level", "Patterns", "Status", "Next step", "Return rate", "Refunded (INR)", "Linked"]);
  });
  it("keeps a row to two lines: two patterns and a count of the rest, the holder and an earlier decision on one muted line", () => {
    const signal = (tag: string, family: "claims" | "timing") => ({ tag, label: tag, family, value: 2, denominator: 5, unit: "of return lines" });
    show(false, [
      customer({
        primary_signals: [signal("linked_claims", "claims"), signal("repeat_claims", "claims"), signal("late_returns", "timing")],
        workflow: inReview({ opened_at: null }),
        earlier_decision: { state: "closed", outcome: "cleared", decided_by: "Meera", decided_at: "2026-09-12T10:00:00Z", cutoff: "2026-09-09T18:29:59Z" },
      }),
    ], false);
    const patterns = document.querySelector("tbody td.patterns")!;
    expect(patterns.querySelectorAll(".chip:not(.more)").length).toBe(2);
    expect(patterns.querySelector(".chip.more")).toHaveTextContent("+1");
    expect(patterns.querySelector(".tip")).toHaveTextContent(/late_returns: 2 of 5/); // the third is in the bubble and read out
    const status = document.querySelector("tbody td.status")!;
    expect(status.querySelectorAll(".badge").length).toBe(1);
    expect(status.querySelectorAll("small").length).toBe(1);
    expect(status.querySelector("small")).toHaveTextContent("Priya · earlier: cleared");
    for (const cell of document.querySelectorAll("tbody td")) expect(cell.querySelectorAll("small").length).toBeLessThanOrEqual(1);
  });
  it("hides the comparison under baseline fallback and relabels the score", () => {
    show(true, [customer({})]);
    expect(heading(/^Return-rate rule/)).toBeNull();
    expect(heading(/^Return-rate percentile/)).toBeInTheDocument();
  });
  it("shows the served tier, next step, chips and linked group with their wording", () => {
    show(false, [
      customer({
        gate_outcome: "ESCALATE",
        primary_signals: [{ tag: "repeat_claims", label: "Two or more transaction claims", family: "claims", value: 3, denominator: 5, unit: "of return lines" }],
        community: { id: "W1-L1", kind: "ring", size: 4 },
      }),
    ]);
    expect(screen.getByText("High")).toBeInTheDocument();
    expect(screen.getByText("Escalate")).toBeInTheDocument();
    expect(screen.getByText("Repeat claims").closest(".tip")).toHaveTextContent(/Two or more transaction claims: 3 of 5/);
    expect(screen.getByRole("link", { name: "4 accounts: open linked-account group W1-L1" })).toHaveAttribute("href", "/runs/run-1/customers?view=groups&group=W1-L1");
    expect(screen.getByText("coordinated group")).toBeInTheDocument();
    expect(screen.queryByText("ring")).toBeNull();
    expect(screen.getByText("Not started")).toBeInTheDocument();
    expect(screen.queryByText(/probability|fraud/i)).toBeNull();
  });
  it("says who holds a case and for how long, and drops the next step once a review has started", () => {
    show(false, [
      customer({ gate_outcome: "ESCALATE", workflow: inReview() }),
      customer({ customer_id: "W1-C2", gate_outcome: "ESCALATE", workflow: inReview({ state: "escalated", opened_by: "Asha", opened_at: new Date().toISOString() }) }),
      customer({ customer_id: "W1-C3", gate_outcome: "ESCALATE", workflow: inReview({ state: "closed", outcome: "not_confirmed", decided_by: "Meera", decided_at: "2026-10-16T10:00:00Z" }) }),
    ], false);
    expect(screen.getByText("Priya · 6 days")).toBeInTheDocument();
    expect(screen.getByText("Asha · today")).toBeInTheDocument();
    expect(screen.getByText("by Meera")).toBeInTheDocument();
    expect(screen.getByText("not confirmed")).toBeInTheDocument();
    expect(screen.getByText("Priya · 6 days").closest(".tip")).toHaveTextContent(/opened by Priya; no note yet/);
    expect(screen.queryByText("Escalate")).toBeNull(); // advice for a case nobody has started
    expect(heading(/^Next step/)).toBeInTheDocument(); // the column stays, so the list does not jump
  });
  it("in a compact list shows the status where no listed case has a next step left", () => {
    const first = show(false, [customer({ workflow: inReview({ state: "escalated" }) })], false, { compact: true });
    expect(headings()).toEqual(["Rank", "Case", "Score", "Level", "Patterns", "Status", "Return rate"]);
    first.unmount();
    show(false, [customer({})], false, { compact: true });
    expect(headings()).toEqual(["Rank", "Case", "Score", "Level", "Patterns", "Next step", "Return rate"]);
  });
  it("marks what changed since the previous dataset, only where the API serves one", () => {
    const previous = { cutoff: "2026-09-09T18:29:59Z", run_id: "run-0", present: true, rank: 3, risk_score: 99, selected_for_review: true, workflow_state: null };
    const first = show(false, [customer({})], false);
    expect(screen.queryByText(/was #|^new$/)).toBeNull();
    first.unmount();
    show(false, [
      customer({ rank: 1, previous }),
      customer({ customer_id: "W1-C2", rank: 2, previous: { ...previous, rank: 40, selected_for_review: false } }),
      customer({ customer_id: "W1-C3", rank: 3, previous, earlier_decision: { state: "closed", outcome: "cleared", decided_by: "Meera", decided_at: "2026-09-12T10:00:00Z", cutoff: "2026-09-09T18:29:59Z" } }),
    ], false);
    expect(screen.getByText("was #3")).toBeInTheDocument();
    expect(screen.getByText("was #40").closest("small")).toHaveTextContent("new · was #40");
    expect(screen.getAllByText(/was #/).length).toBe(2); // a rank that did not move is not repeated
    expect(screen.getByText("earlier: cleared")).toBeInTheDocument();
  });
  it("names a cleared heavy returner under the customer, muted, with its templated reason behind an i", () => {
    render(
      <MemoryRouter>
        <CustomerTable
          runId="run-1"
          customers={[customer({ selected_for_review: false, tier: "LOW", gate_outcome: "WARNING", cleared_reason: "size_bracketing", risk_score: 60, rank: 400 })]}
          fallback={false}
          run={{ heavy_returner_cutoff: 0.3 } as unknown as import("./api").Run}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("cleared heavy returner").closest("small")).toHaveClass("under"); // the second line, so the column stays as wide as an id
    expect(screen.getByRole("button", { name: "Help: Not selected: size bracketing · consistent with the basket" })).toBeInTheDocument();
    expect(document.querySelectorAll("tbody td.case .badge").length).toBe(0);
    expect(screen.getByText("Warning")).toBeInTheDocument();
  });
  it("shows an unranked customer as insufficient history, never as low risk", () => {
    show(false, [customer({ eligibility_status: "insufficient_history", rank: null, risk_score: null, raw_score: null, baseline_rank: null,
      selected_for_review: false, tier: null, gate_outcome: null })]);
    expect(screen.getByText("insufficient history")).toBeInTheDocument();
    expect(screen.getByText("not ranked")).toBeInTheDocument();
    expect(within(heading(/^Rank/)!).getByRole("button", { name: /fewer than 3 mature sale lines/ })).toBeInTheDocument();
    expect(screen.queryByText(/low risk/i)).toBeNull();
  });
});

describe("formatting", () => {
  it("shows a missing ratio as n/a, never as zero", () => {
    expect(percent(null)).toBe("n/a");
    expect(percent(0.5)).toBe("50.0%");
  });
  it("shows stored UTC times in India Standard Time", () => {
    expect(ist("2026-09-09T18:29:59Z")).toBe("09 Sept 2026, 23:59 IST");
  });
});

describe("single sign-on refusals", () => {
  it("names the cause the server gives, and never shows a bare code", () => {
    expect(signInMessage("no_role")).toContain("none of the ARAI groups");
    expect(signInMessage("sign_in_expired")).toContain("ten minutes");
    expect(signInMessage("single_sign_on_unavailable")).toContain("cannot be reached");
    expect(signInMessage("user_disabled")).toContain("disabled");
    expect(signInMessage("something_new")).toBe("The sign-in did not complete. Please try again.");
  });
});

describe("the sign-in log", () => {
  it("says what happened in words, from the entry's detail", () => {
    expect(eventDetail({ kind: "user_disabled", detail: { by: "u1", by_name: "Admin", sessions_ended: 2, reason: "left the team" } })).toBe(
      "by Admin / 2 sessions ended / reason: left the team",
    );
    expect(eventDetail({ kind: "role_change", detail: { from: ["reviewer (keycloak_group)"], to: [] } })).toBe("from reviewer (keycloak_group) to no role");
    expect(eventDetail({ kind: "refused", detail: { status: 403, permission: "administer", path: "/api/v1/admin/users" } })).toBe(
      "403 / needs administer / /api/v1/admin/users",
    );
    expect(eventDetail({ kind: "session_ended", detail: { reason: "max_age" } })).toBe("max age");
  });
});
