import { chromium, expect, test, type Browser, type Locator, type Page } from "@playwright/test";
import { LINE, cardLoaded, countRequests, crowded, faults, ready, withCanals } from "./canals";
import { card } from "./kit";

// Help on two lines with "more". In a tool's settings card long help shows two whole
// lines, then dots and a "more" button, on purpose. Two things are held here:
// 1. The fault check itself (crowded in canals.ts): it lets such a box pass only when the shown lines are whole and "more"
//    opens the whole text with nothing cut, and still reports every other cut text. Made-up pages, one per case.
// 2. "more" on the real card ("Edit Water levels" of the stand-in tool): on a small phone, with text at 200%, and in a
//    right-to-left language, the whole help opens, every line inside its box, on the screen and with nothing over it.
// The measurements are printed (a line starting "MEASURED") so a run's note can quote them.

const TEXT = "The lock keeper's readings for the northern canal, kept for seven years and read once a month by the water board, and then some more words to fill four lines.";
const sheet = "<style>body{margin:0;padding:8px;width:280px;font:14px/20px sans-serif}.row{display:flex;gap:4px;align-items:flex-end}"
  + ".clamp{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;min-width:0}button{font:inherit;padding:0;border:0}</style>";
/** A "more" button as the page has it: beside the text, it takes the clamp off and becomes "less". `does` is what a press does. */
const toggle = "const t=this.parentElement.firstElementChild,o=this.getAttribute('aria-expanded')==='true';t.classList.toggle('clamp',o);this.setAttribute('aria-expanded',String(!o));this.textContent=o?'more':'less'";
const button = (does = toggle, name = "more") => "<button type=button aria-expanded=false onclick=\"" + does + "\">" + name + "</button>";
const CASES: [string, string, RegExp | null][] = [
  ["two whole lines and a \"more\" that opens the whole text", "<span class=row><span class=clamp>" + TEXT + "</span>" + button() + "</span>", null],
  ["a text really cut by its box, half a line showing", "<div style=\"height:30px;overflow:hidden\">" + TEXT + "</div>", /^cut at the top or bottom: div/],
  ["two lines and dots with no \"more\" button", "<span class=row><span class=clamp>" + TEXT + "</span></span>", /no "more" button beside it/],
  ["a button beside it that is not \"more\"", "<span class=row><span class=clamp>" + TEXT + "</span>" + button(toggle, "details") + "</span>", /no "more" button beside it/],
  ["a \"more\" somewhere else on the page, not beside it", "<span class=row><span class=clamp>" + TEXT + "</span></span><p>" + button() + "</p>", /no "more" button beside it/],
  ["a \"more\" that is switched off", "<span class=row><span class=clamp>" + TEXT + "</span>" + button().replace("<button", "<button disabled") + "</span>", /no "more" button beside it/],
  ["a second shown line cut in half, \"more\" beside it", "<span class=row><span class=clamp style=\"max-height:30px\">" + TEXT + "</span>" + button() + "</span>", /^cut at the top or bottom: span/],
  ["only one of the two lines shown, \"more\" beside it", "<span class=row><span class=clamp style=\"max-height:20px\">" + TEXT + "</span>" + button() + "</span>", /the 1 shown of 2 lines are not whole/],
  ["a \"more\" that does nothing", "<span class=row><span class=clamp>" + TEXT + "</span>" + button("void 0") + "</span>", /"more" opened nothing/],
  ["a \"more\" that says it opened and shows no more", "<span class=row><span class=clamp>" + TEXT + "</span>" + button("this.setAttribute('aria-expanded','true')") + "</span>", /after "more": /],
  ["a \"more\" that opens a text still cut by a box around it", "<div style=\"max-height:50px;overflow:hidden\"><span class=row><span class=clamp>" + TEXT + "</span>" + button() + "</span></div>", /after "more": a line is cut at the top or bottom/],
  ["a \"more\" that opens other words", "<span class=row><span class=clamp>" + TEXT + "</span>" + button(toggle + ";t.textContent='Other words. '.repeat(12)") + "</span>", /after "more": not the same text/],
  ["a \"more\" that opens and cannot be shut", "<span class=row><span class=clamp>" + TEXT + "</span>" + button("if(this.textContent==='more'){" + toggle + "}") + "</span>", /"more" did not shut again/],
  ["a side menu name on two whole lines, the full name in its title", "<div class=side-menu-list><a class=row title=\"" + TEXT + ": all fine\"><span class=clamp>" + TEXT + "</span></a></div>", null],
  ["a side menu name with no title", "<div class=side-menu-list><a class=row><span class=clamp>" + TEXT + "</span></a></div>", /no "more" button beside it/],
  ["a side menu name whose title is another text", "<div class=side-menu-list><a class=row title=\"Lock keeper\"><span class=clamp>" + TEXT + "</span></a></div>", /no "more" button beside it/],
  ["a side menu name with its second line cut in half", "<div class=side-menu-list><div class=row title=\"" + TEXT + "\"><span class=clamp style=\"max-height:30px\">" + TEXT + "</span></div></div>", /^cut at the top or bottom: span/],
  ["a name with its title, not in the side menu", "<a class=row title=\"" + TEXT + "\"><span class=clamp>" + TEXT + "</span></a>", /no "more" button beside it/],
  ["shown lines cut by a box around the clamp", "<div style=\"height:30px;overflow:hidden\"><span class=row><span class=clamp>" + TEXT + "</span>" + button() + "</span></div>", /^cut at the top or bottom: span/],
];

test("the fault check lets two whole lines with a working \"more\" pass, and reports every other cut text as cut", async ({ page }) => {
  const got: Record<string, string[]> = {}, wrong: string[] = [];
  for (const [name, body, want] of CASES) {
    await page.setContent(sheet + body);
    // The made-up page is what the case says: the text is longer than what its box shows.
    expect(await page.evaluate(() => { const e = document.querySelector<HTMLElement>(".clamp") ?? document.querySelector<HTMLElement>("div")!; return e.scrollHeight - e.clientHeight; }), name).toBeGreaterThan(15);
    const f = await crowded(page);
    got[name] = f;
    // Reported as cut, with the reason the case is about (a second line may say what else the same fault broke).
    if (want ? !f.some((line) => want.test(line)) || !f.every((line) => line.startsWith("cut at the top or bottom: ")) : f.length) wrong.push(name + ": " + JSON.stringify(f));
    // The check leaves the page as it found it, whatever it pressed (but for the two buttons made not to shut or not to open).
    if (!/cannot be shut|says it opened/.test(name)) expect(await page.locator("button[aria-expanded=true]").count(), name + ": left open").toBe(0);
  }
  expect(wrong, JSON.stringify(got, null, 1)).toEqual([]);
});

/** The help under a field: its text box, each line of the text, and the button beside it. */
const measure = (help: Locator) => help.evaluate((row) => {
  const text = row.firstElementChild as HTMLElement, s = getComputedStyle(text), box = text.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(text);
  const lines: { top: number; bottom: number; left: number; right: number }[] = [];
  for (const c of range.getClientRects()) {
    if (c.width < 1) continue;
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.top - c.top) < c.height / 2) { last.left = Math.min(last.left, c.left); last.right = Math.max(last.right, c.right); last.bottom = Math.max(last.bottom, c.bottom); }
    else lines.push({ top: c.top, bottom: c.bottom, left: c.left, right: c.right });
  }
  const b = row.querySelector<HTMLElement>(":scope > button");
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    letters: (text.textContent || "").length, words: (text.textContent || "").replace(/\s+/g, " ").trim(), clamp: s.webkitLineClamp, direction: s.direction,
    fontPx: round(parseFloat(s.fontSize)), linePx: round(parseFloat(s.lineHeight)), rootPx: round(parseFloat(getComputedStyle(document.documentElement).fontSize)),
    box: { top: round(box.top), bottom: round(box.bottom), left: round(box.left), right: round(box.right), height: round(box.height) }, hiddenPx: text.scrollHeight - text.clientHeight,
    lines: lines.map((l) => ({ top: round(l.top), bottom: round(l.bottom), left: round(l.left), right: round(l.right) })),
    button: b ? { name: (b.textContent || "").trim(), open: b.getAttribute("aria-expanded"), seen: b.checkVisibility() && b.getBoundingClientRect().width > 1 } : null,
    screen: document.documentElement.clientWidth,
  };
});
type Measured = Awaited<ReturnType<typeof measure>>;
const inBox = (m: Measured) => m.lines.filter((l) => l.top >= m.box.top - 0.5 && l.bottom <= m.box.bottom + 0.5 && l.left >= m.box.left - 0.5 && l.right <= m.box.right + 0.5).length;

/** Each line of the opened help is on the screen and is what a finger would touch there: nothing lies over it, nothing clips it. */
const covered = (help: Locator) => help.evaluate((row) => {
  const text = row.firstElementChild as HTMLElement, out: string[] = [];
  text.scrollIntoView({ block: "center" });
  const range = document.createRange();
  range.selectNodeContents(text);
  for (const c of range.getClientRects()) {
    if (c.width < 1) continue;
    if (c.top < 0 || c.bottom > window.innerHeight || c.left < 0 || c.right > document.documentElement.clientWidth) { out.push("off the screen at " + Math.round(c.top)); continue; }
    for (const x of [c.left + 2, (c.left + c.right) / 2, c.right - 2]) for (const y of [c.top + c.height * 0.25, c.bottom - c.height * 0.25]) {
      const at = document.elementFromPoint(x, y);
      if (!at || !text.contains(at)) out.push("covered at " + Math.round(x) + "," + Math.round(y) + " by " + (at ? at.tagName.toLowerCase() + "." + String(at.getAttribute("class")).slice(0, 40) : "nothing"));
    }
  }
  return out;
});

type Way = { name: string; width: number; height: number; text?: number; locale?: string; fits?: boolean };
const browsers = new Map<number, Browser>();
test.afterAll(async () => { for (const b of browsers.values()) await b.close(); });

async function seen(way: Way, baseURL: string | undefined): Promise<Page> {
  const text = way.text ?? 16;
  if (!browsers.has(text)) browsers.set(text, await chromium.launch({ args: ["--blink-settings=defaultFontSize=" + text] }));
  const ctx = await browsers.get(text)!.newContext({ baseURL, viewport: { width: way.width, height: way.height }, locale: way.locale ?? "en-GB" });
  const page = await ctx.newPage();
  await countRequests(page);
  await page.goto("/signin/start?next=/app/");   // sample mode signs the first made-up person in
  return page;
}

/** Opens "Edit Water levels" that way and proves "more" on each of its helps. */
async function proveMore(way: Way, baseURL: string | undefined, words: string) {
  const page = await seen(way, baseURL);
  await ready(page, "/settings/tools/canals");
  await page.getByRole("button", { name: /^Edit Water levels$/ }).first().click();
  await expect(card(page)).toBeVisible();
  await cardLoaded(page);
  if (way.locale) expect(await page.evaluate(() => document.documentElement.dir), way.name).toBe("rtl");
  const helps = card(page).locator("span[id$='-help']");
  await expect(helps, way.name + ": both fields have help").toHaveCount(2);
  let proved = 0;
  for (const help of await helps.all()) {
    const shut = await measure(help);
    expect(shut.words, way.name).toBe(words);
    if (way.fits && !shut.hiddenPx) {
      // Room for the whole help: nothing hidden, so no dots and no button.
      expect(shut.button, way.name + ": no \"more\" where the help fits").toBeNull();
      console.log("MEASURED " + JSON.stringify({ way: way.name, fits: true, shut }));
      continue;
    }
    // Shut: two whole lines in the box, the rest hidden under it, and "more" beside it.
    expect(shut.clamp, way.name).toBe("2");
    expect(shut.hiddenPx, way.name + ": the help is longer than two lines here").toBeGreaterThan(1);
    expect(shut.button, way.name + ": a \"more\" button sits with the help").toEqual({ name: "more", open: "false", seen: true });
    expect(inBox(shut), way.name + ": two whole lines shown").toBe(2);
    expect(shut.box.height, way.name + ": the box is two lines high").toBeGreaterThanOrEqual(2 * shut.linePx - 0.5);
    expect(await crowded(page), way.name + ", shut").toEqual([]);
    // A real press, as a finger or a mouse does it.
    await help.getByRole("button", { name: "more", exact: true }).click();
    await expect(help.getByRole("button", { name: "less", exact: true })).toHaveAttribute("aria-expanded", "true");
    const open = await measure(help);
    expect(open.words, way.name + ": the same text, whole").toBe(words);
    expect(open.clamp, way.name).toBe("none");
    expect(open.hiddenPx, way.name + ": nothing hidden under the box").toBeLessThanOrEqual(1);
    // Shut, "more" takes room beside the words; open, they have the whole width, so there may be a line fewer than lay hidden.
    expect(open.lines.length, way.name + ": more lines than the two").toBeGreaterThan(2);
    expect(inBox(open), way.name + ": every line is in the text's box").toBe(open.lines.length);
    for (const l of open.lines) expect(l.left >= 0 && l.right <= open.screen, way.name + ": on the screen").toBe(true);
    expect(await covered(help), way.name + ": every line can be seen").toEqual([]);
    expect([...await faults(page), ...await crowded(page)], way.name + ", open").toEqual([]);
    console.log("MEASURED " + JSON.stringify({ way: way.name, shut, open }));
    await help.getByRole("button", { name: "less", exact: true }).click();
    await expect(help.getByRole("button", { name: "more", exact: true })).toHaveAttribute("aria-expanded", "false");
    expect(inBox(await measure(help)), way.name + ": two lines again").toBe(2);
    proved++;
  }
  if (!way.fits) expect(proved, way.name).toBe(2);
  await page.context().close();
}

const WAYS: Way[] = [
  { name: "a small phone, 320 wide", width: 320, height: 844 },
  { name: "a small phone, 320 wide, text at 200%", width: 320, height: 844, text: 32 },
  { name: "a phone, 390 wide, text at 200%", width: 390, height: 844, text: 32 },
  { name: "a 1280 window, text at 200%", width: 1280, height: 800, text: 32, fits: true },
  { name: "a small phone, 320 wide, right to left (ar-EG)", width: 320, height: 844, locale: "ar-EG" },
];
const ARABIC = "قراءات حارس الهويس للقناة الشمالية (Canal 7)، محفوظة منذ 7 سنوات وتُقرأ مرة كل شهر، ويراجعها مجلس المياه في نهاية كل سنة.";

test.describe("the stand-in's own words", () => {
  withCanals();
  for (const way of WAYS) test("\"more\" opens the whole help of Edit Water levels, nothing cut: " + way.name, async ({ baseURL }) => {
    test.setTimeout(90_000);
    await proveMore(way, baseURL, LINE);
  });
});

test.describe("Arabic words", () => {
  // As a name, so the tool's own description of its settings (where the help is) carries it too.
  withCanals({}, { [LINE]: ARABIC });
  for (const way of [WAYS[4], { name: "a phone, 390 wide, text at 200%, right to left (he-IL)", width: 390, height: 844, text: 32, locale: "he-IL" }])
    test("\"more\" opens the whole Arabic help of Edit Water levels, nothing cut: " + way.name, async ({ baseURL }) => {
      test.setTimeout(90_000);
      await proveMore(way, baseURL, ARABIC);
    });
});
