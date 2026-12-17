import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, type Dataset, type Health, type Run } from "../api";
import { CONTRACT, Datasets, REQUIRED, flowStage, refusalReason, stagesTaken } from "./Datasets";

// who is signed in and which runs exist come from the app shell; the page is tested without it
const shell = vi.hoisted(() => ({ permissions: ["read", "manage"] as string[], runs: [] as unknown[] }));
vi.mock("../App", () => ({
  useWorkspace: () => ({ health: null, runs: shell.runs, run: null, dataset: null, experiment: null, fallback: false, reload: () => {}, reloading: false, choose: () => {} }),
  useSession: () => ({ me: { user_id: "usr-1", display_name: "Meera", roles: ["admin"] }, can: (permission: string) => shell.permissions.includes(permission), signOut: () => {} }),
}));

const health: Health = { alive: true, scoring_ready: true, promoted_model_ready: true, model_kind: "supervised", queue_depth: 0, worker_seconds_since_seen: 1 };
const dataset = (over: Partial<Dataset> = {}): Dataset => ({
  dataset_id: "ds-1", world_id: "W5401", manifest_hash: "abcdef0123456789abcdef", schema_version: "1.0", cutoff: "2026-09-09T18:29:59Z", history_start: "2026-03-01",
  purpose: "demo", validation_status: "accepted", customer_count: 9000, ...over,
});
const file = (name: string) => new File([name === "manifest.json" ? '{"world_id":"W5401"}' : "a,b\n1,2\n"], name);
const all = () => REQUIRED.map(file);

const show = async (registered: Dataset[] = []) => {
  vi.spyOn(api, "datasets").mockResolvedValue({ items: registered, next_cursor: null });
  vi.spyOn(api, "health").mockResolvedValue(health);
  render(
    <MemoryRouter>
      <Datasets />
    </MemoryRouter>,
  );
  await screen.findByText("Reachable");
};
const picker = () => screen.getByLabelText("Choose dataset files") as HTMLInputElement;
const register = () => screen.getByRole("button", { name: "Validate and register" });
const required = () => screen.getByRole("list", { name: "Required files" });

beforeEach(() => {
  shell.permissions = ["read", "manage"];
  shell.runs = [];
});
afterEach(() => vi.restoreAllMocks());

describe("uploading a dataset", () => {
  it("blocks the upload while the selection is incomplete and names what is missing and what is not expected", async () => {
    const post = vi.spyOn(api, "registerDataset");
    await show();
    expect(register()).toBeDisabled();
    expect(screen.getByText("No file chosen yet")).toBeInTheDocument();

    await userEvent.upload(picker(), [...all().filter((f) => f.name !== "sales_order.csv" && f.name !== "manifest.json"), file("returns_old.csv")]);
    expect(screen.getByText("6 of 8 added / 1 not expected")).toBeInTheDocument();
    const rows = within(required()).getAllByRole("listitem");
    const state = (name: string) => rows.find((row) => within(row).queryByText(name))!;
    expect(state("sales_order.csv")).toHaveTextContent("missing");
    expect(state("manifest.json")).toHaveTextContent("missing");
    expect(state("return_order.csv")).toHaveTextContent("added");
    expect(within(screen.getByRole("list", { name: "Files not expected" })).getByText("returns_old.csv")).toBeInTheDocument();
    expect(register()).toBeDisabled();
    fireEvent.submit(screen.getByRole("form", { name: "Upload a dataset" })); // however the form is sent, nothing leaves
    expect(await screen.findByRole("alert")).toHaveTextContent(/^Nothing was uploaded\.$/); // the two lists above already name the files
    expect(post).not.toHaveBeenCalled();
  });

  it("takes the files in more than one go, by picker and by drop, lets one be removed, and enables the upload at exactly eight", async () => {
    await show();
    await userEvent.upload(picker(), all().slice(0, 5));
    expect(screen.getByText("5 of 8 added")).toBeInTheDocument();
    fireEvent.drop(screen.getByTestId("dropzone"), { dataTransfer: { files: [...all().slice(5), file("notes.txt")] } });
    expect(screen.getByText("8 of 8 added / 1 not expected")).toBeInTheDocument();
    expect(register()).toBeDisabled(); // a ninth file is not sent along silently
    await userEvent.click(screen.getByRole("button", { name: "Remove notes.txt" }));
    expect(register()).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Remove sku_master.csv" }));
    expect(screen.getByText("7 of 8 added")).toBeInTheDocument();
    expect(register()).toBeDisabled();
  });

  it("posts the manifest as text and the seven tables as files, then offers the next step", async () => {
    const post = vi.spyOn(api, "registerDataset").mockResolvedValue(dataset());
    const run = vi.spyOn(api, "submitRun").mockResolvedValue({ run_id: "run-1", dataset_id: "ds-1", world_id: "W5401", cutoff: "2026-09-09T18:29:59Z", status: "queued", stage: "queued", progress: 0, stage_log: [] } as unknown as Run);
    await show();
    await userEvent.upload(picker(), all());
    await userEvent.click(register());
    await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
    const form = post.mock.calls[0][0];
    expect(form).toBeInstanceOf(FormData);
    expect(form.get("manifest")).toBe('{"world_id":"W5401"}');
    expect([...form.keys()].sort()).toEqual(["customer_master", "manifest", "reason_code", "return_order", "return_order_line", "sales_order", "sales_order_line", "sku_master"]);
    for (const table of ["customer_master", "sku_master", "reason_code", "sales_order", "sales_order_line", "return_order", "return_order_line"]) {
      const part = form.get(table) as File;
      expect(part).toBeInstanceOf(File);
      expect(part.name).toBe(table + ".csv");
    }
    expect(await screen.findByText(/W5401, data as of 09 Sept? 2026, is registered/)).toBeInTheDocument();
    expect(screen.getByText("No file chosen yet")).toBeInTheDocument(); // the selection is cleared for the next dataset
    await userEvent.click(screen.getByRole("button", { name: "Score it now" }));
    expect(run).toHaveBeenCalledWith("ds-1", expect.any(String), undefined);
  });

  it("shows the server's reasons when it refuses the dataset, and keeps the files so one can be replaced", async () => {
    vi.spyOn(api, "registerDataset").mockRejectedValue(
      new ApiError(422, {
        error_code: "dataset_invalid", message: "The dataset failed validation.", request_id: "req-9",
        details: [
          { rule_id: "reference.unknown_sku", table: "sales_order_line", row_key: "SO-1001/2", count: 14 },
          { rule_id: "manifest.hash_mismatch", table: "return_order", row_key: null, count: 1 },
        ],
      }),
    );
    await show();
    await userEvent.upload(picker(), all());
    await userEvent.click(register());
    const refusal = await screen.findByRole("alert");
    expect(refusal).toHaveTextContent("The dataset failed validation.");
    expect(refusal).toHaveTextContent("Nothing was stored. Error code dataset_invalid / request req-9");
    const reason = within(refusal).getByRole("row", { name: /sales_order_line\.csv/ });
    expect(reason).toHaveTextContent("reference: unknown sku");
    expect(reason).toHaveTextContent("SO-1001/2");
    expect(reason).toHaveTextContent("14");
    expect(within(refusal).getByRole("row", { name: /return_order\.csv/ })).toHaveTextContent("manifest: hash mismatch");
    expect(screen.getByText("8 of 8 added")).toBeInTheDocument();
    expect(within(required()).getAllByText("1 reason below")).toHaveLength(2);
    expect(reason).not.toHaveAttribute("title");
    expect(register()).toBeEnabled(); // the same eight can be sent again after a fix on the server side
  });
});

describe("a refusal in words", () => {
  it("turns the validator's rule ids into what is wrong and what to do, and keeps the code and the request id", async () => {
    vi.spyOn(api, "registerDataset").mockRejectedValue(
      new ApiError(422, {
        error_code: "dataset_rejected", message: "The dataset was rejected: 3 rules are not met.", request_id: "req-7",
        details: [
          { rule_id: "F001", table: "return_order_line", row_key: "RO-9001|1", count: 4 },
          { rule_id: "M002", table: "sales_order", row_key: "sales_order.csv", count: 1 },
          { rule_id: "X999", table: "sku_master", row_key: null, count: 2 },
        ],
      }),
    );
    await show();
    await userEvent.upload(picker(), all());
    await userEvent.click(register());
    const refusal = await screen.findByRole("alert");
    expect(refusal).toHaveTextContent("Error code dataset_rejected / request req-7");
    const lines = within(refusal).getByRole("row", { name: /return_order_line\.csv/ });
    expect(lines).toHaveTextContent("4 return lines point to a return that is not in return_order.csv, a reason code that is not in reason_code.csv, or an order line that is not in sales_order_line.csv (first: RO-9001|1).");
    expect(lines).toHaveTextContent("Re-export all eight files together, from the same moment. Rule F001");
    expect(within(refusal).getByRole("row", { name: /sales_order\.csv/ })).toHaveTextContent("sales_order.csv is not the file manifest.json describes");
    expect(within(refusal).getByRole("row", { name: /sku_master\.csv/ })).toHaveTextContent("X999"); // an unknown rule keeps its plain text
  });

  it("writes singular and plural, and knows every rule the validator can answer with", () => {
    expect(refusalReason({ rule_id: "K001", table: "sales_order", row_key: "SO-1", count: 1 })!.what).toBe("1 order in sales_order.csv repeats a key that must be unique (first: SO-1).");
    expect(refusalReason({ rule_id: "S002", table: "sku_master", row_key: "brand", count: 1 })!.what).toBe("1 required column is missing from sku_master.csv (first: brand).");
    expect(refusalReason({ rule_id: "F001", table: "sales_order", row_key: null, count: 1 })!.what).toBe("1 order names a customer that is not in customer_master.csv, or has no line in sales_order_line.csv.");
    expect(refusalReason({ rule_id: "A002", table: "return_order_line", row_key: null, count: 1 })!.what).toMatch(/^1 return line has a refund that does not add up/);
    expect(refusalReason({ rule_id: "reference.unknown_sku", table: null, row_key: null, count: 1 })).toBeNull();
    // src/arai/validation.py and the upload checks of src/arai/service/api.py
    const ids = ["M001", "M002", "M003", "M004", "L001", "S001", "S002", "T001", "T002", "T003", "T004", "K001", "G001", "G002", "F001", "F002", "F003",
      "C001", "C002", "C003", "A001", "A002", "Q001", "R001", "R002", "R003", "upload.unknown_part", "upload.missing_part", "upload.path"];
    for (const rule_id of ids) expect(refusalReason({ rule_id, table: "return_order_line", row_key: null, count: 2 }), rule_id).not.toBeNull();
  });
});

describe("what to upload, and where the flow stands", () => {
  it("lists each of the eight files with its columns, and says who writes the manifest", async () => {
    await show();
    expect(CONTRACT.map((entry) => entry.file)).toEqual(REQUIRED);
    const spec = screen.getByText("What each file must contain").closest("details") as HTMLElement;
    expect(spec).toHaveTextContent("The export that writes the seven CSV files also writes manifest.json");
    expect(spec).toHaveTextContent("return_order_id, return_line_no, order_id, order_line_no, sku, quantity_returned, reason_code");
    expect(spec).toHaveTextContent("optional: region, email, phone");
  });

  it("lights the step that follows what exists, and makes each step a link to its panel", async () => {
    const two = [{ dataset_id: "ds-1" }, { dataset_id: "ds-2" }];
    const ran = (dataset_id: string, status: Run["status"]) => ({ dataset_id, status });
    expect(flowStage([], [])).toBe(0);
    expect(flowStage(two, [])).toBe(1);
    expect(flowStage(two, [ran("ds-1", "failed"), ran("ds-2", "failed")])).toBe(1); // nothing has succeeded
    expect(flowStage(two, [ran("ds-1", "succeeded"), ran("ds-2", "succeeded")])).toBe(2);
    expect(flowStage(two, [ran("ds-1", "succeeded"), ran("ds-2", "succeeded"), ran("ds-1", "running")])).toBe(1); // being scored again
    // a dataset just registered beside older scored ones: the next step is to score it, as the banner says
    expect(flowStage(two, [ran("ds-1", "succeeded")])).toBe(1);
    expect(flowStage(two, [ran("ds-1", "succeeded"), ran("ds-2", "failed")])).toBe(2); // its run stopped: Retry is under View results
    await show(); // nothing registered, nothing scored
    const steps = within(screen.getByRole("navigation", { name: /now at step 1 of 3, Upload/ }));
    expect(steps.getByRole("link", { name: "1 Upload" })).toHaveAttribute("aria-current", "step");
    expect(steps.getByRole("link", { name: "2 Score" })).not.toHaveAttribute("aria-current");
    expect(steps.getByRole("link", { name: "2 Score" })).toHaveAttribute("href", "#datasets-score");
    expect(document.getElementById("datasets-score")).toHaveTextContent("2. Score");
    expect(document.getElementById("datasets-results")).toHaveTextContent("3. View results");
  });
});

describe("the step after registering beside older runs", () => {
  it("is step 2 while a registered dataset has no run, and the help of the actions is in the panel heads", async () => {
    shell.runs = [{ run_id: "run-old", dataset_id: "ds-1", world_id: "W5401", model_id: "m", model_kind: "supervised", cutoff: "2026-09-09T18:29:59Z", status: "succeeded", stage: "done", progress: 1,
      created_at: "2026-09-10T04:00:00Z", completed_at: "2026-09-10T04:01:24Z", error: null, eligible_count: 58, selected_count: 14, excluded_count: 6, memos: null, stage_log: [] }];
    await show([dataset(), dataset({ dataset_id: "ds-2", cutoff: "2026-10-08T18:29:59Z" })]);
    const steps = within(await screen.findByRole("navigation", { name: /now at step 2 of 3, Score/ }));
    expect(steps.getByRole("link", { name: "2 Score" })).toHaveAttribute("aria-current", "step");
    // no help button in a column head above the first row's button: it would open over it
    const registered = screen.getByRole("table", { name: "Registered datasets" });
    expect(within(within(registered).getByRole("columnheader", { name: /^Action/ })).queryByRole("button")).toBeNull();
    expect(within(within(screen.getByRole("table", { name: "Runs" })).getByRole("columnheader", { name: /^Action/ })).queryByRole("button")).toBeNull();
    expect(screen.getByRole("button", { name: /Scoring again adds a new run and keeps the earlier one/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry adds a new run with the same dataset/ })).toBeInTheDocument();
  });
});

describe("the runs table", () => {
  const run = (over: Partial<Run>): Run => ({
    run_id: "run-0a1b2c3d4e5f6a7b", dataset_id: "ds-1", world_id: "W5401", model_id: "m-hgb15-7c2e9a41aa", model_kind: "supervised", cutoff: "2026-09-09T18:29:59Z", status: "succeeded", stage: "done", progress: 1,
    created_at: "2026-09-10T04:00:00Z", completed_at: "2026-09-10T04:01:24Z", error: null, eligible_count: 58, selected_count: 14, excluded_count: 6, ring_count: 1, community_count: 4, styles_with_verdict: 3, memos: null,
    stage_log: ["validate", "features", "eligibility", "scoring", "evidence", "publish"].map((stage, i) => ({ stage, at: `2026-09-10T04:00:${String(i * 10).padStart(2, "0")}Z` })), ...over,
  }) as Run;

  it("says a succeeded run's stages in one line, and draws the stepper only for a run that is going on or stopped", async () => {
    expect(stagesTaken(run({}))).toBe("6 stages · 1m 24s");
    expect(stagesTaken(run({ stage_log: [] }))).toBe("");
    shell.runs = [run({}), run({ run_id: "run-failed", status: "failed", completed_at: "2026-09-10T04:00:30Z", error: { error_code: "scoring_failed", message: "The bundle could not be loaded.", request_id: "req-1", details: [] } })];
    await show([dataset()]);
    const rows = within(screen.getByRole("table", { name: "Runs" })).getAllByRole("row").slice(1);
    expect(rows[0]).toHaveTextContent("6 stages · 1m 24s");
    expect(within(rows[0]).queryByLabelText("Stages")).toBeNull();
    expect(within(rows[1]).getByLabelText("Stages")).toHaveTextContent("Investigationstopped");
    expect(rows[0]).toHaveTextContent("1 coordinated group among 4 linked groups / 3 styles with a verdict");
    expect(within(rows[1]).getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\(s\)| ring/);
  });

  it("keeps schema, hashes and run and bundle identifiers for Model detail", async () => {
    shell.runs = [run({})];
    window.localStorage.removeItem("arai.modelDetail");
    await show([dataset()]);
    expect(screen.queryByText(/schema 1\.0|Manifest hash|bundle m-hgb15|run-0a1b2c3d/)).toBeNull();
    expect(screen.getByRole("table", { name: "Registered datasets" })).toHaveTextContent("W5401"); // the dataset is still named
  });
});

describe("scoring and permissions", () => {
  it("asks on the page before scoring a dataset again, and sends nothing on Cancel", async () => {
    shell.runs = [{ run_id: "run-0", dataset_id: "ds-1", world_id: "W5401", model_id: "m-1", model_kind: "supervised", cutoff: "2026-09-09T18:29:59Z", status: "succeeded", stage: "done", progress: 1,
      created_at: "2026-09-10T04:00:00Z", completed_at: "2026-09-10T04:02:00Z", error: null, eligible_count: 9000, selected_count: 180, excluded_count: 12, stage_log: [], memos: null }];
    const run = vi.spyOn(api, "submitRun").mockResolvedValue(shell.runs[0] as Run);
    await show([dataset()]);
    await userEvent.click(screen.getByRole("button", { name: "Score again" }));
    const question = screen.getByRole("form", { name: "Confirm scoring again" });
    expect(question).toHaveTextContent(/W5401 \(09 Sept? 2026\) was already scored on 10 Sept? 2026, 09:32 IST\. Score it again\? A new run is added; the earlier results stay\. Everyone will then see the new results, and who is in the review queue can change under cases already in review\./);
    await userEvent.click(within(question).getByRole("button", { name: "Cancel" }));
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Score again" }));
    await userEvent.click(within(screen.getByRole("form", { name: "Confirm scoring again" })).getByRole("button", { name: "Score again" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledWith("ds-1", expect.any(String), undefined);
  });

  it("gives a non-admin the lists and one plain line, with no upload, score or remove control", async () => {
    shell.permissions = ["read", "export", "review"];
    await show([dataset()]);
    expect(screen.getByText("Uploading and scoring datasets need the admin role.")).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Registered datasets" })).toHaveTextContent("W5401");
    expect(screen.queryByLabelText("Choose dataset files")).toBeNull();
    expect(screen.queryByRole("button", { name: /Validate and register|Score|Remove/ })).toBeNull();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });
});
