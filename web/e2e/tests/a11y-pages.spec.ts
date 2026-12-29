import { expect, test } from "@playwright/test";
import { check } from "./a11y";
import { DESK_CARDS, PAGES, cardLoaded, countRequests, ready, withCanals } from "./canals";
import { card, LOOKS } from "./kit";

// Every page for someone who hears it or sees it poorly: what a screen reader is given
// (Chromium's own accessibility tree) and how strong the words are against what lies under them, in every look.
// keyboard.spec.ts has the focus order. A new page goes in PAGES of canals.ts, a new pop-up in DESK_CARDS there.

// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });
withCanals();

for (const [theme, width] of [...LOOKS.map((look) => [look, 1280] as const), ["light", 390] as const]) {
  test(`every page and pop-up card has names, order and readable words (${theme}, ${width} px)`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
    await page.setViewportSize({ width, height: 844 });
    const bad: Record<string, string[]> = {};
    const titles = new Map<string, string>();
    for (const path of PAGES) {
      await ready(page, path);
      const f = await check(page);
      const title = await page.title();
      if (titles.has(title)) f.push("same window title as " + titles.get(title) + ": " + title);
      titles.set(title, path);
      if (f.length) bad[path] = f;
    }
    await countRequests(page);
    for (const [path, press] of DESK_CARDS) {
      await ready(page, path);
      await page.getByRole("button", { name: press }).first().click();
      await expect(page.getByRole(press.source.includes("Filter") ? "menu" : "dialog").last()).toBeVisible();
      await cardLoaded(page);
      const f = await check(page);
      if (f.length) bad[path + " " + press.source] = f;
    }
    await ready(page, "/");
    await page.keyboard.press("Control+k");
    await expect(card(page).getByRole("option").first()).toBeVisible();
    const f = await check(page);
    if (f.length) bad["search"] = f;
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page.keyboard.press("?");
    await expect(card(page)).toHaveAccessibleName("Keyboard shortcuts");
    const h = await check(page);
    if (h.length) bad["shortcuts"] = h;
    expect(bad).toEqual({});
  });
}

test("a page opened from the menu is named in the window's title and said aloud", async ({ page }) => {
  await ready(page, "/settings/tags");
  await expect(page).toHaveTitle("Sample · Tags · Settings · Tidewater");
  const said = page.getByTestId("page-said");
  await expect(said, "nothing is said over the first page").toBeEmpty();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Home/ }).click();
  await expect(page).toHaveTitle("Sample · Home · Tidewater");
  await expect(said).toHaveText("Home");
  await page.getByRole("complementary").getByRole("link", { name: /Lamp check/ }).click();
  await expect(page).toHaveTitle("Sample · Lamp check · Agents · Tidewater");
  await expect(said).toHaveText("Lamp check · Agents");
});

test("a tile's button says its figure first, then the rest of what the tile shows", async ({ page }) => {
  await ready(page, "/p/lamps/energy");
  const tile = page.getByRole("button", { name: "Month forecast: $29. Open for more" });
  await expect(tile).toHaveAccessibleDescription(/of \$60.*on last month/);
});

test("titles in a pop-up card come one level under the card's own", async ({ page }) => {
  await ready(page, "/p/lamps/energy");
  await page.getByRole("button", { name: /^Month forecast/ }).first().click();
  await expect(card(page).getByRole("heading", { level: 2 })).toHaveCount(1);
  await expect(card(page).getByRole("heading", { level: 3 }).first()).toBeVisible();
});

test("a box left wrong says so, and its message is read with it", async ({ page }) => {
  await ready(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByRole("button", { name: /^(Save|Add)/ }).last().click();
  const key = card(page).getByRole("textbox", { name: /^Name/ });
  await expect(key).toHaveAttribute("aria-invalid", "true");
  await expect(key).toHaveAccessibleDescription(/\S/);
});
