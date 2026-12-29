import { expect, test, type Page } from "@playwright/test";
import { card, open, TECHNICAL } from "./kit";

// A link to a page, tool, agent or record that is not there: plain words and a way back that
// works, on a computer and a phone, never a blank or stuck screen.

const shots = process.env.E2E_SHOTS || "";
const main = (page: Page) => page.getByRole("main");
const ways = (page: Page) => page.getByRole("navigation", { name: "Ways on" });

const PAGES: [string, string[]][] = [
  ["/no/such/page", ["Go home"]], ["/p", ["Go home"]], ["/p/lamps", ["Go home"]], ["/settings", ["Go home"]], ["/settings/tools", ["Go home"]],
  ["/p/%E0%A4%A", ["Go home"]], ["/p/lamps/%zz", ["Go to Lamps (sample)", "See every tool", "Go home"]], ["//lamps//x", ["Go home"]],
  ["/p/no-such-tool/buckets", ["See every tool", "Go home"]], ["/p/lamps/no-such-tab", ["Go to Lamps (sample)", "See every tool", "Go home"]],
  ["/agents/no-such-tool/keeper", ["See every tool", "Go home"]], ["/agents/lamps/no-such-agent", ["Go to Lamps (sample)", "See every tool", "Go home"]],
  ["/settings/tools/no-such-tool", ["See every tool", "Go home"]],
];

for (const [path, links] of PAGES) {
  test(`${path} says Not here with a way back`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await open(page, path);
    await expect(main(page).getByRole("heading", { name: "Not here", level: 1 })).toBeVisible();
    await expect(ways(page).getByRole("link")).toHaveText(links);
    await expect(main(page)).not.toContainText(TECHNICAL);
    await expect(main(page).getByText(/^Loading/)).toHaveCount(0);
    for (const name of links) {
      await ways(page).getByRole("link", { name }).click();
      await expect(ways(page)).toHaveCount(0);
      await expect(main(page).getByRole("heading", { level: 1 }).first()).toBeVisible();
      await page.goBack();
      await expect(ways(page)).toBeVisible();
    }
    expect(errors).toEqual([]);
  });
}

test("a link to a record that is not there says so over its list, and the way back clears it", async ({ page }) => {
  await open(page, "/p/lamps/lamps?open=cellar");
  const note = page.getByTestId("record-missing");
  await expect(note).toContainText("The link opens “cellar”, which is not here.");
  await expect(main(page).getByRole("button", { name: /^Hall/ })).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/record-missing-light.png`, animations: "disabled" });
  await page.reload();
  await expect(note).toBeVisible();
  await note.getByRole("button", { name: "Back to Lamps" }).click();
  await expect(note).toHaveCount(0);
  await expect(page).toHaveURL(/\/p\/lamps\/lamps$/);
  // A link to one that is there still opens it. Not with open(): that waits to see the menu, which the opened card covers.
  await page.goto("/app/p/lamps/lamps?open=hall");
  await expect(card(page).getByRole("button", { name: "Remove" })).toBeVisible();
  await expect(note).toHaveCount(0);
});

for (const status of [404, 410]) {
  test(`a record removed after its list was read (${status}) says so in its card, and Back returns to the list`, async ({ page }) => {
    await page.route("**/api/v1/plugins/lamps/pages/lamps/hall", (r) => r.fulfill({ status, json: { error: "Lamps (sample): it has no such page", details: `HTTP ${status}` } }));
    await open(page, "/p/lamps/lamps");
    await main(page).getByRole("button", { name: /^Hall/ }).click();
    const gone = page.getByTestId("record-gone");
    await expect(gone).toContainText("Not here any more");
    await expect(gone).not.toContainText(TECHNICAL);
    if (shots && status === 404) await page.screenshot({ path: `${shots}/record-gone-light.png`, animations: "disabled" });
    await gone.getByRole("button", { name: "Back to Lamps" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(main(page).getByRole("button", { name: /^Hall/ })).toBeVisible();
  });
}

test("on a phone the pages fit, and the ways back are there", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of ["/no/such/page", "/p/lamps/no-such-tab", "/p/lamps/lamps?open=" + "x".repeat(300)]) {
    await page.goto("/app" + path);
    await expect(main(page).getByRole("alert").or(ways(page)).first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
  }
});
