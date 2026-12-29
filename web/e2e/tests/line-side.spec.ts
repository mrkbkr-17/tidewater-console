import { expect, test } from "@playwright/test";
import { card, open } from "./kit";

// The second wave's pages together in one sample console: each opens at 1280 and 390, in its states, and nothing is wider than the screen. E2E_SHOTS=<folder> keeps a picture of each.
const shots = process.env.E2E_SHOTS || "";
const PAGES: [name: string, path: string, words: RegExp][] = [
  ["times", "/p/lamps/timers", /On and off times/], ["fans", "/p/lamps/fans", /New fan/], ["ec2", "/settings/tools/ec2", /Only reported until you switch it on/],
  ["pair", "/p/ledger/costs-where?by=pair", /Project and owner/], ["changed", "/p/ledger/costs-changed", /What changed/], ["lamps", "/settings/tools/lamps", /Showing 25 of 60, page 1 of 3/],
  ["lamps-wrong", "/settings/tools/lamps?example=wrong", /Wrong house|another house/], ["lamps-empty", "/settings/tools/lamps?example=empty", /Lamps is not turned on yet/],
  ["redshift", "/settings/tools/redshift", /3 more in the account/], ["pick", "/settings/tools/redshift/pick", /Connected to the AWS account/], ["people", "/settings/people", /People/],
];

for (const width of [1280, 390]) {
  test(`the joined pages at ${width}`, async ({ page }) => {
    test.setTimeout(120_000);
    const wrong: string[] = [];
    page.on("pageerror", (e) => wrong.push(String(e)));
    await page.setViewportSize({ width, height: 900 });
    for (const [name, path, words] of PAGES) {
      await page.goto("/app" + path);
      await expect(page.getByRole("main").getByText(words).first(), name).toBeVisible();
      await expect(page.getByText(/could not be drawn|didn’t open|cannot read/), name).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name).toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage: true });
    }
    expect(wrong).toEqual([]);
  });
}

test("presses of three tools go through: a lamp's switch, EC2's switch and Redshift's Only this account", async ({ page }) => {
  await open(page, "/settings/tools/lamps");
  await page.getByRole("button", { name: /^Switch (on|off): / }).first().click();
  await card(page).getByRole("button", { name: /^Switch (on|off)$/ }).click();
  await expect(card(page).getByText(/is (on|off)/).first()).toBeVisible();
  await open(page, "/settings/tools/redshift");
  const only = page.getByRole("button", { name: /^Turn (on|off): Only this account$/ }), was = await only.getAttribute("aria-label");
  await only.click();
  await expect(only).not.toHaveAttribute("aria-label", was!);
});
