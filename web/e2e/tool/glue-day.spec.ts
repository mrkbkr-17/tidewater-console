import { expect, test } from "@playwright/test";

// The real Glue's own sample beside this console (scripts/tool-look.sh; start it with `tw-glue serve --sample day --open`): the day's runs as a timeline.
const shots = process.env.TOOL_SHOTS || "";

for (const width of [1280, 375]) {
  test(`the day's runs at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage: true });
    };
    await page.goto("/app/p/glue/glue-work?part=work/runs");
    const day = page.getByTestId("day-timeline");
    await expect(day.getByTestId("day-bar").first()).toBeVisible();
    await expect(page.getByText("Tomorrow on the timeline")).toHaveCount(0);
    await shot("day");
    await day.getByRole("button", { name: /^Steps of/ }).first().click();
    await day.getByRole("button", { name: "6 hours" }).click();
    await shot("six-hours");
    // Back to the early morning, where the chain that failed ran.
    for (let i = 0; i < 4; i++) { const back = day.getByRole("button", { name: "Back in time" }); if (await back.isEnabled()) await back.click(); }
    if (shots) await day.screenshot({ path: `${shots}/morning-${width}.png` });
    await day.getByRole("button", { name: "2 hours" }).click();
    await shot("two-hours");
    await day.getByRole("button", { name: /^All/ }).click();
    await expect(day.getByText(/Showing 1 to 12 of/)).toBeVisible();
    await day.getByRole("button", { name: "Next" }).click();
    await expect(day.getByText(/Showing 13 to 24 of/)).toBeVisible();
    await day.getByRole("button", { name: "Tomorrow" }).click();
    await expect(day.getByText("Tomorrow's runs")).toBeVisible();
    await page.reload();
    await expect(day.getByText("Tomorrow's runs")).toBeVisible();
    await shot("tomorrow");
    await day.getByRole("button", { name: "Today" }).click();
    await day.getByRole("button", { name: /^See both/ }).first().click();
    await expect(page.getByRole("dialog").getByTestId("day-bar").first()).toBeVisible();
    await page.waitForTimeout(400);
    if (shots) await page.screenshot({ path: `${shots}/clash-${width}.png` });
    expect(errors).toEqual([]);
  });
}
