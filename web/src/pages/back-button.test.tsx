import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { forgetPlaces, PLACES_MAX } from "@/lib/places";

// The place on a page, picks on its charts and a long list's length, across Back, Forward and a reload.
// Two made-up tools: Beds and Kettle.

const KEY = "tidewater.places";
let y = 0, tall = 10_000;
const scrollTo = vi.fn((o: { top: number }) => { y = Math.min(o.top, tall); });
let grown: (() => void)[] = [];
const arrivedBy = (type: string) => vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type }] as never);
const scrolled = (to: number) => act(async () => { y = to; window.dispatchEvent(new Event("scroll")); });
const grow = (to: number) => act(async () => { tall = to; for (const g of [...grown]) g(); });

beforeEach(() => {
  y = 0; tall = 10_000; grown = [];
  scrollTo.mockClear();
  sessionStorage.clear();
  vi.stubGlobal("scrollTo", scrollTo);
  vi.spyOn(window, "scrollY", "get").mockImplementation(() => y);
  vi.stubGlobal("ResizeObserver", class {
    constructor(private fn: () => void) {}
    observe(el: Element) { if (el === document.body) grown.push(this.fn); }
    unobserve() {}
    disconnect() { grown = grown.filter((g) => g !== this.fn); }
  });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

const tool = (id: string, name: string) => ({ id, name, version: "1.0.0", answering: true, section: { label: name },
  tabs: [{ key: "list", label: `${name} list`, kind: "list", source: "/v1/pages/list" }, { key: "sum", label: `${name} sum`, kind: "summary", source: "/v1/pages/sum" }],
  request_types: [], agents: [{ key: "keeper", label: "Keeper" }], now_checks: [] });
const LIST = { contract: "v1", kind: "list", title: "Things", empty: "None.", search: true, filters: [{ key: "soil", label: "Soil" }],
  rows: Array.from({ length: 450 }, (_, i) => ({ key: `r${i}`, title: `Row ${i}`, status: "Planted", tone: "ok", facets: { soil: "Loam" }, open: `/v1/pages/rows/r${i}` })) };
const sum = (ranks = ["Growth", "Cost"]) => ({ contract: "v1", kind: "summary", title: "Sum", board: [{ panels: [
  { kind: "ranked", key: "rank", title: "Rank by", switch: ranks.map((r) => ({ key: r.toLowerCase(), label: r, title: `${r} by bed`, rows: [{ label: "North", value: 1, display: "1" }] })) },
  { kind: "hero", key: "cost", label: "Spend", value: 3, ranges: ["7d", "30d", "90d"].map((k) => ({ key: k, label: k, line: `Over ${k}`, series: [1, 2, 3] })) },
  { kind: "bars", key: "hist", title: "History", switches: [{ key: "m", label: "Measure", items: [{ key: "a", label: "Water" }, { key: "b", label: "Feed" }] }],
    views: [{ when: { m: "a" }, columns: [{ label: "Mon", value: 1 }], line: "Litres" }, { when: { m: "b" }, columns: [{ label: "Mon", value: 2 }], line: "Grams" }] }] }] });
let doc: unknown;
beforeEach(() => { doc = sum(); });
function world() {
  return mockApi({ "/api/v1/plugins": { plugins: [tool("beds", "Beds"), tool("kettle", "Kettle")], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [{ plugin: "beds", key: "keeper", label: "Keeper", tone: "ok", line: "Fine" }] }, "/api/v1/catalog": { tools: [] },
    ...Object.fromEntries(["beds", "kettle"].flatMap((id) => [[`/api/v1/plugins/${id}/pages/list`, LIST], [`/api/v1/plugins/${id}/pages/sum`, () => ({ body: doc })],
      [`/api/v1/plugins/${id}/pages/rows/`, { contract: "v1", kind: "detail", title: "A row", facts: [] }]])) });
}
const go = (by: number) => act(async () => { window.history.go(by); await new Promise((r) => setTimeout(r, 30)); });
const link = (name: string) => userEvent.click(screen.getAllByRole("link", { name })[0]);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
/** What a reload does: the page says goodbye, everything in memory goes, the address stays. */
async function reload(view: { unmount: () => void }, type = "reload") {
  window.dispatchEvent(new Event("pagehide"));
  view.unmount();
  arrivedBy(type);
  const path = window.location.pathname.replace("/app", "") + window.location.search, state = window.history.state;
  const push = vi.spyOn(window.history, "pushState").mockImplementationOnce(() => {});
  const next = openAt(path);
  push.mockRestore();
  expect(window.history.state?.key).toBe(state?.key);
  return next;
}

describe("the place on the page", () => {
  it("a page opened starts at its top; Back and Forward return to where each was left", async () => {
    world();
    openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await scrolled(900);
    await link("Kettle");
    await waitFor(() => expect(window.location.pathname).toContain("kettle"));
    expect(y).toBe(0);
    await scrolled(300);
    await go(-1);
    expect(y).toBe(900);
    await go(1);
    expect(y).toBe(300);
  });

  it("waits until the page is long enough again, and is not fooled by the browser cutting it short", async () => {
    world();
    openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await scrolled(900);
    await link("Kettle");
    tall = 100;
    await go(-1);
    await scrolled(100);
    expect(y).toBe(100);
    await grow(5_000);
    expect(y).toBe(900);
  });

  it("the person's own scroll ends it: nobody is pulled back", async () => {
    world();
    openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await scrolled(900);
    await link("Kettle");
    tall = 100;
    await go(-1);
    window.dispatchEvent(new Event("wheel"));
    await scrolled(40);
    await grow(5_000);
    expect(y).toBe(40);
  });

  it("a page that stays short is waited for 10 seconds, no longer", async () => {
    world();
    openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await scrolled(900);
    await link("Kettle");
    tall = 100;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await act(async () => { window.history.go(-1); await vi.advanceTimersByTimeAsync(50); });
    expect(grown.length).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(10_100); });
    expect(grown.length).toBe(0);
  });

  it("typing in the search box keeps the place, and a reload finds it", async () => {
    world();
    const view = openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await scrolled(500);
    await userEvent.type(screen.getByRole("searchbox"), "row");
    await waitFor(() => expect(window.location.search).toBe("?q=row"));
    expect(y).toBe(500);
    y = 0;
    await reload(view);
    await screen.findByText("Row 0");
    expect(y).toBe(500);
  });

  it("an address opened anew starts at the top, though this tab was once there", async () => {
    world();
    const view = openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await scrolled(500);
    y = 0;
    await reload(view, "navigate");
    await screen.findByText("Row 0");
    expect(y).toBe(0);
  });

  it("a link to a part of the page is left to the browser", async () => {
    world();
    openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await link("Kettle");
    await scrolled(700);
    await act(async () => { window.history.pushState(null, "", "#content"); window.dispatchEvent(new PopStateEvent("popstate")); });
    expect(y).toBe(700);
  });

  it("storage that is off, or holds something else, does no harm", async () => {
    sessionStorage.setItem(KEY, "{not json");
    world();
    const first = openAt("/p/beds/list");
    await screen.findByText("Row 0");
    first.unmount();
    sessionStorage.setItem(KEY, '{"a":1}');
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await scrolled(200);
    await link("Kettle");
    await go(-1);
    expect(y).toBe(200);
  });

  it("only the last steps are remembered, with no typed words, and none after someone else signs in", async () => {
    world();
    openAt("/p/beds/list?q=secret-words");
    await screen.findByRole("searchbox");
    for (let i = 0; i < PLACES_MAX + 5; i++) {
      await act(async () => { window.history.pushState({ key: `k${i}` }, "", `/app/p/beds/list?q=w${i}`); window.dispatchEvent(new PopStateEvent("popstate", { state: { key: `k${i}` } })); });
      await scrolled(10 + i);
    }
    window.dispatchEvent(new Event("pagehide"));
    const kept = sessionStorage.getItem(KEY)!;
    expect(JSON.parse(kept)).toHaveLength(PLACES_MAX);
    expect(kept).not.toMatch(/secret|q=/);
    forgetPlaces();
    expect(sessionStorage.getItem(KEY)).toBe("[]");
  });
});

describe("picks and list length", () => {
  const pressed = (name: string) => expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");

  it("the range and switches picked are back after Back and a reload; the page opened from the menu starts afresh", async () => {
    world();
    const view = openAt("/p/beds/sum");
    await screen.findByText("Growth by bed");
    pressed("30d");
    for (const b of ["Cost", "90d", "Feed"]) await press(b);
    await link("Kettle");
    await screen.findByText("Row 0");
    await go(-1);
    await screen.findByText("Cost by bed");
    for (const b of ["90d", "Feed"]) pressed(b);
    await reload(view);
    await screen.findByText("Cost by bed");
    for (const b of ["90d", "Feed"]) pressed(b);
    await link("Kettle");
    await screen.findByText("Row 0");
    await link("Beds");
    await screen.findByText("Row 0");
    await link("Beds sum");
    await screen.findByText("Growth by bed");
    pressed("30d");
  });

  it("a pick the tool no longer offers falls back to its first", async () => {
    world();
    const view = openAt("/p/beds/sum");
    await screen.findByText("Growth by bed");
    await press("Cost");
    doc = sum(["Growth", "Yield"]);
    await reload(view);
    expect(await screen.findByText("Growth by bed")).toBeInTheDocument();
  });

  // 400 rows are slow to search by role in the made-up browser: the few parts needed are looked up directly.
  const more = () => userEvent.click(screen.getByText(/^Show 200 more/));
  const toKettle = () => userEvent.click(document.querySelector('nav[aria-label="Main"] a[href$="/p/kettle/list"]')!);

  it("Show more is kept on Back", async () => {
    world();
    openAt("/p/beds/list");
    await screen.findByText("Row 0");
    expect(screen.queryByText("Row 399")).toBeNull();
    await more();
    expect(screen.getByText("Row 399")).toBeInTheDocument();
    await toKettle();
    await waitFor(() => expect(screen.queryByText("Row 399")).toBeNull());
    await go(-1);
    expect(await screen.findByText("Row 399")).toBeInTheDocument();
  }, 20_000);

  it("a row's card leaves the list's length alone; other words start again", async () => {
    world();
    openAt("/p/beds/list");
    await screen.findByText("Row 0");
    await more();
    await act(async () => { window.history.pushState({}, "", "/app/p/beds/list?open=r3"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await screen.findByTestId("sheet");
    expect(screen.getByText("Row 399")).toBeInTheDocument();
    await go(-1);
    await userEvent.type(document.querySelector('input[type="search"]')!, "row");
    await waitFor(() => expect(screen.queryByText("Row 399")).toBeNull());
  }, 20_000);

  it("an agent's tab pressed twice is one step: Back leaves it at once", async () => {
    world();
    openAt("/agents/beds/keeper");
    await userEvent.click(await screen.findByRole("tab", { name: "Activity" }));
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(window.location.search).toBe("?tab=activity");
    await go(-1);
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  });
});
