import { expect, test } from "@playwright/test";
import { open } from "./kit";

// Every table sorts: headers are buttons with aria-sort, empty values sort
// last both ways, ties keep the page's order, and a reload keeps the sort. Sample mode's made-up data only.

test("Tags: sorts by name, puts empty values last, and keeps the sort on reload", async ({ page }) => {
  await open(page, "/settings/tags");
  const table = page.getByRole("table", { name: "Your tags" });
  await expect(table).toBeVisible();
  const PAGE_ORDER = ["Owner", "Project", "Environment", "cost-center", "team", "source-system"], BY_NAME = ["cost-center", "Environment", "Owner", "Project", "source-system", "team"];
  const keys = () => table.locator("tbody tr td:first-child > div > span").allTextContents();
  const keyHead = table.getByRole("columnheader", { name: "Tag" });
  expect(await keys()).toEqual(PAGE_ORDER);

  await table.getByRole("button", { name: "Tag" }).click();
  await expect.poll(keys).toEqual(BY_NAME);
  await expect(keyHead).toHaveAttribute("aria-sort", "ascending");

  await table.getByRole("button", { name: "Tag" }).click();
  await expect.poll(keys).toEqual([...BY_NAME].reverse());
  await expect(keyHead).toHaveAttribute("aria-sort", "descending");

  await page.reload();
  await expect(table).toBeVisible();
  expect(await keys()).toEqual([...BY_NAME].reverse());
  await expect(keyHead).toHaveAttribute("aria-sort", "descending");

  // Owner has no values of its own ("People and groups who can sign in"): last, both ways.
  const byValue = ["cost-center", "Project", "team", "Environment", "source-system"];
  await table.getByRole("button", { name: "Values" }).click();
  await expect.poll(keys).toEqual([...byValue, "Owner"]);
  await table.getByRole("button", { name: "Values" }).click();
  await expect.poll(keys).toEqual([...byValue.reverse(), "Owner"]);
  await expect(table.getByRole("columnheader", { name: "Values" })).toHaveAttribute("aria-sort", "descending");

  // Four tags are Required and two Optional: the ties keep the page's order both ways.
  await table.getByRole("button", { name: "On the form" }).click();
  await expect.poll(keys).toEqual([...PAGE_ORDER.slice(4), ...PAGE_ORDER.slice(0, 4)]);
  await table.getByRole("button", { name: "On the form" }).click();
  await expect.poll(keys).toEqual(PAGE_ORDER);
});

test("a tool's settings sort values with units and words, and empty values go last", async ({ page }) => {
  await open(page, "/settings/tools/lamps");
  const bulbs = page.getByRole("table", { name: "Bulbs" });
  await expect(bulbs).toBeVisible();
  const labels = () => bulbs.locator("tbody tr td:first-child > div:first-child").allTextContents();
  expect(await labels()).toEqual(["Colour", "Order note", "Lamp check days"]);

  // Warm white, Not set (empty), Mon, Thu: "Mon, Thu" < "Warm white" < empty.
  await bulbs.getByRole("button", { name: "Value" }).click();
  await expect.poll(labels).toEqual(["Lamp check days", "Colour", "Order note"]);
  await bulbs.getByRole("button", { name: "Value" }).click();
  await expect.poll(labels).toEqual(["Colour", "Lamp check days", "Order note"]);
  await expect(bulbs.getByRole("columnheader", { name: "Value" })).toHaveAttribute("aria-sort", "descending");

  // Sorting one section does not reorder another section of the same tool.
  const house = page.getByRole("table", { name: "House" });
  await house.getByRole("button", { name: "Setting" }).click();
  const houseLabels = () => house.locator("tbody tr td:first-child > div:first-child").allTextContents();
  await expect.poll(houseLabels).toEqual(["Brightness", "Night mode", "Rooms"]);
  expect(await labels()).toEqual(["Colour", "Lamp check days", "Order note"]);
});

test("Naming: a header sorts from the keyboard, ties keep their order, and the sort stays on reload", async ({ page }) => {
  await open(page, "/settings/naming");
  const table = page.getByRole("table", { name: "Naming patterns" });
  await expect(table).toBeVisible();
  const BUCKETS = "S3 buckets and table buckets";
  const names = () => table.locator("tbody tr td:first-child > div > div:first-child").allTextContents();
  expect(await names()).toEqual([BUCKETS, "S3 access points", "Redshift schemas"]);

  const service = table.getByRole("button", { name: "Service" });
  await service.focus();
  await page.keyboard.press("Enter");
  await expect.poll(names).toEqual(["Redshift schemas", "S3 access points", BUCKETS]);
  await expect(table.getByRole("columnheader", { name: "Service" })).toHaveAttribute("aria-sort", "ascending");
  await page.reload();
  await expect(table).toBeVisible();
  expect(await names()).toEqual(["Redshift schemas", "S3 access points", BUCKETS]);

  // S3 is set here ("Set here"), the other two come from the tool ("Tool's own").
  await table.getByRole("button", { name: "From" }).click();
  await expect.poll(names).toEqual([BUCKETS, "S3 access points", "Redshift schemas"]);
  await table.getByRole("button", { name: "From" }).click();
  await expect.poll(names).toEqual(["S3 access points", "Redshift schemas", BUCKETS]);
  await expect(table.getByRole("columnheader", { name: "From" })).toHaveAttribute("aria-sort", "descending");
});
