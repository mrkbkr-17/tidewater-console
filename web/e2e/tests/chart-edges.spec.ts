import { expect, test, type Locator, type Page } from "@playwright/test";
import { card, open, pagesOf, plugIn, TECHNICAL } from "./kit";

// Every chart with no data, one reading, gaps, a huge spike or values below 0 draws what was sent or says why not.
// The stand-in "Flues (test)" sends each chart in each of those states; it is plugged in
// for this file only. Screenshots go to E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

type Vals = (number | null)[];
/** The states every chart is drawn in: 14 days each. */
const STATES: Record<string, Vals> = {
  none: [], unread: Array(14).fill(null), one: [7], gaps: [3, 4, null, 6, null, null, 5, 7, 8, null, 6, 5, 4, null],
  spike: [3, 4, 3, 5, 4, 3, 90000, 4, 5, 3, 4, 5, 4, 3], below: [3, 5, 2, -4, -9, -3, 1, 4, 6, 3, -2, -5, 2, 4],
};
const KEYS = Object.keys(STATES);
const day = (i: number) => `2026-12-${String(i + 1).padStart(2, "0")}`;
const points = (v: Vals) => v.map((x, i) => [day(i), x]);
const half = (v: Vals) => v.map((x) => (x === null ? null : -x / 2));
const tab = (key: string, label: string) => ({ key, label, who: ["everyone"], page: { kind: "summary", source: `/v1/pages/${key}` } });
const page1 = (title: string, rest: object) => ({ contract: "v1", kind: "summary", title, ...rest });
const each = (f: (v: Vals, key: string) => object) => KEYS.map((k) => f(STATES[k], k));
const rows = (panels: object[]) => Array.from({ length: Math.ceil(panels.length / 2) }, (_, i) => ({ panels: panels.slice(i * 2, i * 2 + 2) }));

/** The charts-over-time page: the same states over the last 24 hours. */
function overTime() {
  const to = Date.now(), from = to - 86400e3, at = (i: number, n: number) => new Date(from + ((i + 0.5) / n) * 86400e3).toISOString();
  return { contract: "v1", kind: "charts", title: "Flues", range: "24h", from: new Date(from).toISOString(), to: new Date(to).toISOString(), events: [],
    metrics: each((v, k) => ({ key: k, label: `Heat ${k}`, unit: "W", points: v.map((x, i) => [at(i, v.length), x]), ...(k === "below" ? { warn: -12 } : {}) })) };
}
const answers: Record<string, () => unknown> = {
  "/v1/plugin.json": () => ({ contract: "v1", id: "flues", name: "Flues (test)", version: "0.0.1", section: { label: "Flues" },
    tabs: [tab("lines", "Lines"), tab("bars", "Bars"), tab("board", "Board"), tab("health", "Health")] }),
  "/v1/health": () => ({ ok: true }),
  "/v1/status": () => ({}),
  "/v1/needs": () => ({ items: [] }),
  "/v1/agents": () => ({ agents: [] }),
  "/v1/pages/lines": () => page1("Lines", { cards: each((v, k) => ({ label: `Card ${k}`, value: 1, series: v })),
    charts: each((v, k) => ({ key: k, title: `Line ${k}`, unit: "W", series: [{ label: "Hall", points: points(v) }] })) }),
  "/v1/pages/bars": () => page1("Bars", { charts: each((v, k) => ({ key: k, title: `Bar ${k}`, unit: "W", kind: "bar",
    series: [{ label: "Hall", points: points(v) }, { label: "Attic", tone: "ok", points: points(half(v)) }] })) }),
  "/v1/pages/board": () => page1("Board", { board: [
    ...rows(each((v, k) => ({ kind: "hero", key: k, label: `Hero ${k}`, value: 1, ranges: [{ key: "14d", label: "14d", series: v, from: "14 days ago", to: "today" }] }))),
    ...rows(each((v, k) => ({ kind: "tile", key: k, label: `Tile ${k}`, value: 1, series: v }))),
    ...rows(each((v, k) => ({ kind: "stacked", key: k, title: `Stacked ${k}`, series: [{ label: "a", ink: "c1", points: v }, { label: "b", ink: "c2", points: v }] }))),
    ...rows(each((v, k) => ({ kind: "bars", key: k, title: `Columns ${k}`, views: [{ columns: v.map((x, i) => ({ label: String(i + 1), value: x ?? undefined, display: x === null ? undefined : String(x) })) }] }))),
    { panels: [{ kind: "split", key: "split", title: "Split below", segments: [{ label: "a", value: 0.2, ink: "c1" }, { label: "b", value: 0.3, ink: "c2" }, { label: "c", value: -1, ink: "c3" }] },
      { kind: "ranked", key: "ranked", switch: [{ key: "g", label: "Growth", title: "Ranked below", rows: [{ label: "a", value: 9, display: "+9" }, { label: "b", value: -6, display: "-6" }] }] }] },
    { panels: [{ kind: "lanes", key: "lanes", title: "Lanes below", max: 10, rows: [{ label: "a", value: -3 }, { label: "b", value: 9000 }, { label: "c", value: null }] }] },
  ] }),
  "/v1/pages/health": () => page1("Health", { board: [{ panels: [{ kind: "kpis", key: "k", title: "Health", charts: "/v1/pages/charts",
    items: each((v, k) => ({ key: k, label: `Kpi ${k}`, value: 1, series: v })) }] }] }),
  "/v1/pages/charts": overTime,
};

plugIn("flues", pagesOf(answers));

/** No picture is blank or broken: each has a line, dot, bar or area of some size, nothing drawn past its box by more than
 *  a dot's edge, and no place that is not a number. */
async function sound(root: Locator, atLeast: number) {
  const seen = await root.evaluate((el) => [...el.querySelectorAll<SVGSVGElement>('svg[role="img"]')].map((svg) => {
    const box = svg.getBoundingClientRect();
    const ink = [...svg.querySelectorAll<SVGGraphicsElement>("path, circle, rect[rx]")].filter((s) => s.getAttribute("fill") !== "transparent");
    const out = ink.filter((s) => { const b = s.getBoundingClientRect(); return b.left < box.left - 4 || b.right > box.right + 4 || b.top < box.top - 4 || b.bottom > box.bottom + 4; });
    return { name: svg.getAttribute("aria-label"), ink: ink.length, out: out.length, bad: /NaN|Infinity|undefined/.test(svg.outerHTML) };
  }));
  expect(seen.length).toBeGreaterThanOrEqual(atLeast);
  for (const s of seen) {
    if (s.name && /no readings in this window/.test(s.name)) continue;   // says so above its empty scale
    expect(s.ink, s.name || "").toBeGreaterThan(0);
    expect(s.out, s.name || "").toBe(0);
    expect(s.bad, s.name || "").toBe(false);
  }
  await expect(root).not.toContainText(TECHNICAL);
}
const chart = (page: Page, name: string) => page.getByRole("main").locator(`[aria-label="${name}"]`).first();

for (const [look, width, theme] of [["desktop", 1280, "light"], ["dark", 1280, "dark"], ["phone", 390, "light"]] as const) {
  test(`every chart in every state draws or says why (${look})`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
    const go = async (path: string) => {
      await page.setViewportSize({ width: 1280, height: 900 });   // a phone has no menu at the side for open() to wait for
      await open(page, `/p/flues/${path}`);
      await page.setViewportSize({ width, height: 900 });
    };
    const main = page.getByRole("main");

    await go("lines");
    await expect(chart(page, "Line none")).toContainText("No readings yet.");
    await expect(chart(page, "Line unread")).toContainText("No readings in this time.");
    await expect(chart(page, "Line one")).toContainText("One reading so far");
    await expect(chart(page, "Line gaps")).toContainText("Grey: no reading");
    await expect(chart(page, "Line gaps")).toContainText("latest, Dec 13");
    await expect(chart(page, "Line spike")).toContainText("A reading of 90,000 W is far from the rest");
    await expect(chart(page, "Line below").getByTestId("chart-zero")).toBeAttached();
    await expect(main.getByTestId("no-trend")).toHaveCount(3);
    await sound(main, 7);
    await shot(page, `edges-lines-${look}`);

    await go("bars");
    await expect(chart(page, "Bar unread")).toContainText("No readings in this time.");
    await expect(chart(page, "Bar below").getByTestId("chart-zero")).toBeAttached();
    await sound(main, 4);
    await shot(page, `edges-bars-${look}`);

    await go("board");
    await expect(main.getByText("Not enough days measured yet.")).toHaveCount(6);   // hero and stacked: none, unread, one
    await expect(main.getByText("Nothing measured yet.")).toHaveCount(2);
    await expect(main.getByText("Readings below 0 cannot be stacked: they are drawn as 0.")).toBeVisible();
    await expect(main.locator('[aria-label="Stacked spike"]').first()).toContainText("far from the rest");
    await expect(main.getByText("Parts below 0 are listed but not in the bar.")).toBeVisible();
    await expect(main.getByTestId("bar-down")).toHaveCount(5);
    for (const b of await main.getByTestId("bar-up").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(1.9);
    await sound(main, 9);
    await shot(page, `edges-board-${look}`);

    await go("health");
    await expect(main.getByTestId("no-trend")).toHaveCount(3);
    await sound(main, 3);
    await shot(page, `edges-health-${look}`);
    await main.getByRole("button", { name: "Charts over time ›" }).click();
    const view = card(page).getByTestId("charts-view");
    await expect(view.getByTestId("metric-chart")).toHaveCount(KEYS.length);
    await expect(view.getByTestId("metric-none")).toHaveCount(2);
    await expect(view.locator("[data-metric=one]")).toContainText("One reading in this window, drawn as a dot.");
    await expect(view.locator("[data-metric=spike]")).toContainText("90,000 W is far from the rest");
    // No level's number is cut by the chart's left edge, and no two run into each other.
    const clash = await view.evaluate((el) => [...el.querySelectorAll("[data-testid=metric-svg]")].flatMap((svg) => {
      const left = svg.getBoundingClientRect().left, t = [...svg.querySelectorAll("[data-testid=metric-level] text")].map((x) => x.getBoundingClientRect()).sort((a, b) => a.top - b.top);
      return t.filter((b, i) => b.left < left - 0.5 || (i > 0 && b.top < t[i - 1].bottom - 3)).map(() => svg.getAttribute("aria-label"));
    }));
    expect(clash).toEqual([]);
    await sound(view, KEYS.length);
    if (shots) { await page.setViewportSize({ width, height: 2000 }); await shot(page, `edges-over-time-${look}`); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  });
}

test("pointing at a day reads that day, a gap as no reading", async ({ page }) => {
  await open(page, "/p/flues/lines");
  const gaps = chart(page, "Line gaps"), svg = gaps.getByRole("img");
  const box = (await svg.boundingBox())!;
  const over = (i: number) => svg.hover({ position: { x: ((6 + (i / 13) * 308) / 320) * box.width, y: box.height / 2 } });
  await over(3);
  await expect(gaps.getByTestId("chart-readout")).toHaveText("6W");
  await over(4);
  await expect(gaps.getByTestId("chart-readout")).toContainText("—");
  await expect(gaps.getByTestId("chart-when")).toHaveText("Dec 5, no reading");
});
