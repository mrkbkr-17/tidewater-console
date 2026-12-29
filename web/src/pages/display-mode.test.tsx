import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// Display mode (contract section 4, "Display mode"), with a made-up queue tool.
const TOOL = {
  id: "queue", name: "Queue (made up)", version: "1.0.0", answering: true, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "queue", label: "Work queue", kind: "summary", source: "/v1/pages/queue" }, { key: "wall", label: "Wall", kind: "summary", source: "/v1/pages/wall" },
    { key: "jobs", label: "Jobs", kind: "list", source: "/v1/pages/jobs" }, { key: "plain", label: "Plain", kind: "summary", source: "/v1/pages/plain" }],
};
const QUEUE = {
  contract: "v1", kind: "summary", title: "Work queue", layout: "column", headline: { text: "Nothing waits for you", tone: "ok" },
  meters: [{ key: "alpha", label: "Alpha", value: 1, of: 4, ink: "accent" }],
  lists: [{ key: "running", title: "Running now", style: "bars", rows: [{ key: "a", title: "Paint the fence" }] }],
  actions: [{ key: "add", label: "Add a job", form: "/v1/forms/job" }],
};
const P = "/api/v1/plugins/queue/pages/";
const api = (extra: Record<string, unknown> = {}) => mockApi({
  "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
  [P + "queue"]: QUEUE, [P + "wall"]: { ...QUEUE, title: "Wall", layout: "display" },
  [P + "jobs"]: { contract: "v1", kind: "list", title: "Jobs", layout: "display", rows: [{ key: "a", title: "Paint the fence" }] },
  [P + "plain"]: { contract: "v1", kind: "summary", title: "Plain", cards: [{ label: "Jobs", value: 3 }] }, ...extra,
});
const menu = () => screen.queryByRole("navigation", { name: "Main" });

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true, now: new Date(2026, 11, 19, 9, 5, 0) }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("display mode", () => {
  it('a page with layout "display" has no menu or top bar, and a big clock and date that keep time', async () => {
    api();
    openAt("/p/queue/wall");
    const clock = await screen.findByTestId("display-clock");
    expect(clock).toHaveTextContent("09:05");
    expect(clock).toHaveTextContent("Saturday, December 19");
    expect(clock).toHaveTextContent(new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(new Date(2026, 11, 19, 9, 5, 0)).find((p) => p.type === "timeZoneName")!.value);
    expect(menu()).toBeNull();
    expect(screen.queryByRole("button", { name: /Search or jump to/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Wall", level: 1 })).toBeInTheDocument();
    expect(screen.getByTestId("queue-parts")).toHaveAttribute("data-layout", "display");
    expect(screen.queryByRole("button", { name: "Add a job" })).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(clock).toHaveTextContent("09:06");
  });

  it("is read again every 30 seconds, and an ordinary page is not", async () => {
    const calls = api();
    const reads = (key: string) => calls.filter((c) => c.url === P + key).length;
    const { unmount } = openAt("/p/queue/wall");
    await screen.findByTestId("display-page");
    const first = reads("wall");
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(reads("wall")).toBe(first + 1);
    unmount();
    openAt("/p/queue/queue");
    await screen.findByTestId("queue-parts");
    const before = reads("queue");
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(reads("queue")).toBe(before);
  });

  it("a failed read keeps what was last shown and says so", async () => {
    let down = false;
    api({ [P + "wall"]: () => (down ? { status: 502, body: { error: "Queue did not answer." } } : { body: { ...QUEUE, layout: "display" } }) });
    openAt("/p/queue/wall");
    await screen.findByTestId("display-page");
    down = true;
    await act(() => vi.advanceTimersByTimeAsync(31_000));
    expect(await screen.findByTestId("tool-failed")).toBeInTheDocument();
    expect(screen.getByText("Paint the fence")).toBeInTheDocument();
    expect(menu()).toBeNull();
  });

  it("the Work queue's address with ?display=1 opens it that way, and Leave brings the menu and the page back", async () => {
    api();
    openAt("/p/queue/queue?display=1");
    const page = await screen.findByTestId("display-page");
    expect(menu()).toBeNull();
    await userEvent.click(within(page).getByRole("button", { name: "Leave tablet view" }));
    await waitFor(() => expect(menu()).not.toBeNull());
    expect(window.location.search).toBe("");
    expect(screen.getByTestId("queue-parts")).toHaveAttribute("data-layout", "column");
  });

  it('a Work queue page has no "Open as tablet" button, and keeps its own buttons (removed for the release, 2026-12-23)', async () => {
    api();
    openAt("/p/queue/queue");
    expect(await screen.findByRole("button", { name: "Add a job" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /as tablet/i })).toBeNull();
    expect(menu()).not.toBeNull();
  });

  it("leaving a page that always asks for it goes Home", async () => {
    api();
    openAt("/p/queue/wall");
    await userEvent.click(await screen.findByRole("button", { name: "Leave tablet view" }));
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
    expect(menu()).not.toBeNull();
  });

  it("fills the screen where the browser can, and ends it on leaving", async () => {
    const request = vi.fn(async () => {}), exit = vi.fn(async () => {});
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, value: null, writable: true });
    document.documentElement.requestFullscreen = request;
    document.exitFullscreen = exit;
    try {
      api();
      openAt("/p/queue/queue?display=1");
      await userEvent.click(await screen.findByRole("button", { name: "Full screen" }));
      expect(request).toHaveBeenCalledTimes(1);
      Object.assign(document, { fullscreenElement: document.documentElement });
      act(() => { document.dispatchEvent(new Event("fullscreenchange")); });
      expect(screen.queryByRole("button", { name: "Full screen" })).toBeNull();
      await userEvent.click(screen.getByRole("button", { name: "Leave tablet view" }));
      await waitFor(() => expect(exit).toHaveBeenCalledTimes(1));
    } finally {
      for (const k of ["fullscreenEnabled", "fullscreenElement", "exitFullscreen"]) Reflect.deleteProperty(document, k);
      Reflect.deleteProperty(document.documentElement, "requestFullscreen");
    }
  });

  describe("keeps the screen on", () => {
    const sight = (state: string) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
      act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    };
    const stand = (refuse = false) => {
      const made: { released: boolean; release: ReturnType<typeof vi.fn>; end: () => void }[] = [];
      const request = vi.fn(async (_type: string) => {
        if (refuse) throw new DOMException("no", "NotAllowedError");
        let then = () => {};
        const lock = {
          released: false,
          release: vi.fn(async () => { lock.end(); }),
          addEventListener: (_: string, f: () => void) => { then = f; },
          end: () => { if (!lock.released) { lock.released = true; then(); } },
        };
        made.push(lock);
        return lock;
      });
      Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request } });
      return { request, made };
    };
    afterEach(() => { Reflect.deleteProperty(navigator, "wakeLock"); Reflect.deleteProperty(document, "visibilityState"); });

    it("while the page is open, and lets it go on leaving", async () => {
      const { request, made } = stand();
      api();
      openAt("/p/queue/queue?display=1");
      await screen.findByTestId("display-page");
      await waitFor(() => expect(made).toHaveLength(1));
      expect(request).toHaveBeenCalledWith("screen");
      await userEvent.click(screen.getByRole("button", { name: "Leave tablet view" }));
      await waitFor(() => expect(made[0].release).toHaveBeenCalledTimes(1));
      sight("visible");
      expect(request).toHaveBeenCalledTimes(1);
    });

    it("again when the page comes back in sight, since the browser lets go when it is out of sight", async () => {
      const { request, made } = stand();
      api();
      openAt("/p/queue/wall");
      await screen.findByTestId("display-page");
      await waitFor(() => expect(made).toHaveLength(1));
      sight("visible");
      expect(request).toHaveBeenCalledTimes(1);
      sight("hidden");
      made[0].end();
      expect(request).toHaveBeenCalledTimes(1);
      sight("visible");
      await waitFor(() => expect(made).toHaveLength(2));
      expect(made[1].released).toBe(false);
    });

    it("an ordinary page does not ask, and a browser that refuses or has no such thing changes nothing", async () => {
      const { request } = stand(true);
      api();
      const first = openAt("/p/queue/queue");
      await screen.findByTestId("queue-parts");
      expect(request).not.toHaveBeenCalled();
      first.unmount();
      const second = openAt("/p/queue/wall");
      expect(await screen.findByTestId("display-clock")).toBeInTheDocument();
      await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
      expect(screen.getByText("Paint the fence")).toBeInTheDocument();
      second.unmount();
      Reflect.deleteProperty(navigator, "wakeLock");
      openAt("/p/queue/wall");
      expect(await screen.findByTestId("display-clock")).toBeInTheDocument();
    });
  });

  it("only a summary page can ask, and no page offers a button for it", async () => {
    api();
    const { unmount } = openAt("/p/queue/jobs?display=1");
    expect(await screen.findByText("Paint the fence")).toBeInTheDocument();
    expect(menu()).not.toBeNull();
    unmount();
    openAt("/p/queue/plain");
    expect(await screen.findByRole("heading", { name: "Plain", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /as tablet/i })).toBeNull();
  });
});
