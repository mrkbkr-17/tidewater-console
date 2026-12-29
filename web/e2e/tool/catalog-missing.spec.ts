import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "../tests/kit";

// What is missing in the Catalog and the file brought back, with the real Catalog tool on its own made-up data. Start it as catalog.spec.ts says, anew
// for each run, and run this with:
//   TOOL_TOKEN_FILE=FILE scripts/tool-look.sh http://127.0.0.1:21150 catalog SHOTS tool/catalog-missing.spec.ts

test.skip(process.env.TOOL_ID !== "catalog", "only for the Catalog tool");
const LIST = "/app/p/catalog/catalog-list", HERE = `${LIST}?tab=missing`;
const catalog = (page: Page) => page.getByTestId("catalog");
const press = (page: Page, name: string | RegExp) => catalog(page).getByRole("button", { name }).first().click();
const inCard = (page: Page, name: string | RegExp) => card(page).getByRole("button", { name }).click();
const give = (page: Page, name: string, text: string | Buffer) => card(page).locator('input[type="file"]').setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });
async function look(page: Page, name: string) {
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: wider than the screen`).toBe(true);
  expect(await page.locator("body").innerText()).not.toMatch(TECHNICAL);
  if (process.env.TOOL_SHOTS) await page.screenshot({ path: `${process.env.TOOL_SHOTS}/missing-${name}.png`, fullPage: !(await card(page).count()) });
}
let errors: string[];
test.beforeEach(({ page }) => { errors = []; page.on("pageerror", (e) => errors.push(String(e))); });
test.afterEach(() => expect(errors, "browser errors").toEqual([]));

for (const [width, theme] of [[1280, "light"], [390, "light"], [1280, "dark"]] as const) {
  test(`the tab draws at ${width} px, ${theme}, and narrows`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${LIST}?tab=find`);
    await catalog(page).getByRole("link", { name: "What is missing", exact: true }).click();
    const list = catalog(page).getByRole("list", { name: "What is missing" });
    await expect(list).toBeVisible();
    const all = await list.getByRole("listitem").count();
    await look(page, `page-${width}-${theme}`);
    await catalog(page).getByRole("table").getByRole("button").first().click();
    await expect(catalog(page).getByRole("table").getByRole("button").first()).toHaveAttribute("aria-pressed", "true");
    await expect(async () => expect(await list.getByRole("listitem").count()).toBeLessThan(all)).toPass();
    await look(page, `one-place-${width}-${theme}`);
    await press(page, "Clear");
    await expect(list.getByRole("listitem")).toHaveCount(all);
    await press(page, "Bring a file back");
    await look(page, `bring-${width}-${theme}`);
  });
}

test("the file out, brought back as it is, filled in, wrong, and undone", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(HERE);
  const coming = page.waitForEvent("download");
  await press(page, "Download as CSV");
  const file = await coming, text = readFileSync((await file.path())!, "utf8"), lines = text.trim().split("\n"), head = lines[0].split(",");
  expect(file.suggestedFilename()).toMatch(/^catalog-missing-\d{4}-\d\d-\d\d\.csv$/);
  expect(head.slice(1)).toEqual(["kind", "name", "place", "column", "description", "owner", "mark", "why", "instead", "words"]);

  await press(page, "Bring a file back");
  await give(page, "missing.csv", text);
  await expect(card(page)).toContainText("This file changes nothing");
  await look(page, "nothing-1280");

  const before = (await catalog(page).locator(".page-sub").innerText());
  await give(page, "missing.csv", "name,description,owner,mark,why\nsales.order_items,One row for each thing in an order.,,checked,Compared with the shop.\nsales.orders,One row for each order.,,,\nsales.old_orders,Old,,,\n");
  await expect(card(page)).toContainText("Bring in 3 changes?");
  await expect(card(page)).toContainText("1 change replaces what a person wrote");
  await expect(card(page)).toContainText("Row 4, sales.old_orders: nothing in the catalog has this name.");
  await look(page, "changes-1280");
  await page.setViewportSize({ width: 390, height: 844 });
  await look(page, "changes-390");
  await page.setViewportSize({ width: 1280, height: 900 });
  await inCard(page, "Bring in 3 changes");
  await expect(card(page)).toContainText("Brought in: 3 changes");
  await expect(card(page)).toContainText(/\d+ still ha(s|ve) something missing\./);
  await look(page, "done-1280");
  await inCard(page, "Undo");
  await expect(card(page)).toContainText("Undo missing.csv?");
  await inCard(page, "Undo 3 changes");
  await expect(card(page)).toContainText("3 changes went back.");
  await card(page).getByRole("button", { name: "Close" }).last().click();
  await expect(catalog(page).locator(".page-sub")).toHaveText(before);

  await press(page, "Bring a file back");
  await give(page, "missing.csv", "name,column,description,owner\nsales.orders,,One row for each order.,\nsales.orders,status,,Sam O.\nsales.orders,,Again,\n");
  await expect(card(page)).toContainText("Row 3, owner: A column or a word can only have a description, not an owner.");
  await expect(card(page)).toContainText("Row 4: Row 2 is about the same entry. Keep one of them.");
  await look(page, "wrong-1280");
});

test("nothing is missing, and it could not be read", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/plugins/catalog/pages/missing*", async (r) => {
    const answer = await r.fetch(), json = await answer.json(), none = { ...json.data.numbers, any: 0, description: 0, owner: 0, mark: 0 };
    await r.fulfill({ response: answer, json: { ...json, data: { ...json.data, numbers: none, groups: [], found: 0, rows: [] } } });
  });
  await page.goto(HERE);
  await expect(catalog(page).getByRole("heading", { name: "Nothing is missing here" })).toBeVisible();
  await look(page, "empty-1280");
  await page.unrouteAll();
  await page.route("**/plugins/catalog/pages/missing*", (r) => r.fulfill({ status: 503, json: { error: "Catalog: it did not answer" } }));
  await page.reload();
  await expect(catalog(page).getByRole("button", { name: "Try again" })).toBeVisible();
  await look(page, "cannot-read-1280");
});
