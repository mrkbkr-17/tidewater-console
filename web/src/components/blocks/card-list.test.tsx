import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// A list page opened in a pop-up card (a page link with `open`) draws its rows. A made-up tool, Orchard.
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "orchard", name: "Orchard", version: "1.0.0", answering: true, section: { label: "Orchard" },
  tabs: [{ key: "trees", label: "Trees", kind: "summary", source: "/v1/pages/trees" }, { key: "rows", label: "Rows", kind: "list", source: "/v1/pages/rows" }],
  request_types: [], agents: [], now_checks: [] };
const LINK = { key: "fields", label: "Switch or add a field", open: "/v1/pages/fields" };
const FIELDS = { contract: "v1", kind: "list", title: "Your fields", line: "Fields you already have.", example: true,
  search: { placeholder: "Search field names" }, noun: { one: "field", many: "fields" },
  links: [{ key: "make", label: "Make one", url: "https://example.com/" }],
  rows: [{ key: "north", title: "north-field", status: "Showing now", tone: "ok", open: "/v1/pages/fields/north" },
    { key: "south", title: "south-field", status: "Not managed", tone: "idle", action: { key: "add", label: "Add", plan: { action: "add", field: "south" }, primary: true } }] };
const P = "/api/v1/plugins/orchard";

function api(fields: unknown = FIELDS) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "orchard", name: "Orchard", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 2, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${P}/pages/trees`]: { contract: "v1", kind: "summary", title: "Trees", links: [LINK] },
    [`${P}/pages/rows`]: { contract: "v1", kind: "list", title: "Rows", links: [LINK], rows: [{ key: "r1", title: "row-one", status: "Fine", tone: "ok" }] },
    [`${P}/pages/fields`]: fields,
    [`${P}/pages/fields/north`]: { contract: "v1", kind: "detail", title: "north-field", facts: [{ label: "Soil", value: "chalk" }] },
    [`POST ${P}/plan`]: { status: "planned", plan: { action: "add" }, summary: ["Add south-field"] },
  });
}
async function card(tab = "trees") {
  openAt(`/p/orchard/${tab}`);
  await userEvent.click(await screen.findByRole("button", { name: LINK.label }));
  return screen.findByRole("dialog", { name: LINK.label });
}

describe("A list page inside a pop-up card", () => {
  it("draws its sentence, link, count and rows", async () => {
    api();
    const c = await card();
    expect(await within(c).findByText("north-field")).toBeInTheDocument();
    expect(within(c).getByText("south-field")).toBeInTheDocument();
    expect(within(c).getByText("Fields you already have.")).toBeInTheDocument();
    expect(within(c).getByText("Sample data")).toBeInTheDocument();
    expect(within(c).getByRole("link", { name: /Make one/ })).toBeInTheDocument();
  });

  it("opens a row in the list's place, and Back shows the list again", async () => {
    api();
    const c = await card();
    await userEvent.click(await within(c).findByRole("button", { name: /north-field/ }));
    expect(await within(c).findByText("chalk")).toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(within(c).queryByText("south-field")).toBeNull();
    await userEvent.click(within(c).getByRole("button", { name: "Back to Your fields" }));
    expect(await within(c).findByText("south-field")).toBeInTheDocument();
  });

  it("a row's button closes the card and asks for the plan", async () => {
    const calls = api();
    const c = await card();
    await userEvent.click(await within(c).findByRole("button", { name: "Add" }));
    await waitFor(() => expect(calls.some((x) => x.method === "POST" && x.url === `${P}/plan`)).toBe(true));
    expect(await screen.findByRole("dialog", { name: "Add" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: LINK.label })).toBeNull();
  });

  it("searching in the card leaves the list behind it, and the address, alone", async () => {
    api();
    const c = await card("rows");
    await within(c).findByText("north-field");
    await userEvent.type(within(c).getByRole("searchbox"), "south");
    await waitFor(() => expect(within(c).queryByText("north-field")).toBeNull());
    expect(within(c).getByText("south-field")).toBeInTheDocument();
    expect(screen.getByText("row-one")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("a filter named like something every object has can be picked", async () => {
    api({ ...FIELDS, filters: [{ key: "constructor", label: "Builder", as: "chips" }], rows: [
      { key: "north", title: "north-field", status: "Showing now", tone: "ok", facets: { constructor: "Swan" } },
      { key: "south", title: "south-field", status: "Not managed", tone: "idle", facets: { constructor: "Heron" } }] });
    const c = await card();
    await userEvent.click(await within(c).findByRole("button", { name: /Swan/ }));
    await waitFor(() => expect(within(c).queryByText("south-field")).toBeNull());
    expect(within(c).getByText("north-field")).toBeInTheDocument();
  });

  it("draws the tool's columns, and a row's own buttons ask in the row", async () => {
    const calls = api({ ...FIELDS, columns: [{ key: "size", label: "Size", end: true }], rows: [{ key: "north", title: "north-field", status: "Showing now", tone: "ok", cells: { size: "4 ha" },
      actions: [{ key: "hide", label: "Hide", plan: { action: "hide", field: "north" }, ask: { yes: "Hide it", no: "Keep it" } }] }] });
    const c = await card();
    expect(await within(c).findByText("4 ha")).toBeInTheDocument();
    await userEvent.click(within(c).getByRole("button", { name: "Hide" }));
    expect(within(c).getByRole("button", { name: "Hide it" })).toBeInTheDocument();
    expect(calls.some((x) => x.method === "POST")).toBe(false);
  });

  it("an empty list says so", async () => {
    api({ ...FIELDS, rows: [], empty: "No fields yet." });
    const c = await card();
    expect(await within(c).findByText(/No fields yet/)).toBeInTheDocument();
  });
});
