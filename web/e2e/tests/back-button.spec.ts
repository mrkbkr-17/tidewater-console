import { expect, test, type Page } from "@playwright/test";
import { anyMenu, goTo, open, scrollAt } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Back, Forward and a reload bring each page back as it was left: the place on
// it, its tab, its picks and how much of a long list was shown. back-forward.spec.ts has the filters and the forms.

// Low, so that every page scrolls; a phone keeps its own size.
test.use({ viewport: async ({ viewport, isMobile }, use) => use(isMobile ? viewport : { width: 1280, height: 320 }) });

const at = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const room = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
const PAGES = ["/", "/services", "/settings/tags", "/settings/naming", "/settings/updates", "/settings/appearance", "/settings/tools/lamps",
  "/p/lamps/lamps", "/p/lamps/lamps-overview", "/p/lamps/energy", "/agents/lamps/lamp-check"];

/** Scrolls as a person does, after the page has stopped growing; gives the place reached. */
async function scrollDown(page: Page, by: number) {
  let was = -1;
  await expect.poll(async () => { const now = await room(page), still = now === was && now > 40; was = now; return still; }, { intervals: [400] }).toBe(true);
  await scrollAt(page, Math.min(by, was - 5));
  await expect.poll(() => at(page)).toBeGreaterThan(20);
  await page.waitForTimeout(250);
  return at(page);
}
const near = (page: Page, y: number) => expect.poll(async () => Math.abs(await at(page) - y), { timeout: 8_000 }).toBeLessThanOrEqual(3);

for (const path of PAGES) {
  test(`${path}: the next page starts at its top, Back, Forward and a reload keep the place, nothing is sent`, async ({ page }) => {
    const sent: string[] = [];
    page.on("request", (r) => { if (r.method() !== "GET") sent.push(r.url()); });
    await open(page, path);
    const y = await scrollDown(page, 240);
    const to = path === "/services" ? "Settings" : "Operate";
    await goTo(page, to);
    await expect(page).not.toHaveURL(new RegExp(`/app${path}$`));
    await near(page, 0);
    await page.goBack();
    await expect(page).toHaveURL(new RegExp(`/app${path}$`));
    await near(page, y);
    await page.reload();
    await near(page, y);
    await page.goForward();
    await near(page, 0);
    await page.goBack();
    await near(page, y);
    expect(sent).toEqual([]);
  });
}

test("a slow page is waited for, but never pulls back a person who has scrolled meanwhile", async ({ page }) => {
  let wait = 0;
  await page.route("**/api/v1/plugins/lamps/pages/energy*", async (r) => { await new Promise((ok) => setTimeout(ok, wait)); await r.continue(); });
  await open(page, "/p/lamps/energy");
  const y = await scrollDown(page, 600);
  wait = 2_000;
  await page.reload();
  await near(page, y);
  await page.reload();
  await expect(anyMenu(page)).toBeVisible();
  await scrollAt(page, 10);
  await expect(page.getByTestId("board")).toBeVisible();
  await page.waitForTimeout(700);
  expect(await at(page)).toBeLessThan(y - 100);
});

test("the picks on a board are back after Back and a reload, and a new visit starts afresh", async ({ page }) => {
  const history = page.getByTestId("bars").filter({ hasText: "History" });
  const pick = (name: string) => history.getByRole("button", { name, exact: true });
  await open(page, "/p/lamps/energy");
  await pick("Cost").click();
  await pick("90d").click();
  await goTo(page, "Operate");
  await page.goBack();
  for (const again of [false, true]) {
    if (again) await page.reload();
    await expect(pick("Cost")).toHaveAttribute("aria-pressed", "true");
    await expect(pick("90d")).toHaveAttribute("aria-pressed", "true");
  }
  await page.goto("/app/p/lamps/energy");
  await expect(pick("Power")).toHaveAttribute("aria-pressed", "true");
});

test("far down a long list: Show more and the place are there again", async ({ page }) => {
  await page.route(/\/plugins\/lamps\/pages\/lamps(\?|$)/, async (r) => {
    const answer = await r.fetch(), doc = await answer.json();
    const one = doc.rows[0];
    await r.fulfill({ response: answer, json: { ...doc, rows: Array.from({ length: 450 }, (_, i) => ({ ...one, key: `n${i}`, title: `Lamp ${i}` })) } });
  });
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: /^Show 200 more/ }).click();
  await expect(page.getByText("Lamp 399", { exact: true })).toBeAttached();
  const y = await scrollDown(page, 15_000);
  expect(y).toBeGreaterThan(12_000);
  await goTo(page, "Operate");
  await near(page, 0);
  await page.goBack();
  await near(page, y);
  await page.reload();
  await near(page, y);
});

test("an agent's tabs: Back, Forward and a reload keep the right one, and one pressed twice is one step", async ({ page }) => {
  const tab = (name: string) => page.getByRole("tab", { name, exact: true });
  await open(page, "/agents/lamps/lamp-check");
  await tab("Activity").click();
  await tab("Activity").click();
  await page.reload();
  await expect(tab("Activity")).toHaveAttribute("aria-selected", "true");
  await page.goBack();
  await expect(tab("Summary")).toHaveAttribute("aria-selected", "true");
  await page.goForward();
  await expect(tab("Activity")).toHaveAttribute("aria-selected", "true");
});
