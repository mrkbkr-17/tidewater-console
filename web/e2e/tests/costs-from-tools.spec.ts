import { expect, test } from "@playwright/test";

// What S3 and Redshift worked out, in the sample's Costs: the buckets on What changed, the warehouses on Savings, on a computer and on a phone.

for (const width of [1280, 390]) {
  test(`the buckets behind a row, and pausing a warehouse, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    const fits = async (name: string) => {
      await page.waitForTimeout(250);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${width}.png`, fullPage: true });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(true);
    };
    await page.goto("/app/p/ledger/costs-changed");
    await page.getByRole("button", { name: "See the buckets" }).click();
    const part = page.getByTestId("costs-buckets");
    await expect(part.getByText("Showing 1 to 25 of 38. 25 on a page.")).toBeVisible();
    await fits("buckets");
    await part.getByRole("button", { name: "Next" }).click();
    await part.getByRole("button", { name: "90 days" }).click();
    await part.getByRole("searchbox").fill("harbor");
    await expect(part.getByText(/^Showing 1 to \d+ of \d+\./)).toBeVisible();
    await expect(page).toHaveURL(/days=90&q=harbor$/);
    await page.reload();
    await expect(part.getByRole("searchbox")).toHaveValue("harbor");
    await part.getByRole("button", { name: "Hide the buckets" }).click();
    await expect(part).toHaveCount(0);
    await page.goto("/app/p/ledger/costs-savings");
    await expect(page.getByText("$38.20 to $56.40")).toBeVisible();
    await fits("pause");
    await page.getByRole("link", { name: "Pick pause times, reporting" }).click();
    await expect(page.getByText("Busy and empty hours in a usual week")).toBeInViewport();
    await fits("week");
  });
}
