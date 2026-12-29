import { expect, test, type Page } from "@playwright/test";
import { faults } from "./canals";
import { open } from "./kit";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// The side menu's edge is dragged to make the menu wider; the page beside it moves along, and the width is still there after a
// reload. A tool that is off for now has its name whole on one line at the normal width. Pictures go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const TOOLS = ["Athena", "AWS CloudTrail", "Bedrock"];
const menu = (page: Page) => page.locator(".side-menu");
const edges = (page: Page) => page.evaluate(() => [document.querySelector(".side-menu")!.getBoundingClientRect().right,
  document.querySelector("#content")!.parentElement!.getBoundingClientRect().left + parseFloat(getComputedStyle(document.querySelector("#content")!.parentElement!).paddingLeft)]);
async function drag(page: Page, to: number) {
  const [from] = await edges(page);
  await page.mouse.move(from, 400);
  await page.mouse.down();
  await page.mouse.move((from + to) / 2, 420);
  await page.mouse.move(to, 420);
  await page.mouse.up();
}

test("the menu's edge is dragged, kept after a reload, and put back with a double click", async ({ page }) => {
  await open(page);
  expect(await edges(page)).toEqual([200, 200]);
  await drag(page, 320);
  expect(await edges(page)).toEqual([320, 320]);
  expect(await faults(page)).toEqual([]);
  if (shots) await page.screenshot({ path: shots + "/menu-wide.png" });
  await page.reload();
  await expect(menu(page)).toBeVisible();
  await expect.poll(() => edges(page)).toEqual([320, 320]);
  await drag(page, 40);
  expect(await edges(page)).toEqual([180, 180]);
  await page.getByRole("separator", { name: "Menu width" }).dblclick();
  expect(await edges(page)).toEqual([200, 200]);
});

test("a tool that is off for now has its name on one line, with the words under it", async ({ page }) => {
  await page.route((u) => u.pathname === "/api/v1/plugins", async (route) => {
    const answer = await route.fetch(), doc = await answer.json();
    const like = doc.plugins.find((p: any) => p.id === "lamps");
    doc.plugins.push(...TOOLS.map((label, i) => ({ ...like, id: "made" + i, setup_page: true, section: { ...like.section, label } })));
    await route.fulfill({ response: answer, json: doc });
  });
  await page.route((u) => u.pathname === "/api/v1/setup/tools", async (route) => {
    const answer = await route.fetch(), doc = await answer.json().catch(() => ({}));
    await route.fulfill({ status: 200, json: { ...doc, runs: true, tools: { ...doc.tools, ...Object.fromEntries(TOOLS.map((name, i) => ["made" + i, { on: false, name }])) } } });
  });
  await page.setViewportSize({ width: 1280, height: 700 });   // low enough for the menu's own scroll bar
  await open(page);
  for (const name of TOOLS) {
    const at = menu(page).getByText(name, { exact: true });
    await expect(at).toBeVisible();
    expect(await at.evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((x) => Math.round(x.top))).size; }), name).toBe(1);
  }
  if (shots) await page.screenshot({ path: shots + "/menu-off.png" });
});
