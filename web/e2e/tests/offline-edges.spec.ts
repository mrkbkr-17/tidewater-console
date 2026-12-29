import { expect, test, type Page } from "@playwright/test";
import { card, open, TECHNICAL } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// The network drops in the middle of a save or a sign-in: the page says what is known, keeps
// what was typed, and trying again works whether or not the first try arrived. The faults are made in the browser.

const shots = process.env.E2E_SHOTS || "";
const rules = (page: Page) => page.getByRole("table", { name: "Your tags" });
const save = (page: Page) => card(page).getByRole("button", { name: "Save" }).click();

/** The next change to this address arrives at the console, and its answer is lost with the whole line. */
async function loseTheAnswer(page: Page, what: RegExp, thenOffline: boolean) {
  let sent = 0;
  await page.route(what, async (r) => {
    if (r.request().method() === "GET") return r.fallback();
    sent++;
    await r.fetch();
    if (thenOffline) await page.context().setOffline(true);
    await r.abort("connectionreset");
  });
  return () => sent;
}
async function newRule(page: Page, key: string) {
  await open(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill(key);
}
async function removeRule(page: Page, key: string) {
  await page.getByRole("button", { name: `Edit ${key}` }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await expect(rules(page)).not.toContainText(key);
}

test("a tag rule saved as the line drops: not known, kept, and Save again finds it instead of refusing it", async ({ page, context }) => {
  await newRule(page, "drop-e2e");
  const sent = await loseTheAnswer(page, /settings\/tags$/, true);
  await save(page);
  const why = card(page).getByRole("alert");
  await expect(why).toContainText("it is not known whether this was saved");
  await expect(card(page).getByLabel(/^Name/)).toHaveValue("drop-e2e");
  await expect(page.locator("body")).not.toContainText(TECHNICAL);
  if (shots) {
    for (const look of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: look });
      await page.screenshot({ path: `${shots}/offline-save-${look}.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shots}/offline-save-phone.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  // Still there well after a toast would have gone.
  await page.waitForTimeout(4_500);
  await expect(why).toBeVisible();
  await context.setOffline(false);
  await save(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(rules(page)).toContainText("drop-e2e");
  expect(sent()).toBe(1);
  await page.unroute(/settings\/tags$/);
  await removeRule(page, "drop-e2e");
});

test("a tag rule that never left: not known, kept, and Save again saves it", async ({ page, context }) => {
  await newRule(page, "never-e2e");
  await context.setOffline(true);
  await save(page);
  await expect(card(page).getByRole("alert")).toContainText("it is not known whether this was saved");
  await context.setOffline(false);
  await page.waitForTimeout(1_500);
  await expect(card(page).getByLabel(/^Name/)).toHaveValue("never-e2e"); // nothing is sent by itself
  await expect(page.getByRole("table", { name: "Your tags", includeHidden: true })).not.toContainText("never-e2e");
  await save(page);
  await expect(rules(page)).toContainText("never-e2e");
  await removeRule(page, "never-e2e");
});

test("a tool's settings and a naming pattern: only the answer lost reads as saved", async ({ page }) => {
  await open(page, "/settings/tools/lamps");
  const house = page.getByRole("table", { name: "House" });
  await page.getByRole("button", { name: "Edit House" }).click();
  await card(page).getByLabel("Brightness").fill("66");
  const sent = await loseTheAnswer(page, /plugins\/lamps\/settings$/, false);
  await save(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(house).toContainText("66%");
  expect(sent()).toBe(1);
  await page.unroute(/plugins\/lamps\/settings$/);
  await page.getByRole("button", { name: "Edit House" }).click();
  await card(page).getByLabel("Brightness").fill("80");
  await save(page);
  await expect(house).toContainText("80%");

  await open(page, "/settings/naming");
  await page.getByRole("button", { name: "Edit S3 bucket" }).click();
  const box = card(page).getByLabel("Pattern");
  const before = await box.inputValue();
  await box.fill("{scope}-{code}-drop");
  await loseTheAnswer(page, /settings\/naming$/, false);
  await save(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("main")).toContainText("{scope}-{code}-drop");
  await page.unroute(/settings\/naming$/);
  await page.getByRole("button", { name: "Edit S3 bucket" }).click();
  await card(page).getByLabel("Pattern").fill(before);
  await save(page);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the sign-in prompt says when the console is out of reach, then the sign-in works and the form is kept", async ({ page, context }) => {
  await newRule(page, "signin-e2e");
  await context.clearCookies({ name: "tw_console" });
  await save(page);
  const prompt = page.getByTestId("sign-in-prompt");
  await expect(prompt).toContainText("Your sign-in has ended");
  await context.setOffline(true);
  await expect(prompt).toContainText("The console cannot be reached just now");
  if (shots) await page.screenshot({ path: `${shots}/offline-signin-light.png` });
  await context.setOffline(false);
  await expect(prompt).not.toContainText("cannot be reached");
  const tab = context.waitForEvent("page");
  await prompt.getByRole("link", { name: "Sign in again" }).click();
  await tab;
  await expect(prompt).toHaveCount(0, { timeout: 15_000 });
  await expect(card(page).getByLabel(/^Name/)).toHaveValue("signin-e2e");
  await save(page);
  await expect(rules(page)).toContainText("signin-e2e");
  await removeRule(page, "signin-e2e");
});

test("Sign out with no network says the person may still be signed in, and works once it is back", async ({ page, context }) => {
  await open(page);
  await context.setOffline(true);
  const out = page.getByRole("button", { name: "Sign out" });
  await out.click();
  await expect(page.getByRole("alert").filter({ hasText: "you may still be signed in" })).toBeVisible();
  await context.setOffline(false);
  await out.click();
  await expect(page).toHaveURL(/\/signin\/signed-out/);
});
