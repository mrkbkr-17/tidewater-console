import { expect, test, type Page } from "@playwright/test";
import { COSTS_TOOL, costsAnswer } from "../../src/test/costs-answer";
import { COSTS_TOOL_LISTS, costsListsAnswer, type ListState } from "../../src/test/costs-lists-answer";
import { card, open, TECHNICAL } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Costs' two long lists, Project and owner and What changed, in every state, on a computer and on a phone; then once as the sample sends them.

async function plugIn(page: Page, state: ListState | "older") {
  await page.clock.setFixedTime(new Date("2026-12-24T15:00:00Z"));
  await page.route("**/api/v1/plugins", async (r) => {
    const answer = await r.fetch(), list = await answer.json();
    await r.fulfill({ response: answer, json: { ...list, plugins: [...list.plugins.filter((p: { id: string }) => p.id !== "ledger"), state === "older" ? COSTS_TOOL : COSTS_TOOL_LISTS] } });
  });
  await page.route("**/api/v1/plugins/ledger/pages/**", (r) => {
    const address = r.request().url().split("/pages/")[1], json = state === "older" ? costsAnswer(address) : costsListsAnswer(address, state);
    return json ? r.fulfill({ json }) : r.fulfill({ status: 404, json: { error: "No such page." } });
  });
}
const PAIR = "where?by=pair", SHOWS: [name: string, state: ListState | "older", path: string, ready: string, press?: string][] = [
  ["pair", "fine", PAIR, "Together $474.10"], ["pair-many", "many", PAIR, "Showing 1 to 25 of 64. 25 on a page."], ["pair-tags-off", "off", PAIR, "Not split by project yet"], ["pair-old", "old", PAIR, "These numbers are old"],
  ["pair-one", "fine", PAIR, "Together $474.10", "No project tag"], ["changed", "fine", "changed", "Together +$62.10"], ["changed-quiet", "calm", "changed", "Nothing jumped. No single thing changed by more than $4."],
  ["changed-first", "first", "changed", "There is no month before it yet"], ["changed-old", "old", "changed", "These numbers are old"], ["changed-why", "fine", "changed", "Together +$62.10", "See why, Amazon Redshift for reports"],
  ["changed-why-reader", "reader", "changed", "Together +$62.10", "See why, Amazon EC2, servers for research"], ["older", "older", PAIR, "Showing 6 of 6. 25 on a page."],
];

for (const width of [1280, 390]) {
  test(`Costs' long lists at ${width} px: every state draws, nothing is wider than the screen`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    for (const [name, state, path, ready, press] of SHOWS) {
      await page.unrouteAll();
      await plugIn(page, state);
      await page.goto(`/app/p/ledger/costs-${path}`);
      const costs = page.getByTestId("costs");
      await expect(costs.getByText(ready, { exact: true })).toBeVisible();
      if (press) {
        await costs.getByRole("button", { name: press, exact: true }).first().click();
        await expect(card(page)).toBeVisible();
        await expect(card(page).getByRole("status")).toHaveCount(0);
        await page.waitForTimeout(250); // a button that has just come on fades in
      }
      await page.evaluate(() => document.fonts.ready);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${width}.png`, fullPage: !press });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(true);
      expect(await page.locator("body").innerText(), name).not.toMatch(TECHNICAL);
    }
  });
}

test("in the sample copy: from Overview to the change, one made-up question, then project and owner", async ({ page }) => {
  await open(page, "/p/ledger/costs-overview");
  await page.getByRole("button", { name: /^So far/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "What changed" })).toBeVisible();
  await page.getByRole("button", { name: "See why, Amazon EC2, servers for research" }).click();
  await card(page).getByTestId("why-days").hover({ position: { x: 300, y: 90 } });
  await expect(card(page).getByText(/^Day \d+$/)).toBeVisible();
  await card(page).getByRole("button", { name: "Ask AWS for 1 cent" }).click();
  await expect(card(page).getByTestId("why-answer")).toContainText("More servers ran on those three days.");
  await card(page).getByRole("button", { name: "Close" }).first().click();
  await open(page, "/p/ledger/costs-where");
  await page.getByRole("button", { name: "Project and owner" }).click();
  await page.getByRole("searchbox", { name: "Search for a project or an owner" }).fill("lena");
  await expect(page.getByText("Showing 1 to 2 of 2. 25 on a page.")).toBeVisible();
});
