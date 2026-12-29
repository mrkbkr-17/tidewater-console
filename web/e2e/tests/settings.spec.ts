import { expect, test } from "@playwright/test";
import { card, open } from "./kit";

// Settings: a tool's own settings (saved through the console to the tool), Tags, Naming, Appearance.

test("a tool's settings: edit a section, save, see the new value", async ({ page }) => {
  await open(page, "/settings/tools/lamps");
  await expect(page.getByRole("heading", { name: "Lamps settings" })).toBeVisible();
  await page.getByRole("button", { name: "Edit House" }).click();
  await card(page).getByLabel("Brightness").fill("70");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByText("70%")).toBeVisible();
  // Back to the starting value.
  await page.getByRole("button", { name: "Edit House" }).click();
  await card(page).getByLabel("Brightness").fill("80");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("80%")).toBeVisible();
});

test("a tool's own rule refuses a save, beside the field, and nothing is saved", async ({ page }) => {
  await open(page, "/settings/tools/lamps");
  await page.getByRole("button", { name: "Edit House" }).click();
  const c = card(page);
  await c.getByRole("switch", { name: "Night mode" }).or(c.getByLabel("Night mode")).first().click();
  await c.getByRole("button", { name: "Save" }).click();
  await expect(c.getByText(/at most 60 with night mode on/i)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.reload();
  await expect(page.getByRole("row", { name: /Night mode/ })).toContainText("Off");
});

test("a setting that changes the cloud waits for a yes in Needs you", async ({ page }) => {
  await open(page, "/settings/tools/lamps");
  await page.getByRole("button", { name: "Edit Backups" }).click();
  await card(page).getByLabel("Backup region").selectOption({ label: "Ireland (eu-west-1)" }).catch(async () => {
    await card(page).getByText("Ireland (eu-west-1)").click();
  });
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/Waiting for your yes in Needs you/)).toBeVisible();
  await open(page);
  await page.getByRole("button", { name: "Open: Move lamp backups to eu-west-1?" }).click();
  // Say no: the change is dropped and the setting stays where it was.
  await page.getByText("No, keep them where they are").click();
  await page.getByRole("button", { name: "Answer" }).filter({ visible: true }).last().click();
  await expect(page.getByText("Move lamp backups to eu-west-1?")).toHaveCount(0);
  await open(page, "/settings/tools/lamps");
  await expect(page.getByRole("row", { name: /Backup region/ })).toContainText("London (eu-west-2)");
});

test("Tags: add a rule, see it in the list, remove it", async ({ page }) => {
  await open(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("team-e2e");
  await card(page).getByLabel(/^What it is for/).fill("Which team is responsible for it");
  await card(page).getByRole("button", { name: "Save" }).click();
  const table = page.getByRole("table", { name: "Your tags" });
  await expect(table).toContainText("team-e2e");
  await page.reload();
  await expect(table).toContainText("Which team is responsible for it");
  await page.getByRole("button", { name: "Edit team-e2e" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).last().getByRole("button", { name: "Remove" }).click();
  await expect(table).not.toContainText("team-e2e");
});

test("Tags: a key with odd characters is refused in plain words", async ({ page }) => {
  await open(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("bad<key>");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByText(/letters|characters/i).last()).toBeVisible();
  await expect(card(page)).not.toContainText(/Traceback|HTTP \d{3}/);
});

test("Naming: the card's example follows the pattern as it is typed", async ({ page }) => {
  await open(page, "/settings/naming");
  await page.getByRole("button", { name: /^Edit S3 bucket/ }).click();
  const c = card(page);
  await c.getByLabel("Pattern").fill("{scope}-{environment}-{code}");
  await expect(c.getByTestId("example-project")).toHaveText(/^crm-dev-[a-z0-9]+$/);
  await c.getByLabel("Pattern").fill("{nope}");
  await c.getByRole("button", { name: "Save" }).click();
  await expect(c.getByText(/^An S3 bucket pattern may use only .*; not \{nope\}\.$/)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("table", { name: "Naming patterns" })).toContainText("{scope}-{environment}-{region_short}-{code}");
});

test("Appearance: nine looks, Light first and picked; each one sticks after a reload; the menu's Theme link leads here", async ({ page }) => {
  await open(page, "/");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  const foot = page.getByRole("complementary").getByRole("link", { name: "Theme", exact: true });
  await expect(page.getByRole("group", { name: "Theme" })).toHaveCount(0);   // the row of looks is gone
  await foot.click();
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  const radios = page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio");
  await expect(radios).toHaveCount(9);
  expect((await radios.locator("span.font-medium").allTextContents()).map((s) => s.trim()))
    .toEqual(["Light", "Cool light", "Tide", "Slate", "Dark", "Dim", "Midnight", "High contrast dark", "Color-blind safe"]);
  await expect(radios.first()).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("main")).not.toContainText(/Auto|Match my computer|Tablet/);
  const grounds = new Set<string>();
  for (const [at, id, scheme] of [[1, "cool", "light"], [2, "tide", "light"], [3, "slate", "dark"], [4, "dark", "dark"], [5, "dim", "dark"],
    [6, "midnight", "dark"], [7, "contrast-dark", "dark"], [8, "color-safe", "light"], [0, "light", "light"]] as const) {
    await radios.nth(at).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", id);
    await expect(radios.nth(at)).toHaveAttribute("aria-checked", "true");
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), id).toBe(scheme);
    grounds.add(await page.evaluate(() => getComputedStyle(document.body).backgroundColor));
  }
  expect(grounds.size, "each look has its own page colour, but Color-blind safe, which has Cool light's").toBe(8);
});

// A tool's settings on a phone and on a wide screen (the Redshift tool's
// long labels crushed three columns to a word a line on a phone and pushed the pills off the card).
test("on a phone a tool's settings keep their words readable and their pills inside the card", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/settings/tools/lamps");
  await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
  const rows = page.getByRole("table").locator("tbody tr");
  await expect(rows.first()).toBeVisible();
  for (const row of await rows.all()) {
    const label = await row.locator("td").first().boundingBox();
    expect(label!.width).toBeGreaterThanOrEqual(150);
    for (const pill of await row.getByText(/^(Asks you first|Default)$/).all()) {
      const box = await pill.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(390);
    }
  }
});

test("a tool's settings sections line up their columns on a wide screen", async ({ page }) => {
  await open(page, "/settings/tools/lamps");
  const heads = page.getByRole("columnheader", { name: "Value" });
  await expect(heads.first()).toBeVisible();
  const xs = new Set<number>();
  for (const h of await heads.all()) xs.add(Math.round((await h.boundingBox())!.x));
  expect(await heads.count()).toBeGreaterThan(1);
  expect([...xs]).toHaveLength(1);
});

test("on a phone Home's last 24 hours draws full-width bars and hour marks that do not run together", async ({ page }) => {
  // Every time of day: the marks sit every 6 hours, so 12 clocks half an hour apart cover where they can fall
  // (CI failed at some hours when the last mark ran into "now").
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  const base = Date.parse("2026-12-15T00:10:00Z");
  for (let step = 0; step < 12; step++) {
    const at = base + step * 30 * 60_000;
    await page.clock.setFixedTime(at);
    await page.goto("/app/");
    await expect(page.getByRole("navigation", { name: "Sections" })).toBeVisible();
    const group = page.getByRole("group", { name: /last 24 hours/i });
    const bar = group.locator(".tl-idle").first();
    await bar.scrollIntoViewIfNeeded();
    const barBox = (await bar.boundingBox())!;
    expect(barBox.width).toBeGreaterThanOrEqual(300);
    const marks = await group.locator("div.relative.h-4 > span").all();
    expect(marks.length, new Date(at).toISOString()).toBeGreaterThan(2);
    const boxes = (await Promise.all(marks.map((m) => m.boundingBox()))).map((b) => b!).sort((a, b) => a.x - b.x);
    expect(boxes[0].x, new Date(at).toISOString()).toBeGreaterThanOrEqual(barBox.x);
    expect(boxes.at(-1)!.x + boxes.at(-1)!.width, new Date(at).toISOString()).toBeLessThanOrEqual(barBox.x + barBox.width + 1);
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i].x, new Date(at).toISOString()).toBeGreaterThanOrEqual(boxes[i - 1].x + boxes[i - 1].width);
    }
  }
});
