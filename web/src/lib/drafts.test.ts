import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { renderHook } from "@testing-library/react";
import { carryOver, forgetDraft, forgetDrafts, keptDraft, useDraft, useOnScreen, watchLeaving, whileSending, wouldLose } from "./drafts";

// What is typed and not sent.

let stop = () => {};
beforeEach(() => { forgetDrafts(); stop = watchLeaving(); });
afterEach(() => stop());
/** Whether the browser would ask before a reload. */
const asks = () => { const e = new Event("beforeunload", { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; };

describe("drafts", () => {
  it("keeps what is typed after its page is gone, and asks before a reload only while it is on the screen", () => {
    const box = renderHook(({ v }) => useDraft("a", v, v !== ""), { initialProps: { v: "" } });
    expect(asks()).toBe(false);
    box.rerender({ v: "west" });
    expect(keptDraft("a")).toBe("west");
    expect(asks()).toBe(true);
    box.unmount();
    expect(keptDraft("a")).toBe("west");
    expect(asks()).toBe(false);
  });

  it("typed back to how it was, sent or cancelled: nothing is kept and nothing is asked", () => {
    const box = renderHook(({ v }) => useDraft("a", v, v !== ""), { initialProps: { v: "x" } });
    box.rerender({ v: "" });
    expect(keptDraft("a")).toBeUndefined();
    box.rerender({ v: "y" });
    forgetDraft("a");
    box.rerender({ v: "y" });
    expect(keptDraft("a")).toBeUndefined();
    expect(asks()).toBe(false);
  });

  it("a form whose plan is shown still counts as on the screen", () => {
    const box = renderHook(() => useDraft("a", "west", true));
    box.unmount();
    const plan = renderHook(() => useOnScreen("a"));
    expect(asks()).toBe(true);
    plan.unmount();
    expect(asks()).toBe(false);
  });

  it("asks while a change is on its way, whether it ends well or not", async () => {
    let end = (_: string) => {}, fail = (_: Error) => {};
    const good = whileSending(new Promise<string>((go) => { end = go; }));
    expect(wouldLose()).toBe(true);
    end("ok");
    await expect(good).resolves.toBe("ok");
    expect(wouldLose()).toBe(false);
    const bad = whileSending(new Promise<string>((_, no) => { fail = no; }));
    fail(new Error("no"));
    await expect(bad).rejects.toThrow("no");
    expect(asks()).toBe(false);
  });

  it("what the person changed stays, the rest follows what is there now", () => {
    expect(carryOver({ a: 1, b: [1], c: "x" }, { a: 2, b: [1], c: "x" }, { a: 9, b: [1, 2], c: "x" })).toEqual({ a: 2, b: [1, 2], c: "x" });
  });
});
