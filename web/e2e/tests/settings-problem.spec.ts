import { expect, test } from "@playwright/test";
import { open } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// A damaged settings file: its line is on the page, whole, on a computer and a phone.
const LINE = "Settings file /etc/example/a-rather-long-folder-name/that-goes-on/settings.toml: port must be a number. "
  + "The console runs on its last good settings until the file is put right and the console restarted.";
const shots = process.env.E2E_SHOTS || "";   // look checks, never Git

test("the line about a damaged settings file is shown whole, on a phone too", async ({ page }) => {
  await page.route("**/api/v1/me", async (route) => {
    const r = await route.fetch();
    await route.fulfill({ response: r, json: { ...await r.json(), settings_problem: LINE } });
  });
  await open(page);
  await expect(page.getByTestId("settings-problem")).toHaveText(LINE);
  if (shots) await page.screenshot({ path: `${shots}/settings-problem.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByTestId("settings-problem")).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (shots) await page.screenshot({ path: `${shots}/settings-problem-phone.png` });
});
