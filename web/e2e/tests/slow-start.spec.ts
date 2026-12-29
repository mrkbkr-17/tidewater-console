import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { menu, open, pluginsDir, TECHNICAL } from "./kit";

// Tools that start slowly, restart or vanish: the console and every other page work
// meanwhile, each page says plainly how things stand, and goes on by itself. The stand-in "Looms (test)" is added by each
// test and removed after it. starting: takes every call and answers none (a tool still coming up); gone: hangs up at once.

let state: "ok" | "starting" | "gone" = "ok";
let server: Server;
const file = join(pluginsDir, "looms.json");
const answers: Record<string, unknown> = {
  "/v1/plugin.json": { contract: "v1", id: "looms", name: "Looms (test)", version: "0.0.1", section: { label: "Looms" },
    tabs: [{ key: "looms", label: "Looms", who: ["everyone"], page: { kind: "summary", source: "/v1/pages/looms" } }],
    agents: [{ key: "weaver", label: "Weaver" }], settings: { sections: [{ key: "basics", label: "Basics", fields: [{ key: "note", label: "Note", kind: "text", default: "none" }] }] } },
  "/v1/status": { tone: "ok", line: "All looms weave.", numbers: [] },
  "/v1/needs": { items: [] },
  "/v1/agents": { agents: [{ key: "weaver", tone: "ok", line: "Wove a cloth." }] },
  "/v1/settings": { values: { note: "none" } },
  "/v1/pages/looms": { contract: "v1", kind: "summary", title: "Looms", cards: [{ label: "Looms weaving", value: 37 }] },
};

async function list(request: APIRequestContext): Promise<{ plugins: { id: string }[]; waiting: number }> {
  let r = await request.get("/api/v1/plugins");
  if (r.status() === 401) { await request.get("/signin/start?next=/app/"); r = await request.get("/api/v1/plugins"); }
  expect(r.status()).toBe(200);
  return r.json();
}
const here = async (request: APIRequestContext) => (await list(request)).plugins.some((p) => p.id === "looms");
const add = () => writeFileSync(file, JSON.stringify({ id: "looms", base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, manifest: "/v1/plugin.json" }));

test.beforeAll(async () => {
  server = createServer((req, res) => {
    req.resume();
    if (state === "gone") { req.socket.destroy(); return; }
    if (state === "starting") return;
    const doc = answers[(req.url || "").split("?")[0]];
    res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(doc || { message: "no such page" }));
  });
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
});
test.beforeEach(() => { state = "ok"; test.setTimeout(90_000); });
test.afterEach(async ({ request }) => {
  state = "ok";
  server.closeAllConnections();
  if (existsSync(file)) rmSync(file);
  await expect.poll(() => here(request), { timeout: 45_000 }).toBe(false);
});
test.afterAll(() => new Promise<void>((done) => { server.close(() => done()); server.closeAllConnections(); }));

const main = (page: Page) => page.getByRole("main");
const nothingStuck = async (page: Page) => {
  await expect(main(page).getByText(/^Loading/)).toHaveCount(0);
  await expect(main(page)).not.toContainText(TECHNICAL);
};

test("a tool still starting: every other page opens at once, and it joins the menu and Home by itself", async ({ page }) => {
  state = "starting";
  add();
  const t0 = Date.now();
  await open(page);
  await expect(main(page).getByTestId("tools-waiting")).toContainText("No answer yet from looms.");
  expect(Date.now() - t0).toBeLessThan(6_000);
  await expect(main(page).getByText("The hall lamp is off")).toBeVisible();
  await nothingStuck(page);
  await menu(page).getByRole("link", { name: /^Lamps/ }).first().click();
  await expect(main(page).getByRole("button", { name: /^Hall/ })).toBeVisible({ timeout: 5_000 });
  for (const path of ["/settings/tags", "/settings/naming", "/settings/updates", "/settings/appearance"]) {
    await open(page, path);
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible({ timeout: 5_000 });
    await nothingStuck(page);
  }
  await open(page, "/services");
  await expect(main(page).getByText(/Starting|Not answering/).first()).toBeVisible();
  await open(page);
  state = "ok";
  server.closeAllConnections();
  await expect(menu(page).getByRole("link", { name: "Looms" })).toBeVisible({ timeout: 30_000 });
  await expect(main(page).getByText("37", { exact: true }).first()).toBeVisible();
  await expect(main(page).getByTestId("tools-waiting")).toHaveCount(0);
});

for (const [what, path, words] of [["its page", "/p/looms/looms", /^37$/], ["its agent's page", "/agents/looms/weaver", "Wove a cloth."],
  ["its settings", "/settings/tools/looms", "Looms settings"]] as [string, string, string | RegExp][]) {
  test(`${what}, opened while the tool starts, says so and then opens by itself`, async ({ page }) => {
    state = "starting";
    add();
    await open(page, path);
    await expect(main(page).getByTestId("tool-waiting")).toContainText("looms has not answered yet", { timeout: 15_000 });
    await nothingStuck(page);
    await expect(main(page)).not.toContainText("removed");
    state = "ok";
    server.closeAllConnections();
    await expect(main(page).getByText(words, { exact: true }).first()).toBeVisible({ timeout: 40_000 });
    await expect(main(page).getByTestId("tool-waiting")).toHaveCount(0);
  });
}

test("a tool that restarts under an open page: the reason shows, and the page comes back with no press", async ({ page, request }) => {
  // At 37 minutes past, the time beside "Live" holds the page's number too: it is looked for whole.
  await page.clock.setFixedTime(new Date("2026-12-22T17:37:20Z"));
  add();
  await expect.poll(() => here(request), { timeout: 45_000 }).toBe(true);
  // The header's Live clock once read 07:37 and matched the tool's value 37: keep the clock there, so a loose match fails.
  await page.clock.setFixedTime(new Date("2026-12-22T07:37:09Z"));
  state = "gone";
  await open(page, "/p/looms/looms");
  await expect(main(page).getByTestId("tool-failed").getByRole("alert")).toHaveText("Looms (test): it did not answer");
  await expect(menu(page).getByRole("link", { name: "Looms" })).toBeVisible();
  await nothingStuck(page);
  state = "ok";
  await expect(main(page).getByText("37", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(main(page).getByTestId("tool-failed")).toHaveCount(0);
});

test("a tool removed under an open page leaves the menu; its page says so and the rest works", async ({ page, request }) => {
  add();
  await expect.poll(() => here(request), { timeout: 45_000 }).toBe(true);
  state = "gone";
  await open(page, "/p/looms/looms");
  await expect(main(page).getByTestId("tool-failed")).toBeVisible();
  rmSync(file);
  await expect(main(page).getByText(/it may have been removed/)).toBeVisible({ timeout: 40_000 });
  await expect(menu(page).getByRole("link", { name: "Looms" })).toHaveCount(0);
  await nothingStuck(page);
  await menu(page).getByRole("link", { name: /^Lamps/ }).first().click();
  await expect(main(page).getByRole("button", { name: /^Hall/ })).toBeVisible();
});
