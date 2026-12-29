import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "../tests/kit";

// "Find data, with Glue", with the real Catalog tool on its own made-up data. Start it as catalog.spec.ts says, once for each state: "--sample",
// "--sample glue-not-read", "--sample empty" and "--sample many" (or a Catalog from before Glue's tables), and run this with:
//   TIDEWATER_CONSOLE_SAMPLE_PROGRAMS=AN_EMPTY_FOLDER TOOL_TOKEN_FILE=FILE scripts/tool-look.sh http://127.0.0.1:21150 catalog SHOTS tool/catalog-find.spec.ts
// (the empty folder gives the made-up people the roles they have in the sample copy: Priya Shah is an editor). Each test looks which state it is and leaves out what is not about it.

test.skip(process.env.TOOL_ID !== "catalog", "only for the Catalog tool");
const LIST = "/app/p/catalog/catalog-list", catalog = (page: Page) => page.getByTestId("catalog");
type State = "usual" | "glue-not-read" | "empty" | "many" | "older";
async function open(page: Page, width: number): Promise<State> {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(`${LIST}?tab=find`);
  await expect(catalog(page).getByRole("heading", { level: 1, name: "Catalog" })).toBeVisible();
  const data = (await (await page.request.get("/api/v1/plugins/catalog/pages/list")).json()).data;
  return !data.filters ? "older" : !data.total ? "empty" : data.late.length ? "glue-not-read" : data.total > 1000 ? "many" : "usual";
}
async function look(page: Page, name: string) {
  await page.waitForTimeout(250);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name}: wider than the screen`).toBe(true);
  expect(await page.locator("body").innerText()).not.toMatch(TECHNICAL);
  if (process.env.TOOL_SHOTS) await page.screenshot({ path: `${process.env.TOOL_SHOTS}/find-${name}.png`, fullPage: name.startsWith("empty") });
}
const buttons = (page: Page) => catalog(page).getByRole("group", { name: "Show" }).getByRole("button");
let errors: string[];
test.beforeEach(({ page }) => { errors = []; page.on("pageerror", (e) => errors.push(String(e))); });
test.afterEach(() => { expect(errors, "browser errors").toEqual([]); });

for (const width of [1280, 390]) {
  test(`the list draws at ${width} px`, async ({ page }) => {
    const state = await open(page, width);
    if (state === "empty") {
      await expect(catalog(page).getByText("Turn on Amazon Redshift, AWS Glue or Amazon S3, and they appear here by themselves.")).toBeVisible();
      await expect(catalog(page).getByRole("link", { name: /^Turn on/ })).toHaveCount(3);
    } else if (state === "older") {
      await expect(buttons(page)).toHaveCount(0);
      await expect(catalog(page).getByRole("button", { name: /^All / })).toBeVisible();
    } else {
      await expect(page.getByTestId("catalog-late")).toHaveCount(state === "glue-not-read" ? 1 : 0);
      if (state === "glue-not-read") await expect(page.getByTestId("catalog-late")).toContainText("AWS Glue was last read at");
    }
    await look(page, `${state}-${width}`);
    if (state === "empty" || state === "older") return;
    await catalog(page).getByRole("button", { name: /^Glue tables/ }).click();
    await expect(catalog(page).getByText("Not counted for Glue tables yet").first()).toBeVisible();
    await expect(catalog(page).getByText("Table in AWS Glue, database").first()).toBeVisible();
    await look(page, `${state}-glue-${width}`);
  });
}

test("every button finds as many as its number says, and pages go on", async ({ page }) => {
  const state = await open(page, 1280);
  test.skip(state === "empty" || state === "older", "no buttons of the tool's own");
  const total = (await buttons(page).first().textContent())!.replace("All ", "");
  for (const words of await buttons(page).allTextContents()) {
    const n = words.split(" ").at(-1)!, button = catalog(page).getByRole("button", { name: words, exact: true });
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(catalog(page).getByText(n === "0" ? "Nothing fits this search and these filters. Try a shorter word." : Number(n.replace(",", "")) > 50 ? `Showing 1 to 50 of ${n}.` : `Showing ${n} of ${total}.`)).toBeVisible();
  }
  if (state !== "many") return;
  await catalog(page).getByRole("button", { name: /^Glue tables/ }).click();
  await expect(page).toHaveURL(/show=table&tool=glue/);
  await catalog(page).getByRole("button", { name: "Next" }).click();
  await expect(catalog(page).getByText(/^Showing 51 to 100 of 3,/)).toBeVisible();
});

test("an admin describes one of Glue's tables, and Undo", async ({ page }) => {
  test.skip((await open(page, 1280)) !== "usual", "once is enough");
  const go = () => catalog(page).getByRole("link", { name: "shop_files.returns_raw" }).click();
  await go();
  await catalog(page).getByRole("button", { name: "Describe it" }).click();
  await card(page).getByRole("textbox").fill("What customers send back, as the shop sends it.");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(catalog(page).getByText("What customers send back, as the shop sends it.")).toBeVisible();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(catalog(page).getByRole("button", { name: "Describe it" })).toBeVisible();
});
