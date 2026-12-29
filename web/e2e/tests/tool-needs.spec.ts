import { expect, test, type Page } from "@playwright/test";
import { card } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Needs you at the top of a tool's Overview (contract "Needs you first"), in sample mode as the console sends it. Costs' word is added on the way, as
// the sample's Costs does not send it. Nothing is answered for good: "Not now" is taken back.

const shot = async (page: Page, name: string, width: number) => {
  if (!process.env.E2E_SHOTS) return;
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${process.env.E2E_SHOTS}/needs-first-${name}-${width}.png` });
};
const fits = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

for (const [width, height] of [[1280, 900], [390, 844]]) {
  test(`the list stands on the first screen at ${width} px, and Not now goes with Home`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/app/p/lamps/lamps-overview");
    const list = page.locator("#needs-you"), rows = list.getByTestId("need-row");
    await expect(list).toContainText("What is wrong in Lamps, most serious first.");
    expect((await rows.first().boundingBox())!.y + 40).toBeLessThan(height);
    await expect(page.getByTestId("needs-pill")).toHaveCount(0);
    await fits(page);
    await shot(page, "busy", width);
    const title = (await rows.first().locator("p").first().textContent())!;
    await rows.first().getByRole("button", { name: "See the options" }).click();
    await expect(card(page)).toContainText("Switch it on");
    await page.keyboard.press("Escape");

    await rows.first().getByRole("button", { name: /^Not now/ }).click();
    await expect(page.getByTestId("needs-clear")).toContainText("Nothing needs you. 1 hidden until tomorrow.");
    await shot(page, "hidden", width);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(rows.first()).toContainText(title);

    await page.goto("/app/p/lamps/energy");
    await expect(rows.first()).toContainText(title);
    await expect(page.locator("[data-testid=board]").getByText("Needs you", { exact: true })).toHaveCount(0);
    await fits(page);
  });

  test(`nothing waiting, and a tool that does not answer, at ${width} px`, async ({ page }) => {
    test.setTimeout(100_000);   // the list of tools is read once a minute
    await page.setViewportSize({ width, height });
    let down = false;
    await page.route("**/api/v1/plugins/needs", async (r) => r.fulfill({ json: { items: [], total: 0, not_answering: [] } }));
    await page.route(/\/api\/v1\/plugins$/, async (r) => {
      const res = await r.fetch(), all = await res.json();
      await r.fulfill({ response: res, json: { ...all, plugins: all.plugins.map((p: { id: string }) => (down && p.id === "lamps" ? { ...p, answering: false } : p)) } });
    });
    await page.route("**/api/v1/plugins/lamps/pages/overview", async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, json: { ...(await res.json()), checks: [], needs_first: { clear: "Every lamp answered the last check." } } });
    });
    await page.goto("/app/p/lamps/lamps-overview");
    await expect(page.getByTestId("needs-clear")).toHaveText("Nothing needs you. Every lamp answered the last check.");
    await fits(page);
    await shot(page, "clear", width);
    down = true;
    await expect(page.getByTestId("tool-down")).toContainText("is not answering", { timeout: 70_000 });
    await expect(page.getByTestId("tool-down")).toContainText("The last answer was at");
    await expect(page.locator("[data-old]")).toHaveCSS("opacity", "0.5");
    await fits(page);
    await shot(page, "down", width);
    await page.getByRole("button", { name: "Ask again now" }).click();
    await expect(page.getByText("Still no answer. The console keeps trying.")).toBeVisible();
  });

  test(`Costs: the budget is the first row, then the four numbers, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.route("**/api/v1/plugins/ledger/pages/overview", async (r) => {
      const res = await r.fetch();
      await r.fulfill({ response: res, json: { ...(await res.json()), needs_first: {} } });
    });
    await page.goto("/app/p/ledger/costs-overview");
    const row = page.getByTestId("need-row").first();
    await expect(row).toContainText("This month will likely go over budget");
    await expect(row.getByRole("button", { name: "Got it" })).toBeVisible();
    await expect(page.getByTestId("costs-early")).toHaveCount(0);
    const y = async (what: ReturnType<Page["locator"]>) => (await what.boundingBox())!.y;
    const tile = await y(page.getByRole("button", { name: /^Likely this month/ }));
    expect(await y(row)).toBeLessThan(tile);
    expect(tile).toBeLessThan(await y(page.getByTestId("costs-paid")));
    await fits(page);
    await shot(page, "costs", width);
  });
}
