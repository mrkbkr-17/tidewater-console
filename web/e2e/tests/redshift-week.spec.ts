import { expect, test, type Page } from "@playwright/test";
import { card, open } from "./kit";

// Redshift > Queries > the busy and empty hours of a usual week, hour by hour, and Pick pause times, on the sample's made-up tool, wide and on a phone,
// in every state. E2E_SHOTS=<folder> keeps a picture of each.
const shots = process.env.E2E_SHOTS || "";
const fits = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "nothing is wider than the screen").toBeLessThanOrEqual(0);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};
const P = "/p/redshift/redshift-activity", L = P + "/week/hours";
const hour = (page: Page, name: RegExp) => page.getByRole("group", { name: /hours of a week/ }).getByRole("button", { name });

for (const width of [1280, 375]) {
  test(`the week, the list and their states at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const says: [string, string, RegExp][] = [
      ["week", P, /Busy on workdays, empty at night/], ["week-serverless", P + "?example=serverless", /Most work is on Tuesday/], ["week-empty", P + "?example=empty", /No week to show yet/],
      ["week-wrong", P + "?example=wrong", /Not known until Tidewater can see/], ["hours", L, /Showing 1 to 10 of 2,208 hours/], ["hours-none", L + "?search=zzz", /Nothing matches/],
      ["hours-empty", L + "?example=empty", /No hours yet/], ["hours-wrong", L + "?example=wrong", /can’t see everyone’s queries/],
    ];
    for (const [name, path, words] of says) {
      await page.goto("/app" + path);
      await expect(page.getByText(words).first()).toBeVisible();
      await fits(page, `${name}-${width}`);
    }
  });

  test(`the keyboard goes the way it points at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/app" + P);
    const start = hour(page, /^Monday, 09:00/);
    await start.focus();
    const place = async () => (await page.locator(":focus").boundingBox())!;
    const from = await place();
    await page.keyboard.press("ArrowRight");
    const right = await place();
    expect(right.x).toBeGreaterThan(from.x);
    expect(Math.abs(right.y - from.y)).toBeLessThan(2);
    await page.keyboard.press("ArrowDown");
    const down = await place();
    expect(down.y).toBeGreaterThan(right.y);
    expect(Math.abs(down.x - right.x)).toBeLessThan(2);
    await expect(page.getByTestId("week-told")).toContainText(/Tuesday, 10:00/);
    await page.keyboard.press("Enter");
    await expect(card(page).getByRole("table")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/hour-${width}.png` });
    await page.keyboard.press("Escape");
    await expect(hour(page, /^Tuesday, 10:00/)).toBeFocused();
    // One Tab stop: the next one is past the grid.
    await page.keyboard.press("Tab");
    await expect(page.getByRole("link", { name: "See every hour of the last 92 days" })).toBeFocused();
  });

  test(`both pause times lead on, and nothing is changed by picking at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/app" + P);
    await page.getByRole("button", { name: /^Pick pause times/ }).click();
    if (shots) await page.screenshot({ path: `${shots}/pick-${width}.png` });
    await card(page).getByRole("radio", { name: /at any hour/ }).check();
    await card(page).getByRole("button", { name: "Continue" }).click();
    await expect(card(page).getByText("Pause it by itself from now on")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: /^Pick pause times/ }).click();
    await card(page).getByRole("button", { name: "Continue" }).click();
    await expect(card(page).getByText("Filled in from your pick. Nothing is saved until you press Save.")).toBeVisible();
    await expect(card(page).getByLabel(/Never-pause hours/)).toHaveValue("19-03");
    if (shots) await page.screenshot({ path: `${shots}/filled-${width}.png` });
    await card(page).getByRole("button", { name: "Cancel" }).click();
    await page.reload();
    await expect(page.getByRole("button", { name: "Edit Auto-pause" })).toBeVisible();
    await expect(card(page)).toHaveCount(0);
  });
}

test("an hour leads to its rows in the list", async ({ page }) => {
  await open(page, P);
  await hour(page, /^Monday, 09:00/).click();
  await card(page).getByRole("link", { name: "See this hour in the list" }).click();
  await expect(page.getByRole("searchbox")).toHaveValue("Monday 09:00");
  await expect(page.getByText(/Showing 1 to 10 of 1\d hours/)).toBeVisible();
  await page.getByRole("button", { name: /^Details/ }).first().click();
  await expect(card(page).getByText("Cost of the hour")).toBeVisible();
});
