import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "../tests/kit";

// The word list, owners, the trust mark and who changed what, with the real Catalog tool (one that keeps them) on its own made-up data. Start it as
// catalog.spec.ts says, anew for each run, and run this with:
//   TOOL_TOKEN_FILE=FILE scripts/tool-look.sh http://127.0.0.1:21150 catalog SHOTS tool/catalog-words.spec.ts

test.skip(process.env.TOOL_ID !== "catalog", "only for the Catalog tool");
const LIST = "/app/p/catalog/catalog-list", table = (name: string) => `${LIST}?open=${encodeURIComponent(`redshift:crm-prod-use1-k2m9/dev/${name}`)}`;
const catalog = (page: Page) => page.getByTestId("catalog");
const press = (page: Page, name: string) => catalog(page).getByRole("button", { name, exact: true }).click();
const save = (page: Page, name: string) => card(page).getByRole("button", { name, exact: true }).click();
async function look(page: Page, name: string) {
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: wider than the screen`).toBe(true);
  expect(await page.locator("body").innerText()).not.toMatch(TECHNICAL);
  if (process.env.TOOL_SHOTS) await page.screenshot({ path: `${process.env.TOOL_SHOTS}/words-${name}.png`, fullPage: !(await card(page).count()) });
}

for (const width of [1280, 390]) {
  test(`every part draws at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${LIST}?tab=find`);
    await catalog(page).getByRole("link", { name: "Words", exact: true }).click();
    await expect(catalog(page).getByRole("list", { name: "Words" })).toBeVisible();
    await look(page, `list-${width}`);
    await press(page, "Refund");
    await expect(card(page).getByText("Tables that go with it")).toBeVisible();
    await look(page, `one-word-${width}`);
    await save(page, "Change it");
    await expect(card(page).getByLabel("What does it mean?")).toBeVisible();
    await look(page, `change-word-${width}`);
    await page.goto(table("sales.orders"));
    await expect(page.getByTestId("catalog-owner")).toBeVisible();
    await look(page, `table-${width}`);
    for (const [button, name] of [["Change the owner", "owner"], ["Change the mark", "mark"], ["Who changed what", "changes"], ["Pick words", "pick"]]) {
      await press(page, button);
      await expect(card(page).getByRole("status")).toHaveCount(0);
      await look(page, `${name}-${width}`);
      await page.keyboard.press("Escape");
      await expect(card(page)).toHaveCount(0);
    }
  });
}

test("an empty word list, and one that cannot be read", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/plugins/catalog/pages/words*", async (r) => {
    const answer = await r.fetch(), json = await answer.json();
    await r.fulfill({ response: answer, json: { ...json, data: { ...json.data, total: 0, found: 0, rows: [] } } });
  });
  await page.goto(`${LIST}?tab=words`);
  await expect(catalog(page).getByRole("button", { name: "Add the first word" })).toBeVisible();
  await look(page, "empty-1280");
  await page.unrouteAll();
  await page.route("**/plugins/catalog/pages/words*", (r) => r.fulfill({ status: 503, json: { error: "Catalog cannot open its file. An admin has to put this right." } }));
  await page.reload();
  await expect(catalog(page).getByRole("button", { name: "Try again" })).toBeVisible();
  await look(page, "cannot-read-1280");
});

test("a word, an owner and a mark are kept by the tool, and the history says so", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${LIST}?tab=words`);
  await press(page, "Add a word");
  await card(page).getByLabel("Word", { exact: true }).fill("Basket");
  await card(page).getByLabel("What does it mean?").fill("What a visitor has picked but not ordered yet.");
  await save(page, "Save the word");
  await expect(page.getByText("Word saved.", { exact: true })).toBeVisible();
  await expect(catalog(page).getByRole("button", { name: "Basket", exact: true })).toBeVisible();

  await page.goto(table("sales.order_items"));
  await press(page, "Pick words");
  await card(page).getByLabel("Search the words").fill("basket");
  await card(page).getByLabel(/^Basket/).check();
  await save(page, "Save");
  await expect(page.getByTestId("catalog-words-of").getByRole("button", { name: "Basket" })).toBeVisible();
  await press(page, "Change the owner");
  await card(page).getByLabel("Who is responsible for it?").fill("Data team");
  await save(page, "Save the owner");
  await expect(page.getByTestId("catalog-owner")).toContainText("Owner. Typed by Sam Rivera, today.");
  await press(page, "Add a mark");
  await expect(card(page).getByLabel(/^Checked/)).toBeChecked();
  await card(page).getByLabel("Why?").fill("Compared with the shop.");
  await save(page, "Save the mark");
  await expect(page.getByTestId("catalog-owner")).toContainText("Checked Compared with the shop.");
  await press(page, "Who changed what");
  await expect(card(page).getByRole("listitem")).toHaveText([/^The mark became Checked/, /^The owner became Data team/]);
  await page.keyboard.press("Escape");

  await page.goto(`${LIST}?tab=words`);
  await press(page, "Basket");
  await expect(card(page).getByRole("link", { name: "sales.order_items" })).toBeVisible();
  await save(page, "Change it");
  await save(page, "Take the word away");
  await save(page, "Take the word away");
  await expect(page.getByText("Word taken away.", { exact: true })).toBeVisible();
  await expect(catalog(page).getByRole("button", { name: "Basket", exact: true })).toHaveCount(0);
});
