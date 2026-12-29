import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { behind, called, many, size, tablesWord, type Source } from "@/lib/catalog";
import { cleanPage } from "@/lib/page-shape";
import { CATALOG_TOOL, catalogAnswer, ID, SAYS, WHY, type CatalogState } from "@/test/catalog-answer";

// The Catalog's pages (contract catalog-1), against a made-up tool.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const API = "/api/v1/plugins/catalog", PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`, LIST = "/p/catalog/catalog-list";
const tool = (id: string, name: string, tab: string) => ({ ...CATALOG_TOOL, id, name, section: { label: name, group: "AWS" }, tabs: [{ key: tab, label: name, kind: "list", source: `/v1/pages/${tab}` }] });
const at = (name: string) => `${LIST}?open=${encodeURIComponent(ID(name))}`;
function api(state: CatalogState = "usual", extra: Record<string, Answer> = {}, tools: unknown[] = [CATALOG_TOOL, tool("redshift", "Amazon Redshift", "tables")]): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: tools, registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/pages/`]: (url: string) => { const body = catalogAnswer(url.split("/pages/")[1], state); return body ? { body } : { body: { error: "Catalog: this is not in the catalog any more" }, status: 404 }; },
    [PLAN]: (_url: string, body: unknown) => ({ body: { status: "ready", line: "It will be saved.", plan: { ...(body as object), checksum: "c" } } }),
    [APPLY]: { status: "done", message: "Description saved.", version: 1, undo: true }, ...extra });
}
const sent = (calls: Call[], end: string) => calls.filter((c) => c.method === "POST" && c.url.endsWith(end)).map((c) => c.body);
const dialog = () => screen.findByRole("dialog");
const press = async (name: string | RegExp, inside: { getByRole: typeof screen.getByRole } = screen) => userEvent.click(inside.getByRole("button", { name }));
const row = async (name: string) => (await screen.findByRole("link", { name })).closest("tr")!;

describe("the list", () => {
  it("shows what each thing is, who owns it and how much it is used, in the mockup's words", async () => {
    api(); openAt(LIST);
    expect(await row("sales.orders")).toHaveTextContent("RecommendedOne row for each order a customer places in the shop.");
    expect(screen.getByText("Find the right table or bucket, and who to ask about it.")).toBeInTheDocument();
    expect(await row("sales.order_items")).toHaveTextContent("No description yetTable in crm-prod-use1-k2m9");
    expect(await row("crm-prod-use1-a7f3")).toHaveTextContent("S3 bucket in us-east-1Sam O.Not counted for buckets yet");
    expect(screen.getByRole("columnheader", { name: "Queries, last 30 days" })).toBeInTheDocument();
    for (const name of ["All 10", "Redshift tables 7", "S3 buckets 3", "Recommended 2", "No description 3"]) expect(screen.getByRole("button", { name })).toBeInTheDocument();
    expect(screen.getByText("Showing 10 of 10. 50 on a page.")).toBeInTheDocument();
    expect(screen.getByText("A query is counted once for each table it reads. Tidewater never reads the rows.")).toBeInTheDocument();
    expect(screen.getByText("Example data")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog-behind")).toBeNull();
  });

  it("the tool searches, filters and sorts; the address keeps it for the way back", async () => {
    const calls = api(); openAt(LIST);
    await userEvent.type(await screen.findByRole("searchbox", { name: "Search the catalog" }), "refund");
    await waitFor(() => expect(screen.getByText("Showing 2 of 10. 50 on a page.")).toBeInTheDocument());
    expect(await row("finance.daily_revenue")).toHaveTextContent("In column revenue_usd: Revenue after refunds, and 1 more");
    expect(screen.getAllByText(/^refund$/i, { selector: "mark" }).length).toBeGreaterThan(2);
    expect(calls.filter((c) => c.url.includes("q=")).map((c) => c.url)).toEqual([`${API}/pages/list?q=refund`]);   // one search, not one for each letter
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Owner" }), "Lena K.");
    await waitFor(() => expect(screen.getByText("Showing 1 of 10. 50 on a page.")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("link", { name: "finance.daily_revenue" }));
    await userEvent.click(await screen.findByRole("link", { name: "Back to the catalog" }));
    expect(await screen.findByRole("searchbox", { name: "Search the catalog" })).toHaveValue("refund");
    expect(window.location.search).toBe("?q=refund&owner=Lena+K.");
  });

  it("nothing found says which word, and one press clears it all", async () => {
    api(); openAt(`${LIST}?q=payroll`);
    expect(await screen.findByRole("heading", { name: "Nothing found" })).toBeInTheDocument();
    expect(screen.getByText("No name, description, column or owner has “payroll” in it with these filters. Try a shorter word.")).toBeInTheDocument();
    await press("Clear search and filters");
    expect(await screen.findByText("Showing 10 of 10. 50 on a page.")).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: "Search the catalog" })).toHaveValue("");
  });

  it("goes page by page", async () => {
    const calls = api("many"); openAt(LIST);
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(calls.some((c) => c.url === `${API}/pages/list?page=2`)).toBe(true));
    expect(await screen.findByText(/^Showing 51 to 60 of 112\./)).toBeInTheDocument();
  });

  it("the first day says since when it counts, and a use of nothing in it", async () => {
    api("first-day"); openAt(LIST);
    expect(await screen.findByTestId("catalog-counting")).toHaveTextContent("Counting started today. Redshift remembers only the last 7 days, so that is all you see now. Tidewater keeps a small daily count from here on, and 30 days will be complete on January 16.");
    expect(await row("sales.orders_old")).toHaveTextContent("Not in 7 days");
  });

  it("a paused warehouse: the tool's own words, in amber", async () => {
    api("paused"); openAt(LIST);
    expect(await screen.findByTestId("catalog-behind")).toHaveTextContent(/^Amazon Redshift was last read at .+\.crm-prod-use1-k2m9 is paused, so its tables are as they were read last night\.$/);
  });

  it("nothing to show yet: leads to the tools that are missing, for those who can turn them on", async () => {
    api("empty"); openAt(LIST);
    expect(await screen.findByRole("heading", { name: "Nothing to show yet" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Turn on Amazon Redshift" })).toHaveAttribute("href", "/app/p/redshift/tables");
    expect(screen.getByRole("link", { name: "Turn on Amazon S3" })).toHaveAttribute("href", "/app/tools/s3");
    expect(screen.queryByRole("button", { name: "Export" })).toBeNull();
  });

  const card = async () => (await screen.findByRole("heading", { name: "Nothing to show yet" })).parentElement!;
  const said = async () => [...(await card()).querySelectorAll("p")].map((p) => p.textContent);
  it.each([["empty", WHY.none], ["nothing-in-it", WHY.came]] as const)("an empty catalog (%s) says why in Catalog's own sentences, tool by tool", async (state, why) => {
    api(state); openAt(LIST);
    expect(await said()).toEqual(why.map((w) => `${w.name}: ${w.says}`));
    expect(screen.queryByText(/appear here by themselves/)).toBeNull();
  });

  it("the lists came and are empty: no button turns on what is on", async () => {
    api("nothing-in-it"); openAt(LIST);
    await card();
    expect(screen.queryByRole("link", { name: /^Turn on/ })).toBeNull();
  });

  it("an older Catalog sends no reason: the page makes none up", async () => {
    api("empty-older"); openAt(LIST);
    expect(await said()).toEqual(["Nothing here yet."]);
  });

  it("reasons of a wrong shape are left out, and one is drawn as text", async () => {
    const doc = structuredClone(catalogAnswer("list", "empty")!) as { data: Record<string, unknown> };
    doc.data.empty = [null, "loose", { tool: "s3" }, { tool: "s3", name: "Amazon S3", says: " " }, { tool: null, name: "<b>Odd</b>", says: "<i>As it is.</i>" }];
    api("usual", { [`${API}/pages/list`]: doc }); openAt(LIST);
    expect(await said()).toEqual(["<b>Odd</b>: <i>As it is.</i>"]);
  });

  it("a tool that is off says so once, not in amber too; one that failed stays in amber", async () => {
    const doc = structuredClone(catalogAnswer("list", "nothing-in-it")!) as { sources: unknown[]; data: Record<string, unknown> };
    const off = "Amazon Redshift is not turned on here.";
    doc.sources = [{ tool: "redshift", name: "Amazon Redshift", state: "never", words: off, read_at: null }, { tool: "buckets", name: "Amazon S3", state: "failed", words: "S3 did not answer.", read_at: null }];
    doc.data.empty = [{ tool: "redshift", name: "Amazon Redshift", says: off }, { tool: "buckets", name: "Amazon S3", says: "S3 did not answer." }];
    api("usual", { [`${API}/pages/list`]: doc }); openAt(LIST);
    expect(await said()).toEqual([`Amazon Redshift: ${off}`, "Amazon S3: S3 did not answer."]);
    expect(screen.getAllByText(/is not turned on here/)).toHaveLength(1);
    expect(screen.getByTestId("catalog-behind")).toHaveTextContent("Amazon S3 could not be read.");
  });
});

describe("Glue's tables and databases", () => {
  const TABLE = "glue:us-east-1/sales.orders", BASE = "glue:us-east-1/sales";
  const glue = (screenOf: string) => {
    const doc = structuredClone(catalogAnswer(screenOf)!) as { sources: unknown[]; counting: unknown; data: Record<string, any> };
    doc.sources.push({ tool: "glue", name: "Tidewater Glue", state: "ok", words: "How often tables are used is not known: Glue does not count it.", read_at: "2026-12-24T13:00:00+00:00" });
    return doc;
  };
  const list = () => {
    const doc = glue("list"), one = { place: "us-east-1", description: "One row an order", owner: null, queries: null, people: null, last: null, hit: null };
    doc.data.rows.push({ ...one, id: TABLE, name: "sales.orders", kind: "table", mark: "checked" }, { ...one, id: BASE, name: "sales", kind: "database", mark: null });
    return doc;
  };
  const thing = (id: string, name: string, kind: string, more: object = {}) => {
    const doc = glue(`one?id=${encodeURIComponent(ID("sales.customers"))}`);
    doc.counting = null;
    Object.assign(doc.data, { id, name, kind, place: "us-east-1", tool: { id: "glue", name: "Tidewater Glue" }, url: null, use: null, rows: null, bytes: null, together: [], facts: [["Format", "Parquet"]],
      ask: { names: true, people: [], more: null }, ...more });
    return doc;
  };

  it("the list says which are Glue's, and the filter names both tools", async () => {
    api("usual", { [`${API}/pages/list`]: list() }); openAt(LIST);
    const base = (await screen.findByRole("link", { name: "sales" })).closest("tr")!;
    expect(base).toHaveTextContent("Glue database in us-east-1");
    expect(base).toHaveTextContent("Not counted by Glue");
    const table = screen.getAllByRole("link", { name: "sales.orders" }).map((a) => a.closest("tr")!).find((r) => r.textContent!.includes("Glue table in us-east-1"))!;
    expect(within(table).getByText("Checked")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Redshift and Glue tables 7" })).toBeInTheDocument();
    expect(screen.getByText("AWS Glue")).toBeInTheDocument();
  });

  it("a Glue table's page never speaks of Redshift or a warehouse", async () => {
    api("usual", { [`${API}/pages/one`]: thing(TABLE, "sales.orders", "table", { mark: { mark: "checked", why: "Looked at in December.", by: "Priya N.", at: "2026-12-12T15:20:00+00:00", instead: null, version: 1, undo: true } }) });
    openAt(`${LIST}?open=${encodeURIComponent(TABLE)}`);
    expect(await screen.findByText("This comes from the description in Glue.")).toBeInTheDocument();
    expect(screen.getByText("Checked")).toBeInTheDocument();
    expect(screen.getByText("Glue does not count how often a table is used. Ask the owner.")).toBeInTheDocument();
    expect(screen.getByText("Region")).toBeInTheDocument();
    expect(screen.queryByText("Warehouse")).toBeNull();
    await press("Edit the description");
    expect(within(await dialog()).getByText("The description in Glue stays as it is. Yours is shown in its place.")).toBeInTheDocument();
  });

  it("a database has a page of its own, with no rows, and nothing to use instead", async () => {
    api("usual", { [`${API}/pages/one`]: thing(BASE, "sales", "database", { columns: [], facts: [["Tables", "12"]] }) });
    openAt(`${LIST}?open=${encodeURIComponent(BASE)}`);
    expect(await screen.findByText(/^Glue database in/)).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    for (const label of ["Rows", "Size"]) expect(screen.queryByText(label)).toBeNull();
    await press("Add a mark");
    const card = within(await dialog());
    await userEvent.click(card.getByLabelText(/Do not use/));
    expect(card.queryByText("What should people use instead?")).toBeNull();
    expect(card.getByText(/It does not stop anyone from using the database\./)).toBeInTheDocument();
  });

  it("the filter names only tools whose tables are here", () => {
    const s = (tool: string, state: Source["state"] = "ok"): Source => ({ tool, name: tool, state, words: "", read_at: null });
    expect([[s("redshift"), s("buckets")], [s("glue"), s("s3")], [s("glue"), s("redshift")], [s("redshift"), s("glue", "never")], [s("redshift"), s("lakes")], []].map(tablesWord))
      .toEqual(["Redshift tables", "Glue tables", "Redshift and Glue tables", "Redshift tables", "Tables", "Tables"]);
  });
});

describe("one table or bucket", () => {
  it("says what it is, how much it is used and who to ask", async () => {
    api(); openAt(at("sales.orders"));
    expect(await screen.findByRole("heading", { level: 1, name: "sales.orders" })).toBeInTheDocument();
    expect(screen.getByText("Written by Priya N., December 12.")).toBeInTheDocument();
    expect(screen.getByText(/Checked against the shop every morning\. Set by Priya N\., December 12\./)).toBeInTheDocument();
    expect(screen.getByTestId("catalog-days")).toHaveAccessibleName("Queries a day from November 24 to December 23, 1,284 in all");
    expect(screen.getByText("And 20 more people. Programs ran 319 of the queries.")).toBeInTheDocument();
    expect(screen.getByText("18.2 million")).toBeInTheDocument();
    expect(screen.getByText("42 GB")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open in Amazon Redshift" })).toHaveAttribute("href", "/app/p/redshift/tables?open=sales.orders");
    expect(screen.getByRole("link", { name: "sales.order_items" })).toBeInTheDocument();
    expect(screen.queryByText(/your choice/i)).toBeNull();
  });

  it("names hidden: how many, and the owner; none is in the page", async () => {
    api("names-off"); openAt(at("sales.orders"));
    expect(await screen.findByText(/^23 people used it in the last 30 days\. Their names are hidden here\./)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Sam O.");
  });

  it("names just on again: how many, and not that they are hidden", async () => {
    api("names-new"); openAt(at("sales.orders"));
    expect(await screen.findByText("23 people used it in the last 30 days. Programs ran 319 of the queries.")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/more people|hidden/);
  });

  it("do not use: the red message with the table to use instead", async () => {
    api(); openAt(at("sales.orders_old"));
    expect(await screen.findByTestId("catalog-bad")).toHaveTextContent("Do not use this table.It stopped updating in March 2024. Use sales.orders instead. Set by Priya N., December 12.");
    await userEvent.click(within(screen.getByTestId("catalog-bad")).getByRole("link", { name: "sales.orders" }));
    expect(await screen.findByRole("heading", { level: 1, name: "sales.orders" })).toBeInTheDocument();
  });

  it("a bucket: its facts, and no button to a tool this person does not have", async () => {
    api(); openAt(at("crm-prod-use1-a7f3"));
    expect(await screen.findByText("This comes from the bucket's Description tag.")).toBeInTheDocument();
    expect(screen.getByText("Tidewater does not count who reads a bucket in this first version. Ask the owner.")).toBeInTheDocument();
    expect(screen.getByText("Encryption")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open in Amazon S3" })).toBeNull();
  });

  it("who only looks has no button that writes", async () => {
    api("reader"); openAt(at("sales.orders"));
    await screen.findByRole("heading", { level: 1, name: "sales.orders" });
    for (const name of [/mark/i, /descri/i, /^Edit/, "Settings"]) expect(within(screen.getByTestId("catalog")).queryByRole("button", { name })).toBeNull();
  });

  it("an editor of Catalog sets marks, and is not shown what only its admins may change", async () => {
    const calls = api("editor"); openAt(at("sales.orders"));
    await userEvent.click(await screen.findByRole("button", { name: "Change the mark" }));
    const card = within(await dialog());
    await userEvent.click(card.getByLabelText(/^Checked/));
    expect(card.getByLabelText("Why?")).toHaveValue("");   // another mark, another reason
    await userEvent.type(card.getByLabelText("Why?"), "Compared with the shop.");
    await press("Save the mark", card);
    await waitFor(() => expect(sent(calls, "/plan")).toEqual([{ action: "mark", mark: "checked", why: "Compared with the shop.", id: ID("sales.orders"), version: 1 }]));
    for (const name of [/descri/i, /^Edit/]) expect(within(screen.getByTestId("catalog")).queryByRole("button", { name })).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "Back to the catalog" }));
    await row("sales.orders");
    expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
  });

  it("a Catalog from before editors: its admins mark as before, without Checked, which it would refuse", async () => {
    const { may_edit: _, ...old } = catalogAnswer(`one?id=${encodeURIComponent(ID("sales.customers"))}`)!;
    api("usual", { [`${API}/pages/one`]: old }); openAt(at("sales.customers"));
    await userEvent.click(await screen.findByRole("button", { name: "Add a mark" }));
    const card = within(await dialog());
    expect(card.getByLabelText(/^Recommended/)).toBeInTheDocument();
    expect(card.queryByLabelText(/^Checked/)).toBeNull();
  });

  it("a thing that is gone says so, with the way back", async () => {
    api(); openAt(`${LIST}?open=redshift%3Agone`);
    expect(await screen.findByText(/this is not in the catalog any more/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the catalog" })).toBeInTheDocument();
  });

  it("names, descriptions and columns are text, never markup", async () => {
    const nasty = "<img src=x onerror=alert(1)>", doc = structuredClone(catalogAnswer(`one?id=${encodeURIComponent(ID("sales.orders"))}`)!) as { data: Record<string, any> };
    Object.assign(doc.data, { name: nasty, owner: nasty, url: "javascript:alert(1)" });
    doc.data.description.text = nasty; doc.data.columns[0].name = nasty; doc.data.columns[0].means.text = nasty;
    api("usual", { [`${API}/pages/one`]: doc }); openAt(at("sales.orders"));
    expect((await screen.findAllByText(nasty)).length).toBeGreaterThan(3);
    expect(document.querySelector("img[src=x]")).toBeNull();
    expect(screen.queryByRole("link", { name: /^Open in/ })).toBeNull();
  });
});

describe("the cards", () => {
  it("describes a table: planned, saved as planned, and undone with the new version", async () => {
    const calls = api(); openAt(at("sales.order_items"));
    expect(await screen.findByText("No one has described this table yet. Sam O. uses it most and may know.")).toBeInTheDocument();
    await press("Describe it");
    const card = within(await dialog());
    await press("Save", card);
    expect(card.getByRole("alert")).toHaveTextContent("Write a few words first.");
    expect(sent(calls, "/plan")).toEqual([]);
    await userEvent.type(card.getByLabelText("What is it, in a sentence or two?"), "One row for each product in an order.");
    await press("Save", card);
    const id = ID("sales.order_items"), body = { action: "description", id, version: 0, text: "One row for each product in an order." };
    expect(await screen.findByText("Description saved.")).toBeInTheDocument();
    expect(sent(calls, "/plan")).toEqual([body]);
    expect(sent(calls, "/apply")).toEqual([{ plan: { ...body, checksum: "c" } }]);
    expect(screen.queryByRole("dialog")).toBeNull();
    await press("Undo");
    await waitFor(() => expect(sent(calls, "/plan")[1]).toEqual({ action: "undo", id, version: 1, what: "description" }));
  });

  it("a column has its own card", async () => {
    const calls = api(); openAt(at("sales.orders"));
    await userEvent.click(await screen.findByRole("button", { name: "Add a description of refund_reason" }));
    await userEvent.type(within(await dialog()).getByLabelText("What does this column mean?"), "Why it was sent back");
    await press("Save", within(await dialog()));
    await waitFor(() => expect(sent(calls, "/plan")).toEqual([{ action: "column", column: "refund_reason", id: ID("sales.orders"), version: 0, text: "Why it was sent back" }]));
  });

  it("somebody else saved first: the words stay, what is there now shows, and the next press is about that", async () => {
    let newer = false;
    const calls = api("usual", {
      [`${API}/pages/one`]: () => { const doc = structuredClone(catalogAnswer(`one?id=${encodeURIComponent(ID("sales.customers"))}`)!) as { data: Record<string, any> };
        if (newer) doc.data.description = { text: "Lena's words", from: "person", by: "Lena K.", at: "2026-12-24T14:00:00+00:00", version: 4, undo: true };
        return { body: doc }; },
      [PLAN]: (_url: string, body: unknown) => ((body as { version: number }).version === 4 ? { body: { status: "ready", plan: body } } : (newer = true, { status: 409, body: { error: "Catalog: Lena K. changed this while you had it open. Yours is not saved." } })) });
    openAt(at("sales.customers"));
    await userEvent.click(await screen.findByRole("button", { name: "Edit the description" }));
    const card = within(await dialog()), box = card.getByLabelText("What is it, in a sentence or two?");
    expect(card.getByText("The comment in Redshift stays as it is. Yours is shown in its place.")).toBeInTheDocument();
    await userEvent.clear(box);
    await userEvent.type(box, "Mine");
    await press("Save", card);
    expect(await card.findByText(/Lena K\. changed this while you had it open/)).toBeInTheDocument();
    expect(await card.findByText("Lena's words")).toBeInTheDocument();
    expect(box).toHaveValue("Mine");
    await press("Save", card);
    await waitFor(() => expect(sent(calls, "/apply")).toHaveLength(1));
    expect(sent(calls, "/plan")[1]).toMatchObject({ text: "Mine", version: 4 });
  });

  it("marks a table Do not use, with a reason and another table found as the person types", async () => {
    const calls = api(); openAt(at("sales.customers"));
    await userEvent.click(await screen.findByRole("button", { name: "Add a mark" }));
    const card = within(await dialog());
    expect(card.queryByText("What should people use instead?")).toBeNull();
    expect(card.queryByLabelText(/No mark/)).toBeNull();
    await userEvent.click(card.getByLabelText(/Do not use/));
    await press("Save the mark", card);
    expect(card.getByRole("alert")).toHaveTextContent("Write a short reason, so people know why.");
    await userEvent.type(card.getByLabelText("Why?"), "It is old.");
    await userEvent.type(card.getByRole("searchbox", { name: "Search for a table" }), "orders");
    await waitFor(() => expect(calls.some((c) => c.url === `${API}/pages/list?q=orders&show=table`)).toBe(true));
    await userEvent.click(await card.findByLabelText(/sales\.orders/));
    expect(card.queryByLabelText(/sales\.orders_old/)).toBeNull();   // itself marked Do not use
    await press("Save the mark", card);
    await waitFor(() => expect(sent(calls, "/plan")).toEqual([{ action: "mark", mark: "bad", why: "It is old.", instead: ID("sales.orders"), id: ID("sales.customers"), version: 0 }]));
  });

  it("takes a mark away", async () => {
    const calls = api(); openAt(at("sales.orders"));
    await userEvent.click(await screen.findByRole("button", { name: "Change the mark" }));
    await userEvent.click(within(await dialog()).getByLabelText(/No mark/));
    await press("Take the mark away", within(await dialog()));
    await waitFor(() => expect(sent(calls, "/plan")).toEqual([{ action: "mark", mark: null, id: ID("sales.orders"), version: 1 }]));
  });

  it("exports one file, its parts joined", async () => {
    const files: Blob[] = [];
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => { files.push(b); return "blob:x"; }, revokeObjectURL: () => {} }));
    let name = "";
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { name = this.download; });
    api(); openAt(LIST);
    await userEvent.click(await screen.findByRole("button", { name: "Export" }));
    expect(await dialog()).toHaveTextContent("Your data, the text of anyone's queries, and the names of the people who ran them.");
    await userEvent.click(await within(await dialog()).findByRole("button", { name: "Export 10 entries" }));
    await waitFor(() => expect(files).toHaveLength(1));
    const doc = JSON.parse(await files[0].text());
    expect([doc.format, doc.made_at, doc.entries.length, name]).toEqual(["tidewater-catalog-1", "2026-12-24T14:05:00+00:00", 10, "tidewater-catalog-2026-12-24.json"]);
  });

  const names = async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Settings" }));
    return within(await dialog()).findByLabelText(/Show the names of people who use a table/);
  };
  it("names off: the card says first that they are deleted, and the save says that it did", async () => {
    const calls = api(); openAt(LIST);
    const tick = await names();
    expect(await dialog()).toHaveTextContent("When this is off, everyone sees how many people use it, not who. Owners are still named.");
    expect(screen.queryByTestId("catalog-names")).toBeNull();
    await userEvent.click(tick);
    expect(screen.getByTestId("catalog-names")).toHaveTextContent(SAYS.off);
    await userEvent.click(tick);   // set again: nothing changes, so nothing is said
    expect(screen.queryByTestId("catalog-names")).toBeNull();
    await userEvent.click(tick);
    expect(sent(calls, "/plan")).toEqual([]);
    await press("Save", within(await dialog()));
    await waitFor(() => expect(sent(calls, "/plan")).toEqual([{ action: "settings", values: { names: false }, confirm: true }]));
  });

  it("names on again: says that it starts empty, and confirms nothing", async () => {
    const calls = api("names-off"); openAt(LIST);
    await userEvent.click(await names());
    expect(screen.getByTestId("catalog-names")).toHaveTextContent(SAYS.on);
    await press("Save", within(await dialog()));
    await waitFor(() => expect(sent(calls, "/plan")).toEqual([{ action: "settings", values: { names: true } }]));
  });

  it("a tool that does not say what goes gets no confirm", async () => {
    const calls = api("usual", { [`${API}/pages/settings`]: { ...(catalogAnswer("settings") as object), data: { values: { names: true } } } }); openAt(LIST);
    await userEvent.click(await names());
    expect(screen.queryByTestId("catalog-names")).toBeNull();
    await press("Save", within(await dialog()));
    await waitFor(() => expect(sent(calls, "/plan")).toEqual([{ action: "settings", values: { names: false } }]));
  });
});

describe("what the tool sends", () => {
  it("is a page of the console's own kind, and odd parts never stop it", async () => {
    expect(cleanPage(catalogAnswer("list"))).toMatchObject({ kind: "catalog" });
    expect(cleanPage({ kind: "catalog", title: "Catalog" })).toBeNull();
    api("usual", { [`${API}/pages/list`]: { contract: "catalog-1", data: { total: 2, found: 2, owners: [1, null], counts: [], rows: [null, { id: "a", name: "a", kind: "moon" }, { id: "b", name: "b", kind: "view", queries: "9", hit: 4 }] } } });
    openAt(LIST);
    expect(await row("b")).toHaveTextContent("No description yetViewNot knownNot known yet");
  });
  it("sizes and counts as people read them", () => {
    expect([size(0), size(820), size(1e9), size(42e9), size(1.5e12), size(999_960)]).toEqual(["0 bytes", "820 bytes", "1 GB", "42 GB", "1.5 TB", "1 MB"]);
    expect([many(310), many(48_000), many(2_100_000), many(51_000_000), many(3e9)]).toEqual(["310", "48,000", "2.1 million", "51 million", "3 billion"]);
  });
  it("a list is behind when it failed, was never read or is older than a day; Redshift's also when it is not of today", () => {
    const s = (tool: string, read_at: string | null, state: Source["state"] = "ok"): Source => ({ tool, name: tool, state, words: "", read_at });
    const now = "2026-12-24T14:05:00+00:00", six = "2026-12-24T06:00:00+00:00";
    expect(behind([s("c", null, "never"), s("d", six, "failed"), s("a", "2026-12-23T06:00:00+00:00")], now).map((x) => x.tool)).toEqual(["c", "d", "a"]);
    // S3 reads once a night, at a time of its own: hours before Redshift, or late the evening before, is as it should be.
    expect(behind([s("redshift", six), s("s3", "2026-12-24T02:30:00+00:00")], now)).toEqual([]);
    expect(behind([s("redshift", six), s("s3", "2026-12-23T22:00:00+00:00")], now)).toEqual([]);
    // Redshift reads in the first hours of a UTC day while the warehouse runs: yesterday's is a paused one, but not just after midnight.
    const evening = [s("redshift", "2026-12-23T22:00:00+00:00"), s("s3", six)];
    expect(behind(evening, now).map((x) => x.tool)).toEqual(["redshift"]);
    expect(behind(evening, "2026-12-24T01:00:00+00:00")).toEqual([]);
  });
  it("Redshift and S3 go by the names people know, whatever the tool calls itself", () => {
    expect([called("redshift", "Redshift warehouse"), called("buckets", "S3 buckets"), called("s3", "S3"), called("lakes", "Lakes")]).toEqual(["Amazon Redshift", "Amazon S3", "Amazon S3", "Lakes"]);
  });
});
