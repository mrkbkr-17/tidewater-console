import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "./kit";

// The S3 Overview layout D board kinds (contract section 4, "Dashboard board"), drawn from the made-up
// Lamps tool's Energy page: four tiles that open pop-up cards, a cost trend with a forecast, money tips with plan
// buttons, traffic bars, recent activity and a history with switches. Light, dark and a phone; screenshots go to
// E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
const tile = (page: Page, label: string) => page.getByRole("button", { name: new RegExp(`^${label}:`) });

async function energy(page: Page, theme: "light" | "dark") {
  await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
  await page.goto("/app/p/lamps/energy");
  await expect(page.getByRole("heading", { name: "Energy", level: 1 })).toBeVisible();
  await expect(page.getByTestId("board")).toBeVisible();
}

for (const theme of ["dark", "light"] as const) {
  test(`layout D draws every kind and opens each tile's pop-up card (${theme})`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await energy(page, theme);
    const main = page.getByRole("main");
    await expect(page.getByTestId("tile")).toHaveCount(4);
    await expect(tile(page, "Month forecast")).toContainText("$29");
    await expect(tile(page, "Lamp hours")).toContainText("+16.6%");
    await expect(main.getByTestId("trend-forecast")).toBeVisible();
    await expect(main.getByTestId("hero-forecast-end")).toHaveText("$29 by Dec 31");
    await expect(main.getByRole("button", { name: "Plan it" })).toHaveCount(2);
    await expect(main.getByTestId("event")).toHaveCount(3);
    await expect(main.getByText("yesterday 21:00")).toBeVisible();
    await shot(page, `energy-${theme}-desktop`);

    // History: the switches redraw in place.
    const hist = main.getByRole("region", { name: "History" }).or(main.locator("[aria-label=History]")).first();
    await expect(hist).toContainText("reaches 2 MWh at this pace");
    await hist.getByRole("button", { name: "Cost" }).click();
    await expect(hist).toContainText("budget a month");
    await hist.getByRole("button", { name: "90d" }).click();
    await expect(hist.getByTestId("bars-columns").getByRole("listitem")).toHaveCount(3);

    for (const [label, words, name] of [
      ["Month forecast", "Where the money goes", "cost"], ["Lamp hours", "Growth by room", "grow"],
      ["Forgotten", "forgotten after 90 days", "forgot"], ["Safety", "What lowers the score", "safety"],
    ] as const) {
      await tile(page, label).click();
      await expect(card(page)).toContainText(words);
      await expect(card(page)).not.toContainText(TECHNICAL);
      await shot(page, `pop-${name}-${theme}`);
      await card(page).getByRole("button", { name: "Close" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    }
    expect(errors).toEqual([]);
    await expect(main).not.toContainText(TECHNICAL);
  });
}

test("a tile's plan button closes the pop-up and opens the plan card", async ({ page }) => {
  await energy(page, "dark");
  await tile(page, "Forgotten").click();
  await card(page).getByRole("button", { name: "Plan it" }).click();
  await expect(card(page)).toContainText("Switch the study lamp off");
  await card(page).getByRole("button", { name: /Cancel|Close/ }).first().click();
});

test("the header's check pill starts its repair plan", async ({ page }) => {
  await energy(page, "dark");
  await page.getByTestId("check-pill").click();
  await expect(card(page)).toContainText("Switch the hall lamp on");
  await card(page).getByRole("button", { name: /Cancel|Close/ }).first().click();
});

test("on a phone layout D stacks into one column with nothing wider than the screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await energy(page, "dark");
  const widths = await page.getByTestId("tile").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)));
  expect(widths.every((w) => w > 300)).toBe(true);
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(over).toBeLessThanOrEqual(0);
  await shot(page, "energy-dark-phone");
  await tile(page, "Forgotten").click();
  const pop = card(page);
  await expect(pop).toContainText("forgotten after 90 days");
  const spill = await pop.evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(spill).toBeLessThanOrEqual(1);
  await shot(page, "pop-forgot-dark-phone");
});
