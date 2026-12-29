import { expect, test } from "@playwright/test";
import { card } from "./kit";

// A tool that makes no plan before the name is typed: the card has the box with the tool's sentence, then the plan.
// The sample's stopped fan shows it. Nothing is removed. Screenshots go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test(`Remove on a stopped fan asks for its name, then shows the plan, ${width} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/app/p/lamps/fans?open=old-fan");
    await expect(page.getByRole("heading", { name: "old-fan" }).first()).toBeVisible();
    const remove = page.getByRole("button", { name: "Remove", exact: true }).or(page.getByRole("menuitem", { name: "Remove", exact: true }));
    if (!await remove.first().isVisible()) await page.getByRole("button", { name: /^(More|Actions)/ }).first().click();
    await remove.first().click();
    const box = card(page).getByLabel("Type the name to confirm");
    await expect(box).toBeFocused();
    await expect(box).toHaveValue("");
    await expect(card(page).getByText("Type the fan's name to remove it (old-fan).")).toHaveCount(1);
    await expect(card(page).getByRole("button", { name: "Show the plan" })).toBeDisabled();
    if (shots) await page.screenshot({ path: `${shots}/name-${width}.png`, animations: "disabled" });
    await box.fill("old-fan");
    await card(page).getByRole("button", { name: "Show the plan" }).click();
    await expect(card(page).getByLabel("Type old-fan to confirm")).toHaveValue("");
    await expect(card(page).getByRole("button", { name: "Make these changes" })).toBeDisabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    if (shots) await page.screenshot({ path: `${shots}/plan-${width}.png`, animations: "disabled" });
    await card(page).getByRole("button", { name: "Cancel" }).click();
  });
}
