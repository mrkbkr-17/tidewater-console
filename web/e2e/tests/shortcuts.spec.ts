import { expect, test, type Page } from "@playwright/test";
import { card, open } from "./kit";

// Keyboard shortcuts in a real browser, as a Mac and as a Windows computer.

const as = (page: Page, platform: string) => page.addInitScript((p) => {
  Object.defineProperty(Navigator.prototype, "platform", { get: () => p });
  Object.defineProperty(Navigator.prototype, "userAgentData", { get: () => undefined });
}, platform);

for (const [name, platform, mod, shown] of [["Mac", "MacIntel", "Meta", "⌘"], ["Windows", "Win32", "Control", "Ctrl"]] as const) {
  test(`${name}: the keys work, the list shows ${shown}, focus comes back`, async ({ page }) => {
    await as(page, platform);
    await open(page, "/p/lamps/lamps");
    const opener = page.getByRole("button", { name: "New lamp" });
    await opener.focus();
    await page.keyboard.press("?");
    await expect(card(page)).toHaveAccessibleName("Keyboard shortcuts");
    await expect(card(page).locator("kbd").first()).toHaveText(`${shown} K`);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
    await page.keyboard.press(`${mod}+k`);
    await expect(card(page)).toHaveAccessibleName("Command menu");
    await page.keyboard.press(`${mod}+k`);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test(`${name}: nothing opens while typing in a list's search or in a form`, async ({ page }) => {
    await as(page, platform);
    await open(page, "/p/lamps/lamps");
    const list = page.getByRole("main").getByRole("searchbox").first();
    await list.click();
    await page.keyboard.type("a/b?");
    await page.keyboard.press(`${mod}+k`);
    await expect(list).toHaveValue(/^a\/b\?/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await list.fill("");
    await page.getByRole("button", { name: "New lamp" }).click();
    const box = card(page).locator("input:not([readonly]):not([type=checkbox]):not([type=radio]), textarea").first();
    await box.click();
    await page.keyboard.type("x/?");
    await page.keyboard.press(`${mod}+k`);
    await expect(box).toHaveValue(/x\/\?/);
    await expect(page.getByRole("dialog")).toHaveCount(1);
  });
}

test("the list is reached from search by mouse, and fits a phone", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: /Search or jump to/ }).click();
  await card(page).getByRole("button", { name: "Keyboard shortcuts" }).click();
  await expect(card(page)).toHaveAccessibleName("Keyboard shortcuts");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/shortcuts.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await card(page).evaluate((e) => [e, ...e.querySelectorAll("*")].filter((x) => !x.matches(".sr-only") && x.scrollWidth > x.clientWidth + 1 && getComputedStyle(x).display !== "inline").length)).toBe(0);
});
