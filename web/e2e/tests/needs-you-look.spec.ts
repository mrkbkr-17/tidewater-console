import { expect, test, type Page } from "@playwright/test";

// The "needs you" look's shared parts (contract section 4) on the sample's Lamps tool: the switched line
// chart with its check bar, the stat card's arrow and meter, ranked views, rich rows, and the chart with an offer.
// Screenshots go to E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

async function go(page: Page, path: string, heading: string, theme = "dark") {
  await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
  await page.goto(path);
  await expect(page.getByRole("heading", { name: heading, level: 1 })).toBeVisible();
}

for (const theme of ["dark", "light"]) {
  test(`stat arrow, meter and the chart's offer, which opens its form (${theme})`, async ({ page }) => {
    await go(page, "/app/p/lamps/energy", "Energy", theme);
    await expect(page.getByText("$4.30 since last month")).toBeVisible();
    await expect(page.getByRole("meter", { name: /^Estimated bill/ })).toHaveAttribute("aria-valuenow", "48");
    await expect(page.getByTestId("paid-callout")).toContainText("About 4 kWh a month");
    await shot(page, `energy-${theme}`);
    await page.getByTestId("paid-callout").getByRole("button", { name: "Add lamp" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });

  test(`a rich row shows its chip and figure, and its button opens the plan (${theme})`, async ({ page }) => {
    await go(page, "/app/p/lamps/lamps", "Lamps", theme);
    const row = page.getByRole("listitem").filter({ has: page.getByRole("button", { name: "Plan switch" }) }).first();
    await expect(row).toContainText("Power");
    await expect(row).toContainText("Bulb");
    await shot(page, `lamps-${theme}`);
    await row.getByRole("button", { name: "Plan switch" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
  });
}

test("on a phone nothing is wider than the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, heading] of [["energy", "Energy"], ["lamps", "Lamps"]]) {
    await go(page, `/app/p/lamps/${path}`, heading);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await shot(page, `${path}-phone`);
  }
});
