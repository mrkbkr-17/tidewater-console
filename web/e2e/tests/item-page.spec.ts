import { expect, test, type Page } from "@playwright/test";
import { open } from "./kit";
import { brokenWords } from "./whole-words";

// One server as a page of its own: made-up data in place of the sample tool's Fans.

const act = (label: string, more = {}) => ({ key: label.toLowerCase(), label, plan: { action: label.toLowerCase() }, ...more });
const row = (title: string) => ({ key: title, title, open: "/v1/pages/fans/attic-fan", status: "Running", tone: "ok", facets: { state: "Running", region: "us-east-1" },
  cells: { size: "t3.medium", region: "us-east-1" },
  actions: [act("Stop", { ask: { yes: "Stop it", no: "Keep running" } }), act("Restart", { ask: { yes: "Restart it", no: "Keep running" } }), act("Connect", { menu: true }),
    act("Change size", { menu: true }), act("Back up now", { menu: true }), act("Remove", { menu: true, warn: true, not_now: "Stop it first" })] });
const LIST = { contract: "v1", kind: "list", title: "Servers", rows_as: "page", noun: { one: "server", many: "servers" }, search: true, filters: [{ key: "region", label: "Region" }],
  columns: [{ key: "title", label: "Name" }, { key: "size", label: "Size" }, { key: "region", label: "Region" }], rows: [row("batch-worker"), row("orders-api")] };
const cost = "What it costs a month", reach = "Who can reach it", after = "Maintenance";
const ONE = { contract: "v1", kind: "detail", title: "orders-api", details: "t3.medium · us-east-1 · i-0example11", status: "Running", tone: "ok", status_line: "for 12 days", facts: [
  { group: "About", label: "Address", value: "203.0.113.14" }, { group: "About", label: "Owner", value: "Priya N." }, { group: "About", label: "Network", value: "shop-public-a" },
  { group: "About", label: "Disk", value: "50 GB" }, { group: "About", label: "Last backup", value: "Last night" },
  { group: cost, group_line: "Stopping it saves $30.00 a month. The disk and everything on it stay.", label: "The server while it runs", value: "$30.00" },
  { group: cost, label: "Its disk, 50 GB", value: "$4.00" }, { group: cost, label: "Together", value: "$34.00" },
  { group: reach, label: "Remote login (SSH)", details: "Port 22, open to everyone", action: act("Close it") },
  { group: reach, label: "You, through Connect", details: "Uses your AWS sign-in. No open port.", action: act("Connect") },
  { group: after, label: "On and off times", value: "None" }, { group: after, label: "Updates waiting", value: 14 },
  { group: after, label: "Way out to the internet", value: "Yes" }, { group: after, label: "Tags missing", value: "None" }] };

async function show(page: Page, width: number) {
  await page.route("**/api/v1/plugins/lamps/pages/fans", (r) => r.fulfill({ json: LIST }));
  await page.route("**/api/v1/plugins/lamps/pages/fans/attic-fan", (r) => r.fulfill({ json: ONE }));
  await open(page, "/p/lamps/fans?f.region=us-east-1");
  await page.setViewportSize({ width, height: 900 });
  await page.getByRole("button", { name: "orders-api", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "orders-api" })).toBeVisible();
  await expect(page.getByText("Port 22, open to everyone")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/server-${width}.png`, fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}
const card = async (page: Page, name: string) => (await page.getByRole("region", { name }).boundingBox())!;

test("one server at 1280: two columns, its buttons beside the title, a button beside a line, the browser's Back keeps the filter", async ({ page }) => {
  await show(page, 1280);
  const about = await card(page, "About"), costs = await card(page, cost), who = await card(page, reach);
  expect(costs.y).toBe(about.y);
  expect(costs.x).toBeGreaterThan(about.x + about.width);
  expect(who.y).toBeGreaterThan(about.y + about.height);
  const title = (await page.getByRole("heading", { level: 1 }).boundingBox())!, stop = (await page.getByRole("button", { name: "Stop", exact: true }).boundingBox())!;
  expect(stop.y).toBeLessThan(title.y + title.height);
  const close = (await page.getByRole("button", { name: "Close it" }).boundingBox())!;
  expect(close.x + close.width).toBeGreaterThan(who.x + who.width - 40);
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  await expect(page.getByRole("button", { name: "Keep running" })).toBeFocused();
  await page.goBack();
  await expect(page.getByRole("table", { name: "Servers" })).toBeVisible();
  await expect(page).toHaveURL(/fans\?f\.region=us-east-1$/);
  await page.goForward();
  await expect(page.getByRole("button", { name: "Close it" })).toBeVisible();
});

test("one server at 390: one column, the buttons over the full width", async ({ page }) => {
  await show(page, 390);
  const about = await card(page, "About"), costs = await card(page, cost);
  expect(costs.x).toBe(about.x);
  expect(costs.y).toBeGreaterThan(about.y + about.height);
});

// Short values broke inside a word beside a long line ("4 tag s"). Made-up values, as a real server sends them.
const TIGHT = { ...ONE, facts: [{ group: "Technical details", label: "Tags", value: "4 tags", details: "AutoRecover=reboot, ManagedBy=tidewater-ec2, Name=export-worker, Owner=analytics" },
  { group: "Technical details", label: "Started from the image", value: "ami-0example00000004f", details: "the Upkeep tab shows whether it is old" },
  { group: "Technical details", label: "Where", value: "us-west-2", details: "us-west-2a, one of the places AWS keeps this server's disks and its backups" },
  { group: "Technical details", label: "Remote login (SSH, port 22)", value: "Open to everyone", details: "Anyone can try passwords against it.", action: act("Close it") },
  { group: "Technical details", label: "Last backup", value: "None that this tool took or can see" },
  { group: "Technical details", label: "Its long id", value: "vol-0example000000000000000000000000000004f", details: "one piece, wider than its place" }] };
for (const [width, theme] of [[390, "light"], [390, "dark"], [320, "light"]] as const) {
  test(`short values stay whole at ${width}, ${theme}; a long id still breaks`, async ({ page }) => {
    await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
    await page.route("**/api/v1/plugins/lamps/pages/fans", (r) => r.fulfill({ json: LIST }));
    await page.route("**/api/v1/plugins/lamps/pages/fans/attic-fan", (r) => r.fulfill({ json: TIGHT }));
    await open(page, "/p/lamps/fans?open=orders-api");
    await page.setViewportSize({ width, height: 900 });
    const at = page.getByRole("region", { name: "Technical details" });
    await expect(at.getByText("4 tags")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/values-${theme}-${width}.png`, fullPage: true });
    const lines = (words: string) => at.getByText(words, { exact: true }).evaluate((e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((b) => Math.round(b.top))).size; });
    for (const words of ["4 tags", "us-west-2"]) expect(await lines(words), words).toBe(1);
    expect(await lines("vol-0example000000000000000000000000000004f")).toBeGreaterThan(1);
    expect(await brokenWords(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

test("the sample's fans open as pages, by a press and by their address", async ({ page }) => {
  await open(page, "/p/lamps/fans?open=cellar-fan");
  await expect(page.getByRole("heading", { level: 1, name: "cellar-fan" })).toBeVisible();
  await page.getByRole("button", { name: "Clean the blades" }).click();
  await expect(page.getByRole("dialog").getByText("Takes ten made-up minutes.")).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Back to Fans" }).click();
  await expect(page.getByRole("table", { name: "Fans" })).toBeVisible();
});
