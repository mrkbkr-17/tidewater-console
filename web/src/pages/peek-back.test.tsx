import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Call } from "@/components/blocks/ops-testkit";

// An agent's Peek card across Back, Forward and a reload: open again while its run is still going, and not once the run
// has ended. card-back.test.tsx has the cards of a tool's page. One made-up tool: Kiln.

const KEY = "tidewater.places";

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

const TOOL = { id: "kiln", name: "Kiln", version: "1.0.0", answering: true, section: { label: "Kiln" },
  tabs: [{ key: "pots", label: "Pots", kind: "list", source: "/v1/pages/pots" }],
  request_types: [], agents: [{ key: "firing", label: "Firing" }], now_checks: [] };
const ROW = { plugin: "kiln", key: "firing", label: "Firing", tone: "ok", line: "Warm.", last_run: null, next_run: null, page: "/v1/pages/agents/firing" };
const RUNS = [
  { key: "today", title: "Today's firing", status: "Running", tone: "ok", running: true, peek: "/v1/pages/runs/today" },
  { key: "night", title: "Night firing", status: "Done", tone: "ok", peek: "/v1/pages/runs/night" }];
let runs: unknown[];
beforeEach(() => { runs = RUNS; });
function world(): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [ROW] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/kiln/pages/pots": { contract: "v1", kind: "list", title: "Pots", empty: "None.", rows: [{ key: "a", title: "Blue pot" }] },
    "/api/v1/plugins/kiln/pages/agents/firing": () => ({ body: { contract: "v1", kind: "summary", title: "Firing", runs } }),
    "/api/v1/plugins/kiln/pages/runs/today": { contract: "v1", kind: "detail", title: "Today's firing", status: "Running", tone: "ok", running: true, log: [{ text: "Heating up" }] },
    "/api/v1/plugins/kiln/pages/runs/night": { contract: "v1", kind: "detail", title: "Night firing", status: "Done", tone: "ok", running: false, log: [{ text: "Cooled down" }] } });
}
const go = (by: number) => act(async () => { window.history.go(by); await new Promise((r) => setTimeout(r, 30)); });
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
const drawn = () => screen.findByRole("heading", { name: "Firing", level: 1 });
const peekButton = () => screen.findByRole("button", { name: "Peek at Firing, running now" });
const peeks = (calls: Call[]) => calls.filter((c) => c.url.includes("/pages/runs/")).map((c) => c.url.split("/").pop());
const kept = () => {
  window.dispatchEvent(new Event("pagehide"));
  return sessionStorage.getItem(KEY) ?? "";
};

describe("an agent's Peek card", () => {
  it("is open again after a reload, Back and Forward while the run is still going, and reads the run again", async () => {
    const calls = world();
    const view = openAt("/agents/kiln/firing");
    await userEvent.click(await peekButton());
    expect(await within(await card()).findByText("Heating up")).toBeInTheDocument();
    calls.length = 0;
    await reload(view);
    const again = await card();
    expect(within(again).getByText("Peek · Today's firing")).toBeInTheDocument();
    expect(await within(again).findByText("Heating up")).toBeInTheDocument();
    expect(within(again).getByText(/read again every 2 seconds/)).toBeInTheDocument();
    expect(peeks(calls)).toEqual(["today"]);
    expect(calls.every((c) => c.method === "GET")).toBe(true);

    await leave("/p/kiln/pots");
    await screen.findByText("Blue pot");
    await noCard();
    await go(-1);
    expect(await within(await card()).findByText("Heating up")).toBeInTheDocument();
    await go(1);
    await screen.findByText("Blue pot");
    await noCard();
    await go(-1);
    expect(await within(await card()).findByText("Heating up")).toBeInTheDocument();
  });

  it("is not opened again once the run has ended, nor later when a run of that name is going again", async () => {
    const calls = world();
    let view = openAt("/agents/kiln/firing");
    await userEvent.click(await peekButton());
    await card();
    runs = [{ ...RUNS[0], status: "Done", running: false }, RUNS[1]];
    calls.length = 0;
    view = await reload(view);
    await drawn();
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/pages/agents/firing"))).toBe(true));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    await noCard();
    expect(peeks(calls)).toEqual([]);
    expect(kept()).not.toContain("peek");
    runs = RUNS;
    await reload(view, "reload", true);
    await peekButton();
    await noCard();
  });

  it("closed, it stays closed; a finished run peeked at by hand is not opened again; the menu's visit has none", async () => {
    world();
    let view = openAt("/agents/kiln/firing");
    await userEvent.click(await peekButton());
    await card();
    await close();
    expect(kept()).not.toContain("peek");
    view = await reload(view, "reload", true);
    await peekButton();
    await noCard();

    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    await userEvent.click(await screen.findByRole("button", { name: "Peek at Night firing" }));
    expect(await within(await card()).findByText("Cooled down")).toBeInTheDocument();
    view = await reload(view);
    await screen.findByRole("button", { name: "Peek at Night firing" });
    await act(() => new Promise((r) => setTimeout(r, 50)));
    await noCard();

    // The running one, opened from its row on Activity, comes back there; the same page from the menu has no card.
    await userEvent.click(screen.getByRole("button", { name: "Peek at Today's firing, running now" }));
    await card();
    view = await reload(view);
    expect(await within(await card()).findByText("Heating up")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Activity", hidden: true })).toHaveAttribute("aria-selected", "true");
    await leave("/p/kiln/pots");
    await screen.findByText("Blue pot");
    await userEvent.click(screen.getAllByRole("link", { name: /Firing/ })[0]);
    await peekButton();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    await noCard();
    void view;
  });

  it("an address opened anew has no card, and what is kept that cannot be used does no harm", async () => {
    world();
    let view = openAt("/agents/kiln/firing");
    await userEvent.click(await peekButton());
    await card();
    view = await reload(view, "navigate");
    await peekButton();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    await noCard();
    await userEvent.click(await peekButton());
    await card();
    for (const odd of [7, "gone", { key: "today" }]) {
      window.dispatchEvent(new Event("pagehide"));
      const all = JSON.parse(sessionStorage.getItem(KEY)!) as [string, { kept: Record<string, unknown> }][];
      const mine = all.find(([id]) => id.endsWith(" /agents/kiln/firing"))![1];
      mine.kept = { peek: odd };
      sessionStorage.setItem(KEY, JSON.stringify(all));
      view = await reload(view, "reload", true);
      await peekButton();
      await act(() => new Promise((r) => setTimeout(r, 50)));
      await noCard();
    }
  });
});