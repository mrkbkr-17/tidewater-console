import { expect, test, type Page } from "@playwright/test";
import { lampForm, menu, open } from "./kit";

// A sign-in that ends on a page in use: ended, altered or cut off, the page keeps all it
// shows and all that was typed, and asks once, in plain words. Sample mode signs the first made-up person in again.

const COOKIE = "tw_console";
const shots = process.env.E2E_SHOTS || "";
const prompt = (page: Page) => page.getByTestId("sign-in-prompt");

const ENDINGS: Record<string, (v: string) => string | null> = {
  ended: () => null,
  altered: (v) => v.replace(/^v1\.(.)/, (_m, c) => "v1." + (c === "A" ? "B" : "A")),
  "cut off": (v) => v.slice(0, Math.floor(v.length / 2)),
};
async function spoil(page: Page, how: keyof typeof ENDINGS = "ended") {
  const old = (await page.context().cookies()).find((c) => c.name === COOKIE)!;
  const value = ENDINGS[how](old.value);
  await page.context().clearCookies({ name: COOKIE });
  if (value !== null) await page.context().addCookies([{ ...old, value }]);
}

/** Press the prompt's link, let the new tab sign in, and see the page go on by itself. */
async function signInAgain(page: Page) {
  const tab = page.context().waitForEvent("page");
  await prompt(page).getByRole("link", { name: "Sign in again" }).click();
  const other = await tab;
  await expect.poll(async () => (await page.context().cookies()).some((c) => c.name === COOKIE)).toBe(true);
  if (!other.isClosed()) await other.close();
  await expect(prompt(page)).toHaveCount(0, { timeout: 15_000 });
}

async function namedLamp(page: Page) {
  const form = await lampForm(page);
  await form.getByRole("textbox", { name: "Lamp name" }).fill("my-own-lamp");
  return form;
}

for (const how of Object.keys(ENDINGS)) {
  test(`mid-form, a sign-in that is ${how}: one prompt, the form is kept, the plan comes after signing in`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await namedLamp(page);
    const form = page.getByTestId("sheet");
    await spoil(page, how);
    await form.getByRole("button", { name: "Show the plan" }).click();
    await expect(prompt(page)).toBeVisible();
    await expect(prompt(page)).toContainText("Your sign-in has ended");
    await expect(prompt(page).getByRole("link", { name: "Sign in again" })).toBeFocused();
    await expect(page.getByText("Sign in first")).toHaveCount(0);
    if (shots && how === "ended") {
      for (const look of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: look });
        await page.screenshot({ path: `${shots}/signin-ended-${look}.png` });
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${shots}/signin-ended-phone.png` });
      await page.setViewportSize({ width: 1280, height: 800 });
    }
    await page.keyboard.press("Escape");
    await expect(prompt(page)).toBeVisible();
    await signInAgain(page);
    await expect(form.getByRole("textbox", { name: "Lamp name" })).toHaveValue("my-own-lamp");
    await expect(form.getByText(/this was not sent and nothing was changed/)).toBeVisible();
    await form.getByRole("button", { name: "Show the plan" }).click();
    await expect(form.getByLabel("The plan")).toContainText("Add a lamp in the attic");
    expect(errors).toEqual([]);
  });
}

test("at the confirm: nothing is changed, the plan stays, and the same button works after signing in", async ({ page }) => {
  await namedLamp(page);
  const form = page.getByTestId("sheet");
  await form.getByRole("button", { name: "Show the plan" }).click();
  await expect(form.getByLabel("The plan")).toBeVisible();
  await spoil(page);
  let applies = 0;
  page.on("request", (r) => { if (r.url().endsWith("/apply")) applies++; });
  await form.getByRole("button", { name: "Make these changes" }).click();
  await signInAgain(page);
  await expect(form.getByText(/nothing was changed/)).toBeVisible();
  await expect(form.getByLabel("The plan")).toContainText("Add a lamp in the attic");
  await expect(form.getByRole("button", { name: "Make these changes" })).toBeEnabled();
  expect(applies).toBe(1);
  await form.getByRole("button", { name: "Cancel" }).click();
  await page.reload();
  await expect(page.getByRole("main").getByRole("button", { name: /^Attic/ })).toHaveCount(0);
});

test("mid-page: opening another page asks once, then that page opens by itself", async ({ page }) => {
  await open(page);
  await page.waitForLoadState("networkidle"); // Home's own reads are done, so the next page is the first to meet it
  await spoil(page);
  await menu(page).getByRole("link", { name: "Settings" }).click();
  await expect(prompt(page)).toHaveCount(1);
  await signInAgain(page);
  await expect(page.getByRole("heading", { name: "Tags", level: 1 })).toBeVisible();
  await expect(page.getByRole("table", { name: "Your tags" })).toBeVisible();
  await expect(page.getByText(/Sign in first|could not/i)).toHaveCount(0);
});

test("a chat message being written is kept", async ({ page }) => {
  await open(page, "/p/lamps/chat");
  const box = page.getByLabel(/^Message to/);
  await box.fill("Is the hall lamp on?");
  await spoil(page, "cut off");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(prompt(page)).toBeVisible();
  await signInAgain(page);
  await expect(box).toHaveValue("Is the hall lamp on?");
});

test("a page opened with a spoiled sign-in goes straight through sign in, with no prompt", async ({ page }) => {
  await open(page);
  await spoil(page, "altered");
  await open(page, "/settings/tags");
  await expect(page.getByRole("heading", { name: "Tags", level: 1 })).toBeVisible();
  await expect(prompt(page)).toHaveCount(0);
});
