import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { CATALOG_TOOL, catalogAnswer } from "@/test/catalog-answer";
import { BROUGHT, LOOK, missingAnswer, type MissingState } from "@/test/catalog-missing-answer";
import { wordsAnswer } from "@/test/catalog-words-answer";

// The Catalog's tab "What is missing" and the file brought back, against a made-up tool.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });
const API = "/api/v1/plugins/catalog", PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`, LIST = "/p/catalog/catalog-list", HERE = `${LIST}?tab=missing`;
let state: MissingState, brought: unknown;
function api(first: MissingState = "usual", extra: Record<string, Answer> = {}): Call[] {
  state = first; brought = null;
  return mockApi({
    "/api/v1/plugins": { plugins: [CATALOG_TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/pages/`]: (url: string) => { const body = missingAnswer(url.split("/pages/")[1], state, brought); return body ? { body } : { body: { error: "Catalog: no such page" }, status: 404 }; },
    [PLAN]: (_url: string, body: unknown) => ({ body: (body as { action: string }).action === "undo" ? { status: "ready", line: "x", plan: { action: "undo", what: "file" } } : { status: "ready", line: "This file brings in a lot.", plan: { action: "bring-in", seen: "s" }, look: LOOK } }),
    [APPLY]: (_url: string, body: unknown) => { const undo = (body as { plan: { action: string } }).plan.action === "undo"; state = undo ? "usual" : "filled"; brought = undo ? { ...BROUGHT, undo: false } : BROUGHT; return { body: { status: "done", message: "ok", version: 7, undo: !undo } }; }, ...extra });
}
const sent = (calls: Call[], end: string) => calls.filter((c) => c.method === "POST" && c.url.endsWith(end)).map((c) => c.body);
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));
const list = async () => within(await screen.findByRole("list", { name: "What is missing" })).getAllByRole("listitem");
const give = async (text: string | Uint8Array<ArrayBuffer> = "id,description\nx,y\n", name = "missing.csv") => { await screen.findByRole("dialog"); fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File([text], name)] } }); };
const bring = async () => { await press("Bring a file back"); await give(); await screen.findByRole("dialog", { name: "Bring in 8 changes?" }); };

describe("the tab", () => {
  it("counts by tool, database and schema, and lists the most used first", async () => {
    const calls = api(); openAt(LIST);
    await userEvent.click(await screen.findByRole("link", { name: "What is missing" }));
    expect(await screen.findByText("Of 14 entries, 4 have no description, 4 have no owner and 11 have no mark.")).toBeInTheDocument();
    expect((await list())[1]).toHaveTextContent("sales.order_itemsTable in crm-prodNo descriptionNo mark");
    const where = within(screen.getByRole("table", { name: "Where something is missing" }));
    expect(where.getAllByRole("row").map((r) => r.textContent)).toEqual(["Tool, database and schemaNo descriptionNo ownerNo mark", "Amazon Redshift202", "crm-prod › dev › sales 2 of 4102", "crm-prod › dev › marketing 1 of 1100",
      "Amazon S3103", "us-east-1 3 of 3103", "AWS Glue146", "us-east-1 › shop_lake 3 of 3113", "us-east-1 › web_logs 3 of 3033"]);
    expect(calls.filter((c) => c.url.includes("/pages/missing")).map((c) => c.url)).toEqual([`${API}/pages/missing`]);   // one question for the numbers and the list
    expect(screen.getByRole("link", { name: "What is missing" })).toHaveAttribute("aria-current", "page");
  });

  it("one place, one thing that is missing, and Clear; a table's page leads back", async () => {
    const calls = api(); openAt(HERE);
    await press(/shop_lake/);
    await waitFor(() => expect(calls.some((c) => c.url === `${API}/pages/missing?tool=glue&place=us-east-1&database=shop_lake`)).toBe(true));
    expect(await screen.findByText("3 of 12 entries")).toBeInTheDocument();
    await press("No owner 1");
    expect(await screen.findByText("1 of 12 entries")).toBeInTheDocument();
    expect(screen.getByText("Only the 1 entry you filtered")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /web_logs/ })).toBeInTheDocument();   // the places stay whole
    await userEvent.click(screen.getByRole("link", { name: "shop_lake" }));
    await userEvent.click(await screen.findByRole("link", { name: "Back to what is missing" }));
    expect(await screen.findByText("1 of 12 entries")).toBeInTheDocument();
    await press("Clear");
    expect(await screen.findByText("12 entries")).toBeInTheDocument();
    expect(window.location.search).toBe("?tab=missing");
  });

  it("thousands: pages and a search, and the file has the same filter", async () => {
    const calls = api("many", { [`${API}/list-file/missing-csv`]: { text: "id\nx\n", rows: 1, after: null, total: null } }); openAt(HERE);
    expect(await screen.findByText("Showing 1 to 50 of 3,000.")).toBeInTheDocument();
    await press("Next");
    expect(await screen.findByText("Showing 51 to 100 of 3,000.")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search what is missing" }), "t0007");
    expect(await screen.findByText("1 of 3,000 entries")).toBeInTheDocument();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    await press("Download as CSV");
    await waitFor(() => expect(calls.some((c) => c.url === `${API}/list-file/missing-csv?q=t0007`)).toBe(true));
  });

  it("a tool that cannot search here gets no search box", async () => {
    api("no-search"); openAt(HERE);
    await list();
    expect(screen.queryByRole("searchbox", { name: "Search what is missing" })).toBeNull();
  });

  it("names off: owners are left out everywhere", async () => {
    api("names-off"); openAt(HERE);
    await list();
    expect(screen.queryByText("No owner")).toBeNull();
    expect(screen.queryByRole("button", { name: /No owner/ })).toBeNull();
  });

  it("nothing is missing", async () => {
    api("nothing"); openAt(HERE);
    expect(await screen.findByRole("heading", { name: "Nothing is missing here" })).toBeInTheDocument();
    expect(screen.getByText("Every entry has a description, an owner and a mark.")).toBeInTheDocument();
  });

  it("could not be read, and Try again", async () => {
    let ok = false;
    api("usual", { [`${API}/pages/missing`]: (url: string) => (ok ? { body: missingAnswer(url.split("/pages/")[1]) } : { status: 503, body: { error: "Catalog: it did not answer" } }) }); openAt(HERE);
    expect(await screen.findByRole("heading", { name: "What is missing could not be read" })).toBeInTheDocument();
    expect(screen.getByText("Nothing has changed.")).toBeInTheDocument();
    ok = true;
    await press("Try again");
    expect(await list()).toHaveLength(12);
  });

  it("an older Catalog: no tab, and an old link says so without an error", async () => {
    api("usual", { [`${API}/pages/`]: (url: string) => { const body = catalogAnswer(url.split("/pages/")[1]); return body ? { body } : { body: { error: "Catalog: no such page" }, status: 404 }; } });
    const { unmount } = openAt(LIST);
    await screen.findByRole("link", { name: "sales.orders" });
    await waitFor(() => expect(screen.queryByRole("link", { name: "What is missing" })).toBeNull());
    unmount();
    openAt(HERE);
    expect(await screen.findByText("It comes with a newer version of Catalog.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("one strip with the tab Words, the same three on each tab, and each leads back", async () => {
    api("usual", { [`${API}/pages/`]: (url: string) => { const page = url.split("/pages/")[1], body = (page.startsWith("words") ? null : missingAnswer(page, state, brought)) ?? wordsAnswer(page, "usual"); return body ? { body: { ...(body as object), may_edit: true } } : { body: { error: "Catalog: no such page" }, status: 404 }; } });
    openAt(LIST);
    const names = () => within(screen.getByRole("navigation", { name: "Catalog" })).getAllByRole("link").map((l) => l.textContent);
    for (const [tab, title] of [["What is missing", "What is missing"], ["Words", "Words"], ["Find data", "Catalog"]]) {
      await userEvent.click(await screen.findByRole("link", { name: tab }));
      expect(await screen.findByRole("heading", { level: 1, name: title })).toBeInTheDocument();
      await waitFor(() => expect(names()).toEqual(["Find data", "Words", "What is missing"]));
      expect(screen.getAllByRole("navigation", { name: "Catalog" })).toHaveLength(1);
    }
  });

  it("who may not change Catalog can download, not bring back", async () => {
    api("reader"); openAt(HERE);
    expect(await screen.findByText("You can download the list.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Download as CSV" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Bring a file back" })).toBeNull();
  });
});

describe("the file, brought back", () => {
  it("shows every change before the yes, says what is left, and Undo asks first too", async () => {
    const calls = api(); openAt(HERE);
    await bring();
    const card = screen.getByTestId("catalog-bring");
    expect(card).toHaveTextContent("missing.csv brings in 4 descriptions, 2 owners and 2 marks. Nothing changes in AWS.");
    expect(card).toHaveTextContent("1 change replaces what a person wrotesales.customers descriptionNow: One row for each customer. (Priya N., December 2)New: One row for each customer, with country and first order.");
    expect(card).toHaveTextContent("Left out, 1Row 9, sales.old_orders: nothing in the catalog has this name.");
    expect(sent(calls, "/plan")).toEqual([{ action: "bring-in", text: "id,description\nx,y\n" }]);
    expect(sent(calls, "/apply")).toEqual([]);
    await press("Bring in 8 changes");
    expect(await screen.findByRole("dialog", { name: "Brought in: 8 changes" })).toHaveTextContent("3 entries have everything now. 9 still have something missing.");
    expect(sent(calls, "/apply")).toEqual([{ plan: { action: "bring-in", seen: "s" } }]);
    await press("Undo");
    expect(await screen.findByRole("dialog", { name: "Undo missing.csv?" })).toHaveTextContent("8 changes go back to what was there before. What somebody changed since stays as it is now.");
    expect(sent(calls, "/apply")).toHaveLength(1);
    await press("Undo 8 changes");
    expect(await screen.findByRole("dialog", { name: "Undone" })).toHaveTextContent("8 changes went back.");
    expect(sent(calls, "/plan")[1]).toEqual({ action: "undo", what: "file", version: 7 });
  });

  it("the last file can be undone later, also when nothing is missing any more", async () => {
    api("nothing"); brought = BROUGHT; openAt(HERE);
    await press("Bring a file back");
    expect(await screen.findByText(/^Last file: 8 changes, by Sam Rivera, /)).toBeInTheDocument();
    await press("Undo");
    expect(await screen.findByRole("dialog", { name: "Undo the last file?" })).toBeInTheDocument();
  });

  it("a file with wrong rows changes nothing and names each row", async () => {
    const calls = api("usual", { [PLAN]: () => ({ status: 422, body: { error: "Catalog: this can’t be used", fields: { "row 4, owner": "Only a description and words go with a column.", "row 7": "Row 4 is about the same. Keep one of them.", text: "3 more cells cannot be used." } } }) }); openAt(HERE);
    await press("Bring a file back");
    await give();
    const card = await screen.findByRole("dialog", { name: "This file can’t be used" });
    expect(within(card).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Row 4, owner: A column or a word can only have a description, not an owner.", "Row 7: Row 4 is about the same entry. Keep one of them.", " 3 more cells cannot be used."]);
    expect(card).toHaveTextContent("Nothing has changed. Fix these rows in the file, then choose it again.");
    expect(sent(calls, "/apply")).toEqual([]);
  });

  it("a spreadsheet's own file, letters that cannot be read and a file that is too big are not sent", async () => {
    const calls = api(); openAt(HERE);
    await press("Bring a file back");
    await give(new Uint8Array([0x50, 0x4b, 3, 4, 0]), "missing.xlsx");
    expect(await screen.findByText(/^This is a spreadsheet, not a CSV file\./)).toBeInTheDocument();
    await give(new Uint8Array([0x69, 0x64, 0x0a, 0xe9, 0x0a]));
    expect(await screen.findByText(/^Some letters in this file cannot be read\./)).toBeInTheDocument();
    await give("x".repeat(800_001));
    expect(await screen.findByText(/^This file is too big for this page\./)).toBeInTheDocument();
    expect(sent(calls, "/plan")).toEqual([]);
  });

  it("a file that changes nothing says so and has nothing to say yes to", async () => {
    api("usual", { [PLAN]: { status: "nothing", line: "This file changes nothing.", plan: null, look: { ...LOOK, total: 0, replaces: 0, changes: [], missing: [], missing_total: 0 } } }); openAt(HERE);
    await press("Bring a file back");
    await give();
    const card = await screen.findByRole("dialog", { name: "This file changes nothing" });
    expect(within(card).queryByRole("button", { name: /^Bring in/ })).toBeNull();
  });

  it("the catalog changed since: nothing is saved, and Look again reads the same file once more", async () => {
    const calls = api("usual", { [APPLY]: () => ({ status: 409, body: { error: "Catalog: The catalog changed since you looked, so nothing is brought in." } }) }); openAt(HERE);
    await bring();
    await press("Bring in 8 changes");
    expect(await screen.findByRole("alert")).toHaveTextContent("so nothing is brought in");
    await press("Look again");
    expect(await screen.findByRole("button", { name: "Bring in 8 changes" })).toBeEnabled();
    expect(sent(calls, "/plan")).toHaveLength(2);
  });

  it("thousands of changes come in pages with a search, and those that did not fit are said", async () => {
    const changes = Array.from({ length: 1200 }, (_, i) => ({ ...LOOK.changes[2], name: `sales.t${i + 1}` }));
    api("usual", { [PLAN]: { status: "ready", line: "This file brings in 1,500 descriptions. Nothing changes in AWS.", plan: { action: "bring-in" }, look: { ...LOOK, total: 1500, replaces: 0, changes, more: 300 } } }); openAt(HERE);
    await press("Bring a file back");
    await give();
    const card = await screen.findByRole("dialog", { name: "Bring in 1,500 changes?" });
    expect(card).toHaveTextContent("This file brings in 1,500 descriptions.");
    expect(card).toHaveTextContent("Showing 1 to 50 of 1,200.");
    expect(card).toHaveTextContent("300 more changes do not fit here, and would be brought in too.");
    await userEvent.type(within(card).getByRole("searchbox", { name: "Search the changes" }), "t1200");
    expect(within(card).getByText("sales.t1200")).toBeInTheDocument();
  });
});
