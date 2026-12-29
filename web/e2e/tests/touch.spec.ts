import { expect, test, type Page } from "@playwright/test";
import { CARDS, PAGES, faults, ready, withCanals } from "./canals";
import { card, menu } from "./kit";

// On a phone and a tablet every button, link, box and menu entry is at least 44 by 44 px to a finger, nothing covers it, and
// nothing needs a mouse over it to be seen or to work. The browser is a touch
// one (no hover, a coarse pointer). Screenshots go to E2E_SHOTS when it is set (look checks), never to Git;
// of the screen only, as a picture of the whole page makes the browser forget it is a touch one.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png" }); };

test.use({ hasTouch: true, isMobile: true });
withCanals();

/** What a finger would miss: a control under 44 px either way, one that cannot be seen, one that something lies over.
 *  A link in the middle of a sentence is as tall as its line; a box with words beside it is as big as its label. */
const missed = (page: Page) => page.evaluate(() => {
  const LEAST = 44;
  const out: string[] = [];
  const say = (e: Element) => e.tagName.toLowerCase() + " \"" + (e.getAttribute("aria-label") || e.textContent || e.id || "").trim().slice(0, 40) + "\" ." + String(e.getAttribute("class")).slice(0, 80);
  const open = document.querySelectorAll("[role=dialog], [role=menu]");
  const root = open.length ? open[open.length - 1] : document.body;
  const controls = "button, a[href], summary, select, textarea, input:not([type=hidden]), " +
    ["button", "menuitem", "menuitemcheckbox", "menuitemradio", "option", "tab", "radio", "checkbox", "switch"].map((r) => "[role=" + r + "]").join(", ");
  for (const e of root.querySelectorAll<HTMLElement>(controls)) {
    if (!e.checkVisibility() || e.matches("[data-testid=tl-span]")) continue;   // a timeline's bars: their lane takes the tap (below)
    const box = e instanceof HTMLInputElement ? e.closest("label") : null;
    const target: HTMLElement = box || e;
    if (!box && e.closest(".sr-only")) continue;
    if (e.closest("thead")?.clientWidth === 1) continue;   // a folded table's head, kept for screen readers only
    // An iPhone zooms the page in on a box or list whose words are under 16 px when it is tapped, and does not zoom back out.
    // The test browser does not do that itself, so the size of the words is held.
    const words16 = parseFloat(getComputedStyle(e).fontSize);
    if (e.matches("select, textarea, input:not([type=checkbox], [type=radio], [type=range], [type=file], [type=color], [type=button], [type=submit], [type=reset])") && words16 < 16)
      out.push("an iPhone would zoom in, words of " + words16 + " px: " + say(e));
    if (!target.checkVisibility({ opacityProperty: true, visibilityProperty: true })) { out.push("cannot be seen: " + say(e)); continue; }
    const words = [...(e.parentElement?.childNodes || [])].some((n) => n.nodeType === Node.TEXT_NODE && /\w/.test(n.textContent || ""));
    if (e.tagName === "A" && words && getComputedStyle(e).display === "inline") continue;
    target.scrollIntoView({ block: "center", inline: "nearest" });
    const r = target.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const ours = (px: number, py: number) => { const at = document.elementFromPoint(px, py); return !!at && (target.contains(at) || at.contains(target) && at === target.parentElement && at.tagName === "LABEL"); };
    const off = (e as HTMLButtonElement).disabled;
    if (!off && !ours(x, y)) { const at = document.elementFromPoint(x, y); out.push("covered: " + say(e) + " by " + (at ? say(at) : "nothing")); continue; }
    let w = r.width, h = r.height;
    // A control may take a finger beyond what is drawn of it.
    const half = LEAST / 2 - 1;
    if (h < LEAST - 0.5 && !off && ours(x, y - half) && ours(x, y + half)) h = LEAST;
    if (w < LEAST - 0.5 && !off && ours(x - half, y) && ours(x + half, y)) w = LEAST;
    if (h < LEAST - 0.5 || w < LEAST - 0.5) out.push("too small, " + Math.round(w) + " by " + Math.round(h) + ": " + say(e));
  }
  window.scrollTo(0, 0);
  return [...new Set(out)];
});

/** The pop-up card has opened, reads what it reads and takes taps: measured sooner it is an empty card not yet live. */
async function opened(page: Page) {
  await expect(card(page)).toHaveCSS("pointer-events", "auto");
  let last = "";
  await expect.poll(async () => { const was = last; last = await card(page).innerHTML(); return was === last; }, { intervals: [250] }).toBe(true);
}

const SIZES = [["small phone", 320, 640], ["phone", 390, 844], ["tablet", 768, 1024], ["wide tablet", 1024, 768]] as const;

for (const [size, width, height] of SIZES) {
  test("every control on every page is big enough to tap (" + size + ", " + width + ")", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height });
    const bad: Record<string, string[]> = {};
    for (const path of PAGES) {
      await ready(page, path);
      if (path === "/") expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches && matchMedia("(hover: none)").matches), "a touch screen").toBe(true);
      const f = [...await missed(page), ...await faults(page)];
      if (f.length) bad[path] = f;
      await shot(page, "touch-" + width + path.replace(/\//g, "_"));
    }
    expect(bad).toEqual({});
  });
}

for (const [size, width, height] of [SIZES[1], SIZES[2]]) {
  test("every control in every pop-up card is big enough to tap (" + size + ", " + width + ")", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height });
    const bad: Record<string, string[]> = {};
    for (const [i, [path, press]] of CARDS.entries()) {
      if (width >= 768 && press.some((p) => p.source.startsWith("^You:"))) continue;   // the phone's own card
      await ready(page, path);
      for (const name of press) await page.getByRole("button", { name }).first().tap({ timeout: 5_000 });
      await opened(page);
      const f = [...await missed(page), ...await faults(page)];
      if (f.length) bad[path + " " + press.join(" ")] = f;
      await shot(page, "touch-" + width + "-card-" + i);
    }
    expect(bad).toEqual({});
  });
}

test("menus and lists that open are big enough to tap, and a tap picks (phone)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page, "/p/canals/canals");
  // A filter: its menu, a pick, and the picked chip's own clear button.
  await page.getByRole("button", { name: "Filter by Keeper" }).tap();
  await expect(page.getByRole("menu")).toBeVisible();
  expect(await missed(page), "the filter's menu").toEqual([]);
  await page.getByRole("menuitemcheckbox").first().tap();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await page.getByRole("searchbox").fill("northern");
  await expect(page.getByRole("button", { name: "Clear all" })).toBeVisible();
  expect([...await missed(page), ...await faults(page)], "a picked filter and typed words").toEqual([]);
  await shot(page, "touch-390-filter");
  await page.getByRole("button", { name: "Clear the words" }).tap();
  await expect(page.getByRole("searchbox")).toHaveValue("");
  await page.getByRole("button", { name: "Clear all" }).tap();
  await expect(page.getByRole("button", { name: "Filter by Keeper" })).toBeVisible();

  // A searchable list in a form.
  await ready(page, "/p/canals/order");
  await page.getByRole("combobox", { name: "Where it goes" }).tap();
  for (const o of await page.getByRole("option").all()) expect((await o.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await page.getByRole("option", { name: "North", exact: true }).tap();
  await expect(page.getByRole("combobox", { name: "Where it goes" })).toHaveValue("North");

  // Search: what it finds.
  await page.getByRole("button", { name: /^Search or jump to/ }).tap();
  await card(page).getByRole("combobox").fill("lamp");
  await expect(card(page).getByRole("option").first()).toBeVisible();
  await opened(page);
  expect(await missed(page), "search results").toEqual([]);
  await card(page).getByRole("option", { name: /Lamp overview/ }).first().tap();
  await expect(page).toHaveURL(/lamps-overview/);
});

test("a table's button, a row and a fold work by tap, with nothing to hover (phone and tablet)", async ({ page }) => {
  for (const width of [390, 768]) {
    await page.setViewportSize({ width, height: 900 });
    await ready(page, "/settings/tags");
    await page.getByRole("button", { name: "Edit cost-center" }).tap();
    await expect(page.getByRole("dialog", { name: "cost-center" })).toBeVisible();
    await card(page).getByRole("button", { name: "Close", exact: true }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await ready(page, "/p/canals/canals");
    await page.getByRole("button", { name: /northern-canal-1/ }).first().tap();
    await expect(card(page)).toBeVisible();
    await card(page).getByRole("button", { name: "Close", exact: true }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
});

test("on a tablet an agent's Hide button is in sight without a hover, beside its name, and hides it", async ({ page }) => {
  await page.setViewportSize({ width: 768, height: 1024 });
  await ready(page, "/");
  const agents = page.getByRole("navigation", { name: "Agents" });
  const hide = agents.getByRole("button", { name: "Hide Lamp check from menu" });
  await expect(hide).toHaveCSS("opacity", "1");
  const eye = (await hide.boundingBox())!, words = (await agents.getByText("Lamp check").boundingBox())!;
  expect(words.x + words.width, "the name ends before the button").toBeLessThanOrEqual(eye.x);
  await hide.tap();
  await expect(agents.getByRole("link", { name: /Lamp check/ })).toHaveCount(0);
  await expect(menu(page)).toBeVisible();
  const back = agents.getByRole("button", { name: "Show 1 hidden" });
  expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await back.tap();
  await expect(agents.getByRole("link", { name: /Lamp check/ })).toBeVisible();
});

test("a tap near a thin bar of the 24-hour timeline reads it", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page, "/p/lamps/lamps-overview");
  const bar = page.getByTestId("tl-span").and(page.getByRole("button", { name: /^Lamp check: Nightly check/ }));
  await bar.scrollIntoViewIfNeeded();
  const b = (await bar.boundingBox())!;
  expect(b.width, "far thinner than a finger").toBeLessThan(10);
  expect(b.height).toBeGreaterThanOrEqual(40);
  await page.touchscreen.tap(b.x + b.width / 2 + 14, b.y + b.height / 2);
  await expect(page.getByRole("status").filter({ hasText: "Nightly check" })).toBeVisible();
});
