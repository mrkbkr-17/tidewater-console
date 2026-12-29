import { expect, test, type Browser, type Page } from "@playwright/test";
import { CARDS, PAGES, countRequests, ready, settled, withCanals } from "./canals";
import { card } from "./kit";

// Sizes, counts, money and times read the same in every browser language and number format.
// The console writes one English format whatever the browser's language: "1,234.5",
// "$12.50", "Dec 17 09:05" on a 24-hour clock. A browser set to German (comma decimals, dot thousands), French (spaces for
// thousands), Hindi (lakh grouping), Arabic (Arabic-Indic digits) or US English with a 12-hour clock must show the same
// words, numbers and hover tips as the reference, letter for letter.

// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });
withCanals();

const ZONE = "Europe/Berlin";
const REF = "en-GB";
// German and Arabic on every page and pop-up; US English (12-hour clock) and French (spaces in numbers) on every page.
const LOCALES: [string, boolean][] = [["de-DE", true], ["ar-EG", true], ["en-US", false], ["fr-FR", false]];

/** What a person reads: the page's text, and the hover tips and names of everything on it. */
const reading = (page: Page) => page.evaluate(() => {
  const root = document.querySelectorAll("[role=dialog]").length ? [...document.querySelectorAll("[role=dialog]")].pop()! : document.body;
  const out = ((root as HTMLElement).innerText || "").split("\n").map((l) => l.trim()).filter(Boolean);
  for (const e of root.querySelectorAll("[title], [aria-label], time[datetime]")) {
    for (const a of ["title", "aria-label", "datetime"]) { const v = e.getAttribute(a); if (v) out.push(a + ": " + v); }
  }
  for (const e of root.querySelectorAll<HTMLInputElement>("input, textarea")) if (e.value) out.push("value: " + e.value);
  return out;
});

/** Letters no English format writes: other digits, the thin and hard spaces some languages put in numbers, a decimal
 *  comma between digits ("12,5" with one or two digits after, which is no thousands mark). */
const FOREIGN = /[\u{660}-\u{669}\u{6F0}-\u{6F9}\u{966}-\u{96F}\u{A0}\u{202F}\u{200E}\u{200F}\u{61C}]|\d,\d{1,2}(?!\d)|\d\.\d{3}(?![\dZ])/u;

// Relative times ("4m ago") may tick between two pages read a few seconds apart.
const steady = (lines: string[]) => lines.map((l) => l.replace(/\b\d+[mhd] ago\b|\bin \d+[mhd]\b|just now/g, "~"));

/** A page in a browser of that language, its open questions counted from the start. */
async function pageIn(browser: Browser, locale: string) {
  const page = await (await browser.newContext({ locale, timezoneId: ZONE })).newPage();
  await countRequests(page);
  return page;
}

/** Opens a page, or a page then its pop-up, and reads it. */
async function readOne(page: Page, where: string) {
  const [path, ...press] = where.split(" ");
  await ready(page, path);
  await settled(page);
  if (!press.length) return steady(await reading(page));
  const hit = CARDS.find(([p, b]) => p === path && b.join(" ") === press.join(" "))!;
  for (const name of hit[1]) await page.getByRole("button", { name }).first().click({ timeout: 5_000 });
  await expect(card(page)).toBeVisible();
  await settled(page);
  await expect(card(page).getByText(/^(Loading|Working out|Reading the lists)/)).toHaveCount(0);
  return steady(await reading(page));
}

// A time's machine-readable form (ISO, the same in every language by its own rules) carries seconds that tick on.
const diff = (x: string[], y: string[]) => { const a = x.filter(seen), b = y.filter(seen); return d2(a, b); };
const digits = (l: string) => l.replace(/[0-9]/g, "9");
const seen = (l: string) => !l.startsWith("datetime: ");
const d2 = (a: string[], b: string[]) => [...b.filter((l) => !a.includes(l)).map((l) => "+ " + l), ...a.filter((l) => !b.includes(l)).map((l) => "- " + l)];

// Many pages in five languages: no trace or pictures, which would hold every page of the run in memory.
test.use({ trace: "off", screenshot: "off" });

// "You:" is a button on a phone only.
const POPUPS = CARDS.filter(([, b]) => !b[0].test("You: x")).map(([p, b]) => p + " " + b.join(" "));

test("every page and pop-up in the reference language writes numbers and times in the console's one format", async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await pageIn(browser, REF);
  const bad: Record<string, string[]> = {};
  for (const place of [...PAGES, ...POPUPS]) {
    const odd = (await readOne(page, place)).filter((l) => FOREIGN.test(l));
    if (odd.length) bad[place] = odd;
  }
  await page.context().close();
  expect(bad).toEqual({});
});

for (const [locale, popups] of LOCALES) {
  test("every page" + (popups ? " and pop-up" : "") + " reads the same in " + locale + " as in " + REF, async ({ browser }) => {
    test.setTimeout(300_000);
    const ref = await pageIn(browser, REF);
    const page = await pageIn(browser, locale);
    const bad: Record<string, string[]> = {};
    // Peek's log grows while it is read, so it is left out here (its words are checked in the reference language).
    for (const place of popups ? [...PAGES, ...POPUPS.filter((p) => !p.includes("Peek"))] : PAGES) {
      // The same place in both languages one after the other, and once more if a clock ticked over in between.
      // Live readings (a chart's latest value) may move on every read: then each digit counts as one, so the format is
      // still compared letter for letter (marks, spaces, digits of which script, AM or PM).
      let d: string[] = [];
      for (let round = 0; round < 2 && (round === 0 || d.length); round++) {
        const a = await readOne(ref, place), b = await readOne(page, place);
        d = diff(a, b);
        if (d.length && round === 1) d = diff(a.map(digits), b.map(digits));
      }
      if (d.length) bad[place] = d.slice(0, 12);
    }
    await ref.context().close();
    await page.context().close();
    expect(bad).toEqual({});
  });
}

// A browser's own number box read typed text by its language's rules and dropped what it could not read: "1,5" went
// to the tool as 15. The console's boxes read one way in every language, and ask again when it could be two.
for (const locale of ["de-DE", "ar-EG", "en-US"]) {
  test("a number typed in a tool's form is sent as meant in " + locale, async ({ browser }) => {
    const page = await pageIn(browser, locale);
    await ready(page, "/p/canals/order");
    const gates = page.getByLabel("Gates (optional)");
    const sent: unknown[] = [];
    page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/plan")) sent.push(r.postDataJSON()?.fields?.gates); });
    const show = page.getByRole("button", { name: "Show the plan" });
    await gates.fill("1,500");
    await show.click();
    await expect(page.getByText('Write 1500, or 1.5 for the decimal ("1,500" can be read either way).')).toBeVisible();
    await gates.fill("12abc");
    await show.click();
    await expect(page.getByText("Enter a number.")).toBeVisible();
    expect(sent).toEqual([]);
    await page.getByRole("combobox", { name: "Where it goes" }).fill("North");
    await page.getByRole("option", { name: "North", exact: true }).first().click();
    await gates.fill(locale === "ar-EG" ? String.fromCodePoint(0x661, 0x66b, 0x665) : "1,5");
    await show.click();
    await expect.poll(() => sent).toEqual([1.5]);
    await page.context().close();
  });
}
