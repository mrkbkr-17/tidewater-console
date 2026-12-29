import { expect, test, type Page } from "@playwright/test";
import { LINE, ready, withCanals } from "./canals";
import { card } from "./kit";

// A tool's settings card in a real browser: the mark "Asks you first" with
// its line, and help under a box shown whole where it fits on two lines, cut with "more" only where it is longer. The
// stand-in "Canals (test)" has a setting that changes the cloud and help of about two lines at the card's width.

withCanals();

const SENTENCE = "Saving here doesn't change AWS yet. The change waits under Needs you. Once you agree to it there, Tidewater still asks before it changes each bucket.";

async function openCard(page: Page) {
  await ready(page, "/settings/tools/canals");
  await expect(page.getByRole("table").getByText("Asks you first")).toBeVisible();
  await expect(page.getByText("Needs your yes")).toHaveCount(0);
  await page.getByRole("button", { name: "Edit Water levels" }).click();
  await expect(card(page).getByText("Asks you first")).toBeVisible();
  await expect(card(page).getByText(SENTENCE)).toBeVisible();
  return card(page).locator("#pf-level-help > span").first();
}

test("the card marks a setting Asks you first with its line, and shows two lines of help whole", async ({ page }) => {
  const help = await openCard(page);
  await expect(help).toHaveText(LINE);
  // More than one line, all of it in sight, and nothing to press.
  const box = await help.evaluate((el) => ({ full: el.scrollHeight, seen: el.clientHeight, line: parseFloat(getComputedStyle(el).lineHeight) }));
  expect(box.full).toBeLessThanOrEqual(box.seen + 1);
  expect(box.seen).toBeGreaterThan(box.line * 1.5);
  await expect(card(page).getByRole("button", { name: "more" })).toHaveCount(0);
});

test("on a phone the same help is longer than two lines: two are shown, and more opens the rest", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const help = await openCard(page);
  const cut = await help.evaluate((el) => ({ full: el.scrollHeight, seen: el.clientHeight, line: parseFloat(getComputedStyle(el).lineHeight) }));
  expect(cut.full).toBeGreaterThan(cut.seen + 1);
  expect(Math.round(cut.seen / cut.line)).toBe(2);
  const more = card(page).locator("#pf-level-help").getByRole("button", { name: "more" });
  await more.click();
  await expect(card(page).locator("#pf-level-help").getByRole("button", { name: "less" })).toBeVisible();
  const whole = await help.evaluate((el) => ({ full: el.scrollHeight, seen: el.clientHeight }));
  expect(whole.full).toBeLessThanOrEqual(whole.seen + 1);
});
