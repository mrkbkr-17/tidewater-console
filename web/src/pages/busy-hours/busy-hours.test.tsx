import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { cleanHours, cleanWeek, fillOf } from "@/lib/busy-hours";
import { PICKED } from "@/pages/PluginSettings";

afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/plugins/moon";
const TABS = [{ key: "activity", label: "Queries", kind: "summary", source: "/v1/pages/queries" }, { key: "costs", label: "Costs", kind: "summary", source: "/v1/pages/costs" }];
const at = (more: Record<string, Answer>) => mockApi({
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/plugins": { plugins: [{ id: "moon", name: "Moon", version: "1.0.0", answering: true, section: { label: "Moon" }, tabs: TABS, request_types: [], settings: true }] },
  [`${API}/pages/`]: { kind: "summary", title: "Queries", cards: [{ label: "Today", value: 7 }] },
  [`${API}/`]: () => ({ status: 404, body: { error: "Moon has no such page." } }), ...more });

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], HOURS = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
const cells = DAYS.flatMap((d, day) => HOURS.map((h, hour) => ({ day, hour, state: hour === 9 ? "wait" : "idle", mark: hour === 9 ? "!L" : "", title: `${d}, ${h}`, said: `${d}, ${h}: ${hour === 9 ? "queries waited" : "nobody used it"}.`,
  line: "A usual week.", heads: ["Day", "Queries", "Waited", "Loads"], rows: [["Mon 25 March", "469", "20 s", "2"], ["Mon 18 March", "not known", "", ""]], foot: "It ran all the same.",
  button: { label: "See this hour in the list", opens: `/v1/week/hours?search=${encodeURIComponent(`${d} ${h}`)}` } })));
const FILL = { section: "guard", values: { mode: "pause", idle: 60, never: ["19-03"] }, rule: true };
const pause = { title: "Pick pause times", line: "Step 1 of 2: nothing changes yet", parts: [{ title: "Good to know", lines: ["Your data stays.", "An estimate."] }], choices: [
  { value: "keep", label: "Never at night", line: "Saves $206.", suggested: true, disabled: false, settings: FILL }, { value: "any", label: "At any hour", line: "Saves $306.", suggested: false, disabled: false, form: "/v1/forms/moon_pause?pick=self&minutes=60" }],
  buttons: [{ label: "Cancel" }, { label: "Continue", primary: true }] };
const WEEK = { kind: "week", state: "week", title: "Busy and empty hours in a usual week", warehouse: { name: "sample-market", line: "2 nodes" }, note: null, headline: "Empty at night.", line: "Nobody uses it in 102 hours.", days: DAYS, hours: HOURS, cells,
  legend: [{ state: "idle", mark: "", label: "Nobody" }, { state: "wait", mark: "!", label: "Queries waited" }, { state: "", mark: "L", label: "A load ran" }], hint: "Point at an hour.", range: "From the last four weeks.",
  link: { label: "See every hour", opens: "/v1/week/hours" }, empty: null, about: { title: "How this is counted", line: "By the hour." }, helps: { title: "What helps", rows: [
    { key: "pause", title: "Pause it", line: "By itself.", price: "", suggested: true, button: { label: "Pick pause times", card: pause, primary: true } },
    { key: "odd", title: "Something new", line: "", button: { label: "Go there", opens: "/v1/somewhere/new" } }] } };
const LIST = { kind: "week-hours", state: "list", title: "Hour by hour", warehouse: WEEK.warehouse, note: null, heading: "Newest first", columns: ["When", "How it was", "Cost of the hour"], show: "all", empty: null, placeholder: "Search by day",
  rows: [{ id: "2030-03-31T23", day: "Sun 31 March", time: "23:00 to 00:00 UTC", pill: { label: "Busy", tone: "idle" }, line: "240 queries", cost: "$2.17", button: { label: "Details", card: { title: "Sun 31 March", line: "23:00", pill: { label: "Busy", tone: "idle" },
    facts: [{ label: "Queries", value: "240" }], foot: "Known for today only.", buttons: [{ label: "Close" }] } } }],
  filters: [{ key: "all", label: "All", count: 2208 }, { key: "lw", label: "A load ran", count: 65 }], pager: { page: 1, previous: false, next: true, line: "Showing 1 to 10 of 2,208 hours" }, buttons: [{ label: "Back to Queries", opens: "/v1/pages/queries" }] };
const SETTINGS = { plugin: { id: "moon", name: "Moon", label: "Moon" }, line: "", answering: true, status: [], waiting: {}, base: "b1", values: { mode: "report", idle: 60, never: [] }, sections: [{ key: "guard", label: "Auto-pause", fields: [
  { key: "mode", label: "When a rule fires", kind: "choice", choices: [{ value: "pause", label: "pause" }, { value: "report", label: "report" }] }, { key: "idle", label: "Idle minutes", kind: "number" }, { key: "never", label: "Never-pause hours", kind: "list" }] }] };
const grid = () => screen.findByRole("group", { name: "The hours of a week. Move with the arrow keys." });

describe("The busy and empty hours of a week", () => {
  it("every hour in words, one Tab stop, and the arrow keys move", async () => {
    at({ [`${API}/week`]: WEEK });
    openAt("/p/moon/activity");
    const g = await grid(), all = within(g).getAllByRole("button");
    expect(all).toHaveLength(168);
    expect(all.filter((b) => b.tabIndex === 0).map((b) => b.getAttribute("aria-label"))).toEqual(["Mon, 09:00: queries waited."]);
    all[9].focus();
    await waitFor(() => expect(screen.getByTestId("week-told")).toHaveTextContent("Mon, 09:00: queries waited."));
    const now = () => document.activeElement?.getAttribute("data-hour");
    for (const [key, where] of [["ArrowRight", "0-10"], ["ArrowDown", "1-10"], ["Home", "1-0"], ["ArrowLeft", "1-0"], ["End", "1-23"], ["ArrowUp", "0-23"], ["ArrowUp", "0-23"]]) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(now(), key).toBe(where);
    }
    expect(within(g).getAllByRole("button").filter((b) => b.tabIndex === 0)).toHaveLength(1);
    // Hours go down on a phone, and the arrow keys with them.
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    for (const [key, where] of [["ArrowRight", "1-23"], ["ArrowUp", "1-22"]]) { fireEvent.keyDown(document.activeElement!, { key }); expect(now(), key).toBe(where); }
    expect(screen.queryByText("Go there")).toBeNull();   // an address this console does not know
    expect(screen.getByRole("link", { name: "See every hour" })).toHaveAttribute("href", "/app/p/moon/activity/week/hours");
  });

  it("an hour opens its weeks, and leads to the list", async () => {
    at({ [`${API}/week`]: WEEK, [`${API}/week/hours`]: LIST });
    openAt("/p/moon/activity?example=x");
    await userEvent.click(within(await grid()).getByRole("button", { name: "Mon, 09:00: queries waited." }));
    const card = await screen.findByRole("dialog", { name: "Mon, 09:00" });
    expect(within(card).getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["Day", "Queries", "Waited", "Loads"]);
    expect(within(card).getByRole("row", { name: "Mon 25 March 469 20 s 2" })).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("link", { name: "See this hour in the list" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Hour by hour" })).toBeInTheDocument();
    expect(window.location.search).toBe("?example=x&search=Mon+09%3A00");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("nothing is drawn or lost with an older tool, one that is off, or another tab", async () => {
    for (const status of [404, 409]) {
      const calls = at({ [`${API}/week`]: () => ({ status, body: { error: "No." } }) });
      const { unmount } = openAt("/p/moon/activity");
      await waitFor(() => expect(calls.some((c) => c.url === `${API}/week`)).toBe(true));
      expect(await screen.findByText("Today")).toBeInTheDocument();
      expect(screen.queryByText(/Busy and empty/)).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
      unmount();
    }
    const calls = at({ [`${API}/week`]: WEEK });
    openAt("/p/moon/costs");
    expect(await screen.findByText("Today")).toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith(`${API}/week`))).toBe(false);
  });

  it("stands after the slowest queries, before the queues", async () => {
    const tile = (key: string, label: string) => ({ panels: [{ kind: "tile", key, label, value: 1 }] });
    at({ [`${API}/week`]: WEEK, [`${API}/pages/`]: { kind: "summary", title: "Queries", board: [tile("a", "Today"), { panels: [{ kind: "ranked", key: "q", title: "Slowest", switch: [{ key: "s", label: "Slowest", title: "Slowest ones", rows: [{ label: "Load", value: 3, display: "3 s" }] }] }] }, tile("b", "Queues")] } });
    openAt("/p/moon/activity");
    const g = await grid(), after = Node.DOCUMENT_POSITION_FOLLOWING;
    expect(screen.getByText("Load").compareDocumentPosition(g) & after).toBeTruthy();
    expect(g.compareDocumentPosition(screen.getByText("Queues")) & after).toBeTruthy();
    expect(screen.getAllByRole("group", { name: /hours of a week/ })).toHaveLength(1);
  });

  it("not known and too early are said, without a grid", async () => {
    const none = { headline: "", hours: [], cells: [], legend: [], helps: null, about: null };
    const calls = at({ [`${API}/week`]: { ...WEEK, ...none, state: "blind", line: "Not known yet.", link: null, note: { tone: "broken", title: "Tidewater can’t see everyone’s queries", line: "So.", buttons: [
      { label: "Show me the line", opens: "/v1/setup/queries", primary: true }, { label: "Check again", opens: "/v1/week" }] } } });
    const { unmount } = openAt("/p/moon/activity");
    expect(await screen.findByRole("alert")).toHaveTextContent("Tidewater can’t see everyone’s queries");
    expect(screen.getByRole("link", { name: "Show me the line" })).toHaveAttribute("href", "/app/settings/tools/moon/queries");
    const reads = () => calls.filter((c) => c.url === `${API}/week`).length, before = reads();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
    expect(screen.queryByRole("group", { name: /hours of a week/ })).toBeNull();
    unmount();
    at({ [`${API}/week`]: { ...WEEK, ...none, state: "empty", line: "", empty: { title: "No week to show yet", line: "After seven days." } } });
    openAt("/p/moon/activity");
    expect(await screen.findByText("No week to show yet")).toBeInTheDocument();
  });
});

describe("Pick pause times", () => {
  const openCard = async () => {
    await userEvent.click(await screen.findByRole("button", { name: "Pick pause times: Pause it" }));
    return screen.findByRole("dialog", { name: "Pick pause times" });
  };

  it("the suggested pick opens the settings filled in, and the save says that it was picked", async () => {
    const calls = at({ [`${API}/week`]: WEEK, [`${API}/settings`]: SETTINGS, [`PUT ${API}/settings`]: { ...SETTINGS, values: FILL.values, saved: true } });
    openAt("/p/moon/activity");
    const card = await openCard();
    expect(within(card).getByRole("radio", { name: /Never at night/ })).toBeChecked();
    await userEvent.click(within(card).getByRole("button", { name: "Continue" }));
    const filled = await screen.findByRole("dialog", { name: "Moon: Auto-pause" });
    expect(filled).toHaveTextContent(PICKED);
    expect(within(filled).getByLabelText(/Never-pause hours/)).toHaveValue("19-03");
    expect(window.location.pathname + window.location.search).toBe("/app/settings/tools/moon");   // nothing of it in the address
    expect(calls.every((c) => c.method === "GET")).toBe(true);
    await userEvent.click(within(filled).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ ...FILL, base: "b1" }));
  });

  it("the settings opened by hand are saved without it", async () => {
    const calls = at({ [`${API}/settings`]: SETTINGS, [`PUT ${API}/settings`]: { ...SETTINGS, saved: true } });
    openAt("/settings/tools/moon");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Auto-pause" }));
    const card = await screen.findByRole("dialog", { name: "Moon: Auto-pause" });
    expect(card).not.toHaveTextContent(PICKED);
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")?.body).toEqual({ section: "guard", values: SETTINGS.values, base: "b1" }));
  });

  it("a save that was not answered is not called saved, and the next one says it again", async () => {
    let n = 0;
    const calls = at({ [`${API}/week`]: WEEK, [`${API}/settings`]: () => ({ body: n ? { ...SETTINGS, values: FILL.values } : SETTINGS }),
      [`PUT ${API}/settings`]: () => (n++ ? { body: { ...SETTINGS, values: FILL.values, saved: true } } : { status: 503, body: { error: "Moon did not answer." } }) });
    openAt("/p/moon/activity");
    await userEvent.click(within(await openCard()).getByRole("button", { name: "Continue" }));
    const filled = await screen.findByRole("dialog", { name: "Moon: Auto-pause" });
    await userEvent.click(within(filled).getByRole("button", { name: "Save" }));
    expect(await within(filled).findByText(/It is not known whether this was saved/)).toBeInTheDocument();
    await userEvent.click(within(filled).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PUT").map((c) => (c.body as { rule?: boolean }).rule)).toEqual([true, true]));
  });

  it("the other pick opens the tool's own question, with its address whole", async () => {
    const calls = at({ [`${API}/week`]: WEEK, [`${API}/forms/moon_pause`]: { kind: "form", title: "Pause it", fields: [{ key: "minutes", label: "After", kind: "choice", choices: [{ value: "60", label: "1 hour" }], default: "60" }], submit: { label: "Continue", plan: { type: "moon", action: "stop" } } } });
    openAt("/p/moon/activity");
    const card = await openCard();
    await userEvent.click(within(card).getByRole("radio", { name: /At any hour/ }));
    await userEvent.click(within(card).getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("dialog", { name: "Pause it" })).toBeInTheDocument();
    expect(calls.some((c) => c.url === `${API}/forms/moon_pause?pick=self&minutes=60`)).toBe(true);
  });
});

describe("Hour by hour", () => {
  it("searched, narrowed and paged by the tool; the address keeps it", async () => {
    const calls = at({ [`${API}/week/hours`]: LIST });
    openAt("/p/moon/activity/week/hours?example=x");
    expect(await screen.findByText("Showing 1 to 10 of 2,208 hours")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe(`${API}/week/hours?example=x&page=2`));
    await userEvent.click(screen.getByRole("button", { name: "A load ran 65" }));
    await userEvent.type(screen.getByRole("searchbox"), "monday");
    await waitFor(() => expect(calls.at(-1)!.url).toBe(`${API}/week/hours?example=x&search=monday&show=lw`));
    expect(window.location.search).toBe("?example=x&show=lw&search=monday");
    expect(screen.getByRole("link", { name: "Back to Queries" })).toHaveAttribute("href", "/app/p/moon/activity?example=x");
    await userEvent.click(screen.getByRole("button", { name: "Details: Sun 31 March, 23:00 to 00:00 UTC" }));
    expect(await screen.findByRole("dialog", { name: "Sun 31 March" })).toHaveTextContent("Queries240");
  });

  it("a search that finds nothing is cleared by its button; an older tool says so", async () => {
    at({ [`${API}/week/hours`]: { ...LIST, rows: [], empty: { title: "Nothing matches this search.", line: "", button: { label: "Clear the search", opens: "/v1/week/hours" } } } });
    const { unmount } = openAt("/p/moon/activity/week/hours?search=zzz");
    expect(await screen.findByRole("link", { name: "Clear the search" })).toHaveAttribute("href", "/app/p/moon/activity/week/hours");
    unmount();
    at({});
    openAt("/p/moon/activity/week/hours");
    expect(await screen.findByText("Moon does not have this screen yet. A newer version of it may.")).toBeInTheDocument();
  });
});

it("what a tool sends in another shape is left out, not drawn wrong", () => {
  for (const odd of [null, [], 7, { cells: 3, days: {}, helps: [], legend: [null], note: 1 }]) { expect(cleanWeek(odd).cells).toEqual([]); expect(cleanHours(odd).rows).toEqual([]); }
  const w = cleanWeek({ ...WEEK, cells: [{ day: 0, hour: 1, state: "new" }, { day: 0, hour: 1 }, { day: 9, hour: 1 }, { day: 1.5, hour: 1 }] });
  expect(w.cells.map((c) => [c.day, c.hour, c.state])).toEqual([[0, 1, "unread"]]);
  expect(cleanWeek({ ...WEEK, hours: ["00:00"] }).cells).toEqual([]);
  expect([fillOf(null), fillOf({ fill: "x" }), fillOf({ usr: 1 })]).toEqual([null, null, null]);
});
