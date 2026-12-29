import { act, cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// Every card of a page, not only the page: while its own read is out it says so, then that
// it is slow; when the read fails it says why, keeps the reason while it asks again, and Try again brings it back.

const KILN = { id: "kiln", name: "Kiln (made up)", version: "1.0.0", answering: true, section: { label: "Kiln" }, request_types: [],
  tabs: [{ key: "heat", label: "Heat", kind: "summary", source: "/v1/pages/heat" }, { key: "pots", label: "Pots", kind: "list", source: "/v1/pages/pots", find: true }], agents: [] };
const LIST = "/api/v1/plugins", NEEDS = LIST + "/needs", NOW = LIST + "/now", AGENTS = LIST + "/agents", CATALOG = "/api/v1/catalog";
const HEAT = LIST + "/kiln/pages/heat", POTS = LIST + "/kiln/pages/pots";
const ANSWERS: Record<string, Answer> = {
  [LIST]: { plugins: [KILN], registered: [{ id: "kiln", name: "Kiln (made up)", state: "ok", tabs: 2, reasons: [] }], folder: "/x" },
  [NEEDS]: { items: [], total: 0, not_answering: [] },
  [NOW]: { lines: [{ plugin: "kiln", label: "Kiln", line: "Firing at 900", tone: "ok", numbers: [] }] },
  [AGENTS]: { rows: [{ plugin: "kiln", key: "firing", label: "Firing", tone: "ok", line: "Fired.", last_run: null, next_run: null, tab: "heat" }] },
  [CATALOG]: { tools: [{ id: "loom", name: "Loom (made up)", what: "Weaves.", state: "coming", steps: [] }], source: "published" },
  [HEAT]: { kind: "summary", title: "Heat", cards: [{ label: "Degrees", value: 900 }] },
  [POTS]: { kind: "list", title: "Pots", rows: [{ key: "a", title: "Blue pot" }] },
  "/api/v1/updates": { check: "daily", channel: "stable", console: "0.2.0", checked_at: 1, reached: true },
};
const WHY = "The kiln door is stuck.";
type State = "ok" | "fails" | "hangs";

/** The made-up console with one address that can fail or never answer. */
function one(address: string, first: State, more: Record<string, Answer> = {}) {
  const at = { state: first, reads: 0 };
  mockApi({ ...ANSWERS, ...more });
  const well = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (url !== address) return well(url, init);
    at.reads += 1;
    if (at.state === "hangs") return new Promise<Response>(() => {});
    if (at.state === "fails") return Promise.resolve(new Response(JSON.stringify({ error: WHY }), { status: 502 }));
    return well(url, init);
  }));
  return at;
}
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const main = () => within(screen.getByRole("main"));

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); window.history.pushState({}, "", "/app/"); });

// The page, the card's own read, the name on its button, what it says at first and once read.
const CARDS: [string, string, string, string | RegExp, string | RegExp][] = [
  ["/", NOW, "Now", "Loading what's running…", "Firing at 900"],
  ["/", NEEDS, "Needs you", "Loading…", "All clear."],
  ["/", HEAT, "Kiln", "Loading its numbers…", "Degrees"],
  ["/", CATALOG, "Tools you can add", "Loading the list of tools…", /Loom/],
  ["/services", CATALOG, "Tools you can add", "Loading the list of tools…", /Loom/],
  ["/services", AGENTS, "Agents", "Loading the agents…", "Fired."],
];

describe("a card whose own read", () => {
  it.each(CARDS)("%s %s never answers: loading, then slow, and the rest of the page is there", async (path, api, _name, first) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    one(api, "hangs");
    openAt(path);
    expect((await main().findAllByText(first)).length).toBeGreaterThan(0);
    await tick(5_100);
    expect(main().getAllByText(/^Still waiting for |^It is slow to answer/)).toHaveLength(1);
    expect(main().getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it.each(CARDS)("%s %s fails: why, kept while it asks again, and Try again brings it back", async (path, api, name, first) => {
    const at = one(api, "fails");
    openAt(path);
    const again = await main().findByRole("button", { name: `Try again (${name})` });
    const card = again.closest<HTMLElement>("[data-testid=card-failed]")!;
    expect(card).toHaveTextContent(WHY);
    at.state = "hangs";
    await userEvent.click(again);
    expect(await main().findByRole("button", { name: `Asking again… (${name})` })).toHaveAttribute("aria-disabled", "true");
    expect(main().getAllByText(new RegExp(WHY)).length).toBeGreaterThan(0);
    expect(main().queryByText(first)).toBeNull();
  });

  it.each(CARDS)("%s %s fails once: Try again shows the card", async (path, api, name, _first, read) => {
    const at = one(api, "fails");
    openAt(path);
    const again = await main().findByRole("button", { name: `Try again (${name})` });
    at.state = "ok";
    await userEvent.click(again);
    expect((await main().findAllByText(read)).length).toBeGreaterThan(0);
    await waitFor(() => expect(main().queryByText(new RegExp(WHY))).toBeNull());
  });
});

it("Now read again by itself every 30 seconds keeps its reason, and never says 0 tools when the list was not read", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const at = one(NOW, "fails");
  openAt("/");
  expect(await main().findByText(/What the tools are doing could not be read just now/)).toHaveTextContent(WHY);
  at.state = "hangs";
  const before = at.reads;
  await tick(31_000);
  await waitFor(() => expect(at.reads).toBeGreaterThan(before));
  expect(main().getByText(/What the tools are doing could not be read just now/)).toHaveTextContent(WHY);
  expect(main().queryByText("Loading what's running…")).toBeNull();
});

it("the tool list not read: Now says so instead of 0 plugged in, and Home's note has Try again", async () => {
  const at = one(LIST, "fails");
  openAt("/");
  const again = await main().findByRole("button", { name: "Try again (the tools)" });
  expect(within(main().getByRole("region", { name: "Now" })).getByRole("link", { name: /^Tools/ })).toHaveTextContent("Could not be read");
  expect(main().queryByText(/plugged in$/)).toBeNull();
  at.state = "ok";
  await userEvent.click(again);
  expect(await main().findByText("Degrees")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Try again (the tools)" })).toBeNull();
});

it("the search box names a list that could not be read, and Try again finds its rows", async () => {
  const at = one(POTS, "fails");
  openAt("/services");
  await main().findByRole("heading", { level: 1 });
  await screen.findAllByRole("link", { name: /Kiln/ });
  await userEvent.keyboard("{Control>}k{/Control}");
  const box = within(await screen.findByRole("dialog"));
  const again = await box.findByRole("button", { name: "Try again (the lists not read)" });
  expect(box.getByText(/Pots \(Kiln\) could not be read; its rows are not searched/)).toBeInTheDocument();
  at.state = "ok";
  await userEvent.click(again);
  await userEvent.type(box.getByRole("combobox"), "blue");
  expect(await box.findByRole("option", { name: /Blue pot/ })).toBeInTheDocument();
  expect(box.queryByText(/could not be read/)).toBeNull();
});

it("the search box says when a list is slow", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  one(POTS, "hangs");
  openAt("/services");
  await screen.findAllByRole("link", { name: /Kiln/ });
  await userEvent.setup({ advanceTimers: vi.advanceTimersByTime }).keyboard("{Control>}k{/Control}");
  const box = within(await screen.findByRole("dialog"));
  expect(await box.findByText(/Reading the lists…/)).toBeInTheDocument();
  await tick(5_100);
  expect(box.getByText(/Still reading the lists\. A tool is slow to answer/)).toBeInTheDocument();
});

const FLOW = LIST + "/kiln/pages/heat/charts";
const BOARD = { kind: "summary", title: "Heat", board: [{ panels: [{ kind: "kpis", key: "k", title: "Health", charts: "/v1/pages/heat/charts", items: [{ key: "t", label: "Degrees", value: 900 }] }] }] };
const chartsDoc = (range: string) => ({ kind: "charts", title: "Heat over time", ranges: ["24h", "7d"], range, events: [],
  metrics: [{ key: "t", label: "Degrees", points: [[Date.now() - 7200e3, 1], [Date.now() - 3600e3, 2]] }] });

it("charts over time: a range that fails keeps the last charts, says why while it asks again, and Try again draws it", async () => {
  mockApi({ ...ANSWERS, [HEAT]: BOARD, [FLOW]: chartsDoc("24h") });
  const well = globalThis.fetch;
  let week: State = "fails";
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    if (!url.includes("range=7d")) return well(url, init);
    if (week === "hangs") return new Promise<Response>(() => {});
    return Promise.resolve(new Response(JSON.stringify(week === "ok" ? chartsDoc("7d") : { error: WHY }), { status: week === "ok" ? 200 : 502 }));
  }));
  openAt("/p/kiln/heat");
  await userEvent.click(await main().findByRole("button", { name: "Charts over time ›" }));
  const view = within(await screen.findByTestId("charts-view"));
  await view.findByTestId("metric-chart");
  await userEvent.click(view.getByRole("button", { name: "7d" }));
  const again = await view.findByRole("button", { name: "Try again" });
  expect(view.getByTestId("metric-chart")).toBeInTheDocument();
  week = "hangs";
  await userEvent.click(again);
  expect(await view.findByRole("button", { name: "Asking again…" })).toHaveAttribute("aria-disabled", "true");
  expect(view.getByRole("alert")).toHaveTextContent(WHY);
  cleanup();
  week = "fails";
  openAt("/p/kiln/heat");
  await userEvent.click(await main().findByRole("button", { name: "Charts over time ›" }));
  const second = within(await screen.findByTestId("charts-view"));
  await userEvent.click(await second.findByRole("button", { name: "7d" }));
  const retry = await second.findByRole("button", { name: "Try again" });
  week = "ok";
  await userEvent.click(retry);
  await waitFor(() => expect(second.queryByRole("alert")).toBeNull());
  expect(second.getByTestId("metric-chart")).toBeInTheDocument();
});
