import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatView } from "@/components/blocks/chat";
import { OwnPills } from "@/components/blocks/header-pills";
import { haystack, listRows } from "@/components/blocks/list-search";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { DetailView, FormView, ListView, SummaryView } from "@/components/blocks/plugin-kit";
import { CHOICES_MAX, cleanPage, FIELDS_MAX, LINES_MAX, PARTS_MAX, SERIES_MAX } from "@/lib/page-shape";
import { cleanPlanAnswer, type ChatDoc, type PageDoc, type PlanAnswer } from "@/lib/plugins";
import { PartBoundary } from "@/shell/ErrorBoundary";
import { ToastProvider } from "@/shell/toast";

// A made-up tool, Loom, that sends garbage or far too much beside a good one, Lamps:
// its own page says so in plain words; Home, the menu, the search box and Lamps stay.

const broken = vi.hoisted(() => ({ timeline: false }));
vi.mock("@/components/blocks/timeline", async (original) => {
  const real = await original<typeof import("@/components/blocks/timeline")>();
  return { ...real, Timeline24: (p: Parameters<typeof real.Timeline24>[0]) => {
    if (broken.timeline) throw new Error("a fault nobody thought of");
    return real.Timeline24(p);
  } };
});
afterEach(() => { broken.timeline = false; vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const at = "2026-12-19T01:00:00Z", to = "2026-12-19T02:00:00Z";
const go = { key: "go", label: "Go", plan: { action: "go" }, undo: "Undo it", confirm_name: "loom" };
const button = { label: "Open", open: "/v1/pages/one", action: go };
const page = (kind: string, rest: object) => ({ kind, title: "Loom", line: "Cloth", ...rest });
const panel = (kind: string, rest: object) => [kind, page("summary", { board: [{ widths: [1], panels: [{ kind, key: "k", title: "T", label: "L", ...rest }] }] })];
const seg = { label: "a", value: 2, tone: "ok", ink: "c1", display: "2" };
const DOCS: Record<string, unknown> = {
  summary: page("summary", {
    hero: { label: "Yards", value: 3, unit: "m", of: 9, tone: "ok", line: "l", series: [1, 2], window: "w", tiles: [{ label: "a", value: 1 }] },
    headline: { text: "t", line: "l", tone: "ok" }, meters: [{ key: "m", label: "a", value: 1, of: 2, ink: "c1", tone: "ok", context: "c" }],
    asks: { count: 1, title: "t", line: "l", tone: "ok" }, head: { needs: 1, fresh: { text: "t", tone: "ok", details: "d" }, check: { text: "t", action: go }, refresh: { label: "Refresh", source: "/v1/pages/one", reading: false } },
    lists: [{ key: "l", title: "t", style: "bars", empty: "e", rows: [{ key: "r", title: "t", line: "l", side: "s", ink: "c1", flag: { label: "f", tone: "ok" }, open: "/v1/pages/one" }] }],
    timeline: { title: "t", lanes: [{ key: "a", label: "a", ink: "c1", spans: [{ from: at, to, what: "w", ink: "c1", tone: "ok" }] }], totals: [{ label: "a", value: 1 }] } }),
  figures: page("summary", {
    cards: [{ label: "a", value: 1, unit: "u", tone: "ok", of: 2, context: "c", series: [1, 2], details: "d" }], bar: [{ label: "a", value: 1, tone: "ok" }],
    charts: [{ key: "c", title: "t", unit: "u", kind: "bar", window: "w", series: [{ label: "a", tone: "ok", points: [["2026-12-18", 1], ["2026-12-19", 2]] }], limit: { value: 3, label: "l" } }],
    checks: [{ label: "a", tone: "ok", line: "l", at, details: "d" }], activity: [{ at, what: "w", tone: "ok", details: "d" }] }),
  list: page("list", { search: { placeholder: "p" }, noun: { one: "bolt", many: "bolts" }, filters: [{ key: "colour", label: "Colour", values: ["red"] }], actions: [go],
    rows: [{ key: "a", title: "t", status: "s", tone: "ok", busy: "Weaving", line: "l", side: "s", ink: "c1", open: "/v1/pages/one", action: go, words: "w", details: "d",
      flag: { label: "f", tone: "ok" }, facets: { colour: "red" }, tags: [{ key: "a", value: "b" }], rich: { figures: [{ label: "a", value: 1 }], facets: ["colour"] } }] }),
  detail: page("detail", { status: "s", tone: "ok", facts: [{ label: "a", value: "v", copy: true, details: "d", group: "g", group_line: "l" }], history: [{ at, what: "w" }],
    actions: [go], links: [{ key: "a", label: "l", url: "https://example.com/", details: "d" }, { key: "b", label: "m", open: "/v1/pages/one" }] }),
  form: page("form", { chips: ["a", { label: "b", details: "d" }], chips_label: "c", submit: { label: "Plan", plan: { action: "go" } }, fields: [
    { key: "name", label: "Name", kind: "text", suggest: "{size}-x", placeholder: "p", help: "h", group: "g", group_line: "l", default: "d" },
    { key: "size", label: "Size", kind: "choice", choices: [{ value: "a", label: "A", short: "a" }, "b"], required: true, search: true, allow_other: true, default: "a" },
    { key: "note", label: "Note", kind: "text", vary: { field: "size", values: { a: { label: "L", help: "h", placeholder: "p", default: "d", required: true } } } },
    { key: "many", label: "Many", kind: "choices", choices: ["a", "b"], default: ["a"], width: "half", more: true },
    { key: "n", label: "N", kind: "number", default: 2 }, { key: "on", label: "On", kind: "check", default: true },
    { key: "tags", label: "Tags", kind: "list", pairs: true, hint: "h", quick_keys: ["k"], add_label: "Add", key_label: "K", value_label: "V",
      rows: [{ key: "owner", value: "v", locked: true, from: "size", choices: ["a", { value: "b", label: "B" }] }] }] }),
  chat: page("chat", { status: "s", lines: [{ at, who: "owner", text: "t", status: "s", updates: ["u"] }], updates: ["u"],
    cards: [{ id: "a", kind: "q", job: "j", project: "p", title: "t", text: "t", choices: ["a", "b"], pick: 1, words: true, more: 2 }] }),
  ...Object.fromEntries([
    panel("hero", { value: 1, unit: "u", line: "l", range: "a", legend: "g", ranges: [{ key: "a", label: "a", line: "l", series: [1, 2], from: "f", to: "t", forecast: { points: [2, 3], label: "l", end: "e" } }],
      status: { over: "o", title: "t", segments: [seg], line: "l", tone: "ok", button } }),
    panel("stat", { value: 1, unit: "u", of: 2, line: "l", tone: "ok", button, change: { direction: "up", label: "c" }, meter: { value: 1, of: 2, tone: "ok" } }),
    panel("split", { segments: [seg], line: "l" }), panel("figures", { corner: "c", corner_tone: "ok", rows: [{ label: "a", line: "l", figure: "1", tone: "ok", button }], button }),
    panel("ranked", { pick: "a", switch: [{ key: "a", label: "a", title: "t", empty: "e", rows: [{ key: "a", label: "a", value: 1, display: "1", open: "/v1/pages/one", line: "l", ink: "c1" }] }] }),
    panel("trend", { pill: "p", items: [{ key: "a", title: "t", line: "l", series: [1, 2] }], paid: { line: "l", price: "p", button } }),
    panel("tile", { value: 1, of: 2, corner: "c", line: "l", tone: "ok", series: [1, 2], ink: "c1", segments: [seg], pop: { title: "t", rows: [{ panels: [{ kind: "note", title: "n" }] }] } }),
    panel("budget", { spent: 1, forecast: 2, of: 3, line: "l", tone: "ok" }), panel("note", { over: "o", line: "l" }),
    panel("stacked", { corner: "c", from: "f", to: "t", start: "s", end: "e", series: [{ label: "a", ink: "c1", points: [1, 2] }] }),
    panel("lanes", { max: 9, ticks: [{ at: 1, label: "1" }], zone: { from: 5, label: "z", tone: "ok" }, rows: [{ label: "a", value: 1, display: "1", size: 2, ink: "c1", tone: "ok" }] }),
    panel("bars", { corner: "c", switches: [{ key: "s", label: "s", pick: "a", items: [{ key: "a", label: "a" }, { key: "b", label: "b" }] }], views: [{ when: { s: "a" }, readouts: [{ value: 1, unit: "u", line: "l" }],
      columns: [{ label: "a", value: 1, ghost: 2, display: "1", open: "/v1/pages/one", parts: [{ label: "p", value: 1, ink: "c1" }] }], axis: ["a"], legend: [{ label: "a", ghost: true }], line: "l" }] }),
    panel("segbars", { names: ["n"], items: [{ label: "a", tone: "ok", open: "/v1/pages/one", segments: [seg] }] }), panel("cards", { items: [{ title: "t", line: "l", button, figures: [{ value: 1, line: "l" }] }] }),
    panel("events", { corner: "c", items: [{ text: "t", at, tone: "ok", details: "d" }] }), panel("timeline", { sub: "s", lanes: [{ key: "a", label: "a", spans: [{ from: at, to }] }], totals: [{ label: "a", value: 1 }] }),
    panel("kpis", { note: "n", charts: "/v1/pages/c", items: [{ key: "a", label: "a", value: 1, unit: "u", tone: "ok", line: "l", series: [1, 2], warn: 1, metric: "m" }] }),
  ]),
};

type Path = (string | number)[];
/** Every place in a page (the first item stands for its list). */
function* places(v: unknown, at: Path = []): Generator<Path> {
  if (at.length) yield at;
  if (Array.isArray(v)) { for (const i of v.keys()) if (i === 0 || typeof v[i] === "object") yield* places(v[i], [...at, i]); }
  else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) yield* places(x, [...at, k]);
}
function put(doc: unknown, path: Path, garbage: unknown): unknown {
  const copy = structuredClone(doc);
  let o = copy as Record<string | number, unknown>;
  for (const k of path.slice(0, -1)) o = o[k] as typeof o;
  o[path[path.length - 1]] = garbage;
  return copy;
}
const GARBAGE = [null, "", "x", -1, 1e308, true, [], [null], [[1]], { a: { b: 1 } }, ["x"], "constructor", "__proto__", "9999999-99-99T00:00:00Z"];

const nothing = () => {};
const draw = (d: PageDoc) => render(
  <QueryClientProvider client={new QueryClient()}><ToastProvider><MemoryRouter>
    {d.head && <OwnPills head={d.head} run={nothing} />}
    {d.kind === "summary" && <SummaryView doc={d} plugin="loom" run={nothing} />}
    {d.kind === "list" && <ListView doc={d} plugin="loom" run={nothing} />}
    {d.kind === "detail" && <DetailView doc={d} plugin="loom" run={nothing} />}
    {d.kind === "form" && <FormView doc={d} onSubmit={nothing} />}
    {d.kind === "chat" && <ChatView doc={d as unknown as ChatDoc} plugin="loom" tab="talk" pluginName="Loom" />}
  </MemoryRouter></ToastProvider></QueryClientProvider>);

describe("garbage in every place of every kind of page", () => {
  it.each(Object.keys(DOCS))("%s: still drawn, with no technical words", (name) => {
    vi.spyOn(console, "error").mockImplementation(nothing);
    mockApi({});
    const wrong: string[] = [];
    for (const path of places(DOCS[name])) for (const g of GARBAGE) {
      const what = `${path.join(".")} = ${JSON.stringify(g)}`;
      try {
        const d = cleanPage(put(DOCS[name], path, g));
        if (!d) continue;   // the page says it cannot be read (pages-coverage.test.tsx)
        listRows(d).forEach(haystack);
        const odd = draw(d).container.innerHTML.match(/.{0,40}(\[object Object\]|undefined|NaN|Infinity|Invalid Date|native code).{0,20}/);
        if (odd) wrong.push(`${what}: ${odd[0]}`);
      } catch (e) { wrong.push(`${what}: ${(e as Error).message.slice(0, 90)}`); }
      cleanup();
    }
    expect(wrong).toEqual([]);
  }, 60_000);
});

const tool = (id: string, label: string) => ({ id, name: label, version: "1.0.0", answering: true, section: { label },
  tabs: [{ key: "overview", label: label + " overview", kind: "summary", source: "/v1/pages/overview" }],
  request_types: [{ key: "new", label: "New " + label.toLowerCase(), form: "/v1/forms/new" }], agents: [], now_checks: [] });
const LAMPS = { kind: "summary", title: "Lamps overview", cards: [{ label: "Lamps on", value: 3 }] };
const world = (loom: Answer, more: Record<string, Answer> = {}) => mockApi({
  "/api/v1/plugins": { plugins: [tool("lamps", "Lamps"), tool("loom", "Loom")], registered: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
  "/api/v1/plugins/lamps/pages/overview": LAMPS, "/api/v1/plugins/loom/pages/overview": loom, ...more });
const menu = () => screen.getByRole("navigation", { name: "Main" });

describe("one tool's fault stays with it", () => {
  it.each([["words", { title: { a: 1 }, line: { a: 1 }, submit: { label: { a: 1 } }, chips: [{ label: { a: 1 } }], fields: [{ key: "a", label: "Colour", vary: { field: "a", values: { "": { label: { a: 1 } } } } }] }, /^Colour/],
    ["a list", [1], "The tool sent a form the console cannot read."]])(
    "a form opened from the search box whose words are %s: the menu and the page stay", async (_, form, said) => {
      vi.spyOn(console, "error").mockImplementation(nothing);
      world(LAMPS, { "/api/v1/plugins/loom/forms/new": form });
      openAt("/settings/appearance");
      await waitFor(() => expect(within(menu()).getByRole("link", { name: "Loom" })).toBeInTheDocument());
      await userEvent.keyboard("{Control>}k{/Control}");
      await userEvent.type(screen.getByRole("combobox"), "new loom{Enter}");
      expect(await within(await screen.findByRole("dialog")).findByText(said)).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/object Object/);
      expect(within(screen.getByRole("navigation", { name: "Main", hidden: true })).getByRole("link", { name: "Lamps", hidden: true })).toBeInTheDocument();
    });

  it("a card on Home that cannot be drawn says so in its place; the other cards and the menu stay, and it comes back", async () => {
    vi.spyOn(console, "error").mockImplementation(nothing);
    broken.timeline = true;
    world({ kind: "summary", title: "Loom", cards: [{ label: "Yards", value: 7 }], timeline: { lanes: [{ key: "a", label: "Weaving", spans: [] }] } });
    openAt("/");
    const card = await screen.findByLabelText("Last 24 hours");
    expect(card).toHaveTextContent("This card could not be drawn.");
    expect(await screen.findByText("Lamps on")).toBeInTheDocument();
    expect(screen.getByText("Yards")).toBeInTheDocument();
    expect(screen.queryByText("This page didn’t open")).toBeNull();
    expect(within(menu()).getByRole("link", { name: "Lamps" })).toBeInTheDocument();
    broken.timeline = false;
    await userEvent.click(screen.getByRole("button", { name: "Customize" }));   // anything that draws Home again
    expect(await screen.findByText(/Weaving/)).toBeInTheDocument();
    expect(screen.queryByText("This card could not be drawn.")).toBeNull();
  });

  it("a part is tried again only when what is around it is drawn again", () => {
    vi.spyOn(console, "error").mockImplementation(nothing);
    const Part = ({ ok }: { ok: boolean }) => { if (!ok) throw new Error("no"); return <p>drawn</p>; };
    const { rerender } = render(<PartBoundary fallback="instead"><Part ok={false} /></PartBoundary>);
    expect(screen.getByText("instead")).toBeInTheDocument();
    rerender(<PartBoundary fallback="instead"><Part ok /></PartBoundary>);
    expect(screen.getByText("drawn")).toBeInTheDocument();
  });
});

describe("far too much", () => {
  const many = <T,>(n: number, of: (i: number) => T) => Array.from({ length: n }, (_, i) => of(i));
  const LONG = "This page is too long to show whole. Part of what the tool sent is left out.";

  it("a page of 60,000 health checks draws a bounded part and says so, and Home stays", async () => {
    const loom = { kind: "summary", title: "Loom overview", checks: many(60_000, (i) => ({ label: "c" + i })) };
    expect(cleanPage(loom)!.checks).toHaveLength(PARTS_MAX);
    world({ ...loom, checks: loom.checks.slice(0, 60_000) });
    openAt("/p/loom/overview");
    expect(await screen.findByText(LONG, undefined, { timeout: 20_000 })).toBeInTheDocument();
    expect(within(menu()).getByRole("link", { name: "Lamps" })).toBeInTheDocument();
  }, 60_000);

  it("parts inside parts count together, and panels count for more", () => {
    const d = cleanPage({ kind: "summary", board: many(300, () => ({ panels: many(300, () => ({ kind: "note", title: "n" })) })) })!;
    expect(d.board!.reduce((n, r) => n + r.panels.length, 0)).toBeLessThanOrEqual(500);
    expect(d.tooLong).toBe(true);
  });

  it("long lists that are drawn a screen at a time are kept whole", () => {
    const d = cleanPage({ kind: "list", title: "Bolts", rows: many(12_000, (i) => ({ key: "k" + i, title: "t", tags: [{ key: "a", value: "b" }] })) })!;
    expect(d.rows).toHaveLength(12_000);
    expect(d.tooLong).toBeUndefined();
  });

  it("readings and chat lines keep the newest; a million numbers in a stacked chart still draw", () => {
    const points = many(400_000, (i) => i);
    const d = cleanPage({ kind: "summary", title: "Loom", board: [{ panels: [{ kind: "stacked", title: "Cloth", series: [{ label: "a", points }] }] }] })!;
    const kept = (d.board![0].panels[0] as unknown as { series: { points: number[] }[] }).series[0].points;
    expect([kept.length, kept[kept.length - 1]]).toEqual([SERIES_MAX, 399_999]);
    draw(d);
    expect(screen.getByText("Cloth")).toBeInTheDocument();
    const chat = cleanPage({ kind: "chat", lines: many(2_000, (i) => ({ text: "line " + i })) }) as unknown as ChatDoc;
    expect([chat.lines!.length, chat.lines![LINES_MAX - 1].text]).toEqual([LINES_MAX, "line 1999"]);
  });

  it("a form's fields and choices, and a plan's notes, are bounded", () => {
    const d = cleanPage({ kind: "form", fields: [{ key: "a", label: "A", kind: "choice", choices: many(9_000, String) }, ...many(900, (i) => ({ key: "k" + i, label: "L" }))] })!;
    expect([d.fields!.length, d.fields![0].choices!.length, d.tooLong]).toEqual([FIELDS_MAX, CHOICES_MAX, true]);
    const plan = cleanPlanAnswer({ status: "planned", plan: {}, notes: many(900, (i) => "n" + i) } as PlanAnswer);
    expect([plan.notes!.length, plan.notes![500]]).toEqual([501, "and 400 more notes"]);
  });

  it("only the console marks a page too long", () => {
    expect(cleanPage({ kind: "summary", title: "x", tooLong: true })!.tooLong).toBeUndefined();
  });
});
