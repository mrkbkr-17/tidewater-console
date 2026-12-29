import { expect, test } from "@playwright/test";
import { open } from "./kit";

// Several at once: the sample tool's Motors, picked, stopped with one plan, one that fails, and Undo.

test("Motors: pick five, the plan leaves some out, one fails, Undo has a plan of its own", async ({ page }) => {
  await open(page, "/p/lamps/motors");
  for (const n of ["well-1", "well-2", "well-3", "main-feed", "pond-1"]) await page.getByRole("checkbox", { name: `Pick ${n}`, exact: true }).check();
  const bar = page.getByRole("group", { name: "What you picked" });
  await expect(bar).toContainText("5 picked");
  await page.setViewportSize({ width: 390, height: 844 });
  // Above the menu at the foot of a phone, not behind it.
  await bar.getByRole("button", { name: "Stop" }).click({ trial: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await bar.getByRole("button", { name: "Stop" }).click();
  const card = page.getByRole("dialog");
  await expect(card.getByRole("group", { name: "Left out" })).toContainText("main-feed is production.");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setViewportSize({ width: 1280, height: 800 });
  await card.getByRole("button", { name: "Stop 3 motors" }).click();
  await expect(card.getByText("Keep this page open until it is done.")).toBeVisible();
  await expect(card.getByRole("heading", { name: "Stopped 2 of 3 motors" })).toBeVisible({ timeout: 30_000 });
  await expect(card).toContainText("AWS refused it (IncorrectMotorState). It was left as it is.");
  await card.getByRole("button", { name: "Undo" }).click();
  await card.getByRole("button", { name: "Start 2 motors" }).click();
  await expect(card.getByRole("heading", { name: "Started 2 motors" })).toBeVisible({ timeout: 30_000 });
  await expect(card.getByRole("button", { name: "Undo" })).toHaveCount(0);
});
