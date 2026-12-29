import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { open } from "./kit";

// The pages of the nine tools that aren't out yet, with their real words and pictures (tidewater_console/coming_pages). The sample console
// offers every tool, so the answers of a console from apt are put in place here. Screenshots go to E2E_SHOTS when it is set, never to Git.
const FOLDER = new URL("../../../tidewater_console/coming_pages/", import.meta.url).pathname;
const TOOLS = ["ec2", "redshift", "ledger", "athena", "rds", "lambda", "glue", "cloudtrail", "bedrock"];
const LOOKS = [[1280, "light"], [1280, "dark"], [390, "light"], [390, "dark"]] as const;

for (const tool of TOOLS) test(`${tool}: its page with Coming, three pictures and nothing to install, at a desktop and a phone width`, async ({ page }) => {
  const own = JSON.parse(readFileSync(`${FOLDER}${tool}/page.json`, "utf8")) as { title: string; shots: { path: string; sha256: string; label: string; alt: string }[] };
  const at = `/api/v1/tool-pages/${tool}`;
  await page.route("**/api/v1/plugins", (r) => r.fulfill({ json: { plugins: [], registered: [], folder: null } }));
  await page.route("**/api/v1/catalog", (r) => r.fulfill({ json: { source: "built-in", tools: [{ id: tool, ids: [tool], name: tool, what: "", version: "", state: "coming", steps: [],
    apt: `tidewater-${tool}`, place: 0, page: { name: tool, line: "Made up", does: [] } }] } }));
  await page.route(`**${at}`, (r) => r.fulfill({ json: { state: "ready", page: { ...own, shots: own.shots.map((s) => ({ ...s, src: `${at}/${s.sha256}.png` })) } } }));
  for (const s of own.shots) await page.route(`**${at}/${s.sha256}.png`, (r) => r.fulfill({ path: `${FOLDER}${tool}/${s.path.split("/").pop()}`, contentType: "image/png" }));
  await open(page, `/tools/${tool}`);
  const main = page.getByRole("main");
  for (const [width, theme] of LOOKS) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate((t) => localStorage.setItem("edw-theme", t), theme);
    await page.reload();
    await expect(main.getByRole("heading", { level: 1, name: own.title })).toBeVisible();
    await expect(main.getByText("Coming", { exact: true })).toBeVisible();
    await expect(main.getByText("Not ready yet in this version.")).toBeVisible();
    await expect(main.getByRole("button", { name: /install/i })).toHaveCount(0);
    await expect(main.getByText(/apt install/)).toHaveCount(0);
    expect(own.shots).toHaveLength(3);
    for (const s of own.shots) {
      await main.getByRole("button", { name: s.label, exact: true }).click();
      const picture = main.getByAltText(s.alt, { exact: true });
      await expect(picture).toBeVisible();
      await expect.poll(() => picture.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
    }
    await main.getByRole("button", { name: own.shots[0].label, exact: true }).click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/${tool}-${theme}-${width}.png`, fullPage: true });
  }
});
