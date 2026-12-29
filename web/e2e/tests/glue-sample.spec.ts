import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "./kit";

// The sample copy's AWS Glue: Overview, and Databases and tables, as usual, empty and with something wrong (contract section 4, "Long
// lists"). Screenshots go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
/** The menu is folded away on a phone, so the page's own heading says it is there. */
const open = async (page: Page, path: string) => {
  await page.goto("/app" + path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
};
const look = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(await page.locator("main").innerText()).not.toMatch(name.startsWith("wrong-data") ? /Traceback|undefined|NaN/ : TECHNICAL);
  await page.evaluate(() => scrollTo(0, 0));
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true, animations: "disabled" });
};
const show = async (page: Page, what: string) => {
  await open(page, "/p/glue/glue-overview");
  const button = page.getByRole("listitem").filter({ hasText: what }).getByRole("button", { name: "Show this" });
  const row = page.getByText(what, { exact: true });
  await expect(row).toBeVisible();
  if (await button.count()) await button.click();
  else await page.locator("div,li").filter({ has: row }).filter({ has: page.getByRole("button", { name: "Show this" }) }).last().getByRole("button", { name: "Show this" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
};

test.describe.configure({ mode: "serial" });
for (const [size, width, height] of [["1280", 1280, 800], ["390", 390, 844]] as const) {
  test(`Glue in the sample, ${size} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "light" });
    await open(page, "/p/glue/glue-overview");
    await expect(page.getByText("5 things need a look")).toBeVisible();
    await look(page, `normal-overview-${size}`);
    await page.getByTestId("go-card").filter({ hasText: "Failed last time" }).click();
    await expect(page).toHaveURL(/glue-work\?f\.last=Failed/);
    await expect(page.getByText("loans-report", { exact: true })).toBeVisible();
    await expect(page.getByText("clean-loans")).toHaveCount(0);

    await open(page, "/p/glue/glue-tables?page=2"); // the old tab's address
    await expect(page).toHaveURL(/glue-data\?page=2/);
    await expect(page.getByTestId("pager")).toContainText("Showing 11 to 20 of 2,1");
    await open(page, "/p/glue/glue-data");
    await expect(page.getByTestId("pager")).toContainText("Showing 1 to 10");
    await look(page, `normal-data-${size}`);
    await page.getByRole("button", { name: "Show tables" }).first().click();
    await expect(page.getByText("Tables in library")).toBeVisible();
    await expect(page).toHaveURL(/database=us-east-1%2Flibrary/);
    await look(page, `normal-data-picked-${size}`);
    await page.getByRole("searchbox", { name: "Search tables" }).fill("zebra");
    await expect(page.getByText(/^Nothing fits this search/)).toBeVisible();
    await look(page, `normal-data-none-${size}`);
    await page.getByRole("searchbox", { name: "Search tables" }).fill("books");
    await page.getByRole("button", { name: /books/ }).or(page.getByText("books", { exact: true })).first().click();
    await expect(card(page).getByText("Kind of files")).toBeVisible();
    if (shots) await page.screenshot({ path: `${shots}/normal-card-${size}.png`, animations: "disabled" });

    await show(page, "Nothing there yet");
    await expect(page.getByText("Nothing in Glue yet")).toBeVisible();
    await look(page, `empty-overview-${size}`);
    await open(page, "/p/glue/glue-data");
    await expect(page.getByText(/^No databases yet/)).toBeVisible();
    await look(page, `empty-data-${size}`);

    await show(page, "Something is wrong");
    await expect(page.getByText("Tidewater cannot read Glue right now")).toBeVisible();
    await look(page, `wrong-overview-${size}`);
    await open(page, "/p/glue/glue-data");
    await expect(page.getByText("The tables of “maps” could not be read")).toBeVisible();
    await look(page, `wrong-data-${size}`);
    await page.getByRole("button", { name: "Try again" }).last().click();
    await expect(page.getByTestId("note-box")).toHaveCount(1);   // only the news of what was changed outside
    await open(page, "/p/glue/glue-overview");
    await expect(page.getByText("5 things need a look")).toBeVisible();
  });
}
