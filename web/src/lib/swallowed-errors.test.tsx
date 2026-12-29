import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useOnce } from "./once";
import { fillScreen, unfillScreen } from "./display";
import { keep, onKeepChange } from "./stored";

// Errors the web app catches and says nothing about. Each one here either
// is said now (the browser's own log, for a fault of the console's), or keeps its silence with a comment at the place and a
// test below that shows why. A promise that fails with nobody to hear it fails the whole test run (vitest), so "nothing
// comes out" is checked by the run itself.

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.resetModules(); });

const heard = (id: string) => ({ id, from: "another-tab", kind: "session" });
const storageEvent = (key: string, msg: unknown) =>
  window.dispatchEvent(Object.assign(new Event("storage"), { key, newValue: JSON.stringify(msg) }));

describe("messages between tabs", () => {
  it("a listener that fails is said in the browser's log, with the kind of message, and the others still hear it", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const tabs = await import("./tabs");
    const got: unknown[] = [];
    const boom = new Error("boom");
    tabs.onTabEvent(() => { throw boom; });
    tabs.onTabEvent((ev) => got.push(ev));
    storageEvent(tabs.TAB_KEY, heard("said-1"));
    expect(got).toEqual([{ kind: "session" }]);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith("A tab message's listener failed", "session", boom);
  });

  it("a browser that will not make the channel still sends through storage: silence is right", async () => {
    vi.stubGlobal("BroadcastChannel", class { constructor() { throw new DOMException("no channels here", "SecurityError"); } });
    const tabs = await import("./tabs");
    expect(() => tabs.sendTabEvent({ kind: "signout" })).not.toThrow();
    expect(JSON.parse(localStorage.getItem(tabs.TAB_KEY)!)).toMatchObject({ kind: "signout" });
  });

  it("a channel that was closed still sends through storage: silence is right", async () => {
    const post = vi.fn(() => { throw new DOMException("closed", "InvalidStateError"); });
    vi.stubGlobal("BroadcastChannel", class { postMessage = post; addEventListener() {} });
    const tabs = await import("./tabs");
    expect(() => tabs.sendTabEvent({ kind: "session" })).not.toThrow();
    expect(post).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem(tabs.TAB_KEY)!)).toMatchObject({ kind: "session" });
  });
});

describe("browser storage", () => {
  it("a page that cannot send its own events still keeps the value and answers truly: silence is right", () => {
    const seen: boolean[] = [];
    const stop = onKeepChange((ok) => seen.push(ok));
    const set = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    const send = vi.spyOn(window, "dispatchEvent").mockImplementation(() => { throw new Error("no window events"); });
    expect(keep("edw-swallowed", "1")).toBe(false);   // the answer is the telling: the caller shows the not-kept line
    set.mockRestore();
    expect(keep("edw-swallowed", "2")).toBe(true);
    expect(localStorage.getItem("edw-swallowed")).toBe("2");
    send.mockRestore();
    stop();
    expect(seen).toEqual([]);
  });
});

describe("one press, one send", () => {
  it("a send that fails says so itself; here nothing comes out and the next press goes through", async () => {
    const { result } = renderHook(() => useOnce());
    const said: string[] = [];
    const send = vi.fn(async () => { try { throw new Error("refused"); } catch (e) { said.push((e as Error).message); throw e; } });
    result.current(send, "save");
    result.current(send, "save");                       // still on its way: not sent twice
    expect(send).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(said).toEqual(["refused"]));
    await Promise.resolve();
    result.current(send, "save");
    expect(send).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(said).toHaveLength(2));
  });
});

describe("full screen", () => {
  it("a browser that refuses changes nothing and nothing comes out: silence is right", async () => {
    const request = vi.fn(async () => { throw new TypeError("Fullscreen request denied"); });
    const exit = vi.fn(async () => { throw new TypeError("Not in fullscreen mode"); });
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    Object.defineProperty(document, "fullscreenElement", { configurable: true, value: document.documentElement });
    document.documentElement.requestFullscreen = request;
    document.exitFullscreen = exit;
    try {
      fillScreen();
      unfillScreen();
      await Promise.resolve();
      await Promise.resolve();
      expect(request).toHaveBeenCalledTimes(1);
      expect(exit).toHaveBeenCalledTimes(1);
    } finally {
      for (const k of ["fullscreenEnabled", "fullscreenElement", "exitFullscreen"]) Reflect.deleteProperty(document, k);
      Reflect.deleteProperty(document.documentElement, "requestFullscreen");
    }
  });
});
