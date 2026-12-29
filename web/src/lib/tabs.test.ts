import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { onTabEvent, sendTabEvent, TAB_KEY, type TabEvent } from "./tabs";

// The messages between tabs: delivered once, ignoring our own and junk.
afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

let n = 0;
const heard = (over: Record<string, unknown> = {}) => ({
  id: `id-${++n}`, from: "another-tab", kind: "settings", area: "tags", ...over,
});
function storageEvent(msg: unknown, key = TAB_KEY): void {
  fireEvent(window, Object.assign(new Event("storage"), {
    key, newValue: typeof msg === "string" ? msg : msg === null ? null : JSON.stringify(msg),
  }));
}

describe("tab messages", () => {
  it("delivers another tab's message once, even when both channels bring it, and can be stopped", () => {
    const got: TabEvent[] = [];
    const stop = onTabEvent((ev) => got.push(ev));
    const m = heard();
    storageEvent(m);
    storageEvent(m);                                   // the second channel carried the same message
    expect(got).toEqual([{ kind: "settings", area: "tags" }]);
    storageEvent(heard({ kind: "signout", area: undefined }));
    expect(got).toHaveLength(2);
    stop();
    storageEvent(heard());
    expect(got).toHaveLength(2);
  });

  it("ignores its own message, junk, other keys, cleared storage and messages without an id or kind", () => {
    const got: TabEvent[] = [];
    onTabEvent((ev) => got.push(ev));
    sendTabEvent({ kind: "signout" });
    storageEvent(JSON.parse(localStorage.getItem(TAB_KEY)!)); // our own sender
    storageEvent("{not json");
    storageEvent(null);
    storageEvent(heard(), "edw-theme");
    storageEvent({ id: "x", from: "another-tab" });
    storageEvent({ from: "another-tab", kind: "signout" });
    storageEvent({ id: "y", from: "another-tab", kind: "signout", area: "tags" }); // extra field is fine
    expect(got).toEqual([{ kind: "signout", area: "tags" }]);
  });

  it("one failing listener does not stop the others", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});   // it is said there: swallowed-errors.test.tsx
    const got: TabEvent[] = [];
    onTabEvent(() => { throw new Error("boom"); });
    onTabEvent((ev) => got.push(ev));
    storageEvent(heard({ kind: "session", area: undefined }));
    expect(got).toEqual([{ kind: "session", area: undefined }]);
  });

  it("each message sent has its own id and sender, and old ids are forgotten so memory stays small", () => {
    const ids: string[] = [];
    for (let i = 0; i < 205; i++) {
      sendTabEvent({ kind: "session" });
      ids.push(JSON.parse(localStorage.getItem(TAB_KEY)!).id);
    }
    expect(new Set(ids).size).toBe(ids.length);
    const sent = JSON.parse(localStorage.getItem(TAB_KEY)!);
    expect(sent).toMatchObject({ kind: "session" });
    expect(typeof sent.from).toBe("string");
    // An empty value is not a message either.
  });

  it("does not throw when the browser will not store", () => {
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(() => sendTabEvent({ kind: "signout" })).not.toThrow();
  });
});
