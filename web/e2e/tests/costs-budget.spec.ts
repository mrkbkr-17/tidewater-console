import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "./kit";

// "Monthly budget" and "Reading by itself" in sample mode, as the console itself sends them. What a test saves is put back at its end, as the sample
// keeps it for the next one.

const shot = (page: Page, name: string, width: number) => (process.env.E2E_SHOTS ? page.screenshot({ path: `${process.env.E2E_SHOTS}/budget-${name}-${width}.png`, fullPage: true }) : undefined);
const fits = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(true);
  expect(await page.locator("body").innerText(), name).not.toMatch(TECHNICAL);
};
async function set(page: Page, values: Record<string, unknown>) {
  const origin = new URL(page.url()).origin, at = `${origin}/api/v1/plugins/ledger`, headers = { Origin: origin };
  const { plan } = await (await page.request.post(`${at}/plan`, { headers, data: { action: "settings", values } })).json();
  expect((await page.request.post(`${at}/apply`, { headers, data: { plan } })).ok()).toBe(true);
}

for (const width of [1280, 390]) {
  test(`the budget and the new yes at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.goto("/app/p/ledger/costs-overview");
    const early = page.getByTestId("costs-early");
    await expect(early).toContainText("This month will likely go over your budget");
    await expect(page.getByTestId("costs-paid")).toContainText("$0.07 of $3.00");
    await fits(page, "overview");
    await shot(page, "overview", width);

    await early.getByRole("button", { name: "See the budget" }).click();
    await expect(card(page).getByTestId("budget-cross")).toBeVisible();
    await page.waitForTimeout(250);
    await shot(page, "card", width);
    await card(page).getByLabel("Your budget for a month, in dollars").fill("");
    await expect(card(page).getByTestId("budget-cross")).toHaveCount(0);
    await card(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("button", { name: /^Likely this month/ })).toContainText("Set a budget");
    await expect(early).toHaveCount(0);
    await shot(page, "none", width);

    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await card(page).getByLabel("Most to pay AWS for reading, a month").fill("5");
    await shot(page, "settings", width);
    await card(page).getByRole("button", { name: "Save" }).click();
    await expect(card(page)).toContainText("at most from now on");
    await fits(page, "new yes");
    await page.waitForTimeout(250);
    await shot(page, "new-yes-card", width);
    await card(page).getByRole("button", { name: "Not now" }).click();
    await expect(page.getByTestId("costs-itself")).toContainText("The higher limit needs your yes");
    await shot(page, "new-yes", width);

    await set(page, { limit: "0.10", budget: "450" });
    await page.reload();
    await expect(page.getByTestId("costs-itself")).toContainText("Reading stopped at $0.10");
    await expect(early).toContainText("You are over your budget");
    await fits(page, "stopped");
    await shot(page, "stopped-and-over", width);
    await set(page, { limit: "3.00", budget: "600" });

    await page.goto("/app/");
    await expect(page.getByLabel("Ledger", { exact: true }).first()).toContainText("Likely over by $68");
    await shot(page, "home", width);
  });
}
