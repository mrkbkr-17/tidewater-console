import { expect, test, type Page } from "@playwright/test";
import { card, open } from "./kit";

// Settings > Amazon EC2 on the sample's made-up tool, wide and on a phone: normal, empty and something is wrong.
// E2E_SHOTS=<folder> keeps a picture of each.
const shots = process.env.E2E_SHOTS || "";
const fits = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "nothing is wider than the screen").toBeLessThanOrEqual(0);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};

for (const width of [1280, 390]) {
  test(`the screen and its states at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const says: [string, string, RegExp][] = [
      ["settings", "/settings/tools/ec2", /Only reported until you switch it on/], ["settings-empty", "/settings/tools/ec2?example=empty", /is not turned on yet/],
      ["settings-wrong", "/settings/tools/ec2?example=wrong", /reads and changes nothing now/],
    ];
    for (const [name, path, words] of says) {
      await page.goto("/app" + path);
      await expect(page.getByText(words).first()).toBeVisible();
      await fits(page, `${name}-${width}`);
    }
  });
}

test("a switch is changed after a yes", async ({ page }) => {
  await open(page, "/settings/tools/ec2");
  await page.getByRole("button", { name: "Switch on: Remove loose disks and addresses" }).click();
  await card(page).getByRole("button", { name: "Switch on", exact: true }).click();
  await card(page).getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(page.getByRole("button", { name: "Switch off: Remove loose disks and addresses" })).toBeVisible();
});
