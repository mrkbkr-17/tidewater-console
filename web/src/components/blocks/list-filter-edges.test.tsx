import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { matches, SearchChoice } from "./form-kit";
import { mockApi, openAt } from "./ops-testkit";
import { filterValues, fold, haystack, narrow, readPicked, VALUES_SHOWN } from "./list-search";
import type { PageRow } from "@/lib/plugins";

// List search and filters at their edges: no match, odd characters, very long
// text, many values and many rows, and that the page always says what it was narrowed by. Made-up rows only.

afterEach(() => vi.unstubAllGlobals());
const row = (key: string, title: string, facets: Record<string, unknown> = {}): PageRow => ({ key, title, status: "Open", tone: "ok", facets } as PageRow);
const TOOL = { id: "ferry", name: "Ferry", version: "1", answering: true, section: { label: "Ferry" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "boats", label: "Boats", kind: "list", source: "/v1/pages/boats", find: true }] };
function show(list: Record<string, unknown>, query = "") {
  mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: "/plugins.d" },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/ferry/pages/boats": { contract: "v1", kind: "list", title: "Boats", noun: { one: "boat", many: "boats" }, ...list },
  });
  openAt("/p/ferry/boats" + query);
}
const PIERS = [{ key: "pier", label: "Pier" }];
const picks = () => new URLSearchParams(window.location.search).getAll("f.pier");
/** The first half of an emoji. */
const HALF = String.fromCharCode(0xd83d);

describe("letters people type as one", () => {
  it.each([
    ["O\u{2019}Brien", "o'brien"], ["O'Brien", "o\u{2019}brien"], ["night\u{2013}boat", "night-boat"], ["night-boat", "night\u{2014}boat"],
    ["the \u{201c}Swan\u{201d}", '"swan"'], ["Łódź", "lodz"], ["København", "kobenhavn"], ["IŞIK", "ışık"], ["ΟΔΟΣ", "οδοσ"], ["Ægir", "aegir"],
    ["Swan", "\u{202e}swan\u{202c}"], ["Swan", "\u{200f}swan"],
  ])("%s is found by %s", (title, typed) => {
    const rows = [row("a", title), row("b", "Heron")];
    expect(narrow(rows, rows.map(haystack), typed, {}).map((r) => r.key)).toEqual(["a"]);
    expect(matches(typed, { value: "x", label: title })).toBe(true);
  });

  it("words only of marks nobody sees are no words: every row stays", () => {
    const rows = [row("a", "Swan"), row("b", "Heron")];
    expect(narrow(rows, rows.map(haystack), " \u{200b}\u{202e} ", {})).toHaveLength(2);
  });

  it("half an emoji breaks neither search nor Ctrl K", async () => {
    expect(fold("Swan " + HALF)).toBe("swan \u{fffd}");
    show({ search: true, rows: [row("a", "Swan " + HALF), row("b", "Heron")] });
    await screen.findByText("2 boats");
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(await screen.findByRole("combobox", { name: /^Search tasks/ }), "swan");
    await userEvent.click(await screen.findByRole("option", { name: /Swan/ }));
    expect(await screen.findByText("1 of 2 boats")).toBeInTheDocument();
  });

  it("a form's list to search finds a name with or without its accent, and says when nothing matches", async () => {
    const pick = vi.fn();
    render(<SearchChoice id="c" label="Skipper" value="" onPick={pick} options={[{ value: "jose", label: "José Núñez" }, { value: "bo", label: "Bo" }]} />);
    await userEvent.type(screen.getByRole("combobox"), "nunez");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["José Núñez"]);
    await userEvent.type(screen.getByRole("combobox"), "zz");
    expect(screen.getByText("Nothing matches “nunezzz”.")).toBeInTheDocument();
  });
});

describe("the page says what it was narrowed by", () => {
  it("a short list opened with words in its address has the box, and keeps it once emptied", async () => {
    show({ rows: [row("a", "Swan"), row("b", "Heron")] }, "?q=swan");
    expect(await screen.findByText("1 of 2 boats")).toBeInTheDocument();
    const box = screen.getByRole("searchbox") as HTMLInputElement;
    expect(box.value).toBe("swan");
    await userEvent.clear(box);
    expect(await screen.findByText("2 boats")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toBe(box);
  });

  it("a list whose tool turned search off still shows a filter that came with a link", async () => {
    show({ search: false, filters: PIERS, rows: [row("a", "Swan", { pier: "North" }), row("b", "Heron", { pier: "South" })] }, "?f.pier=North");
    expect(await screen.findByText("1 of 2 boats")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove the Pier filter" }));
    expect(await screen.findByText("2 boats")).toBeInTheDocument();
  });

  it("several picks are named on the chip and, when nothing matches, in the sentence: three, then how many more", async () => {
    const five = ["A", "B", "C", "D", "E"];
    show({ filters: PIERS, rows: five.map((p) => row(p, "Boat " + p, { pier: p })) }, "?q=zeppelin&" + five.map((p) => "f.pier=" + p).join("&"));
    expect(await screen.findByText("No boats match “zeppelin”, Pier: A, B, C or 2 more.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pier: 5 picked (A, B, C or 2 more). Change" })).toBeInTheDocument();
  });

  it("very long words and values are cut in the sentence, never in half an emoji", async () => {
    show({ filters: PIERS, rows: [row("a", "Swan")] }, `?q=${"🛶".repeat(300)}&f.pier=${"p".repeat(3000)}`);
    const said = await screen.findByText(/^No boats match/);
    expect(said.textContent).toBe(`No boats match “${"🛶".repeat(80)}…”, Pier: ${"p".repeat(60)}….`);
  });

  it("words that fit are not marked as cut: 80 emoji are 80 letters", async () => {
    show({ search: true, rows: [row("a", "Swan")] }, "?q=" + "🛶".repeat(80));
    expect((await screen.findByText(/^No boats match/)).textContent).toBe(`No boats match “${"🛶".repeat(80)}”.`);
  });

  it("a pick no row holds any more is in the menu with 0, and can be taken off", async () => {
    show({ filters: PIERS, rows: [row("a", "Swan", { pier: "North" })] }, "?f.pier=Gone&f.pier=North&f.pier=Gone");
    await userEvent.click(await screen.findByRole("button", { name: /^Pier: 2 picked/ }));
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: /Gone\s*0/ }));
    await waitFor(() => expect(picks()).toEqual(["North"]));
  });
});

describe("many values and odd ones", () => {
  it("a filter's menu shows the first hundred, those picked, and how many more there are", async () => {
    show({ filters: PIERS, rows: Array.from({ length: 1000 }, (_, i) => row("k" + i, "Boat " + i, { pier: "P" + String(i).padStart(4, "0") })) }, "?f.pier=P0900");
    await userEvent.click(await screen.findByRole("button", { name: "Pier: P0900. Change" }));
    expect(await screen.findAllByRole("menuitemcheckbox")).toHaveLength(VALUES_SHOWN + 1);
    expect(screen.getByRole("menuitemcheckbox", { name: /P0900\s*1/ })).toBeChecked();
    expect(within(screen.getByRole("menu")).getByText("900 more. Search finds them by name.")).toBeInTheDocument();
  });

  it("values the tool did not name come after those it did; each once", () => {
    const rows = [row("a", "1", { pier: "South" }), row("b", "2", { pier: "West" }), row("c", "3", { pier: "West" }), row("d", "4", { pier: "East" })];
    expect(filterValues(rows, { key: "pier", label: "Pier", values: ["North", "South", "North"] })).toEqual([
      { value: "North", count: 0 }, { value: "South", count: 1 }, { value: "West", count: 2 }, { value: "East", count: 1 }]);
  });

  it("values held by as many rows go by their numbers: 2 before 10", () => {
    const rows = ["Pier 10", "Pier 2", "Pier 1"].map((p) => row(p, p, { pier: p }));
    expect(filterValues(rows, { key: "pier", label: "Pier" }).map((v) => v.value)).toEqual(["Pier 1", "Pier 2", "Pier 10"]);
  });

  it("filters named like an object's own parts hold nothing they were not sent", () => {
    expect(filterValues([row("a", "Swan")], { key: "constructor", label: "Kind" })).toEqual([]);
    const got = readPicked(new URLSearchParams("f.__proto__=x"), [{ key: "__proto__", label: "Odd" }]);
    expect(Object.entries(got)).toEqual([["__proto__", ["x"]]]);
  });

  it("a pick that would make the address too long to open again is not taken, and says so", async () => {
    const long = ["a", "b", "c"].map((c) => c.repeat(2500));
    show({ filters: PIERS, rows: long.map((p, i) => row("k" + i, "Boat " + i, { pier: p })) });
    await userEvent.click(await screen.findByRole("button", { name: "Filter by Pier" }));
    for (const n of [0, 1, 2]) await userEvent.click((await screen.findAllByRole("menuitemcheckbox"))[n]);
    expect(await screen.findByText(/as much as one filter address can hold/)).toBeInTheDocument();
    expect(picks()).toEqual(long.slice(0, 2));
    // Taking one off always works.
    await userEvent.click(screen.getAllByRole("menuitemcheckbox")[0]);
    await waitFor(() => expect(picks()).toEqual([long[1]]));
  });
});

it("20,000 rows with a long text each are searched in a moment", () => {
  const rows = Array.from({ length: 20_000 }, (_, i) => ({ ...row("k" + i, "Boat " + i, { pier: "P" + (i % 7) }), line: "calm water ".repeat(20) + i }));
  const hay = rows.map(haystack);
  const t0 = performance.now();
  for (const q of ["b", "bo", "boat 1999", "nothing like it", "x".repeat(200)]) narrow(rows, hay, q, { pier: ["P1", "P2"] });
  // Generous: this machine runs other work beside the tests.
  expect(performance.now() - t0).toBeLessThan(1500);
});
