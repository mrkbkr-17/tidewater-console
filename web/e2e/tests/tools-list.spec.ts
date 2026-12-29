import { expect, test } from "@playwright/test";
import { open } from "./kit";

// The built-in tools list as a person reads it: each AWS service by its own name, only tools for AWS services, nothing
// about selling.
const shots = process.env.E2E_SHOTS || "";   // look checks
const NAMES = ["Tidewater for Amazon S3", "Tidewater for Amazon EC2", "Tidewater for Amazon Redshift", "Tidewater for Amazon Athena", "Tidewater for Amazon RDS",
  "Tidewater for AWS Lambda", "Tidewater for AWS Glue", "Tidewater for AWS CloudTrail", "Tidewater for Amazon Bedrock", "Tidewater Catalog"];
const SALES = /\bpaid\b|\bpric(e|es|ing)\b|professional services|\badd-?on\b/i;

for (const [theme, width] of [["light", 1280], ["dark", 1280], ["light", 390]] as const) {
  test(`Services lists the tools by their full names, with no sales words (${theme}, ${width} px)`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
    await open(page, "/services");
    await page.setViewportSize({ width, height: 900 });
    const list = page.locator("section").filter({ has: page.getByRole("heading", { name: "Tools you can add" }) });
    for (const name of NAMES) await expect(list.getByText(name, { exact: true })).toBeVisible();
    await expect(list.getByText("Ledger", { exact: true })).toBeVisible();
    await expect(list).not.toContainText("Not included here");
    await expect(list.getByText(/^Tidewater /)).toHaveCount(NAMES.length);
    await expect(list).not.toContainText(SALES);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (shots) await list.screenshot({ path: `${shots}/tools-list-${theme}-${width}.png`, animations: "disabled" });
  });
}

test("no page wears a label nobody set", async ({ page }) => {
  for (const at of ["/", "/services", "/settings/updates"]) {
    await open(page, at);
    await expect(page.getByRole("button", { name: /Search or jump to/ })).toBeVisible();
    await expect(page.getByTitle("From the environment setting")).toHaveCount(0);
  }
});

test("Home's line of coming tools uses the services' own names", async ({ page }) => {
  await open(page);
  await expect(page.getByText(/^Coming: Catalog\./)).toBeVisible();
});

test("Home and Services show S3's version, and call nothing a preview", async ({ page }) => {
  for (const at of ["/", "/services"]) {
    await open(page, at);
    const row = page.locator("#tools div").filter({ has: page.getByText("Tidewater for Amazon S3", { exact: true }) }).last();
    await expect(row).toContainText("0.8.0");
    await expect(page.locator("#tools")).not.toContainText(/preview/i);
  }
});
