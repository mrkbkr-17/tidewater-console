import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Call } from "@/components/blocks/ops-testkit";
import { arrange, LAYOUT_KEY } from "@/components/blocks/home-layout";
import { busyMs, cutSpans } from "@/components/blocks/timeline";

// Home's features in the frame: each tool's card, the 24-hour timeline, Customize Home and the agent page template with Peek. All data made up.

const iso = (hoursAgo: number) => new Date(Date.now() - hoursAgo * 3600_000).toISOString();
const LAMPS = {
  id: "lamps", name: "Lamps (made up)", version: "1.0.0", answering: true, section: { label: "Lamps" },
  home: { lead: "overview" },
  tabs: [{ key: "lamps", label: "Lamps", kind: "list", source: "/v1/pages/lamps" },
    { key: "overview", label: "Lamp overview", kind: "summary", source: "/v1/pages/overview" }],
  request_types: [], agents: [{ key: "lamp-check", label: "Lamp check" }], now_checks: [],
};
const FANS = {
  id: "fans", name: "Fans (made up)", version: "2.0.0", answering: true, section: { label: "Fans" },
  tabs: [{ key: "fans", label: "Fan overview", kind: "summary", source: "/v1/pages/fans" }],
  request_types: [], agents: [], now_checks: [],
};
const OVERVIEW = {
  contract: "v1", kind: "summary", title: "Lamp overview",
  cards: [{ label: "Lamps", value: 3 }],
  hero: { label: "Lamps on", value: 2, of: 3, tone: "attention", line: "1 of 3 lamps off.", series: [2, 3, 3, 2],
    tiles: [{ label: "Power used", value: 64, unit: "W", of: 70 }] },
  timeline: { title: "Lamps, last 24 hours", lanes: [
    { key: "hall", label: "Hall", ink: "accent", spans: [{ from: iso(7), to: iso(3), what: "On" }] },
    { key: "kitchen", label: "Kitchen", ink: "teal", spans: [{ from: iso(30), to: iso(22), what: "On" }] }],
    totals: [{ label: "Lamp hours", value: "6 h" }] },
  activity: [{ at: "2026-12-14T21:10:00Z", what: "Hall lamp switched off", tone: "attention" }],
};
const FANS_PAGE = { contract: "v1", kind: "summary", title: "Fan overview", cards: [{ label: "Fans spinning", value: 4 }],
  timeline: { lanes: [{ key: "attic", label: "Attic", spans: [{ from: iso(2), to: iso(1), what: "Spinning" }] }] } };
const AGENT_ROW = { plugin: "lamps", key: "lamp-check", label: "Lamp check", tone: "ok", line: "Every lamp answered.",
  last_run: "2026-12-15T03:00:00Z", next_run: null, tab: "lamps", page: "/v1/pages/agents/lamp-check", tabs: ["lamps"] };
const AGENT_PAGE = {
  contract: "v1", kind: "summary", title: "Lamp check", cards: [{ label: "Runs this week", value: 8 }],
  how: { steps: [{ title: "Wake up", line: "At 03:00." }, { title: "Ask each lamp" }], never: ["Switches a lamp on by itself."] },
  runs: [{ key: "now", title: "Started by hand", status: "Running", tone: "ok", running: true, peek: "/v1/pages/agents/lamp-check/runs/now" },
    { key: "nightly", title: "Nightly check", status: "Done", tone: "ok", at: "2026-12-15T03:00:00Z" }],
  activity: [{ at: "2026-12-15T03:00:00Z", what: "Nightly check: every lamp answered", tone: "ok" }],
};

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

function api(extra: Record<string, unknown> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [LAMPS, FANS], registered: [{ id: "lamps", name: "Lamps (made up)", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 2, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [AGENT_ROW] },
    "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/lamps/pages/overview": OVERVIEW,
    "/api/v1/plugins/fans/pages/fans": FANS_PAGE,
    "/api/v1/plugins/lamps/pages/agents/lamp-check": AGENT_PAGE,
    ...extra,
  });
}
const order = () => Array.from(document.querySelectorAll("[data-card]")).map((e) => e.getAttribute("data-card"));

describe("Home: a card for each tool", () => {
  it("what needs somebody stands first, and a tool that asked to lead Home has a card like the others, with its hero", async () => {
    api();
    openAt("/");
    const lead = await screen.findByLabelText("Lamps");
    expect(await within(lead).findByText("1 of 3 lamps off.")).toBeInTheDocument();
    expect(within(lead).getByText("2")).toBeInTheDocument();
    expect(within(lead).getByText("Power used")).toBeInTheDocument();
    expect(within(lead).getByRole("img", { name: "Lamps on trend" })).toBeInTheDocument();
    await screen.findByLabelText("Fans");
    expect(order()).toEqual(["needs", "week", "now", "numbers", "tool:lamps", "tool:fans", "timeline", "activity", "tools"]);
  });

  it("a Home somebody changed keeps its order; a large first card picked before is ignored", async () => {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ order: ["numbers", "lead", "tool:fans", "tool:lamps", "needs", "now", "tools"], hidden: ["activity"], size: { lead: "wide" }, lead: "fans" }));
    api();
    openAt("/");
    await screen.findByLabelText("Fans");
    expect(screen.queryByTestId("lead-card")).toBeNull();
    const drawn = order().filter((x) => ["numbers", "tool:fans", "tool:lamps", "needs", "now", "tools"].includes(x!));
    expect(drawn).toEqual(["numbers", "tool:fans", "tool:lamps", "needs", "now", "tools"]);
    expect(order()).not.toContain("activity");
  });
});

describe("Home: the 24-hour timeline", () => {
  it("joins every tool's lanes, cuts spans to the last 24 hours, hatches idle time and reads a tapped bar", async () => {
    api();
    openAt("/");
    const tl = await screen.findByRole("group", { name: "Last 24 hours" });
    expect(within(tl).getByTitle("Lamps · Hall")).toBeInTheDocument();
    expect(within(tl).getByTitle("Fans · Attic")).toBeInTheDocument();
    expect(within(tl).getByText("4 h")).toBeInTheDocument();         // Hall: 7 to 3 hours ago
    expect(within(tl).getByText("2 h")).toBeInTheDocument();         // Kitchen: only the part inside the window
    expect(within(tl).getByText("Lamps · Lamp hours")).toBeInTheDocument();
    await userEvent.click(within(tl).getByRole("button", { name: /Lamps · Hall: On/ }));
    expect(within(tl).getByRole("status")).toHaveTextContent("Lamps · Hall: On");
  });

  it("counts overlapping spans once", () => {
    const now = Date.parse("2026-12-15T12:00:00Z"), h = 3600_000;
    const lane = { key: "x", label: "X", spans: [
      { from: new Date(now - 5 * h).toISOString(), to: new Date(now - 2 * h).toISOString() },
      { from: new Date(now - 3 * h).toISOString(), to: new Date(now - 1 * h).toISOString() },
      { from: "not a time", to: new Date(now).toISOString() },
      { from: new Date(now - 30 * h).toISOString(), to: new Date(now - 26 * h).toISOString() }] };
    const cuts = cutSpans(lane, now - 24 * h, now);
    expect(cuts).toHaveLength(2);
    expect(busyMs(cuts)).toBe(4 * h);
  });
});

describe("Customize Home", () => {
  it("hides, moves and resizes; kept in this browser; Reset brings the default back", async () => {
    api();
    const view = openAt("/");
    await screen.findByLabelText("Fans");
    await userEvent.click(screen.getByRole("button", { name: "Customize" }));
    const sheet = await screen.findByTestId("sheet");
    await userEvent.click(within(sheet).getByRole("checkbox", { name: "Show Last 24 hours" }));
    await userEvent.click(within(sheet).getByRole("button", { name: "Move Needs you down" }));
    const size = within(sheet).getByRole("group", { name: "Size of Needs you" });
    await userEvent.click(within(size).getByRole("button", { name: "Wide" }));
    expect(within(sheet).queryByRole("radio")).toBeNull();   // no large first card to pick
    await userEvent.click(within(sheet).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(screen.queryByRole("group", { name: "Last 24 hours" })).toBeNull();
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY)!);
    expect(saved).toMatchObject({ hidden: ["timeline"], size: { needs: "wide" } });
    expect(saved.order.slice(0, 2)).toEqual(["week", "needs"]);
    expect(order().slice(0, 2)).toEqual(["week", "needs"]);

    view.unmount();
    openAt("/");                                                    // a new visit keeps it
    await waitFor(() => expect(order().slice(0, 2)).toEqual(["week", "needs"]));
    await userEvent.click(screen.getByRole("button", { name: "Customize" }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Reset" }));
    expect(localStorage.getItem(LAYOUT_KEY)).toBeNull();
    await waitFor(() => expect(order().slice(0, 3)).toEqual(["needs", "week", "now"]));
  });

  it("puts a card that is new since the layout was saved next to its default neighbour", () => {
    const cards = [{ id: "a", title: "A", size: "wide" as const }, { id: "b", title: "B", size: "half" as const }, { id: "c", title: "C", size: "half" as const }];
    const { shown, hidden } = arrange(cards, { order: ["c", "a"], hidden: ["c"], size: { a: "half" } });
    expect(shown.map((c) => [c.id, c.size])).toEqual([["a", "half"], ["b", "half"]]);
    expect(hidden.map((c) => c.id)).toEqual(["c"]);
  });
});

describe("The agent page template with Peek", () => {
  it("shows Summary, its own tabs, How it works and Activity, from the menu row", async () => {
    api();
    openAt("/");
    await userEvent.click(await screen.findByRole("link", { name: /Lamp check/ }));
    expect(await screen.findByRole("heading", { name: "Lamp check", level: 1 })).toBeInTheDocument();
    expect(await screen.findByText("Runs this week")).toBeInTheDocument();
    expect(screen.getByText("Every lamp answered.")).toBeInTheDocument();
    expect(within(screen.getByRole("tablist")).getByRole("link", { name: "Lamps" })).toHaveAttribute("href", "/app/p/lamps/lamps");
    await userEvent.click(screen.getByRole("tab", { name: "How it works" }));
    const steps = await screen.findByRole("list", { name: "How it works" });
    expect(within(steps).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByText("Switches a lamp on by itself.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(await screen.findByText("Nightly check: every lamp answered")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Runs" })).toHaveTextContent("Nightly check");
  });

  it("Peek reads a running run every 2 seconds and stops when it ends", async () => {
    let reads = 0;
    const calls = api({ "/api/v1/plugins/lamps/pages/agents/lamp-check/runs/now": () => {
      reads += 1;
      return { body: { contract: "v1", kind: "detail", title: "Started by hand", status: reads < 3 ? "Running" : "Done", tone: "ok",
        running: reads < 3, log: Array.from({ length: reads }, (_, i) => ({ text: `step ${i + 1}` })) } };
    } });
    openAt("/agents/lamps/lamp-check");
    await userEvent.click(await screen.findByRole("button", { name: "Peek at Lamp check, running now" }));
    const sheet = await screen.findByTestId("sheet");
    expect(await within(sheet).findByText("step 1")).toBeInTheDocument();
    expect(within(sheet).getByText(/read again every 2 seconds/)).toBeInTheDocument();
    await within(sheet).findByText("step 3", {}, { timeout: 6000 });
    expect(within(sheet).getByText(/Finished/)).toBeInTheDocument();
    await act(() => new Promise((r) => setTimeout(r, 2500)));
    expect(calls.filter((c) => c.url.endsWith("/runs/now"))).toHaveLength(3);
    expect(calls.every((c) => c.method === "GET")).toBe(true);    // Peek only reads
  }, 15000);

  it("an agent without a page of its own still gets the template from its row", async () => {
    mockApi({
      "/api/v1/plugins": { plugins: [LAMPS], registered: [], folder: null },
      "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
      "/api/v1/plugins/agents": { rows: [{ ...AGENT_ROW, page: undefined, tone: "broken", line: "Did not run." }] },
    });
    openAt("/agents/lamps/lamp-check");
    expect(await screen.findByText("Did not run.")).toBeInTheDocument();
    expect(screen.getByText(/sends no page of its own/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Peek/ })).toBeNull();
  });
});
