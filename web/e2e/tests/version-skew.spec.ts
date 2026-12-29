import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { card, menu, open, pluginsDir, TECHNICAL } from "./kit";

// A tool made for a newer console and one made for an older console, plugged in side by side:
// what this console does not know is said in plain words, the rest of the page and of
// the tool works. Both are made up and plugged in for this file only.

type Docs = Record<string, unknown>;
let newerContract = "v1";
const tab = (key: string, label: string, kind: string, rest: object = {}) => ({ key, label, who: ["everyone"], page: { kind, source: "/v1/pages/" + key }, ...rest });
const field = (key: string, label: string, kind: string, rest: object = {}) => ({ key, label, kind, ...rest });

const newer = (): Docs => ({
  "/v1/plugin.json": { contract: newerContract, id: "orrery", name: "Orrery (newer)", version: "9.0.0", section: { label: "Orrery", glow: 3 }, orbit: [1, 2],
    tabs: [tab("sky", "Sky", "summary"), tab("atlas", "Atlas", "map", { find: true }), tab("planets", "Planets", "list")], home: { lead: "atlas" },
    settings: { sections: [{ key: "look", label: "Look", fields: [field("shade", "Shade", "text"), field("glow", "Glow", "colour")] }] } },
  "/v1/pages/sky": { contract: "v1", kind: "summary", title: "Sky", orbit: 5, board: [{ panels: [{ kind: "note", title: "All in orbit", glow: 1 }, { kind: "hologram", title: "Moons" }] }] },
  "/v1/pages/atlas": { contract: "v1", kind: "map", title: "Atlas", pins: [{ x: 1 }] },
  "/v1/pages/planets": { contract: "v1", kind: "list", title: "Planets", rows: [{ key: "mars", title: "Mars", status: "Fine", tone: "sparkling", spin: 3 }, { id: "venus", name: "Venus" }],
    actions: [{ key: "launch", label: "Launch", form: "/v1/forms/launch" }] },
  "/v1/forms/launch": { contract: "v1", kind: "form", title: "Launch", fields: [field("name", "Name", "text"), field("day", "Launch day", "calendar", { default: { from: 1 } })], submit: { label: "Show the plan", plan: { action: "launch" } } },
  "/v1/settings": { values: { shade: "warm", glow: [1, 2] } },
});
const older = (): Docs => ({
  "/v1/plugin.json": { contract: "v1", id: "sundial", name: "Sundial (older)", version: "0.1", tabs: [tab("hours", "Hours", "summary"), tab("dials", "Dials", "list")] },
  "/v1/pages/hours": { kind: "summary", cards: [{ label: "Hours read", value: 7 }, { name: "Shadows", number: 2 }] },
  "/v1/pages/dials": { kind: "list", rows: [{ key: "a", title: "Garden dial" }] },
});

const servers: Server[] = [];
async function plug(request: APIRequestContext, id: string, docs: () => Docs) {
  const server = createServer((req, res) => {
    req.resume();
    const doc = docs()[(req.url || "").split("?")[0]];
    res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(doc || { message: "no such page" }));
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  writeFileSync(join(pluginsDir, id + ".json"), JSON.stringify({ id, base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, manifest: "/v1/plugin.json" }));
  await expect.poll(async () => (await ids(request)).includes(id), { timeout: 45_000 }).toBe(true);
}
async function ids(request: APIRequestContext): Promise<string[]> {
  let r = await request.get("/api/v1/plugins");
  if (r.status() === 401) { await request.get("/signin/start?next=/app/"); r = await request.get("/api/v1/plugins"); }
  return (await r.json()).plugins.map((p: { id: string }) => p.id);
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(120_000);
  await plug(request, "orrery", newer);
  await plug(request, "sundial", older);
});
test.afterAll(async ({ request }) => {
  test.setTimeout(60_000);
  for (const id of ["orrery", "sundial"]) rmSync(join(pluginsDir, id + ".json"), { force: true });
  await expect.poll(async () => (await ids(request)).filter((i) => i === "orrery" || i === "sundial"), { timeout: 45_000 }).toEqual([]);
  for (const s of servers) { s.closeAllConnections(); await new Promise((done) => s.close(done)); }
});

const main = (page: Page) => page.getByRole("main");
const LEFT = /^One part of this page can’t be shown\./;
let faults: string[] = [];
test.beforeEach(({ page }) => { faults = []; page.on("pageerror", (e) => faults.push(String(e))); });
test.afterEach(async ({ page }) => {
  expect(faults).toEqual([]);
  await expect(page.getByText("This page didn’t open")).toHaveCount(0);
  await expect(main(page)).not.toContainText(TECHNICAL);
});

test("a newer tool's board: what is known is drawn, what is not is counted", async ({ page }) => {
  await open(page, "/p/orrery/sky");
  await expect(main(page).getByText("All in orbit")).toBeVisible();
  await expect(main(page).getByText(LEFT)).toHaveCount(1);
  await expect(main(page).getByText(LEFT)).toBeVisible();
});

test("a page of a kind this console does not know: an amber sentence, and the tool's other pages a press away", async ({ page }) => {
  await open(page, "/p/orrery/atlas");
  const said = main(page).getByRole("alert");
  await expect(said).toHaveText("Orrery (newer) sent a kind of page this console does not know. An update may help: look under Settings > Updates.");
  await expect(said).toHaveAttribute("data-tone", "warn");
  await page.getByRole("link", { name: "Planets", exact: true }).first().click();
  await expect(main(page).getByText("Mars")).toBeVisible();
  await expect(main(page).getByText(LEFT)).toBeVisible();
});

test("a form with a field of a newer kind names it and still shows the rest", async ({ page }) => {
  await open(page, "/p/orrery/planets");
  await main(page).getByRole("button", { name: "Launch" }).click();
  await expect(card(page).getByRole("alert")).toContainText("This console does not know how to ask for “Launch day”, so it is a plain text box.");
  await expect(card(page).getByRole("textbox", { name: /^Launch day/ })).toHaveValue("");
  await expect(card(page)).not.toContainText(TECHNICAL);
});

test("settings of a newer kind are named and kept; Services says what is unknown", async ({ page }) => {
  await open(page, "/settings/tools/orrery");
  await expect(main(page).getByText(/^Not shown: Glow\. This console does not know how to set it/)).toBeVisible();
  await expect(main(page).getByText("warm")).toBeVisible();
  await open(page, "/services");
  await expect(main(page).getByText("tab 'atlas': this console does not know its page kind 'map' (a newer console may know it)")).toBeVisible();
});

test("an older tool that sends only the first fields works; a part without its fields is said", async ({ page }) => {
  await open(page, "/p/sundial/dials");
  await expect(main(page).getByText("Garden dial")).toBeVisible();
  await expect(main(page).getByRole("alert")).toHaveCount(0);
  await open(page, "/p/sundial/hours");
  await expect(main(page).getByText("Hours read")).toBeVisible();
  await expect(main(page).getByText(LEFT)).toBeVisible();
});

test("Home and the menu stay whole with both plugged in", async ({ page }) => {
  await open(page);
  for (const name of [/^Orrery/, /^Sundial/, /^Lamps/]) await expect(menu(page).getByRole("link", { name }).first()).toBeVisible();
  await expect(main(page).getByText("The hall lamp is off")).toBeVisible({ timeout: 15_000 });
  await expect(main(page).getByText("Hours read")).toBeVisible();
});

test("a tool updated past this console: its open address says it does not fit, not that it was removed", async ({ page }) => {
  test.setTimeout(90_000);
  newerContract = "v2";
  try {
    await expect.poll(async () => (await ids(page.request)).includes("orrery"), { timeout: 45_000 }).toBe(false);
    await open(page, "/p/orrery/sky");
    await expect(page.getByTestId("tool-refused")).toContainText("does not fit this console");
    await expect(page.getByTestId("tool-refused")).toContainText("or a newer console");
    await menu(page).getByRole("link", { name: /^Sundial/ }).first().click();
    await expect(main(page).getByText("Hours read")).toBeVisible();
  } finally {
    newerContract = "v1";
  }
});
