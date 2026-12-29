import { expect, test, type Page } from "@playwright/test";
import { open } from "./kit";

// The page kind "query" in the sample (tidewater_console/sample_query.py): with the keyboard alone, and on a phone.

const price = (page: Page) => page.getByTestId("query-price");
const out = (page: Page) => page.getByTestId("query-outcome");
const run = (page: Page) => price(page).getByRole("button", { name: /^Run/ });
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test("a query is written, priced, run and stopped with the keyboard alone", async ({ page }) => {
  await open(page, "/p/lamps/query");
  const box = page.getByLabel("Your question");
  await box.focus();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("select room from house.switches");
  await expect(price(page)).toContainText("It reads every day.");
  await page.keyboard.press("Tab");
  await expect(run(page)).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(box).toBeFocused();
  await expect(box).toHaveValue(/where day = '2026-12-25'/);
  await expect(run(page)).not.toHaveAttribute("aria-disabled");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(out(page)).toContainText("Reading your files");
  await expect(run(page)).toBeFocused();
  await expect(out(page).getByRole("table")).toBeVisible();
  await box.fill("select * -- slow\nfrom house.lamps");
  await expect(run(page)).not.toHaveAttribute("aria-disabled");
  await run(page).press("Enter");
  await expect(out(page)).toContainText("Reading your files");
  await page.keyboard.press("Tab");
  await expect(out(page).getByRole("button", { name: "Stop" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(out(page)).toContainText("Stopped.");
  await expect(box).toBeFocused();
});

test("on a phone the page fits, and a wide answer scrolls inside its card", async ({ page }) => {
  await open(page, "/p/lamps/query");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Use: A wide answer" }).click();
  await expect(run(page)).not.toHaveAttribute("aria-disabled");
  await run(page).click();
  const table = out(page).getByRole("region");
  await expect(table).toBeVisible();
  expect(await table.evaluate((e) => e.scrollWidth > e.clientWidth)).toBe(true);
  expect(await fits(page)).toBe(true);
  await page.getByRole("link", { name: "With no tables" }).or(page.getByRole("button", { name: "With no tables" })).click();
  await expect(page.getByText("There are no tables to ask about")).toBeVisible();
  expect(await fits(page)).toBe(true);
});
