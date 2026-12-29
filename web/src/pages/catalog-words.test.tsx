import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { CATALOG_TOOL, ID } from "@/test/catalog-answer";
import { wordsAnswer, type WordsState } from "@/test/catalog-words-answer";

// The Catalog's tab Words, and on one thing's page its owner, trust mark, words and who changed what.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const API = "/api/v1/plugins/catalog", PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`, LIST = "/p/catalog/catalog-list", WORDS = `${LIST}?tab=words`;
const at = (name: string) => `${LIST}?open=${encodeURIComponent(ID(name))}`;
function api(state: WordsState = "usual", extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [CATALOG_TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/pages/`]: (url: string) => { const body = wordsAnswer(url.split("/pages/")[1], state); return body ? { body } : { body: { error: "Catalog: there is no such page" }, status: 404 }; },
    [PLAN]: (_url: string, body: unknown) => ({ body: { status: "ready", line: "It will be saved.", plan: body } }),
    [APPLY]: { status: "done", message: "Saved here.", version: 4, undo: true }, ...extra });
}
const plans = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/plan")).map((c) => c.body);
const card = async () => within(await screen.findByRole("dialog"));
const press = async (name: string | RegExp, inside: { findByRole: typeof screen.findByRole } = screen) => userEvent.click(await inside.findByRole("button", { name }));
const refused = (error: string) => ({ status: 409, body: { error } });

describe("the tab Words", () => {
  it("is beside the list, and shows each word with what it means and what goes with it", async () => {
    api(); openAt(LIST);
    await userEvent.click(await screen.findByRole("link", { name: "Words" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Words" })).toBeInTheDocument();
    const rows = within(await screen.findByRole("list", { name: "Words" })).getAllByRole("listitem").map((r) => r.textContent);
    expect(rows).toHaveLength(8);
    expect(rows[0]).toBe("Active customerSomebody who placed an order in the last 90 days.2 tables");
    expect(rows[1]).toMatch(/No table yet$/);
    expect(rows[7]).toMatch(/1 table, 1 column$/);
    expect(screen.getByText("Showing 1 to 8 of 8.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Find data" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Catalog" })).toBeInTheDocument();
  });

  it("the tool searches, and nothing found has a way back", async () => {
    const calls = api(); openAt(WORDS);
    await userEvent.type(await screen.findByRole("searchbox", { name: "Search the words" }), "payroll");
    expect(await screen.findByText("No word has this in it. Try a shorter one.")).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes("words?q=")).map((c) => c.url)).toEqual([`${API}/pages/words?q=payroll`]);
    await press("Clear the search");
    expect(await screen.findByText("Showing 1 to 8 of 8.")).toBeInTheDocument();
  });

  it("goes page by page through thousands", async () => {
    api("many-words"); openAt(WORDS);
    expect(await screen.findByText("Showing 1 to 50 of 2,000.")).toBeInTheDocument();
    await press("Next");
    expect(await screen.findByText("Showing 51 to 100 of 2,000.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
  });

  it("no words yet: an editor adds the first one, somebody who only looks is told who can", async () => {
    const calls = api("no-words"); openAt(WORDS);
    await press("Add the first word");
    const c = await card();
    await press("Save the word", c);
    expect(c.getAllByRole("alert").map((a) => a.textContent)).toEqual(["Type a word first.", "Write what the word means."]);
    await userEvent.type(c.getByLabelText("Word"), " Order ");
    await userEvent.type(c.getByLabelText("What does it mean?"), "What a customer places.");
    await userEvent.type(c.getByRole("searchbox", { name: "Search tables and buckets" }), "sales.orders");
    await userEvent.click(await c.findByLabelText(/^sales\.orders(?!_)/));
    await press("Save the word", c);
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "word", number: null, version: 0, word: "Order", meaning: "What a customer places.", tables: [ID("sales.orders")] }]));
  });

  it("a page that cannot be read says so and asks again", async () => {
    api("usual", { [`${API}/pages/words`]: () => ({ status: 503, body: { error: "Catalog: the disk is full" } }) }); openAt(WORDS);
    expect(await screen.findByText(/the disk is full/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("an older Catalog has no tab, and an old link is no failure", async () => {
    api("older"); const page = openAt(LIST);
    await screen.findByRole("link", { name: "sales.orders" });
    expect(screen.queryByRole("link", { name: "Words" })).toBeNull();
    page.unmount();
    openAt(WORDS);
    expect(await screen.findByRole("heading", { name: "No word list yet" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("one word", () => {
  it("a table that is gone for now stays, is said, and goes back with a save", async () => {
    const calls = api(); openAt(WORDS);
    await press("Campaign");
    const c = await card();
    expect(await c.findByText("Written by Maya R., December 12.")).toBeInTheDocument();
    expect(c.getByText("marketing.leads").closest("li")).toHaveTextContent("Not in the catalog now. The link is kept for 90 days, in case it comes back.");
    await press("Change it", c);
    const e = await card();
    await userEvent.type(e.getByLabelText("What does it mean?"), " Really.");
    await press("Save the word", e);
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "word", number: 3, version: 1, word: "Campaign", meaning: "One round of messages to customers, with a start day. Really.",
      tables: [ID("marketing.campaigns"), "redshift:crm-prod-use1-k2m9/dev/marketing.leads"] }]));
  });

  it("leads to its table, and back to the words", async () => {
    api(); openAt(WORDS);
    await press("Refund");
    expect((await (await card()).findByText("refund_reason")).closest("li")).toHaveTextContent("sales.orders, column refund_reason");
    await userEvent.click((await card()).getByRole("link", { name: "finance.daily_revenue" }));
    expect(await screen.findByRole("heading", { level: 1, name: "finance.daily_revenue" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Back to the words" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Words" })).toBeInTheDocument();
  });

  it("is taken away only after a second yes", async () => {
    const calls = api(); openAt(WORDS);
    await press("Basket");
    await press("Change it", await card());
    await press("Take the word away", await card());
    expect(await screen.findByRole("dialog")).toHaveTextContent("Take “Basket” away?");
    expect(await screen.findByRole("dialog")).toHaveTextContent("This cannot be undone.");
    expect(plans(calls)).toEqual([]);
    await press("Take the word away", await card());
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "word", number: 2, version: 1, word: null }]));
  });

  it("somebody else saved first: what is typed stays, what is there now shows, and the next save is about that", async () => {
    let newer = false;
    const calls = api("usual", {
      [`${API}/pages/word?`]: () => { const doc = structuredClone(wordsAnswer("word?number=2")!) as { data: Record<string, unknown> }; if (newer) Object.assign(doc.data, { meaning: "Lena's words", version: 7 }); return { body: doc }; },
      [PLAN]: (_url: string, body: unknown) => ((body as { version: number }).version === 7 ? { body: { status: "ready", plan: body } } : (newer = true, refused("Catalog: Lena K. changed this while you had it open."))) });
    openAt(WORDS);
    await press("Basket");
    await press("Change it", await card());
    const c = await card();
    await userEvent.type(c.getByLabelText("What does it mean?"), " Mine.");
    await press("Save the word", c);
    expect(await c.findByText(/Basket\. Lena's words/)).toBeInTheDocument();
    expect(c.getByLabelText("What does it mean?")).toHaveValue("What a visitor has picked but not ordered yet. Mine.");
    await press("Save the word", c);
    await waitFor(() => expect(plans(calls).map((p) => (p as { version: number }).version)).toEqual([1, 7]));
  });
});

describe("on one table's page", () => {
  it("the owner says where it is from, and the mark who set it", async () => {
    api(); openAt(at("sales.orders"));
    const box = await screen.findByTestId("catalog-owner");
    expect(box).toHaveTextContent("Priya N.Owner. Typed by Priya N., December 12.");
    expect(box).toHaveTextContent("Recommended Checked against the shop every morning.Set by Priya N., December 12.");
    expect(screen.getAllByRole("button", { name: "Change the mark" })).toHaveLength(1);
    expect(screen.queryByRole("navigation", { name: "sales.orders" })).toBeNull();   // one tab alone is no strip
  });

  it("an owner is typed in place of the tool's, and can be undone", async () => {
    const calls = api(); openAt(at("sales.customers"));
    expect(await screen.findByTestId("catalog-owner")).toHaveTextContent("Owner. Amazon Redshift says so.");
    await press("Change the owner");
    const c = await card();
    expect(c.getByText("Amazon Redshift names Priya N. What you type here is shown in its place.")).toBeInTheDocument();
    expect(c.queryByRole("button", { name: "Take it away" })).toBeNull();
    await userEvent.clear(c.getByLabelText("Who is responsible for it?"));
    await press("Save the owner", c);
    expect(c.getByRole("alert")).toHaveTextContent("Type a name first.");
    await userEvent.type(c.getByLabelText("Who is responsible for it?"), "Data team");
    await press("Save the owner", c);
    const id = ID("sales.customers");
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "owner", text: "Data team", id, version: 0 }]));
    await press("Undo");
    await waitFor(() => expect(plans(calls)[1]).toEqual({ action: "undo", what: "owner", id, version: 4 }));
  });

  it("a typed owner is taken away", async () => {
    const calls = api(); openAt(at("sales.orders"));
    await press("Change the owner");
    await press("Take it away", await card());
    await waitFor(() => expect(plans(calls)).toEqual([{ action: "owner", text: null, id: ID("sales.orders"), version: 3 }]));
  });

  it("nobody known, no mark, no words: it says so; with names off no owner can be typed", async () => {
    api(); const page = openAt(at("marketing.campaigns"));
    expect(await screen.findByTestId("catalog-owner")).toHaveTextContent("No owner is known, so no one knows who to ask.");
    expect(screen.getByRole("button", { name: "Name an owner" })).toBeInTheDocument();
    expect(screen.getByTestId("catalog-owner")).toHaveTextContent("No mark yet. No one has said whether to trust it.");
    page.unmount();
    api("names-off"); openAt(at("sales.orders"));
    expect(await screen.findByTestId("catalog-owner")).toHaveTextContent("Show names is off in Settings, so no owner can be typed here.");
    expect(screen.queryByRole("button", { name: "Change the owner" })).toBeNull();
  });

  it("Checked takes the place of Recommended, which stays only where it is; another mark empties the old reason", async () => {
    api(); const page = openAt(at("sales.customers"));
    await press("Add a mark");
    let c = await card();
    expect(c.getByLabelText(/^Checked/)).toBeChecked();
    expect(c.queryByLabelText(/^Recommended/)).toBeNull();
    page.unmount();
    openAt(at("sales.orders"));
    await press("Change the mark");
    c = await card();
    expect(c.getByLabelText(/^Recommended.*is not given to others any more/)).toBeChecked();
    const why = c.getByLabelText("Why?");
    await userEvent.click(c.getByLabelText(/^Be careful/));
    expect(why).toHaveValue("");
    await userEvent.click(c.getByLabelText(/^Recommended/));
    expect(why).toHaveValue("Checked against the shop every morning.");
    await userEvent.click(c.getByLabelText(/^Checked/));
    await userEvent.type(c.getByLabelText("Why?"), "Mine");
    await userEvent.click(c.getByLabelText(/^Be careful/));
    expect(c.getByLabelText("Why?")).toHaveValue("Mine");
  });

  it("who changed what, in sentences", async () => {
    api(); const page = openAt(at("sales.orders"));
    await press("Who changed what");
    const rows = (await (await card()).findAllByRole("listitem")).map((r) => r.textContent);
    expect(rows).toEqual(["The mark became Recommended", "The owner became Priya N.", "The typed owner was taken away", "The description of column status was changed", "The description was changed", "The description was taken away"]
      .map((s) => `${s}Priya N., December 12`));
    page.unmount();
    openAt(at("sales.customers"));
    await press("Who changed what");
    expect(await (await card()).findByText("No one has changed anything here yet.")).toBeInTheDocument();
  });

  it("picks words: each that changed is saved with all its other tables", async () => {
    const calls = api(); openAt(at("sales.orders"));
    await press("Pick words");
    const c = await card();
    expect(c.getByLabelText(/^Active customer/)).toBeChecked();
    await userEvent.click(c.getByLabelText(/^Active customer/));
    await userEvent.type(c.getByRole("searchbox", { name: "Search the words" }), "campaign");
    await userEvent.click(await c.findByLabelText(/^Campaign/));
    await press("Save", c);
    expect(await screen.findByText("Words saved.")).toBeInTheDocument();
    expect(plans(calls)).toEqual([
      { action: "word", number: 1, version: 1, word: "Active customer", meaning: "Somebody who placed an order in the last 90 days.", tables: [ID("sales.customers")] },
      { action: "word", number: 3, version: 1, word: "Campaign", meaning: "One round of messages to customers, with a start day.", tables: [ID("marketing.campaigns"), "redshift:crm-prod-use1-k2m9/dev/marketing.leads", ID("sales.orders")] }]);
  });

  it("one word that cannot be saved is named, with those saved before it", async () => {
    api("usual", { [PLAN]: (_url: string, body: unknown) => ((body as { number: number }).number === 6 ? refused("Catalog: Lena K. changed this.") : { body: { status: "ready", plan: body } }) }); openAt(at("sales.orders"));
    await press("Pick words");
    const c = await card();
    for (const name of [/^Active customer/, /^Order/]) await userEvent.click(c.getByLabelText(name));
    await press("Save", c);
    expect(await c.findByText(/“Order” could not be saved\..*Saved before it: Active customer\./)).toBeInTheDocument();
  });

  it("an empty word list leads to Words", async () => {
    api("no-words"); openAt(at("sales.orders"));
    await press("Pick words");
    await userEvent.click(await (await card()).findByRole("link", { name: "Go to Words" }));
    expect(await screen.findByRole("heading", { name: "No words yet" })).toBeInTheDocument();
  });

  it("who only looks reads all of it and has no button that writes", async () => {
    api("reader"); openAt(at("sales.orders"));
    const box = within(await screen.findByTestId("catalog-owner"));
    expect(box.getAllByRole("button").map((b) => b.textContent)).toEqual(["Who changed what"]);
    expect(screen.queryByRole("button", { name: "Pick words" })).toBeNull();
    await press("Order");
    const c = await card();
    await c.findByText(/Written by Priya N\./);
    expect(c.queryByRole("button", { name: "Change it" })).toBeNull();
  });

  it("an older Catalog keeps its page as it was", async () => {
    api("older"); openAt(at("sales.orders"));
    expect(await screen.findByRole("button", { name: "Change the mark" })).toBeInTheDocument();
    expect(screen.queryByTestId("catalog-owner")).toBeNull();
    expect(screen.queryByTestId("catalog-words-of")).toBeNull();
  });

  it("words and owners are text, never markup", async () => {
    const nasty = "<img src=x onerror=alert(1)>", doc = structuredClone(wordsAnswer(`one?id=${encodeURIComponent(ID("sales.orders"))}`)!) as { data: Record<string, unknown> };
    Object.assign(doc.data, { owner: nasty, words: [{ number: 1, word: nasty, meaning: nasty }, null, { word: "no number" }] });
    api("usual", { [`${API}/pages/one`]: doc }); openAt(at("sales.orders"));
    expect(await screen.findByRole("button", { name: nasty })).toBeInTheDocument();
    expect(document.querySelector("img[src=x]")).toBeNull();
  });
});
