import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Archive, BookOpen, ScrollText, Server, Sparkles, Wallet, Warehouse, Workflow } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, openNeed, type Answer } from "@/components/blocks/ops-testkit";
import { HIDDEN_NEEDS_KEY } from "@/lib/not-now";
import { toolIcon } from "@/shell/nav";

// Home, problems first: the rows of Needs you, their order and buttons, "Not now" with Undo,
// what the console adds itself, and one count everywhere. Every tool and number is made up.

beforeEach(() => sessionStorage.clear());
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); localStorage.clear(); });

const READER = { ...ADMIN_ME, roles: ["reader"], team_role: null };
const tool = (id: string, label: string, extra: object = {}) => ({ id, name: label, version: "1.0.0", answering: true, section: { label }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }], ...extra });
const COSTS = tool("ledger", "Ledger", { tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }, { key: "changed", label: "What changed", kind: "list", source: "/v1/pages/changed" }] });
const early = (more: object = {}, seen = true) => ({ contract: "v1", kind: "summary", title: "Ledger", answer: { may_press: { seen }, data: { early_warning: { state: "likely",
  box: { id: "b1", title: "This month will likely go over your budget", words: "Made-up words of the tool." }, ...more } } } });
const item = (id: string, more: object = {}) => ({ id, plugin: "lamps", plugin_name: "Lamps", title: `Item ${id}`, why: `Why ${id}.`,
  choices: [{ key: "on", label: "Switch it on", what: "It goes on.", suggested: true }, { key: "off", label: "Leave it", what: "It stays off." }], ...more });
const OFFER = { offer: { set: "2026.12.9", channel: "stable", security: true, needs_first: null, parts: [] }, running: { set: "2026.12.2", channel: "stable" }, check: "daily", channel: "stable", console: "1", command: "x" };

function world({ items = [] as object[], tools = [tool("lamps", "Lamps"), COSTS] as object[], me = ADMIN_ME as object, more = {} as Record<string, Answer> } = {}) {
  const left = [...items] as { id: string }[];
  const calls = mockApi({
    "/api/v1/me": me, "/api/v1/plugins": { plugins: tools, registered: [], folder: null },
    "/api/v1/plugins/needs": () => ({ body: { items: left, total: left.length, not_answering: [] } }),
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/lamps/pages/overview": { contract: "v1", kind: "summary", title: "Lamps" },
    "/api/v1/plugins/ledger/pages/overview": { contract: "v1", kind: "summary", title: "Ledger" },
    ...Object.fromEntries(left.map((i) => [`POST /api/v1/plugins/lamps/needs/${i.id}/answer`, () => { left.splice(left.indexOf(i), 1); return { body: { status: "snoozed", until: "2026-12-26T09:00:00Z" } }; }])),
    ...more });
  return { calls, sent: () => calls.filter((c) => c.method === "POST") };
}
const rows = () => screen.queryAllByTestId("need-row");
const titles = () => rows().map((r) => r.querySelector("p")!.textContent);
const row = async (words: string) => waitFor(() => { const r = rows().find((x) => x.textContent!.includes(words)); if (!r) throw new Error(`no row "${words}"`); return r; });
const notNow = async (words: string) => userEvent.click(within(await row(words)).getByRole("button", { name: /^Not now/ }));
/** The count in the menu, the header, the number tile and the card. */
async function counted(n: number) {
  await waitFor(() => expect(screen.getAllByRole("link", { name: /^Home/ })[0]).toHaveTextContent(n ? `Home${n}` : /^Home$/));
  expect(screen.getByText(n === 0 ? "Nothing needs you right now." : n === 1 ? "One thing needs you." : `${n} things need you.`)).toBeInTheDocument();
  if (n) expect(screen.getByTestId("needs-pill")).toHaveTextContent(`${n} need${n === 1 ? "s" : ""} you`);
  expect((screen.getByText("Needs you", { selector: '[data-card="numbers"] *' })).closest("a, div")!.parentElement).toHaveTextContent(String(n));
}

describe("the rows", () => {
  it("broken first, then needs a look, each in the tools' order; one blue button, the tool's own words on it", async () => {
    world({ items: [item("a"), item("b", { tone: "broken", button: "Fix the lamp" }), item("c", { tone: "attention", button: "See the options" })] });
    openAt("/");
    await row("Item a");
    expect(titles()).toEqual(["Item b", "Item a", "Item c"]);
    expect(rows().map((r) => r.dataset.tone)).toEqual(["broken", "attention", "attention"]);
    expect(rows().map((r) => within(r).getAllByRole("button").at(-1)!.textContent)).toEqual(["Fix the lamp", "Open", "See the options"]);
    const blue = rows().map((r) => within(r).getAllByRole("button").at(-1)!.className.includes("bg-accent"));
    expect(blue).toEqual([true, false, false]);
    expect(screen.getByText("Everything that needs action, most serious first.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();   // only in the pop-up
  });

  it("the button opens the item in a pop-up with everything it has", async () => {
    world({ items: [item("a", { own_words: true, undo: "Can be undone.", details: "id a-1" })] });
    openAt("/");
    const card = await openNeed("Item a");
    expect(within(card).getByRole("heading", { name: "Item a" })).toBeInTheDocument();
    for (const words of ["It goes on.", "Can be undone.", "id a-1"]) expect(within(card).getByText(words)).toBeInTheDocument();
    expect(within(card).getByLabelText("Or in your own words")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Answer" })).toBeEnabled();
  });
});

describe("Not now", () => {
  it("is there only when the tool lets it wait", async () => {
    world({ items: [item("a"), item("b", { snooze: true }), item("c", { choices: [{ key: "on", label: "On", what: "On." }, { key: "later", label: "Later", what: "Tomorrow." }] })] });
    openAt("/");
    await row("Item a");
    expect(rows().map((r) => !!within(r).queryByRole("button", { name: /^Not now/ }))).toEqual([false, true, true]);
  });

  it("Undo brings it back and the tool never hears of it; the count follows both", async () => {
    const w = world({ items: [item("a", { snooze: true }), item("b")] });
    openAt("/");
    await row("Item a");
    await counted(2);
    await notNow("Item a");
    expect(await screen.findByText("Hidden until tomorrow.")).toBeInTheDocument();
    expect(titles()).toEqual(["Item b"]);
    await counted(1);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await row("Item a");
    await counted(2);
    expect(w.sent()).toEqual([]);
  });

  it("is sent to the tool once Undo has gone, with the mark of what was asked", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const w = world({ items: [item("a", { snooze: true, seen: "m1" }), item("c", { choices: [{ key: "on", label: "On", what: "On." }, { key: "later", label: "Later", what: "Tomorrow." }] })] });
    openAt("/");
    await notNow("Item a");
    await act(() => vi.advanceTimersByTimeAsync(6000));
    expect(w.sent()).toEqual([]);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await waitFor(() => expect(w.sent()).toHaveLength(1));
    expect(w.sent()[0]).toMatchObject({ url: "/api/v1/plugins/lamps/needs/a/answer", body: { seen: "m1", snooze_until: expect.stringMatching(/^\d{4}-.*Z$/) } });
    await waitFor(() => expect(titles()).toEqual(["Item c"]));
    await notNow("Item c");
    await act(() => vi.advanceTimersByTimeAsync(9000));
    await waitFor(() => expect(w.sent()).toHaveLength(2));
    expect(w.sent()[1].body).toEqual({ choice: "later" });
    await counted(0);
  });

  it("when the tool says no, its reason is said and the item is back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    world({ items: [item("a", { snooze: true })], more: { "POST /api/v1/plugins/lamps/needs/a/answer": () => ({ status: 403, body: { error: "Lamps: not yours to hide." } }) } });
    openAt("/");
    await notNow("Item a");
    await waitFor(() => expect(rows()).toHaveLength(0));
    await act(() => vi.advanceTimersByTimeAsync(9000));
    expect(await screen.findByText("Lamps: not yours to hide.")).toBeInTheDocument();
    await row("Item a");
  });

  it("hiding never turns a tool's card or a check green", async () => {
    world({ items: [item("a", { snooze: true })], more: { "/api/v1/plugins/now": { lines: [{ plugin: "lamps", label: "Lamps", tone: "broken", line: "A lamp is out.", numbers: [] }] },
      "/api/v1/plugins/lamps/pages/overview": { contract: "v1", kind: "summary", title: "Lamps", checks: [{ label: "Bulbs", tone: "broken", line: "Out." }] } } });
    openAt("/");
    await notNow("Item a");
    await waitFor(() => expect(rows()).toHaveLength(0));
    expect(within(screen.getByLabelText("Lamps")).getByText("Broken")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Health checks" })).toHaveTextContent("Lamps · Bulbs");
    expect(screen.queryByText("All clear.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));   // what is held is let go for the next test
  });
});

describe("what the console adds itself", () => {
  const all = { tools: [tool("lamps", "Lamps"), tool("fans", "Fans", { answering: false }), COSTS], items: [item("a")],
    more: { "/api/v1/updates": OFFER, "/api/v1/plugins/ledger/pages/overview": early() } as Record<string, Answer> };

  it("a tool that is not answering, a security update and a month over budget: in the list, in the count, each leading somewhere", async () => {
    world(all);
    openAt("/");
    await row("This month will likely go over budget");
    await row("A security update for Tidewater is ready");
    expect(titles()).toEqual(["Fans is not answering", "A security update for Tidewater is ready", "Item a", "This month will likely go over budget"]);
    await counted(4);
    expect(within(await row("A security update")).getByRole("link", { name: "See the update" })).toHaveAttribute("href", "/app/settings/updates");
    expect(await row("A security update")).toHaveTextContent("Version 2026.12.9 fixes a security problem. You have 2026.12.2.");
    expect(within(await row("This month")).getByRole("link", { name: "See what changed" })).toHaveAttribute("href", "/app/p/ledger/changed");
    // Now says only what is in use.
    expect(screen.getByRole("region", { name: "Now" })).toHaveTextContent("Version 2026.12.2");
    expect(screen.getByRole("region", { name: "Now" })).not.toHaveTextContent("2026.12.9");
    const card = await openNeed("Fans is not answering");
    expect(card).toHaveTextContent("Check that the Fans tool is running on the server");
  });

  it("the Weekly summary page counts and lists the same", async () => {
    world(all);
    openAt("/week");
    await waitFor(() => expect(screen.getAllByRole("link", { name: /^Home/ })[0]).toHaveTextContent("Home4"));
    await waitFor(() => expect(document.querySelector("main")).toHaveTextContent("A security update for Tidewater is ready"));
  });

  it("when Costs asks about the budget itself, it stands there once", async () => {
    world({ ...all, items: [item("budget-2026-12-likely", { plugin: "ledger", plugin_name: "Ledger", title: "The month goes over", snooze: true })] });
    openAt("/");
    await row("The month goes over");
    await counted(3);
    expect(titles()).not.toContain("This month will likely go over budget");
    await notNow("The month goes over");
    await counted(2);   // and the console's own does not come up in its place
  });

  it("says AWS expects it only when AWS said so", async () => {
    const over = (id: string, by: string) => item(id, { plugin: "ledger", plugin_name: "Ledger", title: `Budget ${id}`, month_over: { expected: "$668", budget: "$600", by } });
    world({ ...all, items: [over("one", "aws"), over("two", "days")] });
    openAt("/");
    expect(await row("Budget one")).toHaveTextContent("AWS expects $668. Your budget is $600.");
    expect(await row("Budget two")).toHaveTextContent("Why two.");
    expect(await row("Budget two")).not.toHaveTextContent("AWS expects");
  });

  it("Not now on one of them is kept in this browser for a day, with Undo", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const w = world(all);
    const one = openAt("/");
    await notNow("A security update");
    await counted(3);
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    await counted(4);
    await notNow("A security update");
    await counted(3);
    one.unmount();
    openAt("/");
    await row("Fans is not answering");
    await counted(3);
    expect(w.sent()).toEqual([]);
    vi.setSystemTime(Date.now() + 25 * 3_600_000);
    expect(Object.values(JSON.parse(localStorage.getItem(HIDDEN_NEEDS_KEY)!) as Record<string, number>)[0]).toBeLessThan(Date.now());
  });

  it("someone who may only look gets none of them", async () => {
    world({ ...all, items: [], me: READER, more: { ...all.more, "/api/v1/updates": () => ({ status: 403, body: { error: "no" } }), "/api/v1/plugins/ledger/pages/overview": early({}, false) } });
    openAt("/");
    expect(await screen.findByText("Nothing needs you right now.")).toBeInTheDocument();
    await screen.findByLabelText("Ledger");
    expect(rows()).toHaveLength(0);
    expect(within(document.querySelector("#needs-you") as HTMLElement).queryAllByRole("button")).toHaveLength(0);
  });
});

it("each tool has the icon of the drawing", () => {
  expect(["ec2", "s3", "redshift", "ledger", "glue", "catalog", "bedrock", "cloudtrail"].map(toolIcon)).toEqual([Server, Archive, Warehouse, Wallet, Workflow, BookOpen, Sparkles, ScrollText]);
});

describe("an item that leads to a page of its tool", () => {
  const leads = (id: string, page: string | null, more: object = {}) => item(id, { choices: undefined, ...(page ? { action: { key: "page", label: "Open", page } } : {}), ...more });
  const TWO = tool("lamps", "Lamps", { tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }, { key: "limits", label: "Limits", kind: "list", source: "/v1/pages/limits" }] });

  it("has a link with the tool's own words, on its tab, under its tab, or under the first", async () => {
    world({ tools: [TWO], items: [leads("a", "/v1/pages/limits", { button: "See the limits" }), leads("b", "/v1/pages/limits/north/a%20b?day=7"), leads("c", "/v1/pages/models?x=1")] });
    openAt("/");
    const at = async (words: string, name: RegExp) => within(await row(words)).findByRole("link", { name });
    expect(await at("Item a", /^See the limits: Item a$/)).toHaveAttribute("href", "/app/p/lamps/limits");
    expect(await at("Item b", /^Open/)).toHaveAttribute("href", "/app/p/lamps/limits/at/limits/north/a%20b?day=7");
    expect(await at("Item c", /^Open/)).toHaveAttribute("href", "/app/p/lamps/overview/at/models?x=1");
    expect(within(await row("Item a")).queryByRole("button")).toBeNull();
  });

  it("an address outside the tool gives no link", async () => {
    world({ tools: [TWO], items: [leads("a", "https://example.com/v1/pages/x"), leads("b", "/v1/pages/%2e%2e/needs"), item("c")] });
    openAt("/");
    await row("Item c");
    for (const words of ["Item a", "Item b"]) expect(within(await row(words)).queryByRole("link")).toBeNull();
  });

  it("without the page (not for this person) the row stays, with no button; the next row's is blue", async () => {
    world({ tools: [TWO], items: [leads("a", null, { snooze: true }), leads("b", null), item("c")] });
    openAt("/");
    expect(within(await row("Item a")).getAllByRole("button").map((b) => b.textContent)).toEqual(["Not now"]);
    expect(within(await row("Item b")).queryByRole("button")).toBeNull();
    expect(within(await row("Item c")).getByRole("button", { name: /^Open/ }).className).toContain("bg-accent");
  });

  it("with choices too, the pop-up has both", async () => {
    world({ tools: [TWO], items: [item("a", { action: { key: "see", label: "See the limits", page: "/v1/pages/limits" } })] });
    openAt("/");
    await userEvent.click(within(await row("Item a")).getByRole("button", { name: /^Open/ }));
    const card = await screen.findByRole("dialog");
    expect(within(card).getByRole("link", { name: /^See the limits/ })).toHaveAttribute("href", "/app/p/lamps/limits");
    expect(within(card).getByRole("button", { name: "Answer" })).toBeInTheDocument();
  });
});
