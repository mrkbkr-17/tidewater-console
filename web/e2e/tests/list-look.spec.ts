import { expect, test, type Page } from "@playwright/test";
import { open } from "./kit";

// A tool's list as a list of servers: six made-up servers, and a made-up list of
// buckets with the fields S3 sends (no columns), both in place of the sample tool's Fans.

const act = (label: string, more = {}) => ({ key: label.toLowerCase(), label, plan: { action: label.toLowerCase() }, ...more });
const server = (title: string, on: boolean, size: string, region: string, address: string, owner: string, time: string, cost: number, flag?: string) => ({
  key: title, title, open: "/v1/pages/fans/attic-fan", status: on ? "Running" : "Stopped", tone: on ? "ok" : "idle",
  facets: { state: on ? "Running" : "Stopped", region, owner: owner || "No owner", ...(flag ? { tags: "Tags missing" } : {}) },
  cells: { size, region, address, owner, for: { text: time, sort: parseInt(time, 10), label: on ? "Running for" : "Stopped for" }, month: { text: `$${cost.toFixed(2)}`, sort: cost } },
  ...(flag ? { flag: { label: flag, tone: "attention" } } : {}),
  actions: [...(on ? [act("Stop"), act("Restart")] : [act("Start")]), act("Back up now", { menu: true }),
    { key: "times", label: "On and off times", tab: "lamps", menu: true }, act("Remove", { menu: true, warn: true, ...(on ? { not_now: "Stop it first" } : {}) })] });
const SERVERS = {
  contract: "v1", kind: "list", title: "Servers", line: "Every EC2 server in your account, in all regions. Click a server to open it. Together about $196.60 this month, an estimate from list prices.",
  noun: { one: "server", many: "servers" }, search: { placeholder: "Search by name, size, address or owner" },
  actions: [{ key: "new", label: "New server", form: "/v1/forms/new-lamp", primary: true }],
  filters: [{ key: "state", label: "State", values: ["Running", "Stopped"], as: "chips" }, { key: "tags", label: "Tags", values: ["Tags missing"], as: "chips" },
    { key: "region", label: "Region" }, { key: "owner", label: "Owner" }],
  columns: [{ key: "title", label: "Name" }, { key: "status", label: "State" }, { key: "size", label: "Size", mono: true }, { key: "region", label: "Region", mono: true },
    { key: "address", label: "Address", mono: true }, { key: "owner", label: "Owner" }, { key: "for", label: "For" }, { key: "month", label: "A month", end: true, mono: true }],
  sum: { column: "month", before: "$", after: " a month", digits: 2, line: "A stopped server still pays for its disk." },
  rows: [
    server("batch-worker", true, "t3.large", "us-east-1", "198.51.100.31", "Sam O.", "3 days", 64.7),
    server("export-worker", true, "t3.small", "us-west-2", "203.0.113.77", "Lena K.", "41 days", 19.2, "No Project tag"),
    server("forecast-lab", true, "m5.large", "us-west-2", "198.51.100.8", "Lena K.", "9 days", 74.1),
    server("old-demo", false, "t3.micro", "eu-west-1", "192.0.2.5", "", "96 days", 0.6, "No Project, Environment, Owner tag"),
    { ...server("orders-api", true, "t3.medium", "us-east-1", "203.0.113.114", "Priya N.", "12 days", 34), status: "Running, idle" },
    server("report-builder", false, "t3.small", "us-east-1", "198.51.100.40", "Sam O.", "41 days", 4),
  ],
};
const bucket = (title: string, region: string, owner: string, environment: string, line: string) => ({ key: title, title, open: "/v1/pages/fans/attic-fan",
  status: "Private", tone: "ok", line, facets: { region, owner, environment, kind: "general" }, side: region });
const BUCKETS = {
  contract: "v1", kind: "list", title: "Buckets", line: "Every bucket in the made-up account.", noun: { one: "bucket", many: "buckets" }, search: { placeholder: "Search buckets by name, tag or owner" },
  actions: [{ key: "new", label: "New bucket", form: "/v1/forms/new-lamp", primary: true }],
  filters: [{ key: "region", label: "Region" }, { key: "environment", label: "Environment" }, { key: "owner", label: "Owner" }],
  rows: [bucket("crm-dev-use1-a7f3", "us-east-1", "Sales team", "dev", "Exports from the made-up sales system"), bucket("logs-prod-usw2-11c9", "us-west-2", "Data team", "prod", "Every service's logs, kept for a year"),
    bucket("quarterly-revenue-forecast-and-planning-prod-euw1-0b2d", "eu-west-1", "Merchandising", "prod", "Plans"), bucket("web-assets-prod-use1-77aa", "us-east-1", "Web team", "prod", "Pictures and styles")],
};

async function show(page: Page, doc: { title: string }, width: number) {
  await page.route("**/api/v1/plugins/lamps/pages/fans", (r) => r.fulfill({ json: doc }));
  await open(page, "/p/lamps/fans");
  await page.setViewportSize({ width, height: 900 });
  await expect(page.getByRole("heading", { level: 1, name: doc.title })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${doc.title.toLowerCase()}-${width}.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
const box = async (page: Page, name: string) => (await page.getByRole("button", { name, exact: true }).boundingBox())!;

test("servers at 1280: every column keeps its place, the main button beside the title, an arrow at the name", async ({ page }) => {
  await show(page, SERVERS, 1280);
  const table = page.getByRole("table", { name: "Servers" });
  await expect(table.getByRole("columnheader")).toHaveCount(9);
  await expect(page.getByTestId("under-name")).toHaveCount(0);
  await expect(table.getByRole("columnheader", { name: "Name" })).toHaveAttribute("aria-sort", "ascending");
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!, main = await box(page, "New server");
  expect(main.y).toBeLessThan(title.y + title.height);
  expect(main.x).toBeGreaterThan(title.x + title.width);
  await expect(page.getByText("Showing 6 of 6")).toBeVisible();
  await expect(page.getByRole("button", { name: "Filter by Region: All regions" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Filter by Owner: All owners" })).toBeVisible();
  await page.getByRole("button", { name: "More for orders-api" }).click();
  const remove = page.getByRole("menuitem", { name: /Remove/ });
  await expect(remove).toContainText("Stop it first");
  await expect(remove).toBeDisabled();
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/menu-1280.png` });
  await page.getByRole("menuitem", { name: "On and off times" }).click();
  await expect(page).toHaveURL(/\/p\/lamps\/lamps$/);
});

test("servers at 390: a card for each, values at the right, its own words for the time, the main button over the full width", async ({ page }) => {
  await show(page, SERVERS, 390);
  const row = page.getByRole("row").filter({ hasText: "old-demo" }), next = page.getByRole("row").filter({ hasText: "orders-api" });
  const a = (await row.boundingBox())!, b = (await next.boundingBox())!;
  expect(b.y - (a.y + a.height)).toBeGreaterThanOrEqual(8);
  await expect(row.locator('[data-label="Stopped for"]')).toBeVisible();
  await expect(next.locator('[data-label="Running for"]')).toBeVisible();
  expect((await box(page, "New server")).width).toBeGreaterThan(340);
});

for (const width of [1280, 390]) test(`buckets, a list with no columns, at ${width}`, async ({ page }) => {
  await show(page, BUCKETS, width);
  await expect(page.getByText("4 buckets")).toBeVisible();
  await expect(page.getByText("Showing 4 of 4")).toBeVisible();
  await expect(page.getByText("All environments")).toBeVisible();
});
