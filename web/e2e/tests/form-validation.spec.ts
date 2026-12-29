import { expect, test, type Page } from "@playwright/test";
import { card, open, TECHNICAL } from "./kit";

// Every form says what is wrong next to the field, keeps what was typed and sends once,
// in a real browser against the sample console's own checks.

const shots = process.env.E2E_SHOTS || "";
/** Counts the changes sent to an address, each held back a little as on a slow line. */
async function count(page: Page, what: RegExp) {
  let n = 0;
  await page.route(what, async (r) => {
    if (r.request().method() === "GET") return r.fallback();
    n++;
    await new Promise((ok) => setTimeout(ok, 300));
    await r.fallback();
  });
  return () => n;
}

test("a tag: empty and bad are each said under their field, a help line stops at its limit, typing stays, two presses save once", async ({ page }) => {
  await open(page, "/settings/tags");
  const sent = await count(page, /settings\/tags$/);
  await page.getByRole("button", { name: "Add a tag" }).click();
  const c = card(page);
  const [key, help, save] = [c.getByLabel(/^Name/), c.getByLabel(/^What it is for/), c.getByRole("button", { name: "Save" })];
  await help.fill("h".repeat(201));
  await save.click();
  await expect(key).toBeFocused();
  await expect(key).toHaveAccessibleDescription("Enter a name for the tag, like cost-center.");
  expect(sent()).toBe(0);
  await key.fill("bad*key");
  await save.click();
  await expect(key).toHaveAccessibleDescription(/Use letters, digits, spaces/);
  await expect(key).toBeFocused();
  await expect(help).toHaveValue("h".repeat(200));
  await expect(page.locator("body")).not.toContainText(TECHNICAL);
  if (shots) {
    for (const look of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: look });
      await page.screenshot({ path: `${shots}/form-tags-${look}.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shots}/form-tags-phone.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  await key.fill("once-e2e");
  await help.fill("Short");
  const before = sent();
  await save.dblclick();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent()).toBe(before + 1);
  // Leaves the house as it was.
  await page.getByRole("button", { name: "Edit once-e2e" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("table", { name: "Your tags" })).not.toContainText("once-e2e");
});

test("a tool's own no lands under the field with the keyboard on it, and a double press asks for one plan", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  const sent = await count(page, /plugins\/lamps\/plan$/);
  await page.getByRole("button", { name: "New lamp" }).click();
  const c = card(page);
  const room = c.getByLabel(/^Room/);
  await room.fill("two words");
  await c.getByRole("button", { name: "Show the plan" }).dblclick();
  await expect(room).toHaveAccessibleDescription("One word, letters only.");
  await expect(room).toBeFocused();
  await expect(room).toHaveValue("two words");
  await expect(c.getByText("One word, letters only.")).toBeInViewport();
  expect(sent()).toBe(1);
  // Another answer, taken when the box is left: the old reason goes.
  await page.keyboard.type("x");
  await page.keyboard.press("Tab");
  await expect(c.getByText("One word, letters only.")).toHaveCount(0);
});
