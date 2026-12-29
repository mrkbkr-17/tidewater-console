import { expect, test } from "@playwright/test";
import { menu, open } from "./kit";

const lamps = "/p/lamps/lamps";

for (const phone of [false, true]) {
  test(`${phone ? "Phone" : "Desktop"} menu follows section order and marks the current page`, async ({ page }) => {
    if (phone) await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/app/");
    const nav = phone ? page.getByRole("navigation", { name: "Sections" }) : menu(page);
    const home = nav.getByRole("link", { name: /^Home/ });
    const tool = nav.getByRole("link", { name: /^Lamps/ });
    await expect(home).toHaveAttribute("aria-current", "page");
    // The tools join the menu a moment after the page: a Tab before that went past where they come.
    await expect(tool).toBeVisible();
    await expect(nav.getByRole("link", { name: /^Pumps/ })).toBeVisible();
    await home.focus();
    // Every entry between Home and the tool, one Tab each in the order of the menu (the sample has Costs there).
    const names = await nav.getByRole("link").allTextContents();
    const from = names.findIndex((n) => n.startsWith("Home")), to = names.findIndex((n) => n.startsWith("Lamps"));
    expect(to).toBeGreaterThan(from);
    for (let i = from + 1; i <= to; i++) {
      await page.keyboard.press("Tab");
      await expect(nav.getByRole("link").nth(i)).toBeFocused();
    }
    await expect(tool).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(nav.getByRole("link", { name: /^Pumps/ })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(tool).toHaveAttribute("aria-current", "page");
    await expect(home).not.toHaveAttribute("aria-current", "page");
  });
}

test("tool links tab in order and chat has a named composer and reachable Send", async ({ page }) => {
  await open(page, lamps);
  const nav = page.getByRole("navigation", { name: "Lamps" });
  await nav.getByRole("link", { name: "Lamps", exact: true }).focus();
  for (const name of ["Lamp overview", "Energy", "Chat"]) {
    await page.keyboard.press("Tab");
    await expect(nav.getByRole("link", { name })).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(nav.getByRole("link", { name: "Chat" })).toHaveAttribute("aria-current", "page");
  const box = page.getByRole("textbox", { name: /^Message to .*Lamp/i });
  await box.fill("Sample draft");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeFocused();
});

test("command menu announces the arrow selection and Escape restores the shortcut origin", async ({ page }) => {
  await open(page, lamps);
  // From a button: no shortcut works from a field (shortcuts.spec.ts).
  const origin = page.getByRole("button", { name: "New lamp" });
  await origin.focus();
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog", { name: "Command menu" });
  const box = dialog.getByRole("combobox", { name: /^Search tasks/ });
  await expect(box).toBeFocused();
  const results = dialog.getByRole("listbox", { name: "Results" });
  await expect(results).toHaveId((await box.getAttribute("aria-controls"))!);
  await page.keyboard.press("ArrowDown");
  const option = results.getByRole("option").nth(1);
  await expect(option).toHaveAttribute("aria-selected", "true");
  await expect(box).toHaveAttribute("aria-activedescendant", (await option.getAttribute("id"))!);
  await page.keyboard.press("Escape");
  await expect(origin).toBeFocused();
});

test("Space opens named detail, Tab wraps and Close returns to the row", async ({ page }) => {
  await open(page, lamps);
  const row = page.getByRole("main").getByRole("button", { name: /^Study/ });
  await row.press("Space");
  const dialog = page.getByRole("dialog", { name: /Study/ });
  const close = dialog.getByRole("button", { name: "Close" });
  // The header appears before the detail actions arrive.
  await expect(dialog.getByRole("button", { name: "Switch off" })).toBeVisible();
  await expect(close).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(dialog.locator(":focus")).toHaveCount(1);
  await expect(close).not.toBeFocused();
  await page.keyboard.press("Tab");
  await expect(close).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(row).toBeFocused();
});

test("first Escape dismisses room choices, second returns to New lamp", async ({ page }) => {
  await open(page, lamps);
  const add = page.getByRole("button", { name: "New lamp" });
  await add.press("Enter");
  const dialog = page.getByRole("dialog", { name: "New lamp" });
  await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
  const room = dialog.getByRole("combobox", { name: "Room" });
  await expect(room).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Edit" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(room).toBeFocused();
  await room.fill("attic");
  const attic = dialog.getByRole("listbox", { name: "Room" }).getByRole("option", { name: "Attic" });
  await expect(room).toHaveAttribute("aria-activedescendant", (await attic.getAttribute("id"))!);
  await page.keyboard.press("Escape");
  await expect(room).toHaveAttribute("aria-expanded", "false");
  await expect(room).not.toHaveAttribute("aria-controls", /.+/);
  await expect(room).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
});

test("room arrows keep the active choice visible and Enter commits it", async ({ page }) => {
  await open(page, lamps);
  await page.getByRole("button", { name: "New lamp" }).press("Enter");
  const room = page.getByRole("combobox", { name: "Room" });
  await room.focus();
  await expect(room).toHaveAccessibleDescription(/Pick a room/);
  const list = page.getByRole("listbox", { name: "Room" });
  await expect(list).toHaveId((await room.getAttribute("aria-controls"))!);
  const options = list.getByRole("option");
  for (let i = 1; i < await options.count(); i++) await page.keyboard.press("ArrowDown");
  const last = options.last();
  await expect(room).toHaveAttribute("aria-activedescendant", (await last.getAttribute("id"))!);
  await expect(last).toBeInViewport({ ratio: 0.95 });
  await page.keyboard.press("Enter");
  await expect(room).toHaveValue("Study");
  await expect(room).toBeFocused();
  // After Room comes the link beside its help, then the next field.
  await page.keyboard.press("Tab");
  await expect(page.getByRole("dialog", { name: "New lamp" }).getByRole("link", { name: "Open the AWS console" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("radio", { name: "ground" })).toBeFocused();
});

test("tag settings focus the named field with help and return to Add on Escape", async ({ page }) => {
  await open(page, "/settings/tags");
  const add = page.getByRole("button", { name: "Add a tag" });
  await add.press("Enter");
  const key = page.getByRole("dialog", { name: "Add a tag" }).getByRole("textbox", { name: /^Name/ });
  await expect(key).toBeFocused();
  await expect(key).toHaveAccessibleDescription(/how it is spelled in AWS/);
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
});
