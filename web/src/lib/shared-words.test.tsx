import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "@/lib/api";
import { clockIn, counted, dollars, listed, rowsShown } from "@/lib/format";
import { readParts, type FilePart } from "@/lib/list-file";
import { usePressing } from "@/lib/once";
import { askSource } from "@/lib/paged";
import { awsConsoleUrl, awsStacksUrl, toneIn } from "@/lib/plugins";
import { randomName } from "@/lib/random-name";
import { linePath, linePoints } from "@/lib/scale";
import { eachIn, listIn, objsIn, sentIn, textIn, textsIn, wordIn } from "@/lib/shape";

// The small functions that many pages share: each option by name, so that nobody writes another copy for it.

it("words and numbers", () => {
  expect([listed([]), listed(["A"]), listed(["A", "B"]), listed(["A", "B", "C"])]).toEqual(["", "A", "A and B", "A, B and C"]);
  expect([counted(1, "table"), counted(1240, "table"), counted(2, "query", "queries")]).toEqual(["1 table", "1,240 tables", "2 queries"]);
  expect(rowsShown(1001, 1010, 2500)).toBe("Showing 1,001 to 1,010 of 2,500");
});
it("dollars", () => {
  expect([dollars(1234.5), dollars(-1.6), dollars(-0.001), dollars(null), dollars(undefined, { unknown: "Not known" })]).toEqual(["$1,234.50", "-$1.60", "$0.00", "—", "Not known"]);
  expect([dollars(50, { whole: true }), dollars(1200.5, { whole: true }), dollars(12.6, { digits: 0 })]).toEqual(["$50", "$1,200.50", "$13"]);
  expect([dollars(18.5, { change: true }), dollars(-1.6, { change: true })]).toEqual(["+$18.50", "−$1.60"]);
});
it("the clock, in the zone that is named", () => {
  const t = Date.UTC(2026, 11, 28, 15, 5, 7), here = new Date(t);
  expect(clockIn("UTC", t)).toBe("15:05");
  expect(clockIn("UTC", t, { seconds: true })).toBe("15:05:07");
  expect(clockIn("UTC", t, { twelve: true })).toBe("3:05 PM");
  expect(clockIn("UTC", Date.UTC(2026, 11, 28, 0, 5), { twelve: true })).toBe("12:05 AM");
  expect(clockIn("viewer", t)).toBe(`${String(here.getHours()).padStart(2, "0")}:${String(here.getMinutes()).padStart(2, "0")}`);
});
it("a random name has two letters for each byte, and never comes twice", () => {
  expect(randomName()).toMatch(/^[0-9a-f]{32}$/);
  expect(randomName(8)).toMatch(/^[0-9a-f]{16}$/);
  expect(randomName()).not.toBe(randomName());
});
it("words and lists out of an answer", () => {
  expect([textIn("  ab ", { trim: true }), textIn("  ab ", { trim: false }), textIn("abc", { trim: true, max: 2 }), textIn(7, { trim: true })]).toEqual(["ab", "  ab ", "ab", ""]);
  expect([sentIn(" ab "), sentIn("a".repeat(1200)).length, sentIn("abc", 2), sentIn(null)]).toEqual([" ab ", 1000, "ab", ""]);
  expect(["ok", "attention", "broken", "idle", "odd", "constructor", 3].map(toneIn)).toEqual(["ok", "warn", "crit", "muted", "muted", "muted", "muted"]);
  expect([wordIn(" a "), wordIn("  "), wordIn(null)]).toEqual(["a", undefined, undefined]);
  expect([listIn([1, 2, 3], 2), listIn("no")]).toEqual([[1, 2], []]);
  expect(textsIn(["a", "", 3, "b"], { trim: true })).toEqual(["a", "b"]);
  expect(objsIn([1, { a: 1 }, null, { b: 1 }], 1)).toEqual([{ a: 1 }]);
  expect(eachIn([{ n: 1 }, "x", { n: 2 }, { n: 3 }], (o) => (typeof o.n === "number" ? o.n : null), 3)).toEqual([1, 2]);
});
it("a tool's address holds only what is asked", () => {
  expect(askSource("/v1/pages/week", [["q", ""], ["show", false], ["page", null]])).toBe("/v1/pages/week");
  expect(askSource("/v1/pages/week", [["number", 0], ["q", "a b&c"], ["page", 2]])).toBe("/v1/pages/week?number=0&q=a%20b%26c&page=2");
});
it("the points of a line keep gaps, stand in the middle when flat, and share their scale with a level", () => {
  const box = { width: 100, height: 40, foot: 4, free: 8 };
  expect(linePoints([0, null, 10], box).runs).toEqual([[[0, 36]], [[100, 4]]]);
  expect(linePoints([5, 5], box).runs[0][0][1]).toBe(20);
  expect(linePoints([5, 5], { ...box, flat: 0 }).runs[0][0][1]).toBe(36);
  expect(linePoints([0, 10], { ...box, level: 20 }).y(20)).toBe(4);
  expect(linePath([[0, 1], [2, 3.25]])).toMatch(/^M0\.0,1\.0 L2\.0,3\.[23]$/);
});

describe("an address of AWS's console", () => {
  const stack = "https://eu-west-1.console.aws.amazon.com/cloudformation/home?region=eu-west-1#/stacks?filteringText=tidewater-s3";
  it("is the console's own; the sign-in site only where it is let", () => {
    expect(awsConsoleUrl(stack, { signIn: false })).toBe(stack);
    expect(awsConsoleUrl("https://signin.aws.amazon.com/signup")).not.toBeNull();
    expect(awsConsoleUrl("https://signin.aws.amazon.com/signup", { signIn: false })).toBeNull();
  });
  it("is refused with anything odd in it", () => {
    for (const url of ["http://console.aws.amazon.com/", "https://console.aws.amazon.com.example.com/", `https://${"me"}@console.aws.amazon.com/`, "https://console.aws.amazon.com:444/", "https://console.aws.amazon.com/a b", "https://console.aws.amazon.com/a\\b", "https://console.aws.amazon.com/é", `https://console.aws.amazon.com/${"a".repeat(2000)}`])
      expect(awsConsoleUrl(url, { signIn: false }), url).toBeNull();
  });
  it("is a page for stacks only in a region", () => {
    expect(awsStacksUrl(stack)).toBe(stack);
    expect(awsStacksUrl("https://console.aws.amazon.com/cloudformation/home?region=eu-west-1")).toBeNull();
    expect(awsStacksUrl("https://eu-west-1.console.aws.amazon.com/s3/home?region=eu-west-1")).toBeNull();
  });
});

describe("one press at a time", () => {
  it("lets a second press go by, and says which one is on its way", async () => {
    const { result } = renderHook(() => usePressing());
    let end = (_: string) => {};
    const work = vi.fn(() => new Promise<string>((ok) => { end = ok; }));
    let first: Promise<unknown>, second: Promise<unknown>;
    act(() => { first = result.current.press(work, { key: "save" }); second = result.current.press(work); });
    expect(result.current).toMatchObject({ busy: true, pressed: "save" });
    await act(async () => { end("saved"); await first; });
    expect(await first!).toBe("saved");
    expect(await second!).toBeUndefined();
    expect(work).toHaveBeenCalledTimes(1);
    expect(result.current.busy).toBe(false);
  });
  it("keeps what went wrong until the next press, and stays off only after it went well", async () => {
    const { result } = renderHook(() => usePressing()), no = new Error("no");
    await act(async () => { await result.current.press(() => Promise.reject(no), { stays: true }); });
    expect(result.current).toMatchObject({ busy: false, problem: no });
    await act(async () => { await result.current.press(async () => 1, { stays: true }); });
    expect(result.current).toMatchObject({ busy: true, problem: null });
  });
});

describe("a file in parts", () => {
  const part = (after: string | null): FilePart => ({ text: "a\n1", rows: 1, after, total: null });
  const signal = new AbortController().signal, ask = { url: "/file", asked: [] as [string, string][], signal, most: 5 };
  let answers: FilePart[];
  beforeEach(() => { vi.restoreAllMocks(); vi.spyOn(api, "getJson").mockImplementation(async () => answers.shift() as never); });
  it("is read to its end, or goes on from the parts that are there", async () => {
    answers = [part("1"), part("2"), part(null)];
    expect(await readParts(ask)).toHaveLength(3);
    answers = [part(null)];
    expect(await readParts({ ...ask, have: [part("1")] })).toHaveLength(2);
    expect(await readParts({ ...ask, have: [part(null)] })).toHaveLength(1);   // nothing is asked any more
  });
  it("stops where the page says so, and at a file that does not end", async () => {
    answers = [part("1"), part("2")];
    expect(await readParts({ ...ask, each: (all) => all.length < 1 })).toBeNull();
    answers = [part("1"), part("1")];
    await expect(readParts(ask)).rejects.toThrow("does not end");
    answers = Array.from({ length: 9 }, (_, i) => part(String(i)));
    await expect(readParts(ask)).rejects.toThrow("does not end");
  });
});
