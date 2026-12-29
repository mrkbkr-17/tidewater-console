import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { cleanPage } from "@/lib/page-shape";
import type { BoardPanel, BoardRow } from "@/lib/plugins";
import { Board } from "./board";
import { BARS_MAX, inkColour, pickView, Words } from "./board-d";

// Layout D kinds (contract section 4, "Dashboard board").
// Made-up buckets and numbers only.

function draw(rows: BoardRow[], onOpen = vi.fn(), run = vi.fn()) {
  render(<MemoryRouter><Board rows={rows} plugin="s3" onOpen={onOpen} run={run} /></MemoryRouter>);
  return { onOpen, run };
}
const one = (p: BoardPanel) => [{ panels: [p] }];
/** A page as a tool would send it, through the console's own reader first (as every page is). */
const cleaned = (panels: unknown[], extra: Record<string, unknown> = {}) =>
  (cleanPage({ kind: "summary", title: "S3", board: [{ panels, ...extra }] })!.board || []) as BoardRow[];

const PLAN = { key: "glacier", label: "Plan it", plan: { action: "archive", bucket: "demo-old" } };
const TILE: BoardPanel = {
  kind: "tile", key: "forecast", label: "Month forecast", value: "$29", of: "$60", corner: "+16.6%",
  series: [1, 2, 3, 4], line: "fastest `demo-models`",
  pop: {
    title: "Month forecast", value: "$29", unit: "forecast for December", line: "$27.40 a month at today's rate",
    aside: { kind: "budget", key: "b", label: "Budget $29 of $60", spent: 27.4, forecast: 29, of: 60, line: "Spent so far · forecast · room left" },
    rows: [
      { panels: [{ kind: "stacked", key: "added", title: "What added to the monthly rate", from: "Nov 18", to: "today", end: "+$4.30",
        series: [{ label: "demo-models", ink: "c1", points: [0, 1, 2] }, { label: "demo-crm", ink: "c2", points: [0, 1, 1] }] }] },
      { panels: [{ kind: "cards", key: "each", items: [{ title: "demo-old", figures: [{ value: 140, line: "days since a read", tone: "attention" }],
        button: { label: "Plan it", primary: true, action: PLAN } }] },
      { kind: "figures", key: "f", title: "Help", rows: [{ label: "Read more", figure: "", button: { label: "Open it", open: "/v1/pages/help" } }] }] },
    ],
  },
};

describe("tiles and their pop-up cards", () => {
  it("draws the number, its corner, a trend line and words with a monospace name", () => {
    draw(one(TILE));
    const t = screen.getByTestId("tile");
    expect(within(t).getByTestId("tile-value")).toHaveTextContent("$29of $60");
    expect(within(t).getByTestId("tile-corner")).toHaveTextContent("+16.6%");
    expect(within(t).getByRole("img", { name: "Month forecast: trend" })).toBeInTheDocument();
    expect(within(t).getByText("demo-models").tagName).toBe("CODE");
  });

  it("opens its pop-up card without a request: head, aside and rows of panels", () => {
    const { onOpen } = draw(one(TILE));
    fireEvent.click(screen.getByRole("button", { name: /Month forecast: \$29\. Open for more/ }));
    const pop = screen.getByTestId("pop");
    expect(within(pop).getByTestId("pop-value")).toHaveTextContent("$29forecast for December");
    expect(within(pop).getByTestId("budget-spent")).toBeInTheDocument();
    expect(within(pop).getAllByTestId("stacked-layer")).toHaveLength(2);
    expect(within(pop).getByTestId("card-item")).toHaveTextContent("140days since a read");
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("a plan button in the pop-up closes it and starts the plan; a page button opens that page", () => {
    const { run, onOpen } = draw(one(TILE));
    fireEvent.click(screen.getByTestId("tile"));
    fireEvent.click(within(screen.getByTestId("pop")).getByRole("button", { name: "Plan it" }));
    expect(run).toHaveBeenCalledWith(PLAN);
    expect(screen.queryByTestId("pop")).toBeNull();
    fireEvent.click(screen.getByTestId("tile"));
    fireEvent.click(within(screen.getByTestId("pop")).getByRole("button", { name: "Open it" }));
    expect(onOpen).toHaveBeenCalledWith("/v1/pages/help", "Open it");
    expect(screen.queryByTestId("pop")).toBeNull();
  });

  it("a tile without a pop-up is no button, and a tile inside a pop-up never opens a second card", () => {
    const inner: BoardPanel = { kind: "tile", key: "in", label: "Inner", value: 3, pop: { title: "Nested", rows: [] } };
    draw(one({ ...TILE, pop: { title: "Outer", rows: [{ panels: [inner] }] } }));
    fireEvent.click(screen.getByRole("button", { name: /Month forecast/ }));
    const pop = screen.getByTestId("pop");
    expect(within(pop).getByRole("group", { name: "Inner" })).toBeInTheDocument();
    expect(within(pop).queryByRole("button", { name: /Inner/ })).toBeNull();
  });

  it("a tile's segments draw one part each in its tone; amber value for attention", () => {
    draw(one({ kind: "tile", key: "x", label: "Exposure", value: 92, of: 100, tone: "attention",
      segments: [{ label: "safe", tone: "ok" }, { label: "shared", tone: "attention" }] }));
    expect(screen.getByRole("img", { name: "Exposure: safe, shared" }).children).toHaveLength(2);
    expect(screen.getByTestId("tile-value")).toHaveClass("text-warn");
  });

  it("a row of tiles gets wider cells (one a line on a phone)", () => {
    draw([{ panels: [TILE, { ...TILE, key: "b" }, { ...TILE, key: "c" }] }]);
    expect(screen.getByTestId("board").querySelector(".board-small")).toHaveStyle({ gridTemplateColumns: "repeat(auto-fit, minmax(min(13.75rem, 100%), 1fr))" });
  });
});

describe("the other layout D kinds", () => {
  it("budget: spent, forecast hatched, and amber with the limit marked when the forecast is over", () => {
    draw(one({ kind: "budget", key: "b", label: "Budget", spent: 50, forecast: 80, of: 60, line: "Over by $20" }));
    expect(screen.getByTestId("budget-spent")).toHaveStyle({ width: "62.5%" });
    expect(screen.getByTestId("budget-forecast")).toHaveStyle({ width: "37.5%" });
    expect(screen.getByTestId("budget-limit")).toBeInTheDocument();
    expect(screen.getByText("Over by $20").parentElement).toHaveClass("text-warn");
  });

  it("stacked: a day any series lacks is left out; under two days says so", () => {
    draw(one({ kind: "stacked", key: "s", title: "Added", series: [{ label: "a", points: [1, null, 3] }, { label: "b", points: [1, 2, 3] }] }));
    expect(screen.getAllByTestId("stacked-layer")).toHaveLength(2);
    expect(screen.getAllByTestId("stacked-layer")[0].getAttribute("d")!.split("L")).toHaveLength(4);
  });

  it("stacked with too few days shows the tool's empty words", () => {
    draw(one({ kind: "stacked", key: "s", title: "Added", empty: "Back tomorrow.", series: [{ label: "a", points: [1] }] }));
    expect(screen.getByText("Back tomorrow.")).toBeInTheDocument();
  });

  it("lanes: a bucket not read yet has words and no dot, never a zero; the zone is shaded; dots grow with size", () => {
    draw(one({ kind: "lanes", key: "l", title: "Days since a read", max: 240, zone: { from: 90, label: "forgotten after 90 days" },
      ticks: [{ at: 0, label: "0d" }, { at: 90, label: "90d" }, { at: 240, label: "240d" }, { at: 999, label: "far" }],
      rows: [{ label: "demo-a", value: 212, display: "212d", size: 1 }, { label: "demo-b", value: 3, display: "3d", size: 100 },
        { label: "demo-c", value: null, display: "not read yet" }] }));
    expect(screen.getAllByTestId("lane-dot")).toHaveLength(2);
    expect(screen.getByText("not read yet")).toBeInTheDocument();
    expect(screen.getByTestId("lanes-zone")).toHaveStyle({ left: "37.5%" });
    const [a, b] = screen.getAllByTestId("lane-dot");
    expect(parseInt(b.style.width)).toBeGreaterThan(parseInt(a.style.width));
    expect(screen.queryByText("far")).toBeNull();
    expect(screen.getByText("forgotten after 90 days")).toBeInTheDocument();
  });

  it("bars: switches pick the view in place, parts stack, last year stands beside, a column opens its page", () => {
    const col = (label: string, v: number) => ({ label, value: v, ghost: v / 2, open: `/v1/pages/month/${label}` });
    const { onOpen } = draw(one({ kind: "bars", key: "h", title: "History",
      switches: [{ key: "metric", label: "Measure", items: [{ key: "data", label: "Data" }, { key: "cost", label: "Cost" }] }],
      views: [
        { when: { metric: "data" }, readouts: [{ value: "+0.87", unit: "TB", line: "grown in 12 months" }], columns: [col("Jan", 1), col("Feb", 2)],
          legend: [{ label: "End of month" }, { label: "Same month last year", ghost: true }] },
        { when: { metric: "cost" }, readouts: [{ value: "$29", line: "this month" }], columns: [{ label: "Dec", parts: [{ value: 1, ink: "c1" }, { value: 2, tone: "broken" }] }] },
      ] }));
    expect(screen.getByTestId("readouts")).toHaveTextContent("+0.87TBgrown in 12 months");
    expect(screen.getAllByTestId("bar-ghost")).toHaveLength(2);
    fireEvent.click(screen.getByRole("listitem", { name: "Feb" }));
    expect(onOpen).toHaveBeenCalledWith("/v1/pages/month/Feb", "Feb");
    fireEvent.click(screen.getByRole("button", { name: "Cost" }));
    expect(screen.getByTestId("readouts")).toHaveTextContent("$29this month");
    expect(screen.getAllByTestId("bar-part")).toHaveLength(2);
    expect(screen.queryAllByTestId("bar-ghost")).toHaveLength(0);
  });

  it("bars draw the last 120 columns and an axis in place of labels", () => {
    const columns = Array.from({ length: 130 }, (_, i) => ({ label: `h${i}`, value: i }));
    draw(one({ kind: "bars", key: "t", title: "Traffic", views: [{ columns, axis: ["yesterday", "now"] }] }));
    expect(screen.getByTestId("bars-columns").children).toHaveLength(BARS_MAX);
    expect(screen.getByRole("listitem", { name: "h129" })).toBeInTheDocument();
    expect(screen.queryByRole("listitem", { name: "h0" })).toBeNull();
    expect(screen.getByText("yesterday")).toBeInTheDocument();
  });

  it("pickView: the first view whose picks all match, else the first", () => {
    const vs: { when?: Record<string, string>; n: number }[] = [{ when: { a: "1", b: "x" }, n: 1 }, { when: { a: "2" }, n: 2 }, { n: 3 }];
    expect(pickView(vs, { a: "2", b: "x" })?.n).toBe(2);
    expect(pickView(vs, { a: "9" })?.n).toBe(3);
    expect(pickView(vs.slice(0, 1), { a: "9" })?.n).toBe(1);
  });

  it("segmented bars: the checks are numbered, a bucket needing attention is amber, one opens its page", () => {
    const { onOpen } = draw(one({ kind: "segbars", key: "e", title: "Every bucket", names: ["Public blocked", "TLS only"],
      items: [{ label: "demo-a", segments: [{ label: "Public blocked", tone: "ok" }, { label: "TLS only", tone: "ok" }] },
        { label: "demo-b", tone: "attention", open: "/v1/pages/bucket/demo-b", segments: [{ label: "Public blocked", tone: "ok" }, { label: "TLS only", tone: "attention" }] }] }));
    expect(screen.getByTestId("segbars-names")).toHaveTextContent("1. Public blocked2. TLS only");
    expect(screen.getAllByTestId("segbar")[1]).toHaveAttribute("data-tone", "attention");
    expect(screen.getByRole("img", { name: "demo-b: 1. Public blocked, 2. TLS only" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /demo-b/ }));
    expect(onOpen).toHaveBeenCalledWith("/v1/pages/bucket/demo-b", "demo-b");
  });

  it("events: newest first as sent, amber dot for changes made outside, the tool's words when empty", () => {
    draw([{ panels: [{ kind: "events", key: "a", title: "Recent activity", corner: "90 days free",
      items: [{ text: "Versioning off by hand on `demo-a`", at: "11:02", tone: "attention" }, { text: "Set tiers", at: "Dec 16" }] }] },
    { panels: [{ kind: "events", key: "b", title: "Quiet", items: [], empty: "Nothing yet." }] }]);
    const ev = screen.getAllByTestId("event");
    expect(ev[0]).toHaveAttribute("data-tone", "attention");
    expect(within(ev[0]).getByText("demo-a").tagName).toBe("CODE");
    expect(screen.getByText("Nothing yet.")).toBeInTheDocument();
    expect(screen.getByTestId("panel-corner")).toHaveTextContent("90 days free");
  });

  it("every new kind says what it cannot read instead of numbers", () => {
    const m = { line: "Can't read the access logs yet" };
    draw([{ panels: [
      { kind: "tile", key: "1", label: "A", value: 0, missing: m }, { kind: "budget", key: "2", spent: 0, of: 1, missing: m },
      { kind: "stacked", key: "3", series: [], missing: m }, { kind: "lanes", key: "4", max: 1, rows: [], missing: m },
      { kind: "bars", key: "5", views: [], missing: m }, { kind: "segbars", key: "6", items: [], missing: m },
      { kind: "cards", key: "7", items: [], missing: m }, { kind: "events", key: "8", items: [], missing: m },
    ] as BoardPanel[] }]);
    expect(screen.getAllByText("Can't read the access logs yet")).toHaveLength(8);
    expect(screen.queryByTestId("tile-value")).toBeNull();
  });

  it("a note reads over, title and line", () => {
    draw(one({ kind: "note", key: "n", over: "Fastest", title: "`demo-models` +112 GB" }));
    expect(screen.getByTestId("note")).toHaveTextContent("Fastestdemo-models +112 GB");
  });
});

describe("extensions of the older kinds", () => {
  it("a hero range with a forecast draws it dashed, with its end words and a legend", () => {
    draw(one({ kind: "hero", key: "c", label: "Cost trend", value: "$27.40", legend: "Actual",
      ranges: [{ key: "30d", label: "30d", series: [1, 2, 3], forecast: { points: [4, 5], label: "Forecast", end: "$29 by Dec 31" } }] }));
    expect(screen.getByTestId("trend-forecast")).toBeInTheDocument();
    expect(screen.getByTestId("hero-forecast-end")).toHaveTextContent("$29 by Dec 31");
    expect(screen.getByTestId("hero-legend")).toHaveTextContent("ActualForecast");
  });

  it("a hero with number: false keeps its label, line, ranges and chart, without the number", () => {
    const hero = { kind: "hero", key: "c", label: "Size", value: "2.1 TB", number: false, line: "Read this morning",
      ranges: [{ key: "7d", label: "7d", series: [1, 2] }, { key: "30d", label: "30d", series: [1, 2, 3] }] };
    expect((cleaned([hero])[0].panels[0] as { number?: boolean }).number).toBe(false);
    draw(one(hero as unknown as BoardPanel));
    expect(screen.queryByTestId("hero-value")).toBeNull();
    expect(screen.queryByText(/2\.1 TB/)).toBeNull();
    expect(screen.getByTestId("hero-line")).toHaveTextContent("Read this morning");
    expect(screen.getByRole("group", { name: "Size: range" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Size, 30d" })).toBeInTheDocument();
  });

  it("a hero without a forecast draws as before", () => {
    draw(one({ kind: "hero", key: "c", label: "Size", value: 1, ranges: [{ key: "7d", label: "7d", series: [1, 2] }] }));
    expect(screen.queryByTestId("trend-forecast")).toBeNull();
    expect(screen.queryByTestId("hero-legend")).toBeNull();
  });

  it("figures rows carry their own button and the card a green corner", () => {
    const { run } = draw(one({ kind: "figures", key: "s", title: "Save money", corner: "$11.20 / mo", corner_tone: "ok",
      rows: [{ label: "Move to Glacier", line: "`demo-old` · no reads in 140 days", figure: "$3.10", tone: "ok", button: { label: "Plan it", action: PLAN } }] }));
    expect(screen.getByTestId("panel-corner")).toHaveClass("text-ok");
    fireEvent.click(screen.getByRole("button", { name: "Plan it" }));
    expect(run).toHaveBeenCalledWith(PLAN);
  });

  it("ranked rows take a bucket's ink", () => {
    draw(one({ kind: "ranked", key: "g", switch: [{ key: "g", label: "Growth", title: "Growth by bucket",
      rows: [{ label: "demo-a", value: 5, display: "+5 GB", ink: "c3" }] }] }));
    // The ink's dot before the name (jsdom cannot read a colour made of CSS variables, so the dot is what is checked).
    expect(screen.getByText("demo-a").parentElement!.querySelector("i[aria-hidden]")).toBeInTheDocument();
  });

  it("a row's widths share a wide screen; widths that do not fit the row are ignored", () => {
    const a: BoardPanel = { kind: "note", key: "a", title: "A" }, b: BoardPanel = { kind: "note", key: "b", title: "B" };
    draw([{ panels: [a, b], widths: [2, 1] }]);
    expect(screen.getByTestId("board-shared").style.getPropertyValue("--cols")).toBe("minmax(0,2fr) minmax(0,1fr)");
  });

  it("ignores widths that do not match the panels", () => {
    const a: BoardPanel = { kind: "note", key: "a", title: "A" }, b: BoardPanel = { kind: "note", key: "b", title: "B" };
    draw([{ panels: [a, b], widths: [2, 1, 1] }, { panels: [a, b], widths: [0, 1] }]);
    expect(screen.queryByTestId("board-shared")).toBeNull();
  });
});

describe("the page's check pill", () => {
  it("is amber and starts its plan on a tap; green and plain without an action", async () => {
    const { OwnPills } = await import("./header-pills");
    const run = vi.fn();
    const { rerender } = render(<MemoryRouter><OwnPills head={{ check: { text: "1 bucket off the recipe", tone: "attention", action: PLAN } }} run={run} /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: "1 bucket off the recipe" }));
    expect(run).toHaveBeenCalledWith(PLAN);
    expect(screen.getByTestId("check-pill")).toHaveAttribute("data-tone", "warn");
    rerender(<MemoryRouter><OwnPills head={{ check: { text: "All match the recipe", tone: "ok" } }} run={run} /></MemoryRouter>);
    expect(screen.queryByRole("button", { name: "All match the recipe" })).toBeNull();
    expect(screen.getByTestId("check-pill")).toHaveAttribute("data-tone", "ok");
  });

  it("the reader keeps a check pill only with words, and its action only with a plan", () => {
    const doc = cleanPage({ kind: "summary", title: "S3", head: { check: { text: "1 off", action: { label: "x" } } } })!;
    expect(doc.head!.check).toEqual({ text: "1 off" });
    expect(cleanPage({ kind: "summary", title: "S3", head: { check: { tone: "ok" } } })!.head!.check).toBeUndefined();
  });
});

describe("inks and words", () => {
  it("c1 to c8 are the categorical set; status only through tones", () => {
    expect(inkColour("c1")).toBe("rgb(var(--cat-1))");
    expect(inkColour("c8")).toBe("rgb(var(--cat-8))");
    expect(inkColour(undefined, "attention")).toBe("rgb(var(--warn-solid))");
    expect(inkColour("c9")).toBe("rgb(var(--cat-1))");
  });

  it("an odd backtick is shown as written", () => {
    render(<Words text={"a `b` c `d"} />);
    expect(screen.getByText("b").tagName).toBe("CODE");
    expect(screen.getByText(/c `d/)).toBeInTheDocument();
  });
});

describe("the console's reader keeps only sound layout D parts", () => {
  it("cleans a tile's pop-up rows, leaves out unknown kinds inside it and keeps the rest", () => {
    const rows = cleaned([{ kind: "tile", label: "T", value: 1, series: [1, "x", 3], pop: { title: "P", aside: { kind: "nope" },
      rows: [{ panels: [{ kind: "nope" }, { kind: "note", title: "kept" }, null] }, "bad"] } }]);
    const t = rows[0].panels[0] as Extract<BoardPanel, { kind: "tile" }>;
    expect(t.series).toEqual([1, null, 3]);
    expect(t.pop!.aside).toBeUndefined();
    expect(t.pop!.rows).toHaveLength(1);
    expect(t.pop!.rows[0].panels.map((p) => p.kind)).toEqual(["note"]);
  });

  it("a pop-up without a title is left out; the tile still draws", () => {
    const rows = cleaned([{ kind: "tile", label: "T", value: 1, pop: { rows: [] } }]);
    expect((rows[0].panels[0] as { pop?: unknown }).pop).toBeUndefined();
  });

  it("budget needs spent and of sent, a number or not; bars views and switches are cleaned; widths keep numbers only", () => {
    const rows = cleaned([
      { kind: "budget", of: 60 }, { kind: "budget", spent: "lots", of: 60 },
      { kind: "bars", switches: [{ key: "m", label: "M", items: [{ key: "a", label: "A" }, { key: "a", label: "again" }, { label: "no key" }] }],
        views: [{ when: { m: 5 }, columns: [{ label: "Jan", value: "x", parts: [{ value: 1 }, { value: "y" }] }, { value: 1 }] }, "bad"] },
    ], { widths: [2, "x"] });
    expect(rows[0].panels.map((p) => p.kind)).toEqual(["budget", "bars"]);
    expect(rows[0].panels[0]).toMatchObject({ spent: null, of: 60 });
    const bars = rows[0].panels[1] as Extract<BoardPanel, { kind: "bars" }>;
    expect(bars.switches![0].items).toEqual([{ key: "a", label: "A" }]);
    expect(bars.views).toHaveLength(1);
    expect(bars.views[0].when).toBeUndefined();
    expect(bars.views[0].columns).toEqual([{ label: "Jan", parts: [{ value: 1 }, { value: null }] }]);
    expect(rows[0].widths).toEqual([2]);
  });

  it("lanes read null and a bad value alike as not known (never 0)", () => {
    const rows = cleaned([{ kind: "lanes", max: 240, rows: [{ label: "a", value: null }, { label: "b", value: "x" }, { label: "c", value: 4 }, { value: 1 }] }]);
    const l = rows[0].panels[0] as Extract<BoardPanel, { kind: "lanes" }>;
    expect(l.rows.map((r) => r.value)).toEqual([undefined, undefined, 4]);
  });

  it("hero forecast, figures row buttons and ranked inks pass the reader", () => {
    const rows = cleaned([
      { kind: "hero", label: "Cost", legend: "Actual", ranges: [{ key: "30d", label: "30d", series: [1, 2], forecast: { points: [3, "x"], end: "$29" } }] },
      { kind: "figures", title: "Save", corner: "$11", rows: [{ label: "Glacier", figure: "$3", button: { label: "Plan it", action: PLAN, primary: true } }] },
      { kind: "ranked", switch: [{ key: "g", label: "G", title: "Growth", rows: [{ label: "a", value: 1, ink: "c2" }] }] },
    ]);
    const [hero, fig, ranked] = rows[0].panels as [Extract<BoardPanel, { kind: "hero" }>, Extract<BoardPanel, { kind: "figures" }>, Extract<BoardPanel, { kind: "ranked" }>];
    expect(hero.ranges![0].forecast).toEqual({ points: [3, null], end: "$29" });
    expect(fig.rows[0].button).toEqual({ label: "Plan it", action: PLAN, primary: true });
    expect(ranked.switch[0].rows[0].ink).toBe("c2");
  });
});
