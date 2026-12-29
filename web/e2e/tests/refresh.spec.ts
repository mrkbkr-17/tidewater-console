import { expect, test } from "@playwright/test";
import { ready } from "./canals";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// The Refresh button beside a page's "As of" pill. The sample tool's Energy page, with a made-up Refresh.
// Screenshots go to E2E_SHOTS when it is set (look checks), never to Git by themselves.

const shots = process.env.E2E_SHOTS || "";

for (const [name, width, height] of [["1280", 1280, 800], ["390", 390, 844]] as const) {
  test(`Refresh, ${name} wide: beside the pill, held with a spinner, then the new time; a failure is one line`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "light" });
    let answer = () => {}, fail = false;
    await page.route(/\/api\/v1\/plugins\/lamps\/pages\/energy(\?|$)/, async (r) => {
      const again = r.request().url().includes("fresh=1");
      if (again && fail) return r.fulfill({ status: 502, json: { detail: "Lamps did not answer." } });
      if (again) await new Promise<void>((go) => { answer = go; });
      const body = await (await r.fetch()).json();
      body.head = { fresh: { text: again ? "As of 2026-12-24 05:58 UTC" : "As of 2026-12-24 05:24 UTC", tone: "ok" },
        refresh: { label: "Refresh", source: "/v1/pages/energy?fresh=1", reading: false } };
      await r.fulfill({ json: body });
    });
    await ready(page, "/p/lamps/energy");
    const button = page.getByTestId("refresh"), pill = page.getByTestId("fresh-pill");
    // A full time in a tool's words is drawn in the browser's own zone (UTC here), as the console's other times.
    await expect(pill).toHaveText("As of Dec 24 05:24");
    if (shots) await page.screenshot({ path: `${shots}/refresh-light-${name}.png` });
    await button.click();
    await expect(button).toHaveAttribute("aria-busy", "true");
    await expect(button.getByTestId("spinner")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/refresh-asking-light-${name}.png` });
    answer();
    await expect(pill).toHaveText("As of Dec 24 05:58");
    await expect(button).not.toHaveAttribute("aria-busy", "true");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    fail = true;
    await button.click();
    await expect(page.getByText(/^Refresh did not work\. This is still the earlier page\./)).toBeVisible();
    await expect(pill).toHaveText("As of Dec 24 05:58");
    if (shots) await page.screenshot({ path: `${shots}/refresh-failed-light-${name}.png` });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
