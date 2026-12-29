import { expect, test, type Page } from "@playwright/test";
import { faults, withCanals } from "./canals";
import { card, menu, open } from "./kit";

// Display mode (contract section 4, "Display mode"): a work-queue page full screen on a
// tablet, with a big clock and no menu, in every look. Screenshots go to E2E_SHOTS when it is set, never to Git.

const shots = process.env.E2E_SHOTS || "";
const at = "/app/p/canals/queue?display=1";
withCanals();

async function bare(page: Page) {
  await expect(page.getByTestId("display-page")).toBeVisible();
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Search or jump to/ })).toHaveCount(0);
  await page.waitForLoadState("networkidle");
}

for (const [size, width, height] of [["tablet", 1280, 800], ["upright tablet", 800, 1280], ["small tablet", 1024, 768], ["phone", 390, 844]] as const) {
  for (const theme of ["light", "dark"]) {
    test("fits the screen (" + size + ", " + theme + ")", async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
      await page.goto(at);
      await bare(page);
      expect(await faults(page)).toEqual([]);
      const time = await page.locator(".display-time").evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      expect(time).toBeGreaterThanOrEqual(72);
      // Two halves side by side on a tablet, one column on a phone.
      const columns = await page.getByTestId("queue-parts").evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(" ").length);
      expect(columns).toBe(width >= 768 ? 2 : 1);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      if (shots) await page.screenshot({ path: shots + "/display-" + width + "-" + theme + ".png" });
    });
  }
}

test("no Open as tablet button; the address opens it, a question's card over it, then Leave", async ({ page }) => {
  await open(page, "/p/canals/queue");
  await expect(page.getByTestId("queue-parts")).toBeVisible();
  await expect(page.getByRole("button", { name: /as tablet/i })).toHaveCount(0);
  await page.goto(at);
  await bare(page);
  await page.getByRole("button", { name: /Questions from the keeper: open/ }).click();
  await expect(card(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await page.getByRole("button", { name: "Leave tablet view" }).press("Enter");
  await expect(menu(page)).toBeVisible();
  await expect(page).not.toHaveURL(/display/);
  await expect(page.getByRole("button", { name: /as tablet/i })).toHaveCount(0);
});

test("the clock keeps time and the page is read again every 30 seconds", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-19T09:05:10Z") });
  let reads = 0;
  page.on("request", (r) => { if (r.url().endsWith("/plugins/canals/pages/queue")) reads++; });
  await page.goto(at);
  await bare(page);
  const before = await page.locator(".display-time").innerText();
  const first = reads;
  await page.clock.runFor(31_000);
  await expect.poll(() => reads).toBe(first + 1);
  await page.clock.runFor(30_000);
  await expect(page.locator(".display-time")).not.toHaveText(before);
});
