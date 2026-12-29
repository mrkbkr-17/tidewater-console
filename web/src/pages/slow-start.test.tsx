import { act, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { notHere } from "@/components/blocks/not-here";

// Tools that start slowly, restart or vanish: what each page says meanwhile,
// and that it goes on by itself.

const KILN = { id: "kiln", name: "Kiln (made up)", version: "1.0.0", answering: true, section: { label: "Kiln" }, request_types: [], settings: true,
  tabs: [{ key: "heat", label: "Heat", kind: "summary", source: "/v1/pages/heat" }], agents: [{ key: "firing", label: "Firing" }] };
const reg = (state: string) => ({ id: "kiln", name: "kiln", state, reasons: state === "ok" ? [] : ["has not answered yet; it may still be starting"],
  version: null, address: "http://127.0.0.1:1", tabs: 0, checked_at: null });
const STARTING = { plugins: [], waiting: 1, registered: [reg("starting")], folder: "/made/up" };
const UP = { plugins: [KILN], waiting: 0, registered: [reg("ok")], folder: "/made/up" };
const ROW = { plugin: "kiln", key: "firing", label: "Firing", tone: "ok", line: "Fired.", last_run: null, next_run: null, tab: "heat" };
const HEAT = { contract: "v1", kind: "summary", title: "Heat", cards: [{ label: "Degrees", value: 1180 }] };
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** A console whose answers a test changes as it goes. */
function world(list: unknown, extra: Record<string, Answer> = {}) {
  const w = { list, rows: [] as unknown[], page: { status: 200, body: HEAT as unknown }, settings: { status: 404, body: { error: "gone" } as unknown } };
  const calls = mockApi({
    "/api/v1/plugins": () => ({ body: w.list }),
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": () => ({ body: { rows: w.rows } }),
    "/api/v1/plugins/kiln/pages/heat": () => w.page,
    "/api/v1/plugins/kiln/settings": () => w.settings,
    "/api/v1/catalog": { tools: [] }, ...extra,
  });
  return Object.assign(w, { calls });
}
const menu = () => screen.getByRole("navigation", { name: "Main" });
const later = () => vi.useFakeTimers({ shouldAdvanceTime: true });

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

describe("A tool that has not answered yet", () => {
  it("its page says so, not that it was removed, and opens by itself", async () => {
    later();
    const w = world(STARTING);
    openAt("/p/kiln/heat");
    expect(await screen.findByTestId("tool-waiting")).toHaveTextContent("kiln has not answered yet");
    expect(screen.queryByText(/may have been removed/)).toBeNull();
    expect(screen.queryByText(/^Loading/)).toBeNull();
    w.list = UP;
    await tick(10_500);
    expect(await screen.findByText("1,180")).toBeInTheDocument();
    expect(screen.queryByTestId("tool-waiting")).toBeNull();
  });

  it("its agent's page opens by itself, and never says 'not reported' on the way", async () => {
    later();
    const w = world(STARTING);
    openAt("/agents/kiln/firing");
    expect(await screen.findByTestId("tool-waiting")).toHaveTextContent("kiln has not answered yet");
    const said: string[] = [];
    const eye = new MutationObserver(() => said.push(screen.getByRole("main").textContent || ""));
    eye.observe(document.body, { childList: true, subtree: true, characterData: true });
    w.list = UP; w.rows = [ROW];
    await tick(10_500);
    expect(await within(screen.getByRole("main")).findByText("Fired.")).toBeInTheDocument();
    eye.disconnect();
    expect(said.filter((s) => /not reported/.test(s))).toEqual([]);
  });

  it("its settings page waits too, then opens by itself", async () => {
    later();
    const w = world(STARTING);
    openAt("/settings/tools/kiln");
    expect(await screen.findByTestId("tool-waiting")).toHaveTextContent("kiln has not answered yet");
    w.list = UP;
    w.settings = { status: 200, body: { plugin: { id: "kiln", name: "Kiln", label: "Kiln" }, sections: [], values: {}, base: null, waiting: {}, status: [],
      problem: null, answering: true } };
    await tick(16_000);
    expect(await screen.findByText("Kiln settings")).toBeInTheDocument();
  });

  it("Home names it and does not say that no tool is plugged in", async () => {
    world(STARTING);
    openAt("/");
    expect(await screen.findByTestId("tools-waiting")).toHaveTextContent("No answer yet from kiln. It may still be starting; it joins the menu by itself.");
    expect(await screen.findByText("No tool has answered yet.")).toBeInTheDocument();
    expect(screen.queryByText(/No tool is plugged in yet/)).toBeNull();
  });

  it("Services shows it as Starting", async () => {
    world(STARTING);
    openAt("/services");
    expect(await screen.findByText("1 starting")).toBeInTheDocument();
    expect(screen.getByText("Starting")).toBeInTheDocument();
    expect(screen.getByText("no answer yet")).toBeInTheDocument();
  });

  it("a reader is told that a tool is waited for, not which", async () => {
    world({ plugins: [], waiting: 1 }, { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"] } });
    openAt("/p/kiln/heat");
    expect(await screen.findByTestId("tool-waiting")).toHaveTextContent("A tool has not answered yet");
    expect(screen.getByRole("main")).not.toHaveTextContent("kiln");
  });

  it("another address that is not a tool stays 'Not here' for the team", () => {
    expect(notHere(STARTING as never, "loom")).toMatchObject({ waiting: false, title: "Not here" });
    expect(notHere(undefined, "loom").waiting).toBe(false);
    // Known from before and not answering: it has its pages, so it is not waited for.
    expect(notHere({ ...UP, registered: [reg("down")] } as never, "kiln").waiting).toBe(false);
  });
});

describe("A tool that restarts or vanishes", () => {
  it("a page that could not be read comes back without Try again", async () => {
    later();
    const w = world(UP);
    w.page = { status: 502, body: { error: "Kiln (made up): it did not answer" } };
    openAt("/p/kiln/heat");
    expect(await screen.findByRole("alert")).toHaveTextContent("it did not answer");
    w.page = { status: 200, body: HEAT };
    await tick(15_500);
    expect(await screen.findByText("1,180")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId("tool-failed")).toBeNull());
  });

  it("a page whose tool was removed says so at once, and it leaves the menu", async () => {
    // It is removed the moment its page is asked for: the page's own look at the list then finds it gone, however fast the test runs.
    let there = false;
    const w = world(UP, { "/api/v1/plugins/kiln/pages/heat": () => {
      there = !!within(menu()).queryByRole("link", { name: "Kiln" });
      w.list = { plugins: [], waiting: 0, registered: [], folder: "/made/up" };
      return { status: 404, body: { error: "This tool is not plugged in just now." } };
    } });
    openAt("/p/kiln/heat");
    await waitFor(() => expect(there).toBe(true));
    expect(await screen.findByText(/it may have been removed/)).toBeInTheDocument();
    expect(within(menu()).queryByRole("link", { name: "Kiln" })).toBeNull();
  });

  it("Needs you, Now and the agents are read again when a tool comes", async () => {
    later();
    const w = world(STARTING);
    openAt("/");
    await screen.findByTestId("tools-waiting");
    const reads = () => ["needs", "now", "agents"].map((k) => w.calls.filter((c) => c.url === "/api/v1/plugins/" + k).length);
    const before = reads();
    w.list = UP;
    await tick(10_500);
    await waitFor(() => reads().forEach((n, i) => expect(n).toBeGreaterThan(before[i])));
  });
});
