import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "./kit";

// The sample copy's AWS Glue, second part: Crawlers and jobs, a run that failed, Costs of runs and the settings page, as usual, empty and with
// something wrong. Screenshots go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const open = async (page: Page, path: string) => {
  await page.goto("/app" + path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
};
const look = async (page: Page, name: string, whole = true) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (whole) expect(await page.locator("main").innerText()).not.toMatch(TECHNICAL);
  if (whole) await page.evaluate(() => scrollTo(0, 0));
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: whole, animations: "disabled" });
};
const show = async (page: Page, what: string) => {
  const r = await page.request.get(`/api/v1/plugins/glue/pages/overview?shows=${what}`);
  expect(r.ok()).toBe(true);
};
const SETTINGS = "/settings/tools/glue";

test.describe.configure({ mode: "serial" });
for (const [size, width, height] of [["1280", 1280, 800], ["390", 390, 844]] as const) {
  test(`Glue's crawlers, costs and settings in the sample, ${size} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "light" });
    await open(page, "/p/glue/glue-work");
    await show(page, "normal");
    await page.reload();
    await expect(page.getByTestId("pager")).toContainText("Showing 1 to 10 of 35");
    await look(page, `normal-work-${size}`);
    await page.getByRole("button", { name: "Failed 3" }).click();
    await expect(page.getByTestId("pager")).toContainText("Showing 1 to 3 of 3");
    await page.getByRole("button", { name: "See why: loans-report" }).click();
    await expect(card(page).getByText("What went wrong")).toBeVisible();
    await look(page, `normal-why-${size}`, false);
    await card(page).getByRole("button", { name: "More about loans-report" }).click();
    await expect(card(page).getByText("Last 14 runs")).toBeVisible();
    await look(page, `normal-one-${size}`, false);

    // Pause and resume: each a plan and a yes.
    await open(page, "/p/glue/glue-work?q=garden-photos");
    for (const [label, yes] of [["Pause its schedule", "Pause it"], ["Resume its schedule", "Resume it"]]) {
      await page.getByRole("button", { name: "Open: garden-photos" }).click();
      await card(page).getByRole("button", { name: label }).click();
      await card(page).getByRole("button", { name: yes }).click();
      await expect(card(page).getByText(yes === "Pause it" ? "garden-photos is paused." : /^garden-photos .*\.$/)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.getByText(yes === "Pause it" ? "Paused" : "Every day at 01:00 UTC", { exact: true })).toBeVisible();
    }

    await open(page, "/p/glue/glue-costs");
    await expect(page.getByText("By crawler and job, this month")).toBeVisible();
    await look(page, `normal-costs-${size}`);
    await open(page, SETTINGS);
    await expect(page.getByText("Ends in 6666, and only this one")).toBeVisible();
    await look(page, `normal-settings-${size}`);
    await page.getByRole("button", { name: "Change: Monthly limit for runs" }).click();
    await page.getByLabel(/Limit in US dollars/).fill("nothing");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText(/Type an amount in dollars above 0/)).toBeVisible();
    await look(page, `normal-limit-${size}`, false);
    await page.getByLabel(/Limit in US dollars/).fill("250");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(card(page).getByText(/more than \$250\.00/)).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    for (const state of ["empty", "wrong"]) {
      await show(page, state);
      for (const tab of ["work", "costs"]) {
        await open(page, `/p/glue/glue-${tab}`);
        await expect(page.getByText(state === "empty" ? /^No (crawlers or jobs yet|runs this month)/ : /^(It is not clear whether|You are \$)/)).toBeVisible();
        await look(page, `${state}-${tab}-${size}`);
      }
      await open(page, SETTINGS);
      await expect(page.getByText(state === "empty" ? "AWS Glue is not turned on yet" : "Glue reads and changes nothing now")).toBeVisible();
      await look(page, `${state}-settings-${size}`);
    }
    await page.getByRole("button", { name: "Check again" }).click();
    await expect(page.getByText("Glue reads and changes nothing now")).toHaveCount(0);
  });
}

test("the same pages in the dark look", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("edw-theme", "dark"));
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, "/p/glue/glue-work");
  for (const state of ["normal", "wrong"]) {
    await show(page, state);
    for (const [name, path] of [["work", "/p/glue/glue-work"], ["costs", "/p/glue/glue-costs"], ["settings", SETTINGS]]) {
      await open(page, path);
      await expect(page.getByText(/^(As of|Connected|Wrong account)/).first()).toBeVisible();
      await look(page, `${state}-${name}-dark`);
    }
  }
  await show(page, "normal");
});
