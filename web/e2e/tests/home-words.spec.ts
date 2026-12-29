import { expect, test } from "@playwright/test";
import { open } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Home, a tool's big number when it is a word: "Running" broke into "Runnin" and "g" on a phone. In a tool's
// card a usual state stays whole at every width, also for a tool that asked to lead Home. Made-up answers in place of the sample tool's Overview.

const WORDS = ["Running", "Available", "Suspended", "1,234,567"];
const WIDTHS = [320, 360, 390, 414, 640, 768, 1024, 1280, 1536];

for (const lead of [true, false]) {
  test(`a state as the big number is never broken inside the word (${lead ? "a tool that asked to lead" : "a tool's card"})`, async ({ page }) => {
    test.setTimeout(90_000);
    let word = "";
    await page.route("**/api/v1/plugins/lamps/pages/overview*", (r) => r.fulfill({ json: { contract: "v1", kind: "summary", title: "Lamps",
      hero: { label: "State", value: word, line: "The made-up warehouse is running.", tiles: [{ label: "Hours this month", value: 112 }, { label: "Spend so far", value: 85.14, unit: "USD" }] } } }));
    await page.route((u) => u.pathname === "/api/v1/plugins", async (r) => {
      const res = await r.fetch(), doc = await res.json();
      doc.plugins = doc.plugins.filter((p: { id: string }) => p.id === "lamps").map((p: object) => ({ ...p, home: lead ? { lead: "lamps-overview" } : {} }));
      await r.fulfill({ response: res, json: doc });
    });
    const broken: string[] = [];
    for (word of WORDS) {
      await page.setViewportSize({ width: 1280, height: 900 });
      await open(page);
      const big = page.locator(".hero-num").filter({ hasText: word });
      await expect(big).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      for (const width of WIDTHS) {
        await page.setViewportSize({ width, height: 900 });
        await page.waitForTimeout(100);
        const lines = await big.evaluate((el) => { const r = document.createRange(); r.selectNodeContents(el.firstChild!); return r.getClientRects().length; });
        if (lines > 1) broken.push(`${word} at ${width}`);
        if (process.env.E2E_SHOTS && lead && word === "Running" && width === 390) { await big.scrollIntoViewIfNeeded(); await page.screenshot({ path: `${process.env.E2E_SHOTS}/home-running-390.png` }); }
      }
    }
    expect(broken).toEqual([]);
  });
}
