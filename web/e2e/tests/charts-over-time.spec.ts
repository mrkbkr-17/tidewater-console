import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "./kit";

// Charts over time and the Health KPI cards (contract section 4, "Health and charts over time"), drawn from the made-up Lamps tool's Energy tab: two rows of four KPI cards, the
// "Charts over time" card with eight charts, the range picker, one cursor across every chart, drag to zoom and back,
// grey bands and events. Light, dark and a phone; screenshots go to E2E_SHOTS when it is set (look checks), never Git.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

async function energy(page: Page, theme: "light" | "dark", tall = false) {
  await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
  // Tall enough that the whole charts card is in one screenshot.
  if (tall) await page.setViewportSize({ width: 1280, height: 2200 });
  await page.goto("/app/p/lamps/energy");
  await expect(page.getByRole("heading", { name: "Energy", level: 1 })).toBeVisible();
  await expect(page.getByTestId("kpis")).toHaveCount(2);
}

for (const theme of ["dark", "light"] as const) {
  test(`health cards open the charts over time: ranges, one cursor, zoom and back (${theme})`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await energy(page, theme, true);
    const main = page.getByRole("main");
    await expect(main.getByTestId("kpi")).toHaveCount(8);
    await expect(main.getByTestId("kpi-warn")).toHaveCount(3);
    await main.getByTestId("kpis").first().scrollIntoViewIfNeeded();
    await shot(page, `health-${theme}`);

    await main.getByRole("button", { name: "Charts over time ›" }).click();
    const view = card(page).getByTestId("charts-view");
    await expect(card(page)).toContainText("Lamps · all rooms · charts over time");
    await expect(view.getByTestId("metric-chart")).toHaveCount(8);
    await expect(view.getByRole("button", { name: "24h" })).toHaveAttribute("aria-pressed", "true");
    await expect(view.getByTestId("charts-window")).toContainText("→ now");
    // The jump in refused switches is marked on every chart and listed.
    await expect(view.getByTestId("charts-events")).toContainText("Refused switches jumped to 6% for 20 minutes");
    await expect(view.getByTestId("metric-chart").nth(1).getByTestId("metric-warn")).toHaveCount(1);
    await expect(view.getByTestId("metric-chart").first().getByTestId("metric-event").first()).toBeAttached();
    await expect(view.locator("[data-why=off]").first()).toBeAttached();   // the hub offline
    for (const chart of await view.getByTestId("metric-stats").all()) await expect(chart).not.toContainText("—");

    // One cursor across every chart.
    const svg = view.getByTestId("metric-svg").nth(1);
    const box = (await svg.boundingBox())!;
    await svg.hover({ position: { x: box.width * 0.55, y: box.height / 2 } });
    await expect(view.getByTestId("metric-cursor")).toHaveCount(8);
    await shot(page, `charts-24h-${theme}`);

    // 90 days: averages, not recorded yet before switch numbers were on, daily events counted not listed.
    await view.getByRole("button", { name: "90d" }).click();
    await expect(view.getByRole("button", { name: "90d" })).toHaveAttribute("aria-pressed", "true");
    await expect(view.getByTestId("charts-events")).toContainText("daily ones shown on 24 hours or less");
    await expect(view.locator("[data-why=since]").first()).toBeAttached();
    const first = view.getByTestId("metric-svg").first();
    const fb = (await first.boundingBox())!;
    await first.hover({ position: { x: fb.width * 0.15, y: fb.height / 2 } });
    await expect(view.getByTestId("metric-cursor-value").first()).toHaveText("not recorded yet");
    await shot(page, `charts-90d-${theme}`);

    // Drag across a chart: every chart zooms into that window; Reset zoom goes back.
    await view.getByRole("button", { name: "24h" }).click();
    await expect(view.getByRole("button", { name: "24h" })).toHaveAttribute("aria-pressed", "true");
    const b2 = (await view.getByTestId("metric-svg").first().boundingBox())!;
    await page.mouse.move(b2.x + b2.width * 0.3, b2.y + b2.height / 2);
    await page.mouse.down();
    await page.mouse.move(b2.x + b2.width * 0.5, b2.y + b2.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(view.getByRole("button", { name: "Reset zoom" })).toBeVisible();
    await expect(view.getByTestId("charts-custom")).toHaveClass(/bg-accent/);
    await expect(view.getByTestId("charts-window")).not.toContainText("→ now");
    await expect(view.getByRole("status")).toHaveCount(0);   // the zoomed window was read
    await shot(page, `charts-zoom-${theme}`);
    await view.getByRole("button", { name: "Reset zoom" }).click();
    await expect(view.getByTestId("charts-window")).toContainText("→ now");

    await expect(card(page)).not.toContainText(TECHNICAL);
    await card(page).getByRole("button", { name: "Close" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test("a tapped health card opens the charts at its own chart", async ({ page }) => {
  await energy(page, "dark");
  await page.getByRole("button", { name: /^Running hot: 6\.2 %\. Charts over time/ }).click();
  const chart = card(page).locator("[data-metric=hot]");
  await expect(chart).toHaveClass(/border-accent/);
  await expect(chart).toBeInViewport();
});

test("on a phone the health cards and the charts fit the screen; a tap moves the cursor", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("edw-theme", "dark"));
  await page.goto("/app/p/lamps/energy");
  await expect(page.getByTestId("kpis")).toHaveCount(2);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(wide).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Charts over time ›" }).click();
  const view = card(page).getByTestId("charts-view");
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  const sheet = (await card(page).boundingBox())!;
  expect(sheet.width).toBeLessThanOrEqual(390);
  const svg = view.getByTestId("metric-svg").first();
  const b = (await svg.boundingBox())!;
  expect(b.x + b.width).toBeLessThanOrEqual(390);
  await page.mouse.click(b.x + b.width * 0.7, b.y + b.height / 2);
  await expect(view.getByTestId("metric-cursor")).toHaveCount(8);
  await shot(page, "charts-phone-dark");
});
