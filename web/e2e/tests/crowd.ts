import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { pluginsDir } from "./kit";

// Twenty made-up tools at once, beside sample mode's own, for many-tools.spec.ts and speed.spec.ts. One server answers for
// all of them, each under its own path. Every tool has what a real one has: an overview with numbers, a chart, a day's
// lanes, checks and activity, two lists Ctrl K searches, a request type, settings, an agent, a Now line; some ask for you.

export const COUNT = 20;
/** Rows in each tool's first list. */
export const ROWS = 200;
/** One name at the console's own limit of 40 letters. */
export const LONG_NAME = "Harbour water levels and tide warnings N";

export interface Tool { id: string; label: string; group?: string; asks: boolean }
export const TOOLS: Tool[] = Array.from({ length: COUNT }, (_, i) => ({
  id: "yard-" + String(i + 1).padStart(2, "0"),
  label: i === 6 ? LONG_NAME : "Yard " + String(i + 1).padStart(2, "0"),
  // A third under each of two headings, the rest under none, mixed in id order as real tools would be.
  group: [undefined, "Harbour", "Canal"][i % 3],
  asks: i % 4 === 0,
}));
/** The tools as the menu lists them: those without a heading first, then each heading's, in id order. */
export const IN_MENU = [undefined, "Harbour", "Canal"].flatMap((g) => TOOLS.filter((t) => t.group === g));

/** Tools that never answer for their pages, or answer late (ms), by id. The rest answer at once. */
export const hanging = new Set<string>();
export const late = new Map<string, number>();

const file = (id: string) => join(pluginsDir, id + ".json");
const DAY = 86_400_000;
const at = (ago: number) => new Date(Date.now() - ago).toISOString().slice(0, 19) + "Z";
const days = Array.from({ length: 30 }, (_, i) => at((29 - i) * DAY).slice(0, 10));

function answer(t: Tool, n: number, path: string): unknown {
  const word = t.label;
  const page = (kind: string, title: string, rest: object) => ({ contract: "v1", kind, title, ...rest });
  switch (path) {
    case "/v1/plugin.json": return { contract: "v1", id: t.id, name: word, version: "1.0." + n, section: { label: word, group: t.group },
      tabs: [["overview", "Overview", "summary"], ["boats", "Boats", "list"], ["berths", "Berths", "list"]].map(([key, label, kind]) =>
        ({ key, label, who: ["everyone"], find: kind === "list" || undefined, page: { kind, source: "/v1/pages/" + key } })),
      request_types: [{ key: "order", label: "Order a boat", form: "/v1/forms/order" }],
      settings: { sections: [{ key: "s", label: "Yard", fields: [{ key: "gate", label: "Gate", kind: "text", default: "north" }] }] },
      agents: [{ key: "keeper", label: "Keeper " + (n + 1) }], now_checks: [{ key: "now", label: word }] };
    case "/v1/health": return { ok: true };
    case "/v1/status": return { tone: n === 10 ? "broken" : n === 4 ? "attention" : "ok", line: "Boats in and out as planned.", numbers: [{ label: "Boats", value: ROWS }] };
    case "/v1/needs": return { items: t.asks ? [{ id: "q", title: "Open the gate of " + word + "?", why: "A boat waits.",
      choices: [{ key: "yes", label: "Open it", what: "The boat comes in." }, { key: "no", label: "Wait", what: "Nothing changes." }] }] : [] };
    case "/v1/agents": return { agents: [{ key: "keeper", tone: n === 10 ? "broken" : "ok", line: "Went round.", last_run: at(3600e3) }] };
    case "/v1/settings": return { values: { gate: "north" } };
    case "/v1/pages/overview": return page("summary", word, {
      cards: ["Boats", "Berths", "Waiting", "To repair", "Crew"].map((label, i) => ({ label, value: ROWS - i * 7 - n, of: i ? ROWS : undefined, series: days.map((_, d) => (d * 7 + n * 3) % 40) })),
      charts: [{ key: "c", title: "Boats a day", series: ["In", "Out"].map((label, k) => ({ label, points: days.map((d, i) => [d, (i * 5 + k * 9 + n) % 31]) })) }],
      timeline: { lanes: ["Gate", "Crane"].map((label, k) => ({ key: "l" + k, label, spans: [2, 9, 17].map((h) => ({ from: at((h + 1 + k) * 3600e3), to: at((h + k) * 3600e3), what: "open" })) })),
        totals: [{ label: "Open", value: "3 h" }] },
      checks: ["Gate answers", "Crane tested", "Water level"].map((label, i) => ({ label, tone: n === 10 && !i ? "broken" : n === 4 && !i ? "attention" : "ok", line: "Looked at this morning.", at: at(7200e3) })),
      activity: [1, 2, 3, 4].map((h) => ({ at: at(h * 3600e3 + n * 60e3), what: "Boat " + h + " came in", tone: "ok" })) });
    case "/v1/pages/boats": case "/v1/pages/berths": {
      const one = path.endsWith("boats") ? "boat" : "berth", many = path.endsWith("boats") ? ROWS : 20;
      return page("list", one === "boat" ? "Boats" : "Berths", { rows: Array.from({ length: many }, (_, i) => ({ key: one + i, title: one + "-" + t.id + "-" + String(i).padStart(3, "0"),
        status: "In", tone: "ok", line: "Lies at the north quay since spring." })), actions: [{ key: "new", label: "New " + one, form: "/v1/forms/order", primary: true }] });
    }
    case "/v1/forms/order": return page("form", "Order a boat", { fields: [{ key: "name", label: "Name", kind: "text" }], submit: { label: "Show the plan", plan: { action: "order" } } });
    default: return null;
  }
}

async function pluggedIn(request: APIRequestContext): Promise<number> {
  let r = await request.get("/api/v1/plugins");
  // Sample mode signs the first made-up person in.
  if (r.status() === 401) { await request.get("/signin/start?next=/app/"); r = await request.get("/api/v1/plugins"); }
  const doc = await r.json();
  return doc.plugins.filter((p: { id: string }) => p.id.startsWith("yard-")).length;
}

/** Plugs the twenty in for the calling file's tests, and takes them out after them. */
export function withCrowd() {
  let server: Server;
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    server = createServer((req, res) => {
      req.resume();
      const [, id, path] = /^\/(yard-\d\d)(\/v1\/[^?]*)/.exec(req.url || "") || [];
      const n = TOOLS.findIndex((t) => t.id === id);
      const isPage = !!path?.startsWith("/v1/pages/");
      if (isPage && hanging.has(id)) return;   // the console gives up on it at its own deadline
      const doc = n < 0 ? null : answer(TOOLS[n], n, path);
      setTimeout(() => {
        res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
        res.end(JSON.stringify(doc || { message: "no such page" }));
      }, isPage ? late.get(id) || 0 : 0);
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    const base = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/";
    for (const t of TOOLS) writeFileSync(file(t.id), JSON.stringify({ id: t.id, base_url: base + t.id }));
    await expect.poll(() => pluggedIn(request), { timeout: 45_000 }).toBe(COUNT);
  });
  test.beforeEach(() => { hanging.clear(); late.clear(); });
  test.afterAll(async ({ request }) => {
    for (const t of TOOLS) rmSync(file(t.id), { force: true });
    await expect.poll(() => pluggedIn(request), { timeout: 45_000 }).toBe(0);
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });
}
