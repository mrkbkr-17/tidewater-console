import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Call } from "@/components/blocks/ops-testkit";

// An open pop-up card across Back, Forward and a reload, with the range and zoom of the charts over time in it, and how far down the card one was, also the page before inside a
// list's card when "Back to" it is pressed. back-button.test.tsx has the place on the page and the picks. One made-up tool: Beds.

const KEY = "tidewater.places";
const H = 3600e3;
const iso = (t: number) => new Date(t).toISOString();

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

const TOOL = { id: "beds", name: "Beds", version: "1.0.0", answering: true, section: { label: "Beds" },
  tabs: [{ key: "sum", label: "Beds sum", kind: "summary", source: "/v1/pages/sum" }, { key: "list", label: "Beds list", kind: "list", source: "/v1/pages/list" },
    { key: "queue", label: "Beds queue", kind: "summary", source: "/v1/pages/queue" }],
  request_types: [], agents: [], now_checks: [] };
const HERO = { kind: "hero", key: "cost", label: "Spend", value: 3, ranges: ["7d", "30d", "90d"].map((k) => ({ key: k, label: k, line: `Over ${k}`, series: [1, 2, 3] })) };
const SUM = { contract: "v1", kind: "summary", title: "Sum", links: [{ key: "recipe", label: "Recipe", open: "/v1/pages/rows/recipe" }], board: [{ panels: [
  { kind: "kpis", key: "use", title: "Health", charts: "/v1/pages/sum/charts", items: [{ key: "water", label: "Water", value: 9 }, { key: "feed", label: "Feed", value: 2 }] },
  { kind: "tile", key: "soil", label: "Soil", value: 4, pop: { title: "Soil in detail", line: "Four kinds", rows: [{ panels: [HERO] }] } },
  { kind: "ranked", key: "rank", title: "Rank by", switch: [{ key: "growth", label: "Growth", title: "Growth by bed", rows: [{ label: "North", value: 1, display: "1", open: "/v1/pages/rows/north" }] }] },
  HERO] }] };
const LIST = { contract: "v1", kind: "list", title: "Things", empty: "None.",
  rows: [0, 1, 2].map((i) => ({ key: `r${i}`, title: `Row ${i}`, status: "Planted", tone: "ok", open: `/v1/pages/rows/r${i}` })) };
const QUEUE = { contract: "v1", kind: "summary", title: "Queue", lists: [{ key: "next", title: "Up next", style: "dots", rows: [{ key: "a", title: "Dig the north bed", open: "/v1/pages/rows/dig" }] }] };
function charts(url: string) {
  const to = Date.now(), from = to - 24 * H;
  const pts = Array.from({ length: 49 }, (_, i) => [iso(from + (i * (to - from)) / 48), i % 5]);
  return { body: { contract: "v1", kind: "charts", title: "Beds", ranges: ["1h", "24h", "7d"], range: /range=7d/.test(url) ? "7d" : "24h",
    metrics: [{ key: "water", label: "Water", points: pts }, { key: "feed", label: "Feed", points: pts }], events: [] } };
}
let sum: unknown;
beforeEach(() => { sum = SUM; });
function world(): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/beds/pages/sum": () => ({ body: sum }), "/api/v1/plugins/beds/pages/sum/charts": charts,
    "/api/v1/plugins/beds/pages/list": LIST, "/api/v1/plugins/beds/pages/queue": QUEUE,
    "/api/v1/plugins/beds/pages/rows/": (url: string) => ({ body: { contract: "v1", kind: "detail", title: `Page ${url.split("/").pop()}`, facts: [{ label: "Where", value: url.split("/").pop() }],
      // A row's page leads on to two more, opened in its place in the card.
      links: /\/r\d$/.test(url) ? [{ key: "soil", label: "Its soil", open: "/v1/pages/rows/soil" }, { key: "seed", label: "Its seed", open: "/v1/pages/rows/seed" }] : undefined } }) });
}
const go = (by: number) => act(async () => { window.history.go(by); await new Promise((r) => setTimeout(r, 30)); });
/** Another address in this tab, as a link pressed inside a card does. */
const leave = (path: string) => act(async () => { window.history.pushState({ key: "elsewhere" }, "", `/app${path}`); window.dispatchEvent(new PopStateEvent("popstate")); });
/** What a reload does: the page says goodbye, everything in memory goes, the address stays. */
async function reload(view: { unmount: () => void }, type = "reload", saved = false) {
  if (!saved) window.dispatchEvent(new Event("pagehide"));
  view.unmount();
  vi.spyOn(performance, "getEntriesByType").mockReturnValue([{ type }] as never);
  const path = window.location.pathname.replace("/app", "") + window.location.search, state = window.history.state;
  const push = vi.spyOn(window.history, "pushState").mockImplementationOnce(() => {});
  const next = openAt(path);
  push.mockRestore();
  expect(window.history.state?.key).toBe(state?.key);
  return next;
}
const card = () => screen.findByTestId("sheet");
const noCard = () => waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
const close = async () => { await userEvent.click(screen.getByRole("button", { name: "Close" })); await noCard(); };
const pressed = (name: string, yes = true) => expect(within(screen.getByTestId("sheet")).getByRole("button", { name })).toHaveAttribute("aria-pressed", String(yes));
const asked = (calls: Call[]) => calls.filter((c) => c.url.includes("/charts")).map((c) => c.url.split("?")[1]);
/** A zoom without a mouse: the arrow puts the cursor on the chart, Enter zooms in around it. */
async function zoomIn() {
  const svg = (await screen.findAllByTestId("metric-svg"))[0];
  fireEvent.keyDown(svg, { key: "ArrowLeft" });
  fireEvent.keyDown(svg, { key: "Enter" });
  await screen.findByRole("button", { name: "Reset zoom" });
}

describe("the charts over time", () => {
  it("a reload opens the card again with its range, then with its zoom: the same window is asked for", async () => {
    const calls = world();
    let view = openAt("/p/beds/sum");
    await userEvent.click(await screen.findByRole("button", { name: /^Feed: 2/ }));
    await card();
    await screen.findAllByTestId("metric-chart");
    pressed("24h");
    await userEvent.click(within(screen.getByTestId("sheet")).getByRole("button", { name: "7d" }));
    await waitFor(() => expect(asked(calls).at(-1)).toBe("range=7d"));
    view = await reload(view);
    await card();
    await screen.findAllByTestId("metric-chart");
    pressed("7d");
    // The chart the card was opened at is still the one marked.
    expect(document.querySelector('[data-metric="feed"]')!.className).toContain("border-accent");
    await zoomIn();
    const zoomed = asked(calls).at(-1)!;
    expect(zoomed).toMatch(/^from=.+&to=/);
    calls.length = 0;
    await reload(view);
    await card();
    expect(await screen.findByRole("button", { name: "Reset zoom" })).toBeInTheDocument();
    pressed("7d", false);
    expect(asked(calls)).toEqual([zoomed]);
    await userEvent.click(screen.getByRole("button", { name: "Reset zoom" }));
    pressed("7d");
  });

  it("Back from another page opens it again as it was left; Forward leaves it there too", async () => {
    world();
    openAt("/p/beds/sum");
    await userEvent.click(await screen.findByRole("button", { name: "Charts over time ›" }));
    await card();
    await userEvent.click(await within(screen.getByTestId("sheet")).findByRole("button", { name: "1h" }));
    await zoomIn();
    await leave("/p/beds/list");
    await screen.findByText("Row 0");
    await noCard();
    await go(-1);
    await card();
    expect(await screen.findByRole("button", { name: "Reset zoom" })).toBeInTheDocument();
    await go(1);
    await screen.findByText("Row 0");
    await noCard();
    await go(-1);
    expect(await screen.findByRole("button", { name: "Reset zoom" })).toBeInTheDocument();
  });

  it("a card closed stays closed, and opened by hand it starts afresh; so does the page opened from the menu", async () => {
    world();
    let view = openAt("/p/beds/sum");
    await userEvent.click(await screen.findByRole("button", { name: "Charts over time ›" }));
    await userEvent.click(await within(await card()).findByRole("button", { name: "7d" }));
    await zoomIn();
    await close();
    expect(sessionStorage.getItem(KEY) ?? "").not.toContain("charts:use");
    view = await reload(view);
    await screen.findByRole("button", { name: "Charts over time ›" });
    await noCard();
    await userEvent.click(screen.getByRole("button", { name: "Charts over time ›" }));
    await card();
    await screen.findAllByTestId("metric-chart");
    pressed("24h");
    expect(screen.queryByRole("button", { name: "Reset zoom" })).toBeNull();
    // Left open, then the same page from the menu: a new visit, with no card.
    await leave("/p/beds/list");
    await screen.findByText("Row 0");
    await userEvent.click(screen.getAllByRole("link", { name: "Beds sum" })[0]);
    await screen.findByRole("button", { name: "Charts over time ›" });
    await noCard();
    void view;
  });

  it("an address opened anew has no card, and what is kept that cannot be used does no harm", async () => {
    world();
    let view = openAt("/p/beds/sum");
    await userEvent.click(await screen.findByRole("button", { name: "Charts over time ›" }));
    await card();
    view = await reload(view, "navigate");
    await screen.findByRole("button", { name: "Charts over time ›" });
    await noCard();
    await userEvent.click(screen.getByRole("button", { name: "Charts over time ›" }));
    await zoomIn();
    window.dispatchEvent(new Event("pagehide"));
    const all = JSON.parse(sessionStorage.getItem(KEY)!) as [string, { kept: Record<string, unknown> }][];
    const kept = all.find(([id]) => id.endsWith(" /p/beds/sum"))![1].kept;
    expect(Object.keys(kept).sort()).toEqual(["charts:use", "charts:use>zoom"]);
    kept["charts:use>zoom"] = { from: "soon", to: 3 };
    kept["charts:use>range"] = 7;
    kept["tile:soil"] = "yes";
    kept.card = { source: 5 };
    kept.link = { open: "/v1/pages/rows/gone", label: "Gone" };
    sessionStorage.setItem(KEY, JSON.stringify(all));
    await reload(view, "reload", true);
    await card();
    await screen.findAllByTestId("metric-chart");
    pressed("24h");
    expect(screen.queryByRole("button", { name: "Reset zoom" })).toBeNull();
    expect(screen.getAllByTestId("sheet")).toHaveLength(1);
  });
});

describe("the other cards of a tool's page", () => {
  it("a tile's card comes back with the pick made inside it, which is not the page's own", async () => {
    world();
    let view = openAt("/p/beds/sum");
    await userEvent.click(await screen.findByRole("button", { name: /^Soil: 4/ }));
    await userEvent.click(within(await card()).getByRole("button", { name: "90d" }));
    view = await reload(view);
    expect(within(await card()).getByText("Four kinds")).toBeInTheDocument();
    pressed("90d");
    await close();
    // The page's own Spend, a part of the same name, was never changed.
    expect(screen.getByRole("button", { name: "30d" })).toHaveAttribute("aria-pressed", "true");
    await reload(view);
    await screen.findByRole("button", { name: /^Soil: 4/ });
    await noCard();
  });

  it("a page opened from a board, from a link button, from a list's row and from a short list comes back", async () => {
    world();
    let view = openAt("/p/beds/sum");
    await userEvent.click(await screen.findByRole("button", { name: /North/ }));
    expect(await within(await card()).findByText("north")).toBeInTheDocument();
    view = await reload(view);
    expect(await within(await card()).findByText("north")).toBeInTheDocument();
    await close();
    await userEvent.click(screen.getByRole("button", { name: /Recipe/ }));
    await card();
    view = await reload(view);
    expect(await within(await card()).findByText("recipe")).toBeInTheDocument();
    // The tool no longer sends that link: its card is not opened again.
    sum = { ...SUM, links: [] };
    view = await reload(view);
    await screen.findByRole("button", { name: "Charts over time ›" });
    await noCard();

    await leave("/p/beds/list");
    await userEvent.click(await screen.findByRole("button", { name: /Row 1/ }));
    await card();
    view = await reload(view);
    expect(await within(await card()).findByText("r1")).toBeInTheDocument();

    await leave("/p/beds/queue");
    await userEvent.click(await screen.findByRole("button", { name: /Dig the north bed/ }));
    await card();
    await reload(view);
    expect(await within(await card()).findByText("dig")).toBeInTheDocument();
  });
});

describe("how far down a card one was", () => {
  /** The card's scrolling part. The test page has no heights: how far down is set, and the card is told, as a browser does. */
  const box = () => screen.getByTestId("sheet").querySelector<HTMLElement>(".overflow-y-auto")!;
  const scroll = (y: number) => { box().scrollTop = y; fireEvent.scroll(box()); };
  const keptAt = (path: string) => {
    window.dispatchEvent(new Event("pagehide"));
    const all = JSON.parse(sessionStorage.getItem(KEY)!) as [string, { kept?: Record<string, unknown> }][];
    return all.find(([id]) => id.endsWith(" " + path))?.[1].kept ?? {};
  };

  it("a reload, Back and Forward open the card where it was left; closed, it is forgotten and by hand it starts at its top", async () => {
    world();
    let view = openAt("/p/beds/list");
    await userEvent.click(await screen.findByRole("button", { name: /Row 1/ }));
    await within(await card()).findByText("r1");
    expect(keptAt("/p/beds/list")).not.toHaveProperty("card>1>(scroll)");
    scroll(240);
    expect(keptAt("/p/beds/list")["card>1>(scroll)"]).toBe(240);
    view = await reload(view);
    await within(await card()).findByText("r1");
    expect(box().scrollTop).toBe(240);
    // Still kept without a further scroll, so a second reload has it too.
    view = await reload(view);
    await within(await card()).findByText("r1");
    expect(box().scrollTop).toBe(240);

    await leave("/p/beds/sum");
    await screen.findByRole("button", { name: "Charts over time ›" });
    await noCard();
    await go(-1);
    await within(await card()).findByText("r1");
    expect(box().scrollTop).toBe(240);
    await go(1);
    await noCard();
    await go(-1);
    await card();
    expect(box().scrollTop).toBe(240);

    await close();
    expect(JSON.stringify(keptAt("/p/beds/list"))).not.toContain("scroll");
    await userEvent.click(screen.getByRole("button", { name: /Row 1/ }));
    await within(await card()).findByText("r1");
    expect(box().scrollTop).toBe(0);
    void view;
  });

  it("the person's own scroll, press or key while the card is brought back ends it; what they then do is kept", async () => {
    world();
    let view = openAt("/p/beds/sum");
    await userEvent.click(await screen.findByRole("button", { name: /^Soil: 4/ }));
    await card();
    scroll(180);
    view = await reload(view);
    await card();
    expect(box().scrollTop).toBe(180);
    // Something else moves the card meanwhile (a chart brought into sight): it is put back.
    scroll(20);
    expect(box().scrollTop).toBe(180);
    fireEvent.wheel(window);
    scroll(60);
    expect(box().scrollTop).toBe(60);
    expect(keptAt("/p/beds/sum")["tile:soil>(scroll)"]).toBe(60);
    await reload(view);
    await card();
    expect(box().scrollTop).toBe(60);
  });

  it("the charts over time, the link button's card and the short list's row keep it; a kept value that is no place does no harm", async () => {
    world();
    let view = openAt("/p/beds/sum");
    await userEvent.click(await screen.findByRole("button", { name: "Charts over time ›" }));
    await card();
    await screen.findAllByTestId("metric-chart");
    scroll(300);
    view = await reload(view);
    await card();
    await screen.findAllByTestId("metric-chart");
    expect(box().scrollTop).toBe(300);
    const all = JSON.parse(sessionStorage.getItem(KEY)!) as [string, { kept: Record<string, unknown> }][];
    const kept = all.find(([id]) => id.endsWith(" /p/beds/sum"))![1].kept;
    expect(kept["charts:use>(scroll)"]).toBe(300);
    kept["charts:use>(scroll)"] = "far";
    sessionStorage.setItem(KEY, JSON.stringify(all));
    view = await reload(view, "reload", true);
    await card();
    await screen.findAllByTestId("metric-chart");
    expect(box().scrollTop).toBe(0);
    await close();

    await userEvent.click(screen.getByRole("button", { name: /Recipe/ }));
    await within(await card()).findByText("recipe");
    scroll(90);
    view = await reload(view);
    await within(await card()).findByText("recipe");
    expect(box().scrollTop).toBe(90);

    await leave("/p/beds/queue");
    await userEvent.click(await screen.findByRole("button", { name: /Dig the north bed/ }));
    await within(await card()).findByText("dig");
    scroll(70);
    await reload(view);
    await within(await card()).findByText("dig");
    expect(box().scrollTop).toBe(70);
  });

  it("inside a list's card, Back to the page before is where that page was left; the page left is forgotten", async () => {
    world();
    let view = openAt("/p/beds/list");
    await userEvent.click(await screen.findByRole("button", { name: /Row 1/ }));
    await within(await card()).findByText("r1");
    scroll(240);
    await userEvent.click(within(screen.getByTestId("sheet")).getByRole("button", { name: /Its soil/ }));
    await within(await card()).findByText("soil");
    // The further page starts at its top; the row's page keeps its place meanwhile.
    expect(box().scrollTop).toBe(0);
    expect(keptAt("/p/beds/list")["card>1>(scroll)"]).toBe(240);
    scroll(130);
    expect(keptAt("/p/beds/list")["card>2>(scroll)"]).toBe(130);
    await userEvent.click(within(screen.getByTestId("sheet")).getByRole("button", { name: /Back to Row 1/ }));
    await within(await card()).findByText("r1");
    expect(box().scrollTop).toBe(240);
    expect(JSON.stringify(keptAt("/p/beds/list"))).not.toContain("card>2>");
    // Another page opened from there by hand starts at its top, not where the first one was left.
    await userEvent.click(within(screen.getByTestId("sheet")).getByRole("button", { name: /Its seed/ }));
    await within(await card()).findByText("seed");
    expect(box().scrollTop).toBe(0);
    scroll(50);

    // A reload on the further page opens it where it was, and Back to the row's page is still where that was left.
    view = await reload(view);
    await within(await card()).findByText("seed");
    expect(box().scrollTop).toBe(50);
    await userEvent.click(within(screen.getByTestId("sheet")).getByRole("button", { name: /Back to Row 1/ }));
    await within(await card()).findByText("r1");
    expect(box().scrollTop).toBe(240);
    // The person's own scroll there is kept in turn; a page left at its top is at its top again.
    fireEvent.wheel(window);
    scroll(0);
    await userEvent.click(within(screen.getByTestId("sheet")).getByRole("button", { name: /Its soil/ }));
    await within(await card()).findByText("soil");
    scroll(80);
    await userEvent.click(within(screen.getByTestId("sheet")).getByRole("button", { name: /Back to Row 1/ }));
    await within(await card()).findByText("r1");
    expect(box().scrollTop).toBe(0);

    // The card closed forgets all of it.
    await close();
    expect(JSON.stringify(keptAt("/p/beds/list"))).not.toContain("scroll");
    void view;
  });

  it("a charts card opened at a chart and scrolled back to its very top stays there; opened by hand it goes to the chart again", async () => {
    world();
    // The test page has no scrolling: bringing a chart into sight is counted, and moves the card as a browser would.
    const shown = vi.fn(function (this: Element) { if (this.getAttribute("data-metric")) scroll(300); });
    const before = Object.getOwnPropertyDescriptor(Element.prototype, "scrollIntoView");
    Object.defineProperty(Element.prototype, "scrollIntoView", { configurable: true, writable: true, value: shown });
    const settle = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });
    try {
      let view = openAt("/p/beds/sum");
      await userEvent.click(await screen.findByRole("button", { name: /^Feed: 2/ }));
      await card();
      await screen.findAllByTestId("metric-chart");
      await waitFor(() => expect(shown).toHaveBeenCalledTimes(1));
      expect(box().scrollTop).toBe(300);
      expect(keptAt("/p/beds/sum")["charts:use>(scroll)"]).toBe(300);
      // Back to the very top by hand: that is the place now.
      scroll(0);
      expect(keptAt("/p/beds/sum")["charts:use>(scroll)"]).toBe(0);
      view = await reload(view);
      await card();
      await screen.findAllByTestId("metric-chart");
      await settle();
      expect(shown).toHaveBeenCalledTimes(1);
      expect(box().scrollTop).toBe(0);
      // The chart it was opened at is still the one marked, and a second reload and Back are the same.
      expect(document.querySelector('[data-metric="feed"]')!.className).toContain("border-accent");
      view = await reload(view);
      await card();
      await screen.findAllByTestId("metric-chart");
      await leave("/p/beds/list");
      await screen.findByText("Row 0");
      await go(-1);
      await card();
      await screen.findAllByTestId("metric-chart");
      await settle();
      expect(shown).toHaveBeenCalledTimes(1);
      expect(box().scrollTop).toBe(0);
      expect(keptAt("/p/beds/sum")["charts:use>(scroll)"]).toBe(0);
      // Closed and pressed again: opened by hand, it goes to its chart as it always did.
      await close();
      await userEvent.click(screen.getByRole("button", { name: /^Feed: 2/ }));
      await card();
      await screen.findAllByTestId("metric-chart");
      await waitFor(() => expect(shown).toHaveBeenCalledTimes(2));
      expect(box().scrollTop).toBe(300);
      void view;
    } finally {
      if (before) Object.defineProperty(Element.prototype, "scrollIntoView", before);
      else delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    }
  });
});