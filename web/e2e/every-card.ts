import { expect, type Page } from "@playwright/test";
import { goWhole, TECHNICAL } from "./tests/kit";

// Opens every tab of the tools that are plugged in, and on each tab every button and link that leads to a card or to a page of the same tab, once,
// each from a fresh page. Nothing inside a card is pressed. Found: what a person could not use, in one list, so one fault does not hide the next.

const BAD = /could not (draw|be shown|read)|can’t be shown|sent a (plan|page|list) the console|not plugged in|not answering/i;
/** Rows that differ only by their name or number open the same kind of card: this many of each are tried. */
const SAME = 2, MOST = 60;

const loaded = (page: Page) => expect(page.getByRole("main").getByText(/^(Loading|Working out)/)).toHaveCount(0);
async function go(page: Page, path: string) {
  await goWhole(page, path);
  await loaded(page);
}
async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
  await loaded(page);
}
/** The part of the page a row stands in, so the rows of two lists are not taken for one. */
const pressable = (page: Page) => page.getByRole("main").locator("button:visible, a[href*='?']:visible, [role=button]:visible");

/** Faults the made-up tools show on purpose: the pumps never answer, and the fans' file fails the first time. */
const ON_PURPOSE = /\/plugins\/(pumps\/|lamps\/list-file\/csv\/fans)/, PUMPS = /Not answering just now: Pumps \(test\)\./g;

export async function everyCard(page: Page, ids: string[], more: string[] = []) {
  const wrong: string[] = [], opened: string[] = [];
  let at = "";
  page.on("pageerror", (e) => wrong.push(`${at}: page error ${e}`));
  page.on("response", (r) => { if (r.status() >= 500 && !ON_PURPOSE.test(r.url())) wrong.push(`${at}: ${r.status()} ${new URL(r.url()).pathname}`); });
  const look = async (all: string) => {
    const words = all.replace(PUMPS, "");
    for (const bad of [TECHNICAL, BAD]) { const m = bad.exec(words); if (m) wrong.push(`${at}: "${words.slice(Math.max(0, m.index - 60), m.index + 60).replace(/\s+/g, " ")}"`); }
    if (!await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)) wrong.push(`${at}: wider than the screen`);
  };
  await go(page, "/app/");
  const { plugins } = await (await page.request.get("/api/v1/plugins")).json() as { plugins: { id: string; settings?: boolean; tabs: { key: string }[] }[] };
  const pages = plugins.filter((p) => ids.includes(p.id)).flatMap((p) => [...p.tabs.map((t) => `/app/p/${p.id}/${t.key}`), ...(p.settings ? [`/app/settings/tools/${p.id}`] : [])]);
  expect(pages.length, "no tabs to open").toBeGreaterThan(0);
  for (const path of [...pages, ...more]) {
    at = path;
    await go(page, path);
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await look(await page.getByRole("main").innerText());
    // A press can take something away for good ("Got it"), so each is found again by its name, not by its place on the first look.
    const names = () => pressable(page).evaluateAll((all) => all.map((el) => `${el.closest("tr, li") ? "row " + (el.closest("table, ul")?.getAttribute("aria-label") ?? "") + " " + [...(el.closest("tr, li")!.querySelectorAll("button, a"))].indexOf(el) : (el.getAttribute("aria-label") || el.textContent || "").trim()}`));
    const kinds = new Map<string, number>(), tried: [string, number][] = [];
    for (const n of await names()) { const k = kinds.get(n) ?? 0; kinds.set(n, k + 1); if (k < SAME && tried.length < MOST) tried.push([n, k]); }
    for (const [n0, k] of tried) {
      await go(page, path);
      const i = (await names()).map((n, at) => (n === n0 ? at : -1)).filter((x) => x >= 0)[k];
      if (i === undefined) continue;
      const one = pressable(page).nth(i);
      if (await one.isDisabled()) continue;
      const name = ((await one.getAttribute("aria-label")) || (await one.innerText())).trim().replace(/\s+/g, " ").slice(0, 60);
      at = `${path} > ${name}`;
      try { await one.click({ timeout: 5_000 }); } catch { wrong.push(`${at}: cannot be pressed`); continue; }
      await page.waitForTimeout(150);
      await settled(page);
      const cards = page.getByRole("dialog"), n = await cards.count();
      if (n) {
        opened.push(at);
        const card = cards.last(), words = await card.innerText();
        await look(words);
        if (words.trim().length < 15) wrong.push(`${at}: an empty card`);
        await page.keyboard.press("Escape");
        for (let i = 0; i < 6 && await cards.count() >= n; i++) await page.waitForTimeout(25);   // 150 ms at most
        if (await cards.count() >= n) wrong.push(`${at}: Escape does not close the card`);
      } else await look(await page.getByRole("main").innerText());
    }
  }
  console.log(`${pages.length + more.length} pages, ${opened.length} cards opened:\n${opened.join("\n")}`);
  expect(wrong, wrong.join("\n")).toEqual([]);
}
