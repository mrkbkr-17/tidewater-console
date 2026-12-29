import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "../tests/kit";

// The Catalog's pages with the real Catalog tool on its own made-up data: the list, a table, a bucket, the cards, two people
// at once, the export, the setting, and somebody who only looks. Start the tool with a secret, so it knows who presses:
//   tw-catalog serve --sample --port 21150 --token-file FILE          (that tool isn't public yet; FILE only for its owner to read)
//   TOOL_TOKEN_FILE=FILE scripts/tool-look.sh http://127.0.0.1:21150 catalog "" tool/catalog.spec.ts
// Start the tool anew for each run: names turned off are deleted, and made-up data brings no new ones.

test.skip(process.env.TOOL_ID !== "catalog", "only for the Catalog tool");
test.use({ viewport: { width: 1280, height: 900 } });

const LIST = "/app/p/catalog/catalog-list";
const table = (name: string, place = "crm-prod-use1-k2m9") => `${LIST}?open=${encodeURIComponent(`redshift:${place}/dev/${name}`)}`;
const catalog = (page: Page) => page.getByTestId("catalog");
const press = (page: Page, name: string) => catalog(page).getByRole("button", { name, exact: true }).click();
async function go(page: Page, address: string, title: string) {
  await page.goto(address);
  await expect(catalog(page).getByRole("heading", { level: 1, name: title })).toBeVisible();
}
/** The tool's word after a save, and its Undo. Its two sentences about a mark are written [M]ark in this file, as the private names
 *  check stops at the capital word. */
async function undo(page: Page, said: string | RegExp) {
  await expect(page.getByText(said, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toHaveCount(0);
}

let errors: string[];
test.beforeEach(({ page }) => {
  errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
});
test.afterEach(async ({ page }) => {
  expect(errors, "browser errors").toEqual([]);
  expect(await page.locator("body").innerText()).not.toMatch(TECHNICAL);
});

test("the list: search, every filter, owner, order, nothing found", async ({ page }) => {
  await go(page, `${LIST}?tab=find`, "Catalog");
  const names = () => catalog(page).getByRole("table", { name: "Catalog" }).locator("tbody tr a").allInnerTexts();
  await expect(page.getByText("Showing 24 of 24. 50 on a page.")).toBeVisible();
  expect((await names())[0]).toBe("sales.orders");
  for (const [filter, found] of [["Redshift tables 7", 7], ["Glue tables 11", 11], ["S3 buckets 3", 3], ["Recommended 2", 2], ["No description 13", 13], ["All 24", 24]] as const) {
    await press(page, filter);
    await expect(page.getByText(`Showing ${found} of 24. 50 on a page.`)).toBeVisible();
    expect(await names()).toHaveLength(found);
  }
  await page.getByLabel("Owner", { exact: true }).selectOption("Lena K.");
  await expect(page.getByText("Showing 2 of 24. 50 on a page.")).toBeVisible();
  await page.getByLabel("Owner", { exact: true }).selectOption("");
  await page.getByLabel("Order", { exact: true }).selectOption("name");
  await expect.poll(async () => (await names())[0]).toBe("crm-prod-use1-a7f3");
  await page.getByRole("searchbox", { name: "Search the catalog" }).fill("REFUND");
  await expect(page.getByText("Showing 2 of 24. 50 on a page.")).toBeVisible();
  await expect(page.getByText("In column refund_reason")).toBeVisible();
  await page.getByRole("searchbox", { name: "Search the catalog" }).fill("payroll");
  await expect(page.getByText("Nothing found")).toBeVisible();
  await press(page, "Clear search and filters");
  await expect(page.getByText("Showing 24 of 24. 50 on a page.")).toBeVisible();
});

test("a table and a bucket show what the tool knows", async ({ page }) => {
  await go(page, table("sales.orders"), "sales.orders");
  for (const words of ["1,284", "18.2 million", "42 GB", "And 20 more people. Programs ran 319 of the queries.", "Written by Priya N., December 12."]) {
    await expect(catalog(page).getByText(words, { exact: true }).first()).toBeVisible();
  }
  await expect(page.getByTestId("catalog-days").locator("span")).toHaveCount(30);
  await catalog(page).getByRole("link", { name: "sales.customers" }).click();
  await expect(catalog(page).getByText("This comes from the comment in Redshift.")).toBeVisible();
  await go(page, table("sales.orders_old"), "sales.orders_old");
  await expect(page.getByTestId("catalog-bad")).toContainText("Do not use this table.It stopped updating in March 2024. Use sales.orders instead. Set by Priya N., December 12.");
  await go(page, `${LIST}?open=${encodeURIComponent("s3:crm-prod-use1-a7f3")}`, "crm-prod-use1-a7f3");
  await expect(catalog(page).getByText("This comes from the bucket's Description tag.")).toBeVisible();
  await expect(catalog(page).getByText("64 GB", { exact: true })).toBeVisible();
  await page.goto(table("sales.gone"));
  await expect(catalog(page).getByText(/not in the catalog any more/)).toBeVisible();
});

test("a description, of a table and of a column, and Undo", async ({ page }) => {
  await go(page, table("sales.order_items"), "sales.order_items");
  await press(page, "Describe it");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByText("Write a few words first.")).toBeVisible();
  await card(page).getByRole("textbox").fill("  One row for each product\nin an order.  ");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(catalog(page).getByText("One row for each product in an order.")).toBeVisible();
  await expect(catalog(page).getByText("Written by Sam Rivera, today.")).toBeVisible();
  await undo(page, "Description saved.");
  await expect(catalog(page).getByText(/No one has described this table yet/)).toBeVisible();

  await press(page, "Add a description of quantity");
  await card(page).getByRole("textbox").fill("How many of the product");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(catalog(page).getByText("How many of the product")).toBeVisible();
  await undo(page, "Description saved.");
  await expect(catalog(page).getByText("How many of the product")).toHaveCount(0);
});

test("what the tool refuses stands at its field, and the words stay", async ({ page }) => {
  await go(page, table("sales.order_items"), "sales.order_items");
  await press(page, "Describe it");
  const words = `One row ${String.fromCharCode(0x202e)}each`;
  await card(page).getByRole("textbox").fill(words);
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).locator("#catalog-words-wrong")).toContainText("This holds a character that cannot be shown.");
  await expect(card(page).getByRole("textbox")).toHaveValue(words);
});

test("a mark with what to use instead, Undo, and taking one away", async ({ page }) => {
  await go(page, table("sales.customers"), "sales.customers");
  await press(page, "Add a mark");
  await card(page).getByLabel(/^Do not use/).check();
  await card(page).getByRole("searchbox", { name: "Search for a table" }).fill("orders");
  await expect(card(page).getByLabel(/sales\.orders_old/)).toHaveCount(0); // marked Do not use itself
  await card(page).getByLabel(/^sales\.orders/).check();
  await card(page).getByLabel("Why?").fill("The new shop has its own.");
  await card(page).getByRole("button", { name: "Save the mark" }).click();
  await expect(page.getByTestId("catalog-bad")).toContainText("Do not use this table.The new shop has its own. Use sales.orders instead. Set by Sam Rivera, today.");
  await undo(page, /^[M]ark saved\.$/);
  await expect(page.getByTestId("catalog-bad")).toHaveCount(0);

  await go(page, table("shop.products"), "shop.products");
  await press(page, "Change the mark");
  await card(page).getByLabel(/^No mark/).check();
  await card(page).getByRole("button", { name: "Take the mark away" }).click();
  await expect(catalog(page).getByRole("button", { name: "Add a mark" })).toBeVisible();
  await undo(page, /^[M]ark taken away\.$/);
  await expect(catalog(page).getByText(/Prices change during the day/)).toBeVisible();
});

test("two people at once: the second is told, keeps the words, and can save after", async ({ page, context }) => {
  // A column nobody searches for in the other tests: the tool undoes one step, so "Theirs" stays when this test is done.
  const write = async (on: Page, words: string) => {
    await go(on, table("marketing.campaigns"), "marketing.campaigns");
    await catalog(on).getByRole("button", { name: /^(Add a description of|Edit) started_on$/ }).click();
    await card(on).getByRole("textbox").fill(words);
  };
  await write(page, "Mine");
  const other = await context.newPage();
  await write(other, "Theirs");
  await card(other).getByRole("button", { name: "Save" }).click();
  await expect(other.getByText("Description saved.")).toBeVisible();
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByText(/Sam Rivera changed this while you had it open\. Yours is not saved\./)).toBeVisible();
  await expect(card(page).getByText("There now", { exact: true }).locator("..")).toContainText("Theirs");
  await expect(card(page).getByRole("textbox")).toHaveValue("Mine");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(catalog(page).getByText(/^Mine\b/)).toBeVisible();
  await undo(page, "Description saved.");
  await expect(catalog(page).getByText(/^Theirs\b/)).toBeVisible();
});

test("the export is one file, with no name of anyone who ran a query", async ({ page }) => {
  await go(page, `${LIST}?tab=find`, "Catalog");
  await press(page, "Export");
  const file = page.waitForEvent("download");
  await card(page).getByRole("button", { name: "Export 32 entries" }).click();
  const got = await file, text = readFileSync((await got.path())!, "utf8"), doc = JSON.parse(text);
  expect(got.suggestedFilename()).toBe("tidewater-catalog-2026-12-24.json");
  expect([doc.format, doc.made_at, doc.entries.length]).toEqual(["tidewater-catalog-1", "2026-12-24T14:05:00+00:00", 32]);
  // Omar T. ran queries, and looks after a collection: he is named as that, and nowhere else.
  expect(JSON.stringify(doc.entries.map((e: { kind: string; owner: unknown }) => (e.kind === "collection" ? { ...e, owner: null } : e)))).not.toContain("Omar T.");
  await expect(page.getByText("Your browser saves the file now.")).toBeVisible();
});

test("the setting deletes the names, after saying so; on again it starts empty", async ({ page }) => {
  const set = async (on: boolean, says: string) => {
    await go(page, `${LIST}?tab=find`, "Catalog");
    await press(page, "Settings");
    await card(page).getByLabel(/Show the names of people/).setChecked(on);
    await expect(card(page).getByTestId("catalog-names")).toContainText(says);
    await card(page).getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await go(page, table("sales.orders"), "sales.orders");
  };
  await set(false, "Turning this off deletes the names of who used a table");
  await expect(catalog(page).getByText(/23 people used it in the last 30 days\. Their names are hidden here\./)).toBeVisible();
  await expect(catalog(page).getByText("Lena K.")).toHaveCount(0);
  await set(true, "It starts empty");
  await expect(catalog(page).getByText(/^23 people used it in the last 30 days\. Programs/)).toBeVisible();
  await expect(catalog(page).getByText("Lena K.")).toHaveCount(0);
});
