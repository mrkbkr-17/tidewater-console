import { expect, test, type Page } from "@playwright/test";
import { open } from "./kit";

// The sample tool's made-up fan: a question with cards in every state, and work that shows how it goes, on a computer and a phone.

const DIR = process.env.E2E_SHOTS;
const card = (page: Page) => page.getByTestId("sheet").last();
async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  const box = (await card(page).boundingBox())!, width = page.viewportSize()!.width;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(await card(page).evaluate((el) => [el, ...el.querySelectorAll("*")].every((x) => x.scrollWidth <= x.clientWidth + 1 || getComputedStyle(x).overflowX === "visible" || x.matches(".sr-only, .truncate")))).toBe(true);
  if (DIR) await page.screenshot({ path: `${DIR}/${name}-${width}.png` });
}
// The menu is folded away on a phone, so the page is opened wide first.
const list = async (page: Page, width: number) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await open(page, "/p/lamps/fans?open=cellar-fan");
  await page.setViewportSize({ width, height: 900 });
  await page.getByRole("button", { name: "Pause by itself, to try" }).click();
};

for (const width of [1280, 390]) {
  test(`every state of the question at ${width}, and its second step`, async ({ page }) => {
    for (const [n, state] of ["idle", "busy", "on", "paused", "wrong", "look"].entries()) {
      await list(page, width);
      await card(page).getByRole("button", { name: "Open", exact: true }).nth(n).click();
      await expect(card(page).getByRole("radio").first()).toBeVisible();
      await expect(card(page).getByRole("button", { name: "Continue" })).toHaveCount(state === "look" ? 0 : 1);
      await shot(page, `pause-${state}`);
      if (state !== "idle") continue;
      await card(page).getByRole("button", { name: "Continue" }).click();
      await expect(card(page).getByRole("region", { name: "What will happen" })).toBeVisible();
      await shot(page, "pause-step-two");
      await card(page).getByRole("button", { name: "Turn on and pause now" }).click();
      await expect(card(page).getByText("After 1 hour without work.")).toBeVisible();
      await shot(page, "pause-done");
    }
  });

  test(`start, clean and pause again at ${width}: it moves by itself, and every end`, async ({ page }) => {
    await list(page, width);
    await card(page).getByRole("button", { name: "Clean them" }).click();
    await expect(card(page).getByRole("radio").first()).toBeVisible();
    await shot(page, "clean-question");
    await card(page).getByRole("button", { name: "Continue" }).click();
    await card(page).getByRole("button", { name: "Start, clean and pause again" }).click();
    await expect(card(page).getByRole("list", { name: "Steps" }).getByRole("listitem")).toHaveCount(4);
    await expect(card(page).getByText("Now, 2 of 4 done")).toBeVisible({ timeout: 15_000 });
    await shot(page, "clean-working");
    await expect(card(page).getByText("Done. big-fan is paused again.")).toBeVisible({ timeout: 25_000 });
    await shot(page, "clean-done");
    for (const [name, label] of [["inuse", "Somebody started using it"], ["failed", "One blade could not be cleaned"], ["stuck", "It could not be paused"], ["none", "Nothing is being cleaned"]]) {
      await list(page, width);
      await page.getByRole("button", { name: label }).click();
      await expect(card(page).getByTestId("page-note")).toBeVisible();
      await shot(page, `clean-${name}`);
    }
  });
}
