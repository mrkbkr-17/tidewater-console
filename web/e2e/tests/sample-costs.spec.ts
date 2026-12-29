import { expect, test } from "@playwright/test";
import { open, TECHNICAL } from "./kit";

// Costs in sample mode, as the console itself sends them: nothing is made up inside the browser here.

for (const width of [1280, 390]) {
  test(`Costs opens in sample mode at ${width} px, marked as made up`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    const pages: [path: string, title: string, mark: string][] = [["/p/ledger/costs-overview", "Ledger", "Example data"], ["/p/ledger/costs-where", "Where it goes", "Example data"],
      ["/p/ledger/costs-savings", "Savings", "Example data"], ["/p/ledger/costs-budgets", "Budgets", "Example data"]];
    for (const [path, title, mark] of pages) {
      await page.goto("/app" + path);
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: title, exact: true })).toBeVisible();
      await expect(main.getByText(mark, { exact: true })).toBeVisible();
      await expect(page.getByText(/made-up people and made-up data/)).toBeVisible();
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/sample${path.replaceAll("/", "-")}-${width}.png`, fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), path).toBe(true);
      expect(await main.innerText(), path).not.toMatch(TECHNICAL);
    }
  });
}

test("the menu leads to it, and End user services is not there", async ({ page }) => {
  await open(page, "/");
  const menu = page.getByRole("navigation", { name: "Main" });
  await expect(menu.getByRole("link", { name: "End user services" })).toHaveCount(0);
  await menu.getByRole("link", { name: "Ledger" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ledger" })).toBeVisible();
});
