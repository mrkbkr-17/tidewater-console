import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { menu, open, pluginsDir } from "./kit";

// Stand-in tools made for a newer, an older and an unknown console, side by side with one that fits:
// each card says which and what to do, and the rest keeps working. Plugged in for this file only.

const TOOLS = [
  { id: "comet", name: "Comet", contract: "v2", word: "Needs a newer console", line: "It is made for a newer console than this one", step: "Update the console: Settings > Updates" },
  { id: "abacus", name: "Abacus", contract: "v0", word: "Needs an update", line: "It is made for an older console than this one", step: "Update the tool: install its newest version." },
  { id: "riddle", name: "Riddle", contract: undefined, word: "Does not fit", line: "It does not say, in a way this console can read, which console it is made for.", step: "Install the tool's newest version." },
];
const FITS = { id: "metronome", name: "Metronome", contract: "v1" };
const ALL = [...TOOLS, FITS];

const servers: Server[] = [];
async function registered(request: APIRequestContext): Promise<string[]> {
  let r = await request.get("/api/v1/plugins");
  if (r.status() === 401) { await request.get("/signin/start?next=/app/"); r = await request.get("/api/v1/plugins"); }
  return (await r.json()).registered.filter((p: { state: string }) => p.state !== "starting").map((p: { id: string }) => p.id);
}
const mine = async (request: APIRequestContext) => (await registered(request)).filter((id) => ALL.some((t) => t.id === id)).sort();

test.beforeAll(async ({ request }) => {
  test.setTimeout(90_000);
  for (const t of ALL) {
    const docs: Record<string, unknown> = {
      "/v1/plugin.json": { contract: t.contract, id: t.id, name: t.name, version: "4.2.0", tabs: [{ key: "beats", label: "Beats", who: ["everyone"], page: { kind: "list", source: "/v1/pages/beats" } }] },
      "/v1/pages/beats": { kind: "list", title: "Beats", rows: [{ key: "a", title: "Slow march" }] },
    };
    const server = createServer((req, res) => {
      req.resume();
      const doc = docs[(req.url || "").split("?")[0]];
      res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
      res.end(JSON.stringify(doc || { message: "no such page" }));
    });
    servers.push(server);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    writeFileSync(join(pluginsDir, t.id + ".json"), JSON.stringify({ id: t.id, base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, manifest: "/v1/plugin.json" }));
  }
  await expect.poll(() => mine(request), { timeout: 45_000 }).toEqual(ALL.map((t) => t.id).sort());
});
test.afterAll(async ({ request }) => {
  test.setTimeout(60_000);
  for (const t of ALL) rmSync(join(pluginsDir, t.id + ".json"), { force: true });
  await expect.poll(() => mine(request), { timeout: 45_000 }).toEqual([]);
  for (const s of servers) { s.closeAllConnections(); await new Promise((done) => s.close(done)); }
});

const main = (page: Page) => page.getByRole("main");
const row = (page: Page, name: string) => main(page).locator("div.border-t").filter({ has: page.getByText(name, { exact: true }) });

test("Services: each card says which way the tool is off and what to do", async ({ page }) => {
  await open(page, "/services");
  for (const t of TOOLS) {
    const card = row(page, t.name);
    await expect(card.getByText(t.word, { exact: true })).toBeVisible();
    await expect(card.getByText("4.2.0")).toBeVisible();
    await expect(card.getByTestId("tool-fit")).toContainText(t.line);
    await expect(card.getByTestId("tool-fit")).toContainText(t.step);
    // The contract words are there for whoever makes the tool, folded.
    await expect(card.getByRole("listitem")).toBeHidden();
    await card.getByText("Details").click();
    await expect(card.getByRole("listitem")).toContainText("contract");
  }
  await expect(row(page, FITS.name).getByText("Plugged in", { exact: true })).toBeVisible();
  await expect(row(page, FITS.name).getByTestId("tool-fit")).toHaveCount(0);
});

for (const t of TOOLS) {
  test(`${t.name}'s own address says the same, and the tool that fits works`, async ({ page }) => {
    await open(page, `/p/${t.id}/beats`);
    const card = page.getByTestId("tool-refused");
    await expect(card).toContainText(`${t.name} does not fit this console`);
    await expect(card).toContainText(t.line);
    await expect(card).toContainText(t.step);
    await expect(menu(page).getByRole("link", { name: t.name })).toHaveCount(0);
    await menu(page).getByRole("link", { name: /^Metronome/ }).first().click();
    await expect(main(page).getByText("Slow march")).toBeVisible();
  });
}

test("Home stays whole on a phone and Services does not scroll sideways", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/");   // a phone has no side menu to wait for
  await expect(main(page).getByText("The hall lamp is off")).toBeVisible({ timeout: 15_000 });
  await page.goto("/app/services");
  await expect(row(page, "Comet").getByTestId("tool-fit")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  if (process.env.E2E_SHOTS) await page.screenshot({ path: process.env.E2E_SHOTS + "/old-new-phone.png", fullPage: true });
});
