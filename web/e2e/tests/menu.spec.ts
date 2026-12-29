import { expect, test } from "@playwright/test";
import { card, menu, open, TECHNICAL } from "./kit";

// The menu: Home, one entry per plug-in, Operate and Settings for the console team; less for a reader.

test("the console team sees Home, each tool's own entry, Operate and Settings", async ({ page }) => {
  await open(page);
  const m = menu(page);
  for (const entry of ["Home", "Lamps", "Pumps", "Operate", "Settings"]) {
    await expect(m.getByRole("link", { name: new RegExp(`^${entry}`) })).toBeVisible();
  }
  await expect(page.getByRole("navigation", { name: "Agents" }).getByText("Lamp check")).toBeVisible();
  await expect(page).toHaveTitle(/Tidewater/);
  await expect(page.getByText("Sample data: made-up people and made-up data.")).toBeVisible();
});

test("a tool's entry opens its first tab, and its tabs sit across the top", async ({ page }) => {
  await open(page);
  await menu(page).getByRole("link", { name: /^Lamps/ }).click();
  await expect(page).toHaveURL(/\/app\/p\/lamps\/lamps$/);
  const tabs = page.getByRole("navigation", { name: "Lamps" });
  await expect(tabs.getByRole("link")).toHaveText(["Lamps", "Lamp overview", "Energy", "Chat", "Fans", "Motors", "Lamp times", "Lamp changes", "Clean up", "Query"]);
  await tabs.getByRole("link", { name: "Lamp overview" }).click();
  await expect(page).toHaveURL(/lamps-overview$/);
  await expect(page.getByRole("heading", { name: "Lamp overview", level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toContainText("Lamp overview");
});

test("Settings lists Tags, Naming, Updates, AWS connection, each tool's settings and Appearance", async ({ page }) => {
  await open(page);
  await menu(page).getByRole("link", { name: /^Settings/ }).click();
  const tabs = page.getByRole("navigation", { name: "Settings" });
  await expect(tabs.getByRole("link")).toHaveText(["Tags", "Naming", "Updates", "Tell me", "AWS connection", "Glue", "Lamps", "Redshift", "Appearance"]);
});

test("an address that is not a page says so and offers the way home", async ({ page }) => {
  await open(page, "/nowhere");
  await expect(page.getByRole("heading", { name: "Not here" })).toBeVisible();
  await page.getByRole("link", { name: /home/i }).last().click();
  await expect(page).toHaveURL(/\/app\/$/);
});

test("Ctrl K finds a page and goes there", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const box = page.getByRole("dialog").getByRole("combobox").or(page.getByRole("dialog").getByRole("textbox")).first();
  await box.fill("Naming");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/settings\/naming$/);
});

test("Ctrl K finds a lamp by its room and opens its card; nothing found says so", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox", { name: "Search tasks, settings, pages and names" });
  await box.fill("kitchen");
  await expect(page.getByRole("option", { name: /Kitchen/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/p\/lamps\/lamps\?open=kitchen$/);
  await expect(card(page)).toContainText("lamp-kitchen-01");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Control+k");
  await box.fill("no such room anywhere");
  await expect(page.getByText("Nothing found for “no such room anywhere”.")).toBeVisible();
  await expect(page.locator("body")).not.toContainText(TECHNICAL);
});

test("Skip to the page moves past the menu", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the page" });
  await expect(skip).toBeFocused();
  await skip.press("Enter");
  await expect(page).toHaveURL(/#content$/);
});

test("Sign out ends the made-up session and says how to come back", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/signin\/signed-out/);
  await expect(page.locator("body")).toContainText(/signed out/i);
  await expect(page.locator("body")).not.toContainText(/Traceback|HTTP \d{3}/);
});

test("on a phone the menu becomes sections along the foot", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/");
  const sections = page.getByRole("navigation", { name: "Sections" });
  await expect(sections).toBeVisible();
  await sections.getByRole("link", { name: /Lamps/ }).click();
  await expect(page).toHaveURL(/\/app\/p\/lamps\//);
});
