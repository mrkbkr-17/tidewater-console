import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { PAGE_ROWS } from "@/components/blocks/list-search";
import { cleanPage } from "@/lib/page-shape";

// Plug-in page rendering with a made-up tool, Kiln: every page kind with
// empty data, a tool that fails or sends what is not a page, parts of the wrong shape, and very long values.
// A tool's odd part is left out and the rest of the page still draws; it never ends in "This page didn’t open".

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TABS = ["overview:summary", "pots:list", "pot:detail", "glaze:form", "ask:chat"].map((s) => {
  const [key, kind] = s.split(":");
  return { key, label: key[0].toUpperCase() + key.slice(1), kind, source: `/v1/pages/${key}` };
});
const TOOL = { id: "kiln", name: "Kiln", version: "1.0.0", answering: true, section: { label: "Kiln" }, tabs: TABS,
  request_types: [], agents: [{ key: "firer", label: "Firer" }], now_checks: [] };
const AGENT = { plugin: "kiln", key: "firer", label: "Firer", tone: "ok", line: "Fires at night", last_run: null, next_run: null,
  tab: null, count: null, page: "/v1/pages/agents/firer" };
const PAGE = (key: string) => `/api/v1/plugins/kiln/pages/${key}`;
const L = "x".repeat(4000);

function world(pages: Record<string, Answer>, extra: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [AGENT] }, "/api/v1/catalog": { tools: [] },
    ...Object.fromEntries(Object.entries(pages).map(([k, v]) => [PAGE(k), v])), ...extra,
  });
}
/** Opens a tab and waits for its title; fails if the page could not be drawn. */
async function open(tab: string, title: string | RegExp) {
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  openAt(`/p/kiln/${tab}`);
  await screen.findByRole("heading", { level: 1, name: title });
  await waitFor(() => expect(screen.queryByText(/Loading/)).toBeNull());
  expect(screen.queryByText("This page didn’t open")).toBeNull();
  return err;
}
const notDrawnFail = () => expect(screen.queryByText("This page didn’t open")).toBeNull();

describe("empty data", () => {
  it("a summary page with only its title draws the title and says there is nothing yet", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview" } });
    await open("overview", "Kiln overview");
    expect(screen.getByText(/From Kiln/)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Links" })).toBeNull();
    expect(screen.queryByTestId("queue-parts")).toBeNull();
    expect(screen.queryByTestId("board")).toBeNull();
    expect(screen.getByText("Kiln has nothing to show on this page yet.")).toBeInTheDocument();
  });

  it("a summary page with empty lists of every part draws nothing broken", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", cards: [], bar: [], charts: [], checks: [], activity: [],
      meters: [], lists: [], links: [], actions: [], timeline: { lanes: [] }, board: [] } });
    await open("overview", "Kiln overview");
    expect(screen.queryByTestId("board")).toBeNull();
    expect(screen.queryByText("Last 24 hours")).toBeNull();
  });

  it("a bar of zeros is not drawn (no division by nothing); its parts are named with their 0", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", bar: [{ label: "Cold", value: 0, tone: "idle" }] } });
    await open("overview", "Kiln overview");
    expect(screen.getByText("Cold")).toHaveTextContent("Cold0");
    expect(screen.queryByRole("img", { name: /Cold/ })).toBeNull();
  });

  it("a short list with no rows says its own empty words, or Nothing here just now, and what happens next", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", lists: [
      { key: "now", title: "Firing now", rows: [], empty: "Nothing in the kiln." }, { key: "next", title: "Up next", rows: [] }] } });
    await open("overview", "Kiln overview");
    expect(screen.getByText("Nothing in the kiln.")).toBeInTheDocument();
    expect(screen.getByText("Nothing here just now.")).toBeInTheDocument();
    expect(screen.getAllByText(/^Nothing to do: it fills in by itself/)).toHaveLength(2);
  });

  it("a chart with no readings says so", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", charts: [{ key: "t", title: "Heat", series: [{ label: "C", points: [] }] }] } });
    await open("overview", "Kiln overview");
    expect(screen.getByText("No readings yet.")).toBeInTheDocument();
  });

  it("a list with no rows says the tool's empty words, or Nothing yet, and no search box", async () => {
    world({ pots: { kind: "list", title: "Pots", rows: [], empty: "No pots fired yet." } });
    await open("pots", "Pots");
    expect(screen.getByText("No pots fired yet.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });

  it("a list with no rows field at all says the tool has none, and what to do", async () => {
    world({ pots: { kind: "list", title: "Pots" } });
    await open("pots", "Pots");
    expect(screen.getByText("The tool has no rows to list yet.")).toBeInTheDocument();
    expect(screen.getByText(/Operate in the menu/)).toBeInTheDocument();
  });

  it("a detail page with no facts draws its status and actions only", async () => {
    world({ pot: { kind: "detail", title: "Vase", status: "Cooling", tone: "attention",
      actions: [{ key: "unload", label: "Unload", plan: { action: "unload" } }] } });
    await open("pot", "Vase");
    expect(screen.getByText("Cooling")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unload" })).toBeInTheDocument();
    expect(screen.queryByText("History")).toBeNull();
  });

  it("a chat page with nothing said invites a first message", async () => {
    world({ ask: { kind: "chat", title: "Ask the kiln" } });
    await open("ask", "Ask the kiln");
    expect(screen.getByText("Nothing said yet. Ask Kiln something below.")).toBeInTheDocument();
    expect(screen.queryByText("Waiting for you")).toBeNull();
  });

  it("a form with no fields still draws its button", async () => {
    world({ glaze: { kind: "form", title: "New glaze", fields: [], submit: { label: "Show the plan", plan: { action: "glaze" } } } });
    await open("glaze", "New glaze");
    expect(screen.getByRole("button", { name: "Show the plan" })).toBeInTheDocument();
  });

  it("a board whose hero is empty shows its title and button only", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", board: [
      { panels: [{ kind: "hero", key: "h", label: "Pots fired", empty: { title: "No pots yet", line: "Fire one to start." } }] },
      { panels: [{ kind: "stat", key: "s", label: "Heat", value: 900 }] }] } });
    await open("overview", "Kiln overview");
    expect(screen.getByText("No pots yet")).toBeInTheDocument();
    expect(screen.queryByText("Heat")).toBeNull();
  });

  it("board panels with no values say a dash, not a zero, and a ranked panel with no rows says so", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", board: [{ panels: [
      { kind: "stat", key: "s", label: "Heat", value: null },
      { kind: "ranked", key: "r", switch: [{ key: "a", label: "Size", title: "Biggest pots", rows: [] }] }] }] } });
    await open("overview", "Kiln overview");
    expect(within(screen.getByLabelText("Heat")).getByText("—")).toBeInTheDocument();
    expect(screen.getByText("Nothing to rank yet.")).toBeInTheDocument();
  });

  it("an agent page with no steps or runs: no How it works tab, and no runs said so", async () => {
    world({ "agents/firer": { kind: "summary", title: "Firer" } });
    openAt("/agents/kiln/firer?tab=how");
    await userEvent.click(await screen.findByRole("tab", { name: "Activity" }));
    expect(screen.queryByRole("tab", { name: "How it works" })).toBeNull();
    expect(screen.getByText("No runs reported.")).toBeInTheDocument();
  });
});

describe("errors", () => {
  it.each(["it did not answer", "it took too long to answer", "it did not answer with JSON",
    "it did not accept the console's signed call (its token or clock may not match the console's)",
    "it answered with too much"])("keeps the tab and shows the proxy error when %s", async reason => {
    world({ pots: () => ({ status: 502, body: { error: `Kiln: ${reason}` } }) });
    await open("pots", "Pots");
    expect(screen.getByRole("alert")).toHaveTextContent(`Kiln: ${reason}`);
  });

  it.each([null, { open: "/v1/pages/../settings" }, { open: "/v1/pages/%2e./settings" },
    { open: "/v1/pages/a%2Fb" }, { open: "/v1/pages/" }, { open: "/v1/pages/x", url: "https://example.com" },
    { url: "https:///example.com" }, { url: "https://example.com:@elsewhere.test" }, { url: "https://[" },
    { url: "javascript:alert(1)" }])("warns without drawing a broken link %j", async target => {
    world({ overview: { kind: "summary", title: "Kiln overview", links: [target && { label: "Broken", ...target }] } });
    await open("overview", "Kiln overview");
    expect(screen.getByRole("alert")).toHaveTextContent("links the console cannot open");
    expect(screen.queryByText(/Broken/)).toBeNull();
  });

  it("a page that fails at the tool says so in words, under the tab's own name", async () => {
    world({ pots: () => ({ status: 502, body: { error: "Kiln did not answer in time." } }) });
    openAt("/p/kiln/pots");
    expect(await screen.findByRole("alert")).toHaveTextContent("Kiln did not answer in time.");
    expect(screen.getByRole("heading", { level: 1, name: "Pots" })).toBeInTheDocument();
  });

  it.each([["a list", []], ["words", "hello"], ["a number", 7], ["no kind", { title: "Pots" }],
    ["a kind that is no word", { kind: "A gallery", title: "Pots" }], ["null", null]])(
    "a page that is %s says the tool sent a page the console cannot read", async (_, doc) => {
      world({ pots: doc });
      openAt("/p/kiln/pots");
      expect(await screen.findByRole("alert")).toHaveTextContent("The tool sent a page the console cannot read.");
      notDrawnFail();
    });

  it("an object where words belong leaves that part out; the page title falls back to the tab's", async () => {
    world({ overview: { kind: "summary", title: { text: "Kiln" }, line: ["hot"], cards: [{ label: "Fired pots", value: 3 }] } });
    await open("overview", "Overview");
    expect(screen.getByText("Fired pots")).toBeInTheDocument();
    expect(screen.queryByText("[object Object]")).toBeNull();
  });

  it("every summary part of the wrong shape is left out and the good ones draw", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview",
      cards: [null, 5, { label: "Odd", value: { x: 1 } }, { label: "Fired pots", value: 3, series: "up" }, { label: "Heat", value: 900, series: [1, "x", 3] }],
      bar: [{ label: "Hot", value: "x", tone: "ok" }, null, { label: "Cold", value: 2, tone: "nope" }],
      charts: [{ key: "c", title: "Broken chart", series: null }, { key: "t", title: "Heat chart", series: [{ label: "C", points: [null, ["2026-12-16", 4], ["2026-12-17", "x"]] }] }],
      checks: [null, { label: { a: 1 }, tone: "ok", line: "x" }, { label: "Door shut", tone: "zzz", line: 5 }],
      activity: [{ at: 5, what: { x: 1 } }, { at: "2026-12-17T01:00:00Z", what: "Fired a vase" }],
      headline: { text: { a: 1 } }, meters: { a: 1 }, asks: { count: "x", title: null },
      lists: [{ key: "l", title: "Firing now", rows: [null, { key: "a", title: { b: 1 } }, { key: "b", title: "Bowl" }] }, { key: "m", title: "Bad", rows: "x" }],
      timeline: { lanes: [{ key: "a", label: "Kiln one", spans: [null, { from: "bad", to: "bad" }] }] },
      head: { needs: "x", fresh: { text: { a: 1 } } }, links: { a: 1 }, actions: [null, { key: "a", label: { b: 1 } }, { key: "go", label: "Fire", plan: { action: "fire" } }] } });
    await open("overview", "Kiln overview");
    expect(screen.getByText("Fired pots")).toBeInTheDocument();
    expect(screen.getByText("Heat")).toBeInTheDocument();
    // Sent, but no number: named with a dash, never left out.
    expect(screen.getByText("Odd").closest(".kpi-card")).toHaveTextContent("Odd—No value yet.");
    expect(screen.getByText("Cold")).toBeInTheDocument();
    expect(screen.getByText("Hot").closest("li")).toHaveTextContent("Hot—");
    expect(screen.queryByText("Broken chart")).toBeNull();
    expect(screen.getByLabelText("Heat chart")).toBeInTheDocument();
    expect(screen.getByText("Door shut")).toBeInTheDocument();
    expect(screen.getByText("Fired a vase")).toBeInTheDocument();
    expect(screen.queryByTestId("headline")).toBeNull();
    expect(screen.getByText("Bowl")).toBeInTheDocument();
    expect(screen.getByText("Firing now")).toBeInTheDocument();
    expect(screen.getByText("Bad")).toBeInTheDocument();
    expect(screen.getByText("Kiln one")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Fire" })).toBeInTheDocument();
    expect(screen.queryByText("[object Object]")).toBeNull();
  });

  it("odd board rows and panels are left out; the good panels draw", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", board: [null, { panels: null }, { panels: [null, { kind: "zzz" },
      { kind: "stat", key: "odd", label: { a: 1 }, value: 1 }, { kind: "stat", key: "s", label: "Heat", value: { b: 2 }, meter: { value: "x", of: 4 } },
      { kind: "hero", key: "h", label: "Fired", value: 12, ranges: [{ key: "r", label: "7d", series: "x" }, { key: "w", label: "30d", series: [1, "x", 3, null, 5] }] },
      { kind: "split", key: "sp", title: "Glazes", segments: null }, { kind: "figures", key: "f", title: "Costs", rows: [null, { label: "Gas", figure: { a: 1 } }] },
      { kind: "ranked", key: "rk", switch: null }, { kind: "trend", key: "t", title: "Use", items: [null, { title: "Kiln one", series: "x" }] },
      { kind: "timeline", key: "tl", lanes: "x" }] }] } });
    await open("overview", "Kiln overview");
    expect(screen.getByLabelText("Heat")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Heat")).getByText("—")).toBeInTheDocument();
    expect(screen.getByTestId("hero-value")).toHaveTextContent("12");
    // The 7d range had no series to draw and was left out: one range, no switch, its line drawn.
    expect(screen.queryByRole("group", { name: "Fired: range" })).toBeNull();
    expect(screen.getByRole("img", { name: "Fired, 30d" })).toBeInTheDocument();
    expect(screen.getByLabelText("Glazes")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Costs")).getByText("Gas")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Use")).getByText("Kiln one")).toBeInTheDocument();
    expect(screen.queryByText("[object Object]")).toBeNull();
  });

  it("odd list rows, filters, nouns and actions are left out; the good rows draw and search", async () => {
    world({ pots: { kind: "list", title: "Pots", noun: "pot", search: "yes", filters: [null, "y", { key: "clay", label: "Clay" }, { a: 1 }],
      rows: [null, 5, { key: { a: 1 }, title: "No key" }, { key: "v", title: "Vase", status: { c: 1 }, tone: "zz", flag: "x", facets: "x", tags: 5, action: "x" },
        { key: "b", title: "Bowl", status: "Fired", tone: "ok", facets: { clay: "stoneware" } }, { key: "b", title: "Bowl again", status: "Fired", tone: "ok" }] } });
    await open("pots", "Pots");
    expect(screen.getByText("Vase")).toBeInTheDocument();
    expect(screen.getByText("Bowl")).toBeInTheDocument();
    expect(screen.queryByText("No key")).toBeNull();
    expect(screen.queryByText("Bowl again")).toBeNull();
    expect(screen.getByText(/2 rows/)).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox"), "bowl");
    await waitFor(() => expect(screen.queryByText("Vase")).toBeNull());
  });

  it("a row card that fails says so inside the card; one that is not a page says so too", async () => {
    world({ pots: { kind: "list", title: "Pots", rows: [{ key: "v", title: "Vase", status: "", tone: "ok", open: "/v1/pages/pots/vase" },
      { key: "b", title: "Bowl", status: "", tone: "ok", open: "/v1/pages/pots/bowl" }] },
      "pots/vase": () => ({ status: 500, body: { error: "Kiln broke reading the vase." } }), "pots/bowl": ["not a page"] });
    await open("pots", "Pots");
    await userEvent.click(screen.getByRole("button", { name: /Vase/ }));
    expect(await within(screen.getByTestId("sheet")).findByRole("alert")).toHaveTextContent("Kiln broke reading the vase.");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: /Bowl/ }));
    expect(await within(screen.getByTestId("sheet")).findByRole("alert")).toHaveTextContent("cannot read");
  });

  it("odd facts, history and links on a detail page are left out; a fact's object value is shown as data", async () => {
    world({ pot: { kind: "detail", title: "Vase", facts: [null, { label: { a: 1 }, value: 1 }, { label: "Size", value: { h: 30, w: 12 } },
      { label: "Note", value: "x", copy: true, group: { a: 1 } }], history: [null, { at: { a: 1 }, what: 5 }, { at: "2026-12-17T01:00:00Z", what: { a: 1 } }],
      links: [null, { label: "Docs", url: "javascript:alert(1)" }, { label: "Maker", url: "https://example.com/kiln" }] } });
    await open("pot", "Vase");
    expect(screen.getByText('{"h":30,"w":12}')).toBeInTheDocument();
    expect(screen.getByText("Note")).toBeInTheDocument();
    expect(screen.getByText("History")).toBeInTheDocument();
    expect(screen.getByText(/· 5/)).toBeInTheDocument();
    // The fact with no words for a label and the history line with no words are counted.
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
      expect.stringContaining("2 parts of this page can’t be shown"), expect.stringContaining("links the console cannot open")]);
    expect(screen.queryByRole("link", { name: /Docs/ })).toBeNull();
    expect(screen.getByRole("link", { name: /Maker/ })).toHaveAttribute("href", "https://example.com/kiln");
    expect(screen.queryByText("[object Object]")).toBeNull();
  });

  it("a facts or history field that is not a list leaves only that part out", async () => {
    world({ pot: { kind: "detail", title: "Vase", status: "Fired", facts: { a: 1 }, history: "yesterday", charts: "x" } });
    await open("pot", "Vase");
    expect(screen.getByText("Fired")).toBeInTheDocument();
    expect(screen.queryByText("History")).toBeNull();
  });

  it("chat lines and cards of the wrong shape are left out; a card with an odd choice keeps its words, not its numbering", async () => {
    world({ ask: { kind: "chat", title: "Ask the kiln", lines: [null, { who: 5, text: { a: 1 } }, { who: "kiln", text: "Hot now." }],
      cards: [null, { id: "c1", text: { a: 1 } }, { id: "c2", text: "Fire the vase?", choices: ["Yes", { a: 1 }, "No"] },
        { id: "c3", text: "Glaze?", choices: ["Blue", 2] }], updates: "x" } });
    await open("ask", "Ask the kiln");
    expect(screen.getByText("Hot now.")).toBeInTheDocument();
    expect(screen.getByText("Fire the vase?")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Fire the vase?")).queryByRole("list", { name: "Choices" })).toBeNull();
    expect(within(screen.getByLabelText("Glaze?")).getByRole("button", { name: "2. 2" })).toBeInTheDocument();
  });

  it("chat lines or cards that are not lists leave the page drawn", async () => {
    world({ ask: { kind: "chat", title: "Ask the kiln", lines: { a: 1 }, cards: "x" } });
    await open("ask", "Ask the kiln");
    expect(screen.getByText("Nothing said yet. Ask Kiln something below.")).toBeInTheDocument();
  });

  it("form chips of the wrong shape are left out", async () => {
    world({ glaze: { kind: "form", title: "New glaze", chips: [null, { label: { a: 1 } }, "Lead free"], fields: { a: 1 },
      submit: { label: "Show the plan", plan: { action: "glaze" } } } });
    await open("glaze", "New glaze");
    expect(screen.getByText("Lead free")).toBeInTheDocument();
  });

  it("Home's tool card reads the same cleaned page: an odd overview still names its numbers", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", cards: [null, { label: "Fired pots", value: 3 }], hero: { label: "x", value: { a: 1 } } } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    openAt("/");
    expect(await screen.findByText("Fired pots")).toBeInTheDocument();
    notDrawnFail();
  });

  it("Home's tool card says its numbers could not be read when the overview is not a page", async () => {
    world({ overview: "oops" });
    openAt("/");
    expect(await screen.findByTestId("numbers-failed")).toHaveTextContent("The tool sent a page the console cannot read.");
  });

  it("the agent page draws with odd how, runs and activity left out", async () => {
    world({ "agents/firer": { kind: "summary", title: "Firer", how: { steps: [null, { title: { a: 1 } }, { title: "Heat up" }], never: "x" },
      runs: [null, { key: "r1", title: { a: 1 } }, { key: "r2", title: "Night firing", status: "Done", tone: "zz" }], activity: { a: 1 } } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    openAt("/agents/kiln/firer?tab=how");
    expect(await screen.findByText("Heat up")).toBeInTheDocument();
    expect(screen.queryByText("What it never does")).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(screen.getByText("Night firing")).toBeInTheDocument();
    notDrawnFail();
  });
});

describe("agent pages and Peek", () => {
  const RUNS = { kind: "summary", title: "Firer", how: { steps: [{ title: "Heat up", line: "Slowly" }], never: ["Open the door hot"] },
    runs: [{ key: "r1", title: "Night firing", status: "Done", tone: "ok", at: "2026-12-17T01:00:00Z", peek: "/v1/pages/agents/firer/runs/1" },
      { key: "r2", title: "Test firing", status: "Odd", tone: "ok", peek: "/v1/pages/agents/firer/runs/2" }] };

  it("Peek at a run leaves out odd log lines and says when the run is finished", async () => {
    world({ "agents/firer": RUNS, "agents/firer/runs/1": { kind: "detail", title: "Night firing", status: "Done", tone: "ok",
      log: [null, { text: { a: 1 } }, { at: "2026-12-17T01:00:00Z", text: "Heated to 900" }, { text: 1200 }] } });
    openAt("/agents/kiln/firer");
    await userEvent.click(await screen.findByRole("button", { name: "How it works: Firer" }));
    expect(await screen.findByText("Heat up")).toBeInTheDocument();
    expect(screen.getByText("Open the door hot")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    await userEvent.click(screen.getByRole("button", { name: "Peek at Night firing" }));
    const sheet = within(await screen.findByTestId("sheet"));
    expect(await sheet.findByText("Heated to 900")).toBeInTheDocument();
    expect(sheet.getByText("1200")).toBeInTheDocument();
    expect(sheet.getAllByRole("listitem")).toHaveLength(2);
    expect(sheet.getByText("Finished: this is the whole run.")).toBeInTheDocument();
  });

  it("Peek at a run whose page is not a page, or has no log, says so", async () => {
    world({ "agents/firer": RUNS, "agents/firer/runs/1": "running", "agents/firer/runs/2": { kind: "detail", title: "Test firing", log: "x" } });
    openAt("/agents/kiln/firer?tab=activity");
    await userEvent.click(await screen.findByRole("button", { name: "Peek at Night firing" }));
    expect(await within(screen.getByTestId("sheet")).findByRole("alert")).toHaveTextContent("cannot read");
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: "Peek at Test firing" }));
    expect(await within(screen.getByTestId("sheet")).findByText("This run wrote nothing down.")).toBeInTheDocument();
  });
});

describe("long values", () => {
  it("a 4000-letter title, line and row wrap or cut in their place; the row keeps its whole title on hover", async () => {
    world({ pots: { kind: "list", title: L, line: L, rows: [{ key: L, title: L, status: L, tone: "ok", line: L, side: "side", details: L }] } });
    openAt("/p/kiln/pots");
    const h1 = await screen.findByRole("heading", { level: 1 });
    expect(h1).toHaveClass("page-title");
    const titles = await screen.findAllByTitle(L);
    expect(titles[0]).toHaveClass("truncate");
    notDrawnFail();
  });

  it("a long unbroken fact value wraps inside its row", async () => {
    world({ pot: { kind: "detail", title: "Vase", facts: [{ label: "Address", value: L }] } });
    await open("pot", "Vase");
    expect(screen.getByText(L)).toHaveClass("break-words");
  });

  it("10,000 rows draw a page at a time with a count", async () => {
    const rows = Array.from({ length: 10000 }, (_, i) => ({ key: `p${i}`, title: `Pot ${i}`, status: "Fired", tone: "ok" }));
    world({ pots: { kind: "list", title: "Pots", rows, noun: { one: "pot" } } });
    await open("pots", "Pots");
    expect(screen.getByText(/10,?000 pots/)).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Pots" })).getAllByRole("listitem")).toHaveLength(PAGE_ROWS);
    expect(screen.getByRole("button", { name: `Show ${PAGE_ROWS} more of ${10000 - PAGE_ROWS}` })).toBeInTheDocument();
  });

  it("a meter with a huge value is one plain bar, never a segment per unit", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", meters: [{ key: "m", label: "Shelves", value: 1e9, of: 4 }, { key: "n", label: "Racks", value: 3, of: 0 }] } });
    await open("overview", "Kiln overview");
    const m = screen.getByRole("meter", { name: "Shelves: 1,000,000,000 of 4" });
    expect(m.querySelectorAll("i")).toHaveLength(0);
    expect(m.firstElementChild).toHaveStyle({ width: "100%" });
    expect(screen.getByRole("meter", { name: "Racks: 3 of 0" }).querySelectorAll("i")).toHaveLength(3);
  });

  it("big and long numbers are grouped and rounded on a card", async () => {
    world({ overview: { kind: "summary", title: "Kiln overview", cards: [{ label: "Fired", value: 1234567.891, unit: "pots", of: 1e12 }] } });
    await open("overview", "Kiln overview");
    expect(screen.getByText(/1,234,567\.89/)).toBeInTheDocument();
    expect(screen.getByText(/of 1,000,000,000,000/)).toBeInTheDocument();
  });

  it("a long chat message keeps its line breaks and wraps", async () => {
    world({ ask: { kind: "chat", title: "Ask the kiln", lines: [{ who: "kiln", text: `first\n${L}` }] } });
    await open("ask", "Ask the kiln");
    expect(screen.getByText(/first/)).toHaveClass("whitespace-pre-wrap", "break-words");
  });
});

describe("cleanPage", () => {
  it("keeps a good page as it is, extras included", () => {
    const doc = { contract: "v1", kind: "list", title: "Pots", rows: [{ key: "a", title: "A", status: "s", tone: "ok", extra: [1] }], newer: { x: 1 } };
    expect(cleanPage(doc)).toEqual(doc);
  });

  it("is null for what is not a page", () => {
    for (const v of [null, [], "x", 1, {}, { kind: 5 }, { kind: "gallery" }]) expect(cleanPage(v)).toBeNull();
  });

  it("turns numbers into words where words belong and fills a row's status and tone", () => {
    const d = cleanPage({ kind: "list", title: 2026, rows: [{ key: 1, title: 2, tone: "nope" }] })!;
    expect(d.title).toBe("2026");
    expect(d.rows).toEqual([{ key: "1", title: "2", status: "", tone: "idle" }]);
  });

  it("never keeps NaN, Infinity or true as a number or words", () => {
    const d = cleanPage({ kind: "summary", title: true, cards: [{ label: "A", value: Infinity }, { label: "B", value: true }],
      meters: [{ key: "m", label: "M", value: NaN, of: 4 }] })!;
    expect(d.title).toBe("");
    expect(d.cards).toEqual([{ label: "A", value: "" }, { label: "B", value: "" }]);
    expect(d.meters).toEqual([{ key: "m", label: "M", value: null, of: 4 }]);
    expect(d.leftOut).toBeUndefined();
  });

  it("keeps a series in step: an odd day becomes a gap", () => {
    const d = cleanPage({ kind: "summary", title: "T", board: [{ panels: [{ kind: "hero", key: "h", label: "H", value: 1,
      ranges: [{ key: "r", label: "R", series: [1, "x", null, 4] }] }] }] })!;
    expect((d.board![0].panels[0] as { ranges: { series: unknown[] }[] }).ranges[0].series).toEqual([1, null, null, 4]);
  });

  it("gives a board panel with no key one from its label, title or kind", () => {
    const d = cleanPage({ kind: "summary", title: "T", board: [{ panels: [{ kind: "stat", label: "A", value: 1 },
      { kind: "split", title: "B", segments: [] }, { kind: "timeline", lanes: [] }] }] })!;
    expect(d.board![0].panels.map((p) => p.key)).toEqual(["A", "B", "timeline"]);
  });

  it("an action needs a plan or a form; one without a key takes its label", () => {
    const d = cleanPage({ kind: "detail", title: "T", actions: [{ label: "Nothing" }, { label: "Go", plan: { a: 1 } }, { label: "Ask", form: "/v1/forms/x" }] })!;
    expect(d.actions!.map((a) => a.key)).toEqual(["Go", "Ask"]);
  });

  it("a chat page's cards are its questions, a summary's cards its numbers", () => {
    expect(cleanPage({ kind: "chat", title: "C", cards: [{ id: "q", text: "Why?" }, { label: "A", value: 1 }] })!.cards).toEqual([{ id: "q", text: "Why?" }]);
    expect(cleanPage({ kind: "summary", title: "S", cards: [{ id: "q", text: "Why?" }, { label: "A", value: 1 }] })!.cards).toEqual([{ label: "A", value: 1 }]);
  });

  it("search is on, off or a placeholder; tags are an object or key rows", () => {
    expect(cleanPage({ kind: "list", title: "L", search: false })!.search).toBe(false);
    expect(cleanPage({ kind: "list", title: "L", search: { placeholder: { a: 1 } } })!.search).toEqual({});
    const d = cleanPage({ kind: "list", title: "L", rows: [{ key: "a", title: "A", tags: [{ key: "env", value: "dev" }, { value: "x" }] },
      { key: "b", title: "B", tags: { env: "prod" } }] })!;
    expect(d.rows!.map((r) => r.tags)).toEqual([[{ key: "env", value: "dev" }], { env: "prod" }]);
  });
});
