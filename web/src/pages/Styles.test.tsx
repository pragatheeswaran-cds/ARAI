import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type Style, type StyleDetail } from "../api";
import { StyleDetailPage, StyleQueue, categoryPeers, categoryQualityShare, matchesStyle } from "./Styles";

// who is signed in and which run is shown come from the app shell; the pages are tested without it
const session = vi.hoisted(() => ({ permissions: ["read", "export"] as string[] }));
vi.mock("../App", () => ({
  useWorkspace: () => ({ run: { run_id: "run-1", median_score: 48.2 } }),
  useSession: () => ({ can: (permission: string) => session.permissions.includes(permission) }),
}));

const style = (over: Partial<Style>): Style =>
  ({
    style_id: "BB-JKT-02", name: "Brand B Jacket", category: "jacket", state: "targeting", risk_level: "HIGH",
    assessment: { risk_level: "HIGH", summary: "A stated reading.", supporting: ["linked claimants"], contradicting: [] },
    mature_sale_lines: 60, purchased_units: 80, requested_units: 24, unique_returners: 12, raw_return_rate: 0.3, shrunk_return_rate: 0.28,
    category_return_rate: 0.2, deviation: 0.08, damage_share: 0.1, claim_share: 0.2, linked_claim_share: 0.12, linked_claimers: 4,
    quality_signal: false, targeting_signal: true, concentration: [{ band: "top_10", returners: 2, share: 0.5 }, { band: "others", returners: 10, share: 0.5 }],
    monthly: null, median_return_day: 9, share_in_last_five_days: 0.25, flagged_returner_share: { numerator: 6, denominator: 12, share: 0.5 }, ring_returners: 3,
    median_returner_score: 81.4, reason_codes: [{ code: "item_not_received", group: "transaction_claim", lines: 9, units: 12 }, { code: "too_small", group: "fit", lines: 10, units: 12 }],
    ...over,
  }) as Style;

const STYLES = [
  style({}),
  style({ style_id: "BA-DRS-01", name: "Brand A Dress", category: "dress", state: "quality", risk_level: "MEDIUM", raw_return_rate: 0.4, purchased_units: 100, requested_units: 40,
    flagged_returner_share: { numerator: 1, denominator: 20, share: 0.05 }, ring_returners: 0 }),
  style({ style_id: "BD-JNS-01", name: "Brand D Jeans", category: "jeans", state: "no_elevated_signal", risk_level: "LOW", raw_return_rate: 0.1, purchased_units: 100, requested_units: 10 }),
  style({ style_id: "BC-TEE-07", name: "Brand C Tee", category: "tee", state: "insufficient_support", risk_level: "LOW", mature_sale_lines: 6, flagged_returner_share: null }),
  // a second jacket, so the first has a category to be compared with; the dress, the jeans and the tee are alone in theirs
  style({ style_id: "BB-JKT-09", name: "Brand B Parka", category: "jacket", state: "mixed_or_uncertain", risk_level: "HIGH", raw_return_rate: 0.2, purchased_units: 40, requested_units: 8,
    damage_share: 0.4, flagged_returner_share: null, ring_returners: 0, reason_codes: [] }),
];

const list = async (at = "/runs/run-1/styles") => {
  vi.spyOn(api, "styles").mockResolvedValue({ items: STYLES, next_cursor: null });
  render(
    <MemoryRouter initialEntries={[at]}>
      <Routes>
        <Route path="/runs/:runId/styles" element={<StyleQueue />} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole("table");
};

afterEach(() => {
  vi.restoreAllMocks();
  session.permissions = ["read", "export"];
});

describe("products list", () => {
  it("counts the styles by reading with the app's own verdicts, and a tile filters the list", async () => {
    await list();
    const quality = screen.getByRole("button", { name: /^Quality issue: 1 of 5 styles\./ });
    expect(screen.getByRole("button", { name: /^Customer-driven: 1 of 5 styles\./ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Normal: 1 of 5 styles\./ })).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(6); // the head and five styles
    await userEvent.click(quality);
    expect(quality).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByRole("row", { name: /Brand A Dress/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Export" })).toHaveAttribute("href", expect.stringContaining("state=quality"));
    await userEvent.click(quality); // pressing it again shows every style
    expect(screen.getAllByRole("row")).toHaveLength(6);
  });

  it("opens on the reading in the address, and keeps the verdicts without a tile as chips", async () => {
    await list("/runs/run-1/styles?state=insufficient_support");
    expect(screen.getByRole("button", { name: "Not enough data 1" })).toHaveAttribute("aria-pressed", "true");
    const row = screen.getByRole("row", { name: /Brand C Tee/ });
    expect(row).toHaveTextContent("low volume: estimate leans on the category");
    expect(row).toHaveTextContent("n/a"); // no flagged share from the API: none is drawn
  });

  it("writes each rate beside its bar, against the category, and the headline pair", async () => {
    await list();
    const row = screen.getByRole("row", { name: /Brand B Jacket.*BB-JKT-02/ });
    expect(row).toHaveTextContent("30.0%");
    expect(row).toHaveTextContent("24 / 80 units / 60 lines");
    expect(row).toHaveTextContent("category 20.0% / +8.0 pp against it");
    expect(row).toHaveTextContent("6 of 12 returners / 3 in a coordinated group");
    expect(screen.getByRole("columnheader", { name: /^Returners in the review queue/ })).toBeInTheDocument();
    expect(screen.queryByText(/in a ring|abuse|Flagged returners/i)).toBeNull();
    expect(row).toHaveTextContent("Owner: Returns policy");
    expect(screen.getByText("Two styles with similar return rates and different stories")).toBeInTheDocument();
  });

  it("shows three tiles and one summary above the list, and keeps the category rates closed under it", async () => {
    await list();
    expect(document.querySelectorAll(".tiles.n3 .tile")).toHaveLength(3);
    expect(document.querySelectorAll(".products > .panel")).toHaveLength(2); // the headline pair and the list
    const categories = screen.getByRole("heading", { name: "Return rate by category" });
    expect(categories.closest("details")).not.toHaveAttribute("open");
    expect(categories.closest("summary")).toHaveTextContent("2 of 5 styles Critical or High");
    expect(screen.queryByText("All styles")).toBeNull();
    await userEvent.click(categories);
    expect(screen.getByText("All styles").closest(".pair")).toHaveTextContent("26.5% · 106 of 400 units");
    expect(screen.getByText("Critical or High").closest(".signal")).toHaveTextContent("2 of 5 styles");
  });

  it("says a style is the only one in its category instead of comparing it with itself", async () => {
    await list();
    const dress = screen.getByRole("row", { name: /Brand A Dress/ });
    expect(dress).toHaveTextContent("only style in its category");
    expect(dress).not.toHaveTextContent("against it");
    expect(screen.getByRole("row", { name: /Brand B Jacket.*BB-JKT-02/ })).not.toHaveTextContent("only style in its category");
    expect(categoryPeers(STYLES[0], STYLES)).toHaveLength(1);
    expect(categoryPeers(STYLES[1], STYLES)).toHaveLength(0);
    expect(categoryPeers(STYLES[1], null)).toBeNull(); // not known until the list is loaded
  });

  it("draws a quality reading in grey, and names the level as the returner-pattern priority with its explanation", async () => {
    await list();
    const dress = within(screen.getByRole("row", { name: /Brand A Dress/ }));
    expect(dress.getByText("Quality issue")).toHaveClass("badge", "gray");
    expect(within(screen.getByRole("row", { name: /Brand B Jacket.*BB-JKT-02/ })).getByText("Customer-driven")).toHaveClass("amber");
    const head = screen.getByRole("columnheader", { name: /^Returner-pattern priority/ });
    expect(within(head).getByRole("button", { name: /Ranks the pattern of the style's returners, not its return rate/ })).toBeInTheDocument();
    expect(screen.queryByText(/Risk level/)).toBeNull();
  });

  it("searches the loaded list by style id, name or a SKU, and keeps the search in the address beside the reading", async () => {
    await list("/runs/run-1/styles?q=jacket");
    expect(screen.getByRole("searchbox", { name: "Search" })).toHaveValue("jacket");
    expect(screen.getAllByRole("row")).toHaveLength(3); // the head and the two jackets
    expect(screen.getByText("2 of 5 styles shown")).toBeInTheDocument();
    await userEvent.clear(screen.getByRole("searchbox", { name: "Search" }));
    await userEvent.type(screen.getByRole("searchbox", { name: "Search" }), "ba-drs");
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getByRole("row", { name: /Brand A Dress/ })).toBeInTheDocument();
    // the tiles still count every style, and a reading chosen now narrows the search further
    await userEvent.click(screen.getByRole("button", { name: /^Normal: 1 of 5 styles\./ }));
    expect(screen.getByText('No style matches "ba-drs" with this reading.')).toBeInTheDocument();
    expect(matchesStyle(STYLES[0], "BB-JKT-02-S-BLK")).toBe(true); // a SKU finds its style
    expect(matchesStyle(STYLES[0], "BA-DRS-01-S")).toBe(false);
  });

  it("offers no export to a reader without the permission", async () => {
    session.permissions = ["read"];
    await list();
    expect(screen.queryByRole("link", { name: "Export" })).toBeNull();
  });
});

describe("style page", () => {
  const detail = {
    run_id: "run-1", style: STYLES[0], customer_ids: ["W5401-C08645"], signals: [],
    skus: [
      { sku: "BB-JKT-02-S-BLK", style_id: "BB-JKT-02", size: "S", colour: "black", unit_price_inr: 3499, mature_sale_lines: 30, purchased_units: 40, requested_units: 20, support_status: "supported" },
      { sku: "BB-JKT-02-M-BLK", style_id: "BB-JKT-02", size: "M", colour: "black", unit_price_inr: 3499, mature_sale_lines: 30, purchased_units: 40, requested_units: 4, support_status: "supported" },
    ],
    returners: [{ customer_id: "W5401-C08645", risk_score: 98.4, rank: 12, selected_for_review: true, tier: "HIGH", community: { id: "g1", kind: "ring", size: 4 },
      requested_units: 3, claim_lines: 2, linked_claim_lines: 2, return_lines: 3, purchased_lines: 4, last_reason_code: "item_not_received" }],
  } as unknown as StyleDetail;

  const open = async (data: StyleDetail, styles: Style[] = STYLES) => {
    vi.spyOn(api, "style").mockResolvedValue(data);
    vi.spyOn(api, "styles").mockResolvedValue({ items: styles, next_cursor: null });
    render(
      <MemoryRouter initialEntries={["/runs/run-1/styles/BB-JKT-02"]}>
        <Routes>
          <Route path="/runs/:runId/styles/:styleId" element={<StyleDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
    await screen.findByText("Who returned it");
    await screen.findByText(/^Quality-reason share, |only style in its category/);
  };
  /** Open a closed section of the page by its title. */
  const unfold = (title: string) => userEvent.click(screen.getByRole("heading", { name: title }));

  it("leads with the reading, the rate and who returned it, and keeps the secondary sections closed", async () => {
    await open(detail);
    const panels = [...document.querySelectorAll(".products .panel h2")].map((h) => h.textContent);
    expect(panels).toEqual(["Product or customer pattern", "Rate against similar styles", "Reasons given", "Who returned it"]);
    for (const title of ["Sizes", "Customer concentration", "When in the window", "Scores of the returners", "Return rate by month", "Evidence and SKUs"]) {
      expect(screen.getByRole("heading", { name: title }).closest("details")).not.toHaveAttribute("open");
    }
    expect(screen.queryByText("Size S")).toBeNull();
    // what a closed section holds is said on it where one figure does it
    expect(screen.getByRole("heading", { name: "When in the window" }).closest("summary")).toHaveTextContent("25% in the last five days");
    expect(screen.getByRole("heading", { name: "Scores of the returners" }).closest("summary")).toHaveTextContent("median 81.4");
    await unfold("Evidence and SKUs");
    expect(screen.getByRole("row", { name: /BB-JKT-02-S-BLK/ })).toHaveTextContent("INR 3,499");
    await unfold("Customer concentration");
    expect(screen.getByText("Top 10% of returners").closest(".pair")).toHaveTextContent("50% · 2 returners");
  });

  it("draws sizes and reasons, and links each returner to their case page", async () => {
    await open(detail);
    await unfold("Sizes");
    await unfold("Scores of the returners");
    expect(screen.getByText("Size S").closest(".pair")).toHaveTextContent("50% · 20 of 40 units");
    expect(screen.getByText("Size M").closest(".pair")).toHaveTextContent("10% · 4 of 40 units");
    expect(screen.getByText(/item not received/, { selector: "strong" }).closest(".pair")).toHaveTextContent("50% · 12 units / 9 lines");
    expect(screen.getByText("Return rate").closest(".pair")).toHaveTextContent("30.0% · similar styles 20.0%");
    expect(screen.getByText("Median score of the returners").closest(".pair")).toHaveTextContent("81.4 · dataset median 48.2");
    const who = within(screen.getByRole("row", { name: /W5401-C08645/ }));
    expect(who.getByRole("link", { name: "W5401-C08645" })).toHaveAttribute("href", "/runs/run-1/customers/W5401-C08645");
    expect(who.getByText("in the review queue")).toBeInTheDocument();
    expect(who.getByText("coordinated group of 4")).toBeInTheDocument();
    expect(who.getByText(/3 units requested \/ 2 linked claim lines/)).toBeInTheDocument();
  });

  it("uses the agreed words and draws both returner shares as bars", async () => {
    await open(detail);
    expect(screen.getByRole("heading", { name: "Product or customer pattern" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Scores of the returners" })).toBeInTheDocument();
    expect(screen.getByText("Returner-pattern priority")).toBeInTheDocument();
    expect(screen.getByText("Returners in the review queue").closest(".pair")).toHaveTextContent("50% · 6 of 12 returners");
    const grouped = screen.getByText("Returners in a coordinated group").closest(".pair") as HTMLElement;
    expect(grouped).toHaveTextContent("3 of 12 returners");
    expect(grouped.parentElement!.querySelector(".meter-fill")).toHaveClass("flag");
    expect(screen.queryByText(/abuse|How risky|in a ring|\(s\)/i)).toBeNull();
  });

  it("gives the category's quality-reason share as a second reference, from the loaded styles", async () => {
    await open(detail);
    // jackets: 0.1 of this style's 24 requested units and 0.4 of the parka's 8, weighted by units
    const jackets = categoryQualityShare("jacket", STYLES)!;
    expect(jackets.styles).toBe(2);
    expect(jackets.share).toBeCloseTo((0.1 * 24 + 0.4 * 8) / 32);
    expect(categoryQualityShare("jacket", STYLES.map((s) => ({ ...s, damage_share: null })))).toBeNull();
    expect(screen.getByText("Quality-reason share, jacket category").closest(".pair")).toHaveTextContent("17.5%");
    expect(screen.getByText("Quality-reason share").closest(".pair")).toHaveTextContent("10.0%");
  });

  it("says a style alone in its category is the only one, with no comparison and no category share", async () => {
    const dress = { ...detail, style: STYLES[1] } as StyleDetail;
    vi.spyOn(api, "style").mockResolvedValue(dress);
    vi.spyOn(api, "styles").mockResolvedValue({ items: STYLES, next_cursor: null });
    render(
      <MemoryRouter initialEntries={["/runs/run-1/styles/BA-DRS-01"]}>
        <Routes>
          <Route path="/runs/:runId/styles/:styleId" element={<StyleDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText(/40\.0% · only style in its category/)).toBeInTheDocument();
    expect(screen.queryByText(/similar styles 20\.0%|against the category|Quality-reason share, /)).toBeNull();
    expect(screen.getByText("Quality issue")).toHaveClass("gray");
  });

  it("shows the ten returners with most lines returned, whoever is in the queue, and the rest on request", async () => {
    const many = Array.from({ length: 12 }, (_, i) => ({
      ...detail.returners[0], customer_id: `W5401-C1${String(i).padStart(4, "0")}`, selected_for_review: i === 0, return_lines: i + 1, purchased_lines: 20, linked_claim_lines: 0,
    }));
    await open({ ...detail, returners: many } as StyleDetail);
    const table = screen.getByRole("row", { name: /W5401-C10011/ }).closest("table") as HTMLElement;
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(10);
    expect(rows[0]).toHaveTextContent("W5401-C10011"); // 12 lines returned, not in the queue: first all the same
    expect(within(table).queryByText("W5401-C10000")).toBeNull(); // the queue member returned one line: among the rest
    expect(table.closest(".tablewrap")).not.toHaveClass("small-table"); // no fixed height cutting a row
    await userEvent.click(screen.getByRole("button", { name: "Show all 12" }));
    expect(within(table).getAllByRole("row")).toHaveLength(13);
    expect(within(table).getByText("W5401-C10000")).toBeInTheDocument();
  });

  it("writes months as on the case page and the units behind each month's rate", async () => {
    const monthly = [{ month: "2026-03", purchased_units: 20, requested_units: 5 }, { month: "2026-04", purchased_units: 30, requested_units: 12 }];
    await open({ ...detail, style: { ...STYLES[0], monthly } } as StyleDetail);
    await unfold("Return rate by month");
    const units = within(screen.getByRole("table", { name: "Units by order month" }));
    expect(units.getByRole("row", { name: /^Mar 26/ })).toHaveTextContent("5 / 20");
    expect(units.getByRole("row", { name: /^Mar 26/ })).toHaveTextContent("25.0%");
    expect(units.getByRole("row", { name: /^Apr 26/ })).toHaveTextContent("12 / 30");
    expect(screen.queryByText("26-03")).toBeNull();
  });
});
