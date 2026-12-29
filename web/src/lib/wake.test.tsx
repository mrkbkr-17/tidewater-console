import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { Time } from "@/components/ui/time";
import { CHANGE_SECONDS_AWAKE, getJson, postJson, SLOW_CHANGE, UNREACHABLE, WAKING_MS, whoIsIn } from "./api";
import { getTogether } from "./together";
import { AWAY, BEAT, onWake, watchWakes } from "./wake";

// A tab that comes back from a sleep. A sleep here: the clock is hours on and no timer has run.

const HOURS = 8 * 3_600_000;
const T0 = Date.parse("2026-12-21T21:00:00Z");
let stop = () => {};
let hidden = false;
const sleep = (ms = HOURS) => vi.setSystemTime(Date.now() + ms);
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const show = (yes: boolean) => { hidden = !yes; document.dispatchEvent(new Event("visibilitychange")); };

beforeEach(() => {
  hidden = false;
  vi.useFakeTimers({ now: T0 });
  vi.spyOn(document, "visibilityState", "get").mockImplementation(() => (hidden ? "hidden" : "visible"));
});
afterEach(() => { stop(); stop = () => {}; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); window.history.pushState({}, "", "/app/"); });

/** Requests that never answer until `well`; each is counted. */
function deadLine() {
  const line = { asked: [] as string[], well: false };
  vi.stubGlobal("fetch", vi.fn((url: string, init?: RequestInit) => {
    line.asked.push(url);
    if (line.well) return Promise.resolve(new Response('{"ok":true}'));
    return new Promise<Response>((_, no) => init?.signal?.addEventListener("abort", () => no(new DOMException("aborted", "AbortError"))));
  }));
  return line;
}

describe("the tab came back", () => {
  it("is seen from the clock alone, once, and not from an ordinary wait or a slowed timer", async () => {
    const seen = vi.fn();
    stop = watchWakes();
    const off = onWake(seen);
    await tick(10 * 60_000);
    show(false);
    vi.setSystemTime(Date.now() + 60_000); // a tab out of sight: one beat a minute
    await tick(BEAT);
    expect(seen).not.toHaveBeenCalled();
    show(true);
    sleep();
    await tick(BEAT);
    await tick(60_000);
    expect(seen.mock.calls).toEqual([[{ slept: true }]]);
    off();
  });

  it("is seen when it is looked at after a while out of sight, though it never slept", async () => {
    const seen = vi.fn();
    stop = watchWakes();
    const off = onWake(seen);
    show(false);
    await tick(AWAY + BEAT);
    expect(seen).not.toHaveBeenCalled();
    show(true);
    expect(seen.mock.calls).toEqual([[{ slept: false }]]);
    off();
  });
});

describe("requests on their way", () => {
  beforeEach(() => { stop = watchWakes(); });

  it("a read is asked again at once", async () => {
    const line = deadLine();
    const read = getJson("/x");
    line.well = true;
    sleep();
    await tick(BEAT);
    expect(await read).toEqual({ ok: true });
    expect(line.asked).toEqual(["/x", "/x"]);
  });

  it("a change is never sent again: it waits a little, then says that it is not known", async () => {
    const line = deadLine();
    const change = postJson("/x/apply", {}).catch((e) => e);
    line.well = true;
    sleep();
    await tick(BEAT);
    await tick(CHANGE_SECONDS_AWAKE * 1000);
    expect(await change).toMatchObject({ status: 0, message: SLOW_CHANGE, details: "No answer in 30 seconds" });
    expect(line.asked).toEqual(["/x/apply"]);
  });

  it("a change keeps its full time when the tab was only out of sight", async () => {
    deadLine();
    let over = false;
    void postJson("/x/apply", {}).catch(() => { over = true; });
    show(false);
    await tick(AWAY + BEAT);
    show(true);
    await tick(CHANGE_SECONDS_AWAKE * 2000);
    expect(over).toBe(false);
    await tick(660_000);
    expect(over).toBe(true);
  });

  it("pages asked for together are asked for together again", async () => {
    const line = deadLine();
    const reads = ["a", "b", "c", "d"].map((t) => getTogether(`/api/v1/plugins/${t}/pages/x`).catch(() => null));
    await tick(20);
    expect(line.asked).toHaveLength(3);
    sleep();
    await tick(BEAT);
    expect(line.asked).toHaveLength(6);
    expect(line.asked.filter((u) => u.includes("pages?ask="))).toHaveLength(2);
    line.well = true;
    sleep();
    await tick(BEAT + 100);
    await Promise.all(reads);
  });

  it("while the network is coming back a dropped read is asked on, but not for ever", async () => {
    let up = false, asked = 0;
    vi.stubGlobal("fetch", vi.fn(async () => { asked++; if (!up) throw new TypeError("Failed to fetch"); return new Response('{"ok":true}'); }));
    sleep();
    await tick(BEAT);
    const read = getJson("/x");
    await tick(6_000);
    up = true;
    await tick(1_000);
    expect(await read).toEqual({ ok: true });
    up = false;
    asked = 0;
    const lost = getJson("/x").catch((e) => e);
    await tick(WAKING_MS + 5_000);
    expect(await lost).toMatchObject({ message: UNREACHABLE });
    expect(asked).toBeLessThan(20);
  });

  it("the look for who is signed in is given up on a dead line", async () => {
    deadLine();
    const who = whoIsIn();
    await tick(15_000);
    expect(await who).toBeUndefined();
  });

  it("two presses have two names, and a read has none", async () => {
    const line = deadLine();
    line.well = true;
    await postJson("/x/apply", {});
    await postJson("/x/apply", {});
    await getJson("/x");
    const names = vi.mocked(fetch).mock.calls.map(([, i]) => (i!.headers as Record<string, string>)["X-Tidewater-Once"]);
    expect(names[0]).toMatch(/^[0-9a-f]{32}$/);
    expect(names[1]).toMatch(/^[0-9a-f]{32}$/);
    expect(names[1]).not.toBe(names[0]);
    expect(names[2]).toBeUndefined();
  });
});

describe("what the page shows", () => {
  it("an age is right at once", async () => {
    stop = watchWakes();
    render(<Time at={T0 - 60_000} look="ago" />);
    expect(screen.getByText("1m ago")).toBeInTheDocument();
    sleep();
    act(() => { window.dispatchEvent(new Event("focus")); });
    expect(screen.getByText("8h ago")).toBeInTheDocument();
  });

  it("a page without a poll is read again once, the pill says from when it is until then, and a tab out of sight waits", async () => {
    vi.useRealTimers();
    vi.useFakeTimers({ now: T0, shouldAdvanceTime: true });
    let hold: Promise<void> | null = null;
    const calls = mockApi({ "/api/v1/plugins": { plugins: [], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
      "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
      "/api/v1/settings/tags": { file: "tags.yaml", exists: true, base: "b1", problem: null, rules: [] } });
    const well = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => { if (hold) await hold; return well(url, init); }));
    openAt("/settings/tags");
    await screen.findByText(/^Live/);
    const tags = () => calls.filter((c) => c.url === "/api/v1/settings/tags").length;
    await waitFor(() => expect(tags()).toBe(1));
    let go = () => {};
    hold = new Promise((r) => { go = r; });
    sleep();
    await tick(BEAT);
    expect(screen.getByTestId("live-pill")).toHaveTextContent(/^As of Dec 21/);
    hold = null;
    go();
    await waitFor(() => expect(screen.getByTestId("live-pill")).toHaveTextContent(/^Live/));
    await waitFor(() => expect(tags()).toBe(2));
    await tick(30_000);
    expect(tags()).toBe(2);
    hidden = true;
    sleep();
    await tick(BEAT);
    expect(tags()).toBe(2);
    act(() => { hidden = false; document.dispatchEvent(new Event("visibilitychange", { bubbles: true })); });
    await waitFor(() => expect(tags()).toBe(3));
  });
});
