import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { card, open, pluginsDir, TECHNICAL } from "./kit";

// The search box (Ctrl K) over every plugged-in tool, by keyboard alone: the
// sample's Lamps beside two stand-ins, "Vaults (test)" with buckets and "Granary (test)" with schemas. No test here
// touches the mouse.

const tab = (key: string, label: string, kind: string, more: object = {}) =>
  ({ key, label, who: ["everyone"], page: { kind, source: "/v1/pages/" + key }, ...more });
const row = (at: string, key: string, title: string, more: object = {}) =>
  ({ key, title, status: "Fine", tone: "ok", open: `/v1/pages/${at}/${key}`, ...more });
const detail = (title: string) => ({ contract: "v1", kind: "detail", title, status: "Fine", tone: "ok", facts: [{ label: "Name", value: title }] });
const form = (title: string, action: string) => ({ contract: "v1", kind: "form", title,
  fields: [{ key: "name", label: "Name", kind: "text", required: true }], submit: { label: "Show the plan", plan: { action } } });

const TOOLS: Record<string, { manifest: object; pages: Record<string, unknown> }> = {
  vaults: {
    manifest: { contract: "v1", id: "vaults", name: "Vaults (test)", version: "0.0.1", section: { label: "Vaults" },
      tabs: [tab("buckets", "Buckets", "list", { find: true }), tab("secret", "Sealed", "list", { find: true, who: ["tidewater_admin"] }),
        tab("attic", "Attic", "list")],
      request_types: [{ key: "bucket", label: "New bucket", form: "/v1/forms/bucket" }] },
    pages: {
      "/v1/pages/buckets": { contract: "v1", kind: "list", title: "Buckets", noun: { one: "bucket" },
        actions: [{ key: "new", label: "New bucket", form: "/v1/forms/bucket", primary: true },
          { key: "check", label: "Check every bucket", plan: { action: "check" } }],
        rows: [...Array.from({ length: 10 }, (_, i) => row("buckets", "grain-" + i, "grain-store-" + i)),
          row("buckets", "ledger", "ledger-archive", { line: "Seven years of books", tags: { owner: "finance" } })] },
      "/v1/pages/buckets/ledger": detail("ledger-archive"),
      "/v1/pages/secret": { contract: "v1", kind: "list", title: "Sealed", rows: [row("secret", "s", "sealed-grain")],
        actions: [{ key: "unseal", label: "Unseal", plan: { action: "unseal" } }] },
      "/v1/pages/attic": { contract: "v1", kind: "list", title: "Attic", rows: [row("attic", "a", "grain-in-the-attic")],
        actions: [{ key: "sweep", label: "Sweep the attic", plan: { action: "sweep" } }] },
      "/v1/forms/bucket": form("New bucket", "make"),
    },
  },
  granary: {
    manifest: { contract: "v1", id: "granary", name: "Granary (test)", version: "0.0.1", section: { label: "Granary" },
      tabs: [tab("schemas", "Schemas", "list", { find: true })],
      request_types: [{ key: "schema", label: "New schema", form: "/v1/forms/schema" }] },
    pages: {
      "/v1/pages/schemas": { contract: "v1", kind: "list", title: "Schemas",
        rows: [row("schemas", "harvest", "harvest_grain"), row("schemas", "ledger", "ledger_marts")] },
      "/v1/pages/schemas/harvest": detail("harvest_grain"),
      "/v1/forms/schema": form("New schema", "make"),
    },
  },
};
const servers: Server[] = [];
/** What the stand-ins were asked to do: "vaults /v1/plan {...}". */
let asked: string[] = [];

async function listed(request: APIRequestContext): Promise<string[]> {
  let r = await request.get("/api/v1/plugins");
  if (r.status() === 401) { await request.get("/signin/start?next=/app/"); r = await request.get("/api/v1/plugins"); }
  return (await r.json()).plugins.map((p: { id: string }) => p.id).filter((id: string) => id in TOOLS);
}

test.beforeAll(async ({ request }) => {
  test.setTimeout(60_000);
  for (const [id, tool] of Object.entries(TOOLS)) {
    const server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => { raw += c; });
      req.on("end", () => {
        const url = (req.url || "").split("?")[0];
        if (req.method === "POST") asked.push(`${id} ${url} ${raw}`);
        const doc = url === "/v1/plugin.json" ? tool.manifest : url === "/v1/health" ? { ok: true } : url === "/v1/needs" ? { items: [] }
          : url === "/v1/plan" ? { status: "planned", plan: JSON.parse(raw), summary: "The exact changes of " + id }
            : url === "/v1/apply" ? { status: "done" } : tool.pages[url];
        res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
        res.end(JSON.stringify(doc || { message: "no such page" }));
      });
    });
    servers.push(server);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    writeFileSync(join(pluginsDir, id + ".json"), JSON.stringify({ id, base_url: "http://127.0.0.1:" + (server.address() as AddressInfo).port, manifest: "/v1/plugin.json" }));
  }
  await expect.poll(() => listed(request), { timeout: 45_000 }).toEqual(["granary", "vaults"]);
});

test.afterAll(async ({ request }) => {
  for (const id of Object.keys(TOOLS)) rmSync(join(pluginsDir, id + ".json"), { force: true });
  await expect.poll(() => listed(request), { timeout: 45_000 }).toEqual([]);
  for (const s of servers) { s.closeAllConnections(); await new Promise((done) => s.close(done)); }
});

test.beforeEach(() => { asked = []; });

const options = (page: Page) => page.getByRole("option");
/** Opens the search box and types; the lists are read once "Reading the lists…" is gone. */
async function search(page: Page, words: string) {
  // The menu holds the tools first: Enter pressed before they are read finds nothing and is lost (seen on a busy machine).
  // Behind an open card the menu is hidden, so hidden ones count.
  await expect(page.getByRole("navigation", { name: "Main", includeHidden: true }).getByRole("link", { name: /^Granary/, includeHidden: true }).first()).toBeAttached();
  await page.keyboard.press("Control+k");
  await expect(page.getByRole("combobox", { name: /^Search tasks/ })).toBeFocused();
  await page.keyboard.type(words);
  await expect(page.getByText("Reading the lists…")).toHaveCount(0);
}
/** Presses the down arrow until the option with these words is the picked one. */
async function pick(page: Page, name: RegExp) {
  await expect(options(page).filter({ hasText: name })).toHaveCount(1);
  for (let i = 0; i < 40; i++) {
    const at = page.locator('[role="option"][aria-selected="true"]');
    if (name.test((await at.textContent()) || "")) { await expect(at).toBeInViewport(); return; }
    await page.keyboard.press("ArrowDown");
  }
  throw new Error("the arrows never reached " + name);
}

test("a page of any tool opens with Enter", async ({ page }) => {
  for (const [words, url] of [["granary schemas", /\/p\/granary\/schemas$/], ["vaults attic", /\/p\/vaults\/attic$/], ["lamps energy", /\/p\/lamps\/energy$/]] as const) {
    await open(page);
    await search(page, words);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(url);
  }
});

test("one word finds a page that starts with it first, then tasks, then buckets and schemas of both tools, five at most", async ({ page }) => {
  await open(page);
  await search(page, "grain");
  // Names that start with the word first; the attic's list is not marked find, so it is not among the twelve.
  await expect(options(page)).toHaveText(Array.from({ length: 5 }, (_, i) => new RegExp(`^grain-store-${i}.*Vaults · Buckets$`)));
  await expect(page.getByRole("group", { name: /, 5 of 12$/ })).toBeVisible();
  await page.keyboard.press("Escape");
  await search(page, "bucket");
  await expect(options(page).first()).toHaveText(/^BucketsVaults$/);
  // The button on the page and the manifest's request type are one line.
  await expect(options(page).nth(1)).toHaveText("New bucketVaults");
  await expect(options(page).nth(2)).toHaveText("Check every bucketVaults");
  await page.keyboard.press("Escape");
  await search(page, "new");
  await expect(page.getByRole("group", { name: /^Tasks/ }).getByRole("option")).toContainText(["New schema", "New lamp", "New bucket"]);
  await expect(page.locator("body")).not.toContainText(TECHNICAL);
});

test("a bucket and a schema open their cards; Escape closes them", async ({ page }) => {
  await open(page);
  await search(page, "finance books");
  await pick(page, /^ledger-archive/);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/p\/vaults\/buckets\?open=ledger$/);
  await expect(card(page)).toContainText("ledger-archive");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await search(page, "harvest");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/p\/granary\/schemas\?open=harvest$/);
  await expect(card(page)).toContainText("harvest_grain");
});

test("New bucket from another page: form, plan, confirm and done without the mouse, and focus goes back", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await expect(page.getByRole("button", { name: "New lamp" })).toBeVisible();
  await page.getByRole("button", { name: "New lamp" }).focus();
  await search(page, "new bucket");
  await page.keyboard.press("Enter");
  const c = page.getByRole("dialog", { name: "New bucket" });
  await expect(c.getByLabel("Name")).toBeVisible();
  await expect(page).toHaveURL(/\/p\/lamps\/lamps$/);
  expect(asked).toEqual([]);
  for (let i = 0; i < 5 && !(await c.getByLabel("Name").evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("Tab");
  await page.keyboard.type("barley");
  await page.keyboard.press("Enter");
  await expect(c).toContainText("The exact changes of vaults");
  expect(asked.map((a) => a.split(" ").slice(0, 2).join(" "))).toEqual(["vaults /v1/plan"]);
  expect(asked[0]).toContain('"barley"');
  const yes = c.getByRole("button", { name: "Make these changes" });
  for (let i = 0; i < 6 && !(await yes.evaluate((e) => e === document.activeElement)); i++) await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(c).toContainText("Done. Read back after the change: as planned.");
  expect(asked.filter((a) => a.startsWith("vaults /v1/apply"))).toHaveLength(1);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "New lamp" })).toBeFocused();
});

test("an action with no form shows its plan; Escape changes nothing", async ({ page }) => {
  await open(page);
  await search(page, "check every");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Check every bucket" })).toContainText("The exact changes of vaults");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(asked.some((a) => a.includes("/v1/apply"))).toBe(false);
  // The same action again: a fresh plan, not a card that stays shut.
  await search(page, "check every");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Check every bucket" })).toContainText("The exact changes of vaults");
});

test("a page picked while an action's card is open takes its place", async ({ page }) => {
  await open(page);
  await search(page, "new schema");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "New schema" }).getByLabel("Name")).toBeVisible();
  await search(page, "granary schemas");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/p\/granary\/schemas$/);
  await expect(page.getByRole("heading", { name: "Schemas", level: 1 })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
