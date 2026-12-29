import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { drawn, goWhole, pluginsDir } from "./kit";

// The stand-in "Canals (test)": long words and large numbers on every kind of page, for the tests that walk every page
// (narrow-screens.spec.ts, print.spec.ts). PAGES is every page to walk; a new page goes there.

const file = join(pluginsDir, "canals.json");
let server: Server;
/** Words swapped in the answers the stand-in sends (withCanals' choice for the calling file): names in every answer,
 *  words in all but its manifest (which the console holds to its own limits). */
let swaps: [string, string][] = [];
let renames: [string, string][] = [];

export const WORD = "arn:aws:s3:::northern-canal-water-levels-archive-eu-west-2";
export const LINE = "The lock keeper's readings for the northern canal, kept for seven years and read once a month by the water board.";
const inks = ["c1", "c2", "c3", "c4", "c5", "c6"];
const days = Array.from({ length: 14 }, (_, i) => "2026-12-" + String(i + 1).padStart(2, "0"));
const many = [3, 5, 4, 8, 9, 12, 11, 14, 15, 13, 18, 21, 20, 24].map((v) => v * 1234.5);
const tab = (key: string, label: string, kind: string) => ({ key, label, who: ["everyone"], page: { kind, source: "/v1/pages/" + key } });
const page1 = (kind: string, title: string, rest: object = {}) => ({ contract: "v1", kind, title, ...rest });
const action = (label: string) => ({ key: label.toLowerCase().replace(/ /g, "-"), label, plan: { action: "open" } });
const manifest = {
  contract: "v1", id: "canals", name: "Canals (test)", version: "0.0.1", section: { label: "Canals and waterways" },
  settings: { line: LINE, sections: [{ key: "s", label: "Water levels", line: LINE, fields: [
    { key: "region", label: "Backup region for the readings", kind: "choice", default: WORD, choices: [WORD, "other"], help: LINE, needs_aws: true },
    { key: "level", label: "Level", kind: "number", default: 80, min: 0, max: 100, help: LINE }] }] },
  tabs: [tab("overview", "Overview", "summary"), tab("canals", "Canals and locks", "list"), tab("board", "Water levels", "summary"),
    tab("queue", "Waiting boats", "summary"), tab("one", "One canal", "detail"), tab("order", "Order a new lock", "form"), tab("talk", "Ask the keeper", "chat")],
  agents: [{ key: "keeper", label: "Lock keeper", page: "/v1/pages/agents/keeper" }],
};
const PANELS: object[][] = [
  [{ kind: "hero", key: "hero", label: "Water held this month", value: "123,456,789.12", unit: "cubic metres at today's rate", range: "30d",
    ranges: ["7d", "30d", "90d"].map((k) => ({ key: k, label: k, line: LINE, series: many, from: "30 days ago", to: "today" })),
    status: { segments: inks.map((ink, i) => ({ label: "northern-canal-" + i, ink })), over: "Biggest change", title: WORD, line: LINE } }],
  [{ kind: "stat", key: "s1", label: "Estimated water bill", value: "$1,234,567.89", of: "$2,000,000.00" },
    { kind: "stat", key: "s2", label: "Locks in use", value: 1234567, unit: "locks" },
    { kind: "split", key: "split", title: "Where the water goes", segments: inks.map((ink, i) => ({ label: "northern-canal-water-levels-" + i, value: 1234 * (i + 1), ink, display: "$" + 1234567 * (i + 1) })) }],
  [{ kind: "figures", key: "figures", title: "What to put right first", corner: "$1,234,567.89 / mo", rows: [
    { label: WORD, line: LINE, figure: "-$1,234,567", tone: "attention", button: { label: "Repair plan", action: action("Repair plan") } },
    { label: "Gate left open", line: "northern canal", figure: "-3", button: { label: "Review", open: "/v1/pages/one" } }] }],
  [{ kind: "ranked", key: "ranked", switch: ["Growth", "Cost", "Boats"].map((l) => ({ key: l, label: l, title: l + " by canal",
    rows: inks.map((ink, i) => ({ label: i ? "northern-canal-" + i : WORD, value: 99 - i, display: "+1,234,567 boats", ink })) })) },
    { kind: "trend", key: "trend", title: "Boats", items: [{ key: "a", title: "northern-canal-water-levels", line: LINE, series: many }] }],
  ["a", "b", "c", "d"].map((k) => ({ kind: "tile", key: "t" + k, label: "Month forecast", value: "$1,234,567", of: "$2,000,000", corner: "+16.6%", series: many, line: "+$4,300.00 on last month",
    pop: { title: "Month forecast " + k, value: "$1,234,567", unit: "forecast for December", line: LINE, rows: [{ panels: [{ kind: "figures", key: "f", title: "Parts", rows: [{ label: WORD, line: LINE, figure: "$1,234,567" }] }] }] } })),
  [{ kind: "stacked", key: "stacked", title: "What was added", from: "Nov 18", to: "today", start: "+$0.00", end: "+$1,234,567",
    series: inks.map((ink, i) => ({ label: i ? "northern-canal-" + i : WORD, ink, points: many })) }],
  [{ kind: "lanes", key: "lanes", title: "Days since each lock was opened", max: 240, zone: { from: 90, label: "forgotten after 90 days" },
    ticks: [0, 30, 60, 90, 120, 180, 240].map((at) => ({ at, label: at + "d" })),
    rows: inks.map((ink, i) => ({ label: i ? "northern-canal-" + i : WORD, value: i * 48, display: i * 48 + "d", size: 20, ink })) }],
  [{ kind: "bars", key: "bars", title: "Boats, last 24 hours", corner: "Live", views: [{
    readouts: [1, 2, 3, 4].map((i) => ({ value: "+1,234,567", unit: "boats", line: "reaches two million at this pace " + i })),
    columns: Array.from({ length: 24 }, (_, i) => ({ label: String(i).padStart(2, "0") + ":00", value: 900 + i * 31, display: i % 12 ? undefined : "1,234" })),
    legend: [{ label: "Boats" }, { label: "Same day last year", ghost: true }], line: LINE }] }],
  [{ kind: "segbars", key: "segbars", title: "Every lock, four checks each", names: ["Own circuit", "Watertight", "Inspected", "Staffed"],
    items: inks.map((_, i) => ({ label: i ? "northern-canal-" + i : WORD, segments: ["Own circuit", "Watertight", "Inspected", "Staffed"].map((label) => ({ label, tone: "ok" })) })) }],
  [{ kind: "cards", key: "cards", title: "Forgotten locks", items: [0, 1, 2].map((i) => ({ title: i ? "northern-canal-" + i : WORD, line: LINE,
    figures: [{ value: 1234, line: "days since opened" }, { value: "$1,234,567.89", line: "a month" }, { value: "$1,000,000", line: "saved if removed" }],
    button: { label: "Plan it", primary: true, action: action("Plan it") } })) }],
  [{ kind: "events", key: "events", title: "Recent activity", corner: "90 days", items: [0, 1, 2].map((i) => ({ at: "14 Dec, 21:1" + i, text: i ? LINE : WORD })) }],
  [{ kind: "timeline", key: "timeline", title: "Opening times", lanes: [{ key: "n", label: "northern-canal-water-levels-1", busy: [] }] }],
  [{ kind: "kpis", key: "kpis", title: "Health, use", note: "last 24 hours", items: [0, 1, 2, 3, 4].map((i) => ({ key: "k" + i, label: "Water through the gate", value: 1234567.89, unit: "m³/s", line: "highest 2,345,678.9", series: many })) }],
];
const details = page1("detail", WORD, { status: "Open to boats", tone: "ok", line: LINE,
  facts: [{ label: "Canal", value: WORD }, { label: "Commands", value: "canals open " + WORD + " --now\ncanals close", copy: true, details: "open it, close it" },
    { label: "Address", value: "https://canals.example.com/" + WORD, copy: true }, { label: "Keeper's own notes about this lock", value: LINE }, { label: "Last opened", value: "2026-12-14T21:10:00Z" },
    // Folded rows (contract `fold: true`): closed at first, the label and what it is for; pressed, the whole text opens.
    { label: "Address for the water board's apps", value: "https://canals.example.com/" + WORD + "/readings/report.csv", copy: true, fold: true, details: LINE, group: "For apps and scripts" },
    { label: "Commands for the keeper's terminal", value: "canals open " + WORD + " --region eu-west-2 --now\ncanals close " + WORD, copy: true, fold: true, details: "Open the lock, close it. Sign in first.", group: "For apps and scripts" },
    { label: "Who can open it", value: LINE, fold: true, details: "The keepers and the water board.", group: "For apps and scripts" }],
  history: [{ at: "2026-12-14T21:10:00Z", what: LINE }],
  actions: ["Change settings", "Set water levels", "Set event notifications", "Open the gate", "Remove"].map(action),
  links: [{ key: "w", label: "The water board's page for this canal", url: "https://example.com/" + WORD, new_window: true, details: "example.com" },
    { key: "r", label: "How to reach it", open: "/v1/pages/one", details: LINE }] });
const answers: Record<string, unknown> = {
  "/v1/plugin.json": manifest,
  "/v1/health": { ok: true },
  "/v1/status": { tone: "attention", line: LINE, numbers: [{ label: "Locks in use", value: 1234567 }, { label: "Estimated bill", value: "$1,234,567.89" }, { label: "Boats", value: 1234567, unit: "a day" }] },
  "/v1/needs": { items: [{ id: "q1", kind: "question", title: "Open " + WORD + "?", text: LINE, why: LINE, options: ["Open it now", "Wait for the keeper", "Ask the water board first"], choices: ["Open it now", "Wait for the keeper"] }] },
  "/v1/agents": { agents: [{ key: "keeper", tone: "ok", line: LINE }] },
  "/v1/settings": { values: { region: WORD, level: 80 }, waiting: { region: LINE }, status: [{ label: "The keeper's account", tone: "attention", line: LINE, details: WORD }] },
  "/v1/pages/overview": page1("summary", "Canal overview", { line: LINE,
    hero: { label: "Boats through the locks", value: 123456789, of: 200000000, tone: "ok", window: "Every lock, last 14 days", line: LINE, series: many,
      tiles: [{ label: "Water used this month", value: 1234567, unit: "m³" }, { label: "Keepers", value: 12, of: 14 }, { label: "To repair", value: 3 }] },
    cards: [1, 2, 3, 4].map((i) => ({ label: "Estimated water bill " + i, value: 1234567.89, unit: "a month", context: "+16.6% on last month", series: many })),
    bar: inks.map((_, i) => ({ label: "northern-canal-" + i, value: 1000 * (i + 1), tone: i ? "ok" : "attention" })),
    charts: [{ key: "c", title: "Water through every gate", unit: "m³", window: "Daily average, last 14 days", limit: { value: 30000, label: "Limit set by the water board" },
      series: ["northern-canal-water-levels", "southern-canal-water-levels"].map((label, k) => ({ label, points: days.map((d, i) => [d, many[i] / (k + 1)]) })) }],
    checks: [{ label: "Every gate answers the keeper", tone: "attention", line: LINE, at: "2026-12-15T03:00:00Z", details: WORD }],
    activity: [{ at: "2026-12-14T21:10:00Z", what: WORD, tone: "attention" }, { at: "2026-12-14T18:02:00Z", what: LINE, tone: "ok" }] }),
  "/v1/pages/canals": page1("list", "Canals and locks", { line: LINE, search: { placeholder: "Search canals by name, keeper or tag" }, noun: { one: "canal", many: "canals" },
    actions: [{ key: "new", label: "New canal", form: "/v1/pages/order", primary: true }, { key: "import", label: "Bring in a canal", form: "/v1/pages/order" }, { key: "scan", label: "Look for new canals", form: "/v1/pages/order" }],
    filters: ["Keeper", "Status", "Region", "Water board"].map((label) => ({ key: label.toLowerCase().replace(" ", "_"), label })),
    rows: [0, 1, 2, 3].map((i) => ({ key: "k" + i, title: i ? "northern-canal-" + i : WORD, status: "Open to boats", tone: "ok", line: LINE, side: "$1,234.56 a month", open: "/v1/pages/one", details: WORD,
      flag: { label: "Not inspected this year", tone: "attention" }, facets: { keeper: "Lena Fischer", status: "Open to boats", region: "eu-west-2", water_board: "North" },
      ...(i % 2 ? { rich: { figures: [{ label: "Water", value: "1,234,567 m³" }, { label: "Boats", value: "1,234" }], facets: ["keeper", "region"] } } : {}),
      action: action("Plan inspection") })) }),
  "/v1/pages/board": page1("summary", "Water levels", { line: LINE, board: PANELS.map((panels) => ({ panels })) }),
  "/v1/pages/queue": page1("summary", "Waiting boats", { headline: { text: "Three boats wait at the northern lock and nobody is there to open it", line: LINE, tone: "attention" },
    meters: [1, 2].map((i) => ({ key: "m" + i, label: "northern-canal-water-levels-" + i, value: 3, of: 12, ink: "c1", context: LINE })),
    asks: { count: 3, title: "Questions from the keeper", line: LINE },
    lists: ["bars", "dots"].map((style) => ({ key: style, title: "Boats " + style, style, rows: [0, 1].map((i) => ({ key: "r" + i, title: i ? "Boat " + i : WORD, line: LINE, side: "since 10:05 UTC, 35 min", ink: "c2", flag: { label: "Late", tone: "attention" }, open: "/v1/pages/one" })) })) }),
  "/v1/pages/one": details,
  "/v1/pages/order": page1("form", "Order a new lock", { line: LINE, chips: ["Watertight", "Inspected every year", { label: "Night limit", details: LINE }],
    fields: [{ key: "where", label: "Where it goes", kind: "choice", required: true, search: true, allow_other: true, choices: [{ value: "a", label: WORD }, { value: "b", label: "North" }], help: LINE },
      { key: "size", label: "Size", kind: "choice", default: "a", choices: ["a", "b", "c", "d"].map((v) => ({ value: v, label: "Wide enough for " + v })) },
      { key: "name", label: "Lock name", kind: "text", default: WORD, help: LINE }, { key: "gates", label: "Gates", kind: "number", default: 2 },
      { key: "tags", label: "Tags", kind: "list", pairs: true, default: "owner=", rows: [{ key: "Owner", value: "", locked: true }, { key: "cost-centre-of-the-board", value: "" }], add_label: "Add tag" }],
    submit: { label: "Show the plan", plan: { action: "order" } } }),
  "/v1/pages/talk": page1("chat", "Ask the keeper", { send: "/v1/pages/talk/send", messages: [{ role: "user", text: WORD }, { role: "assistant", text: LINE + " " + WORD }] }),
  "/v1/pages/agents/keeper": page1("summary", "Lock keeper", { line: LINE, cards: [{ label: "Locks answering", value: 1234567, of: 2000000 }],
    how: { steps: [{ title: "Wake up", line: LINE }, { title: WORD, line: LINE }], never: [LINE] },
    runs: [{ key: "now", title: WORD, status: "Running", tone: "ok", running: true, at: "2026-12-15T03:00:00Z", peek: "/v1/pages/one" }],
    activity: [{ at: "2026-12-15T03:00:00Z", what: WORD, tone: "ok" }] }),
};

/** "in" once the console shows the stand-in, else why it does not (the console's own reasons). */
async function plugged(request: APIRequestContext): Promise<string> {
  let r = await request.get("/api/v1/plugins");
  // Sample mode signs the first made-up person in.
  if (r.status() === 401) { await request.get("/signin/start?next=/app/"); r = await request.get("/api/v1/plugins"); }
  expect(r.status()).toBe(200);
  const doc = await r.json();
  if (doc.plugins.some((p: { id: string }) => p.id === "canals")) return "in";
  return (doc.registered || []).find((p: { id: string }) => p.id === "canals")?.reasons?.join("; ") || "out";
}

/** Plugs the stand-in in for the calling file's tests, and takes it out after them. `words` swaps text in the pages'
 *  answers (e.g. WORD and LINE for far longer ones), `names` in every answer, the manifest too, so a file can walk the
 *  same pages with other words. */
export function withCanals(words: Record<string, string> = {}, names: Record<string, string> = {}) {
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    swaps = Object.entries(words);
    renames = Object.entries(names);
    server = createServer((req, res) => {
      req.resume();
      const doc = req.url === "/v1/plan" ? { status: "planned", plan: {}, summary: [WORD, LINE], cost: LINE, notes: [WORD], confirm_name: WORD }
        : answers[(req.url || "").split("?")[0]];
      res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
      let text = JSON.stringify(doc || { message: "no such page" });
      for (const [from, to] of [...renames, ...(req.url === "/v1/plugin.json" ? [] : swaps)]) text = text.split(JSON.stringify(from).slice(1, -1)).join(JSON.stringify(to).slice(1, -1));
      res.end(text);
    });
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    writeFileSync(file, JSON.stringify({ id: "canals", base_url: "http://127.0.0.1:" + (server.address() as AddressInfo).port, manifest: "/v1/plugin.json" }));
    await expect.poll(() => plugged(request), { timeout: 45_000 }).toBe("in");
  });

  test.afterAll(async ({ request }) => {
    rmSync(file, { force: true });
    await expect.poll(() => plugged(request), { timeout: 45_000 }).toBe("out");
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });
}

/** What does not fit the screen: a page or box that scrolls sideways (commands to copy may), words cut off with no dots,
 *  words squeezed into a column a few letters wide, and a number broken over two lines. */
export const faults = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const wide = document.documentElement.clientWidth;
  const say = (e: Element) => e.tagName.toLowerCase() + " \"" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 50) + "\" ." + String(e.getAttribute("class")).slice(0, 90);
  if (document.documentElement.scrollWidth > wide) out.push("the page scrolls sideways: " + document.documentElement.scrollWidth + " of " + wide);
  const open = document.querySelectorAll("[role=dialog]");
  const root = open.length ? open[open.length - 1] : document.body;
  for (const e of root.querySelectorAll<HTMLElement>("*")) {
    if (e.closest("pre, code, svg, .sr-only, [aria-hidden=true], input, textarea, select") || !e.checkVisibility()) continue;
    if (e.closest("thead")?.clientWidth === 1) continue;   // a folded table's head, kept for screen readers only
    const s = getComputedStyle(e);
    if (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) out.push("scrolls sideways: " + say(e));
    for (const n of e.childNodes) {
      if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      const b = r.getBoundingClientRect();
      if (!b.width) continue;
      if (b.width < 60 && r.getClientRects().length > 4) out.push("squeezed: " + say(e));
      if (/^\s*[-+$]*[\d,.]+\s*$/.test(n.textContent) && r.getClientRects().length > 1) out.push("number broken in two: " + say(e));
      let right = wide, left = 0, dots = false;
      for (let p: HTMLElement | null = e; p && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p), pb = p.getBoundingClientRect();
        if (ps.textOverflow === "ellipsis" && ps.overflowX !== "visible") dots = true;
        if (ps.overflowX !== "visible") { right = Math.min(right, pb.right); left = Math.max(left, pb.left); }
        if (ps.position === "fixed") break;
      }
      if (!dots && (b.right > right + 1 || b.left < left - 1)) out.push("cut off: " + say(e));
    }
  }
  return [...new Set(out)];
});

/** What large type or a low window breaks, beside faults(): words cut at the top or bottom, words running out of their
 *  button, words lying over other words, and bars or a pop-up's own head and foot that leave no room to read.
 *
 *  One kind of cut text is meant and passes: a box that shows a set number of lines
 *  and hides the rest (line-clamp), ONLY when (1) every shown line is whole, measured, and there are as many as the box
 *  asks for, and (2) a "more" button sits beside it and pressing it shows the same text whole, with no line cut; the
 *  check presses it, measures, and presses it shut again. A clamp with no such button, with a shown line cut, or whose
 *  "more" leaves text cut is reported as cut, like every other cut text.
 *
 *  A name in the side menu passes without a "more": a row is one link, so when every shown
 *  line is whole and the title on the name or its row has the full name, that title is the way to read it. Nowhere else. */
export const crowded = (page: Page) => page.evaluate(async () => {
  const out: string[] = [];
  /** Per box that shows a set number of lines: the lines seen in it, whether each is whole, and how many lie hidden under it. */
  const clamps = new Map<HTMLElement, { e: Element; spans: [number, number][]; whole: boolean; under: number }>();
  const say = (e: Element) => e.tagName.toLowerCase() + " \"" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 50) + "\" ." + String(e.getAttribute("class")).slice(0, 90);
  const open = document.querySelectorAll("[role=dialog]");
  const root = open.length ? open[open.length - 1] : document.body;
  const bits: { e: Element; layer: Element; l: number; r: number; t: number; b: number }[] = [];
  for (const e of root.querySelectorAll<HTMLElement>("*")) {
    if (e.closest(".sr-only, textarea, select, title") || !e.checkVisibility({ opacityProperty: true })) continue;
    if (e.closest("thead")?.clientWidth === 1) continue;
    for (const n of e.childNodes) {
      if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      let layer: Element = document.body;
      let L = -1e9, R = 1e9, T = -1e9, B = 1e9, scrolls = false, hidT = -1e9, hidB = 1e9;
      let clamp: HTMLElement | null = null;
      for (let p: HTMLElement | null = e; p && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p), pb = p.getBoundingClientRect();
        if (ps.overflowX !== "visible") { L = Math.max(L, pb.left); R = Math.min(R, pb.right); }
        if (ps.overflowY !== "visible") { T = Math.max(T, pb.top); B = Math.min(B, pb.bottom); }
        if (/auto|scroll/.test(ps.overflowY)) scrolls = true;
        // The nearest box that shows a set number of lines: its lines are sorted below, one by one.
        const clamping = !clamp && !scrolls && ps.overflowY === "hidden" && parseInt(ps.webkitLineClamp) > 0;
        if (clamping) clamp = p;
        else if (!scrolls && ps.overflowY === "hidden") { hidT = Math.max(hidT, pb.top); hidB = Math.min(hidB, pb.bottom); }
        if (/fixed|sticky/.test(ps.position)) { layer = p; break; }
      }
      const cb = clamp?.getBoundingClientRect();
      const held = clamp ? clamps.get(clamp) ?? { e, spans: [], whole: true, under: 0 } : null;
      if (clamp && held) clamps.set(clamp, held);
      const button = e.closest("button, a, [role=button]");
      const box = button && getComputedStyle(button).display !== "inline" ? button.getBoundingClientRect() : null;
      for (const c of range.getClientRects()) {
        if (c.width < 1) continue;
        // A line's box is taller than its letters: a fifth off each end is what is seen of it.
        const t = c.top + c.height * 0.2, b = c.bottom - c.height * 0.2;
        if (cb && held) {
          // A line that lies wholly under the box is one the clamp hides: nothing of it is seen. Whether hiding it is
          // right ("more" beside it, and it works) is asked once the page has been read.
          if (c.top >= cb.bottom - 1) { held.under++; continue; }
          // A line in the box: seen, so cut by the box like by any other (as before), and whole only if all of it is in.
          held.spans.push([c.top, c.bottom]);
          if (c.top < cb.top - 0.5 || c.bottom > cb.bottom + 0.5) held.whole = false;
          if (t < cb.top - 1 || b > cb.bottom + 1) out.push("cut at the top or bottom: " + say(e));
        }
        if (t < hidT - 1 || b > hidB + 1) out.push("cut at the top or bottom: " + say(e));
        if (box && (t < box.top - 1 || b > box.bottom + 1)) out.push("runs out of its button: " + say(e));
        const bit = { e, layer, l: Math.max(c.left, L), r: Math.min(c.right, R), t: Math.max(t, T), b: Math.min(b, B) };
        if (bit.r - bit.l > 2 && bit.b - bit.t > 2) bits.push(bit);
      }
    }
  }
  bits.sort((x, y) => x.t - y.t);
  for (let i = 0; i < bits.length; i++) for (let j = i + 1; j < bits.length && bits[j].t < bits[i].b - 2; j++) {
    const x = bits[i], y = bits[j];
    if (x.layer !== y.layer || x.e === y.e) continue;
    if (Math.min(x.r, y.r) - Math.max(x.l, y.l) > 2 && Math.min(x.b, y.b) - y.t > 2) out.push("lies over other words: " + say(x.e) + " and " + say(y.e));
  }
  const high = window.innerHeight;
  if (open.length) {
    const b = root.getBoundingClientRect();
    if (b.top < -1 || b.bottom > high + 1) out.push("the pop-up is higher than the screen: " + Math.round(b.top) + " to " + Math.round(b.bottom) + " of " + high);
    for (const s of root.querySelectorAll<HTMLElement>("*")) {
      if (/auto|scroll/.test(getComputedStyle(s).overflowY) && s.scrollHeight > s.clientHeight + 1 && s.clientHeight < Math.min(120, high * 0.3) && !s.closest("textarea, pre, code"))
        out.push("only " + s.clientHeight + " of " + s.scrollHeight + " to read in: " + say(s));
    }
  } else {
    let bars = 0;
    for (const s of document.querySelectorAll("header, nav[aria-label=Sections]"))
      if (/fixed|sticky/.test(getComputedStyle(s).position)) bars += s.getBoundingClientRect().height;
    if (bars > high * 0.36) out.push("bars take " + Math.round(bars) + " of " + high);
  }
  // The boxes that hide lines on purpose. Each must pass both parts, or it is cut text like any other.
  const norm = (t: string | null) => (t || "").replace(/\s+/g, " ").trim();
  const wait = () => new Promise<void>((done) => setTimeout(done, 20));
  /** How many lines: spans (top, bottom) that share most of their height are one line. */
  const count = (spans: [number, number][]) => {
    const lines: [number, number][] = [];
    for (const [t, b] of [...spans].sort((x, y) => x[0] - y[0])) {
      const last = lines[lines.length - 1];
      if (last && Math.min(last[1], b) - t > (b - t) / 2) last[1] = Math.max(last[1], b); else lines.push([t, b]);
    }
    return lines.length;
  };
  /** The words of a row that are not its buttons, each line measured against every box above it that hides what sticks
   *  out (a clamp too: nothing is let through here). "" when all of `text` is there and no line is cut. */
  const cutIn = (row: Element, text: string, more: number): string => {
    const walk = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
    const spans: [number, number][] = [];
    const wide = document.documentElement.clientWidth;
    let words = "";
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const e = n.parentElement;
      if (!e || e.closest("button") || !n.textContent?.trim()) continue;
      if (e.closest(".sr-only, [aria-hidden=true]") || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      words += n.textContent;
      let L = 0, R = wide, hidT = -1e9, hidB = 1e9, scrolls = false;
      for (let p: HTMLElement | null = e; p && p !== document.body; p = p.parentElement) {
        const ps = getComputedStyle(p), pb = p.getBoundingClientRect();
        if (ps.overflowX !== "visible") { L = Math.max(L, pb.left); R = Math.min(R, pb.right); }
        if (/auto|scroll/.test(ps.overflowY)) scrolls = true;
        if (!scrolls && ps.overflowY !== "visible") { hidT = Math.max(hidT, pb.top); hidB = Math.min(hidB, pb.bottom); }
        if (p.scrollHeight > p.clientHeight + 1 && ps.overflowY === "hidden" && p.contains(row) === false) return "a box of it hides " + (p.scrollHeight - p.clientHeight) + " px";
        if (/fixed|sticky/.test(ps.position)) break;
      }
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const c of range.getClientRects()) {
        if (c.width < 1) continue;
        if (c.top + c.height * 0.2 < hidT - 1 || c.bottom - c.height * 0.2 > hidB + 1) return "a line is cut at the top or bottom";
        if (c.left < L - 1 || c.right > R + 1) return "a line is cut at the side";
        spans.push([c.top, c.bottom]);
      }
    }
    if (norm(words) !== text) return "not the same text: \"" + norm(words).slice(0, 40) + "\"";
    if (count(spans) <= more) return "only " + count(spans) + " lines, no more than before";
    return "";
  };
  for (const [clamp, held] of clamps) {
    if (!held.under) continue;
    const refuse = (why: string) => out.push("cut at the top or bottom: " + say(held.e) + " (" + why + ")");
    const asked = parseInt(getComputedStyle(clamp).webkitLineClamp), shown = count(held.spans);
    if (!held.whole || shown !== asked) { refuse("the " + shown + " shown of " + asked + " lines are not whole"); continue; }
    if (clamp.closest(".side-menu-list") && norm(clamp.closest("[title]")?.getAttribute("title") ?? "").startsWith(norm(clamp.textContent))) continue;
    const row = clamp.parentElement;
    const button = (open: boolean) => [...(row?.children ?? [])].find((b): b is HTMLButtonElement => b instanceof HTMLButtonElement && !b.disabled
      && b.getAttribute("aria-expanded") === String(open) && b.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && b.getBoundingClientRect().width > 1);
    const more = button(false);
    if (!row || !more || norm(more.textContent) !== "more") { refuse("no \"more\" button beside it"); continue; }
    const text = norm(clamp.textContent);
    more.click();
    for (let i = 0; i < 100 && !button(true); i++) await wait();
    const less = button(true);
    if (!less) { refuse("\"more\" opened nothing"); continue; }
    await wait();
    const why = cutIn(row, text, shown);
    less.click();
    for (let i = 0; i < 100 && !button(false); i++) await wait();
    if (why) refuse("after \"more\": " + why);
    else if (!button(false)) refuse("\"more\" did not shut again");
  }
  return [...new Set(out)];
});

/** Controls, pictures, tables and code whose box runs past the screen or past a box that hides what sticks out. What sits in
 *  a box that scrolls sideways may be wider than it: a table, code and a command to copy do. */
export const outside = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const wide = document.documentElement.clientWidth;
  const say = (e: Element) => e.tagName.toLowerCase() + " \"" + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 50) + "\" ." + String(e.getAttribute("class")).slice(0, 90);
  const open = document.querySelectorAll("[role=dialog], [role=menu]");
  const root = open.length ? open[open.length - 1] : document.body;
  const parts = "button, a[href], input, select, textarea, summary, img, svg, table, pre, code, [role=tab], [role=option], [role=menuitemcheckbox], [role=meter], [role=status], [role=alert]";
  for (const e of [root, ...root.querySelectorAll(parts)]) {
    if (e.closest(".sr-only") || e.parentElement?.closest("svg") || !e.checkVisibility({ opacityProperty: true })) continue;
    if (e.closest("thead")?.clientWidth === 1) continue;   // a folded table's head, kept for screen readers only
    const b = e.getBoundingClientRect();
    if (b.width < 2 || b.height < 2) continue;
    let left = 0, right = wide, scrolls = false;
    if (getComputedStyle(e).position !== "fixed") for (let p = e.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/auto|scroll/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 1) { scrolls = true; break; }
      if (s.overflowX !== "visible") { const o = p.getBoundingClientRect(); left = Math.max(left, o.left); right = Math.min(right, o.right); }
      if (s.position === "fixed") break;
    }
    if (!scrolls && (b.left < left - 1 || b.right > right + 1)) out.push("runs outside: " + Math.round(b.left) + " to " + Math.round(b.right) + " of " + Math.round(left) + " to " + Math.round(right) + ": " + say(e));
  }
  return [...new Set(out)];
});

/** Words trimmed with dots (one line or a few) whose whole text is not in a title on the trimmed box or around it once
 *  the pointer is over it; read-only boxes whose value is wider than the box count too. */
export const unreadable = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const norm = (t: string) => t.replace(/\s+/g, " ").trim();
  const say = (e: Element) => e.tagName.toLowerCase() + " \"" + norm((e as HTMLElement).innerText || (e as HTMLInputElement).value || "").slice(0, 50) + "\" ." + String(e.getAttribute("class")).slice(0, 90);
  const open = document.querySelectorAll("[role=dialog]");
  const root = open.length ? open[open.length - 1] : document.body;
  for (const e of root.querySelectorAll<HTMLElement>("*")) {
    if (e.closest("svg, .sr-only") || !e.checkVisibility()) continue;
    const s = getComputedStyle(e);
    const field = e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement;
    if (field && !(e.readOnly || e.disabled)) continue;
    const wide = e.scrollWidth > e.clientWidth + 1, high = e.scrollHeight > e.clientHeight + 1;
    const cut = (field && wide) || (s.textOverflow === "ellipsis" && s.overflowX !== "visible" && wide)
      || (s.webkitLineClamp !== "none" && s.webkitLineClamp !== "" && high);
    if (!cut) continue;
    const full = norm(field ? (e as HTMLInputElement).value : e.innerText);
    if (!full) continue;
    e.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    let ok = false;
    for (let p: HTMLElement | null = e; p && p !== document.body && !ok; p = p.parentElement) ok = norm(p.title || "").includes(full);
    if (!ok) out.push("trimmed, no whole text on hover: " + say(e) + (e.title ? " (title " + e.title.slice(0, 40) + ")" : ""));
  }
  return [...new Set(out)];
});

/** A sheet of paper: A4 less the 12 mm margins of print.css, at 96 dots an inch. */
export const A4 = { width: 703, height: 1032 };

/** What may not be on paper, and what must be: read with the page laid out as on an A4 sheet. */
export const onPaper = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const seen = (e: Element) => e.checkVisibility() && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1;
  const say = (e: Element) => e.tagName.toLowerCase() + " " + (e.getAttribute("aria-label") || e.textContent || "").trim().slice(0, 50);
  for (const e of document.querySelectorAll("aside, header, nav, [data-testid=toast], [data-testid=sheet-dim]")) if (seen(e)) out.push("on paper: " + say(e));
  for (const e of document.querySelectorAll("body *")) {
    if (!seen(e)) continue;
    const s = getComputedStyle(e);
    if (s.position === "fixed" || s.position === "sticky") out.push("stuck to the sheet: " + say(e));
    if (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 && !e.matches("textarea")) out.push("cut short: " + say(e));
  }
  if (![...document.querySelectorAll(".sample-banner")].some((e) => seen(e) && /Sample data/.test(e.textContent || ""))) out.push("no sample banner");
  return out;
});

/** The charts that can be seen: how many drawings (not icons) and their names. */
export const charts = (page: Page) => page.evaluate(() => [...document.querySelectorAll("main svg[role=img], main [role=img], main [role=meter]")]
  .filter((e) => e.checkVisibility() && e.getBoundingClientRect().width > 1).map((e) => e.getAttribute("aria-label")).sort());

export const PAGES = ["/", "/services", "/settings/tags", "/settings/naming", "/settings/updates", "/settings/appearance", "/settings/tools/lamps",
  "/settings/tools/canals", "/agents/lamps/lamp-check", "/agents/canals/keeper", "/p/lamps/lamps", "/p/lamps/lamps-overview", "/p/lamps/energy", "/p/lamps/chat",
  "/p/pumps/pumps", "/p/pumps/pump-health", "/p/canals/overview", "/p/canals/canals", "/p/canals/board", "/p/canals/queue", "/p/canals/one", "/p/canals/order", "/p/canals/talk"];

/** Pop-ups: the page, then what to press, one after another. */
export const CARDS: [string, RegExp[]][] = [
  ["/", [/^Customize$/]], ["/", [/^You:/]], ["/", [/^See the options:/]], ["/", [/^Search or jump to/]], ["/services", [/^Now:/]],
  ["/settings/tags", [/^Edit cost-center$/]], ["/settings/tags", [/^Add a tag$/]], ["/settings/naming", [/^Edit S3 bucket$/]],
  ["/settings/tools/lamps", [/^Edit House$/]], ["/settings/tools/canals", [/^Edit Water levels$/]],
  ["/agents/lamps/lamp-check", [/^Peek at/]], ["/p/lamps/lamps", [/^New lamp$/]], ["/p/lamps/lamps", [/^Plan switch$/]],
  ["/p/lamps/energy", [/^Month forecast/]], ["/p/lamps/energy", [/^Lamp hours/]], ["/p/lamps/energy", [/^Forgotten/]], ["/p/lamps/energy", [/^Safety/]], ["/p/lamps/energy", [/^Charts over time/]],
  ["/p/canals/board", [/^Month forecast/]], ["/p/canals/canals", [/^arn:aws/]], ["/p/canals/canals", [/^New canal$/]], ["/p/canals/canals", [/^Plan inspection$/]],
];

/** Pop-ups at a computer's width: the page, then the button to press. */
export const DESK_CARDS: [string, RegExp][] = [["/", /^Customize$/], ["/", /^See the options:/], ["/services", /^Now:/], ["/settings/tags", /^Edit cost-center$/],
  ["/settings/naming", /^Edit S3 bucket$/], ["/settings/tools/lamps", /^Edit House$/], ["/agents/lamps/lamp-check", /^Peek at/],
  ["/p/lamps/lamps", /^New lamp$/], ["/p/lamps/lamps", /^Plan switch$/], ["/p/lamps/lamps", /^Study/], ["/p/lamps/lamps", /^Filter by Status/],
  ["/p/lamps/energy", /^Month forecast/], ["/p/lamps/energy", /^Charts over time/], ["/p/pumps/pumps", /^North pump/],
  ["/p/canals/canals", /^arn:aws/], ["/p/canals/canals", /^New canal$/], ["/p/canals/canals", /^Plan inspection$/]];

export async function ready(page: Page, path: string) {
  await goWhole(page, "/app" + path, () => expect(page.locator("main h1").first()).toBeVisible());
  await expect(page.getByRole("main").getByText(/^Loading/)).toHaveCount(0);
}

/** Counts the questions the page has open; call it once, before the page is opened. Counted inside the page, so another
 *  page starts at none: a question dropped by leaving a page never reports its end. */
export const countRequests = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { asking: number; asked: number }, ask = window.fetch;
  w.asking = w.asked = 0;
  window.fetch = (...a) => { w.asking++; w.asked++; return ask(...a).finally(() => { w.asking--; w.asked++; }); };
});

/** Waits until every question the page asked has its answer, a pop-up's own included. `networkidle` cannot say so after a
 *  click: once a page has been idle, it is reported idle at once. Quiet for 100 ms and nothing left to draw: an answer may lead to a new
 *  question, and does so as it is drawn. */
export async function settled(page: Page) {
  await expect(async () => {
    const before = await page.evaluate(async () => {
      const w = window as unknown as { asking?: number; asked?: number }, was = w.asked;
      if (w.asking === 0) await new Promise((go) => setTimeout(go, 100));
      return { open: w.asking, new: w.asked !== was, asked: w.asked };
    });
    expect(before.open, before.open + " questions open").toBe(0);
    expect(before.new, "a question came meanwhile").toBe(false);
    await drawn(page);
    expect(await page.evaluate(() => (window as unknown as { asked?: number }).asked), "a question came as it was drawn").toBe(before.asked);
  }).toPass({ intervals: [20], timeout: 15_000 });
}

/** A pop-up card or menu has loaded before it is looked at: every question it asked is answered and it says "Loading" no
 *  more. Needs `countRequests` before the page was opened. */
export async function cardLoaded(page: Page) {
  await settled(page);
  await expect(page.locator("[role=dialog], [role=menu]").last().getByText(/^Loading/)).toHaveCount(0);
}
