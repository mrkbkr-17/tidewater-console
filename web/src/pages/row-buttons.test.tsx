import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { leaving } from "@/components/blocks/list-table";
import { cleanPage } from "@/lib/page-shape";

// Row buttons and columns (contract section 4). A made-up tool, Mill, with a list of wheels.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" },
  tabs: [{ key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels" }], request_types: [], agents: [], now_checks: [] };
const PAGE = "/api/v1/plugins/mill/pages/wheels", PLAN = "POST /api/v1/plugins/mill/plan", APPLY = "POST /api/v1/plugins/mill/apply";
const button = (key: string, label: string, more = {}) => ({ key, label, plan: { action: key }, ...more });
const STOP = button("stop", "Stop", { ask: { yes: "Stop it", no: "Keep running" } });
const wheel = (key: string, status: string, cost: number | null, more = {}) => ({
  key, title: key, status, tone: "ok", cells: { size: "4 m", cost: cost === null ? null : { text: `$${cost.toFixed(2)}`, sort: cost } },
  facets: { state: status },
  actions: [STOP, button("restart", "Restart"), button("oil", "Oil it"), button("remove", "Remove", { menu: true, warn: true, not_now: "Stop it first" })], ...more });
const COLUMNS = { columns: [{ key: "size", label: "Size" }, { key: "cost", label: "A month", end: true }],
  sum: { column: "cost", before: "$", after: " a month", digits: 2 }, filters: [{ key: "state", label: "State", values: ["Running", "Stopped"], as: "chips" }] };
const list = (rows: unknown[], more = {}) => ({ contract: "v1", kind: "list", title: "Wheels", rows, ...more });

function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [PAGE]: list([wheel("north", "Running", 10), wheel("south", "Stopped", 2.5)]),
    [PLAN]: { status: "planned", plan: { action: "stop", seal: "s1" }, summary: "Stop it" }, [APPLY]: { status: "done", result: {} }, ...extra });
}
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST").map((c) => c.url.split("/").pop());
const buttons = async (row = "north") => within(await screen.findByRole("group", { name: `Buttons for ${row}` }));

describe.each([["a plain list", {}], ["a list with columns", COLUMNS]])("row buttons on %s", (_, more) => {
  const page = { [PAGE]: list([wheel("north", "Running", 10), wheel("south", "Stopped", 2.5)], more) };

  it("shows two, the rest behind the menu, one that cannot be pressed with its reason", async () => {
    api(page); openAt("/p/mill/wheels");
    const row = await buttons();
    expect(row.getAllByRole("button").map((b) => b.getAttribute("aria-label") || b.textContent)).toEqual(["Stop", "Restart", "More for north"]);
    await userEvent.click(row.getByRole("button", { name: "More for north" }));
    const items = await screen.findAllByRole("menuitem");
    expect(items.map((i) => i.textContent)).toEqual(["Oil it", "RemoveStop it first"]);
    expect(items[1]).toHaveAttribute("aria-disabled", "true");
  });

  it("a light one asks in the row, with the keyboard on the safe answer; the yes plans and applies, with no card", async () => {
    const calls = api(page); openAt("/p/mill/wheels");
    await userEvent.click((await buttons()).getByRole("button", { name: "Stop" }));
    const ask = within(screen.getByRole("group", { name: "Stop: north" }));
    expect(ask.getByRole("button", { name: "Keep running" })).toHaveFocus();
    expect(posts(calls)).toEqual([]);
    await userEvent.click(ask.getByRole("button", { name: "Stop it" }));
    await screen.findByText("“Stop” went through for north.");
    expect(posts(calls)).toEqual(["plan", "apply"]);
    expect(calls.find((c) => c.url.endsWith("/apply"))!.body).toEqual({ plan: { action: "stop", seal: "s1" } });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Keep running, Escape and the second press of a double click send nothing", async () => {
    const calls = api(page); openAt("/p/mill/wheels");
    await userEvent.click((await buttons()).getByRole("button", { name: "Stop" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop it" }), { detail: 2 });
    await userEvent.click(screen.getByRole("button", { name: "Keep running" }));
    expect((await buttons()).getByRole("button", { name: "Stop" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Keep running" })).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect((await buttons()).getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(posts(calls)).toEqual([]);
  });
});

describe("a light change that is not so light", () => {
  it.each([["a cost", { cost: "$4 a month" }], ["notes", { notes: ["The address changes."] }], ["a name to type", { confirm_name: "north" }], ["a red plan", { warn: true }]])(
    "with %s it opens the plan card and applies nothing", async (_, more) => {
    const calls = api({ [PLAN]: { status: "planned", plan: { a: 1 }, summary: "Stop it", ...more } });
    openAt("/p/mill/wheels");
    await userEvent.click((await buttons()).getByRole("button", { name: "Stop" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop it" }));
    const card = await screen.findByRole("dialog");
    await within(card).findByRole("button", { name: "Make these changes" });
    expect(posts(calls)).not.toContain("apply");
  });

  it("a failure is said above the list, and can be closed", async () => {
    api({ [APPLY]: { status: "failed", message: "The wheel is still starting." } });
    openAt("/p/mill/wheels");
    await userEvent.click((await buttons()).getByRole("button", { name: "Stop" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop it" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("“Stop” did not work for north. The wheel is still starting.");
    await userEvent.click(screen.getByRole("button", { name: "Close this message" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a plan the tool refuses is never applied", async () => {
    const calls = api({ [PLAN]: () => ({ status: 409, body: { error: "North is stopped now." } }) });
    openAt("/p/mill/wheels");
    await userEvent.click((await buttons()).getByRole("button", { name: "Stop" }));
    await userEvent.click(screen.getByRole("button", { name: "Stop it" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("North is stopped now.");
    expect(posts(calls)).toEqual(["plan"]);
  });

  it("a button without ask opens the plan card as before", async () => {
    const calls = api(); openAt("/p/mill/wheels");
    await userEvent.click((await buttons()).getByRole("button", { name: "Restart" }));
    await within(await screen.findByRole("dialog")).findByRole("button", { name: "Make these changes" });
    expect(posts(calls)).toEqual(["plan"]);
  });
});

describe("columns, chips and the sum", () => {
  const names = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].textContent);
  const page = list([wheel("north", "Running", 10), wheel("south", "Stopped", 2.5, { flag: { label: "No Owner tag", tone: "attention" } }),
    wheel("west", "Stopping", 30, { facets: { state: "Running" } })], COLUMNS);

  it("sorts by what a cell means, and keeps the sort", async () => {
    api({ [PAGE]: page }); openAt("/p/mill/wheels");
    await userEvent.click(await screen.findByRole("button", { name: "A month" }));
    expect(names()).toEqual(["southNo Owner tag", "north", "west"]);
    await userEvent.click(screen.getByRole("button", { name: "A month" }));
    expect(names()).toEqual(["west", "north", "southNo Owner tag"]);
    expect(screen.getByRole("columnheader", { name: /A month/ })).toHaveAttribute("aria-sort", "descending");
    expect(Object.keys(localStorage).some((k) => k.startsWith("tidewater.sort.mill"))).toBe(true);
  });

  it("chips count and narrow the list, and the sum follows", async () => {
    api({ [PAGE]: page }); openAt("/p/mill/wheels");
    expect(await screen.findByTestId("list-sum")).toHaveTextContent("Together $42.50 a month.");
    expect(screen.getByRole("button", { name: "All 3" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Stopped 1" }));
    await waitFor(() => expect(names()).toEqual(["southNo Owner tag"]));
    expect(screen.getByTestId("list-sum")).toHaveTextContent("Together $2.50 a month.");
    await userEvent.click(screen.getByRole("button", { name: "Running 2" }));
    await waitFor(() => expect(names()).toEqual(["north", "west"]));
    await userEvent.click(screen.getByRole("button", { name: "All 3" }));
    await waitFor(() => expect(names()).toHaveLength(3));
  });

  it("a state on its way has a moving dot and holds the row's buttons", async () => {
    api({ [PAGE]: page }); openAt("/p/mill/wheels");
    const row = await buttons("west");
    expect(row.getByRole("button", { name: "Stop" })).toBeDisabled();
    expect(document.querySelectorAll("[data-moving]")).toHaveLength(1);
    await act(async () => {});
  });

  it("a row with no number is named beside the sum", async () => {
    api({ [PAGE]: list([wheel("north", "Running", 10), wheel("south", "Stopped", null)], COLUMNS) }); openAt("/p/mill/wheels");
    expect(await screen.findByTestId("list-sum")).toHaveTextContent("Together $10.00 a month, without 1 with no number.");
  });
});

describe("a table with no room for all its columns", () => {
  it("the last columns leave first, amounts after them, the sorted one at the very end; name and state stay", () => {
    const columns = [{ key: "title", label: "Name" }, { key: "status", label: "State" }, { key: "size", label: "Size" }, { key: "cost", label: "A month", end: true }, { key: "for", label: "For" }];
    expect(leaving(columns)).toEqual(["for", "size", "cost"]);
    expect(leaving(columns, "for")).toEqual(["size", "cost", "for"]);
    expect(leaving(columns, "title")).toEqual(["for", "size", "cost"]);
  });

  it("what left stands under the name with its label, and the headers still sort their own column", async () => {
    // Room for the name, the state, one column and the buttons.
    const wide = vi.spyOn(Element.prototype, "scrollWidth", "get").mockImplementation(function (this: Element) { return this.querySelectorAll("th").length > 4 ? 900 : 0; });
    try {
      api({ [PAGE]: list([wheel("north", "Running", 10), wheel("south", "Stopped", 2.5)], COLUMNS) }); openAt("/p/mill/wheels");
      await buttons();
      expect(screen.queryByRole("columnheader", { name: /Size/ })).toBeNull();
      expect(screen.getAllByTestId("under-name").map((e) => e.textContent)).toEqual(["Size 4 m", "Size 4 m"]);
      await userEvent.click(screen.getByRole("button", { name: "A month" }));
      expect(screen.getByRole("columnheader", { name: /A month/ })).toHaveAttribute("aria-sort", "ascending");
      expect(screen.getAllByRole("group", { name: /^Buttons for/ }).map((g) => g.getAttribute("aria-label"))).toEqual(["Buttons for south", "Buttons for north"]);
    } finally { wide.mockRestore(); }
  });
});

describe("a list like the agreed server list", () => {
  const rows = [wheel("north", "Running", 10), wheel("south", "Stopped", 2.5, { cells: { size: { text: "4 m", label: "Width" }, cost: 2 } })];
  const name = () => screen.getByRole("columnheader", { name: /Name/ });

  it("rows sent in the order of their names have the arrow at the name; pressed, it turns; any other order has none", async () => {
    api({ [PAGE]: list(rows, COLUMNS) }); openAt("/p/mill/wheels");
    await buttons();
    expect(name()).toHaveAttribute("aria-sort", "ascending");
    await userEvent.click(screen.getByRole("button", { name: "Name" }));
    expect(name()).toHaveAttribute("aria-sort", "descending");
    expect(screen.getAllByRole("group", { name: /^Buttons for/ })[0]).toHaveAccessibleName("Buttons for south");
  });

  it("another order is the tool's own: no arrow, and the rows stay as sent", async () => {
    api({ [PAGE]: list([...rows].reverse(), COLUMNS) }); openAt("/p/mill/wheels");
    await buttons();
    expect(name()).not.toHaveAttribute("aria-sort");
    expect(screen.getAllByRole("group", { name: /^Buttons for/ })[0]).toHaveAccessibleName("Buttons for south");
  });

  it.each([["a plain list", {}], ["a table", COLUMNS]])("%s says at its foot how many it shows, also when narrowed", async (_, more) => {
    api({ [PAGE]: list(rows, { ...more, search: true }) }); openAt("/p/mill/wheels");
    expect(await screen.findByTestId("list-foot")).toHaveTextContent("Showing 2 of 2");
    await userEvent.type(screen.getByRole("searchbox"), "north");
    await waitFor(() => expect(screen.getByTestId("list-foot")).toHaveTextContent("Showing 1 of 2"));
    expect(screen.getByText("1 of 2 rows")).not.toHaveClass("sr-only");
  });

  it("a filter says All with its usual plural, the tool's own words, or its label", async () => {
    const f = { place: "x", region: "r", show: "s" };
    api({ [PAGE]: list([wheel("north", "Running", 1, { facets: f })], { filters: [{ key: "region", label: "Region" }, { key: "place", label: "Place", all: "All places" }, { key: "show", label: "Show" }] }) });
    openAt("/p/mill/wheels");
    const bar = within(await screen.findByRole("group", { name: "Filters" }));
    expect(bar.getAllByRole("button").map((b) => b.textContent)).toEqual(["All regions", "All places", "Show"]);
    expect(bar.getByRole("button", { name: "Filter by Region: All regions" })).toBeInTheDocument();
  });

  it("a red one that has to wait stays red, cannot be pressed and says why", async () => {
    api({ [PAGE]: list(rows, COLUMNS) }); openAt("/p/mill/wheels");
    await userEvent.click((await buttons()).getByRole("button", { name: "More for north" }));
    const remove = await screen.findByRole("menuitem", { name: /Remove/ });
    expect(remove).toHaveClass("text-crit");
    expect(remove).toHaveAttribute("aria-disabled", "true");
    expect(remove).toHaveTextContent("Stop it first");
  });

  it("a cell's own name stands in place of its column's on a card", async () => {
    api({ [PAGE]: list(rows, COLUMNS) }); openAt("/p/mill/wheels");
    await buttons();
    expect([...document.querySelectorAll("td[data-label]")].map((t) => t.getAttribute("data-label"))).toEqual(["Size", "A month", "Width", "A month"]);
  });

  it("a menu line with a tab goes there, and asks the tool for no plan", async () => {
    const calls = api({ [PAGE]: list([wheel("north", "Running", 1, { actions: [{ key: "times", label: "Times", tab: "wheels", menu: true }] })]) });
    openAt("/p/mill/wheels?q=north");
    await userEvent.click((await buttons()).getByRole("button", { name: "More for north" }));
    await userEvent.click(await screen.findByRole("menuitem", { name: "Times" }));
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveValue(""));
    expect(posts(calls)).toEqual([]);
  });
});

it("odd shapes are left out: the row falls back to its one action", () => {
  const row = (more: object) => cleanPage({ kind: "list", title: "W", rows: [{ key: "a", title: "A", ...more }] })!.rows![0];
  expect(row({ actions: "stop" }).actions).toBeUndefined();
  expect(row({ actions: [{ label: "Nothing" }, null] }).actions).toEqual([]);
  expect(row({ actions: [button("s", "S", { ask: "Stop it", menu: 1 })] }).actions![0]).toEqual({ key: "s", label: "S", plan: { action: "s" } });
  expect(row({ cells: { a: 1, b: "x", c: { text: "$1", sort: 1 }, d: [1], e: { sort: 2 } } }).cells).toEqual({ a: 1, b: "x", c: { text: "$1", sort: 1 } });
});
