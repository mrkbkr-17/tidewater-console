import { expect, test, type Page } from "@playwright/test";
import { PAGES, ready, withCanals } from "./canals";
import { card, open, TECHNICAL } from "./kit";

// Browser storage off, full or cleared mid-session: the theme, Home's layout,
// hidden agents and table sorts work for the visit and fall back plainly to the defaults; an older choice never comes
// back after a failed save; Settings > Appearance and Customize Home say in words when choices are not kept; no page
// breaks. Each test has its own browser storage; nothing on the console is changed.

withCanals();

/** Storage off, as with site data blocked: any use of localStorage or sessionStorage is refused. */
const storageOff = () => {
  for (const name of ["localStorage", "sessionStorage"]) {
    Object.defineProperty(window, name, { configurable: true, get() { throw new DOMException("The operation is insecure.", "SecurityError"); } });
  }
};
/** Storage that can be filled up: once "e2e.full" is stored, every new value is refused (taking one away still works). */
const storageFillable = () => {
  const set = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k: string, v: string) {
    if (k !== "e2e.full" && this.getItem("e2e.full") === "1") throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
    return set.call(this, k, v);
  };
};
const fill = (page: Page) => page.evaluate(() => localStorage.setItem("e2e.full", "1"));
const unfill = (page: Page) => page.evaluate(() => localStorage.removeItem("e2e.full"));

let errors: string[] = [];
test.beforeEach(({ page }) => { errors = []; page.on("pageerror", (e) => errors.push(String(e))); });
test.afterEach(() => { expect(errors).toEqual([]); });

const html = (page: Page) => page.locator("html");
const radio = (page: Page, name: RegExp) => page.getByRole("radiogroup", { name: "Theme" }).getByRole("radio", { name });
const tags = (page: Page) => page.getByRole("table", { name: "Your tags" });
const keys = (page: Page) => tags(page).locator("tbody tr td:first-child > div > span").allTextContents();
const PAGE_ORDER = ["Owner", "Project", "Environment", "cost-center", "team", "source-system"], BY_NAME = ["cost-center", "Environment", "Owner", "Project", "source-system", "team"], BACKWARDS = [...BY_NAME].reverse();
const agents = (page: Page) => page.getByRole("navigation", { name: "Agents" });
const notKept = (page: Page) => page.getByTestId("not-kept");

test("storage off: every page opens and reads plainly, with no errors", async ({ page }) => {
  await page.addInitScript(storageOff);
  for (const path of PAGES) {
    await ready(page, path);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    expect(await page.getByRole("main").innerText(), path).not.toMatch(TECHNICAL);
  }
  expect(errors).toEqual([]);
});

test("storage off: theme, sorts, Home and hidden agents work for the visit, a reload shows the defaults, and it is said plainly", async ({ page }) => {
  await page.addInitScript(storageOff);

  await open(page, "/settings/appearance");
  await expect(notKept(page)).toHaveText(/not keeping the console's choices just now \(its storage is off or full\).*Light/);
  await expect(notKept(page)).toHaveAttribute("role", "status");
  await radio(page, /^Midnight/).click();
  await expect(html(page)).toHaveAttribute("data-theme", "midnight");
  await expect(radio(page, /^Midnight/)).toHaveAttribute("aria-checked", "true");
  await page.reload();
  await expect(radio(page, /^Light/)).toHaveAttribute("aria-checked", "true");
  await expect(html(page)).toHaveAttribute("data-theme", "light");

  await open(page, "/settings/tags");
  await tags(page).getByRole("button", { name: "Tag" }).click();
  await expect.poll(() => keys(page)).toEqual(BY_NAME);
  await tags(page).getByRole("button", { name: "Tag" }).click();
  await expect.poll(() => keys(page)).toEqual(BACKWARDS);
  await expect(tags(page).getByRole("columnheader", { name: "Tag" })).toHaveAttribute("aria-sort", "descending");
  await page.reload();
  await expect(tags(page)).toBeVisible();
  await expect.poll(() => keys(page)).toEqual(PAGE_ORDER);
  await expect(tags(page).getByRole("columnheader", { name: "Tag" })).not.toHaveAttribute("aria-sort", /.*/);

  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toBeVisible();
  await agents(page).getByRole("button", { name: "Hide Lamp check from menu" }).click();
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toHaveCount(0);
  await agents(page).getByRole("button", { name: "Hide Lock keeper from menu" }).click();
  await expect(agents(page).getByRole("button", { name: "Show 2 hidden" })).toBeVisible();
  await page.reload();
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toBeVisible();

  await open(page);
  await page.getByRole("button", { name: "Customize" }).click();
  await expect(notKept(page)).toHaveText(/lasts until the page is reloaded.*usual order/);
  await card(page).getByRole("checkbox", { name: "Show Needs you", exact: true }).click();
  await card(page).getByRole("checkbox", { name: "Show Last 24 hours", exact: true }).click();
  await card(page).getByRole("button", { name: "Done" }).click();
  await expect(page.locator('[data-card="needs"]')).toHaveCount(0);
  await expect(page.locator('[data-card="timeline"]')).toHaveCount(0);
  await page.reload();
  await expect(page.locator('[data-card="needs"]')).toHaveCount(1);
  await expect(page.locator('[data-card="timeline"]')).toHaveCount(1);
});

test("storage fills up mid-session: each choice works for the visit, an older choice never comes back, and it is said plainly", async ({ page }) => {
  await page.addInitScript(storageFillable);
  // Kept while there is room.
  await open(page, "/settings/appearance");
  await expect(notKept(page)).toHaveCount(0);
  await radio(page, /^Midnight/).click();
  await open(page, "/settings/tags");
  await tags(page).getByRole("button", { name: "Tag" }).click();
  await expect.poll(() => keys(page)).toEqual(BY_NAME);
  await agents(page).getByRole("button", { name: "Hide Lamp check from menu" }).click();
  await page.reload();
  await expect(html(page)).toHaveAttribute("data-theme", "midnight");
  await expect.poll(() => keys(page)).toEqual(BY_NAME);
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toHaveCount(0);

  await fill(page);
  // The sort changes now; the stored older one is not left to come back.
  await tags(page).getByRole("button", { name: "Tag" }).click();
  await expect.poll(() => keys(page)).toEqual(BACKWARDS);
  await expect(tags(page).getByRole("columnheader", { name: "Tag" })).toHaveAttribute("aria-sort", "descending");
  // Another agent hidden: both stay hidden for the visit.
  await agents(page).getByRole("button", { name: "Hide Lock keeper from menu" }).click();
  await expect(agents(page).getByRole("button", { name: "Show 2 hidden" })).toBeVisible();
  await page.reload();
  await expect(tags(page)).toBeVisible();
  await expect.poll(() => keys(page)).toEqual(PAGE_ORDER);
  await expect(tags(page).getByRole("columnheader", { name: "Tag" })).not.toHaveAttribute("aria-sort", /.*/);
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toBeVisible();

  await open(page, "/settings/appearance");
  await radio(page, /^Slate/).click();
  await expect(html(page)).toHaveAttribute("data-theme", "slate");
  await expect(notKept(page)).toBeVisible();
  await page.reload();
  // Not Midnight again, and not the look that could not be kept: Light, the plain default.
  await expect(html(page)).toHaveAttribute("data-theme", "light");
  await expect(radio(page, /^Light/)).toHaveAttribute("aria-checked", "true");
  await expect(notKept(page)).toBeVisible();

  // Customize Home with storage full: two changes in a row are both kept for the visit.
  await open(page);
  await page.getByRole("button", { name: "Customize" }).click();
  await expect(notKept(page)).toBeVisible();
  await card(page).getByRole("checkbox", { name: "Show Needs you", exact: true }).click();
  await card(page).getByRole("checkbox", { name: "Show Last 24 hours", exact: true }).click();
  await expect(card(page).getByRole("checkbox", { name: "Show Needs you", exact: true })).not.toBeChecked();
  await card(page).getByRole("button", { name: "Done" }).click();
  await expect(page.locator('[data-card="needs"]')).toHaveCount(0);
  await expect(page.locator('[data-card="timeline"]')).toHaveCount(0);

  // Room again: the line goes and choices are kept once more.
  await unfill(page);
  await open(page, "/settings/appearance");
  await expect(notKept(page)).toHaveCount(0);
  await radio(page, /^Midnight/).click();
  await page.reload();
  await expect(html(page)).toHaveAttribute("data-theme", "midnight");
});

test("storage cleared in another tab: this tab falls back to the defaults at once and keeps working", async ({ page, context }) => {
  await open(page, "/settings/appearance");
  await radio(page, /^Midnight/).click();
  await open(page, "/settings/tags");
  await expect(html(page)).toHaveAttribute("data-theme", "midnight");
  await tags(page).getByRole("button", { name: "Tag" }).click();
  await expect.poll(() => keys(page)).toEqual(BY_NAME);
  await agents(page).getByRole("button", { name: "Hide Lamp check from menu" }).click();
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toHaveCount(0);

  const other = await context.newPage();
  other.on("pageerror", (e) => errors.push(String(e)));
  await open(other, "/settings/appearance");
  await other.evaluate(() => localStorage.clear());

  await expect(html(page)).toHaveAttribute("data-theme", "light");
  await expect.poll(() => keys(page)).toEqual(PAGE_ORDER);
  await expect(tags(page).getByRole("columnheader", { name: "Tag" })).not.toHaveAttribute("aria-sort", /.*/);
  await expect(agents(page).getByRole("link", { name: /Lamp check/ })).toBeVisible();
  expect(await page.getByRole("main").innerText()).not.toMatch(TECHNICAL);

  // Still works, and is kept again.
  await page.bringToFront();
  await tags(page).getByRole("button", { name: "Tag" }).click();
  await expect.poll(() => keys(page)).toEqual(BY_NAME);
  await page.reload();
  await expect.poll(() => keys(page)).toEqual(BY_NAME);

  // Home: a hidden card comes back at once when the other tab clears.
  await open(page);
  await page.getByRole("button", { name: "Customize" }).click();
  await card(page).getByRole("checkbox", { name: "Show Needs you", exact: true }).click();
  await card(page).getByRole("button", { name: "Done" }).click();
  await expect(page.locator('[data-card="needs"]')).toHaveCount(0);
  await other.evaluate(() => localStorage.clear());
  await expect(page.locator('[data-card="needs"]')).toHaveCount(1);
});

test("storage cleared in this tab (no event): the page keeps its look for now, the next choice works, a reload shows the defaults", async ({ page }) => {
  await open(page, "/settings/appearance");
  await radio(page, /^Midnight/).click();
  await page.evaluate(() => localStorage.clear());
  await expect(html(page)).toHaveAttribute("data-theme", "midnight");
  await page.reload();
  await expect(html(page)).toHaveAttribute("data-theme", "light");
  await radio(page, /^Cool light/).click();
  await page.reload();
  await expect(html(page)).toHaveAttribute("data-theme", "cool");
  await expect(notKept(page)).toHaveCount(0);
});
