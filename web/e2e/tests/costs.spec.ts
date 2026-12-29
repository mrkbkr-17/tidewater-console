import { expect, test, type Page } from "@playwright/test";
import { COSTS_TOOL, costsAnswer, dailyPlan, type State } from "../../src/test/costs-answer";
import { card, open, TECHNICAL } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// The Costs pages (contract costs-1) in every state, on a computer and on a phone, with a made-up tool's answers.

async function plugIn(page: Page, state: State = "overview") {
  await page.clock.setFixedTime(new Date("2026-12-24T15:00:00Z"));
  await page.route("**/api/v1/plugins", async (r) => {
    const answer = await r.fetch(), list = await answer.json();
    const tool = (id: string, name: string) => ({ ...COSTS_TOOL, id, name, section: { label: name, group: "AWS" }, tabs: [{ key: "list", label: "List", kind: "list", source: "/v1/pages/list" }] });
    await r.fulfill({ response: answer, json: { ...list, plugins: [...list.plugins.filter((p: { id: string }) => p.id !== "ledger"), tool("s3", "Amazon S3"), tool("ec2", "Amazon EC2"), tool("redshift", "Amazon Redshift"), COSTS_TOOL] } });
  });
  await page.route("**/api/v1/plugins/ledger/pages/**", (r) => {
    const json = costsAnswer(r.request().url().split("/pages/")[1], state);
    return json ? r.fulfill({ json }) : r.fulfill({ status: 404, json: { message: "No such page." } });
  });
}
const LOW = { error: "Costs: it could not use what was sent", fields: { limit: "The monthly limit is too low for a reading. Raise it in Settings." } };
const SHOWS: [name: string, state: State, path: string, press?: string | RegExp, choose?: RegExp | "low"][] = [
  ["overview", "overview", "overview"], ["where-it-goes", "overview", "where"], ["where-by-tool", "overview", "where?by=tool"], ["one-project", "overview", "where", "reports"],
  ["not-in-use", "overview", "idle"], ["tags-off", "tags-off", "overview"], ["tags-off-where", "tags-off", "where"], ["tags-off-project", "tags-off", "where?by=project"], ["tags-how", "tags-off", "where?steps=tags"],
  ["optimizer-how", "overview", "overview?steps=optimizer"], ["explorer-how", "new", "overview?steps=explorer"],
  ["first-day", "new", "overview"], ["refused", "refused", "overview"], ["refused-how", "refused", "overview?steps=linked"], ["all-tidy", "calm", "overview"], ["all-tidy-not-in-use", "calm", "idle"],
  ["never-read", "never", "overview"], ["limit-reached", "limit", "overview"], ["stopped", "stopped", "overview"], ["no-yes", "no-yes", "overview"], ["no-yes-how", "no-yes", "overview", "How it works"], ["only-looks-settings", "reader", "overview", "Settings"],
  ["ask-day", "no-yes", "overview", "Choose how often"], ["ask-week", "no-yes", "overview", "Choose how often", /Once a week/], ["ask-hand", "no-yes", "overview", "Choose how often", /Only when I press/],
  ["ask-low", "no-yes", "overview", "Choose how often", "low"], ["ask-changed-box", "changed", "overview"], ["ask-changed", "changed", "overview", "See the price"], ["ask-never", "never-no-yes", "overview"],
  ["no-yes-reader", "reader-no-yes", "overview"], ["no-yes-reader-settings", "reader-no-yes", "overview", "Settings"],
  ["settings", "overview", "overview", "Settings"], ["how-it-works", "overview", "overview", "How it works"], ["read-again", "overview", "overview", "Read again"],
  ["month", "overview", "overview", /^Likely this month/], ["change", "overview", "overview", /^So far/], ["untagged", "overview", "overview", /^No project tag.*See what/],
];

for (const width of [1280, 390]) {
  test(`Costs at ${width} px: every state draws, nothing is wider than the screen`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    let last: State | null = null;
    for (const [name, state, path, press, choose] of SHOWS) {
      if (state !== last) { await page.unrouteAll(); await plugIn(page, state); last = state; }
      await page.unroute("**/api/v1/plugins/ledger/plan");
      await page.route("**/api/v1/plugins/ledger/plan", (r) => r.fulfill(choose === "low" ? { status: 422, json: LOW } : { json: dailyPlan(r.request().postDataJSON().read) }));
      await page.goto(`/app/p/ledger/costs-${path}`);
      const costs = page.getByTestId(path.includes("steps=") ? "costs-steps" : "costs");
      await expect(costs.getByRole("heading", { level: 1 })).toBeVisible();
      if (path.includes("steps=")) await expect(costs.getByRole("listitem").first()).toBeVisible();
      if (press) {
        await costs.getByRole("button", { name: press, exact: typeof press === "string" }).first().click();
        await expect(card(page)).toBeVisible();
        if (choose && choose !== "low") await card(page).getByLabel(choose).check();
        await expect(card(page).getByRole("status")).toHaveCount(0);
        await page.waitForTimeout(250); // a button that has just come on fades in
        expect(await card(page).getByRole("button").evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent)), `${name}: cut off`).toEqual([]);
      }
      await page.evaluate(() => document.fonts.ready);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/costs-${name}-${width}.png`, fullPage: !press });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(true);
      expect(await page.locator("body").innerText(), name).not.toMatch(TECHNICAL);
    }
  });
}

test("Costs: a day is read off the chart, the menu names the tool", async ({ page }) => {
  await plugIn(page);
  await open(page, "/p/ledger/costs-overview");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Ledger" })).toHaveAttribute("aria-current", "page");
  const chart = page.getByTestId("cost-chart").first();
  const box = (await chart.boundingBox())!;
  await chart.hover({ position: { x: box.width - 60, y: 100 } });
  await expect(chart.getByText("Together")).toBeVisible();
  await chart.hover({ position: { x: box.width - 6, y: 100 } });
  await expect(chart.locator("div").getByText("AWS has not counted this day yet")).toBeVisible();
});

for (const width of [1280, 390]) {
  test(`Home's card for Costs at ${width} px: this month so far and what needs a look, as in Ledger`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    await page.clock.setFixedTime(new Date("2026-12-24T15:00:00Z"));
    await page.goto("/app/");
    const home = page.getByLabel("Ledger", { exact: true }).and(page.locator(".flex-col"));
    await expect(home).toContainText("$474.10");
    await expect(home).toContainText("Things that need a look10");
    await page.evaluate(() => document.fonts.ready);
    if (process.env.E2E_SHOTS) { await home.scrollIntoViewIfNeeded(); await home.screenshot({ path: `${process.env.E2E_SHOTS}/home-costs-card-${width}.png` }); }
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await home.getByRole("link", { name: "Open" }).click();
    await expect(page.getByTestId("costs")).toContainText("10 things to look at.");
  });
}
