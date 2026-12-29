import { expect, test, type Page } from "@playwright/test";
import { DESK_CARDS, PAGES, cardLoaded, countRequests, ready, withCanals } from "./canals";
import { dimFocus, faintCursor, faintEdges, faintMarks, goneMarks, hoverAll, switchOff, unpicked, weak } from "./contrast";
import { card, LOOKS } from "./kit";

// Every page and pop-up in the dark looks and with the computer's own contrast settings:
// focus marks, chart lines, bars, badges and dots 3 to 1 against what is beside them; with more contrast asked for, words 7 to 1;
// in high contrast (forced colours, as Windows does it) nothing drawn vanishes and what is picked stands out.
// Words in the plain looks are a11y-pages.spec.ts's; here also words under the pointer, in controls switched off and in a chart's hover box.
// The inks themselves, two by two: web/src/styles/words.test.ts.
// Marks under the pointer, the line at the time a chart is pointed at, and the edge of boxes to type in when more contrast is asked
// for.

// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });
withCanals();

type Ask = { colorScheme?: "light" | "dark"; contrast?: "more"; forcedColors?: "active" };

async function walk(page: Page, theme: string, ask: Ask, check: () => Promise<string[]>, height = 844) {
  test.setTimeout(300_000);
  await page.emulateMedia({ reducedMotion: "reduce", ...ask });
  await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
  await page.setViewportSize({ width: 1280, height });
  const bad: Record<string, string[]> = {};
  const look = async (where: string) => { const f = await check(); if (f.length) bad[where] = f; };
  for (const path of PAGES) { await ready(page, path); await look(path); }
  await countRequests(page);
  for (const [path, press] of DESK_CARDS) {
    await ready(page, path);
    await page.getByRole("button", { name: press }).first().click();
    await expect(page.locator("[role=dialog], [role=menu]").last()).toBeVisible();
    await cardLoaded(page);
    await look(path + " " + press.source);
  }
  expect(bad).toEqual({});
}

for (const theme of LOOKS)
  test(`focus, charts, badges and dots stand out (${theme})`, async ({ page }) =>
    walk(page, theme, {}, async () => {
      const found = await faintMarks(page);
      const leave = await hoverAll(page);
      found.push(...(await faintMarks(page)).map((f) => "under the pointer: " + f));
      await leave();
      return [...found, ...await dimFocus(page)];
    }));

// The computer's rule gives one light set and one dark set, whatever look is picked.
for (const theme of LOOKS)
  test(`more contrast asked for: words 7 to 1, marks and focus strong (${theme})`, async ({ page }) =>
    walk(page, theme, { contrast: "more" }, async () => [...await weak(page, 7 / 4.5), ...await faintMarks(page, 4.5), ...await faintEdges(page), ...await dimFocus(page)]));

// The person's palette decides, not the console's look: a light look picked here may meet a black page.
for (const [theme, colorScheme] of [["light", "dark"], ["midnight", "light"], ["tide", "dark"], ["slate", "light"], ["contrast-dark", "light"]] as const)
  test(`high contrast: nothing vanishes, what is picked shows (${theme} look, ${colorScheme} palette)`, async ({ page }) =>
    walk(page, theme, { forcedColors: "active", colorScheme }, async () =>
      [...await weak(page), ...await goneMarks(page), ...await faintMarks(page), ...await unpicked(page), ...await dimFocus(page)]));

// A window high enough for the whole page, so that what lies under each word is read where it stands.
for (const theme of LOOKS) {
  test(`words can be read under the pointer and in controls switched off (${theme})`, async ({ page }) =>
    walk(page, theme, {}, async () => {
      const found = (await weak(page)).map((f) => "as it is: " + f);
      const leave = await hoverAll(page);
      found.push(...(await weak(page)).map((f) => "under the pointer: " + f));
      await leave();
      await switchOff(page);
      return [...found, ...(await weak(page)).map((f) => "switched off: " + f)];
    }, 4000));

  test(`a chart's words, marks and the line at the time can be seen while a time on it is pointed at (${theme})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
    await page.setViewportSize({ width: 1280, height: 2000 });
    await ready(page, "/p/canals/overview");
    await page.getByRole("img", { name: /^Water through every gate/ }).hover();
    await expect(page.getByTestId("chart-cursor")).toHaveCount(1);   // a line has no width, so it is never "visible" to Playwright
    expect([...await weak(page), ...await faintMarks(page), ...await faintCursor(page)]).toEqual([]);
    await ready(page, "/p/lamps/energy");
    await page.getByRole("button", { name: /^Charts over time/ }).first().click();
    await card(page).getByTestId("metric-svg").first().hover();
    await expect(card(page).getByTestId("metric-cursor").first()).toBeVisible();
    expect([...await weak(page), ...await faintMarks(page), ...await faintCursor(page)]).toEqual([]);
  });

  test(`a control switched off does not look like one that works, and a hidden card's row can be read (${theme})`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
    await ready(page, "/");
    await page.getByRole("button", { name: /^Customize$/ }).click();
    const first = card(page).getByRole("list", { name: "Home cards" }).getByRole("listitem").first();
    const look = (name: RegExp) => first.getByRole("button", { name }).evaluate((e) => { const s = getComputedStyle(e); return { ink: s.color, fill: s.backgroundColor }; });
    await expect(first.getByRole("button", { name: /up$/ })).toBeDisabled();
    const off = await look(/up$/), on = await look(/down$/);
    expect(off.ink).not.toBe(on.ink);
    expect(off.fill).not.toBe(on.fill);
    await first.getByRole("checkbox").uncheck();
    expect(await weak(page)).toEqual([]);
  });
}
