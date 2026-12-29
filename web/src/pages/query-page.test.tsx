import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { cleanPage } from "@/lib/page-shape";
import { toCsv } from "@/lib/query-page";

// The page kind "query" (docs/console-plugins.md section 4, "Query"), with a made-up tool, Canal.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TOOL = {
  id: "canal", name: "Canal", version: "1.0.0", answering: true, section: { label: "Canal" },
  tabs: [{ key: "ask", label: "Query", kind: "query", source: "/v1/pages/ask" }, { key: "logs", label: "Logs", kind: "list", source: "/v1/pages/logs" }],
  request_types: [], agents: [], now_checks: [],
};
const FIRST = "select level from canal.locks";
const PAGE = { contract: "v1", kind: "query", title: "Query", line: "Ask in SQL.", text: FIRST, max_length: 200, label: "Your question",
  tables: { title: "Tables", filter: { key: "database", label: "Database", all: "All databases", choices: [{ value: "canal", label: "canal" }] },
    rows: [{ key: "canal.locks", title: "canal.locks", line: "42 GB, Parquet", open: "/v1/pages/ask/tables/locks" }] },
  saved: { title: "Saved queries", rows: [{ key: "s", title: "Locks by day", line: "At most 1 cent", button: { label: "Use", text: "select 1" } }] } };
const TABLE = { contract: "v1", kind: "detail", title: "canal.locks", status: "", tone: "idle", facts: [{ label: "Kind of files", value: "Parquet" }], history: [],
  actions: [{ key: "ask", label: "Ask about this table", tab: "ask", text: "select * from canal.locks" }] };
const OK = { state: "ok", title: "Costs at most", value: "1 cent", line: "It can read up to 1.3 GB.", run: { label: "Run", on: true }, mark: "m1" };
const DONE = { state: "done", title: "The answer", line: "3 rows.", columns: ["name", "level"], rows: [["Upper", "4"], ["=cmd()", null]], foot: "Kept for 24 hours.",
  pager: { page: 1, pages: 2, from: 1, to: 2, total: 3 }, buttons: [{ key: "csv", label: "Download as CSV", csv: true }, { key: "save", label: "Save this query", form: "/v1/forms/save-r1" }] };
const Q = "/api/v1/plugins/canal/query";

function world(more: Record<string, unknown> = {}, page: unknown = PAGE) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/canal/pages/ask/tables/locks": TABLE, "/api/v1/plugins/canal/pages/ask": page,
    "/api/v1/plugins/canal/pages/logs": { contract: "v1", kind: "list", title: "Logs", rows: [] },
    [`POST ${Q}/check`]: OK, [`POST ${Q}/run`]: { id: "r1" }, [`${Q}/runs/r1`]: DONE, [`POST ${Q}/runs/r1/stop`]: { state: "stopped", title: "Stopped.", line: "You pay only for what it had read." },
    ...more,
  });
}
const box = () => screen.findByLabelText<HTMLTextAreaElement>("Your question");
const price = () => screen.getByTestId("query-price");
const run = () => within(price()).getByRole("button", { name: /^Run/ });
const ready = () => waitFor(() => expect(run()).not.toHaveAttribute("aria-disabled"));

describe("a query page", () => {
  it("shows the price of the newest words only, and Run is grey until it is there", async () => {
    const late: ((v: unknown) => void)[] = [];
    const calls = world();
    const usual = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === `${Q}/check` && String(init?.body).includes("slow words")) await new Promise((go) => late.push(go));
      return usual(url, init);
    }));
    openAt("/p/canal/ask");
    const at = await box();
    expect(at).toHaveValue(FIRST);
    expect(run()).toHaveAttribute("aria-disabled", "true");
    await ready();
    expect(price()).toHaveTextContent("1 cent");
    fireEvent.change(at, { target: { value: "slow words" } });
    expect(run()).toHaveAttribute("aria-disabled", "true");
    expect(price()).not.toHaveTextContent("1 cent");
    await waitFor(() => expect(late).toHaveLength(1));
    fireEvent.change(at, { target: { value: "newest" } });
    late[0](null);
    await userEvent.click(run());
    expect(calls.some((c) => c.url === `${Q}/run`)).toBe(false);
    await ready();
    expect(calls.filter((c) => c.url === `${Q}/check`).at(-1)!.body).toEqual({ text: "newest" });
    expect(calls.every((c) => !c.url.includes("newest"))).toBe(true);
  });

  it("puts the narrower question in the box, and does not run one that is too large or not allowed", async () => {
    world({ [`POST ${Q}/check`]: (_: string, body: { text: string }) => ({ body: body.text === FIRST
      ? { state: "over", title: "Too large to run", value: "$10.50", line: "It can read up to 2.1 TB.", more: { line: "It reads every day.", label: "Ask for one day", text: "narrow" }, run: { label: "Run", on: true }, mark: "" }
      : { state: "refused", title: "Tidewater only reads here.", line: "Start with SELECT.", run: { label: "Run", on: false }, mark: "" } }) });
    openAt("/p/canal/ask");
    await userEvent.click(await screen.findByRole("button", { name: "Ask for one day" }));
    const at = await box();
    expect(at).toHaveValue("narrow");
    await waitFor(() => expect(at).toHaveFocus());
    expect(await screen.findByText("Tidewater only reads here.")).toBeVisible();
    expect(run()).toHaveAttribute("aria-disabled", "true");
  });

  it("runs, shows the answer with its pages, and names the press the same when it is pressed again", async () => {
    let tries = 0;
    const calls = world({ [`POST ${Q}/run`]: () => (++tries === 1 ? { status: 502, body: { error: "It did not answer." } } : { body: { id: "r1" } }) });
    openAt("/p/canal/ask");
    await box(); await ready();
    await userEvent.click(run());
    expect(await screen.findByText("It did not answer.")).toBeVisible();
    await userEvent.click(run());
    const out = within(await screen.findByTestId("query-outcome"));
    expect(out.getByRole("columnheader", { name: "level" })).toBeVisible();
    expect(out.getByRole("region", { name: "The answer" })).toHaveAttribute("tabindex", "0");
    const sent = calls.filter((c) => c.url === `${Q}/run`).map((c) => c.body as { once: string; mark: string; text: string });
    expect(sent).toHaveLength(2);
    expect(sent[0]).toEqual(sent[1]);
    expect(sent[0]).toMatchObject({ text: FIRST, mark: "m1" });
    expect(sent[0].once).toMatch(/^[0-9a-f]{32}$/);
    await userEvent.click(out.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(calls.some((c) => c.url === `${Q}/runs/r1?page=2`)).toBe(true));
  });

  it("a page that may only look shows the price, and Run stays grey", async () => {
    const calls = world({}, { ...PAGE, can: false, note: { title: "Tidewater may only look here", line: "Running a query needs the level “Look and query”.", button: { label: "Change what it may do", goes: "level" } } });
    openAt("/p/canal/ask");
    await waitFor(() => expect(price()).toHaveTextContent("1 cent"));
    expect(screen.getByRole("link", { name: "Change what it may do" })).toHaveAttribute("href", "/app/tools/canal");
    await userEvent.click(run());
    expect(run()).toHaveAttribute("aria-disabled", "true");
    expect(calls.some((c) => c.url === `${Q}/run`)).toBe(false);
  });

  it("a price that moved is asked for again", async () => {
    const calls = world({ [`POST ${Q}/run`]: () => ({ status: 409, body: { error: "The price is not the one you saw." } }) });
    openAt("/p/canal/ask");
    await box(); await ready();
    await userEvent.click(run());
    expect(await screen.findByText("The price is not the one you saw.")).toBeVisible();
    await waitFor(() => expect(calls.filter((c) => c.url === `${Q}/check`)).toHaveLength(2));
  });

  it("keeps the query going when the page is left, shows it on coming back, and stops it", async () => {
    const calls = world({ [`${Q}/runs/r1`]: { state: "running", title: "Reading your files", line: "You pay for what it has read by then." } });
    openAt("/p/canal/ask");
    fireEvent.change(await box(), { target: { value: "select 2" } });
    await ready();
    await userEvent.click(run());
    expect(await screen.findByText("Reading your files")).toBeVisible();
    expect(run()).toHaveTextContent("Running");
    await userEvent.click(screen.getAllByRole("link", { name: "Logs" })[0]);
    await waitFor(() => expect(screen.queryByTestId("query")).toBeNull());
    expect(calls.some((c) => c.url.endsWith("/stop"))).toBe(false);
    await userEvent.click(screen.getAllByRole("link", { name: "Query" })[0]);
    expect(await box()).toHaveValue("select 2");
    await userEvent.click(await screen.findByRole("button", { name: "Stop" }));
    expect(await screen.findByText("Stopped.")).toBeVisible();
    await ready();
  });

  it("fills the box from a saved query and from a table's card", async () => {
    world();
    openAt("/p/canal/ask");
    const at = await box();
    await userEvent.click(screen.getByRole("button", { name: "Use: Locks by day" }));
    expect(at).toHaveValue("select 1");
    await userEvent.click(screen.getByRole("button", { name: /canal.locks/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Ask about this table" }));
    await waitFor(() => expect(at).toHaveValue("select * from canal.locks"));
    expect(screen.queryByTestId("sheet")).toBeNull();
  });

  it("asks for the tables of one database without touching the box", async () => {
    const calls = world();
    openAt("/p/canal/ask");
    fireEvent.change(await box(), { target: { value: "mine" } });
    await userEvent.selectOptions(screen.getByLabelText("Database"), "canal");
    await waitFor(() => expect(calls.some((c) => c.url === "/api/v1/plugins/canal/pages/ask?database=canal")).toBe(true));
    expect(await box()).toHaveValue("mine");
  });

  it("says that words are too long and does not send them; and shows a page with no tables", async () => {
    const calls = world();
    openAt("/p/canal/ask");
    const at = await box(); await ready();
    const before = calls.filter((c) => c.url === `${Q}/check`).length;
    fireEvent.change(at, { target: { value: "x".repeat(201) } });
    expect(price()).toHaveTextContent("at most 200 characters");
    await new Promise((go) => setTimeout(go, 500));
    expect(calls.filter((c) => c.url === `${Q}/check`)).toHaveLength(before);
    cleanup();
    world({}, { ...PAGE, empty: { title: "There are no tables to ask about", line: "Make one.", button: { label: "Open AWS Glue", tool: "glue" } } });
    openAt("/p/canal/ask");
    expect(await screen.findByText("There are no tables to ask about")).toBeVisible();
    expect(screen.queryByLabelText("Your question")).toBeNull();
    expect(screen.queryByText("Open AWS Glue")).toBeNull();   // that tool is not plugged in
  });

  it("saves the whole answer as a file, page by page, with no live formula in it", async () => {
    let saved: Blob | undefined;
    vi.spyOn(URL, "createObjectURL").mockImplementation((b) => { saved = b as Blob; return "blob:x"; });
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
    world({ [`${Q}/runs/r1`]: (url: string) => ({ body: url.endsWith("page=2") ? { ...DONE, rows: [["Lower", "-3"]], pager: { page: 2, pages: 2 } } : DONE }) });
    openAt("/p/canal/ask");
    await box(); await ready();
    await userEvent.click(run());
    await userEvent.click(await screen.findByRole("button", { name: "Download as CSV" }));
    await waitFor(() => expect(saved).toBeDefined());
    expect((await saved!.text()).replace(/^\p{Cf}/u, "")).toBe("name,level\nUpper,4\n'=cmd(),\nLower,-3\n");
  });
});

it("a cell of the file: quotes, line breaks, and what a spreadsheet would run", () => {
  expect(toCsv([['a"b', "x,y", "1\n2", "@x", " =1", "+44 1", "-2.5", null, true]]).slice(1)).toBe(`"a""b","x,y","1\n2",'@x,' =1,'+44 1,-2.5,,true\n`);
});

it("a page of odd parts still draws", () => {
  const doc = cleanPage({ kind: "query", title: "Q", text: 5, tables: { rows: [null, { key: "a", title: "A" }, {}] }, saved: "x", note: { line: "no title" }, empty: "none" }) as unknown as Record<string, unknown>;
  expect(doc).toMatchObject({ text: "5", tables: { title: "Tables", rows: [{ key: "a", title: "A" }] } });
  expect([doc.saved, doc.note, doc.empty]).toEqual([undefined, undefined, undefined]);
});
