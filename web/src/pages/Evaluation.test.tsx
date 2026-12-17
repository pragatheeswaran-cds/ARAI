import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Experiment, type Metric } from "../api";
import { workerState } from "./Datasets";
import { Evaluation } from "./Evaluation";

// Every name and scope below is deliberately not the wording the report uses: the page must find numbers by
// code, ranking and slice alone (API contract 1.3.0).
const metric = (code: string, value: number | null, ranking: string | null, slice: string, over: Partial<Metric> = {}): Metric => ({
  code, ranking, slice, name: "reworded " + code, scope: "reworded scope", value, numerator: null, denominator: null, lower_95: null, upper_95: null, ...over,
});
const ranking = (id: string, slice: string, precision: number, household: number): Metric[] => [
  metric("precision", precision, id, slice, { numerator: precision * 1000, denominator: 1000 }),
  metric("recall", 0.6, id, slice),
  metric("review_rate.legit_heavy_returner", 0.07, id, slice),
  metric("review_rate.defective_product_buyer", 0.02, id, slice),
  metric("review_rate.benign_household", household, id, slice),
  metric("recall.temporary_use_return", 0.68, id, slice),
];
const report: Experiment = {
  summary: { experiment_id: "EXP", config_hash: "h", selection_status: "selected", selected_model_id: "m-0123456789abcdef0123", selected_candidate_id: "hgb_leaf15",
    final_test_status: "passed", git_sha: null, train_seeds: [], validation_seeds: [], test_seeds: [], demo_seeds: [5401], stress_seeds: [] },
  synthetic_only: true,
  baseline_metrics: ranking("raw_return_rate", "validation", 0.243, 0.031),
  candidates: [{ candidate_id: "hgb_leaf15", ordinal: 2, status: "passed", reasons: [], metrics: ranking("hgb_leaf15", "validation", 0.707, 0.019) }],
  per_world_metrics: [metric("precision", 0.252, "raw_return_rate", "world:W2201"), metric("precision", 0.703, "hgb_leaf15", "world:W2201")],
  sensitivity_metrics: [
    metric("precision", 0.972, "hgb_leaf15", "budget:0.01"), metric("recall", 0.174, "hgb_leaf15", "budget:0.01"),
    metric("precision", 0.325, "raw_return_rate", "budget:0.01"), metric("recall", 0.058, "raw_return_rate", "budget:0.01"),
    metric("precision", 0.715, "hgb_leaf15", "test"), metric("precision", 0.239, "raw_return_rate", "test"),
  ],
  style_metrics: [], wardrobing_metrics: [], coverage_limitations: ["A limitation in plain words."], report_only_evidence_metrics: true,
  reference_metrics: [
    ...ranking("analyst_rulebook", "validation", 0.353, 0.034),
    metric("calibration.best_supervised_precision", 0.694, null, "calibration", { lower_95: 0.75, upper_95: 0.85 }),
    metric("ablation.all", 0.694, "hgb_leaf15", "ablation"), metric("ablation.without_claims", 0.552, "hgb_leaf15", "ablation"),
    metric("ablation.without_timing", 0.561, "hgb_leaf15", "ablation"), metric("ablation.without_claims_and_timing", 0.384, "hgb_leaf15", "ablation"),
    metric("ablation.rule", 0.237, "raw_return_rate", "ablation"),
    metric("group_review_rate.repeat_genuine_claimant", 0.158, "hgb_leaf15", "honest_groups"),
    metric("group_review_rate.repeat_genuine_claimant", 0.067, "raw_return_rate", "honest_groups"),
    metric("group_review_rate.benign_household", 0.02, "hgb_leaf15", "honest_groups"),
    metric("group_review_rate.benign_household", 0.039, "raw_return_rate", "honest_groups"),
    metric("precision", 0.144, "raw_return_rate", "stress:W2505", { scope: "W2505: per-account action rate x0.5" }),
    metric("precision", 0.523, "hgb_leaf15", "stress:W2505"), metric("gate_passed", 1, "hgb_leaf15", "stress:W2505"),
    metric("precision", 0.441, "raw_return_rate", "stress:W2506", { scope: "W2506: per-account action rate x2" }),
    metric("precision", 0.846, "hgb_leaf15", "stress:W2506"), metric("gate_passed", 1, "hgb_leaf15", "stress:W2506"),
  ],
  error_account: [metric("errors.false_positives.count", 416, null, "validation")],
  difficulty_calibration: { calibrated: false, levers: [], record_ref: "records/x.md" },
};

const show = async (data: Experiment) => {
  vi.spyOn(api, "experiment").mockResolvedValue(data);
  render(
    <MemoryRouter initialEntries={["/experiments/EXP"]}>
      <Routes>
        <Route path="/experiments/:experimentId" element={<Evaluation />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByText("How often each ranking is right");
};

// the ranking table is two tables, so neither is cut off at laptop width
const quality = () => screen.getByRole("table", { name: "Precision, recall and gate of each ranking" });
const reviewed = () => screen.getByRole("table", { name: "Honest groups each ranking would send for review" });
const help = (text: RegExp) => screen.getByRole("button", { name: text });
/** Open a closed section of the page by its title. */
const unfold = async (title: string | RegExp) => userEvent.click(screen.getByRole("heading", { name: title }));
const CLOSED = ["Which labelled behaviours are found", "By benchmark dataset", "Honest customers sent for review", "Where the model is wrong", "Difficulty and what the result depends on",
  "Style signals and wardrobing indicator (report only)", "Limits", "Benchmark labels", "Run manifest"];

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.removeItem("arai.modelDetail");
});

describe("evaluation page", () => {
  it("finds every figure by code, ranking and slice, whatever the report calls it", async () => {
    await show(report);
    const scorecard = screen.getByRole("row", { name: /Boosted trees, 15 leaves.*Candidate model/ });
    expect(within(scorecard).getByText("70.7%")).toBeInTheDocument();
    expect(within(within(reviewed()).getByRole("row", { name: /Boosted trees, 15 leaves/ })).getByText("1.9%")).toBeInTheDocument(); // household review rate
    expect(within(quality()).getByRole("row", { name: /Analyst rulebook/ })).toHaveTextContent("35.3%");
    for (const title of ["Which labelled behaviours are found", "By benchmark dataset", "Where the model is wrong"]) await unfold(title);
    expect(within(screen.getByRole("row", { name: /Top 1%/ })).getByText("97.2% / 17.4%")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /^W2201/ })).getByText("70.3%")).toBeInTheDocument();
    expect(screen.getByText("Boosted trees, 15 leaves: precision")).toBeInTheDocument(); // the final test, named by the page
    expect(screen.getByText("416")).toBeInTheDocument(); // a count is shown as a count
  });

  it("leads with the selected model's precision and recall against the rule, and keeps the benchmark framing", async () => {
    await show(report);
    expect(screen.getByRole("heading", { level: 1, name: "Analytics" })).toBeInTheDocument();
    expect(screen.getByText("Model validation on a labelled benchmark.")).toBeInTheDocument();
    const precision = screen.getByText("Precision at the 5% budget").closest(".tile") as HTMLElement;
    expect(precision).toHaveTextContent("70.7%");
    expect(precision).toHaveTextContent("return-rate rule 24.3%");
    expect(screen.getByText("Recall at the 5% budget").closest(".tile")).toHaveTextContent("60.0%");
    // four headline tiles: validation, final test (which says whether the model was promoted), precision and recall
    expect(document.querySelectorAll(".tiles .tile")).toHaveLength(4);
    expect(screen.getByText("Final test").closest(".tile")).toHaveTextContent("passedPromoted to scoring");
    await unfold("Difficulty and what the result depends on");
    await unfold("Benchmark labels");
    // the calibration target is a range with a verdict in words, not a sentence in the metric's name
    const target = screen.getByText("reworded calibration.best_supervised_precision").closest(".pair") as HTMLElement;
    expect(target).toHaveTextContent("target 75% to 85%");
    expect(within(target).getByText("not met (below)")).toBeInTheDocument();
    // the labels stay behind the reveal button
    expect(screen.getByRole("button", { name: "Reveal benchmark labels" })).toBeInTheDocument();
    expect(screen.queryByText("Customers labelled as return abuse in the benchmark")).toBeNull();
  });

  it("leads with what the result depends on and whom the model wrongly reviews", async () => {
    await show(report);
    // the floor without the two sharp signal families is said on the closed section, and drawn inside it
    expect(screen.getByRole("heading", { name: "Difficulty and what the result depends on" }).closest("summary")).toHaveTextContent("without claim and timing features 38.4%");
    expect(screen.queryByText("reworded ablation.without_claims")).toBeNull(); // closed until asked for
    await unfold("Difficulty and what the result depends on");
    await unfold("Honest customers sent for review");
    // one sentence up front; what it used to restate is drawn below, and the explanations sit beside those figures
    expect(screen.getByText("Benchmark result, not live performance: quote the gap to the rule, not the level.")).toBeInTheDocument();
    expect(screen.queryByText(/Read this first/)).toBeNull();
    expect(screen.getByText("reworded ablation.without_claims").closest(".pair")).toHaveTextContent("55.2%");
    expect(screen.getByText("reworded ablation.without_claims_and_timing").closest(".pair")).toHaveTextContent("38.4%");
    expect(help(/more often than the rule does, and the gate has no check for them/)).toBeInTheDocument();
    expect(help(/Across these tests the model's precision runs from 52% to 85%/)).toBeInTheDocument();
    expect(help(/how sharp is a setting of the benchmark/)).toBeInTheDocument();
    const group = screen.getByRole("row", { name: /Two or more genuinely failed deliveries/ });
    expect(within(group).getByText("model reviews this group more often than the rule")).toBeInTheDocument();
    expect(within(screen.getByRole("row", { name: /Household members \(gate group\)/ })).queryByText(/more often/)).toBeNull();
    expect(screen.getByRole("row", { name: /Two or more genuinely failed deliveries/ })).not.toHaveTextContent("(gate group)");
    expect(screen.queryByRole("columnheader", { name: /Repeat genuine claimants reviewed/ })).toBeNull(); // not a gate group here
    expect(within(reviewed()).getAllByRole("columnheader")).toHaveLength(4); // the ranking and the three gate groups of this experiment
    expect(within(quality()).getAllByRole("columnheader")).toHaveLength(4);
    // a stress test is drawn: the model's precision as the bar's number, the rule beside it, and the gate in words
    const stress = screen.getByRole("group", { name: /W2505: per-account action rate x0.5/ });
    expect(within(stress).getByText("52.3%")).toBeInTheDocument();
    expect(within(stress).getByText("rule 14.4%")).toBeInTheDocument();
    expect(within(stress).getByText("passed")).toBeInTheDocument();
  });

  it("says so when the dependence and stress steps were not run, instead of showing blanks as results", async () => {
    await show({ ...report, reference_metrics: report.reference_metrics.filter((m) => m.slice === "validation" || m.slice === "calibration") });
    await unfold("Honest customers sent for review");
    expect(screen.getAllByText(/Not measured for this experiment yet/)).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Difficulty and what the result depends on" }).closest("summary")).not.toHaveTextContent(/without/); // no figure, so none is quoted
  });

  it("keeps the background sections closed for an analyst and opens them with Model detail on", async () => {
    await show(report);
    for (const title of CLOSED) expect(screen.getByRole("heading", { name: title }).closest("details")).not.toHaveAttribute("open");
    expect(screen.queryByText("A limitation in plain words.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reveal benchmark labels" })).toBeNull();
    // the ranking tables and the stress tests are never closed
    expect(quality()).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /W2505: per-account action rate x0.5/ })).toBeInTheDocument();
    await unfold("Limits");
    expect(screen.getByText("A limitation in plain words.")).toBeInTheDocument();
    await unfold("Limits");
    expect(screen.queryByText("A limitation in plain words.")).toBeNull();
  });

  it("opens every section when Model detail is on", async () => {
    window.localStorage.setItem("arai.modelDetail", "1");
    await show(report);
    for (const title of CLOSED) expect(screen.getByRole("heading", { name: title }).closest("details")).toHaveAttribute("open");
    expect(screen.getByText("A limitation in plain words.")).toBeInTheDocument();
    expect(screen.getByText("Experiment").closest(".signal")).toHaveTextContent("EXP");
  });
});

describe("evaluation page, experiment with a gate leg for repeat genuine claimants", () => {
  const gated: Experiment = {
    ...report,
    baseline_metrics: [...report.baseline_metrics, metric("review_rate.repeat_genuine_claimant", 0.067, "raw_return_rate", "validation")],
    candidates: [{ ...report.candidates[0], candidate_id: "hgb_leaf15_w6",
      metrics: [...ranking("hgb_leaf15_w6", "validation", 0.75, 0.017), metric("review_rate.repeat_genuine_claimant", 0.049, "hgb_leaf15_w6", "validation")] }],
    summary: { ...report.summary, selected_candidate_id: "hgb_leaf15_w6" },
    reference_metrics: report.reference_metrics.map((m) =>
      m.code === "group_review_rate.repeat_genuine_claimant" && m.ranking !== "raw_return_rate" ? { ...m, value: 0.049, ranking: "hgb_leaf15_w6" } : m),
  };
  it("shows the fourth leg in the scorecard and says the group is gated and weighted", async () => {
    await show(gated);
    await unfold("Honest customers sent for review");
    expect(screen.getByRole("columnheader", { name: /Repeat genuine claimants reviewed/ })).toBeInTheDocument();
    const row = within(reviewed()).getByRole("row", { name: /repeat claimants weighted x6/ });
    expect(within(row).getByText("4.9%")).toBeInTheDocument();
    expect(help(/are a gate group, and the model was trained to weigh them more heavily, which uses benchmark labels that live data would not have/)).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /Two or more genuinely failed deliveries/ })).toHaveTextContent("(gate group)");
  });
  it("shows the fifth leg, for customers with one genuine failure, when the experiment has it", async () => {
    const five: Experiment = {
      ...gated,
      baseline_metrics: [...gated.baseline_metrics, metric("review_rate.one_genuine_failure", 0.05, "raw_return_rate", "validation")],
      candidates: [{ ...gated.candidates[0], candidate_id: "hgb_leaf15_w6_s3",
        metrics: [...gated.candidates[0].metrics.map((m) => ({ ...m, ranking: "hgb_leaf15_w6_s3" })),
          metric("review_rate.one_genuine_failure", 0.015, "hgb_leaf15_w6_s3", "validation")] }],
      summary: { ...gated.summary, selected_candidate_id: "hgb_leaf15_w6_s3" },
    };
    await show(five);
    expect(screen.getByRole("columnheader", { name: /One genuine failure reviewed/ })).toBeInTheDocument();
    const row = within(reviewed()).getByRole("row", { name: /repeat claimants x6, one failure x3/ });
    expect(within(row).getByText("1.5%")).toBeInTheDocument();
  });
});

describe("evaluation page, wording and colour", () => {
  it("never calls a customer abusive, and keeps orange out of the curves", async () => {
    window.localStorage.setItem("arai.modelDetail", "1"); // every section open, so every word on the page is read
    await show(report);
    expect(document.body.textContent).not.toMatch(/abusive|abused returns|abusing returns|\(ring\)/i);
    expect(screen.getByText("Coordinated group claims")).toBeInTheDocument();
    expect(help(/the share labelled as return abuse in the benchmark\. The line on a bar is the return-rate rule/)).toBeInTheDocument();
    expect(document.querySelector("th[title], td[title], .badge[title]")).toBeNull(); // help is an Info, never only a title
    const source = await import("./Evaluation.tsx?raw").then((m) => m.default as string);
    expect(source).not.toMatch(/#eb6834|#fcfcfb|#898781|#52514e/);
  });
});

describe("worker state", () => {
  it("tells a working worker from a silent one and from none", () => {
    expect(workerState(1.4)).toBe("Running");
    expect(workerState(400)).toMatch(/Not seen for 400 seconds/);
    expect(workerState(null)).toMatch(/No worker has reported/);
  });
});
