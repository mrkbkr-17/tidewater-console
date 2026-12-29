import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { readAt } from "@/lib/catalog";
import { CATALOG_TOOL, ID } from "@/test/catalog-answer";
import { findAnswer, NOT_READ, TO_TURN_ON, type FindState } from "@/test/catalog-find-answer";

// "Find data, with Glue": the list as a Catalog with Glue's tables words it, and as an older one keeps it.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const API = "/api/v1/plugins/catalog", PLAN = `POST ${API}/plan`, LIST = "/p/catalog/catalog-list";
function api(state: FindState = "usual", extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [CATALOG_TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/pages/`]: (url: string) => { const body = findAnswer(url.split("/pages/")[1], state); return body ? { body } : { body: { error: "Catalog: there is no such page" }, status: 404 }; },
    [PLAN]: (_url: string, body: unknown) => ({ body: { status: "ready", line: "It will be saved.", plan: body } }),
    [`POST ${API}/apply`]: { status: "done", message: "Description saved.", version: 1, undo: true }, ...extra });
}
const row = async (name: string) => (await screen.findByRole("link", { name })).closest("tr")!;
const buttons = async () => within(await screen.findByRole("group", { name: "Show" })).getAllByRole("button");
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));

describe("Find data, with Glue", () => {
  it("shows Glue's tables with their database, and that their use is not counted", async () => {
    api(); openAt(LIST);
    expect(await row("shop_files.orders_raw")).toHaveTextContent("before they are cleaned.Table in AWS Glue, database shop_filesSam O.Not counted for Glue tables yet");
    expect(await row("shop_files.returns_raw")).toHaveTextContent("No description yetTable in AWS Glue, database shop_filesNot knownNot counted for Glue tables yet");
    expect(await row("sales.orders")).toHaveTextContent("Table in crm-prod-use1-k2m9");
    expect(await row("crm-prod-use1-a7f3")).toHaveTextContent("S3 bucket in us-east-1Sam O.Not counted for buckets yet");
    expect(screen.getByPlaceholderText("Search names, descriptions, words and owners")).toBeInTheDocument();
    expect(screen.queryByTestId("catalog-late")).toBeNull();
  });

  it("the buttons are the tool's, each with its number; a press keeps the search and the owner and starts at page 1", async () => {
    const calls = api(); openAt(`${LIST}?q=orders&owner=Sam+O.&page=2`);
    expect((await buttons()).map((b) => b.textContent)).toEqual(["All 13", "Redshift tables 7", "Glue tables 3", "S3 buckets 3", "Checked 0", "Recommended 2", "Do not use 1", "No description 4"]);
    await press("Glue tables 3");
    await waitFor(() => expect(calls.some((c) => c.url === `${API}/pages/list?q=orders&show=table&tool=glue&owner=Sam%20O.`)).toBe(true));
    expect(await screen.findByText("Showing 1 of 13. 50 on a page.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Glue tables 3" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Redshift tables 7" })).toHaveAttribute("aria-pressed", "false");
    await press("Do not use 1");   // about every tool again
    await waitFor(() => expect(window.location.search).toBe("?q=orders&owner=Sam+O.&show=bad"));
  });

  it("a filter pressed right after typing stays when the search starts", async () => {
    api(); openAt(`${LIST}?sort=name`);
    await userEvent.type(await screen.findByRole("searchbox"), "orders");
    await press("Glue tables 3");
    await waitFor(() => expect(new URLSearchParams(window.location.search).get("q")).toBe("orders"));
    expect(new URLSearchParams(window.location.search).get("tool")).toBe("glue");
  });

  it("on the Catalog's own address the first search keeps the box, and the keyboard in it", async () => {
    api(); openAt(LIST);
    const box = await screen.findByRole("searchbox");
    await userEvent.type(box, "ord");
    await waitFor(() => expect(window.location.search).toBe("?q=ord"));
    expect(await screen.findByRole("searchbox")).toBe(box);
    expect(box).toHaveFocus();
    await userEvent.type(box, "ers", { skipClick: true });
    await waitFor(() => expect(window.location.search).toBe("?q=orders"));
  });

  it("nothing fits: Catalog's words, and one press clears the tool too", async () => {
    api(); openAt(`${LIST}?show=table&tool=glue&owner=Lena+K.`);
    expect(await screen.findByRole("heading", { name: "Nothing found" })).toBeInTheDocument();
    expect(screen.getByText("Nothing fits this search and these filters. Try a shorter word.")).toBeInTheDocument();
    await press("Clear search and filters");
    expect(await screen.findByText("Showing 13 of 13. 50 on a page.")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("goes page by page through thousands of Glue's tables", async () => {
    const calls = api("many-glue"); openAt(`${LIST}?show=table&tool=glue`);
    expect(await screen.findByRole("button", { name: "Glue tables 3,003" })).toBeInTheDocument();
    expect(screen.getByText("Showing 1 to 50 of 3,003. 50 on a page.")).toBeInTheDocument();
    await press("Next");
    expect(await screen.findByText("Showing 51 to 100 of 3,003. 50 on a page.")).toBeInTheDocument();
    expect(calls.at(-1)!.url).toBe(`${API}/pages/list?show=table&tool=glue&page=2`);
  });

  it("Glue not read: one amber box, in Catalog's words, and its tables stay", async () => {
    api("glue-not-read"); openAt(LIST);
    const box = await screen.findByTestId("catalog-late");
    expect(box).toHaveTextContent(/^AWS Glue was last read at .+\.The last look did not work/);
    expect(box).toHaveTextContent(NOT_READ);
    expect(screen.queryByTestId("catalog-behind")).toBeNull();   // the same tool once
    expect(await row("shop_files.orders_raw")).toBeInTheDocument();
  });

  it("a time of the day before is yesterday", () => {
    const at = (day: number) => new Date(2026, 11, day, 6).toISOString();
    expect([24, 23, 22].map((d) => readAt(at(d), at(24)))).toEqual(["6:00 AM today", "6:00 AM yesterday", "6:00 AM on December 22"]);
  });

  it("an empty catalog names Glue too, and leads to the three tools", async () => {
    api("empty"); openAt(LIST);
    expect(await screen.findByText(TO_TURN_ON)).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: /^Turn on/ }).map((a) => a.textContent)).toEqual(["Turn on Amazon Redshift", "Turn on AWS Glue", "Turn on Amazon S3"]);
    expect(screen.queryByRole("group", { name: "Show" })).toBeNull();
  });

  it("an older Catalog keeps its own buttons and words", async () => {
    api("older"); openAt(LIST);
    expect(await screen.findByRole("button", { name: "Redshift tables 7" })).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Show" })).toBeNull();
    expect(screen.getByPlaceholderText("Search names, descriptions, columns and owners")).toBeInTheDocument();
  });

  it("odd parts never stop the list, and words are text", async () => {
    const doc = findAnswer("list")! as { data: Record<string, unknown> };
    api("usual", { [`${API}/pages/list`]: { ...doc, data: { ...doc.data, filters: [null, { label: "Moons", show: "moon" }, { label: "<b>All</b>", show: "all", count: "9" }], late: "no", nothing: 4 } } });
    openAt(LIST);
    expect((await buttons()).map((b) => b.textContent)).toEqual(["<b>All</b>"]);
    expect(await row("sales.orders")).toBeInTheDocument();
  });
});

describe("who may describe", () => {
  const at = `${LIST}?open=${encodeURIComponent(ID("sales.orders"))}`;
  const as = (state: FindState, may: object) => { const page = `one?id=${encodeURIComponent(ID("sales.orders"))}`; return api(state, { [`${API}/pages/one`]: { ...findAnswer(page, state)!, ...may } }); };

  it("an editor describes a table and its columns", async () => {
    const calls = as("usual", { may_change: false, may_edit: true }); openAt(at);
    expect(await screen.findByRole("button", { name: "Edit order_id" })).toBeInTheDocument();
    await press("Edit the description");
    const card = within(await screen.findByRole("dialog"));
    await userEvent.type(card.getByRole("textbox"), " Paid ones too.");
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST" && c.url.endsWith("/plan")).map((c) => c.body)).toMatchObject([{ action: "description", id: ID("sales.orders") }]));
  });

  it.each([["who only looks", "usual", false], ["an editor of a Catalog from before, which would refuse it", "before", true]] as const)("%s has no such button", async (_who, state, may_edit) => {
    as(state, { may_change: false, may_edit }); openAt(at);
    await screen.findByRole("heading", { level: 1, name: "sales.orders" });
    expect(screen.queryByRole("button", { name: /descri|^Edit/i })).toBeNull();
  });
});
