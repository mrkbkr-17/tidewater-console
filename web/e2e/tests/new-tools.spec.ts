import { expect, test } from "@playwright/test";
import { open } from "./kit";

// Home's rows for the tools that became ready to add. The sample console never has one, so two made-up tools are put into its answer here.
const tool = (id: string) => ({ id, ids: [id], name: `Tidewater for ${id}`, what: "", version: "1", state: "available", steps: [], apt: `tidewater-${id}`, place: 0, page: { name: id, line: "Made up", does: [] } });

test("a row for each new tool: Dismiss takes one away, See the tool opens its page, and a phone has room for both", async ({ page }) => {
  let fresh = ["kites", "lamps"];
  await page.route("**/api/v1/catalog", (r) => r.fulfill({ json: { source: "built-in", tools: [tool("kites"), tool("lamps")], new: fresh } }));
  await page.route("**/api/v1/setup/tool-install/dismiss", (r) => {
    const { tool: gone } = r.request().postDataJSON() as { tool: string };
    fresh = fresh.filter((id) => id !== gone);
    return r.fulfill({ json: { dismissed: gone } });
  });
  await open(page);
  const card = page.getByRole("region", { name: "New tools" });
  await expect(card.getByRole("listitem")).toHaveCount(2);
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(card.getByRole("button", { name: "Dismiss: Tidewater kites" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await card.getByRole("button", { name: "Dismiss: Tidewater kites" }).click();
  await expect(card.getByRole("listitem")).toHaveCount(1);
  await page.reload();
  await expect(card.getByRole("listitem")).toHaveCount(1);
  await card.getByRole("link", { name: "See the tool: Tidewater lamps" }).click();
  await expect(page).toHaveURL(/\/tools\/lamps$/);
});
