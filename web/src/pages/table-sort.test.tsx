import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// Every table on the console's own pages sorts: Tags, Naming and a tool's
// settings keep the sort on a reload, put empty cells last and keep ties as they came. Made-up data only.

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };

const RULES = [
  { key: "Owner", rule: "required", values: [], help: "" },
  { key: "Project", rule: "required", values: ["crm"], help: "" },
  { key: "Environment", rule: "required", values: ["dev", "prod"], help: "" },
  { key: "cost-center", rule: "suggested", values: [], help: "" },
];
const TAGS = { file: "/home/x/.config/tidewater/tags/tags.toml", exists: true, rules: RULES, base: "sha256:aa", problem: null };

const PLUGINS = { plugins: [{ id: "lamps", name: "Lamps (sample)", version: "1", answering: true, section: { label: "Lamps" },
  tabs: [{ key: "lamps", label: "Lamps", kind: "list", source: "/v1/pages/lamps" }], request_types: [], settings: true }] };
const SECTIONS = [{ key: "house", label: "House", fields: [
  { key: "note", label: "Note", kind: "text" },
  { key: "brightness", label: "Brightness", kind: "number", unit: "%" },
  { key: "days", label: "Days", kind: "number", unit: "days" },
  { key: "rooms", label: "Rooms", kind: "list" },
] }];
const SETTINGS = { plugin: { id: "lamps", name: "Lamps (sample)", label: "Lamps" }, sections: SECTIONS,
  values: { note: "", brightness: 80, days: 7, rooms: [] }, base: "rev-1", waiting: {}, status: [], problem: null, answering: true };
const SETTINGS_API = "/api/v1/plugins/lamps/settings";

const rows = (name: string) => within(screen.getByRole("table", { name })).getAllByRole("row").slice(1);
const firstCells = (name: string) => rows(name).map((r) => r.querySelector("td")!.textContent);
// happy-dom does not give <th> its columnheader role, so the header is found as the cell itself.
const header = (table: string, name: string) => [...screen.getByRole("table", { name: table }).querySelectorAll("th")]
  .find((th) => (th.querySelector(".sort-button")?.textContent ?? th.textContent)?.trim() === name)!;
const sortButton = (table: string, col: string) => within(screen.getByRole("table", { name: table })).getByRole("button", { name: col });

beforeEach(() => localStorage.clear());
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

describe("the console's tables sort and keep it", () => {
  it("Tags: sorts by key, keeps ties and empty values in place, and the sort survives a reload", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/tags": TAGS });
    openAt("/settings/tags");
    await screen.findByRole("table", { name: "Your tags" });

    await userEvent.click(sortButton("Your tags", "Tag"));
    expect(firstCells("Your tags")).toEqual(["cost-center", "Environment", "Owner", "Project"]);
    expect(header("Your tags", "Tag")).toHaveAttribute("aria-sort", "ascending");
    await userEvent.click(sortButton("Your tags", "Tag"));
    expect(firstCells("Your tags")).toEqual(["Project", "Owner", "Environment", "cost-center"]);
    expect(header("Your tags", "Tag")).toHaveAttribute("aria-sort", "descending");

    // A reload: the page is drawn again from the start, the sort is read from this browser.
    cleanup();
    openAt("/settings/tags");
    await screen.findByRole("table", { name: "Your tags" });
    await waitFor(() => expect(firstCells("Your tags")).toEqual(["Project", "Owner", "Environment", "cost-center"]));
    expect(header("Your tags", "Tag")).toHaveAttribute("aria-sort", "descending");

    // "Any value" stands for an empty cell: it goes last both ways, in the page's order.
    await userEvent.click(sortButton("Your tags", "Values"));
    expect(firstCells("Your tags")).toEqual(["Project", "Environment", "Owner", "cost-center"]);
    await userEvent.click(sortButton("Your tags", "Values"));
    expect(firstCells("Your tags")).toEqual(["Environment", "Project", "Owner", "cost-center"]);
  });

  it("a tool's settings sort values with units alike, and empty values go last", async () => {
    mockApi({ ...EMPTY, "/api/v1/plugins": PLUGINS, [SETTINGS_API]: SETTINGS,
      "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] } });
    openAt("/settings/tools/lamps");
    await screen.findByRole("table", { name: "House" });

    await userEvent.click(sortButton("House", "Value"));
    // "7 days" is smaller than "80%" (7 < 80), then the two empty values keep their page order.
    expect(firstCells("House")).toEqual(["Days", "Brightness", "Note", "Rooms"]);
    await userEvent.click(sortButton("House", "Value"));
    expect(firstCells("House")).toEqual(["Brightness", "Days", "Note", "Rooms"]);
    expect(header("House", "Value")).toHaveAttribute("aria-sort", "descending");

    // Sorting by the Setting column works too, and a third press puts the page's order back.
    await userEvent.click(sortButton("House", "Setting"));
    expect(firstCells("House")).toEqual(["Brightness", "Days", "Note", "Rooms"]);
    await userEvent.click(sortButton("House", "Setting"));
    expect(firstCells("House")).toEqual(["Rooms", "Note", "Days", "Brightness"]);
    await userEvent.click(sortButton("House", "Setting"));
    expect(firstCells("House")).toEqual(["Note", "Brightness", "Days", "Rooms"]);
    expect(header("House", "Setting")).not.toHaveAttribute("aria-sort");
  });
});
