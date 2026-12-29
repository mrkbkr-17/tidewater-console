import { expect, test, type Page } from "@playwright/test";
import { COSTS_TOOL_SAVINGS, costsSavingsAnswer, type SavingsState } from "../../src/test/costs-savings-answer";
import { card, open, TECHNICAL } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Costs' Savings and Budgets in every state, on a computer and on a phone; then once as the sample sends them.

async function plugIn(page: Page, state: SavingsState) {
  await page.clock.setFixedTime(new Date("2026-12-24T15:00:00Z"));
  await page.route("**/api/v1/plugins", async (r) => {
    const answer = await r.fetch(), list = await answer.json();
    await r.fulfill({ response: answer, json: { ...list, plugins: [...list.plugins.filter((p: { id: string }) => p.id !== "ledger"), COSTS_TOOL_SAVINGS] } });
  });
  await page.route("**/api/v1/plugins/ledger/pages/**", (r) => {
    const json = costsSavingsAnswer(r.request().url().split("/pages/")[1], state);
    return json ? r.fulfill({ json }) : r.fulfill({ status: 404, json: { error: "No such page." } });
  });
}
const SHOWS: [name: string, state: SavingsState, tab: string, ready: string, press?: string, then?: string][] = [
  ["savings", "fine", "savings", "forecast-lab"], ["savings-many", "many", "savings", "Showing 1 to 25 of 2,400. 25 on a page."], ["savings-empty", "empty", "savings", "Nothing to save right now"], ["savings-old", "old", "savings", "EC2's list is old"],
  ["savings-closed", "closed", "savings", "You may not see everything"], ["savings-card", "fine", "savings", "forecast-lab", "forecast-lab"], ["savings-put-off", "fine", "savings", "forecast-lab", "forecast-lab", "Put off"],
  ["savings-not-for-us", "fine", "savings", "forecast-lab", "forecast-lab", "Not for us"], ["savings-off", "fine", "savings", "forecast-lab", "Put off 1"],
  ["budgets", "fine", "budgets", "Projects with a budget"], ["budgets-many", "many", "budgets", "Showing 1 to 10 of 1,200. 10 on a page."], ["budgets-none", "none", "budgets", "No project has a budget yet"], ["budgets-old", "old", "budgets", "The numbers are old"],
  ["budgets-tags-off", "off", "budgets", "AWS is not splitting costs by project yet"], ["budgets-card", "fine", "budgets", "Projects with a budget", "Change, shop"],
];

for (const width of [1280, 390]) {
  test(`Costs' Savings and Budgets at ${width} px: every state draws, nothing is wider than the screen`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    for (const [name, state, tab, ready, press, then] of SHOWS) {
      await page.unrouteAll();
      await plugIn(page, state);
      await page.goto(`/app/p/ledger/costs-${tab}`);
      const costs = page.getByTestId("costs");
      await expect(costs.getByText(ready, { exact: true }).first()).toBeVisible();
      if (press) await costs.getByRole("button", { name: press, exact: true }).first().click();
      if (press && press !== "Put off 1") {
        await expect(card(page)).toBeVisible();
        await expect(card(page).getByRole("status")).toHaveCount(0);
        if (then) await card(page).getByRole("button", { name: then, exact: true }).click();
      }
      await page.waitForTimeout(250); // a button that has just come on fades in
      await page.evaluate(() => document.fonts.ready);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${width}.png`, fullPage: !press });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(true);
      expect(await page.locator("body").innerText(), name).not.toMatch(TECHNICAL);
    }
  });
}

test("in the sample copy: one find is put off and brought back, and a project gets a budget", async ({ page }) => {
  await open(page, "/p/ledger/costs-savings");
  await page.getByRole("button", { name: "sales-crawler", exact: true }).click();
  await card(page).getByRole("button", { name: "Put off" }).click();
  await card(page).getByRole("button", { name: "Put it off" }).click();
  await expect(page.getByTestId("costs-said")).toContainText("sales-crawler is put off until Jan 24.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByTestId("costs-said")).toContainText("sales-crawler is as it was before.");
  await open(page, "/p/ledger/costs-budgets");
  await page.getByRole("button", { name: "Set a budget, website" }).click();
  await card(page).getByRole("textbox").fill("40");
  await expect(card(page)).toContainText("This month will likely stay under that, with $17.90 to spare.");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByTestId("costs-said")).toContainText("The budget for project website is $40.00 a month.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "Set a budget, website" })).toBeVisible();
});
