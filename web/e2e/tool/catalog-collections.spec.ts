import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "../tests/kit";

// Start here, a collection and My list with the real Catalog tool (one that keeps them) on its own made-up data. Start it as catalog.spec.ts says, anew
// for each run; for the other states with --sample no-collections, table-gone or many, and LOOK=that word. Run this with:
//   TOOL_TOKEN_FILE=FILE scripts/tool-look.sh http://127.0.0.1:21150 catalog SHOTS tool/catalog-collections.spec.ts

test.skip(process.env.TOOL_ID !== "catalog", "only for the Catalog tool");
const CATALOG = "/app/p/catalog/catalog-list", catalog = (page: Page) => page.getByTestId("catalog");
const heading = (page: Page, name: string) => expect(catalog(page).getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
const press = (page: Page, name: string) => catalog(page).getByRole("button", { name, exact: true }).click();
let state = "normal";
async function look(page: Page, name: string) {
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: wider than the screen`).toBe(true);
  expect(await page.locator("body").innerText()).not.toMatch(TECHNICAL);
  if (process.env.TOOL_SHOTS) await page.screenshot({ path: `${process.env.TOOL_SHOTS}/${state}-${name}.png`, fullPage: !(await card(page).count()) });
}
let errors: string[];
test.beforeEach(({ page }) => { errors = []; page.on("pageerror", (e) => errors.push(String(e))); });
test.afterEach(() => expect(errors, "browser errors").toEqual([]));

for (const width of [1280, 390]) {
  test(`every page draws at ${width} px, whatever the state`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(CATALOG);
    await heading(page, "Start here");
    const first = catalog(page).getByRole("list", { name: "Good first choices" }).getByRole("link", { name: "Start here for sales" }), none = catalog(page).getByRole("button", { name: "Make the first collection" });
    await expect(first.or(none)).toBeVisible();
    const lost = await catalog(page).getByTestId("catalog-late").count(), many = (await catalog(page).getByRole("button", { name: "Next" }).count()) > 0;
    state = (await none.count()) ? "empty" : lost ? "wrong" : many ? "many" : "normal";
    await look(page, `start-${width}`);
    if (await first.count()) {
      await first.click();
      await expect(catalog(page).getByRole("list", { name: "Tables" })).toBeVisible();
      await look(page, `collection-${width}`);
      await press(page, "Changed since last week: sales.orders");
      await expect(card(page).getByText(/^Since /)).toBeVisible();
      await look(page, `changed-${width}`);
      await page.keyboard.press("Escape");
      await press(page, "Change it");
      await expect(card(page).getByLabel("Name", { exact: true })).toHaveValue("Start here for sales");
      await look(page, `change-${width}`);
      await page.keyboard.press("Escape");
      const all = catalog(page).getByRole("button", { name: "Save all to my list" });
      if (await all.count()) await all.click();
      await expect(catalog(page).getByRole("button", { name: "All on my list" })).toBeDisabled();
    }
    // Only what was saved and then went can be gone from a list, and made-up data stands still: that row is put into the tool's own answer.
    if (lost) await page.route("**/plugins/catalog/pages/mine*", async (r) => {
      const answer = await r.fetch(), json = await answer.json(), d = json.data;
      const row = { id: "redshift:crm-prod-use1-k2m9/dev/sales.vouchers", name: "sales.vouchers", here: false, saved: true, says: "Not in the catalog since December 24. It stays here until March 24, in case it comes back." };
      await r.fulfill({ response: answer, json: { ...json, data: { ...d, found: d.found + 1, counts: { ...d.counts, saved: d.counts.saved + 1, gone: 1 }, rows: [row, ...d.rows] } } });
    });
    await page.goto(CATALOG);
    const my = catalog(page).getByTestId("catalog-my-card");
    await expect(my).toContainText(state === "empty" ? "nothing saved yet" : / tables? saved, /);
    await look(page, `start-saved-${width}`);
    if (state === "empty") await page.goto(`${CATALOG}?tab=mine`);
    else await my.getByRole("link", { name: /^(See all .* tables|Open my list)$/ }).click();
    await heading(page, "My list");
    await expect(catalog(page).getByRole(state === "empty" ? "button" : "list", { name: state === "empty" ? "Save a table" : "My list", exact: true })).toBeVisible();
    await look(page, `mine-${width}`);
    await catalog(page).getByRole("link", { name: "Find data", exact: true }).first().click();
    await expect(catalog(page).getByRole("table", { name: "Catalog" })).toBeVisible();
    await look(page, `find-${width}`);
  });
}

test("a table is saved, a collection made, changed, removed and brought back", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${CATALOG}?tab=find`);
  await expect(catalog(page).getByRole("table", { name: "Catalog" })).toBeVisible();
  const save = catalog(page).getByRole("button", { name: "Save sales.orders to my list" });
  if (await save.count()) await save.click();
  await expect(catalog(page).getByRole("button", { name: "Saved: take sales.orders off my list" })).toBeVisible();
  await page.goto(`${CATALOG}?tab=mine`);
  await expect(catalog(page).getByRole("list", { name: "My list" })).toContainText("sales.orders");
  await look(page, "mine-saved-1280");

  await page.goto(`${CATALOG}?tab=start`);
  await catalog(page).getByRole("button", { name: /^Make (a|the first) collection$/ }).click();
  await card(page).getByLabel("Name", { exact: true }).fill("Late deliveries");
  await card(page).getByLabel("Search tables").fill("sales.order");
  await card(page).getByLabel("sales.order_items", { exact: true }).check();
  await card(page).getByLabel("sales.orders", { exact: true }).check();
  await card(page).getByRole("button", { name: "Put first: sales.orders" }).click();
  await look(page, "make-1280");
  await card(page).getByRole("button", { name: "Save", exact: true }).click();
  await heading(page, "Late deliveries");
  await expect(catalog(page).getByRole("list", { name: "Tables" }).getByRole("listitem").first()).toContainText("sales.ordersRecommendedStart with this one");
  await press(page, "Change it");
  await card(page).getByRole("button", { name: "Remove collection" }).click();
  await expect(card(page)).toContainText("It is removed for everybody.");
  await look(page, "remove-1280");
  await card(page).getByRole("button", { name: "Remove it" }).click();
  await heading(page, "Start here");
  await expect(page.getByText("Collection removed.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).last().click();
  await expect(catalog(page).getByRole("link", { name: "Late deliveries" })).toBeVisible();
});
