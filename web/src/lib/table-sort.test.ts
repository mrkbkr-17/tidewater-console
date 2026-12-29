import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fitSort, isEmptyCell, parseCell, readSort, sortKey, sortRows, writeSort } from "./table-sort";

// Sorting for the console's tables: empty cells, mixed units, dates,
// long text, ties, and the sort kept across a reload. Made-up values only.

const NOW = Date.parse("2026-12-21T12:00:00Z");
const values = (cells: unknown[], dir: "asc" | "desc" = "asc", now = NOW) =>
  sortRows(cells.map((v, i) => ({ i, v })), (r) => r.v, 0, dir, now).map((r) => r.v);

describe("cells", () => {
  it("reads empty cells as blank or a dash, and never as a zero", () => {
    expect(["", "   ", "—", "–", "-", null, undefined].every(isEmptyCell)).toBe(true);
    expect([0, "0", "0%", false, "Off"].some(isEmptyCell)).toBe(false);
    expect(parseCell("").kind).toBe("empty");
    expect(parseCell("0").kind).toBe("quantity");
  });

  it("reads dates, quantities and text", () => {
    expect(parseCell("2026-12-17")).toMatchObject({ kind: "date" });
    expect(parseCell("2026-12-17T10:00:00+02:00")).toMatchObject({ kind: "date" });
    expect(parseCell("Dec 17 2026 09:05 UTC")).toMatchObject({ kind: "date" });
    expect(parseCell(new Date("2026-12-17T09:00:00Z")).kind).toBe("date");
    expect(parseCell("512 MB")).toMatchObject({ kind: "quantity", unit: "mb", family: "bytes" });
    expect(parseCell("80%")).toMatchObject({ kind: "quantity", unit: "%", family: "percent" });
    expect(parseCell("$1,234.50")).toMatchObject({ kind: "quantity", value: 1234.5, unit: "", family: "" });
    expect(parseCell("7 days")).toMatchObject({ kind: "quantity", unit: "days", family: "time" });
    expect(parseCell("12 kg")).toMatchObject({ kind: "quantity", unit: "kg", family: "mass" });
    expect(parseCell("2 apples")).toMatchObject({ kind: "quantity", unit: "apples", family: "unit:apples" });
    expect(parseCell("north wind")).toMatchObject({ kind: "text", text: "north wind" });
    expect(parseCell("5 m 2")).toMatchObject({ kind: "text" });
    expect(parseCell(42)).toMatchObject({ kind: "quantity", value: 42 });
  });

  it("reads commas as thousands marks only in threes, so a decimal comma is never a number ten times too big", () => {
    expect(parseCell("1,234,567 GB")).toMatchObject({ kind: "quantity", value: 1234567, unit: "gb" });
    expect(parseCell("12,5 GB")).toMatchObject({ kind: "text" });
    expect(parseCell("1,5")).toMatchObject({ kind: "text" });
    expect(parseCell("1.234,5 kg")).toMatchObject({ kind: "text" });
    expect(parseCell("1,2345")).toMatchObject({ kind: "text" });
    expect(values(["9 GB", "12,5 GB", "10 GB"])).toEqual(["9 GB", "10 GB", "12,5 GB"]);
  });
});

describe("mixed units, numbers and dates", () => {
  it("sorts numbers and sizes by what they mean, not by their letters", () => {
    expect(values(["2 GB", "512 MB", "1 TB", "1024 KB"])).toEqual(["1024 KB", "512 MB", "2 GB", "1 TB"]);
    expect(values(["2 GB", "512 MB", "1 TB", "1024 KB"], "desc")).toEqual(["1 TB", "2 GB", "512 MB", "1024 KB"]);
    expect(values(["$1,200", "$90", "$10.50"])).toEqual(["$10.50", "$90", "$1,200"]);
    expect(values(["100%", "5%", "80%"])).toEqual(["5%", "80%", "100%"]);
    expect(values(["2 kg", "500 g", "1.5 kg"])).toEqual(["500 g", "1.5 kg", "2 kg"]);
    expect(values(["2 days", "90 min", "3600 s", "1 h"])).toEqual(["3600 s", "1 h", "90 min", "2 days"]);
    expect(values(["10", "2", "-3", "0.5"])).toEqual(["-3", "0.5", "2", "10"]);
  });

  it("never subtracts words or crashes on a mixed column", () => {
    const mixed = ["512 MB", "1 KB", "42", "17 cm", "1.5 m", "2026-12-17", "open", "2 items", "", "—"];
    const asc = values(mixed, "asc", NOW);
    const desc = values(mixed, "desc", NOW);
    expect([...asc].sort()).toEqual([...mixed].sort());
    expect([...desc].sort()).toEqual([...mixed].sort());
    // Both directions put the empty cells last, in their original order.
    expect(asc.slice(-2)).toEqual(["", "—"]);
    expect(desc.slice(-2)).toEqual(["", "—"]);
  });

  it("sorts dates as moments, across time zones and console wording", () => {
    // 10:00 at +02:00 is 08:00 UTC: before 09:00 UTC.
    expect(values(["2026-12-17T09:00:00Z", "2026-12-17T10:00:00+02:00", "2026-12-16"])).toEqual(
      ["2026-12-16", "2026-12-17T10:00:00+02:00", "2026-12-17T09:00:00Z"]);
    // "Dec 17" and "Jan 5" have no year: nearest now (Dec 21), Jan 5 is the next year.
    expect(values(["Jan 5", "Dec 17", "Dec 21 09:05"], "asc", NOW)).toEqual(["Dec 17", "Dec 21 09:05", "Jan 5"]);
    expect(values(["Jan 5", "Dec 17"], "desc", NOW)).toEqual(["Jan 5", "Dec 17"]);
  });
});

describe("long text and ties", () => {
  it("sorts long text and numbers inside words", () => {
    const longA = "a".repeat(5000), longB = "z".repeat(5000);
    expect(values([longB, longA])).toEqual([longA, longB]);
    expect(values(["item 10", "item 2", "item 1"])).toEqual(["item 1", "item 2", "item 10"]);
    expect(values(["zebra", "Apple", "apple pie"])).toEqual(["Apple", "apple pie", "zebra"]);
  });

  it("keeps the original order for ties in both directions, and puts equal quantities and empty cells in place", () => {
    const rows = [
      { k: "first", v: "same" }, { k: "second", v: "SAME" }, { k: "third", v: "" }, { k: "fourth", v: "same" },
    ];
    const sorted = (dir: "asc" | "desc") => sortRows(rows, (r) => r.v, 0, dir).map((r) => r.k);
    expect(sorted("asc")).toEqual(["first", "second", "fourth", "third"]);
    expect(sorted("desc")).toEqual(["first", "second", "fourth", "third"]);
    expect(values(["1 h", "60 min", "3600 s"])).toEqual(["1 h", "60 min", "3600 s"]);
    expect(values(["1 h", "60 min", "3600 s"], "desc")).toEqual(["1 h", "60 min", "3600 s"]);
    const withEmpty = ["", "2", "—", "1"];
    expect(values(withEmpty)).toEqual(["1", "2", "", "—"]);
    expect(values(withEmpty, "desc")).toEqual(["2", "1", "", "—"]);
  });
});

describe("the sort kept across a reload", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); });

  it("writes, reads and clears a table's sort", () => {
    expect(readSort("tags")).toBeNull();
    writeSort("tags", { col: 0, label: "Key", dir: "asc" });
    expect(localStorage.getItem(sortKey("tags"))).toContain("Key");
    expect(readSort("tags")).toEqual({ col: 0, label: "Key", dir: "asc" });
    writeSort("tags", null);
    expect(readSort("tags")).toBeNull();
  });

  it("ignores a stored sort that is damaged or does not fit the table now", () => {
    for (const raw of ["{not json", "null", "[]", JSON.stringify({ col: -1, label: "Key", dir: "asc" }),
      JSON.stringify({ col: "0", label: "Key", dir: "asc" }), JSON.stringify({ col: 0, label: 1, dir: "asc" }),
      JSON.stringify({ col: 0, label: "Key", dir: "sideways" })]) {
      localStorage.setItem(sortKey("t"), raw);
      expect(readSort("t"), raw).toBeNull();
    }
    const head = ["Key", "Rule", ""];
    expect(fitSort({ col: 0, label: "Key", dir: "asc" }, head)).toEqual({ col: 0, label: "Key", dir: "asc" });
    expect(fitSort({ col: 2, label: "Rule", dir: "desc" }, head)).toEqual({ col: 1, label: "Rule", dir: "desc" });
    expect(fitSort({ col: 0, label: "Gone", dir: "asc" }, head)).toBeNull();
    expect(fitSort({ col: 2, label: "", dir: "asc" }, head)).toBeNull();
    expect(fitSort(null, head)).toBeNull();
  });

  it("still sorts when the browser refuses storage", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("blocked"); });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => { throw new Error("blocked"); });
    expect(readSort("tags")).toBeNull();
    expect(() => writeSort("tags", { col: 0, label: "Key", dir: "asc" })).not.toThrow();
    expect(() => writeSort("tags", null)).not.toThrow();
  });
});
