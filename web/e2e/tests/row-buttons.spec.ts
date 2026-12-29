import { expect, test } from "@playwright/test";
import { open } from "./kit";

// Row buttons and columns: the sample tool's Fans list, on a computer and on a phone.

test("Fans: ask in the row, the state moves and settles, a failed stop is said above the list, the menu", async ({ page }) => {
  await open(page, "/p/lamps/fans");
  const row = page.getByRole("row").filter({ hasText: "kitchen-fan" });
  await expect(page.getByTestId("list-sum")).toContainText("a month");
  await row.getByRole("button", { name: "More for kitchen-fan" }).click();
  await expect(page.getByRole("menuitem", { name: /Remove/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await row.getByRole("button", { name: "Stop" }).click();
  await expect(row.getByRole("button", { name: "Keep running" })).toBeFocused();
  await row.getByRole("button", { name: "Stop it" }).click();
  await expect(row.getByText("Stopping")).toBeVisible();
  await expect(row.getByRole("button", { name: "Start", exact: true })).toBeVisible({ timeout: 15_000 });

  const attic = page.getByRole("row").filter({ hasText: "attic-fan" });
  await attic.getByRole("button", { name: "Stop" }).click();
  await attic.getByRole("button", { name: "Stop it" }).click();
  await expect(page.getByTestId("row-trouble")).toContainText("did not work for attic-fan");
  await page.getByRole("button", { name: /Tags missing/ }).click();
  await expect(page.getByRole("table", { name: "Fans" }).locator("tbody tr")).toHaveCount(2);
});

test("Fans on a phone: each row a card with its buttons under it, nothing wider than the screen", async ({ page }) => {
  await open(page, "/p/lamps/fans");
  await page.setViewportSize({ width: 390, height: 844 });
  const row = page.getByRole("row").filter({ hasText: "study-fan" });
  await expect(row.getByRole("button", { name: "Restart" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await row.getByRole("button", { name: "Stop" }).click();
  await expect(row.getByRole("button", { name: "Keep running" })).toBeVisible();
});
