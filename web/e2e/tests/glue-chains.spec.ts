import { expect, test, type Page } from "@playwright/test";
import { card, TECHNICAL } from "./kit";

// The sample copy's AWS Glue, third part: Chains, All runs and what was changed outside Tidewater, as usual, empty and with something wrong.
// Screenshots go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const WORK = "/app/p/glue/glue-work", DATA = "/app/p/glue/glue-data";
const PAGES = [["chains", `${WORK}?part=chains`], ["runs", `${WORK}?part=work/runs`], ["drift", `${DATA}?part=drift`]];
const look = async (page: Page, name: string, whole = true) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (whole) expect(await page.locator("main").innerText()).not.toMatch(TECHNICAL);
  if (whole) await page.evaluate(() => scrollTo(0, 0));
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: whole, animations: "disabled" });
};
const show = async (page: Page, what: string) => expect((await page.request.get(`/api/v1/plugins/glue/pages/overview?shows=${what}`)).ok()).toBe(true);
const views = (page: Page) => page.getByRole("navigation", { name: "Views" });

test.describe.configure({ mode: "serial" });
for (const [size, width, height] of [["1280", 1280, 800], ["390", 390, 844]] as const) {
  test(`Glue's chains, runs and drift in the sample, ${size} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto(WORK);
    await expect(views(page)).toBeVisible();
    await show(page, "normal");
    await page.reload();

    // List, Chains, a chain that stopped, and starting it again: a plan and a yes.
    await views(page).getByRole("link", { name: "Chains" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Chains" })).toBeVisible();
    await expect(page.getByTestId("pager")).toContainText("Showing 1 to 10 of 15");
    await look(page, `normal-chains-${size}`);
    await page.getByRole("button", { name: "See where: library-nightly" }).click();
    await expect(card(page).getByTestId("step-flow").getByRole("listitem")).toHaveCount(4);
    await expect(card(page).getByTestId("step-note")).toBeVisible();
    await look(page, `normal-chain-${size}`, false);
    await card(page).getByRole("button", { name: "Start again from loans-report" }).click();
    await expect(card(page).getByText("Steps 1 to 2 are not run or paid again.")).toBeVisible();
    await expect(card(page).getByTestId("plan-technical")).toBeVisible();
    await look(page, `normal-again-${size}`, false);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // All runs: the panel's button searches the list under it, in the page's address; Back returns.
    await views(page).getByRole("link", { name: "All runs" }).click();
    await expect(page.getByText("Failed most, last 30 days")).toBeVisible();
    await look(page, `normal-runs-${size}`);
    await page.getByRole("button", { name: "Show them" }).first().click();
    await expect(page).toHaveURL(/p\.search=.*p\.show=failed/);
    await expect(page.getByRole("searchbox")).not.toHaveValue("");
    await look(page, `normal-them-${size}`);
    await page.getByRole("button", { name: /^See why/ }).first().click();
    await expect(card(page).getByText("What went wrong")).toBeVisible();
    await look(page, `normal-run-${size}`, false);
    await card(page).getByRole("button", { name: "Show all its runs" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).not.toHaveURL(/p\.show/);
    await page.goBack();
    await expect(page).toHaveURL(/p\.show=failed/);

    await page.goto(DATA);
    await expect(views(page)).toHaveCount(0);
    await expect(page.getByTestId("note-box").filter({ hasText: "3 things were changed outside Tidewater" })).toBeVisible();
    await look(page, `normal-tables-${size}`);
    await page.getByRole("link", { name: "See what changed" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Changed outside Tidewater" })).toBeVisible();
    await expect(page.getByText(/^Off\. Tidewater opens no files/)).toBeVisible();
    await look(page, `normal-drift-${size}`);
    await page.getByRole("button", { name: "Open: clean-loans" }).click();
    await expect(card(page).getByRole("button", { name: "Put it back" })).toBeVisible();
    await look(page, `normal-drifted-${size}`, false);

    for (const [state, words] of [["empty", [/^No chains yet/, /^No runs in the last/, /^Nothing\. All is as/]], ["wrong", [/^It is not clear whether/, /^Tidewater cannot read Glue/, /^The check of last night did not finish/]]] as const) {
      await show(page, state);
      for (const [n, [name, at]] of PAGES.entries()) {
        await page.goto(at);
        await expect(page.getByText(words[n]).first()).toBeVisible();
        await look(page, `${state}-${name}-${size}`);
      }
      await page.goto(DATA);
      await expect(page.getByText(state === "empty" ? "Nothing was changed outside Tidewater." : "The check of last night did not finish")).toBeVisible();
      await look(page, `${state}-tables-${size}`, state === "empty");   // the wrong one has a technical name in small letters
      await page.getByRole("link", { name: state === "empty" ? "See the check" : "See what is known" }).click();
      await expect(page.getByRole("heading", { level: 1, name: "Changed outside Tidewater" })).toBeVisible();
    }
    await page.goto(PAGES[0][1]);
    await page.getByRole("button", { name: "See where: weather-morning" }).click();
    await expect(card(page).getByText("This job was deleted.")).toBeVisible();
    await look(page, `wrong-chain-${size}`, false);
    await show(page, "normal");
  });
}

test("the same pages in the dark look", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("edw-theme", "dark"));
  await page.setViewportSize({ width: 1280, height: 800 });
  for (const [name, at] of PAGES) {
    await page.goto(at);
    await expect(name === "drift" ? page.getByText("Columns against files") : views(page)).toBeVisible();
    await look(page, `normal-${name}-dark`);
  }
});
