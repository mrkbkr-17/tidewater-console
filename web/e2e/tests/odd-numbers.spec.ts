import { expect, test, type Page } from "@playwright/test";
import { open, pagesOf, plugIn, TECHNICAL } from "./kit";

// Numbers from a tool that are huge, long, 0, below 0, fractions or no numbers at all, on every kind of card, list and chart in
// a real browser: written plainly, inside their cards, and no picture broken. The
// stand-in "Weirs (test)" has one page for each; it is plugged in for this file only. Screenshots go to E2E_SHOTS when set.

const shots = process.env.E2E_SHOTS || "";

/** One page each. "none" is what a program sends when it has no number. */
const VALUES: Record<string, unknown> = {
  long: 987654321098765, petabytes: 5629499534213120, largest: 1.7e308, below: -123456789.129, fraction: 0.30000000000000004, tiny: 0.00000012, zero: 0, none: "NaN", list: [1],
};
const KEYS = Object.keys(VALUES);
const day = (i: number) => `2026-12-${String(i + 1).padStart(2, "0")}`;
const panel = (kind: string, rest: object) => ({ kind, key: kind, title: `A ${kind}`, label: `A ${kind}`, ...rest });
function numbers(v: unknown) {
  return { contract: "v1", kind: "summary", title: "Numbers", cards: [{ label: "Flow", value: v, unit: "GB", of: v }, { label: "Trend", value: v, series: [1, v, 2, 3] }, { label: "Third", value: v }, { label: "Fourth", value: v }],
    head: { needs: v }, asks: { count: v, title: "Questions" }, meters: [{ key: "m", label: "Slots", value: v, of: 4 }, { key: "n", label: "Of", value: 2, of: v }],
    charts: ["line", "bar"].map((kind) => ({ key: kind, title: `A ${kind}`, kind, unit: "GB", series: [{ label: "a", points: [1, v, 3, 2, 4].map((x, i) => [day(i), x]) }] })) };
}
function board(v: unknown) {
  return { contract: "v1", kind: "summary", title: "Board", board: [
    { panels: [panel("hero", { value: v, unit: "GB", ranges: [{ key: "a", label: "a", series: [1, v, 3, 2] }] })] },
    { panels: [1, 2, 3, 4].map((i) => ({ ...panel("stat", { value: v, unit: "GB", meter: { value: v, of: 9 } }), key: `s${i}` })) },
    { panels: [1, 2, 3, 4].map((i) => ({ ...panel("tile", { value: v, unit: "GB", series: [1, v, 2] }), key: `t${i}` })) },
    { panels: [panel("split", { segments: [{ label: "a", value: v }, { label: "b", value: 2 }] }), panel("figures", { corner: v, rows: [{ label: "a", figure: v }] })] },
    { panels: [panel("ranked", { switch: [{ key: "a", label: "a", title: "A ranked", rows: [{ label: "a", value: v }, { label: "b", value: 2 }] }] }), panel("budget", { spent: v, of: 9 })] },
    { panels: [panel("stacked", { series: [{ label: "a", points: [1, v, 2, 3] }, { label: "b", points: [1, 2, 3, 4] }] }), panel("lanes", { max: 10, rows: [{ label: "a", value: v }, { label: "b", value: 3 }] })] },
    { panels: [panel("bars", { views: [{ readouts: [{ value: v, unit: "GB" }, { value: v }], columns: [{ label: "a", value: v }, { label: "b", value: 2 }, { label: "c", parts: [{ value: v }, { value: 1 }] }] }] }),
      panel("cards", { items: [{ title: "a", figures: [{ value: v, line: "days" }, { value: v, line: "cost" }] }] })] },
    { panels: [panel("kpis", { items: [1, 2, 3, 4].map((i) => ({ key: `k${i}`, label: "Kpi", value: v, unit: "ms", series: [1, v, 2] })) })] },
  ] };
}
const rows = () => ({ contract: "v1", kind: "list", title: "Rows", rows: KEYS.map((k) => ({ key: k, title: k, status: "ok", tone: "ok", rich: { figures: [{ label: "Size", value: VALUES[k] }, { label: "Files", value: VALUES[k] }] } })) });
const tab = (key: string, kind = "summary") => ({ key, label: key, who: ["everyone"], page: { kind, source: `/v1/pages/${key}` } });
const answers: Record<string, () => unknown> = {
  "/v1/plugin.json": () => ({ contract: "v1", id: "weirs", name: "Weirs (test)", version: "0.0.1", section: { label: "Weirs" },
    now_checks: [{ key: "flow", label: "Flow" }],
    tabs: [...KEYS.flatMap((k) => [tab(k), tab(`${k}-board`)]), tab("rows", "list")] }),
  "/v1/health": () => ({ ok: true }),
  "/v1/status": () => ({ tone: "ok", line: "Flowing", numbers: [{ label: "Litres", value: 1234567.891 }] }),
  "/v1/needs": () => ({ items: [] }),
  "/v1/agents": () => ({ agents: [] }),
  "/v1/pages/rows": rows,
  ...Object.fromEntries(KEYS.flatMap((k) => [[`/v1/pages/${k}`, () => numbers(VALUES[k])], [`/v1/pages/${k}-board`, () => board(VALUES[k])]])),
};

plugIn("weirs", pagesOf(answers));

/** What is wrong on the page: words or figures out of their card or over each other's, and broken pictures. */
const faults = (page: Page) => page.getByRole("main").evaluate((main) => {
  const out: string[] = [];
  for (const el of main.querySelectorAll<HTMLElement>(".readout, .mini-value, .meter-num, .asks-num, .font-mono")) {
    if (!el.textContent?.trim() || el.closest("svg, .sr-only") || !el.getClientRects().length) continue;
    let box: Element = el.parentElement!;   // the nearest card or row that has a box of its own
    while (box !== main && !(box.matches(".kpi-card, [data-testid=tile], [data-testid=kpi], section, li, .rounded-card") && box.getClientRects().length)) box = box.parentElement!;
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect(), b = box.getBoundingClientRect();
    if (r.right > b.right + 1 || r.left < b.left - 1) out.push(`out of its card: ${el.textContent}`);
  }
  // A long number broken in two reads as two numbers.
  for (const el of main.querySelectorAll<HTMLElement>(".readout, .mini-value, .meter-num, .asks-num")) {
    const word = el.firstChild;
    if (word?.nodeType !== Node.TEXT_NODE || !/\d/.test(word.textContent || "")) continue;
    const range = document.createRange();
    range.selectNode(word);
    if (new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1) out.push(`broken in two: ${word.textContent}`);
  }
  for (const list of main.querySelectorAll("[data-testid=readouts], [data-testid=card-item] > div")) {
    const each = [...list.children].map((c) => c.getBoundingClientRect());
    if (each.some((a, i) => each.some((b, j) => j > i && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1))) out.push(`over each other: ${list.textContent}`);
  }
  for (const svg of main.querySelectorAll("svg[role=img]")) {
    if (/NaN|Infinity|undefined/.test(svg.outerHTML)) out.push(`broken: ${svg.getAttribute("aria-label")}`);
    const b = svg.getBoundingClientRect();
    for (const s of svg.querySelectorAll("path, rect[rx]")) {
      const r = s.getBoundingClientRect();
      if (r.top < b.top - 4 || r.bottom > b.bottom + 4 || r.left < b.left - 4 || r.right > b.right + 4) out.push(`out of its chart: ${svg.getAttribute("aria-label")}`);
    }
  }
  if (document.documentElement.scrollWidth > window.innerWidth) out.push("wider than the screen");
  return out;
});

for (const [look, width, theme] of [["desktop", 1280, "light"], ["wide", 1680, "dark"], ["phone", 390, "light"]] as const) {
  test(`every odd number on every card, list and chart (${look})`, async ({ page }) => {
    test.setTimeout(150_000);
    const errors: string[] = [], wrong: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
    for (const path of [...KEYS.flatMap((k) => [k, `${k}-board`]), "rows", "home"]) {
      await page.setViewportSize({ width: 1280, height: 900 });   // a phone has no menu at the side for open() to wait for
      await open(page, path === "home" ? "/" : `/p/weirs/${path}`);
      await page.setViewportSize({ width, height: 900 });
      const main = page.getByRole("main");
      await expect(main.getByText(path === "rows" ? "petabytes" : path === "home" ? "987,654,321,098,765" : path.endsWith("-board") ? "Kpi" : "Fourth").first()).toBeVisible();
      if (shots) await page.screenshot({ path: `${shots}/odd-${path}-${look}.png`, fullPage: true });
      wrong.push(...(await faults(page)).map((f) => `${path}: ${f}`));
      await expect(main).not.toContainText(TECHNICAL);
      await expect(main).not.toContainText(/\d\.\d{5}|\de[+-]?\d|[Cc]an’t be shown/);
    }
    expect([...new Set(wrong)]).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test("the same number reads the same on a card, a panel and in Now; no number is a dash in words", async ({ page }) => {
  await open(page, "/p/weirs/below");
  await expect(page.locator(".kpi-num").first()).toContainText("-123,456,789.13");
  await open(page, "/p/weirs/below-board");
  for (const id of ["hero-value", "tile-value", "kpi-value"]) await expect(page.getByTestId(id).first()).toContainText("-123,456,789.13");
  await open(page, "/p/weirs/none");
  await expect(page.locator(".kpi-card").first()).toContainText("No value yet.");
  await expect(page.getByTestId("meter-none").first()).toHaveText("No reading");
  await open(page, "/p/weirs/none-board");
  await expect(page.getByTestId("budget")).toContainText("No value yet.");
  await open(page);
  await expect(page.getByRole("region", { name: "Now" }).getByText("1,234,567.89 litres")).toBeVisible();
});
