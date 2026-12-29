import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { CATALOG_TOOL, ID } from "@/test/catalog-answer";
import { collectionsAnswer, LOST, type CollectionsState } from "@/test/catalog-collections-answer";

// The Catalog's Start here, one collection and My list, with the button Save on every table.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const API = "/api/v1/plugins/catalog", PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`, CATALOG = "/p/catalog/catalog-list", ONE = `${CATALOG}?tab=start&collection=1`, MINE = `${CATALOG}?tab=mine`;
const BACK = { action: "undo", what: "collection", number: 1, version: 5 };
function api(state: CollectionsState = "usual", extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [CATALOG_TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/pages/`]: (url: string) => { const body = collectionsAnswer(url.split("/pages/")[1], state); return body ? { body } : { body: { error: "Catalog: it is not there any more" }, status: 404 }; },
    [PLAN]: (_url: string, body: unknown) => ({ body: { status: "ready", line: "Remove “Start here for sales”? It is removed for everybody.", plan: body } }),
    [APPLY]: { status: "done", message: "Collection saved.", number: 1, version: 5, undo: true, undo_with: BACK }, ...extra });
}
const plans = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/plan")).map((c) => c.body);
const card = async () => within(await screen.findByRole("dialog"));
const press = async (name: string | RegExp, inside: { findByRole: typeof screen.findByRole } = screen) => userEvent.click(await inside.findByRole("button", { name }));
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const tabs = () => within(screen.getByRole("navigation", { name: "Catalog" })).getAllByRole("link").map((a) => a.textContent);

describe("Start here", () => {
  it("is what the Catalog opens with, and Find data comes second", async () => {
    api(); openAt(CATALOG);
    expect(await title("Start here")).toBeInTheDocument();
    expect(await screen.findByText("3 tables saved, 1 changed since last week.")).toBeInTheDocument();
    expect(tabs().slice(0, 3)).toEqual(["Start here", "Find data", "Words"]);
    expect(tabs()).not.toContain("My list");
    expect(within(screen.getByRole("list", { name: "Good first choices" })).getAllByRole("listitem")).toHaveLength(1);
    expect(within(screen.getByRole("list", { name: "All collections" })).getAllByRole("listitem").map((r) => r.textContent)).toEqual(["ReturnsA few tables.2 tablesNo owner", "Start here for salesA few tables.2 tablesPriya N.1 changed since last week"]);
    await userEvent.click(screen.getByRole("link", { name: "Find data" }));
    expect(await title("Catalog")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "sales.orders" })).toBeInTheDocument();
  });

  it("an older Catalog opens with the list, has neither tab nor Save, and an old link is no failure", async () => {
    api("older"); const page = openAt(CATALOG);
    await screen.findByRole("link", { name: "sales.orders" });
    expect(await title("Catalog")).toBeInTheDocument();
    expect(tabs()).not.toContain("Start here");
    expect(tabs()).not.toContain("My list");
    expect(screen.queryByRole("button", { name: /to my list/ })).toBeNull();
    page.unmount();
    for (const old of [`${CATALOG}?tab=start`, ONE, MINE]) {
      const at = openAt(old);
      expect(await screen.findByRole("heading", { name: "Not here yet" })).toBeInTheDocument();
      expect(screen.queryByRole("alert")).toBeNull();
      at.unmount();
    }
  });

  it("an address with a search from before still opens the list, and clearing it stays there", async () => {
    api(); openAt(`${CATALOG}?q=orders`);
    // The list itself: the tab has the same title while it is read.
    await screen.findByRole("searchbox");
    expect(await title("Catalog")).toBeInTheDocument();
    await userEvent.clear(await screen.findByRole("searchbox", { name: "Search the catalog" }));
    await waitFor(() => expect(window.location.search).toBe("?tab=find"));
    expect(await title("Catalog")).toBeInTheDocument();
  });

  it("the tool searches and cuts into pages", async () => {
    const calls = api("many"); openAt(CATALOG);
    expect(await screen.findByText("Showing 1 to 50 of 62")).toBeInTheDocument();
    await press("Next");
    expect(await screen.findByText("Showing 51 to 62 of 62")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox"), "zebra");
    expect(await screen.findByRole("heading", { name: "Nothing found" })).toBeInTheDocument();
    expect(calls.map((c) => c.url)).toContain(`${API}/pages/start?q=zebra`);
    await press("Clear the search");
    expect(await screen.findByText("Showing 1 to 50 of 62")).toBeInTheDocument();
  });

  it("empty: an editor makes the first one, somebody who only looks finds data", async () => {
    api("empty"); const page = openAt(CATALOG);
    expect(await screen.findByRole("button", { name: "Make the first collection" })).toBeInTheDocument();
    page.unmount();
    api("reader"); openAt(CATALOG);
    await screen.findByRole("list", { name: "All collections" });
    expect(screen.queryByRole("button", { name: "Make a collection" })).toBeNull();
  });

  it("something is wrong: the tool not read, and the collection with a table that is gone", async () => {
    api("gone"); openAt(CATALOG);
    expect(await screen.findByTestId("catalog-late")).toHaveTextContent(/^One source did not answerChanges in AWS Glue are known up to December 23\. The last try did not work\. Tidewater tries again by itself\.Try again$/);
    const box = screen.getByTestId("catalog-told");
    expect(box).toHaveTextContent("One collection has a table that is gone.Start here for sales. The link is kept for 90 days, in case the table comes back.");
    await userEvent.click(within(box).getByRole("link", { name: "Start here for sales" }));
    expect(await title("Start here for sales")).toBeInTheDocument();
  });

  it("cannot be read: says so and asks again", async () => {
    api("usual", { [`${API}/pages/start`]: () => ({ status: 503, body: { error: "Catalog: the disk is full" } }) }); openAt(CATALOG);
    expect(await screen.findByText(/the disk is full/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("a new collection: a name first, then its tables and words, and it opens", async () => {
    const calls = api(); openAt(CATALOG);
    await press("Make a collection");
    await userEvent.click(await (await card()).findByRole("button", { name: "Save" }));
    expect((await card()).getByRole("alert")).toHaveTextContent("Type a name first.");
    const d = await card();
    expect(d.getByLabelText("Who is responsible for it")).toHaveValue("Alex T.");
    await userEvent.type(d.getByLabelText("Name"), " Deliveries ");
    await userEvent.type(d.getByRole("searchbox", { name: "Search tables" }), "sales.");
    await userEvent.click(await d.findByLabelText("sales.order_items"));
    await userEvent.click(await d.findByLabelText("sales.customers"));
    await press("Put first: sales.customers", d);
    await press("Refund", d);
    await userEvent.click(d.getByLabelText(/^Show it at the top/));
    await press("Save", d);
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "collection", number: null, version: 0, name: "Deliveries", text: null, owner: "Alex T.", top: true, tables: [ID("sales.customers"), ID("sales.order_items")], words: [8] }]));
    expect(await title("Start here for sales")).toBeInTheDocument();
    expect(await screen.findByText("Collection saved.")).toBeInTheDocument();
  });
});

describe("one collection", () => {
  it("shows its tables, who to ask and its words, and what changed", async () => {
    api(); openAt(ONE);
    const rows = within(await screen.findByRole("list", { name: "Tables" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent(/^sales\.ordersRecommendedStart with this oneOne row for each order\.Changed since last week★ Saved$/);
    expect(rows[1]).toHaveTextContent("Use sales.orders instead.");
    expect(screen.getByTestId("catalog-looks-after")).toHaveTextContent("Priya N.Ask here first.");
    expect(screen.getByText("Last changed by Omar T., December 12.")).toBeInTheDocument();
    await press("Changed since last week: sales.orders");
    const d = await card();
    expect(await d.findByText("Since December 17.")).toBeInTheDocument();
    expect(d.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["A new column: refund_reasonAmazon Redshift, December 23Now: refund_reason, varchar", "The owner changedPriya N., December 21Before: Omar T.Now: Priya N."]);
    await userEvent.click(d.getByRole("link", { name: "Open the table" }));
    expect(await title("sales.orders")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Back to the collection" }));
    expect(await title("Start here for sales")).toBeInTheDocument();
  });

  it("goes page by page through thousands", async () => {
    api("many"); openAt(ONE);
    expect(await screen.findByText("Showing 1 to 50 of 1,240")).toBeInTheDocument();
    await press("Next");
    expect(await screen.findByText("Showing 51 to 100 of 1,240")).toBeInTheDocument();
  });

  it("a table that is gone is taken out, and somebody is responsible for it again", async () => {
    const calls = api("gone"); openAt(ONE);
    expect(await screen.findByTestId("catalog-told")).toHaveTextContent("One table is gone for now.");
    await press("Take it out: sales.vouchers");
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "collection", number: 1, version: 4, take_out: LOST }]));
    await waitFor(() => expect(screen.getByRole("button", { name: "I am responsible for it" })).toBeEnabled());
    await press("I am responsible for it");
    await waitFor(() => expect(plans(calls)[1]).toEqual({ action: "collection", number: 1, version: 4, look_after: true }));
  });

  it("with names off nobody is asked to be responsible for it", async () => {
    api("names-off"); openAt(ONE);
    expect(await screen.findByTestId("catalog-looks-after")).toHaveTextContent("No one now, so no one keeps it up to date.");
    expect(screen.getByRole("button", { name: "Change it" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "I am responsible for it" })).toBeNull();
  });

  it("saves all to my list, and Undo sends the tool's own way back", async () => {
    const calls = api(); openAt(ONE);
    await press("Save all to my list");
    await press("Undo");
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "save-to-list", collection: 1 }, BACK]));
  });

  it("somebody who only looks saves tables, and changes nothing else", async () => {
    api("reader"); openAt(ONE);
    expect(await screen.findByRole("button", { name: "Save sales.orders_old to my list" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Change it" })).toBeNull();
  });

  it("two at once: what was typed stays, and the next Save goes with the newer version", async () => {
    let version = 4;
    const calls = api("usual", {
      [`${API}/pages/collection-edit`]: (url: string) => { const a = collectionsAnswer(url.split("/pages/")[1]) as { data: object }; return { body: { ...a, data: { ...a.data, version } } }; },
      [PLAN]: (_url: string, body: unknown) => ((body as { version: number }).version === 5 ? { body: { status: "ready", line: "x", plan: body } } : { status: 409, body: { error: "Omar T. changed this collection while you were typing. Nothing is lost." } }),
    });
    openAt(ONE);
    await press("Change it");
    const d = await card();
    await userEvent.type(await d.findByLabelText("Name"), " and more");
    version = 5;
    await press("Save", d);
    expect(await d.findByText(/Omar T\. changed this collection/)).toBeInTheDocument();
    expect(d.getByLabelText("Name")).toHaveValue("Start here for sales and more");
    await waitFor(() => expect(d.getByRole("button", { name: "Save" })).toBeEnabled());
    await press("Save", d);
    await waitFor(() => expect(plans(calls).map((p) => (p as { version: number }).version)).toEqual([4, 5]));
  });

  it("the tool's no stands at its field, and with names off nobody is asked for one", async () => {
    const calls = api("names-off", { [PLAN]: () => ({ status: 422, body: { error: "Not saved.", problems: { top: "Six are at the top already. Take one of them down first." }, fields: { top: "Six are at the top already. Take one of them down first." } } }) });
    openAt(ONE);
    await press("Change it");
    const d = await card();
    await d.findByLabelText("Name");
    expect(d.queryByLabelText("Who is responsible for it")).toBeNull();
    await press("Save", d);
    expect(await d.findByRole("alert")).toHaveTextContent("Six are at the top already.");
    expect(plans(calls)[0]).not.toHaveProperty("owner");
  });

  it("is removed only after a second yes, in the tool's words", async () => {
    const calls = api(); openAt(ONE);
    await press("Change it");
    await press("Remove collection", await card());
    expect(await screen.findByRole("dialog", { name: "Remove “Start here for sales”?" })).toHaveTextContent("It is removed for everybody.");
    expect(calls.some((c) => c.url.endsWith("/apply"))).toBe(false);
    await press("Remove it", await card());
    expect(await title("Start here")).toBeInTheDocument();
    expect(plans(calls)).toEqual([{ action: "collection-remove", number: 1, version: 4 }]);
  });

  it("one with nothing in it, and one that is not there any more", async () => {
    api(); const page = openAt(`${CATALOG}?collection=2`);
    expect(await screen.findByRole("button", { name: "Add tables" })).toBeInTheDocument();
    page.unmount();
    openAt(`${CATALOG}?collection=99`);
    expect(await screen.findByRole("heading", { name: "This collection is not there any more" })).toBeInTheDocument();
  });
});

describe("My list, the first card of Start here", () => {
  const mine = async () => within(await screen.findByTestId("catalog-my-card"));

  it("says how many are saved and what changed, and opens a table and the whole list", async () => {
    const calls = api(); openAt(CATALOG);
    const my = await mine();
    expect(my.getByText("3 tables saved, 1 changed since last week.")).toBeInTheDocument();
    const rows = within(await my.findByRole("list", { name: "Changed in my list" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual(["sales.ordersA new column: refund_reason, and 1 more change. December 23.Open"]);
    expect(calls.map((c) => c.url)).toContain(`${API}/pages/mine?show=changed`);
    await userEvent.click(my.getByRole("link", { name: "Open sales.orders" }));
    await userEvent.click(await screen.findByRole("link", { name: "Back to Start here" }));
    await userEvent.click((await mine()).getByRole("link", { name: "See all 3 tables" }));
    expect(await title("My list")).toBeInTheDocument();
    expect(window.location.search).toBe("?tab=mine");
    expect(within(screen.getByRole("navigation", { name: "Catalog" })).getByRole("link", { name: "Start here" })).toHaveAttribute("aria-current", "page");
    await userEvent.click(screen.getByRole("link", { name: "Back to Start here" }));
    expect(await title("Start here")).toBeInTheDocument();
  });

  it("nothing saved: one line, also while there are no collections, and a table can be saved there", async () => {
    api("empty"); openAt(CATALOG);
    const my = await mine();
    expect(screen.getByTestId("catalog-my-card")).toHaveTextContent(/^My list: nothing saved yetSave a table$/);
    expect(my.queryByRole("link")).toBeNull();
    expect(await screen.findByRole("heading", { name: "No collections yet" })).toBeInTheDocument();
    await userEvent.click(my.getByRole("button", { name: "Save a table" }));
    expect(await screen.findByRole("dialog", { name: "Save a table to my list" })).toBeInTheDocument();
  });

  it("a tool did not answer: since when changes are not known, no changes shown, and Try again asks again", async () => {
    const calls = api("gone"); openAt(CATALOG);
    const my = await mine();
    expect(my.getByText("3 tables saved, changes not known since December 23, 1 gone for now.")).toBeInTheDocument();
    expect(my.queryByRole("list")).toBeNull();
    const asked = () => calls.filter((c) => c.url === `${API}/pages/start`).length, before = asked();
    await press("Try again");
    await waitFor(() => expect(asked()).toBe(before + 1));
  });
});

describe("My list", () => {
  it("shows what changed first, and takes a table off", async () => {
    const calls = api(); openAt(MINE);
    const rows = within(await screen.findByRole("list", { name: "My list" })).getAllByRole("listitem");
    expect(rows[0]).toHaveTextContent("A new column: refund_reason, and 1 more change. December 23.");
    expect(rows[1]).toHaveTextContent("No change since last week.");
    expect(screen.getByTestId("catalog-my-counts")).toHaveTextContent("1changed since December 171as they were");
    await press("Saved: take sales.customers off my list");
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "take-off-list", ids: [ID("sales.customers")] }]));
  });

  it("a saved table that is gone keeps its place, and the tool's note is shown", async () => {
    api("gone"); openAt(MINE);
    expect((await screen.findByRole("list", { name: "My list" })).firstChild).toHaveTextContent("Gone for nowNot in the catalog since December 24.");
    expect(screen.getByTestId("catalog-my-counts")).toHaveTextContent("1gone for nowColumns that came or went are known since December 24.");
  });

  it("empty: a table is picked and saved, without those saved already", async () => {
    const calls = api("empty"); openAt(MINE);
    await press("Save a table");
    const d = await card();
    await press("Save", d);
    expect(d.getByRole("alert")).toHaveTextContent("Pick a table first.");
    await userEvent.type(d.getByRole("searchbox", { name: "Search tables" }), "sales.");
    await userEvent.click(await d.findByLabelText("sales.customers"));
    expect(d.queryByLabelText("sales.orders")).toBeNull();
    await press("Save", d);
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "save-to-list", ids: [ID("sales.customers")] }]));
  });
});

describe("Save on a table", () => {
  it("stands on each table of the list, not on a bucket, and says why when it does not work", async () => {
    api("usual", { [PLAN]: () => ({ status: 409, body: { error: "There is room for 5,000 tables on your list." } }) }); openAt(`${CATALOG}?tab=find`);
    expect(await screen.findByRole("button", { name: "Saved: take sales.orders off my list" })).toHaveAttribute("aria-pressed", "true");
    expect(within(screen.getByRole("table", { name: "Catalog" })).getAllByRole("button", { name: /my list$/ }).length).toBeLessThan(screen.getAllByRole("row").length - 1);
    await press("Save sales.customers to my list");
    expect(await screen.findByText(/There is room for 5,000 tables on your list\./)).toBeInTheDocument();
  });

  it("stands on a table's page, with the collections it is in", async () => {
    api(); openAt(`${CATALOG}?tab=find&open=${encodeURIComponent(ID("sales.orders"))}`);
    expect(await screen.findByRole("button", { name: "Saved: take sales.orders off my list" })).toBeInTheDocument();
    await userEvent.click(within(screen.getByTestId("catalog-in")).getByRole("link", { name: "Start here for sales" }));
    expect(await title("Start here for sales")).toBeInTheDocument();
  });
});
