import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { cleanPage } from "@/lib/page-shape";
import { withoutOldNeeds } from "@/lib/needs-first";
import type { PageDoc } from "@/lib/plugins";
import { COSTS_TOOL, costsAnswer, type State } from "@/test/costs-answer";
import { budgetPages, type EarlyState } from "@/test/costs-budget-answer";

// "Needs you" at the top of a tool's own Overview (contract section 4, "Needs you first").

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const tool = (id: string, label: string, extra: object = {}) => ({ id, name: label, version: "1.0.0", answering: true, section: { label }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }, { key: "all", label: "All lamps", kind: "summary", source: "/v1/pages/all" }], ...extra });
const item = (id: string, more: object = {}) => ({ id, plugin: "lamps", plugin_name: "Lamps", title: `Item ${id}`, why: `Why ${id}.`, snooze: true,
  choices: [{ key: "on", label: "Switch it on", what: "It goes on.", suggested: true }, { key: "off", label: "Leave it", what: "It stays off." }], ...more });
const CLEAR = "All 10 checks passed at 02:30 UTC.";
const page = (more: object = {}) => ({ contract: "v1", kind: "summary", title: "Lamps", needs_first: { clear: CLEAR }, head: { needs: 7 },
  board: [{ panels: [{ kind: "note", key: "old", title: "The tool's own list", line: "Old list.", old_needs: true }] }, { panels: [{ kind: "note", key: "num", title: "Numbers", line: "Six lamps." }] }], ...more });

function world({ items = [] as object[], tools = [tool("lamps", "Lamps"), tool("fans", "Fans")] as object[], me = ADMIN_ME as object, doc = page() as object, more = {} as Record<string, Answer> } = {}) {
  const left = [...items] as { id: string; plugin: string }[];
  return mockApi({
    "/api/v1/me": me, "/api/v1/plugins": { plugins: tools, registered: [], folder: null },
    "/api/v1/plugins/needs": () => ({ body: { items: left, total: left.length, not_answering: [] } }),
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/lamps/pages/overview": doc, "/api/v1/plugins/lamps/pages/all": { contract: "v1", kind: "summary", title: "All lamps", head: { needs: 7 } },
    "/api/v1/plugins/fans/pages/overview": { contract: "v1", kind: "summary", title: "Fans" },
    ...Object.fromEntries(left.map((i) => [`POST /api/v1/plugins/lamps/needs/${i.id}/answer`, () => { left.splice(left.indexOf(i), 1); return { body: { status: "snoozed" } }; }])),
    ...more });
}
const rows = () => screen.queryAllByTestId("need-row");
const titles = () => rows().map((r) => r.querySelector("p")!.textContent);
const menu = (n: number) => waitFor(() => expect(screen.getAllByRole("link", { name: /^Home/ })[0]).toHaveTextContent(n ? `Home${n}` : /^Home$/));

describe("the list at the top", () => {
  it("only this tool's things, the serious one first, one blue button; the tool's own list and the header's count are gone", async () => {
    world({ items: [item("a"), item("b", { tone: "broken", button: "See the fix" }), item("f", { plugin: "fans", plugin_name: "Fans" })] });
    openAt("/p/lamps/overview");
    await waitFor(() => expect(titles()).toEqual(["Item b", "Item a"]));
    const card = document.querySelector("#needs-you") as HTMLElement;
    expect(card).toHaveTextContent("Needs you2What is wrong in Lamps, most serious first.");
    expect(rows().map((r) => within(r).getAllByRole("button").at(-1)!.className.includes("bg-accent"))).toEqual([true, false]);
    expect(card.compareDocumentPosition(screen.getByText("Six lamps.")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Old list.")).toBeNull();
    expect(screen.queryByTestId("own-needs")).toBeNull();
    await menu(3);
    await userEvent.click(screen.getByRole("button", { name: "See the fix: Item b" }));
    expect(await screen.findByRole("dialog", { name: "Item b" })).toHaveTextContent("It goes on.");
  });

  it("the count stays in the header of the tool's other tabs", async () => {
    world({ items: [item("a")] });
    openAt("/p/lamps/all");
    expect(await screen.findByTestId("own-needs")).toHaveTextContent("7 need you");
    expect(rows()).toHaveLength(0);
  });

  it("a pill that counts beside the title is gone there and stays on the other tabs; one with a button stays", async () => {
    const check = { text: "6 things need a look", tone: "attention" }, head = { check, fresh: { text: "Read at 09:00" } };
    world({ items: [item("a")], doc: page({ head }), more: { "/api/v1/plugins/lamps/pages/all": { contract: "v1", kind: "summary", title: "All lamps", head } } });
    const one = openAt("/p/lamps/overview");
    await waitFor(() => expect(titles()).toEqual(["Item a"]));
    expect(screen.getByTestId("fresh-pill")).toBeInTheDocument();
    expect(screen.queryByTestId("check-pill")).toBeNull();
    one.unmount();
    const other = openAt("/p/lamps/all");
    expect(await screen.findByTestId("check-pill")).toHaveTextContent("6 things need a look");
    other.unmount();
    world({ items: [item("a")], doc: page({ head: { check: { ...check, action: { key: "fix", label: "Fix", plan: { all: true } } } } }) });
    openAt("/p/lamps/overview");
    expect(await screen.findByTestId("check-pill")).toHaveTextContent("6 things need a look");
  });

  it("a button to Why is it slow today leads there from the tool's page and from Home; without the Queries tab, or to another address, there is none", async () => {
    const slow = (at: string, id = "s") => ({ ...item(id), choices: undefined, button: "See why", action: { key: "page", label: "See why", page: at } });
    const queries = { key: "work", label: "Queries", kind: "summary", source: "/v1/pages/queries" }, base = tool("lamps", "Lamps");
    const withTab = { ...base, tabs: [...base.tabs, queries] };
    for (const from of ["/p/lamps/overview", "/"]) {
      world({ items: [slow("/v1/slow")], tools: [withTab] });
      const one = openAt(from);
      expect(await screen.findByRole("link", { name: "See why: Item s" })).toHaveAttribute("href", "/app/p/lamps/work/slow");
      one.unmount();
    }
    world({ items: [slow("/v1/slow")], tools: [base] });
    const none = openAt("/p/lamps/overview");
    await waitFor(() => expect(titles()).toEqual(["Item s"]));
    expect(screen.queryByRole("link", { name: /See why/ })).toBeNull();
    none.unmount();
    world({ items: [slow("https://example.com/v1/slow", "x"), slow("//example.com/v1/slow", "y"), slow("/v1/slow/queries", "z")], tools: [withTab] });
    openAt("/p/lamps/overview");
    await waitFor(() => expect(titles()).toHaveLength(3));
    expect(screen.queryByRole("link", { name: /See why/ })).toBeNull();
  });

  it("nothing waiting: one green line with the tool's words, and without them only the first half", async () => {
    world();
    const one = openAt("/p/lamps/overview");
    expect(await screen.findByTestId("needs-clear")).toHaveTextContent(/^Nothing needs you\. All 10 checks passed at 02:30 UTC\.$/);
    one.unmount();
    world({ doc: page({ needs_first: { clear: "x".repeat(201) } }) });
    openAt("/p/lamps/overview");
    expect(await screen.findByTestId("needs-clear")).toHaveTextContent(/^Nothing needs you\.$/);
  });

  it("not green while a check on the page needs a look", async () => {
    world({ doc: page({ needs_first: {}, checks: [{ label: "Bulbs", tone: "attention", line: "One is dim." }] }) });
    openAt("/p/lamps/overview");
    expect(await screen.findByTestId("needs-clear")).toHaveTextContent(/^Something needs a look\.$/);
  });

  it("an older tool's page is as it was: its own list, and the count in the header", async () => {
    world({ items: [item("a")], doc: page({ needs_first: undefined }) });
    openAt("/p/lamps/overview");
    expect(await screen.findByText("Old list.")).toBeInTheDocument();
    expect(screen.getByTestId("own-needs")).toHaveTextContent("7 need you");
    expect(rows()).toHaveLength(0);
    expect(screen.queryByTestId("needs-clear")).toBeNull();
  });

});

describe("Not now", () => {
  it("hides it on Home too and the other way round; Undo brings it back; the counts agree", async () => {
    world({ items: [item("a"), item("b")] });
    const one = openAt("/p/lamps/overview");
    await userEvent.click(await screen.findByRole("button", { name: "Not now: Item a" }));
    expect(titles()).toEqual(["Item b"]);
    await menu(1);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(titles()).toEqual(["Item a", "Item b"]));
    await menu(2);
    one.unmount();
    const home = openAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Not now: Item b" }));
    await menu(1);
    await userEvent.click(screen.getAllByRole("link", { name: "Lamps" })[0]);   // the same visit, on the tool's page
    await waitFor(() => expect(titles()).toEqual(["Item a"]));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));   // what is held is let go for the next test
    await waitFor(() => expect(titles()).toEqual(["Item a", "Item b"]));
    home.unmount();
  });

  it("the last one hidden: the line says so in place of the tool's words, also once the tool hides it itself and after a reload", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = world({ items: [item("c")] });
    const one = openAt("/p/lamps/overview");
    await userEvent.click(await screen.findByRole("button", { name: "Not now: Item c" }));
    expect(await screen.findByTestId("needs-clear")).toHaveTextContent(/^Nothing needs you\. 1 hidden until tomorrow\.$/);
    await act(() => vi.advanceTimersByTimeAsync(9000));
    await waitFor(() => expect(calls.filter((c) => c.method === "POST")).toHaveLength(1));
    one.unmount();
    openAt("/p/lamps/overview");
    expect(await screen.findByTestId("needs-clear")).toHaveTextContent("1 hidden until tomorrow.");
  });
});

describe("a tool that does not answer", () => {
  const DOWN = [tool("lamps", "Lamps", { answering: false })];
  const no: Answer = () => ({ status: 502, body: { error: "Lamps is not answering just now." } });

  it("with numbers from before: since when, and they are faded", async () => {
    let up = true;
    world({ items: [item("a")], more: { "/api/v1/plugins": () => ({ body: { plugins: up ? [tool("lamps", "Lamps")] : DOWN, registered: [], folder: null } }),
      "/api/v1/plugins/lamps/pages/overview": () => (up ? { body: page() } : { status: 502, body: { error: "no" } }) } });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    openAt("/p/lamps/overview");
    await waitFor(() => expect(rows()).toHaveLength(1));
    up = false;
    await act(() => vi.advanceTimersByTimeAsync(130_000));
    const card = await screen.findByTestId("tool-down");
    expect(card).toHaveTextContent(/^Lamps is not answeringThe last answer was at .+\. The numbers below are from then, so new problems may be missing\./);
    expect(card).toHaveTextContent("Check that the tool is runningThe console asks again every minute.Ask again now");
    expect(screen.getByText("Six lamps.").closest("[data-old]")).toHaveClass("opacity-50");
    expect(screen.queryByTestId("tool-failed")).toBeNull();
    expect(screen.queryByText("Item a")).toBeNull();
    up = true;
    await userEvent.click(within(card).getByRole("button", { name: "Ask again now" }));
    await waitFor(() => expect(titles()).toEqual(["Item a"]));
    expect(screen.getByText("Six lamps.").closest("[data-old]")).toBeNull();
  });

  it("with none: the card without a time; pressed in vain, it says so", async () => {
    world({ tools: DOWN, more: { "/api/v1/plugins/lamps/pages/overview": no } });
    openAt("/p/lamps/overview");
    const card = await screen.findByTestId("tool-down");
    expect(card).not.toHaveTextContent("The last answer");
    expect(card).not.toHaveTextContent("The numbers below");
    await userEvent.click(within(card).getByRole("button", { name: "Ask again now" }));
    expect(await screen.findByText("Still no answer. The console keeps trying.")).toBeInTheDocument();
  });
});

describe("Ledger", () => {
  const API = "/api/v1/plugins/ledger";
  function costs(early: EarlyState, { state = "overview" as State, clear = "", extra = {} as Record<string, Answer> } = {}) {
    const pages = budgetPages(early, state) as Record<string, object>;
    return mockApi({ "/api/v1/plugins": { plugins: [COSTS_TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
      "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
      ...Object.fromEntries(["overview", "idle", "settings", "change", "where"].map((a) => [`${API}/pages/${a}`, costsAnswer(a, state)])),
      ...Object.fromEntries(Object.entries(pages).map(([k, v]) => [`${API}/pages/${k}`, k === "overview" ? { ...v, needs_first: clear ? { clear } : {} } : v])),
      [`POST ${API}/plan`]: (_url: string, body: unknown) => ({ body: { status: "ready", plan: body } }), [`POST ${API}/apply`]: { status: "done", message: "Hidden until next month." }, ...extra });
  }

  it("over budget: the first row and no box, then the four numbers; Got it still works", async () => {
    const calls = costs("likely"); openAt("/p/ledger/costs-overview");
    await waitFor(() => expect(titles()).toEqual(["This month will likely go over budget"]));
    expect(screen.queryByTestId("costs-early")).toBeNull();
    const likely = screen.getByRole("button", { name: /^Likely this month/ });
    expect(rows()[0].compareDocumentPosition(likely) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(within(rows()[0]).getByRole("button", { name: "Got it" }));
    expect(await screen.findByText("Hidden until next month.")).toBeInTheDocument();
    expect(calls.filter((c) => c.url.endsWith("/apply"))[0].body).toMatchObject({ plan: { action: "seen" } });
  });

  it("under budget: the line with the tool's sentence", async () => {
    costs("ok", { clear: "You are on course to stay under your budget of $700." }); openAt("/p/ledger/costs-overview");
    expect(await screen.findByTestId("needs-clear")).toHaveTextContent("Nothing needs you. You are on course to stay under your budget of $700.");
  });

  it("who may only look keeps the box, under the numbers, and is not told that all is well", async () => {
    costs("likely", { state: "reader" }); openAt("/p/ledger/costs-overview");
    const box = await screen.findByTestId("costs-early");
    expect(screen.getByRole("button", { name: /^Likely this month/ }).compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(rows()).toHaveLength(0);
    expect(await screen.findByTestId("needs-clear")).toHaveTextContent("Something needs a look.");
  });
});

it("only panels marked as the old list go, and the widths of the others stay theirs", () => {
  const note = (key: string, old?: unknown) => ({ kind: "note", key, title: key, line: key, old_needs: old });
  const doc = cleanPage({ contract: "v1", kind: "summary", title: "x", needs_first: {}, asks: { count: 1, title: "Asks" }, board: [{ panels: [note("a", true), note("b", "yes"), note("c")], widths: [3, 2, 1] }, { panels: [note("d", true)] }] }) as PageDoc;
  const out = withoutOldNeeds(doc);
  expect(out.board!.map((r) => r.panels.map((p) => p.key))).toEqual([["b", "c"]]);
  expect(out.board![0].widths).toEqual([2, 1]);
  expect(out.asks).toBeUndefined();
  expect(doc.board).toHaveLength(2);   // Home's card reads the same page
  expect(withoutOldNeeds({ ...doc, needs_first: undefined }).board).toHaveLength(2);
});
