import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "./kit";

// The month report in sample mode, as the console itself sends it: Costs (that tool's own answer) and Lamps, Energy (the console's shape).

async function look(page: Page, name: string, width: number) {
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${width}.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(true);
  expect(await card(page).evaluate((e) => e.scrollWidth <= e.clientWidth + 1), name).toBe(true);
  expect(await card(page).innerText(), name).not.toMatch(TECHNICAL);
}

for (const width of [1280, 390]) {
  test(`a month of Ledger, one so far, and one without figures, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.goto("/app/p/ledger/costs-overview");
    await page.getByTestId("month-report").scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/card-${width}.png` });
    await page.getByRole("button", { name: "Open the report" }).click();
    await expect(card(page)).toContainText("$20.94 more than in October ($547.80).");
    await look(page, "costs-november", width);
    const file = page.waitForEvent("download");
    await card(page).getByRole("button", { name: "Download as CSV" }).click();
    expect((await file).suggestedFilename()).toBe("ledger-2026-11.csv");
    await card(page).getByRole("button", { name: "Next" }).click();
    await expect(card(page)).toContainText("$62.10 more than on the same days of November ($412.00).");
    await card(page).getByRole("combobox", { name: "Month" }).selectOption({ label: "August 2026" });
    await expect(card(page)).toContainText("Ledger has no figures for August yet");
    await look(page, "costs-no-figures", width);
    await card(page).getByRole("button", { name: "Read again" }).click();
    await expect(card(page)).not.toContainText("Month report");
  });

  test(`a month of Lamps with a long list, days, a missing part and a failed read, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.goto("/app/p/lamps/energy");
    await page.getByRole("button", { name: "Open the report" }).click();
    await card(page).getByRole("button", { name: "By lamp" }).click();
    await expect(card(page)).toContainText("Page 1 of 50, 1,240 rows");
    await card(page).getByRole("button", { name: "By day" }).click();
    await look(page, "lamps-days", width);
    await card(page).getByRole("button", { name: "Previous" }).click();
    await expect(card(page)).toContainText("A part is missing");
    await card(page).getByRole("button", { name: "By room" }).click();
    await look(page, "lamps-part-missing", width);
    if (width === 1280) {   // the sample fails once after a start
      await card(page).getByRole("combobox", { name: "Month" }).selectOption({ label: "August 2026" });
      await expect(card(page)).toContainText("The report could not be read");
      await look(page, "lamps-not-read", width);
      await card(page).getByRole("button", { name: "Try again" }).click();
    } else await card(page).getByRole("combobox", { name: "Month" }).selectOption({ label: "September 2026" });
    await expect(card(page)).toContainText("No lamp was on in");
  });
}
