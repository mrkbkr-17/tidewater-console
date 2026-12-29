import { expect, test, type Page } from "@playwright/test";
import { card, open } from "./kit";

// Two tabs open at once: sign-out, theme, settings and the browser's own
// choices (hidden agents, Home layout, table sorts) stay in step; a stale edit is refused plainly; nothing typed or
// changed elsewhere is lost. Each test starts fresh tabs and leaves the console as it found it.

const table = (page: Page, name: string) => page.getByRole("table", { name });

test("Sign out in one tab sends the other tab to the signed-out page at once", async ({ page, context }) => {
  await open(page, "/settings/tags");
  const other = await context.newPage();
  await open(other, "/settings/tags");
  await page.bringToFront();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin\/signed-out/);
  await expect(other).toHaveURL(/\/signin\/signed-out/);
  await expect(other.locator("body")).toContainText(/You are signed out/i);
});

test("a theme picked in one tab changes the other tab and its switch at once", async ({ page, context }) => {
  await open(page, "/settings/appearance");
  const other = await context.newPage();
  await open(other, "/settings/appearance");
  const radios = (p: Page) => p.getByRole("radiogroup", { name: "Theme" });
  await page.bringToFront();
  await radios(page).getByRole("radio", { name: /^Midnight/ }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "midnight");
  await expect(other.locator("html")).toHaveAttribute("data-theme", "midnight");
  await expect(radios(other).getByRole("radio", { name: /^Midnight/ })).toHaveAttribute("aria-checked", "true");
  await radios(page).getByRole("radio", { name: /^Slate/ }).click();
  await expect(other.locator("html")).toHaveAttribute("data-theme", "slate");
  await expect(radios(other).getByRole("radio", { name: /^Slate/ })).toHaveAttribute("aria-checked", "true");
  await radios(page).getByRole("radio", { name: /^Light/ }).click();
  await expect(other.locator("html")).toHaveAttribute("data-theme", "light");
  await expect(radios(other).getByRole("radio", { name: /^Light/ })).toHaveAttribute("aria-checked", "true");
});

test("two tabs on Tags: a save shows in the other at once, and a stale card is refused plainly and keeps its words", async ({ page, context }) => {
  await open(page, "/settings/tags");
  const other = await context.newPage();
  await open(other, "/settings/tags");
  await page.bringToFront();

  // A rule added here shows in the other tab's list without a reload or coming back to it.
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("sync-e2e");
  await card(page).getByLabel(/^What it is for/).fill("First tab");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(table(page, "Your tags")).toContainText("sync-e2e");
  await expect(table(other, "Your tags")).toContainText("sync-e2e");

  // The other tab opens the rule and types; this tab saves the same rule first.
  await other.bringToFront();
  await other.getByRole("button", { name: "Edit sync-e2e" }).click();
  await card(other).getByLabel(/^What it is for/).fill("From the other tab");
  await page.bringToFront();
  await page.getByRole("button", { name: "Edit sync-e2e" }).click();
  await card(page).getByLabel(/^What it is for/).fill("From this tab");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // The other tab's Save is refused plainly: what was typed is kept and a second Save sends it.
  await other.bringToFront();
  await card(other).getByRole("button", { name: "Save" }).click();
  await expect(card(other).getByTestId("draft-moved")).toContainText("press Save again");
  await expect(card(other).getByLabel(/^What it is for/)).toHaveValue("From the other tab");
  await card(other).getByRole("button", { name: "Save" }).click();
  await expect(other.getByRole("dialog")).toHaveCount(0);
  await expect(table(other, "Your tags")).toContainText("From the other tab");
  await expect(table(page, "Your tags")).toContainText("From the other tab");

  // Removing it here leaves the other tab's list too.
  await page.bringToFront();
  await page.getByRole("button", { name: "Edit sync-e2e" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await expect(table(page, "Your tags")).not.toContainText("sync-e2e");
  await expect(table(other, "Your tags")).not.toContainText("sync-e2e");
});

test("two tabs on a tool's settings: a save shows in the other, and a stale card is refused plainly", async ({ page, context }) => {
  await open(page, "/settings/tools/lamps");
  const other = await context.newPage();
  await open(other, "/settings/tools/lamps");
  const house = (p: Page) => p.getByRole("table", { name: "House" });
  await expect(house(page)).toContainText("80%");
  await page.bringToFront();

  // This tab saves 70%: the other tab's page follows by itself.
  await page.getByRole("button", { name: "Edit House" }).click();
  await card(page).getByLabel("Brightness").fill("70");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(house(page)).toContainText("70%");
  await expect(house(other)).toContainText("70%");

  // The other tab types 75%; this tab saves 72% first.
  await other.bringToFront();
  await other.getByRole("button", { name: "Edit House" }).click();
  await card(other).getByLabel("Brightness").fill("75");
  await page.bringToFront();
  await page.getByRole("button", { name: "Edit House" }).click();
  await card(page).getByLabel("Brightness").fill("72");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(house(page)).toContainText("72%");

  await other.bringToFront();
  await card(other).getByRole("button", { name: "Save" }).click();
  await expect(card(other).getByTestId("draft-moved")).toContainText("press Save again");
  await expect(card(other).getByLabel("Brightness")).toHaveValue("75");
  await card(other).getByRole("button", { name: "Save" }).click();
  await expect(other.getByRole("dialog")).toHaveCount(0);
  await expect(house(other)).toContainText("75%");
  await expect(house(page)).toContainText("75%");

  // Back to the starting value.
  await page.bringToFront();
  await page.getByRole("button", { name: "Edit House" }).click();
  await card(page).getByLabel("Brightness").fill("80");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(house(page)).toContainText("80%");
  await expect(house(other)).toContainText("80%");
});

test("a hidden agent in the menu stays in step both ways", async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await open(other);
  const agents = (p: Page) => p.getByRole("navigation", { name: "Agents" });
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toBeVisible();
  await expect(agents(other).getByRole("link", { name: /Lamp check/ })).toBeVisible();
  await page.bringToFront();

  await agents(page).getByRole("button", { name: "Hide Lamp check from menu" }).click();
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toHaveCount(0);
  await expect(agents(other).getByRole("link", { name: /Lamp check/ })).toHaveCount(0);
  await expect(agents(other).getByRole("button", { name: "Show 1 hidden" })).toBeVisible();

  await other.bringToFront();
  await agents(other).getByRole("button", { name: "Show 1 hidden" }).click();
  await expect(agents(other).getByRole("link", { name: /Lamp check/ })).toBeVisible();
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toBeVisible();
});

test("Customize Home stays in step, and changes in two tabs are both kept", async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await open(other);
  await expect(page.locator('[data-card="needs"]')).toHaveCount(1);
  await expect(page.locator('[data-card="timeline"]')).toHaveCount(1);
  await page.bringToFront();
  await page.getByRole("button", { name: "Customize" }).click();
  await other.bringToFront();
  await other.getByRole("button", { name: "Customize" }).click();
  const sheet = (p: Page) => card(p);
  await expect(sheet(page).getByRole("checkbox", { name: "Show Last 24 hours", exact: true })).toBeChecked();

  // The other tab hides Last 24 hours; this tab's open card follows.
  await sheet(other).getByRole("checkbox", { name: "Show Last 24 hours", exact: true }).click();
  await expect(sheet(page).getByRole("checkbox", { name: "Show Last 24 hours", exact: true })).not.toBeChecked();

  // This tab hides Needs you: both changes are kept.
  await page.bringToFront();
  await sheet(page).getByRole("checkbox", { name: "Show Needs you", exact: true }).click();
  await sheet(page).getByRole("button", { name: "Done" }).click();
  await sheet(other).getByRole("button", { name: "Done" }).click();
  for (const p of [page, other]) {
    await expect(p.locator('[data-card="timeline"]')).toHaveCount(0);
    await expect(p.locator('[data-card="needs"]')).toHaveCount(0);
  }
});

test("a table sort picked in one tab sorts the other tab too", async ({ page, context }) => {
  await open(page, "/settings/tags");
  const other = await context.newPage();
  await open(other, "/settings/tags");
  const keys = (p: Page) => table(p, "Your tags").locator("tbody tr td:first-child > div > span").allTextContents();
  const keyHead = (p: Page) => table(p, "Your tags").getByRole("columnheader", { name: "Tag" });
  await expect(table(other, "Your tags")).toBeVisible();
  await expect.poll(() => keys(other)).toEqual(["Owner", "Project", "Environment", "cost-center", "team", "source-system"]);
  await page.bringToFront();

  await table(page, "Your tags").getByRole("button", { name: "Tag" }).click();
  await expect.poll(() => keys(other)).toEqual(["cost-center", "Environment", "Owner", "Project", "source-system", "team"]);
  await expect(keyHead(other)).toHaveAttribute("aria-sort", "ascending");

  await other.bringToFront();
  await table(other, "Your tags").getByRole("button", { name: "Tag" }).click();
  await expect(keyHead(other)).toHaveAttribute("aria-sort", "descending");
  await expect(keyHead(page)).toHaveAttribute("aria-sort", "descending");
  await table(other, "Your tags").getByRole("button", { name: "Tag" }).click();
  await expect(keyHead(other)).not.toHaveAttribute("aria-sort");
  await expect(keyHead(page)).not.toHaveAttribute("aria-sort");
  expect(await keys(page)).toEqual(["Owner", "Project", "Environment", "cost-center", "team", "source-system"]);
});
