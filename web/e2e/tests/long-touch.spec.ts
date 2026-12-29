import { expect, test, type Page } from "@playwright/test";
import { ready, withCanals } from "./canals";
import { card, onIphone } from "./kit";

// On a phone, words trimmed with dots can be read whole by touch, as a mouse reads them on hover: a tap on a pop-up's trimmed title shows it whole in a small note; a finger resting on a
// trimmed entry of the tab bar shows its whole name without opening it, and a plain tap still opens it.

test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png" }); };

// An id with a digest at its end: nowhere to break, far longer than a pop-up's title line.
const LONG_ID = "arn:aws:s3:::" + "northern-canal-water-levels-archive-".repeat(2) + "eu-west-2/"
  + "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const SECTION = "Canals, waterways, locks and weirs north";
withCanals({ "arn:aws:s3:::northern-canal-water-levels-archive-eu-west-2": LONG_ID }, {
  "Canals (test)": "Canals of the northern water board, test", "Canals and waterways": SECTION,
});

const tip = (page: Page) => page.getByTestId("full-text-tip");

/** A finger put down at a place, and what lifts it again: a real one in Chromium. Safari's engine has no way to rest one here, so the page
 *  is told what an iPhone tells it: the pointer's events and, once lifted, a click. */
async function rest(page: Page, at: { x: number; y: number }) {
  if (!onIphone()) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    return () => cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  const tell = (types: string[]) => page.evaluate(({ x, y, types }) => {
    const under = document.elementFromPoint(x, y)!;
    for (const type of types) under.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "touch", pointerId: 7, clientX: x, clientY: y }));
  }, { ...at, types });
  await tell(["pointerdown"]);
  return () => tell(["pointerup", "click"]);
}

/** The note is whole on the screen and none of its words run out of it. */
async function onScreen(page: Page) {
  const box = (await tip(page).boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x, "starts on the screen").toBeGreaterThanOrEqual(0);
  expect(box.y, "starts on the screen").toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, "ends on the screen").toBeLessThanOrEqual(view.width);
  expect(box.y + box.height, "ends on the screen").toBeLessThanOrEqual(view.height);
  expect(await tip(page).evaluate((t) => t.scrollWidth <= t.clientWidth + 1 && t.scrollHeight <= t.clientHeight + 1), "its words fit in it").toBe(true);
}

test("a tap on a pop-up's trimmed title shows it whole, and the next tap puts it away", async ({ page }) => {
  await ready(page, "/p/canals/canals");
  await page.getByRole("button", { name: /^arn:aws/ }).first().tap();
  const title = card(page).getByRole("heading").first().locator("span").last();
  await expect(title).toHaveText(LONG_ID);
  expect(await title.evaluate((e) => e.scrollWidth > e.clientWidth), "trimmed").toBe(true);
  await expect(tip(page)).toHaveCount(0);
  await title.tap();
  await expect(tip(page)).toHaveText(LONG_ID);
  await onScreen(page);
  await shot(page, "touch-title");
  await expect(card(page), "the pop-up stays open").toBeVisible();
  await title.tap();
  await expect(tip(page)).toHaveCount(0);
  await title.tap();
  await expect(tip(page)).toHaveText(LONG_ID);
  // Closing the pop-up takes the note with it.
  await card(page).getByRole("button", { name: "Close", exact: true }).tap();   // not a fold whose words hold "close"
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(tip(page)).toHaveCount(0);
});

test("a finger resting on a trimmed entry of the tab bar shows its whole name and opens nothing; a tap opens it", async ({ page }) => {
  await ready(page, "/");
  const bar = page.getByRole("navigation", { name: "Sections" });
  // The first entry whose name is trimmed with dots: the tool's long section name, unless it went into More.
  const n = await bar.locator("a").evaluateAll((all) => all.findIndex((a) => { const s = a.querySelector("span:last-of-type") as HTMLElement; return !!s && s.scrollWidth > s.clientWidth + 1; }));
  expect(n, "an entry of the tab bar is trimmed").toBeGreaterThanOrEqual(0);
  const entry = bar.locator("a").nth(n);
  const name = (await entry.locator("span").filter({ hasText: /\S/ }).last().innerText()).trim();
  const href = await entry.getAttribute("href");
  const box = (await entry.boundingBox())!;
  const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + 12) };   // on its picture, not on its words
  const lift = await rest(page, at);
  await expect(tip(page)).toHaveText(name);
  await lift();
  await page.waitForTimeout(500);
  await expect(tip(page), "it stays to be read").toHaveText(name);
  await onScreen(page);
  await shot(page, "touch-tab-bar");
  expect(new URL(page.url()).pathname, "nothing opened").toBe("/app/");
  await expect(page.locator("[role=dialog], [role=menu]")).toHaveCount(0);
  // A plain tap puts the note away and opens the entry, as before.
  await entry.tap();
  await expect(tip(page)).toHaveCount(0);
  await expect.poll(() => new URL(page.url()).pathname).toBe(new URL(href!, page.url()).pathname);
});
