import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { crowded, faults, ready } from "./canals";
import { menu, pluginsDir } from "./kit";

// Tools with odd names, titles and versions: other scripts, very wide and very tall letters, no title, versions of every kind.
// They show whole, keep their order and break no page. Pictures go to E2E_SHOTS
// when it is set (look checks). The server's own rules for names are in tests/test_odd_names.py.

const shots = process.env.E2E_SHOTS || "";
const MARKS = Array.from({ length: 30 }, (_, i) => String.fromCharCode(0x300 + i)).join("");
interface Odd { id: string; name: string; version: unknown; group?: string; title?: unknown }
/** In id order. The first six have no group. */
const ODD: Odd[] = [
  { id: "odd-01", name: "W".repeat(40), version: "9".repeat(30) },
  { id: "odd-02", name: "水壶".repeat(20), version: "版本二" },
  { id: "odd-03", name: "غلايات المياه (test) 7", version: "1.2.0-rc.1+build.5", title: "" },
  { id: "odd-04", name: "\u{1F469}\u{200D}\u{1F373}".repeat(13), version: "v3", title: " \u{200b} " },
  { id: "odd-05", name: "K" + MARKS.slice(0, 6) + "ettles", version: "0" },
  { id: "odd-06", name: "\u{fdfd}".repeat(40), version: "\u{fdfd}".repeat(30), title: 7 },
  { id: "odd-07", name: "<b>&amp;</b> 'Pans' {0} %s", version: "<1.0>", group: "Caf\u{e9}" },
  { id: "odd-08", name: "Settings", version: "2026.12.22", group: "W".repeat(24) },
  { id: "odd-09", name: "zebra", version: "10.0.0", group: "Cafe\u{301}" },
  { id: "odd-10", name: "Aardvark", version: "9.0.0", group: "Caf\u{e9}" },
];
const NO_NAME = { id: "odd-20", name: "", version: "1.0.0" }, NUMBER = { id: "odd-21", name: "Numbered", version: 1.2 }, TALL = { id: "odd-22", name: "K" + MARKS + "ettles", version: "1" };
const ALL: Odd[] = [...ODD, NO_NAME, NUMBER, TALL];
const TURNED_FILE = "odd-\u{202e}gnp", BLANK_FILE = "\u{200b}";

const file = (id: string) => join(pluginsDir, id + ".json");
function answer(t: Odd, path: string): unknown {
  switch (path) {
    case "/v1/plugin.json": return { contract: "v1", id: t.id, name: t.name, version: t.version, section: t.group ? { group: t.group } : {},
      tabs: [["overview", "Overview", "summary"], ["pans", "Pans", "list"]].map(([key, label, kind]) => ({ key, label, find: kind === "list" || undefined, page: { kind, source: "/v1/pages/" + key } })),
      settings: { sections: [{ key: "s", label: "Pans", fields: [{ key: "lid", label: "Lid", kind: "text" }] }] },
      agents: [{ key: "cook", label: t.name || "Cook" }], now_checks: [{ key: "now", label: "Now" }] };
    case "/v1/status": return { tone: "ok", line: "All pans are clean." };
    case "/v1/needs": return { items: [{ id: "q", title: "Wash the pans?", why: "They are used.", choices: [{ key: "yes", label: "Wash", what: "They get clean." }] }] };
    case "/v1/agents": return { agents: [{ key: "cook", tone: "ok", line: "Cooked." }] };
    case "/v1/settings": return { values: { lid: "glass" } };
    case "/v1/pages/overview": return { contract: "v1", kind: "summary", title: "title" in t ? t.title : t.name, cards: [{ label: "Pans", value: 7 }],
      checks: [{ label: "Lids fit", tone: "ok", line: "Looked." }], activity: [{ at: "2026-12-15T03:00:00Z", what: "Washed", tone: "ok" }] };
    case "/v1/pages/pans": return { contract: "v1", kind: "list", title: "Pans", rows: [{ key: "p1", title: "Pan one", status: "Clean", tone: "ok" }] };
    default: return null;
  }
}

async function seen(request: APIRequestContext): Promise<number> {
  let r = await request.get("/api/v1/plugins");
  if (r.status() === 401) { await request.get("/signin/start?next=/app/"); r = await request.get("/api/v1/plugins"); }
  const doc = await r.json();
  return doc.registered.filter((p: { id: string; state: string }) => p.id.startsWith("odd-") && p.state !== "starting").length;
}

let server: Server;
test.beforeAll(async ({ request }) => {
  test.setTimeout(60_000);
  server = createServer((req, res) => {
    req.resume();
    const [, id, path] = /^\/(odd-\d\d)(\/v1\/[^?]*)/.exec(req.url || "") || [];
    const t = ALL.find((x) => x.id === id), doc = t && answer(t, path);
    res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(doc || { message: "no such page" }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/";
  for (const t of ALL) writeFileSync(file(t.id), JSON.stringify({ id: t.id, base_url: base + t.id }));
  for (const f of [TURNED_FILE, BLANK_FILE]) writeFileSync(file(f), JSON.stringify({ id: "pans", base_url: base }));
  await expect.poll(() => seen(request), { timeout: 45_000 }).toBe(ALL.length + 1);
});
test.afterAll(async ({ request }) => {
  for (const id of [...ALL.map((t) => t.id), TURNED_FILE, BLANK_FILE]) rmSync(file(id), { force: true });
  await expect.poll(() => seen(request), { timeout: 45_000 }).toBe(0);
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

for (const [size, width, height] of [["small phone", 320, 640], ["phone", 390, 844], ["computer", 1280, 800]] as const) {
  test("every page fits with odd names and versions (" + size + ")", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    const bad: Record<string, string[]> = {};
    const look = async (name: string) => {
      const f = [...await faults(page), ...await crowded(page)];
      if (f.length) bad[name] = f;
      if (shots) await page.screenshot({ path: shots + "/odd-" + width + "-" + name.replace(/\W+/g, "_") + ".png", fullPage: true });
    };
    for (const path of ["/", "/services", ...ODD.map((t) => "/p/" + t.id + "/overview"), "/settings/tools/odd-01", "/settings/tools/odd-06", "/agents/odd-01/cook"]) { await ready(page, path); await look(path); }
    await ready(page, "/services");
    if (width < 768) {
      await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "More" }).click();
      await look("More");
      await page.keyboard.press("Escape");
    }
    await page.keyboard.press("Control+k");
    await page.getByRole("combobox").fill("pan");
    await expect(page.getByRole("option").first()).toBeVisible();
    await look("search");
    expect(bad).toEqual({});
  });
}

test("the menu, Services and the agents keep the tools in order, each under its own whole name", async ({ page }) => {
  await ready(page, "/services");
  const names = ODD.map((t) => t.name), inMenu = await menu(page).getByRole("link").allTextContents();
  // Without a heading first, then each heading's tools together; "Café" written two ways is one heading.
  const [plain, cafe, wide] = [ODD.slice(0, 6), [ODD[6], ODD[8], ODD[9]], [ODD[7]]].map((l) => l.map((t) => t.name));
  expect(inMenu.filter((n) => names.includes(n))).toEqual([...plain, ...cafe, ...wide, "Settings"]);
  expect(await menu(page).locator("div[aria-hidden]").allTextContents()).toEqual(["AWS", "Caf\u{e9}", "W".repeat(24), "Console"]);   // AWS: the sample's Costs
  const rows = await page.locator("section").filter({ has: page.getByRole("heading", { name: "Registered tools" }) }).locator("span.font-medium.min-w-0").allTextContents();
  expect(rows.filter((n) => names.includes(n) || /^odd-/.test(n))).toEqual([...names, "odd-20", "odd-21", "odd-22", "odd-\u{fffd}gnp"]);
  expect(rows, "a file named with a letter nobody can see").toContain("\u{fffd}");
  expect((await page.getByRole("list", { name: "Agents" }).locator("span.font-medium.min-w-0").allTextContents()).filter((n) => names.includes(n))).toEqual(names);
  for (const t of ODD) await expect(page.getByText(t.version as string, { exact: true }).first()).toBeVisible();
});

test("a page with no title goes by its tab's name", async ({ page }) => {
  for (const [id, title] of [["odd-03", "Overview"], ["odd-04", "Overview"], ["odd-06", "7"]]) {
    await ready(page, "/p/" + id + "/overview");
    await expect(page.locator("main h1")).toHaveText(title);
  }
});
