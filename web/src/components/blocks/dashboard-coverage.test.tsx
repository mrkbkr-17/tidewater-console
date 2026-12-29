import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { Board, TrendLine } from "@/components/blocks/board";
import { Spark } from "@/components/blocks/charts";
import { ChartCard, MiniStat, OfBar, StatCard } from "@/components/blocks/dashboard";
import { fmt } from "@/lib/numbers";
import { SummaryView } from "@/components/blocks/plugin-kit";
import type { BoardPanel, PageCard, PageChart } from "@/lib/plugins";

// Dashboard tiles with made-up tools: long and odd numbers on every tile,
// many tools at once, a tool failing among them. Every tool and number here is made up.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const BIG = 1.5e308, BIGGER = 1.7e308;
const noBad = (el: Element) => {
  const html = el.innerHTML;
  expect(html).not.toMatch(/NaN|Infinity|∞/);
};
const pathsOk = (el: Element) => {
  for (const p of Array.from(el.querySelectorAll("path, circle, rect, line"))) {
    for (const a of ["d", "cx", "cy", "x", "y", "width", "height", "y1", "y2"]) {
      const v = p.getAttribute(a);
      if (v !== null) expect(v, a).not.toMatch(/NaN|Infinity/);
    }
  }
};

describe("fmt: numbers a tile shows", () => {
  it("groups long whole numbers and keeps two decimals", () => {
    expect(fmt(123456789012)).toBe("123,456,789,012");
    expect(fmt(-9876543.219)).toBe("-9,876,543.22");
  });
  it("never shows a non-zero tiny number as 0, nor -0", () => {
    expect(fmt(0.000123)).not.toBe("0");
    expect(fmt(-0)).toBe("0");
  });
  it("past what a number holds exactly, a short form, not hundreds of digits", () => {
    expect(fmt(1e21).length).toBeLessThan(16);
    expect(fmt(BIG).length).toBeLessThan(16);
    expect(fmt(-BIG).length).toBeLessThan(16);
  });
  it("a number that is not finite is a dash", () => {
    expect(fmt(Infinity)).toBe("—");
    expect(fmt(NaN)).toBe("—");
  });
});

describe("tiles with huge values", () => {
  it("a stat card's bar is right for value and limit near the largest number", () => {
    render(<StatCard c={{ label: "Bytes", value: BIG, of: BIGGER } as PageCard} />);
    const m = screen.getByRole("meter");
    expect(Number(m.getAttribute("aria-valuenow"))).toBe(88);
    noBad(document.body);
  });
  it("OfBar and MiniStat the same", () => {
    render(<div><OfBar c={{ label: "A", value: BIG, of: BIGGER } as PageCard} /><MiniStat c={{ label: "B", value: BIG, of: BIGGER } as PageCard} /></div>);
    for (const m of screen.getAllByRole("meter")) expect(Number(m.getAttribute("aria-valuenow"))).toBe(88);
    noBad(document.body);
  });
  it("a spark line of huge and negative numbers stays inside its box", () => {
    const { container } = render(<Spark data={[BIG, -BIG, 0, BIGGER]} label="s" />);
    pathsOk(container);
  });
  it("a trend line too", () => {
    const { container } = render(<TrendLine series={[BIG, -BIG, null, BIGGER]} label="t" />);
    pathsOk(container);
  });
  it("a chart of huge lines and bars draws and reads", () => {
    const chart = { key: "c", title: "Huge", series: [{ label: "A", points: [["2026-12-14", BIG], ["2026-12-15", BIGGER]] },
      { label: "B", points: [["2026-12-14", BIGGER], ["2026-12-15", -BIG]] }] } as PageChart;
    const { container, unmount } = render(<ChartCard chart={chart} />);
    pathsOk(container); noBad(container);
    unmount();
    const r = render(<ChartCard chart={{ ...chart, kind: "bar" }} />);
    pathsOk(r.container); noBad(r.container);
  });
  it("a chart with only negative values keeps its lines in the box", () => {
    const chart = { key: "c", title: "Below", series: [{ label: "A", points: [["2026-12-14", -5], ["2026-12-15", -10]] }] } as PageChart;
    const { container } = render(<ChartCard chart={chart} />);
    const d = container.querySelector("path")!.getAttribute("d")!;
    const ys = Array.from(d.matchAll(/[ML][\d.-]+,([\d.-]+)/g)).map((m) => Number(m[1]));
    for (const y of ys) { expect(y).toBeGreaterThanOrEqual(0); expect(y).toBeLessThanOrEqual(120); }
  });
  it("150,000 readings draw (no stack overflow) as at most one shape per point of room, first and last kept", () => {
    const pts = Array.from({ length: 150000 }, (_, i) => [`t${String(i).padStart(6, "0")}`, i % 97]);
    pts[pts.length - 1] = ["t149999", 12345];
    const c = render(<ChartCard chart={{ key: "c", title: "Many", series: [{ label: "A", points: pts }] } as PageChart} />);
    expect(c.container.querySelectorAll("rect").length).toBeLessThanOrEqual(240);
    expect(within(c.container).getAllByText("12,345").length).toBeGreaterThan(0);   // the latest reading is kept
    pathsOk(c.container);
    const s = render(<Spark data={pts.map((p) => p[1] as number)} />);
    expect(s.container.querySelectorAll("path")[1].getAttribute("d")!.split("L").length).toBeLessThanOrEqual(160);
    const t = render(<TrendLine series={pts.map((p) => p[1] as number)} label="many" />);
    expect(t.container.querySelectorAll("path")[1].getAttribute("d")!.split("L").length).toBeLessThanOrEqual(600);
  });
  it("a bar chart's totals past the largest number stay drawable", () => {
    const chart = { key: "c", title: "Stack", kind: "bar", series: [{ label: "A", points: [["d1", BIGGER]] }, { label: "B", points: [["d1", BIGGER]] }] } as PageChart;
    const { container } = render(<ChartCard chart={chart} />);
    pathsOk(container); noBad(container);
  });
  it("a negative bar draws downwards, not as nothing", () => {
    const chart = { key: "c", title: "Down", kind: "bar", series: [{ label: "A", points: [["d1", 5], ["d2", -5]] }] } as PageChart;
    const { container } = render(<ChartCard chart={chart} />);
    const hs = Array.from(container.querySelectorAll("g rect")).map((r) => Number(r.getAttribute("height")));
    expect(hs[1]).toBeGreaterThan(0);
    expect(hs[1]).toBeCloseTo(hs[0], 0);
  });
  it("two series with the same label both draw", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const chart = { key: "c", title: "Twins", series: [{ label: "Same", points: [["d1", 1], ["d2", 2]] }, { label: "Same", points: [["d1", 3], ["d2", 4]] }] } as PageChart;
    const { container } = render(<ChartCard chart={chart} />);
    expect(container.querySelectorAll("path").length).toBe(2);
    expect(err).not.toHaveBeenCalled();
  });
});

describe("board panels with long and huge numbers", () => {
  const draw = (panels: BoardPanel[]) => render(<MemoryRouter><Board plugin="kiln" onOpen={vi.fn()} rows={[{ panels }]} /></MemoryRouter>);
  it("a stat's long number can wrap inside its card", () => {
    draw([{ kind: "stat", key: "s", label: "Bytes", value: "123,456,789,012,345,678,901,234,567,890", unit: "B", of: "999,999,999,999,999,999,999,999,999,999" }] as BoardPanel[]);
    const v = screen.getByText(/123,456,789/);
    expect(v.className).not.toMatch(/whitespace-nowrap/);
  });
  it("a stat meter near the largest number", () => {
    draw([{ kind: "stat", key: "s", label: "Huge", value: 1, meter: { value: BIG, of: BIGGER } }] as BoardPanel[]);
    expect(Number(screen.getByRole("meter").getAttribute("aria-valuenow"))).toBe(88);
  });
  it("ranked bars near the largest number have widths", () => {
    const { container } = draw([{ kind: "ranked", key: "r", switch: [{ key: "a", label: "A", title: "Biggest", rows: [
      { label: "one", value: BIG, display: "big" }, { label: "two", value: BIGGER, display: "bigger" }] }] }] as BoardPanel[]);
    const ws = Array.from(container.querySelectorAll("u")).map((u) => (u as HTMLElement).style.width);
    expect(ws.map(parseFloat).map(Math.round)).toEqual([88, 100]);
  });
  it("150,000 ranked rows: the first 50 drawn, the rest counted (no stack overflow)", () => {
    const rows = Array.from({ length: 150000 }, (_, i) => ({ key: String(i), label: "r" + i, value: 150000 - i, display: String(i) }));
    const { container } = draw([{ kind: "ranked", key: "r", switch: [{ key: "a", label: "A", title: "Many", rows }] }] as BoardPanel[]);
    expect(container.querySelectorAll("ol li").length).toBe(50);
    expect(screen.getByTestId("ranked-more")).toHaveTextContent("149,950 more not shown.");
    expect((container.querySelector("u") as HTMLElement).style.width).toBe("100%");
  });
  it("50 ranked rows: no count line", () => {
    const rows = Array.from({ length: 50 }, (_, i) => ({ label: "r" + i, value: i, display: String(i) }));
    draw([{ kind: "ranked", key: "r", switch: [{ key: "a", label: "A", title: "Fifty", rows }] }] as BoardPanel[]);
    expect(screen.queryByTestId("ranked-more")).toBeNull();
  });
  it("split, figures and trend items named twice all draw with no key warning", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    draw([
      { kind: "split", key: "sp", title: "Split", segments: [{ label: "A", value: 1 }, { label: "A", value: 2 }] },
      { kind: "figures", key: "fi", title: "Figures", rows: [{ label: "B", figure: "1" }, { label: "B", figure: "2" }] },
      { kind: "trend", key: "tr", title: "Trend", items: [{ title: "C" }, { title: "C" }] },
    ] as BoardPanel[]);
    expect(screen.getAllByText("A")).toHaveLength(2);
    expect(screen.getAllByText("B")).toHaveLength(2);
    expect(screen.getAllByText("C")).toHaveLength(2);
    expect(err).not.toHaveBeenCalled();
  });
});

describe("a tool's summary page: stat cards and the status bar", () => {
  it("cards named twice both draw; the bar's parts near the largest number keep their shares, as short numbers", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<MemoryRouter><SummaryView plugin="kiln" doc={{ contract: "v1", kind: "summary", title: "Kiln",
      cards: [{ label: "Same", value: 1 }, { label: "Same", value: 2 }],
      bar: [{ label: "Hot", value: BIG, tone: "ok" }, { label: "Hot", value: BIG, tone: "attention" }, { label: "Odd", value: -3, tone: "idle" }] } as never} /></MemoryRouter>);
    expect(screen.getAllByText("Same")).toHaveLength(2);
    const widths = Array.from(container.querySelectorAll('[role="img"] > span')).map((s) => parseFloat((s as HTMLElement).style.width));
    expect(widths).toEqual([50, 50, 0]);
    expect(screen.getAllByText("1.5E308")).toHaveLength(2);
    noBad(container);
    expect(err).not.toHaveBeenCalled();
  });
});

// Many made-up tools on Home at once, one failing, with long numbers on their tiles.
const tool = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id, name: label + " (made up)", version: "1.0.0", answering: true, section: { label },
  tabs: [{ key: "overview", label: label + " overview", kind: "summary", source: "/v1/pages/overview" }],
  request_types: [], agents: [], now_checks: [], ...extra,
});
const reg = (id: string, state = "ok") => ({ id, name: id, state, reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null });
const ids = Array.from({ length: 60 }, (_, i) => `kiln${String(i).padStart(2, "0")}`);
const page = (i: number) => ({ contract: "v1", kind: "summary", title: "Kiln overview",
  cards: [{ label: "Bytes fired", value: 1e21 * (i + 1), unit: "B", of: 1e22 * 7 },
    { label: "Same", value: 0.000123 }, { label: "Same", value: -0 }, { label: "Temp", value: 1234567.891, unit: "°C" }],
  checks: [{ label: "Door", tone: i === 7 ? "broken" : "ok", line: "Shut." }, { label: "Door", tone: "ok", line: "Twice." }] });
const MANY: Record<string, unknown> = {
  "/api/v1/plugins": { plugins: ids.map((id, i) => tool(id, `Kiln ${i}`, i === 3 ? { answering: false } : {})),
    registered: ids.map((id, i) => reg(id, i === 3 ? "not_answering" : "ok")), folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: ["Kiln 3"] },
  "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/catalog": { tools: [] },
};
ids.forEach((id, i) => { MANY[`/api/v1/plugins/${id}/pages/overview`] = i === 3 ? () => ({ status: 502, body: { error: "Kiln 3 did not answer in time." } }) : page(i); });

describe("Home with 60 made-up tools, one failing, long numbers", () => {
  it("one card each in id order, the failing one says why, every number short and finite", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    mockApi(MANY as never);
    openAt("/");
    const kpis = (await screen.findByText("Tools plugged in")).closest('[data-card="numbers"]') as HTMLElement;
    expect(within(kpis).getByText("59")).toBeInTheDocument();
    expect(within(kpis).getByText("of 60")).toBeInTheDocument();
    expect(within(kpis).getByText("1 not answering")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("1E21").length + screen.getAllByText(/^[\d.]+E2[12]$/).length).toBeGreaterThan(50), { timeout: 10000 });
    const order = Array.from(document.querySelectorAll("[data-card^='tool:']")).map((e) => e.getAttribute("data-card"));
    expect(order).toEqual(ids.map((id) => `tool:${id}`));
    const failed = document.querySelector('[data-card="tool:kiln03"]') as HTMLElement;
    expect(await within(failed).findByText(/Its numbers could not be read just now. Kiln 3 did not answer in time./)).toBeInTheDocument();
    // Checks across tools: 59 tools × 2, one broken.
    await waitFor(() => expect(within(kpis).getByText("of 118")).toBeInTheDocument());
    expect(within(kpis).getByText("1 needs a look")).toBeInTheDocument();
    // Tiles named the same both drawn; a tiny value is not 0; -0 is 0. A third small figure is behind Open.
    const one = document.querySelector('[data-card="tool:kiln00"]') as HTMLElement;
    expect(within(one).getAllByText("Same")).toHaveLength(2);
    expect(within(one).getByText("0.00012")).toBeInTheDocument();
    expect(within(one).queryByText("Temp")).toBeNull();
    expect(document.body.innerHTML).not.toMatch(/NaN|Infinity|∞/);
    for (const el of Array.from(document.querySelectorAll(".mini-value, .hero-num, .kpi-num"))) expect(el.textContent!.length).toBeLessThan(40);
    expect(err.mock.calls.filter((c) => String(c[0]).includes("same key"))).toEqual([]);
  }, 30000);
});
