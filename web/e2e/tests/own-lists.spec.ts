import { expect, test } from "@playwright/test";
import { open } from "./kit";

// The sample's list on a card of its own under Energy, with its button: as usual, empty, with a part not read; and a list whose file goes by days.

for (const width of [1280, 390]) test(`a list on a card of its own, at ${width}`, async ({ page }) => {
  const shot = async (name: string) => { if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${name}-${width}.png` }); };
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await open(page, "/p/lamps/energy");
  await page.setViewportSize({ width, height: 900 });
  const card = page.getByTestId("own-list");
  await expect(card.getByText("All 37 hidden costs")).toBeVisible();
  await card.scrollIntoViewIfNeeded();
  await card.evaluate((e) => e.scrollIntoView({ block: "start" }));
  await shot("normal");
  await fits();
  const saved = page.waitForEvent("download");
  await card.getByRole("button", { name: "Download as CSV" }).click();
  expect((await saved).suggestedFilename()).toBe("lamp-hidden-costs-2026-12-24.csv");
  await card.getByRole("button", { name: "Next" }).click();
  await expect(card.getByText("26 to 37 of 37")).toBeVisible();

  await card.getByRole("button", { name: "When it is empty" }).click();
  const pop = page.getByRole("dialog");
  await expect(pop.getByRole("button", { name: "Download as CSV" })).toBeDisabled();
  await shot("empty");
  await page.keyboard.press("Escape");

  await card.getByRole("button", { name: "When a part could not be read" }).click();
  await expect(pop.getByText("All 30 hidden costs")).toBeVisible();
  await shot("wrong");
  await pop.getByRole("button", { name: "Download as CSV" }).click();
  await expect(page.getByText("A part is missing")).toBeVisible();
  await shot("wrong-ready");
  await page.getByRole("dialog").last().getByRole("button", { name: "Close" }).last().click();
  await page.keyboard.press("Escape");

  await card.getByRole("button", { name: "Who touched a lamp" }).click();
  await expect(pop.getByText("All 77 changes of the last 24 hours")).toBeVisible();
  await pop.getByRole("combobox", { name: "Day" }).selectOption("168");
  await expect(pop.getByText("All 611 changes of the last 7 days")).toBeVisible();
  await shot("days");
  await pop.getByRole("button", { name: /^Need a look/ }).click();
  await expect(pop.getByText(/^Only the 2\d changes you filtered$/)).toBeVisible();
  await fits();
});
