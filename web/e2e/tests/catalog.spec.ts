import { expect, test, type Page } from "@playwright/test";
import { CATALOG_TOOL, catalogAnswer, ID, type CatalogState } from "../../src/test/catalog-answer";
import { card, TECHNICAL } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// The Catalog's pages (contract catalog-1) in its 13 states, on a computer and on a phone, with a made-up tool's answers.

async function plugIn(page: Page, state: CatalogState = "usual") {
  await page.clock.setFixedTime(new Date("2026-12-24T15:00:00Z"));
  await page.route("**/api/v1/plugins", async (r) => {
    const answer = await r.fetch(), list = await answer.json();
    const tool = (id: string, name: string, tab: string) => ({ ...CATALOG_TOOL, id, name, section: { label: name, group: "AWS" }, tabs: [{ key: tab, label: "List", kind: "list", source: "/v1/pages/list" }] });
    await r.fulfill({ response: answer, json: { ...list, plugins: [tool("buckets", "Amazon S3", "buckets"), tool("ec2", "Amazon EC2", "servers"), tool("redshift", "Amazon Redshift", "tables"), CATALOG_TOOL] } });
  });
  await page.route("**/api/v1/plugins/catalog/pages/**", (r) => {
    const json = catalogAnswer(r.request().url().split("/pages/")[1], state);
    return json ? r.fulfill({ json }) : r.fulfill({ status: 404, json: { error: "Catalog: this is not in the catalog any more" } });
  });
}
const one = (name: string) => `?open=${encodeURIComponent(ID(name))}`;
const SHOWS: [name: string, state: CatalogState, path: string, press?: string, choose?: RegExp][] = [
  ["01-find-data", "usual", ""], ["02-search", "usual", "?q=refund"], ["03-one-table", "usual", one("sales.orders")], ["04-names-hidden", "names-off", one("sales.orders")],
  ["05-describe-it", "usual", one("sales.order_items"), "Describe it"], ["06-mark-it", "usual", one("sales.customers"), "Add a mark"], ["06-mark-do-not-use", "usual", one("sales.customers"), "Add a mark", /Do not use/],
  ["07-do-not-use", "usual", one("sales.orders_old")], ["08-a-bucket", "usual", one("crm-prod-use1-a7f3")], ["09-export", "usual", "", "Export"], ["10-first-day", "first-day", ""],
  ["11-warehouse-paused", "paused", ""], ["12-nothing-found", "usual", "?q=payroll"], ["13-nothing-to-show-yet", "empty", ""], ["14-on-but-nothing-in-it", "nothing-in-it", ""], ["13-older-catalog", "empty-older", ""], ["settings", "usual", "", "Settings"], ["only-looks", "reader", one("sales.orders")],
];

for (const [theme, width] of [["light", 1280], ["light", 390], ["dark", 1280], ["dark", 390]] as const) {
  test(`Catalog, ${theme} at ${width} px: every state draws, nothing is wider than the screen`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
    await page.setViewportSize({ width, height: width < 500 ? 844 : 900 });
    let last: CatalogState | null = null;
    for (const [name, state, path, press, choose] of SHOWS) {
      if (state !== last) { await page.unrouteAll(); await plugIn(page, state); last = state; }
      await page.goto(`/app/p/catalog/catalog-list${path}`);
      const catalog = page.getByTestId("catalog");
      await expect(catalog.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(catalog.getByRole("status")).toHaveCount(0);
      if (press) {
        await catalog.getByRole("button", { name: press, exact: true }).click();
        await expect(card(page)).toBeVisible();
        if (choose) { await card(page).getByLabel(choose).check(); await expect(card(page).getByLabel(/sales\.orders/).first()).toBeVisible(); }
        await expect(card(page).getByRole("status")).toHaveCount(0);
        await page.waitForTimeout(250); // a button that has just come on fades in
        expect(await card(page).getByRole("button").evaluateAll((all) => all.filter((b) => b.scrollWidth > b.clientWidth + 1).map((b) => b.textContent)), `${name}: cut off`).toEqual([]);
      }
      await page.evaluate(() => document.fonts.ready);
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/catalog-${name}-${theme}-${width}.png`, fullPage: !press });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), name).toBe(true);
      expect(await catalog.locator("table").evaluateAll((all) => all.filter((t) => t.scrollWidth > t.parentElement!.clientWidth + 1).length), `${name}: a table is cut`).toBe(0);
      expect(await page.locator("body").innerText(), name).not.toMatch(TECHNICAL);
    }
  });
}

test("Catalog: Home and the jump box take a tool with only a list", async ({ page }) => {
  await plugIn(page);
  await page.goto("/app/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  expect(await page.locator("body").innerText()).not.toMatch(TECHNICAL);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("Catalog");
  await page.getByRole("dialog").getByText("Catalog", { exact: true }).first().click();
  await expect(page.getByTestId("catalog").getByRole("heading", { level: 1, name: "Catalog" })).toBeVisible();
});

test("Catalog: the menu names it, and Back returns to the search", async ({ page }) => {
  await plugIn(page);
  await page.goto("/app/p/catalog/catalog-list");
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Catalog" })).toHaveAttribute("aria-current", "page");
  await page.getByRole("searchbox", { name: "Search the catalog" }).fill("refund");
  await expect(page.getByText("Showing 2 of 10. 50 on a page.")).toBeVisible();
  await page.getByRole("link", { name: "sales.orders" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "sales.orders" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("searchbox", { name: "Search the catalog" })).toHaveValue("refund");
  await expect(page.getByText("Showing 2 of 10. 50 on a page.")).toBeVisible();
});
