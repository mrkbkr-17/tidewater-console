import { chromium, expect, test, type Browser, type Page } from "@playwright/test";
import { CARDS, PAGES, cardLoaded, countRequests, crowded, faults, ready, withCanals } from "./canals";
import { card } from "./kit";

// Every page at 200% browser zoom and with large system text: nothing is cut off,
// nothing lies over anything else, tables fold or scroll, and the bars leave room to read. Zoom halves the window and
// doubles the dots. Large text is the browser's own text size (16 unless the person changed it), set when it starts.
// Screenshots go to E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png" }); };

withCanals();

/** cards: the pop-ups are walked that way too. */
type Way = { name: string; width: number; height: number; dots?: number; text?: number; theme?: string; cards?: boolean };
const WAYS: Way[] = [
  { name: "a 1280 window at 200% zoom", width: 640, height: 400, dots: 2, cards: true },
  { name: "a 1920 window at 200% zoom", width: 960, height: 540, dots: 2 },
  { name: "a 1280 window, text at 200%", width: 1280, height: 800, text: 32, cards: true },
  { name: "a 1920 window, text at 150%", width: 1920, height: 1080, text: 24 },
  { name: "a tablet, text at 200%", width: 768, height: 1024, text: 32 },
  { name: "a phone, text at 200%", width: 390, height: 844, text: 32, cards: true },
];

const browsers = new Map<number, Browser>();
test.afterAll(async () => { for (const b of browsers.values()) await b.close(); });

/** A page seen that way, in a browser whose own text size is way.text. */
async function seen(way: Way, baseURL: string | undefined): Promise<Page> {
  const text = way.text ?? 16;
  if (!browsers.has(text)) browsers.set(text, await chromium.launch({ args: ["--blink-settings=defaultFontSize=" + text] }));
  const ctx = await browsers.get(text)!.newContext({ baseURL, viewport: { width: way.width, height: way.height }, deviceScaleFactor: way.dots ?? 1 });
  if (way.theme) await ctx.addInitScript((v) => localStorage.setItem("edw-theme", v), way.theme);
  const page = await ctx.newPage();
  await page.goto("/signin/start?next=/app/");   // sample mode signs the first made-up person in
  expect(await root(page)).toBeCloseTo(Math.min(text, Math.max(16, way.width * 0.054)), 1);
  return page;
}
/** The size of 1rem: the reader's text size, held back on a phone (styles/index.css). */
const root = (page: Page) => page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).fontSize));
/** Words that stayed small although the reader's text is larger: the console's smallest type is 10 at the usual size. */
const small = async (page: Page) => page.evaluate((least) => [...document.querySelectorAll<HTMLElement>("body *")]
  .filter((e) => [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim()) && e.checkVisibility() && !e.closest("svg"))
  .filter((e) => parseFloat(getComputedStyle(e).fontSize) < least).map((e) => "too small: " + e.textContent!.trim().slice(0, 40)), (10 * await root(page)) / 16 - 0.1);
const all = async (page: Page) => [...await faults(page), ...await crowded(page)];

test("the words in a chart over time are as large as the reader's text, on a phone too", async ({ baseURL }) => {
  for (const way of [WAYS[0], WAYS[2], { name: "a phone", width: 390, height: 844 }, WAYS[5]]) {
    const page = await seen(way, baseURL);
    await ready(page, "/p/lamps/energy");
    await page.getByRole("button", { name: /^Charts over time/ }).first().click();
    const chart = page.getByTestId("metric-svg").first();
    await chart.focus();
    const usual = await root(page) / 16;
    const size = () => chart.evaluate((s) => Number(s.querySelector("text")!.getAttribute("font-size")) * (s as SVGSVGElement).getScreenCTM()!.a);
    await expect.poll(size, way.name).toBeGreaterThan(9 * usual);
    // The cursor's words stay inside the chart from its first reading to its last.
    for (let i = 0; i < 60; i += 6) {
      for (let k = 0; k < 6; k++) await chart.press("ArrowLeft");
      const out = await chart.evaluate((s) => { const c = s.querySelector("[data-testid=metric-cursor] rect")!.getBoundingClientRect(), b = s.getBoundingClientRect(); return c.left < b.left - 1 || c.right > b.right + 1; });
      expect(out, way.name + ", step " + i).toBe(false);
    }
    expect(await crowded(page)).toEqual([]);
    await shot(page, "zoom-chart-" + way.width + "-" + (way.text ?? "zoom"));
    await page.context().close();
  }
});

test("in a low window the whole menu scrolls as one, and its last entry and Sign out can be reached", async ({ baseURL }) => {
  const page = await seen(WAYS[1], baseURL);
  await ready(page, "/");
  const list = page.locator(".side-menu-list");
  expect(await list.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeLessThanOrEqual(1);
  for (const e of [page.getByRole("navigation", { name: "Agents" }).getByRole("link").last(), page.getByRole("button", { name: "Sign out" })]) {
    await e.focus();
    await expect(e).toBeInViewport({ ratio: 1 });
  }
  await page.context().close();
});

for (const way of [WAYS[0], WAYS[2], WAYS[5]]) test("the search box's last result and its foot are in sight, also when no list could be read, in " + way.name, async ({ baseURL }) => {
  const page = await seen(way, baseURL);
  for (const broken of [false, true]) {
    if (broken) await page.route("**/api/v1/plugins/*/pages/**", (r) => r.fulfill({ status: 500, json: { message: "It broke." } }));
    await ready(page, "/");
    await page.getByRole("button", { name: /^Search or jump to/ }).first().click();
    await card(page).getByRole("combobox").fill("a");   // finds more than fits
    if (broken) await expect(card(page).getByRole("button", { name: "Try again" })).toBeInViewport({ ratio: 1 });
    await expect(card(page).getByText("Shows only what you may open", { exact: true })).toBeInViewport({ ratio: 1 });
    const last = card(page).getByRole("option").last();
    // Results still coming in draw the list again, so the option that was last can be gone while it is scrolled to.
    await expect(async () => { await last.scrollIntoViewIfNeeded({ timeout: 1000 }); await expect(last).toBeInViewport({ ratio: 1, timeout: 1000 }); }).toPass({ timeout: 10_000 });
    expect(await faults(page)).toEqual([]);
    await shot(page, "zoom-search-" + way.width + "-" + (way.text ?? "zoom") + (broken ? "-not-read" : ""));
  }
  await page.context().close();
});

for (const way of WAYS) {
  const tag = way.width + "-" + (way.text ?? "zoom") + (way.theme ?? "");
  test("every page reads in " + way.name, async ({ baseURL }) => {
    test.setTimeout(240_000);
    const page = await seen(way, baseURL);
    const bad: Record<string, string[]> = {};
    for (const path of PAGES) {
      await ready(page, path);
      const f = [...await all(page), ...await small(page)];
      if (f.length) bad[path] = f;
      await shot(page, "zoom-" + tag + path.replace(/\//g, "_"));
    }
    await page.goto("/app/p/canals/queue?display=1");
    await expect(page.getByTestId("display-page")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const tablet = [...await all(page), ...await small(page)];
    if (tablet.length) bad["tablet view"] = tablet;
    await shot(page, "zoom-" + tag + "_display");
    await page.context().close();
    expect(bad).toEqual({});
  });

  if (way.cards) test("every pop-up card reads in " + way.name, async ({ baseURL }) => {
    test.setTimeout(240_000);
    const page = await seen(way, baseURL);
    const bad: Record<string, string[]> = {};
    await countRequests(page);
    for (const [i, [path, press]] of CARDS.entries()) {
      await ready(page, path);
      // Beside the menu the person's own card is in the menu, not in a pop-up.
      if (String(press[0]) === "/^You:/" && !await page.getByRole("button", { name: press[0] }).first().isVisible()) continue;
      for (const name of press) await page.getByRole("button", { name }).first().click({ timeout: 5_000 });
      await expect(card(page)).toBeVisible();
      await cardLoaded(page);
      const f = await all(page);
      if (f.length) bad[path + " " + press.join(" ")] = f;
      await shot(page, "zoom-" + tag + "-card-" + i);
    }
    await page.context().close();
    expect(bad).toEqual({});
  });
}
