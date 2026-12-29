import { expect, test } from "@playwright/test";
import { open } from "./kit";

// Words in a tool's table: no word breaks inside, a short code or time stays on one line, and what does
// not fit goes under the name. Made-up servers, in place of the sample tool's Fans.

const buttons = (running: boolean) => [...(running ? ["Stop", "Restart"] : ["Start"]), "Details", "Remove"].map((label) =>
  ({ key: label.toLowerCase(), label, plan: { action: label.toLowerCase() }, ...(label === "Details" || label === "Remove" ? { menu: true } : {}) }));
const server = (title: string, status: string, size: string, region: string, address: string, owner: string, time: string, cost: number, more = {}) => ({
  key: title, title, open: "/v1/pages/fans/attic-fan", status, tone: status === "Stopped" ? "idle" : "ok",
  cells: { size, region, address, owner, for: time, month: { text: `$${cost.toFixed(2)}`, sort: cost } }, actions: buttons(status !== "Stopped"), ...more });
const PAGE = {
  contract: "v1", kind: "list", title: "Servers", line: "Every made-up server.", noun: { one: "server", many: "servers" },
  columns: [{ key: "title", label: "Name" }, { key: "status", label: "State" }, { key: "size", label: "Size", mono: true }, { key: "region", label: "Region", mono: true },
    { key: "address", label: "Address", mono: true }, { key: "owner", label: "Owner" }, { key: "for", label: "For" }, { key: "month", label: "A month", end: true, mono: true }],
  sum: { column: "month", before: "$", after: " a month", digits: 2 },
  rows: [
    server("batch-worker", "Running", "t3.large", "us-east-1", "203.0.113.13", "commerce", "9 hours", 65.54, { flag: { label: "No Project, Environment tag", tone: "attention" } }),
    server("forecast-lab", "Stopped", "t3.medium", "us-west-2", "203.0.113.14", "analytics", "41 days", 5.12),
    server("orders-api", "Running, idle", "t3.medium", "us-east-1", "203.0.113.11", "commerce", "14 days", 31.65),
    server("quarterly-revenue-forecast-and-planning-worker-for-the-northern-region-07", "Running", "m7i-flex.2xlarge", "ap-southeast-2", "198.51.100.113", "merchandising", "11 months", 1265.54),
    server("nightly_export_worker_blue", "Running", "t3.small", "us-east-1", "203.0.113.15", "analytics", "10 days", 21.58, { line: "In the account analytics. Look only." }),
  ],
};

for (const width of [1440, 1280, 1024, 390]) {
  test(`a table of servers at ${width} px: whole words, codes and times on one line, no sideways scrolling`, async ({ page }) => {
    await page.route("**/api/v1/plugins/lamps/pages/fans", (r) => r.fulfill({ json: PAGE }));
    await open(page, "/p/lamps/fans");
    await page.setViewportSize({ width, height: 900 });
    const table = page.getByRole("table", { name: "Servers" });
    await expect(table.getByText("orders-api")).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/table-${width}.png`, fullPage: true });
    const seen = await table.evaluate((t) => {
      const broken: string[] = [], walk = document.createTreeWalker(t.querySelector("tbody")!, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const text = n.textContent || "", name = !!n.parentElement!.closest("td:first-child") && !n.parentElement!.closest("[data-testid=under-name]");
        // Under the name a line may end at a space or a hyphen; anywhere else a short text is one line.
        for (const m of text.matchAll(name ? /[^\s-]+/g : /.+/g)) {
          const r = document.createRange();
          r.setStart(n, m.index!); r.setEnd(n, m.index! + m[0].length);
          if (new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top))).size > 1) broken.push(m[0]);
        }
      }
      return { broken, box: t.parentElement!.scrollWidth - t.parentElement!.clientWidth };
    });
    expect(seen).toEqual({ broken: [], box: 0 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // Nothing is lost: what is not a column stands under the name.
    const row = table.getByRole("row").filter({ hasText: "orders-api" });
    for (const word of ["t3.medium", "us-east-1", "203.0.113.11", "commerce", "14 days", "$31.65"]) await expect(row.getByText(word)).toBeVisible();
  });
}
