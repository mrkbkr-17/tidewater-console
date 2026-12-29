import { expect, test, type Page } from "@playwright/test";
import { LOOKS, open } from "./kit";

// A browser with nothing saved, or with a name that is not in the picker, opens as Light, whatever the device's own
// dark setting says, from the first paint (the start-up script in index.html) and with no error.

let errors: string[] = [];
test.beforeEach(({ page }) => { errors = []; page.on("pageerror", (e) => errors.push(String(e))); });
test.afterEach(() => { expect(errors).toEqual([]); });

const html = (page: Page) => page.locator("html");
/** As left by an older console: saved once, before the first page of this visit, and not again on a reload. */
const savedBefore = (page: Page, value: string) => page.addInitScript((v) => {
  if (!sessionStorage.getItem("e2e.saved")) { localStorage.setItem("edw-theme", v); sessionStorage.setItem("e2e.saved", "1"); }
}, value);

for (const old of ["tide-dark", "tablet"])
  test(`a saved "${old}" is no look any more and opens as Light, with no error`, async ({ page }) => {
    await savedBefore(page, old);
    await open(page, "/settings/appearance");
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    const radios = page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio");
    await expect(radios).toHaveCount(9);
    await expect(radios.filter({ hasText: /^Light/ })).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("not-kept")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText(/tablet/i);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(246, 245, 242)");
    await page.reload();
    await expect(html(page)).toHaveAttribute("data-theme", "light");
    // Home and a tool's page open too.
    await open(page, "/");
    await expect(page.getByRole("main").locator("h1").first()).toBeVisible();
    await expect(html(page)).toHaveAttribute("data-theme", "light");
  });

test("nothing saved, or anything unknown, is Light, also on a device set to dark, and nothing is saved for it", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await open(page, "/");
  await expect(html(page)).toHaveAttribute("data-theme", "light");
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe("rgb(246, 245, 242)");
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)).toBe("light");
  expect(await page.evaluate(() => localStorage.getItem("edw-theme"))).toBeNull();
  for (const odd of ["system", "purple", "hclight", ""]) {
    await page.evaluate((v) => localStorage.setItem("edw-theme", v), odd);
    await open(page, "/settings/appearance");
    await expect(html(page), odd).toHaveAttribute("data-theme", "light");
    await expect(page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio").first()).toHaveAttribute("aria-checked", "true");
  }
});

test("the look is there from the first paint, before the app's own files are here: every look, and Light for the rest", async ({ page }) => {
  await open(page, "/");
  // The app never starts: only the start-up script in index.html has run.
  await page.route("**/app/assets/*.js", (r) => r.abort());
  const dark = ["slate", "dark", "dim", "midnight", "contrast-dark"];
  for (const [saved, shown] of [...LOOKS.map((l) => [l, l]), ["tide-dark", "light"], ["tablet", "light"], ["purple", "light"], [null, "light"]] as [string | null, string][]) {
    await page.evaluate((v) => { if (v === null) localStorage.removeItem("edw-theme"); else localStorage.setItem("edw-theme", v); }, saved);
    await page.goto("/app/", { waitUntil: "domcontentloaded" });
    await expect(html(page), String(saved)).toHaveAttribute("data-theme", shown);
    expect(await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme), String(saved)).toBe(dark.includes(shown) ? "dark" : "light");
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);   // the app did not start
  }
  errors = [];   // the app's code was held back on purpose
});

test("search (Ctrl K) offers no Tablet look", async ({ page }) => {
  await open(page, "/");
  await page.keyboard.press("Control+k");
  const search = page.getByRole("dialog").getByRole("combobox");
  await search.fill("tablet");
  await expect(page.getByRole("dialog").getByRole("option", { name: /tablet/i })).toHaveCount(0);
  await search.fill("appearance");
  await expect(page.getByRole("dialog").getByRole("option", { name: /Appearance/ }).first()).toBeVisible();
});
