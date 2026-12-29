import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanPage } from "@/lib/page-shape";
import { forgetPlaces } from "@/lib/places";
import {
  bands, chartsUrl, cleanCharts, EVENTS_MAX, fullTime, METRICS_MAX, nearest, POINTS_MAX, reading, stats, timeLabel, UNREADABLE_CHARTS,
  windowEvents, type ChartsMetric,
} from "@/lib/charts-shape";
import type { BoardKpis, BoardRow } from "@/lib/plugins";
import { Board } from "./board";
import { leftOutWords } from "@/lib/cant-show";
import { axisNumber, DRAWN_MAX, KpiSpark, MetricChart } from "./charts-over-time";

// Charts over time and the Health KPI cards (contract section 4, "Health and charts over time"). Made-up lamps and numbers only.

// A card left open is kept for the visit (Back and a reload open it again): each test is a visit of its own.
afterEach(() => { vi.unstubAllGlobals(); forgetPlaces(); });

const H = 3600e3;
const TO = Date.UTC(2026, 11, 18, 3, 0);
const FROM = TO - 24 * H;
const iso = (t: number) => new Date(t).toISOString();
/** A made-up metric: one point every 6 minutes over [a, b]; gen gives a value or null. */
function points(a: number, b: number, gen: (t: number, i: number) => number | null) {
  const out: [string, number | null][] = [];
  for (let t = a, i = 0; t <= b; t += (b - a) / 240, i++) out.push([iso(t), gen(t, i)]);
  return out;
}
function charts(a = FROM, b = TO, extra: Record<string, unknown> = {}) {
  return {
    contract: "v1", kind: "charts", title: "Lamps · all rooms", line: "switch numbers since Nov 20 · kept 15 months", example: true,
    from: iso(a), to: iso(b), off_word: "the hub was offline",
    metrics: [
      { key: "switches", label: "Switches a minute", since: iso(a + 2 * H), points: points(a, b, (t, i) => (t < a + 2 * H ? null : 5 + (i % 7))) },
      { key: "refused", label: "Refused", unit: "%", warn: 2, points: points(a, b, (_t, i) => (i === 120 ? 6 : 0.7)) },
      { key: "power", label: "Power drawn", unit: "kW", ink: "c2", points: points(a, b, (t) => (t > a + 10 * H && t < a + 11 * H ? null : 1.25)) },
      { key: "healthy", label: "Bulbs healthy", unit: "%", top: 100, points: points(a, b, () => 100) },
    ],
    events: [
      { at: iso(a + 12 * H), text: "Refused switches jumped to 6%", line: "`hall` · an old code", tone: "attention" },
      { at: iso(a + 18 * H), text: "Lamps switched on for the evening", routine: true },
      { at: iso(a - 48 * H), text: "Before the window" },
    ],
    ...extra,
  };
}

const KPIS: BoardKpis = {
  kind: "kpis", key: "use", title: "Health · use", note: "last 24 hours · dashed line = when we warn", charts: "/v1/pages/energy/charts",
  items: [
    { key: "switches", label: "Switches a minute", value: 9, line: "peak 14", series: [1, 2, 3, 2] },
    { key: "refused", label: "Refused", value: "0.8", unit: "%", warn: 0.85, line: "warn over 2%", series: [0.5, 0.7, 0.6, 0.9] },
    { key: "power", label: "Power drawn", value: "1.2", unit: "kW", series: [1, null, 2] },
    { label: "Spare bulbs", value: 2, tone: "attention", metric: "healthy" },
  ],
};

function api(answer: (url: string) => unknown | Response) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    calls.push(url);
    const a = answer(url);
    return a instanceof Response ? a : new Response(JSON.stringify(a), { status: 200, headers: { "Content-Type": "application/json" } });
  }));
  return calls;
}
function draw(rows: BoardRow[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={qc}><MemoryRouter><Board rows={rows} plugin="lamps" onOpen={vi.fn()} /></MemoryRouter></QueryClientProvider>);
}
const one = (p: BoardKpis) => [{ panels: [p] }] as BoardRow[];
const q = (url: string) => new URL(url, "http://x").searchParams;

async function openView(answer: (url: string) => unknown = () => charts()) {
  const calls = api(answer);
  draw(one(KPIS));
  fireEvent.click(screen.getByRole("button", { name: "Charts over time ›" }));
  const view = await screen.findByTestId("charts-view");
  await within(view).findAllByTestId("metric-chart");
  return { calls, view };
}

describe("the charts page reader", () => {
  it("keeps only a charts page, its sound metrics, points in time order and its events", () => {
    expect(cleanCharts({ kind: "summary" })).toBeNull();
    expect(cleanCharts([])).toBeNull();
    const doc = cleanCharts({
      kind: "charts", title: 5, ranges: ["90d", "1h", "2y", 3], range: "1h", from: "2026-12-18T00:00:00Z", to: "2026-12-17T00:00:00Z",
      metrics: [
        { key: "a", points: [["2026-12-18T02:00:00Z", 2], ["2026-12-18T01:00:00Z", "x"], ["soon", 3], "odd", [Infinity, 1]], warn: "2", top: -1, since: "never", unit: "", tone: "loud" },
        { key: "a", label: "twice", points: [] }, { label: "no key", points: [] }, { key: "b", label: "B", points: "no" }, null,
        { key: "c", label: "C", points: [[Date.UTC(2026, 0, 1), 1]], ink: "c3", tone: "ok", warn: 4, top: 9, since: "2026-01-01", line: "made up" },
      ],
      events: [{ at: "2026-12-18T01:00:00Z", text: "ok", routine: "yes", tone: "broken", ink: "c1", line: "l" }, { at: "x", text: "no" }, { text: "no time" }, 7],
      off_word: "", empty: "Nothing yet.", example: "yes",
    })!;
    expect(doc.title).toBe("5");
    expect(doc.ranges).toEqual(["1h", "90d"]);
    expect(doc.range).toBe("1h");
    expect(doc.from).toBeUndefined();
    expect(doc.metrics.map((m) => m.key)).toEqual(["a", "c"]);
    const [a, c] = doc.metrics;
    expect(a.label).toBe("a");
    expect(a.points.map((p) => p.v)).toEqual([null, 2]);
    expect([a.warn, a.top, a.since, a.unit, a.tone]).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect([c.ink, c.tone, c.warn, c.top, c.line, typeof c.since]).toEqual(["c3", "ok", 4, 9, "made up", "number"]);
    expect(doc.events).toEqual([{ at: Date.parse("2026-12-18T01:00:00Z"), text: "ok", tone: "broken", ink: "c1", line: "l" }]);
    expect([doc.off_word, doc.empty, doc.example]).toEqual([undefined, "Nothing yet.", undefined]);
    const d2 = cleanCharts({ kind: "charts", metrics: "x", events: {}, range: "2y", ranges: [], from: "2026-12-17T00:00:00Z", to: "2026-12-18T00:00:00Z", off_word: "paused", example: true })!;
    expect([d2.ranges.length, d2.range, d2.from! < d2.to!, d2.off_word, d2.example, d2.title]).toEqual([6, undefined, true, "paused", true, ""]);
  });

  it("counts the metrics and events it leaves out, as a page does: objects only, never a key twice, a blank or a point", () => {
    const n = (more: object) => cleanCharts({ kind: "charts", ...more })!.leftOut;
    const ok = { key: "a", label: "A", points: [["soon", 1], "x", [iso(TO), "many"]] };
    expect(n({ metrics: [ok, { ...ok }, null, "x"], events: [null, "x", { at: iso(TO), text: "Fine", glow: 1 }], leftOut: 7 })).toBeUndefined();
    expect(n({ metrics: [ok, { label: "no key", points: [] }, { key: "b" }], events: [{ at: "soon", text: "x" }, { at: iso(TO) }] })).toBe(4);
  });

  it("keeps at most the last points, metrics and events it can draw", () => {
    const many = Array.from({ length: POINTS_MAX + 10 }, (_, i) => [FROM + i * 1000, i]);
    const doc = cleanCharts({ kind: "charts", metrics: Array.from({ length: METRICS_MAX + 3 }, (_, i) => ({ key: `m${i}`, points: many })),
      events: Array.from({ length: EVENTS_MAX + 5 }, (_, i) => ({ at: FROM + i, text: "e" })) })!;
    expect(doc.metrics).toHaveLength(METRICS_MAX);
    expect(doc.metrics[0].points).toHaveLength(POINTS_MAX);
    expect(doc.metrics[0].points[POINTS_MAX - 1].v).toBe(POINTS_MAX + 9);
    expect(doc.events).toHaveLength(EVENTS_MAX);
  });

  it("asks for a range or a zoomed window", () => {
    expect(chartsUrl("/api/x", { range: "7d" })).toBe("/api/x?range=7d");
    expect(chartsUrl("/api/x?a=1", { from: FROM, to: TO })).toBe(`/api/x?a=1&from=${encodeURIComponent(iso(FROM))}&to=${encodeURIComponent(iso(TO))}`);
  });

  it("reads times, readings and axis numbers plainly", () => {
    const t = new Date(2026, 11, 17, 9, 5).getTime();
    expect(timeLabel(t, 3600e3)).toBe("09:05");
    expect(timeLabel(t, 3 * 86400e3)).toBe("Dec 17 09:05");
    expect(timeLabel(t, 30 * 86400e3)).toBe("Dec 17");
    expect(fullTime(t, t)).toBe("Dec 17 09:05");
    expect([reading(1234.4, "ms"), reading(12.34, "%"), reading(1.234), reading(0.0012, "GB"), reading(null), reading(NaN), reading(2e16)])
      .toEqual(["1,234 ms", "12.3%", "1.23", "0.0012 GB", "—", "—", "2E16"]);
    expect([axisNumber(0), axisNumber(3.42), axisNumber(66.6), axisNumber(2_500_000), axisNumber(NaN)]).toEqual(["0", "3.4", "67", "2.5M", ""]);
  });

  it("counts min, average, max and latest over the window only, never past the largest number", () => {
    const pts = [{ t: 1, v: 4 }, { t: 2, v: null }, { t: 3, v: 2 }, { t: 4, v: 9 }, { t: 9, v: 100 }];
    expect(stats(pts, 0, 5)).toEqual({ min: 2, average: 5, max: 9, latest: 9, count: 3 });
    expect(stats(pts, 5, 6)).toBeNull();
    expect(stats([{ t: 1, v: Number.MAX_VALUE }, { t: 2, v: Number.MAX_VALUE }], 0, 3)!.average).toBe(Number.MAX_VALUE);
  });

  it("draws grey bands before a metric was recorded and where readings are missing", () => {
    const m: ChartsMetric = { key: "m", label: "M", since: 20, points: [10, 20, 30, 40, 50, 60, 70].map((t) => ({ t, v: t === 40 || t === 70 ? null : 1 })) };
    expect(bands(m, 0, 100)).toEqual([{ from: 0, to: 20, why: "since" }, { from: 40, to: 50, why: "off" }, { from: 70, to: 100, why: "off" }]);
    expect(bands(m, 45, 65)).toEqual([{ from: 45, to: 50, why: "off" }]);
    expect(bands({ ...m, since: undefined, points: [{ t: 10, v: null }, { t: 20, v: null }, { t: 90, v: 1 }] }, 0, 50))
      .toEqual([{ from: 10, to: 50, why: "off" }]);
    expect(bands({ ...m, since: 60, points: [{ t: 10, v: null }, { t: 50, v: 1 }] }, 0, 100)).toEqual([{ from: 0, to: 60, why: "since" }]);
    expect(nearest(m.points, 44, 0, 100)).toEqual({ t: 40, v: null });
    expect(nearest(m.points, 44, 80, 100)).toBeNull();
  });

  it("lists events newest first; daily routine ones only up to 24 hours", () => {
    const ev = [{ at: 5, text: "a" }, { at: 9, text: "b", routine: true }, { at: 7, text: "c" }, { at: 99e9, text: "later" }];
    expect(windowEvents(ev, 0, 10).shown.map((e) => e.text)).toEqual(["b", "c", "a"]);
    expect(windowEvents(ev, 0, 2 * 86400e3)).toEqual({ shown: [{ at: 7, text: "c" }, { at: 5, text: "a" }], routine: 1 });
  });
});

describe("Health KPI cards", () => {
  it("draw a heading, four cards with a number, a trend line, the warn level dashed and one line", () => {
    draw(one(KPIS));
    const k = screen.getByTestId("kpis");
    expect(within(k).getByText("Health · use")).toBeInTheDocument();
    expect(within(k).getByText(/dashed line = when we warn/)).toBeInTheDocument();
    expect(within(k).getAllByTestId("kpi")).toHaveLength(4);
    expect(within(k).getAllByTestId("kpi-value")[1]).toHaveTextContent("0.8%");
    expect(within(k).getAllByTestId("kpi-warn")).toHaveLength(1);
    expect(within(k).getByRole("img", { name: "Refused: trend" })).toBeInTheDocument();
    expect(within(k).getAllByTestId("kpi-value")[3]).toHaveClass("text-warn");
    expect(screen.getByRole("button", { name: /^Spare bulbs: 2\. Charts over time/ })).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("without a charts page they are plain cards with no button; button false hides only the button", () => {
    draw([{ panels: [{ ...KPIS, charts: undefined, key: "a", items: [{ label: "Lamps", value: null, series: [1] }] }, { ...KPIS, key: "b", button: false, button_label: "x" }] }]);
    expect(screen.queryByRole("button", { name: "Charts over time ›" })).toBeNull();
    expect(screen.getByRole("group", { name: "Lamps" })).toHaveTextContent("—");
    expect(screen.getAllByRole("button", { name: /Charts over time$/ })).toHaveLength(4);
  });

  it("a charts address the console does not follow gives plain cards", () => {
    draw(one({ ...KPIS, charts: "https://example.com/x" }));
    expect(screen.queryByRole("button", { name: /Charts over time/ })).toBeNull();
  });

  it("are read from a page like every other panel: a title is needed, an item needs a label", () => {
    const page = cleanPage({ kind: "summary", title: "E", board: [{ panels: [
      { kind: "kpis", items: [] }, { kind: "kpis", title: "Health", charts: 4, warn: "x", items: [{ label: "A", warn: "2", series: [1, "x", 2] }, { value: 3 }] }] }] })!;
    const panels = page.board![0].panels as BoardKpis[];
    expect(panels).toHaveLength(1);
    expect(panels[0].charts).toBe("4");
    expect(panels[0].items).toEqual([{ label: "A", series: [1, null, 2] }]);
  });

  it("a flat or short trend still draws", () => {
    render(<KpiSpark series={[2, 2, 2]} label="flat" ink="c1" />);
    expect(screen.getByRole("img", { name: "flat" })).toBeInTheDocument();
  });
});

describe("Charts over time", () => {
  it("a tap on the button opens the big card for the last 24 hours: one chart per metric with min, average, max, latest", async () => {
    const { calls, view } = await openView();
    expect(q(calls[0]).get("range")).toBe("24h");
    expect(calls[0]).toMatch(/^\/api\/v1\/plugins\/lamps\/pages\/energy\/charts\?/);
    expect(screen.getByRole("dialog")).toHaveTextContent("Lamps · all rooms · charts over time");
    expect(within(view).getAllByTestId("metric-chart")).toHaveLength(4);
    const refused = within(view).getByRole("region", { name: "Refused" });
    expect(within(refused).getByTestId("metric-stats")).toHaveTextContent("min0.70%average0.72%max6.00%latest0.70%");
    expect(within(refused).getByTestId("metric-warn")).toBeInTheDocument();
    expect(within(view).getByRole("region", { name: "Power drawn" })).toHaveTextContent("Power drawn · kW");
    expect(within(view).getByTestId("charts-window")).toHaveTextContent(`${fullTime(FROM)} → now · switch numbers since`);
    expect(within(view).getByText("Sample data")).toBeInTheDocument();
    expect(within(view).getByText(/Grey bands: the hub was offline\./)).toBeInTheDocument();
    expect(within(view).getByRole("button", { name: "24h" })).toHaveAttribute("aria-pressed", "true");
    // Events: the one before the window is left out; the daily one shows on 24 hours.
    expect(within(view).getAllByTestId("charts-event").map((e) => e.textContent)).toEqual([
      `Lamps switched on for the evening${fullTime(FROM + 18 * H)}`, `Refused switches jumped to 6%hall · an old code${fullTime(FROM + 12 * H)}`]);
    expect(within(refused).getAllByTestId("metric-event")).toHaveLength(2);
    // Grey bands: not recorded yet on the first chart, the gap on Power drawn.
    expect(within(view).getByRole("region", { name: "Switches a minute" }).querySelector("[data-why=since]")).not.toBeNull();
    expect(within(view).getByRole("region", { name: "Power drawn" }).querySelector("[data-why=off]")).not.toBeNull();
    expect(within(view).getByRole("region", { name: "Bulbs healthy" }).textContent).toContain("100");
  });

  it("a tapped card opens at its own chart, marked", async () => {
    api(() => charts());
    draw(one(KPIS));
    fireEvent.click(screen.getByRole("button", { name: /^Power drawn: 1\.2 kW/ }));
    const view = await screen.findByTestId("charts-view");
    await waitFor(() => expect(within(view).getByRole("region", { name: "Power drawn" })).toHaveClass("border-accent"));
    expect(within(view).getByRole("region", { name: "Refused" })).not.toHaveClass("border-accent");
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /^Spare bulbs: 2/ }));
    const again = await screen.findByTestId("charts-view");
    await waitFor(() => expect(within(again).getByRole("region", { name: "Bulbs healthy" })).toHaveClass("border-accent"));
  });

  it("a range button asks the tool for that range; on 7 days the daily events are counted, not listed", async () => {
    const { calls, view } = await openView((url) => {
      const r = q(url).get("range");
      return r === "7d" ? charts(TO - 7 * 24 * H, TO, { range: "7d" }) : charts();
    });
    fireEvent.click(within(view).getByRole("button", { name: "7d" }));
    await waitFor(() => expect(within(view).getByRole("button", { name: "7d" })).toHaveAttribute("aria-pressed", "true"));
    await waitFor(() => expect(within(view).getByTestId("charts-events")).toHaveTextContent("1 daily ones shown on 24 hours or less"));
    expect(q(calls[calls.length - 1]).get("range")).toBe("7d");
    expect(within(view).getAllByTestId("charts-event")).toHaveLength(1);
  });

  it("one cursor is shared by every chart; it says when a reading is missing or not recorded yet", async () => {
    const { view } = await openView();
    const svgs = within(view).getAllByTestId("metric-svg");
    // happy-dom has no layout: a clientX is read as the chart's own x (44 is the left edge, 926 the width).
    fireEvent.pointerMove(svgs[1], { clientX: 60, pointerType: "mouse" });
    expect(within(view).getAllByTestId("metric-cursor")).toHaveLength(4);
    const values = within(view).getAllByTestId("metric-cursor-value").map((v) => v.textContent);
    expect(values[0]).toBe("not recorded yet");
    expect(values[1]).toBe("0.70%");
    fireEvent.pointerMove(svgs[2], { clientX: 44 + (10.5 / 24) * 874, pointerType: "mouse" });
    expect(within(view).getAllByTestId("metric-cursor-value")[2]).toHaveTextContent("the hub was offline");
    fireEvent.pointerMove(svgs[2], { clientX: 900, pointerType: "mouse" });
    expect(within(view).getAllByTestId("metric-cursor-value")[2]).toHaveTextContent("1.25 kW");
    fireEvent.pointerLeave(svgs[2]);
    expect(within(view).queryAllByTestId("metric-cursor")).toHaveLength(0);
  });

  it("arrows move the cursor from the keyboard; leaving the chart takes it away", async () => {
    const { view } = await openView();
    const svg = within(view).getAllByTestId("metric-svg")[1];
    expect(svg).toHaveAttribute("tabindex", "0");
    expect(svg.getAttribute("aria-label")).toMatch(/^Refused: min 0\.70%, average/);
    fireEvent.keyDown(svg, { key: "ArrowLeft" });
    expect(within(view).getAllByTestId("metric-cursor")).toHaveLength(4);
    fireEvent.keyDown(svg, { key: "ArrowRight" });
    fireEvent.keyDown(svg, { key: "x" });
    fireEvent.blur(svg);
    await waitFor(() => expect(within(view).queryAllByTestId("metric-cursor")).toHaveLength(0));   // once the keyboard is elsewhere
  });

  it("a drag zooms every chart into that window and asks the tool for it; Reset zoom goes back", async () => {
    const zoomed = { from: 0, to: 0 };
    const { calls, view } = await openView((url) => {
      const p = q(url);
      if (p.get("from")) { zoomed.from = Date.parse(p.get("from")!); zoomed.to = Date.parse(p.get("to")!); return charts(zoomed.from, zoomed.to); }
      return charts();
    });
    const svg = within(view).getAllByTestId("metric-svg")[0];
    fireEvent.pointerDown(svg, { clientX: 44 + 874 / 4, pointerType: "mouse", pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 44 + 874 / 2, pointerType: "mouse", pointerId: 1 });
    expect(within(view).getByTestId("metric-drag")).toBeInTheDocument();
    fireEvent.pointerUp(svg, { clientX: 44 + 874 / 2, pointerType: "mouse", pointerId: 1 });
    await waitFor(() => expect(within(view).getByRole("button", { name: "Reset zoom" })).toBeInTheDocument());
    expect(within(view).getByTestId("charts-custom")).toHaveClass("bg-accent");
    expect(within(view).getByRole("button", { name: "24h" })).toHaveAttribute("aria-pressed", "false");
    await waitFor(() => expect(q(calls[calls.length - 1]).get("from")).toBeTruthy());
    expect(Math.abs(zoomed.from - (FROM + 6 * H))).toBeLessThan(60e3);
    expect(Math.abs(zoomed.to - (FROM + 12 * H))).toBeLessThan(60e3);
    expect(within(view).getByTestId("charts-window")).toHaveTextContent(`${fullTime(zoomed.from)} → ${fullTime(zoomed.to)}`);
    fireEvent.click(within(view).getByRole("button", { name: "Reset zoom" }));
    await waitFor(() => expect(within(view).getByRole("button", { name: "24h" })).toHaveAttribute("aria-pressed", "true"));
    expect(within(view).queryByRole("button", { name: "Reset zoom" })).toBeNull();
  });

  it("a drag the browser takes over (a pen that scrolls the page) ends there, and zooms nothing", async () => {
    const { calls, view } = await openView();
    const svg = within(view).getAllByTestId("metric-svg")[0];
    fireEvent.pointerDown(svg, { clientX: 44 + 874 / 4, pointerType: "pen", pointerId: 1 });
    fireEvent.pointerMove(svg, { clientX: 44 + 874 / 2, pointerType: "pen", pointerId: 1 });
    expect(within(view).getByTestId("metric-drag")).toBeInTheDocument();
    fireEvent.pointerCancel(svg, { pointerType: "pen", pointerId: 1 });
    expect(within(view).queryByTestId("metric-drag")).toBeNull();
    fireEvent.pointerUp(svg, { clientX: 44 + 874 * 0.75, pointerType: "pen", pointerId: 1 });
    expect(within(view).queryByRole("button", { name: "Reset zoom" })).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("a click or a tiny drag does not zoom; a tap on a touch screen only moves the cursor", async () => {
    const { calls, view } = await openView();
    const svg = within(view).getAllByTestId("metric-svg")[0];
    fireEvent.pointerUp(svg, { clientX: 300, pointerType: "mouse" });
    fireEvent.pointerDown(svg, { clientX: 300, pointerType: "mouse" });
    fireEvent.pointerUp(svg, { clientX: 305, pointerType: "mouse" });
    fireEvent.pointerDown(svg, { clientX: 300, pointerType: "touch" });
    expect(within(view).getAllByTestId("metric-cursor")).toHaveLength(4);
    expect(within(view).queryByRole("button", { name: "Reset zoom" })).toBeNull();
    expect(calls).toHaveLength(1);
  });

  it("a tool that offers no 24 hours starts on its own range", async () => {
    const { view } = await openView((url) => (q(url).get("range") === "24h" ? charts(FROM, TO, { ranges: ["7d", "30d"], range: "30d" }) : charts(TO - 30 * 24 * H, TO, { ranges: ["7d", "30d"] })));
    await waitFor(() => expect(within(view).getByRole("button", { name: "30d" })).toHaveAttribute("aria-pressed", "true"));
    expect(within(view).queryByRole("button", { name: "24h" })).toBeNull();
  });

  it("says when there is nothing measured, when the tool refuses and when it sends something else", async () => {
    api(() => charts(FROM, TO, { metrics: [], events: [] }));
    draw(one(KPIS));
    fireEvent.click(screen.getByRole("button", { name: "Charts over time ›" }));
    const view = await screen.findByTestId("charts-view");
    expect(view).toHaveTextContent("Nothing measured yet.");
    expect(view).toHaveTextContent("Nothing happened in this window.");
  });

  it("says how many metrics and events it cannot draw; with no chart left, that and not 'nothing measured'", async () => {
    const odd = { metrics: [...charts().metrics, { name: "glow", readings: [] }, { key: "hum" }], events: [{ when: iso(TO), words: "x" }] };
    const { view } = await openView(() => charts(FROM, TO, odd));
    expect(within(view).getAllByTestId("metric-chart")).toHaveLength(4);
    const said = within(view).getAllByText(leftOutWords(3));
    expect(said).toHaveLength(1);
    expect(said[0]).toHaveAttribute("data-tone", "warn");
    cleanup();
    forgetPlaces();
    api(() => charts(FROM, TO, { metrics: [{ name: "glow" }], events: [] }));
    draw(one(KPIS));
    fireEvent.click(screen.getByRole("button", { name: "Charts over time ›" }));
    const blank = await screen.findByTestId("charts-view");
    expect(blank).toHaveTextContent("These charts can’t be shown.");
    expect(blank).not.toHaveTextContent("Nothing measured yet.");
    expect(within(blank).queryByText(leftOutWords(1))).toBeNull();
  });

  it("a refusal or an answer that is not charts is said in words", async () => {
    api(() => ({ kind: "summary", title: "x" }));
    draw(one(KPIS));
    fireEvent.click(screen.getByRole("button", { name: "Charts over time ›" }));
    expect(await screen.findByText(UNREADABLE_CHARTS)).toBeInTheDocument();
  });

  it("a failed later read keeps the charts drawn and says so", async () => {
    let n = 0;
    const { view } = await openView(() => (n++ ? new Response(JSON.stringify({ error: "Lamps: it took too long to answer." }), { status: 504, headers: { "Content-Type": "application/json" } }) : charts()));
    fireEvent.click(within(view).getByRole("button", { name: "1h" }));
    expect(await within(view).findByText(/took too long/)).toBeInTheDocument();
    expect(within(view).getAllByTestId("metric-chart")).toHaveLength(4);
  });
});

describe("one chart", () => {
  const base: ChartsMetric = { key: "m", label: "Made up", points: [] };
  const chart = (m: ChartsMetric, a = 0, b = 100e3) => render(
    <MetricChart m={m} a={a} b={b} width={600} hover={null} setHover={vi.fn()} onZoom={vi.fn()} events={[]} />);

  it("with no readings says so and draws no line", () => {
    chart(base);
    expect(screen.getByTestId("metric-stats")).toHaveTextContent("min—average—max—latest—");
    expect(screen.getByRole("img")).toHaveAccessibleName("Made up: no readings in this window");
    expect(screen.queryByTestId("metric-line")).toBeNull();
  });

  it("draws below 0, a single reading as a dot, and thins long series", () => {
    const pts = Array.from({ length: DRAWN_MAX * 3 }, (_, i) => ({ t: i * 10, v: i === 5 ? null : -5 + (i % 4) }));
    chart({ ...base, points: [...pts, { t: 99e3, v: null }] }, 0, 100e3);
    expect(screen.getAllByTestId("metric-line").length).toBeGreaterThan(0);
    const { container } = render(<MetricChart m={{ ...base, key: "d", points: [{ t: 1, v: null }, { t: 2, v: 3 }, { t: 3, v: null }] }} a={0} b={4}
      width={0} hover={3.9} setHover={vi.fn()} onZoom={vi.fn()} events={[]} offWord="paused" />);
    expect(container.querySelectorAll("circle").length).toBeGreaterThan(0);
    expect(within(container).getByTestId("metric-cursor-value")).toHaveTextContent("paused");
  });

  it("a flat line of zeros still has room above it", () => {
    chart({ ...base, points: [{ t: 0, v: 0 }, { t: 50e3, v: 0 }] });
    expect(screen.getByRole("img").textContent).toContain("0");
  });

  it("all below zero keeps 0 at the top", () => {
    chart({ ...base, points: [{ t: 0, v: -3 }, { t: 50e3, v: -1 }] });
    expect(screen.getByRole("img").textContent).toContain("-3.0");
  });

  it("the cursor box flips left near the right edge and reads the day on long windows", () => {
    render(<MetricChart m={{ ...base, points: [{ t: 0, v: 1 }, { t: 9 * 86400e3, v: 2 }] }} a={0} b={10 * 86400e3}
      width={600} hover={9.9 * 86400e3} setHover={vi.fn()} onZoom={vi.fn()} events={[{ at: 86400e3, text: "x", ink: "c3" }]} />);
    expect(screen.getByTestId("metric-cursor-value")).toHaveTextContent("2.00");
    expect(screen.getByTestId("metric-event")).toBeInTheDocument();
  });

  it("a cursor outside the window is not drawn", () => {
    act(() => { render(<MetricChart m={{ ...base, points: [{ t: 0, v: 1 }] }} a={0} b={10} width={600} hover={50} setHover={vi.fn()} onZoom={vi.fn()} events={[]} />); });
    expect(screen.queryByTestId("metric-cursor")).toBeNull();
  });
});
