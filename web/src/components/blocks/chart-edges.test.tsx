import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import { Board, TrendLine } from "@/components/blocks/board";
import { Spark } from "@/components/blocks/charts";
import { axisNumber, KpiSpark, MetricChart } from "@/components/blocks/charts-over-time";
import { ChartCard, StatCard } from "@/components/blocks/dashboard";
import type { ChartsMetric } from "@/lib/charts-shape";
import { cleanPage } from "@/lib/page-shape";
import type { BoardPanel, PageChart } from "@/lib/plugins";
import { farOff, pickBiggest, pickPeaks, readings, runsOf } from "@/lib/scale";

// Every chart with no data, one reading, gaps, a huge spike or values below 0: it
// draws what was sent, or says in plain words why not. Every tool and number here is made up.

const days = (vals: (number | null)[]): [string, number | null][] => vals.map((v, i) => [`2026-12-${String(i + 1).padStart(2, "0")}`, v]);
const line = (...lists: (number | null)[][]) => ({ key: "c", title: "Heat", unit: "W", series: lists.map((l, i) => ({ label: `Flue ${i + 1}`, points: days(l) })) }) as PageChart;
const bar = (...lists: (number | null)[][]) => ({ ...line(...lists), kind: "bar" }) as PageChart;
const num = (el: Element, a: string) => Number(el.getAttribute(a));
const board = (p: object) => render(<MemoryRouter><Board plugin="flues" onOpen={vi.fn()} rows={[{ panels: [p as BoardPanel] }]} /></MemoryRouter>);
const heights = (id: string) => screen.queryAllByTestId(id).map((e) => parseFloat(e.style.height));
const LONG = Array.from({ length: 5000 }, () => 1);

describe("thinning and reading a list", () => {
  it("keeps the first, the last, every spike, dip and gap, within the most allowed", () => {
    const v: (number | null)[] = [...LONG]; v[1234] = 900; v[2345] = -900; v[3456] = null;
    const kept = pickPeaks(v, 240);
    expect(kept.length).toBeLessThanOrEqual(240);
    for (const i of [0, 1234, 2345, 3456, 4999]) expect(kept).toContain(i);
    expect(kept).toEqual([...new Set(kept)].sort((a, b) => a - b));
    expect(pickPeaks([1, null, 3], 240)).toEqual([0, 1, 2]);
    const bars = pickBiggest(v.map((x) => x ?? 0), 240);
    expect(bars).toHaveLength(240);
    for (const i of [0, 1234, 2345, 4999]) expect(bars).toContain(i);
  });
  it("runs break at a gap, not where another series has a time of its own", () => {
    expect(runsOf([1, 2, null, 3, null, null, 4, undefined, 5])).toEqual([[0, 1], [3], [6, 8]]);
    expect(runsOf([null, null])).toEqual([]);
    expect(readings([1, null, undefined, NaN, 0])).toBe(2);
  });
  it("a far-off reading is one of a few, at least 20 times the middle one", () => {
    expect(farOff([1, 2, 1, 2, 1, 5000])).toBe(5000);
    expect(farOff([1, 2, 1, 2, 1, -5000])).toBe(-5000);
    expect(farOff([1, 2, 1, 2, 1, 10])).toBeNull();
    expect(farOff([1, 1, 1, 1, 1, 1, 5000, 5000, 5000])).toBeNull();   // a second level, not one odd reading
    expect(farOff([0, 0, 0, 0, 0, 5000])).toBeNull();                  // the rest are 0, which is what flat says
    expect(farOff([1, 5000])).toBeNull();
  });
});

describe("a time chart", () => {
  it("with no reading at all says so, and never a 0", () => {
    const { unmount } = render(<ChartCard chart={line([])} />);
    expect(screen.getByTestId("no-data")).toHaveTextContent("No readings yet.");
    unmount();
    for (const c of [line([null, null], [null, null]), bar([null, null], [null])]) {
      const r = render(<ChartCard chart={c} />);
      expect(screen.getByTestId("no-data")).toHaveTextContent("No readings in this time.");
      expect(screen.getByTestId("chart-readout")).toHaveTextContent("—");
      expect(screen.queryByRole("img")).toBeNull();
      r.unmount();
    }
  });
  it("one reading is a dot with its one day, and says the line starts with the second", () => {
    render(<ChartCard chart={line([7])} />);
    expect(screen.getAllByTestId("chart-dot")).toHaveLength(1);
    expect(screen.getByTestId("one-reading")).toBeInTheDocument();
    expect(screen.getAllByText("Dec 1")).toHaveLength(1);
    expect(screen.getByTestId("chart-readout")).toHaveTextContent("7W");
  });
  it("a gap breaks the line and is grey; a reading alone between gaps is a dot", () => {
    const { container } = render(<ChartCard chart={line([1, 2, null, 4, null, 6, 7])} />);
    expect(screen.getAllByTestId("chart-line")).toHaveLength(2);
    expect(screen.getAllByTestId("chart-dot")).toHaveLength(1);
    expect(screen.getAllByTestId("chart-gap")).toHaveLength(2);
    expect(screen.getByText("Grey: no reading")).toBeInTheDocument();
    fireEvent.mouseEnter(container.querySelectorAll('rect[fill="transparent"]')[2]);
    expect(screen.getByTestId("chart-readout")).toHaveTextContent("—");
    expect(screen.getByTestId("chart-when")).toHaveTextContent("Dec 3, no reading");
    fireEvent.mouseEnter(container.querySelectorAll('rect[fill="transparent"]')[3]);
    expect(screen.getByTestId("chart-readout")).toHaveTextContent("4W");   // the day under the pointer, not the latest
    // The line at that day is drawn in the words' ink at half strength (3 to 1 or more on a card), not in a rule's grey.
    expect(screen.getByTestId("chart-cursor")).toHaveAttribute("stroke", "rgb(var(--fg))");
    expect(screen.getByTestId("chart-cursor")).toHaveAttribute("opacity", "0.5");
  });
  it("ending in a gap, the big number is the newest reading and says of when", () => {
    render(<ChartCard chart={line([1, 5, null, null])} />);
    expect(screen.getByTestId("chart-readout")).toHaveTextContent("5W");
    expect(screen.getByTestId("chart-when")).toHaveTextContent("latest, Dec 2");
    fireEvent.keyDown(screen.getByRole("img"), { key: "ArrowRight" });
    expect(screen.getByTestId("chart-when")).toHaveTextContent("Dec 3, no reading");
  });
  it("a series with no readings is named, and leaves the others drawn", () => {
    render(<ChartCard chart={line([1, 2], [null, null])} />);
    expect(screen.getByText("Flue 2: no readings")).toBeInTheDocument();
    expect(screen.queryAllByTestId("chart-gap")).toHaveLength(0);
  });
  it("series read at different times are not broken by each other's times", () => {
    render(<ChartCard chart={{ key: "c", title: "Heat", series: [{ label: "A", points: [["2026-12-01", 1], ["2026-12-03", 2]] }, { label: "B", points: [["2026-12-02", 1], ["2026-12-04", 2]] }] } as PageChart} />);
    expect(screen.getAllByTestId("chart-line")).toHaveLength(2);
    expect(screen.queryAllByTestId("chart-gap")).toHaveLength(0);
  });
  it("a spike in 5,000 readings is drawn and told in words; an even chart says nothing of the kind", () => {
    const v = [...LONG]; v[1234] = 90000;
    const long = (vals: number[]) => ({ key: "c", title: "Heat", unit: "W", series: [{ label: "A", points: vals.map((x, i) => [new Date(Date.UTC(2026, 0, 1) + i * 60e3).toISOString(), x]) }] }) as PageChart;
    const { unmount } = render(<ChartCard chart={long(v)} />);
    expect(screen.getByTestId("far-off")).toHaveTextContent("A reading of 90,000 W is far from the rest");
    const ys = [...screen.getByTestId("chart-line").getAttribute("d")!.matchAll(/,([\d.]+)/g)].map((m) => Number(m[1]));
    expect(Math.min(...ys)).toBeLessThan(20);
    unmount();
    render(<ChartCard chart={long(LONG)} />);
    expect(screen.queryByTestId("far-off")).toBeNull();
  });
  it("bars above and below 0 share a 0 line and never cover each other", () => {
    const { container } = render(<ChartCard chart={bar([5, 5], [-3, 2])} />);
    const zero = num(screen.getByTestId("chart-zero"), "y1");
    const [up, down] = [...container.querySelectorAll("rect[rx]")];
    expect(num(up, "y") + num(up, "height")).toBeCloseTo(zero, 3);
    expect(num(down, "y")).toBeCloseTo(zero, 3);
    expect(num(up, "height") / num(down, "height")).toBeCloseTo(5 / 3, 1);
    expect(screen.getByTestId("chart-readout")).toHaveTextContent("7W");
  });
  it("a small bar beside a huge one still shows, a gap is no bar, and no bar is cut by the edge", () => {
    const { container } = render(<ChartCard chart={bar([1, 1e9, null, 1])} />);
    const drawn = [...container.querySelectorAll("rect[rx]")];
    expect(drawn).toHaveLength(3);
    for (const r of drawn) {
      expect(num(r, "height")).toBeGreaterThanOrEqual(1);
      expect(num(r, "x")).toBeGreaterThanOrEqual(0);
      expect(num(r, "x") + num(r, "width")).toBeLessThanOrEqual(320);
    }
    expect(screen.getAllByTestId("chart-gap")).toHaveLength(1);
  });
});

describe("small trend lines", () => {
  const each: [string, (s: (number | null)[]) => ReactElement][] = [
    ["a stat card's", (s) => <Spark data={s} label="t" />], ["a KPI card's", (s) => <KpiSpark series={s} label="t" />]];
  for (const [name, draw] of each) {
    it(`${name}: words under two readings, dots between gaps, a spike kept`, () => {
      for (const s of [[], [null, null], [3], [null, 3]]) {
        const r = render(draw(s));
        expect(screen.getByTestId("no-trend")).toHaveTextContent("No trend yet");
        r.unmount();
      }
      const r = render(draw([1, null, 3, null, 2]));
      expect(screen.getAllByTestId("chart-dot")).toHaveLength(3);
      r.unmount();
      const v = [...LONG]; v[1234] = 900;
      render(draw(v));
      expect(screen.getByRole("img").innerHTML).toMatch(/[ML]39\.\d|[ML]49\.\d/);   // its own place along the line
    });
  }
  it("a card's series keeps its gaps on the way in", () => {
    const doc = cleanPage({ kind: "summary", title: "F", cards: [{ label: "Heat", value: 1, series: [1, "x", 3, 4] }], hero: { label: "H", value: 1, series: [1, null, 2] } })!;
    expect(doc.cards![0].series).toEqual([1, null, 3, 4]);
    expect(doc.hero!.series).toEqual([1, null, 2]);
    render(<StatCard c={{ label: "Heat", value: 1, series: [1] }} />);
    expect(screen.getByTestId("no-trend")).toBeInTheDocument();
  });
  it("a wide one: dots between gaps, a 0 line only where it crosses 0", () => {
    const r = render(<TrendLine series={[1, null, 2]} label="t" />);
    expect(screen.getAllByTestId("chart-dot")).toHaveLength(2);
    expect(screen.queryByTestId("trend-zero")).toBeNull();
    r.unmount();
    render(<TrendLine series={[-4, 4]} label="t" />);
    expect(num(screen.getByTestId("trend-zero"), "y1")).toBeCloseTo(62, 0);
  });
  it("one reading and one forecast: both show, with their days", () => {
    const f = (series: (number | null)[]) => ({ kind: "hero", key: "h", label: "Heat", value: 1, ranges: [{ key: "7d", label: "7d", series, from: "first day", to: "today", forecast: { points: [null, 4] } }] });
    const r = board(f([3]));
    expect(screen.getByTestId("trend-forecast")).toBeInTheDocument();
    expect(screen.getByText("today")).toBeInTheDocument();
    r.unmount();
    board(f([3, null]));
    expect(screen.getAllByTestId("chart-dot")).toHaveLength(2);
  });
  it("tiles and trend items say it too", () => {
    const r = board({ kind: "tile", key: "t", label: "Heat", value: 3, series: [3] });
    expect(screen.getByTestId("tile")).toHaveTextContent("No trend yet");
    r.unmount();
    const r2 = board({ kind: "tile", key: "t", label: "Heat", value: 3, series: [3, null, 4, 5] });
    expect(screen.getAllByTestId("chart-dot")).toHaveLength(1);
    r2.unmount();
    board({ kind: "trend", key: "t", title: "Heat", items: [{ title: "Flue 1", series: [1] }] });
    expect(screen.getByText("Not enough days measured yet.")).toBeInTheDocument();
  });
});

describe("a chart over time", () => {
  const D = 86400e3;
  const chart = (m: Partial<ChartsMetric>, a = 0, b = 100e3) => render(
    <MetricChart m={{ key: "m", label: "Heat", points: [], ...m }} a={a} b={b} width={600} hover={null} setHover={vi.fn()} onZoom={vi.fn()} events={[]} />);
  const at = (vals: (number | null)[]) => vals.map((v, i) => ({ t: i * 1000, v }));
  const levels = () => screen.getAllByTestId("metric-level").map((g) => g.textContent);

  it("no readings: what to do next fits the window", () => {
    let r = chart({});
    expect(screen.getByTestId("metric-none")).toHaveTextContent("Pick a longer range above");
    expect(levels()).toEqual(["", "", ""]);   // no made-up scale
    r.unmount();
    r = chart({ top: 100 }, 0, 90 * D);
    expect(levels()).toEqual(["0", "50", "100"]);
    expect(screen.getByTestId("metric-none")).toHaveTextContent("the chart starts with the first reading");
    r.unmount();
    chart({ since: Date.UTC(2026, 11, 5, 12) }, 0, 100e3);
    expect(screen.getByTestId("metric-none")).toHaveTextContent("Not recorded yet in this window: the readings start Dec 5");
  });
  it("one reading is a dot, and says so", () => {
    chart({ points: at([null, 5, null]) });
    expect(screen.getAllByTestId("metric-dot")).toHaveLength(1);
    expect(screen.getByTestId("metric-one")).toBeInTheDocument();
  });
  it("above and below 0: 0 is marked and the fill ends there; a warn level below 0 is on the scale", () => {
    const { container } = chart({ points: at([-10, 5, -10]), warn: -20 });
    expect(levels()).toEqual(["0", "-20", "5.8"]);
    const zero = num(screen.getAllByTestId("metric-level")[0].querySelector("line")!, "y1");
    expect(container.querySelector('path[opacity="0.12"]')!.getAttribute("d")).toContain(` ${zero.toFixed(1)}Z`);
    expect(num(screen.getByTestId("metric-warn"), "y1")).toBeGreaterThan(zero);
  });
  it("a spike leaves an unreadable level out, is told, and is kept when thinned", () => {
    const v = [...LONG]; v[1234] = 5e6; v[2000] = -1;
    chart({ points: v.map((x, i) => ({ t: i, v: x })), unit: "W" }, 0, 5000);
    expect(levels()).toEqual(["0", "5.75M"]);
    expect(screen.getByTestId("far-off")).toHaveTextContent("5,000,000 W");
    expect(screen.getByTestId("metric-line").getAttribute("d")).toMatch(/ 2\d\.\d/);
  });
  it("the largest numbers there are keep a sound scale", () => {
    const { container } = chart({ points: at([Number.MAX_VALUE, -Number.MAX_VALUE, 1]) });
    expect(container.innerHTML).not.toMatch(/NaN|Infinity/);
    expect(levels()).toEqual(["0", "-2E308", "2E308"]);
  });
  it("levels of tiny numbers differ, and none is wider than its room", () => {
    chart({ points: at([0.02, 0.04]) });
    expect(levels()).toEqual(["0", "0.023", "0.046"]);
    for (const a of [1e-300, 0.00012, 0.0012, 0.012, 0.12, 1.2, 12, 1234, 9999.7, 12345, 123456, 999999, 1.234e9, 9.996e14, 1.7e308]) {
      for (const v of [a, -a]) {
        expect(axisNumber(v).length, String(v)).toBeLessThanOrEqual(v < 0 ? 7 : 6);
        expect(axisNumber(v)).not.toMatch(/^-?0(\.0*)?$/);
      }
    }
  });
});

describe("board charts", () => {
  const bars = (columns: object[], rest: object = {}) => board({ kind: "bars", key: "b", title: "Boats", views: [{ columns, ...rest }] });
  it("columns below 0 hang from the 0 line; last year's too", () => {
    bars([{ label: "a", value: 30, ghost: -10 }, { label: "b", value: -10 }, { label: "c", parts: [{ value: 10 }, { value: -5 }] }]);
    expect(heights("bar-up")).toEqual([75, 25]);
    expect(heights("bar-down")).toEqual([25, 12.5]);
    expect(screen.getAllByTestId("bar-down")[0]).toHaveStyle({ top: "75%" });
    expect(screen.getAllByTestId("bar-ghost")[0]).toHaveStyle({ top: "75%", height: "25%" });
    expect(screen.getByTestId("bars-zero")).toBeInTheDocument();
  });
  it("a column with no reading is grey and said, not a 0; none at all says why", () => {
    const r = bars([{ label: "a", value: 3 }, { label: "b" }]);
    expect(screen.getAllByTestId("bar-gap")).toHaveLength(1);
    expect(screen.getByRole("listitem", { name: "b: no reading" })).toBeInTheDocument();
    expect(screen.getByTestId("bars-note")).toHaveTextContent("Grey: no reading.");
    r.unmount();
    bars([{ label: "a" }, { label: "b" }], { empty: "No boats yet. Open a lock." });
    expect(screen.getByTestId("no-data")).toHaveTextContent("No boats yet. Open a lock.");
  });
  it("all 0 says so on a 0 line; numbers near the largest keep their heights", () => {
    const r = bars([{ label: "a", value: 0 }, { label: "b", value: 0 }]);
    expect(screen.getByTestId("bars-note")).toHaveTextContent("Every reading is 0.");
    expect(screen.getByTestId("bars-zero")).toBeInTheDocument();
    r.unmount();
    bars([{ label: "a", value: 1.7e308 }, { label: "b", value: -1.7e308 }]);
    expect(heights("bar-up")).toEqual([50]);
    expect(heights("bar-down")).toEqual([50]);
  });
  const stacked = (...lists: (number | null)[][]) => board({ kind: "stacked", key: "s", title: "Cost", series: lists.map((points, i) => ({ label: `s${i}`, points })) });
  it("a stacked area: below 0 and all 0 are said; a spike is kept and the largest numbers draw", () => {
    let r = stacked([1, -2, 3], [1, 1, 1]);
    expect(screen.getByTestId("stacked-note")).toHaveTextContent("drawn as 0");
    r.unmount();
    r = stacked([0, 0]);
    expect(screen.getByTestId("stacked-note")).toHaveTextContent("Every reading is 0 so far.");
    expect(screen.getByTestId("stacked-zero")).toBeInTheDocument();
    r.unmount();
    const v = [...LONG]; v[1234] = 900;
    r = stacked(v);
    expect(screen.getByTestId("stacked-layer").getAttribute("d")).toContain(",12.0");
    expect(screen.getByTestId("stacked-zero")).toBeInTheDocument();
    expect(screen.getByTestId("far-off")).toHaveTextContent("A reading of 900 is far from the rest");
    expect(screen.queryByTestId("stacked-note")).toBeNull();
    r.unmount();
    r = stacked([1.7e308, 1], [1.7e308, 1]);
    expect(r.container.innerHTML).not.toMatch(/NaN|Infinity/);
  });
  it("a split bar of small shares is full; parts at or below 0 are explained", () => {
    const split = (...vals: number[]) => board({ kind: "split", key: "s", title: "Rooms", segments: vals.map((value, i) => ({ label: `r${i}`, value })) });
    let r = split(0.1, 0.3);
    expect([...screen.getByRole("img").children].map((x) => Math.round(parseFloat((x as HTMLElement).style.flexGrow)))).toEqual([25, 75]);
    expect(screen.queryByTestId("split-note")).toBeNull();
    r.unmount();
    r = split(1, -1);
    expect(screen.getByTestId("split-note")).toHaveTextContent("Parts below 0 are listed but not in the bar.");
    r.unmount();
    split(0, 0);
    expect(screen.getByTestId("split-note")).toHaveTextContent("No part is above 0, so there is no bar to draw.");
  });
  it("a ranked fall is striped and said; a 0 has no bar", () => {
    board({ kind: "ranked", key: "r", switch: [{ key: "g", label: "Growth", title: "Growth", rows: [{ label: "a", value: 10, display: "+10" }, { label: "b", value: 0, display: "0" }, { label: "c", value: -5, display: "-5" }] }] });
    expect(screen.getAllByTestId("ranked-bar").map((u) => u.style.width)).toEqual(["100%", "0%", "50%"]);
    expect(screen.getByTestId("ranked-below")).toHaveTextContent("Striped: below 0.");
  });
  it("a lane below 0 keeps its own number; one not known says so", () => {
    board({ kind: "lanes", key: "l", title: "Days", max: 0, rows: [{ label: "a", value: -3 }, { label: "b", value: 6 }, { label: "c", value: null }] });
    const lanes = screen.getAllByTestId("lane");
    expect(within(lanes[0]).getByText("-3")).toBeInTheDocument();
    expect(within(lanes[0]).getByTestId("lane-dot")).toHaveStyle({ left: "0%" });
    expect(within(lanes[1]).getByTestId("lane-dot")).toHaveStyle({ left: "100%" });
    expect(within(lanes[2]).getByLabelText("c: not known")).toBeInTheDocument();
  });
});
