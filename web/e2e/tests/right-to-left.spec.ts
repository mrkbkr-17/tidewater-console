import { expect, test, type Browser, type Page } from "@playwright/test";
import { A4, CARDS, LINE, PAGES, charts, crowded, faults, onPaper, ready, settled, countRequests, withCanals } from "./canals";
import { card, menu } from "./kit";

// Right-to-left languages on every page: in a browser set to Arabic or Hebrew the
// layout is mirrored, while numbers, code, charts and copy buttons stay left to right, and nothing is cut or overlaps.
// The stand-in's own names and sentences are Arabic and Hebrew here, its ids and figures as they were. Pictures go to
// E2E_SHOTS when it is set (look checks). The tablet view and paper are walked too.

const ARABIC = "قراءات حارس الهويس للقناة الشمالية (Canal 7)، محفوظة منذ 7 سنوات وتُقرأ مرة كل شهر.";
// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });
withCanals({ [LINE]: ARABIC, "Water held this month": "المياه هذا الشهر", "Recent activity": "פעילות אחרונה" }, {
  "Canals (test)": "القنوات (test)", "Canals and waterways": "القنوات والممرات", "Lock keeper": "שומר הסכר", "Waiting boats": "القوارب المنتظرة",
});

test.use({ trace: "off", screenshot: "off" });

const shots = process.env.E2E_SHOTS || "";

async function pageIn(browser: Browser, locale: string, theme: "light" | "dark", width = 1280, height = 800) {
  const page = await (await browser.newContext({ locale, viewport: { width, height } })).newPage();
  await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
  await countRequests(page);
  return page;
}

/** Texts with no right-to-left letter in them (a number, a time, an id, an English sentence) whose signs are not drawn from
 *  left to right in the order they are written: "5-" for "-5", "8 / 3" for "3 / 8", ".Done" for "Done.". */
const turned = (page: Page) => page.evaluate(() => {
  const RTL = /[\u{590}-\u{8FF}\u{FB1D}-\u{FDFF}\u{FE70}-\u{FEFC}]/u;
  const out: string[] = [];
  const open = document.querySelectorAll("[role=dialog]");
  const root = open.length ? open[open.length - 1] : document.body;
  const inline = (e: Element) => getComputedStyle(e).display === "inline";
  for (const box of root.querySelectorAll<HTMLElement>("*")) {
    if (box.closest(".sr-only, select, textarea, title") || !box.checkVisibility() || inline(box)) continue;
    // The box's own line of text: its text and that of the inline parts in it, not of boxes inside it.
    const texts: Text[] = [];
    const walk = (e: Element) => {
      for (const n of e.childNodes) {
        if (n.nodeType === Node.TEXT_NODE) texts.push(n as Text);
        else if (n instanceof Element && inline(n)) walk(n);
      }
    };
    if (/flex|grid/.test(getComputedStyle(box).display)) for (const n of box.childNodes) { if (n.nodeType === Node.TEXT_NODE) texts.push(n as Text); }
    else walk(box);
    const all = texts.map((t) => t.data).join("");
    if (!all.trim() || RTL.test(all)) continue;
    let was: DOMRect | null = null;
    for (const t of texts) {
      let bad = false;
      for (let i = 0; i < t.length && !bad; i++) {
        if (/\s/.test(t.data[i])) continue;
        const r = document.createRange();
        r.setStart(t, i); r.setEnd(t, i + 1);
        const b = r.getBoundingClientRect();
        if (!b.width) continue;
        if (was && Math.min(was.bottom, b.bottom) - Math.max(was.top, b.top) > b.height / 2 && b.left < was.left - 1) bad = true;
        was = b;
      }
      if (bad) { out.push("turned round: " + all.trim().slice(0, 60) + " ." + String(box.getAttribute("class")).slice(0, 70)); break; }
    }
  }
  return [...new Set(out)];
});

/** Code, charts and copy boxes that are drawn from right to left. */
const wrongWay = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  for (const e of document.querySelectorAll<HTMLElement>("code, pre, kbd, svg text, .readout, [role=meter], [role=img], [data-testid=copy-box], [data-testid=bars-columns]")) {
    if (e.checkVisibility() && getComputedStyle(e).direction !== "ltr") out.push("right to left: " + e.tagName + " ." + String(e.getAttribute("class")).slice(0, 80));
  }
  for (const b of document.querySelectorAll<HTMLElement>("[data-testid=copy-box]")) {
    const code = b.querySelector("code")!.getBoundingClientRect(), button = b.querySelector("button")!.getBoundingClientRect();
    if (button.width && button.left < code.left) out.push("copy button on the left of its code");
  }
  return out;
});

const check = async (page: Page) => [...await faults(page), ...await crowded(page), ...await turned(page), ...await wrongWay(page)];

// Each language in each look, one on a computer and the other on a phone.
for (const [locale, theme, size, width, height] of [["ar-EG", "light", "computer", 1280, 800], ["ar-EG", "dark", "phone", 390, 844],
  ["he-IL", "dark", "computer", 1280, 800], ["he-IL", "light", "phone", 390, 844]] as const) {
  const name = `${locale}, ${theme}, ${size}`;
  const shot = async (page: Page, what: string) => { if (shots) await page.screenshot({ path: `${shots}/rtl-${locale}-${theme}-${width}-${what}.png`, fullPage: true }); };

  test(`every page is mirrored, nothing cut, turned round or overlapping (${name})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const page = await pageIn(browser, locale, theme, width, height);
    const bad: Record<string, string[]> = {};
    for (const path of PAGES) {
      await ready(page, path);
      await settled(page);
      const f = await check(page);
      if (await page.evaluate(() => document.documentElement.dir) !== "rtl") f.push("the page is not right to left");
      // The title starts at the page's right edge, where the menu is on a computer.
      const [title, main] = [await page.locator("main h1").first().evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h); return r.getBoundingClientRect().right; }),
        await page.locator("main").evaluate((m) => m.getBoundingClientRect().right - parseFloat(getComputedStyle(m).paddingRight))];
      if (Math.abs(title - main) > 40) f.push(`the title ends at ${Math.round(title)}, the page at ${Math.round(main)}`);
      if (width > 1000) {
        const side = (await menu(page).boundingBox())!;
        if (side.x < main) f.push("the menu is not on the right of the page");
      }
      if (f.length) bad[path] = f;
      await shot(page, "page" + path.replace(/\//g, "_"));
    }
    await page.context().close();
    expect(bad).toEqual({});
  });

  test(`every pop-up is mirrored, nothing cut, turned round or overlapping (${name})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const page = await pageIn(browser, locale, theme, width, height);
    const bad: Record<string, string[]> = {};
    for (const [i, [path, press]] of CARDS.entries()) {
      await ready(page, path);
      await settled(page);
      // "You:" (the person) is a button on a phone only; on a tablet and a computer it sits in the menu.
      if (!await page.getByRole("button", { name: press[0] }).count() && width > 700 && press[0].test("You:")) continue;
      for (const b of press) await page.getByRole("button", { name: b }).first().click({ timeout: 5_000 });
      await expect(card(page)).toBeVisible();
      await settled(page);
      const f = await check(page);
      if (f.length) bad[path + " " + press.join(" ")] = f;
      await shot(page, "card-" + i);
    }
    await page.context().close();
    expect(bad).toEqual({});
  });
}

test("the tablet view is mirrored, its clock and figures left to right (he-IL, dark)", async ({ browser }) => {
  const page = await pageIn(browser, "he-IL", "dark");
  await page.goto("/app/p/canals/queue?display=1");
  await expect(page.getByTestId("display-page")).toBeVisible();
  await settled(page);
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  expect(await check(page)).toEqual([]);
  if (shots) await page.screenshot({ path: shots + "/rtl-display.png", fullPage: true });
  await page.context().close();
});

// On paper (styles/print.css): the sheet is mirrored like the screen, with the same things left to right, and nothing of
// the screen's frame comes back. From Light in one language and from Dark in the other.
for (const [locale, theme] of [["ar-EG", "light"], ["he-IL", "dark"]] as const) {
  test(`every page on paper is mirrored, nothing cut, turned round or overlapping (${locale}, from ${theme})`, async ({ browser }) => {
    test.setTimeout(240_000);
    const page = await pageIn(browser, locale, theme);
    const bad: Record<string, string[]> = {};
    for (const path of PAGES) {
      await page.emulateMedia({ media: "screen" });
      await page.setViewportSize({ width: 1280, height: 800 });
      await ready(page, path);
      await settled(page);
      const before = await charts(page);
      await page.emulateMedia({ media: "print" });
      await page.setViewportSize(A4);
      const f = [...await check(page), ...await onPaper(page)];
      if (await page.evaluate(() => document.documentElement.dir) !== "rtl") f.push("the sheet is not right to left");
      const after = await charts(page);
      for (const c of before) if (!after.includes(c)) f.push("chart gone: " + c);
      const title = await page.locator("main h1").first().evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h); return r.getBoundingClientRect().right; });
      if (Math.abs(title - A4.width) > 40) f.push(`the title ends at ${Math.round(title)}, the sheet at ${A4.width}`);
      if (f.length) bad[path] = f;
      if (shots) {
        await page.screenshot({ path: `${shots}/rtl-paper-${locale}${path.replace(/\//g, "_")}.png`, fullPage: true });
        await page.emulateMedia({ media: null });
        await page.pdf({ preferCSSPageSize: true, format: "A4", path: `${shots}/rtl-paper-${locale}${path.replace(/\//g, "_")}.pdf` });
      }
    }
    await page.context().close();
    expect(bad).toEqual({});
  });
}

test("an open pop-up card on paper is mirrored and whole (ar-EG)", async ({ browser }) => {
  test.setTimeout(120_000);
  const page = await pageIn(browser, "ar-EG", "light", 1280, 500);   // a low window: most cards scroll inside themselves
  const bad: Record<string, string[]> = {};
  for (const [i, [path, press]] of ([["/p/lamps/energy", /^Charts over time/], ["/p/canals/board", /^Month forecast/], ["/p/canals/canals", /^arn:aws/],
    ["/p/canals/canals", /^New canal$/], ["/settings/tags", /^Edit cost-center$/]] as const).entries()) {
    await page.emulateMedia({ media: null });
    await page.setViewportSize({ width: 1280, height: 500 });
    await ready(page, path);
    await page.getByRole("button", { name: press }).first().click();
    await expect(card(page)).toBeVisible();
    await settled(page);
    await expect(card(page).getByText(/^Loading/)).toHaveCount(0);
    await page.emulateMedia({ media: "print" });
    await page.setViewportSize(A4);
    // A card may be longer than a sheet: it runs on to the next one.
    const f = [...await check(page), ...await onPaper(page)].filter((x) => !x.startsWith("the pop-up is higher than the screen"));
    if (await page.locator("#content").isVisible()) f.push("the page behind is printed too");
    const cut = await card(page).evaluate((e) => e.scrollHeight - e.clientHeight);
    if (cut > 1) f.push("the card is cut short by " + cut);
    if (f.length) bad[path + " " + press] = f;
    if (shots) await page.screenshot({ path: `${shots}/rtl-paper-card-${i}.png`, fullPage: true });
  }
  await page.context().close();
  expect(bad).toEqual({});
});

test("charts keep their time from left to right, and their arrow keys", async ({ browser }) => {
  const page = await pageIn(browser, "ar-EG", "light");
  await ready(page, "/p/canals/board");
  await settled(page);
  const left = async (l: ReturnType<Page["locator"]>) => (await l.boundingBox())!.x;
  const lanes = page.getByTestId("lanes");
  expect(await left(lanes.getByText("0d", { exact: true }).last())).toBeLessThan(await left(lanes.getByText("240d", { exact: true }).last()));
  const dots = await lanes.getByTestId("lane-dot").evaluateAll((all) => all.map((d) => d.getBoundingClientRect().left));
  expect(dots).toEqual([...dots].sort((a, b) => a - b));
  const stacked = page.getByTestId("stacked");
  expect(await left(stacked.getByText("Nov 18"))).toBeLessThan(await left(stacked.getByText("today")));
  const bars = await page.getByTestId("bars-columns").getByRole("listitem").evaluateAll((all) => all.map((d) => d.getBoundingClientRect().left));
  expect(bars.length).toBeGreaterThan(20);
  expect(bars).toEqual([...bars].sort((a, b) => a - b));
  await page.getByRole("button", { name: /^Month forecast/ }).first().scrollIntoViewIfNeeded();

  await ready(page, "/p/lamps/energy");
  await page.getByRole("button", { name: /^Charts over time/ }).first().click();
  const chart = page.getByTestId("metric-svg").first();
  await chart.focus();
  const at = () => page.getByTestId("metric-cursor").first().locator("line").evaluate((l) => Number(l.getAttribute("x1")));
  await page.keyboard.press("ArrowLeft");
  const first = await at();
  await page.keyboard.press("ArrowLeft");
  const second = await at();
  expect(second).toBeLessThan(first);
  await page.keyboard.press("ArrowRight");
  expect(await at()).toBeGreaterThan(second);
  await page.context().close();
});

test("choices in a row, a filter's menu and arrows that point somewhere follow the mirrored page", async ({ browser }) => {
  const page = await pageIn(browser, "he-IL", "dark");
  await ready(page, "/settings/appearance");
  const looks = page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio");
  const [one, two] = [(await looks.nth(0).boundingBox())!, (await looks.nth(1).boundingBox())!];
  expect(two.x).toBeLessThan(one.x);
  await looks.nth(0).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(looks.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(looks.nth(0)).toBeFocused();

  // The mark of a field to search is at its start, clear of the words in it.
  await ready(page, "/p/canals/order");
  const field = page.getByRole("combobox", { name: "Where it goes" });
  const [around, mark] = [(await field.boundingBox())!, (await field.locator("xpath=..").locator("svg").first().boundingBox())!];
  expect(mark.x).toBeGreaterThan(around.x + around.width / 2);

  await ready(page, "/p/canals/canals");
  await settled(page);
  const filter = page.getByRole("button", { name: "Filter by Status" });
  const from = (await filter.boundingBox())!;   // before the menu opens: the page behind it is out of reach then
  await filter.click();
  const list = page.getByRole("menu");
  await expect(list).toHaveAttribute("dir", "rtl");
  const box = (await list.boundingBox())!;
  expect(Math.abs(box.x + box.width - (from.x + from.width))).toBeLessThan(16);
  await page.keyboard.press("Escape");
  // A row's status is English and its line Arabic: the line is one piece, its first word on its right.
  const line = await page.locator("main li bdi").first().evaluate((b) => {
    const at = (from: number) => { const r = document.createRange(); r.setStart(b.firstChild!, from); r.setEnd(b.firstChild!, from + 1); return r.getBoundingClientRect().left; };
    return [at(0), at(b.textContent!.length - 2)];
  });
  expect(line[1]).toBeLessThan(line[0]);
  // Its flag comes after a gap, not against the last word.
  const gap = await page.locator("main li em").first().evaluate((f) => {
    const words = document.createRange(); words.selectNodeContents([...f.childNodes].find((n) => n.nodeType === Node.TEXT_NODE)!);
    const a = words.getBoundingClientRect(), b = f.parentElement!.querySelector("bdi")!.getBoundingClientRect();
    return Math.max(a.left - b.right, b.left - a.right);
  });
  expect(gap).toBeGreaterThan(4);
  // A row's arrow is at its far end, the left, and points there.
  const arrow = page.locator("main li button svg.lucide-chevron-right").first();
  expect(await arrow.evaluate((a) => new DOMMatrix(getComputedStyle(a).transform).a)).toBe(-1);
  await page.context().close();
});

test("a left-to-right language is laid out as before", async ({ browser }) => {
  const page = await pageIn(browser, "de-DE", "light");
  await ready(page, "/p/canals/canals");
  await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  expect((await menu(page).boundingBox())!.x).toBeLessThan(100);
  await page.context().close();
});
