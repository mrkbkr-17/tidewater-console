import { expect, test, type Page } from "@playwright/test";
import { A4, PAGES, charts, countRequests, faults, onPaper, ready, settled, withCanals } from "./canals";
import { card, LOOKS } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Every page prints cleanly to paper or PDF (styles/print.css): no menu, bar, page tabs
// or buttons; the sample banner, the charts and every word kept; always the light look; a pop-up card prints whole. PDFs
// go to E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";

withCanals();

/** The page as a PDF, as a person's browser makes it: background fills off, as browsers have it at first. */
async function pdf(page: Page, name: string) {
  const bytes = (await page.pdf({ preferCSSPageSize: true, format: "A4", ...(shots ? { path: shots + "/print-" + name + ".pdf" } : {}) })).toString("latin1");
  return (bytes.match(/\/Type\s*\/Page\b/g) || []).length;
}

for (const theme of LOOKS) {
  test("every page prints without the menu, with its charts and the sample banner (" + theme + ")", async ({ page }) => {
    test.setTimeout(240_000);
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
    const bad: Record<string, string[]> = {};
    for (const path of PAGES) {
      await page.emulateMedia({ media: "screen" });
      await page.setViewportSize({ width: 1280, height: 800 });
      await ready(page, path);
      const before = await charts(page);
      await page.emulateMedia({ media: "print" });
      await page.setViewportSize(A4);
      const f = [...await faults(page), ...await onPaper(page)];
      const after = await charts(page);
      for (const c of before) if (!after.includes(c)) f.push("chart gone: " + c);
      if (f.length) bad[path] = f;
      await page.emulateMedia({ media: null });
      await page.setViewportSize({ width: 1280, height: 800 });
      if (theme === "light") await pdf(page, theme + path.replace(/\//g, "_"));
    }
    expect(bad).toEqual({});
  });
}

/** The page as it is, laid out on an A4 sheet. */
async function toPaper(page: Page) {
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize(A4);
}

const CARDS: [string, RegExp][] = [["/p/lamps/energy", /^Charts over time/], ["/p/lamps/energy", /^Month forecast/], ["/p/canals/board", /^Month forecast/],
  ["/p/canals/canals", /^arn:aws/], ["/p/canals/canals", /^New canal$/], ["/p/canals/canals", /^Plan inspection$/], ["/settings/tags", /^Edit cost-center$/]];
test("an open pop-up card is printed whole, in place of the page behind it", async ({ page }) => {
  test.setTimeout(120_000);
  // The charts answer late, as on a busy machine: the card must be printed with them, not while it says "Loading".
  let late = 0;
  await page.route(/\/pages\/energy\/charts\?/, async (r) => { late++; await new Promise((go) => setTimeout(go, 1_000)); await r.continue(); });
  await countRequests(page);
  const bad: Record<string, string[]> = {};
  for (const [i, [path, press]] of CARDS.entries()) {
    await page.emulateMedia({ media: null });
    await page.setViewportSize({ width: 1280, height: 500 });   // a low window: most cards scroll inside themselves
    await ready(page, path);
    await page.getByRole("button", { name: press }).first().click();
    await expect(card(page)).toBeVisible();
    await settled(page);
    const sheets = await pdf(page, "card-" + i);
    await toPaper(page);
    const f = [...await faults(page), ...await onPaper(page)];
    if (sheets !== (i === 0 ? 2 : 1)) f.push("sheets of paper: " + sheets);   // eight charts take two
    if (await page.locator("#content").isVisible()) f.push("the page behind is printed too");
    const cut = await card(page).evaluate((e) => e.scrollHeight - e.clientHeight);
    if (cut > 1) f.push("the card is cut short by " + cut);
    if (f.length) bad[path + " " + press] = f;
  }
  expect(bad).toEqual({});
  expect(late, "the charts were asked for, and late").toBeGreaterThan(0);
});

test("with the command menu open, the page is printed and not the menu", async ({ page }) => {
  await ready(page, "/p/lamps/lamps");
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("dialog", { name: "Command menu" })).toBeVisible();
  await toPaper(page);
  await expect(page.locator("[role=dialog]")).toBeHidden();
  await expect(page.locator("main h1")).toBeVisible();
});

test("a long list runs over as many sheets as it needs, and a search in use is printed with it", async ({ page }) => {
  await page.route(/\/pages\/canals$/, async (r) => {
    const res = await r.fetch();
    const doc = await res.json();
    doc.rows = Array.from({ length: 60 }, (_, i) => ({ ...doc.rows[0], key: "n" + i, title: "canal-number-" + i }));
    await r.fulfill({ response: res, json: doc });
  });
  await ready(page, "/p/canals/canals");
  await expect(page.getByText("canal-number-59")).toHaveCount(1);
  expect(await pdf(page, "long")).toBeGreaterThan(4);
  const search = page.getByRole("searchbox");
  await toPaper(page);
  await expect(search, "an empty search box says nothing on paper").toBeHidden();
  await page.emulateMedia({ media: null });
  await search.fill("canal-number-5");
  await page.emulateMedia({ media: "print" });
  await expect(search).toBeVisible();
  await expect(search).toHaveValue("canal-number-5");
});

test("paper is white with dark words in every theme, also with a buyer's own dark theme", async ({ page }) => {
  await page.route("**/app/theme.css", (r) => r.fulfill({ contentType: "text/css",
    body: ":root, :root[data-theme] { --bg: 10 10 10; --panel: 20 20 20; --fg: 240 240 240; --muted: 200 200 200; --line: 40 40 40; }" }));
  for (const theme of LOOKS) {
    await page.emulateMedia({ media: null, colorScheme: "dark" });
    await ready(page, "/");
    await page.evaluate((v) => localStorage.setItem("edw-theme", v), theme);
    await ready(page, "/");
    await page.emulateMedia({ media: "print", colorScheme: "dark" });
    const look = await page.evaluate(() => ({ page: getComputedStyle(document.body).backgroundColor, words: getComputedStyle(document.querySelector("main h1")!).color,
      card: getComputedStyle(document.querySelector("main section.rounded-card")!).backgroundColor, fills: getComputedStyle(document.querySelector("main section.rounded-card")!).printColorAdjust }));
    expect(look, theme).toEqual({ page: "rgb(255, 255, 255)", words: "rgb(22, 23, 26)", card: "rgb(255, 255, 255)", fills: "exact" });
  }
});
