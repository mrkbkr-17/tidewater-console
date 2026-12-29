import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "../tests/kit";

// Questions on a table, with the real Catalog tool (one that keeps them) on its own made-up data. Start it as catalog.spec.ts says, anew for each run,
// with "--sample long-wait" for the amber box, and run this with:
//   TOOL_TOKEN_FILE=FILE scripts/tool-look.sh http://127.0.0.1:21150 catalog SHOTS tool/catalog-questions.spec.ts

test.skip(process.env.TOOL_ID !== "catalog", "only for the Catalog tool");
const LIST = "/app/p/catalog/catalog-list", table = (name: string) => `${LIST}?open=${encodeURIComponent(`redshift:crm-prod-use1-k2m9/dev/${name}`)}&view=questions`;
const catalog = (page: Page) => page.getByTestId("catalog");
async function look(page: Page, name: string) {
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: wider than the screen`).toBe(true);
  expect(await page.locator("body").innerText()).not.toMatch(TECHNICAL);
  if (process.env.TOOL_SHOTS) await page.screenshot({ path: `${process.env.TOOL_SHOTS}/questions-${name}.png`, fullPage: !(await card(page).count()) });
}
let errors: string[];
test.beforeEach(({ page }) => { errors = []; page.on("pageerror", (e) => errors.push(String(e))); });
test.afterEach(() => { expect(errors, "browser errors").toEqual([]); });

for (const width of [1280, 390]) {
  test(`every part draws at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${LIST}?tab=find`);
    await expect(page.getByTestId("catalog-waiting")).toBeVisible();
    await look(page, `list-${width}`);
    await page.getByTestId("catalog-waiting").getByRole("button").click();
    await expect(page.getByTestId("catalog-waiting")).toContainText("Show everything");
    await look(page, `list-waiting-${width}`);
    await page.goto(table("sales.orders"));
    await expect(catalog(page).getByRole("list", { name: "Questions" })).toBeVisible();
    await look(page, `tab-${width}`);
    await catalog(page).getByRole("button", { name: /^Answer/ }).first().click();
    await look(page, `answer-${width}`);
    await page.keyboard.press("Escape");
    await page.goto(table("sales.customers"));
    await expect(catalog(page).getByRole("heading", { name: "No questions yet" })).toBeVisible();
    await look(page, `empty-${width}`);
  });
}

test("asked, taken back, asked again, answered, and undone", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(table("sales.customers"));
  const ask = async () => {
    await catalog(page).getByRole("button", { name: "Ask a question" }).click();
    await card(page).getByLabel("What do you want to know?").fill("Are test customers in here?");
    await card(page).getByRole("button", { name: "Ask", exact: true }).click();
    await expect(catalog(page).getByRole("list", { name: "Questions" }).getByRole("listitem")).toHaveCount(1);
  };
  await ask();
  await expect(catalog(page).getByRole("link", { name: "Questions 1" })).toBeVisible();
  await catalog(page).getByRole("button", { name: /^Take it back/ }).click();
  await expect(catalog(page).getByRole("heading", { name: "No questions yet" })).toBeVisible();
  await ask();
  await catalog(page).getByRole("button", { name: /^Answer/ }).click();
  await card(page).getByLabel("Your answer").fill("No.");
  await card(page).getByRole("button", { name: "Save the answer" }).click();
  await expect(page.getByText("Answer saved.", { exact: true })).toBeVisible();
  await expect(catalog(page).getByRole("link", { name: "Questions", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).last().click();
  await expect(catalog(page).getByText("No answer yet")).toBeVisible();
});

// Needs a Catalog that lets an admin delete.
for (const width of [1280, 390]) {
  test(`an admin deletes an answer and a question, reads what goes first, and undoes both, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(table("sales.orders"));
    const rows = catalog(page).getByRole("list", { name: "Questions" }).getByRole("listitem");
    await expect(rows.first()).toBeVisible();
    const before = await rows.count();
    for (const [what, there] of [["answer", before], ["question", before - 1]] as const) {
      const mine = rows.filter({ hasText: "With tax. The column says so now too." });
      await expect(mine).toHaveCount(1);
      await look(page, `delete-buttons-${width}`);
      await mine.getByRole("button", { name: new RegExp(`^Delete the ${what}: `) }).click();
      await expect(card(page).getByTestId("catalog-delete")).toContainText("will be deleted");
      await look(page, `delete-${what}-${width}`);
      await card(page).getByRole("button", { name: "Delete", exact: true }).click();
      await expect(page.getByText(what === "answer" ? "Answer deleted." : "Question deleted.", { exact: true })).toBeVisible();
      await expect(rows).toHaveCount(there);
      await expect(mine).toHaveCount(0);
      await page.getByRole("button", { name: "Undo", exact: true }).last().click();
      await expect(rows).toHaveCount(before);
      await expect(mine).toHaveCount(1);
    }
    await catalog(page).getByRole("link", { name: "Overview" }).click();
    await catalog(page).getByRole("button", { name: "Who changed what" }).click();
    for (const said of ["A deleted question was put back", "A question was deleted", "A deleted answer was put back", "An answer was deleted"]) await expect(card(page).getByText(said, { exact: true }).first()).toBeVisible();
    await look(page, `delete-history-${width}`);
  });
}

test("a question that cannot be saved stays in its card", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.route("**/plugins/catalog/apply", (r) => r.fulfill({ status: 502, json: { error: "Catalog: Your question could not be saved. The disk of the computer Tidewater runs on is full. What you typed is still here. Tell an admin, then try again. The change may still go through: look again before you redo it." } }));
  await page.goto(table("sales.orders"));
  await catalog(page).getByRole("button", { name: "Ask a question" }).click();
  await card(page).getByLabel("What do you want to know?").fill("Are test orders in here?");
  await card(page).getByRole("button", { name: "Ask", exact: true }).click();
  await expect(card(page).getByRole("alert")).toContainText("could not be saved");
  await look(page, "not-saved-1280");
});
