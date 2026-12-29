import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { NotKept } from "@/components/blocks/not-kept";
import { changeLayout, LAYOUT_KEY, loadLayout, saveLayout } from "@/components/blocks/home-layout";
import { canKeep, keep, onKeepChange, stored } from "./stored";
import { applyTheme, savedTheme } from "./theme";
import { readSort, sortKey, writeSort } from "./table-sort";
import { HIDDEN_KEY, hiddenAgents, saveHiddenAgents } from "@/shell/nav";

// Browser storage off, full or cleared: reads fall back to the plain
// default, writes never throw, a failed write takes the old value away, and the not-kept line says so plainly.

type Mode = "ok" | "full" | "off";
let mode: Mode = "ok";
const items = new Map<string, string>();
/** A browser's storage the test can fill up or turn off: full refuses every new value (taking one away still
 *  works); off refuses every use, as a browser with site data blocked does. */
const fake = {
  get length() { return items.size; },
  key: (i: number) => [...items.keys()][i] ?? null,
  getItem: (k: string) => items.get(k) ?? null,
  setItem: (k: string, v: string) => {
    if (mode === "full") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    items.set(k, String(v));
  },
  removeItem: (k: string) => { items.delete(k); },
  clear: () => items.clear(),
};
Object.defineProperty(window, "localStorage", { configurable: true, get: () => {
  if (mode === "off") throw new DOMException("The operation is insecure.", "SecurityError");
  return fake;
} });
const full = () => { mode = "full"; return { mockRestore: () => { mode = "ok"; } }; };
const off = () => { mode = "off"; };

afterEach(() => { mode = "ok"; items.clear(); keep("tidewater.test", null); delete document.documentElement.dataset.theme; });

describe("keep and stored", () => {
  it("keeps, reads and takes away a value", () => {
    expect(keep("k", "v")).toBe(true);
    expect(stored("k")).toBe("v");
    expect(keep("k", null)).toBe(true);
    expect(stored("k")).toBeNull();
  });

  it("storage full: the write fails quietly and the older value is taken away, so a reload cannot bring it back", () => {
    keep("k", "old");
    full();
    expect(keep("k", "new")).toBe(false);
    expect(stored("k")).toBeNull();
  });

  it("storage off: reads give nothing and writes fail quietly", () => {
    localStorage.setItem("k", "v");
    off();
    expect(stored("k")).toBeNull();
    expect(keep("k", "x")).toBe(false);
    expect(keep("k", null)).toBe(false);
    expect(canKeep()).toBe(false);
  });

  it("canKeep checks afresh and leaves nothing behind", () => {
    expect(canKeep()).toBe(true);
    expect(localStorage.length).toBe(0);
    const s = full();
    expect(canKeep()).toBe(false);
    s.mockRestore();
    expect(canKeep()).toBe(true);
  });

  it("tells listeners when saving stops and starts working, once each", () => {
    const seen: boolean[] = [];
    const stop = onKeepChange((ok) => seen.push(ok));
    const s = full();
    keep("a", "1");
    keep("b", "2");
    s.mockRestore();
    keep("a", "1");
    keep("b", "2");
    stop();
    full();
    keep("a", "x");
    expect(seen).toEqual([false, true]);
  });
});

describe("each choice with storage off, full or cleared", () => {
  it("theme: works for the visit, never stored stale; Light after a reload", () => {
    applyTheme("midnight");
    expect(savedTheme()).toBe("midnight");
    full();
    applyTheme("tide");
    expect(document.documentElement.dataset.theme).toBe("tide");
    expect(savedTheme()).toBe("light"); // not "midnight": the old pick is gone
    off();
    expect(savedTheme()).toBe("light");
    expect(() => applyTheme("dim")).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe("dim");
  });

  it("theme: storage cleared reads as Light", () => {
    applyTheme("midnight");
    localStorage.clear();
    expect(savedTheme()).toBe("light");
  });

  it("table sorts: a failed save leaves no older sort behind; off reads none", () => {
    writeSort("t", { col: 0, label: "Key", dir: "asc" });
    full();
    writeSort("t", { col: 1, label: "Rule", dir: "desc" });
    expect(readSort("t")).toBeNull();
    expect(localStorage.getItem(sortKey("t"))).toBeNull();
    off();
    expect(readSort("t")).toBeNull();
    expect(() => writeSort("t", null)).not.toThrow();
  });

  it("hidden agents: a failed save leaves no older list behind; off reads none", () => {
    saveHiddenAgents(["a"]);
    full();
    saveHiddenAgents(["a", "b"]);
    expect(localStorage.getItem(HIDDEN_KEY)).toBeNull();
    expect(hiddenAgents()).toEqual([]);
    off();
    expect(hiddenAgents()).toEqual([]);
  });

  it("Home layout: with storage full each change builds on this tab's layout, not on what is stored", () => {
    saveLayout({ order: [], hidden: ["old"], size: {} });
    full();
    const one = changeLayout((l) => ({ ...l, hidden: [...l.hidden, "a"] }), loadLayout());
    expect(one.hidden).toEqual(["old", "a"]);
    const two = changeLayout((l) => ({ ...l, hidden: [...l.hidden, "b"] }), one);
    expect(two.hidden).toEqual(["old", "a", "b"]);
    expect(localStorage.getItem(LAYOUT_KEY)).toBeNull();
    off();
    expect(loadLayout()).toEqual({ order: [], hidden: [], size: {} });
    expect(changeLayout(() => null, two)).toEqual({ order: [], hidden: [], size: {} });
  });
});

describe("the not-kept line", () => {
  it("is not shown while the browser keeps choices", () => {
    render(<NotKept after="Then Auto." />);
    expect(screen.queryByTestId("not-kept")).toBeNull();
  });

  it("says plainly what happens when storage is off or full, and goes once saving works again", () => {
    const s = full();
    render(<NotKept after="Then Auto." />);
    expect(screen.getByTestId("not-kept")).toHaveTextContent(
      "This browser is not keeping the console's choices just now (its storage is off or full), so this choice lasts until the page is reloaded. Then Auto.");
    expect(screen.getByRole("status")).toBe(screen.getByTestId("not-kept"));
    s.mockRestore();
    act(() => { keep("tidewater.test", "1"); });
    expect(screen.queryByTestId("not-kept")).toBeNull();
  });

  it("shows when a save fails after the page was drawn", () => {
    render(<NotKept after="Then Auto." />);
    full();
    act(() => { keep("tidewater.test", "1"); });
    expect(screen.getByTestId("not-kept")).toBeVisible();
  });
});
