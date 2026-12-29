import { expect, test, type Locator, type Page } from "@playwright/test";
import { WORD, ready, withCanals } from "./canals";
import { card } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Every pop-up card and confirm dialog: it has a name for a screen reader, the
// keyboard starts inside it, Tab and Shift+Tab cannot leave it, Escape closes it, and focus goes back to the control
// that opened it. The stand-in "Canals (test)" shows every kind of panel for the last few cases.

withCanals();

const inside = (page: Page) => page.evaluate(() => {
  const panel = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].pop();
  return !!panel && !!document.activeElement && panel.contains(document.activeElement);
});

/** Focus is inside the open dialog, and pressed Tab / Shift+Tab never leave it. */
async function trapped(page: Page, dialog: Locator, label: string) {
  await expect.poll(() => inside(page)).toBe(true);
  const many = await dialog.evaluate((el) => [...el.querySelectorAll<HTMLElement>(
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
  )].filter((e) => e.checkVisibility()).length);
  const presses = Math.min(Math.max(many + 2, 6), 60);
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press("Tab");
    expect(await inside(page), `${label}: Tab left the dialog on press ${i + 1}`).toBe(true);
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Shift+Tab");
    expect(await inside(page), `${label}: Shift+Tab left the dialog on press ${i + 1}`).toBe(true);
  }
}

/** Open from the keyboard, check the name, focus, trap, Escape and focus return. */
async function check(page: Page, path: string, opener: RegExp, name: RegExp | string) {
  await ready(page, path);
  const button = page.getByRole("button", { name: opener }).first();
  await expect(button, `${path} ${opener}`).toBeVisible();
  await button.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name }).last();
  await expect(dialog, `${path} ${opener} -> dialog ${name}`).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  const label = `${path} ${String(name)}`;
  await trapped(page, dialog, label);
  // Escape from a control inside it (not from an open choice list, which owns the first Escape).
  const close = dialog.getByRole("button", { name: "Close", exact: true }).first();
  if (await close.count()) await close.focus();
  else await dialog.focus();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog"), label).toHaveCount(0);
  await expect(button, `${label}: focus goes back`).toBeFocused();
}

test("every pop-up card on the sample pages takes focus, keeps Tab inside, closes on Escape and gives focus back", async ({ page }) => {
  test.setTimeout(240_000);
  const cases: [string, RegExp, RegExp | string][] = [
    ["/", /^Customize$/, "Customize Home"],
    ["/", /^See the options:/, /lamp is off$/],
    ["/", /^Search or jump to/, "Command menu"],
    ["/services", /^Now:/, "Now"],
    ["/settings/tags", /^Edit cost-center$/, "cost-center"],
    ["/settings/tags", /^Add a tag$/, "Add a tag"],
    ["/settings/naming", /^Edit S3 bucket$/, /^Naming: S3 buckets and table buckets$/],
    ["/settings/tools/lamps", /^Edit House$/, /^Lamps: House$/],
    ["/agents/lamps/lamp-check", /^Peek at/, /^Peek · Started by hand$/],
    ["/p/lamps/lamps", /^New lamp$/, "New lamp"],
    ["/p/lamps/lamps", /^Plan switch$/, "Plan switch"],
    ["/p/lamps/lamps", /^Study/, "Study"],
    ["/p/lamps/energy", /^Month forecast/, "Month forecast"],
    ["/p/lamps/energy", /^Charts over time/, /charts over time$/],
    ["/p/pumps/pumps", /^North pump/, /^North pump$/],
  ];
  for (const [path, opener, name] of cases) await check(page, path, opener, name);
});

test("every pop-up card on the stand-in tool's pages takes focus, keeps Tab inside, closes on Escape and gives focus back", async ({ page }) => {
  test.setTimeout(240_000);
  const cases: [string, RegExp, RegExp | string][] = [
    ["/settings/tools/canals", /^Edit Water levels$/, /: Water levels$/],
    ["/p/canals/board", /^Month forecast/, /^Month forecast a$/],
    ["/p/canals/board", /^Review$/, "Review"],
    ["/p/canals/canals", /northern-canal-water-levels-archive/, new RegExp("^" + WORD + "$")],
    ["/p/canals/canals", /^New canal$/, "New canal"],
    ["/p/canals/canals", /^Plan inspection$/, "Plan inspection"],
    ["/p/canals/queue", /^3 Questions from the keeper: open$/, "3 Questions from the keeper"],
    ["/p/canals/queue", /^Boat 1/, "Boat 1"],
    ["/p/canals/one", /^How to reach it$/, "How to reach it"],
  ];
  for (const [path, opener, name] of cases) await check(page, path, opener, name);
});

test("phone pop-ups take focus, keep Tab inside, close on Escape and give focus back", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await check(page, "/", /^You:/, "You");

  // More appears when there are more sections than fit along the foot.
  await page.route((u) => u.pathname === "/api/v1/plugins", async (r) => {
    const res = await r.fetch();
    const doc = await res.json();
    const like = doc.plugins.find((p: { id: string }) => p.id === "lamps");
    for (let i = 1; i <= 9; i++) doc.plugins.push({ ...like, id: "extra-" + i, name: "Extra tool " + i, section: { label: "Extra tool " + i }, home: undefined });
    await r.fulfill({ response: res, json: doc });
  });
  await check(page, "/settings/tags", /^More$/, "More");
});

test("confirm dialogs: Tags remove (from a closed edit card)", async ({ page }) => {
  test.setTimeout(120_000);
  // A new rule so the shared sample house is left as it was found.
  await ready(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("dialog-focus-test");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("table", { name: "Your tags" })).toContainText("dialog-focus-test");

  // Remove opens the confirm after the edit card closes.
  const edit = page.getByRole("button", { name: "Edit dialog-focus-test" });
  await edit.click();
  const editCard = page.getByRole("dialog", { name: "dialog-focus-test" });
  await expect(editCard).toBeVisible();
  await editCard.getByRole("button", { name: "Remove from the list", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Remove dialog-focus-test from the list?" });
  await expect(confirm).toBeVisible();
  await expect(confirm).toHaveAttribute("aria-modal", "true");
  await trapped(page, confirm, "Tags remove confirm");
  // Escape closes it and focus goes back to the rule's Edit button on the page (the Remove button is gone with its card).
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(edit).toBeFocused();
  // Removing for real closes it too and leaves focus on the page, never on the body.
  await edit.click();
  await editCard.getByRole("button", { name: "Remove from the list", exact: true }).click();
  await confirm.getByRole("button", { name: "Remove dialog-focus-test from the list", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("table", { name: "Your tags" })).not.toContainText("dialog-focus-test");
  await expect.poll(() => page.evaluate(() => document.activeElement !== document.body && document.activeElement !== null)).toBe(true);
});

test("the sign-in prompt over a form traps Tab, stays on Escape, and gives focus back to the form", async ({ page }) => {
  await ready(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  const form = page.getByRole("dialog", { name: "New lamp" });
  await expect(form).toBeVisible();
  await form.getByRole("combobox", { name: "Room" }).fill("attic");
  await form.getByRole("option", { name: "Attic" }).click();
  await form.getByTestId("name-preview").getByRole("button", { name: "Edit" }).click();
  await form.getByRole("textbox", { name: "Lamp name" }).fill("dialog-focus-lamp");
  // End the sign-in: the next change asks for it in a new tab.
  await page.context().clearCookies({ name: "tw_console" });
  await form.getByRole("button", { name: "Show the plan" }).click();
  const prompt = page.getByTestId("sign-in-prompt");
  await expect(prompt).toBeVisible();
  await expect(prompt).toHaveAttribute("aria-modal", "true");
  const link = prompt.getByRole("link", { name: "Sign in again" });
  await expect(link).toBeFocused();
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press(i < 2 ? "Tab" : "Shift+Tab");
    await expect(link).toBeFocused();
  }
  await page.keyboard.press("Escape");
  await expect(prompt).toBeVisible();   // it has no close button on purpose
  const tab = page.context().waitForEvent("page");
  await link.click();
  const other = await tab;
  await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === "tw_console")).toBe(true);
  if (!other.isClosed()) await other.close();
  await expect(prompt).toHaveCount(0, { timeout: 15_000 });
  // Focus comes back to the form, never left on the body.
  await expect.poll(() => page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
});
