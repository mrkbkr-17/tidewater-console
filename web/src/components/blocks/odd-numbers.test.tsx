import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { KpiSpark } from "@/components/blocks/charts-over-time";
import { OwnPills } from "@/components/blocks/header-pills";
import { mockApi } from "@/components/blocks/ops-testkit";
import { DetailView, ListView, SummaryView } from "@/components/blocks/plugin-kit";
import { digits, fmt, noReading } from "@/lib/numbers";
import { cleanPage } from "@/lib/page-shape";
import type { PageDoc } from "@/lib/plugins";
import { ToastProvider } from "@/shell/toast";

// Numbers from a tool that are huge, zero, below 0, fractions, missing or no numbers at all, on every kind of card, list and
// chart. A made-up tool, Weir.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const draw = (raw: object) => {
  mockApi({});
  const d = cleanPage({ title: "Weir", kind: "summary", ...raw }) as PageDoc;
  const nothing = () => {};
  const { container } = render(
    <QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter>
      {d.head && <OwnPills head={d.head} />}
      {d.kind === "summary" && <SummaryView doc={d} plugin="weir" run={nothing} />}
      {d.kind === "list" && <ListView doc={d} plugin="weir" run={nothing} />}
      {d.kind === "detail" && <DetailView doc={d} plugin="weir" run={nothing} />}
    </MemoryRouter></ToastProvider></QueryClientProvider>);
  return { d, container };
};
const board = (kind: string, rest: object) => ({ board: [{ panels: [{ kind, key: "k", title: "Flow", label: "Flow", ...rest }] }] });

/** Every place a page takes a number from a tool, by the card it is on. */
const PLACES: Record<string, (v: unknown) => object> = {
  "stat card": (v) => ({ cards: [{ label: "Flow", value: v, unit: "l" }] }),
  "stat card, limit": (v) => ({ cards: [{ label: "Flow", value: 3, of: v }] }),
  "status bar": (v) => ({ bar: [{ label: "Flow", value: v, tone: "ok" }, { label: "Rest", value: 2, tone: "idle" }] }),
  "status bar, alone": (v) => ({ bar: [{ label: "Flow", value: v, tone: "ok" }] }),
  "meter": (v) => ({ meters: [{ key: "a", label: "Flow", value: v, of: 4 }] }),
  "meter, limit": (v) => ({ meters: [{ key: "a", label: "Flow", value: 2, of: v }] }),
  "questions": (v) => ({ asks: { count: v, title: "Flow" } }),
  "header pill": (v) => ({ head: { needs: v }, cards: [{ label: "Flow", value: 1 }] }),
  "24 hours, totals": (v) => ({ timeline: { lanes: [{ key: "a", label: "a", spans: [] }], totals: [{ label: "Flow", value: v }] } }),
  "line chart": (v) => ({ charts: [{ key: "c", title: "Flow", series: [{ label: "a", points: [["2026-12-01", 1], ["2026-12-02", v], ["2026-12-03", 2]] }], limit: { value: v, label: "Top" } }] }),
  "bar chart": (v) => ({ charts: [{ key: "c", title: "Flow", kind: "bar", series: [{ label: "a", points: [["2026-12-01", 1], ["2026-12-02", v]] }, { label: "b", points: [["2026-12-02", v]] }] }] }),
  "trend on a card": (v) => ({ cards: [{ label: "Flow", value: 1, series: [1, v, 2, v] }] }),
  "hero": (v) => board("hero", { value: v, unit: "l", ranges: [{ key: "a", label: "a", series: [1, v, 3], forecast: { points: [v, 4] } }], status: { title: "s", segments: [{ label: "a", value: v }] } }),
  "small card": (v) => board("stat", { value: v, of: v, unit: "l", meter: { value: v, of: 9 } }),
  "split": (v) => board("split", { segments: [{ label: "a", value: v }, { label: "b", value: 2 }] }),
  "figures": (v) => board("figures", { corner: v, rows: [{ label: "a", figure: v }] }),
  "ranked": (v) => board("ranked", { switch: [{ key: "a", label: "a", title: "Flow", rows: [{ label: "a", value: v }, { label: "b", value: 2, display: v }] }] }),
  "trend": (v) => board("trend", { items: [{ title: "a", series: [v, 1, v, 2] }] }),
  "tile": (v) => board("tile", { value: v, of: v, unit: "l", corner: v, series: [1, v, 2] }),
  "tile that opens": (v) => board("tile", { value: v, unit: "l", pop: { title: "p", value: v, rows: [] } }),
  "budget": (v) => board("budget", { spent: v, forecast: v, of: 9 }),
  "budget, limit": (v) => board("budget", { spent: 3, of: v }),
  "stacked": (v) => board("stacked", { corner: v, series: [{ label: "a", points: [1, v, 2] }, { label: "b", points: [1, 2, 3] }] }),
  "lanes": (v) => board("lanes", { max: v, zone: { from: v, label: "z" }, ticks: [{ at: v, label: "t" }], rows: [{ label: "a", value: v, size: v }, { label: "b", value: 3, display: v }] }),
  "columns": (v) => board("bars", { corner: v, views: [{ readouts: [{ value: v, unit: "l" }], columns: [{ label: "a", value: v, ghost: v, display: v }, { label: "b", parts: [{ value: v }, { value: 1 }] }] }] }),
  "cards of figures": (v) => board("cards", { items: [{ title: "a", figures: [{ value: v, line: "l" }] }] }),
  "health": (v) => board("kpis", { items: [{ label: "a", value: v, unit: "l", series: [1, v, 2], warn: v }] }),
  "list row": (v) => ({ kind: "list", rows: [{ key: "a", title: "Flow", rich: { figures: [{ label: "f", value: v }], facets: ["x"] }, facets: { x: v } }] }),
  "fact": (v) => ({ kind: "detail", facts: [{ label: "Flow", value: v }] }),
};
const NUMBERS = [0, -0, -3, -0.004, 0.5, 2.5, 0.1 + 0.2, 1e-9, 5e-324, 1e9, 1_234_567.891, 5 * 1024 ** 5, 2 ** 53, 1e21, 1e300, Number.MAX_VALUE, -Number.MAX_VALUE];
const NO_NUMBERS: unknown[] = [null, NaN, Infinity, -Infinity, "NaN", "nan", "NaN%", "-inf ms", "null", "undefined", "", "  ", true, {}, [], [1]];

/** What is drawn is sound: no program's words, no number that is a place in a picture gone wrong. */
function sound(el: Element, what: string) {
  const text = el.textContent || "";
  expect(text, what).not.toMatch(/NaN|Infinity|undefined|null|\[object|\binf\b|\de[+-]?\d|\d\.\d{5}|\d{17}|-0(?![.\d])/);
  expect(text, what).toContain("Flow");
  for (const e of el.querySelectorAll("*")) for (const a of e.attributes) {
    expect(a.value, `${what}: ${a.name}`).not.toMatch(/NaN|Infinity|undefined/);
    if (a.name === "aria-valuenow") expect(Number.isFinite(Number(a.value)), what).toBe(true);
  }
  for (const e of el.querySelectorAll<HTMLElement>("[style*=width]")) if (e.style.width.endsWith("%")) {
    const w = parseFloat(e.style.width);
    expect(w >= 0 && w <= 100, `${what}: ${e.style.width}`).toBe(true);
  }
}

describe.each(Object.keys(PLACES))("%s", (name) => {
  it("draws every odd number in plain digits", () => {
    for (const v of NUMBERS) { const { d, container } = draw(PLACES[name](v)); sound(container, `${name} = ${v}`); expect(d.leftOut).toBeUndefined(); cleanup(); }
  });
  it("keeps its card when it gets no number, and blames no old console", () => {
    for (const v of NO_NUMBERS) {
      const { d, container } = draw(PLACES[name](v));
      if (name === "fact" && typeof v === "object" && v !== null || name === "fact" && v === true) expect(container.textContent).toContain(JSON.stringify(v));   // a fact shows any value as sent
      else sound(container, `${name} = ${typeof v === "number" ? v : JSON.stringify(v)}`);
      expect(d.leftOut).toBeUndefined();
      cleanup();
    }
  });
});

describe("one way to write a number", () => {
  it.each([[5_000_000_000, "5,000,000,000"], [1234567.891, "1,234,567.89"], [0.1 + 0.2, "0.3"], [-0, "0"], [-3, "-3"], [0.00012, "0.00012"], [5 * 1024 ** 5, "5.63E15"],
    [1e300, "1E300"], ["1.2M", "1.2M"], ["None", "None"], ["n/a", "n/a"], ["∞", "∞"], ["Nan Smith", "Nan Smith"], ["info", "info"], ["NaN GB", "—"], ["$NaN", "—"], [true, "—"]] as const)(
    "%s is %s", (v, said) => expect(fmt(v)).toBe(said));
  it("the same number reads the same on a stat card, a small card and a tile", () => {
    for (const p of [PLACES["stat card"], PLACES["small card"], PLACES.tile, PLACES.health, PLACES["cards of figures"], PLACES.columns, PLACES.hero]) {
      const { container } = draw(p(1234567.891));
      expect(container.textContent).toContain("1,234,567.89");
      cleanup();
    }
  });
  it("a fact may be a name: its digits are kept, without the noise", () => {
    expect([123456789012, 8080, 2026, 0.1 + 0.2, 1234.5678, -0, 1e300].map(digits)).toEqual(["123456789012", "8080", "2026", "0.3", "1234.5678", "0", "1E300"]);
  });
  it("no reading is blank, a program's word for it, or no number and no words", () => {
    expect(NO_NUMBERS.every(noReading)).toBe(true);
    expect(noReading(undefined)).toBe(true);
    expect([0, "0", "none", "Infinity Pool", "nullable"].some(noReading)).toBe(false);
  });
});

describe("no reading is never drawn as 0", () => {
  it("a meter has words and no bar; a fraction is one bar of its true length", () => {
    draw({ meters: [{ key: "a", label: "Flow", value: "x", of: 4 }, { key: "b", label: "Half", value: 2.5, of: 4 }] });
    expect(screen.getByTestId("meter-none")).toHaveTextContent("No reading");
    expect(screen.getAllByRole("meter")).toHaveLength(1);
    const half = screen.getByRole("meter", { name: "Half: 2.5 of 4" });
    expect(half.firstElementChild).toHaveStyle({ width: "62.5%" });
  });
  it("a meter near the largest number keeps its true share", () => {
    draw({ meters: [{ key: "a", label: "Flow", value: 5e307, of: 1e308 }] });
    expect(screen.getByRole("meter").firstElementChild).toHaveStyle({ width: "50%" });
  });
  it("a budget without its number says so and draws no bar", () => {
    draw(PLACES.budget("lots"));
    expect(screen.getByTestId("no-value")).toBeInTheDocument();
    expect(screen.queryByTestId("budget-spent")).toBeNull();
  });
  it("a ranked row without a number is a dash with an empty bar, and tiny numbers keep their shares", () => {
    draw(board("ranked", { switch: [{ key: "a", label: "a", title: "Flow", rows: [{ label: "a", value: 4e-12 }, { label: "b", value: 2e-12 }, { label: "c", value: null }] }] }));
    expect(screen.getAllByTestId("ranked-bar").map((b) => b.style.width)).toEqual(["100%", "50%", "0%"]);
    expect(screen.getAllByRole("listitem")[2]).toHaveTextContent("c—");
  });
  it("a column says when one of its parts has no reading", () => {
    draw(PLACES.columns(null));
    expect(screen.getByTestId("bars-note")).toHaveTextContent("Grey: no reading. A part with no reading is left out of its column.");
  });
  it("a split with no reading at all does not say that nothing is above 0", () => {
    draw(board("split", { segments: [{ label: "a", value: "x" }] }));
    expect(screen.getByTestId("split-note")).toHaveTextContent("No part has a reading yet, so there is no bar to draw.");
  });
  it("fewer than none needs you is nothing needs you", () => {
    draw({ head: { needs: -2 } });
    expect(screen.getByTestId("own-needs")).toHaveTextContent("Nothing needs you");
  });
});

describe("charts at the ends of what a number can be", () => {
  it("a chart of tiny readings uses its whole height", () => {
    const { container } = draw({ charts: [{ key: "c", title: "Flow", series: [{ label: "a", points: [["2026-12-01", 1e-12], ["2026-12-02", 9e-12]] }] }] });
    const ys = [...container.querySelector("[data-testid=chart-line]")!.getAttribute("d")!.matchAll(/,([\d.]+)/g)].map((m) => Number(m[1]));
    expect(ys[0] - ys[1]).toBeGreaterThan(60);
  });
  it("a health trend of the largest numbers is not flat", () => {
    const { container } = render(<KpiSpark series={[-Number.MAX_VALUE, Number.MAX_VALUE]} label="t" />);
    const ys = [...container.querySelector("path")!.getAttribute("d")!.matchAll(/[ML][\d.]+,([\d.]+)/g)].map((m) => Number(m[1]));
    expect(ys[0] - ys[1]).toBeGreaterThan(20);
  });
});
