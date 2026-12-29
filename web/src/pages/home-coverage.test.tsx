import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, openNeed } from "@/components/blocks/ops-testkit";
import { Board, SegBar, TrendLine } from "@/components/blocks/board";
import { inkColour } from "@/components/blocks/board-d";
import { Spark } from "@/components/blocks/charts";
import { ChartCard } from "@/components/blocks/dashboard";
import { fmt } from "@/lib/numbers";
import { LAYOUT_KEY, loadLayout } from "@/components/blocks/home-layout";
import { worstTone } from "@/components/blocks/status-box";
import { busyMs } from "@/components/blocks/timeline";
import { formApi, linkUrl, type BoardPanel } from "@/lib/plugins";

// Home, its Needs you feed and the dashboard parts in sample mode: no tool at
// all, many tools at once, and tools that fail. Every tool, number and question here is made up.

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

const tool = (id: string, label: string, extra: Record<string, unknown> = {}) => ({
  id, name: label + " (made up)", version: "1.0.0", answering: true, section: { label },
  tabs: [{ key: "overview", label: label + " overview", kind: "summary", source: "/v1/pages/overview" }],
  request_types: [], agents: [], now_checks: [], ...extra,
});
const reg = (id: string, state = "ok") => ({ id, name: id, state, reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null });
const EMPTY = {
  "/api/v1/plugins": { plugins: [], registered: [], folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/catalog": { tools: [] },
};
const fail = (status = 502, error = "The tool did not answer.") => () => ({ status, body: { error } });

describe("Home's greeting", () => {
  it("only welcomes the admin account, which is nobody's name", async () => {
    mockApi({ ...EMPTY, "/api/v1/me": { ...ADMIN_ME, identity: "owner", person: { id: "owner", name: "admin" } } });
    openAt("/");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(/^Welcome$/);
  });
});

describe("Home with no tool plugged in", () => {
  it("tells the team to add one from the list, with the list below and nothing else to count", async () => {
    mockApi({ ...EMPTY, "/api/v1/catalog": { tools: [
      { id: "lamps", name: "Tidewater Lamps", what: "Made-up lamps.", state: "available", steps: [{ say: "Run it.", command: "lamps up" }] },
    ] } });
    openAt("/");
    expect(await screen.findByText(/No tool is plugged in yet. Add one from the list below/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/^Good (morning|afternoon|evening), Robin$/);
    expect(await screen.findByText("Nothing needs you right now.")).toBeInTheDocument();
    expect(await screen.findByText("No tool reports a Now line yet.")).toBeInTheDocument();
    expect(await screen.findByText("Tidewater Lamps")).toBeInTheDocument();
    expect(document.querySelector('[data-card="numbers"]')).toBeNull();
    expect(document.querySelector('[data-card="timeline"]')).toBeNull();
    expect(screen.queryByTestId("lead-card")).toBeNull();
  });
});

describe("Home while setup is not finished", () => {
  const S3 = { ...tool("buckets", "Amazon S3"), name: "S3 buckets" };
  const step = (more: object) => ({ tool: "buckets", tool_name: "S3 buckets", menu: "Amazon S3", id: "aws-connect", title: "Connect AWS", description: "",
    skippable: false, fields: [], state: "pending", made: [], ...more });
  const show = (steps: object[], phase = "steps", me: object = ADMIN_ME) => {
    sessionStorage.setItem("tw_first_run_shown", "1"); // setup opened by itself once already in this browser session
    mockApi({ ...EMPTY, "/api/v1/me": me, "/api/v1/plugins": { plugins: [S3], registered: [reg("buckets")], folder: null },
      "/api/v1/plugins/buckets/pages/overview": { contract: "v1", kind: "summary", title: "Amazon S3", hero: { label: "Buckets", value: 0 } },
      "/api/v1/setup/steps": { phase, steps, waiting: [], current: null, pending: steps.length } });
    openAt("/");
  };

  it("leads back to setup from Needs you, the tool's card and the header, and never says all clear", async () => {
    show([step({})]);
    const row = await screen.findByTestId("setup-left");
    expect(row).toHaveTextContent("Connect AWS to start using Amazon S3.");
    expect(within(row).getByRole("link", { name: "Finish setup" })).toHaveAttribute("href", "/app/first-run?step=buckets/aws-connect");
    expect(within(await screen.findByLabelText("Amazon S3")).getByRole("link", { name: "Finish setup" })).toHaveAttribute("href", "/app/first-run?step=buckets/aws-connect");
    expect(screen.getByTestId("needs-pill")).toHaveTextContent("Finish setup");
    expect(screen.getByTestId("needs-pill")).toHaveAttribute("href", "/app/first-run?step=buckets/aws-connect");
    expect(screen.getAllByText("Setup is not finished yet.").length).toBe(2); // under the greeting, and in the Needs you number
    expect(document.body).not.toHaveTextContent(/All clear|Nothing needs you|Questions from your tools show here/);
  });

  it("each tool that waits has its own line and its own button, and the header leads to the list", async () => {
    const FANS = tool("fans", "Fans");
    sessionStorage.setItem("tw_first_run_shown", "1");
    const fans = { tool: "fans", tool_name: "Fans", menu: "Fans" };
    mockApi({ ...EMPTY, "/api/v1/me": ADMIN_ME, "/api/v1/plugins": { plugins: [S3, FANS], registered: [reg("buckets"), reg("fans")], folder: null },
      "/api/v1/plugins/buckets/pages/overview": { contract: "v1", kind: "summary", title: "Amazon S3", hero: { label: "Buckets", value: 0 } },
      "/api/v1/plugins/fans/pages/overview": { contract: "v1", kind: "summary", title: "Fans", hero: { label: "Fans", value: 0 } },
      "/api/v1/setup/steps": { phase: "steps", waiting: [], current: { tool: "buckets", id: "aws-connect" }, pending: 2,
        steps: [step({ state: "partly-done" }), step({ ...fans, id: "level", state: "done" }), step({ ...fans, id: "blades" })] } });
    openAt("/");
    const rows = await screen.findAllByTestId("setup-left");
    const to = (el: HTMLElement) => within(el).getByRole("link", { name: "Finish setup" }).getAttribute("href");
    expect(rows.map(to)).toEqual(["/app/first-run?step=buckets/aws-connect", "/app/first-run?step=fans/blades"]);
    expect(to(await screen.findByLabelText(/^(Lead: )?Fans$/))).toBe("/app/first-run?step=fans/blades");
    expect(to(await screen.findByLabelText(/^(Lead: )?Amazon S3$/))).toBe("/app/first-run?step=buckets/aws-connect");
    expect(screen.getByTestId("needs-pill")).toHaveAttribute("href", "/app#needs-you");
    cleanup();
    openAt("/p/fans/overview");
    await waitFor(() => expect(screen.getByTestId("needs-pill")).toHaveAttribute("href", "/app/first-run?step=fans/blades"));
  });

  it("a step of another kind is named by its tool; a finished setup leaves Home as it was", async () => {
    show([step({ state: "done" }), step({ id: "lamps", state: "partly-done" })]);
    expect(await screen.findByTestId("setup-left")).toHaveTextContent("Finish setting up Amazon S3.");
    cleanup();
    show([step({ state: "done" })], "done");
    expect(await screen.findByText("Nothing needs you right now.")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Finish setup" })).toBeNull();
  });
});

describe("Home and the header's pill say the same", () => {
  const S3 = { ...tool("buckets", "Amazon S3"), name: "S3 buckets" }, FANS2 = tool("fans", "Fans");
  const line = (plugin: string, tone: string, words = "A line.") => ({ plugin, label: "Checks", tone, line: words, numbers: [] });
  const need = { id: "q", plugin: "buckets", plugin_name: "S3 buckets", title: "A made-up question", why: "Because.", choices: [{ key: "a", label: "Yes" }] };
  const show = async (lines: object[] | null, more: { needs?: object[]; agents?: string[]; setup?: boolean; checks?: object[] } = {}) => {
    sessionStorage.setItem("tw_first_run_shown", "1");
    const items = more.needs || [];
    mockApi({ ...EMPTY, "/api/v1/plugins": { plugins: [S3, FANS2], registered: [reg("buckets"), reg("fans")], folder: null },
      "/api/v1/plugins/needs": { items, total: items.length, not_answering: [] },
      ...(more.checks ? { "/api/v1/plugins/buckets/pages/overview": { contract: "v1", kind: "summary", title: "Amazon S3", checks: more.checks } } : {}),
      "/api/v1/plugins/now": lines ? { lines } : fail(500, "Now broke."),
      "/api/v1/plugins/agents": { rows: (more.agents || []).map((tone, i) => ({ plugin: "buckets", key: `a${i}`, label: `Agent ${i}`, tone })) },
      ...(more.setup ? { "/api/v1/setup/steps": { phase: "steps", waiting: [], current: null, pending: 1, steps: [{ tool: "buckets", tool_name: "S3 buckets",
        menu: "Amazon S3", id: "aws-connect", title: "Connect AWS", description: "", skippable: false, fields: [], state: "pending", made: [] }] } } : {}) });
    openAt("/");
    const pill = await screen.findByTestId("needs-pill");
    const tile = (label: string) => screen.getByText(label, { selector: ".kpi-label" }).closest(".kpi-card") as HTMLElement;
    await waitFor(() => expect(tile("Needs you")).not.toHaveTextContent("Loading"));
    return { pill, tile, head: document.querySelector(".page-head") as HTMLElement };
  };
  const CLEAR = /All clear|Nothing needs you/;

  it("fine: green, and nothing needs you", async () => {
    const { pill, tile, head } = await show([line("buckets", "ok")]);
    await screen.findByText("A line.");
    expect(pill).toHaveAttribute("data-tone", "ok");
    expect(pill).toHaveTextContent("Nothing needs you");
    expect(head).toHaveTextContent("Nothing needs you right now.");
    expect(tile("Needs you")).toHaveTextContent("Needs you0All clear");
  });

  const amber = async ({ pill, tile, head }: Awaited<ReturnType<typeof show>>, to: string) => {
    await waitFor(() => expect(pill).toHaveTextContent("Something needs a look"));
    expect(pill).toHaveAttribute("data-tone", "warn");
    expect(pill).toHaveAttribute("href", "/app" + to);
    expect(head).toHaveTextContent("Something needs a look.");
    expect(tile("Needs you")).toHaveTextContent("Needs you0Something needs a look");
    expect(screen.getByText("No question waits for you. The other cards on this page say what.")).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(CLEAR);
  };

  it("a tool's line wants a look: amber, in words, everywhere (the install walk, 2026-12-24)", async () => {
    await amber(await show([line("buckets", "attention")]), "#now");
  });

  it.each(["attention", "broken"])("only a health check is %s: amber, not red, and the pill leads to the checks", async (tone) => {
    await amber(await show([line("buckets", "ok")], { checks: [{ label: "Copies", tone, line: "One differs." }] }), "#checks");
  });

  it("only an agent wants a look: amber; with a question waiting its count is said, not the look", async () => {
    await amber(await show([], { agents: ["attention"] }), "#checks");
    cleanup();
    const { pill, head } = await show([line("buckets", "attention")], { needs: [need] });
    expect(pill).toHaveTextContent("1 needs you");
    expect(head).toHaveTextContent("One thing needs you.");
  });

  it.each([
    ["broken", "One bucket is open."], ["a tool that does not answer", "S3 buckets did not answer."],
  ])("%s, none waiting: red, in words, everywhere, and the pill leads to the Now box", async (_n, words) => {
    const seen = vi.fn(), was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { seen(this.getAttribute("data-card")); } as never;
    try {
      const { pill, tile, head } = await show([line("buckets", "broken", words), line("fans", "attention")]);
      await waitFor(() => expect(pill).toHaveTextContent("Something is broken"));
      expect(pill).toHaveAttribute("data-tone", "crit");
      expect(head).toHaveTextContent("Amazon S3 is broken.");
      expect(tile("Needs you")).toHaveTextContent("Needs you0Something is broken");
      expect(document.body).not.toHaveTextContent(CLEAR);
      await userEvent.click(pill);
      expect(window.location.hash).toBe("#now");
      expect(seen).toHaveBeenCalledWith("now");
    } finally { Element.prototype.scrollIntoView = was; window.history.replaceState(null, "", "/"); }
  });

  it("two broken: the line counts them; a broken tool is said before an unfinished setup", async () => {
    const { pill, head } = await show([line("buckets", "broken"), line("fans", "broken")], { setup: true });
    await waitFor(() => expect(head).toHaveTextContent("Two tools are broken."));
    expect(pill).toHaveTextContent("Something is broken");
    expect(await screen.findByTestId("setup-left")).toBeInTheDocument();   // the way back to setup stays in the card
  });

  it("broken with one waiting: the count stays, in red", async () => {
    const { pill, tile, head } = await show([line("buckets", "broken")], { needs: [need] });
    await waitFor(() => expect(pill).toHaveAttribute("data-tone", "crit"));
    expect(pill).toHaveTextContent("1 needs you");
    expect(head).toHaveTextContent("One thing needs you.");
    expect(tile("Needs you")).toHaveTextContent("Needs you1Listed on this page");
  });

  it("what the tools do could not be read: not red", async () => {
    const { pill } = await show(null);
    await screen.findByText(/What the tools are doing could not be read just now/);
    expect(pill).toHaveAttribute("data-tone", "ok");
  });

  it("the Agents tile: amber when one needs a look, red when one is broken, the same count", async () => {
    const color = async (agents: string[]) => {
      const { tile } = await show([], { agents });
      await waitFor(() => expect(tile("Agents")).toHaveTextContent("1 needs a look"));
      const icon = tile("Agents").querySelector(".kpi-icon")!.innerHTML;
      cleanup();
      return icon;
    };
    expect(await color(["ok", "attention"])).toMatch(/warn/);
    expect(await color(["ok", "broken"])).toMatch(/crit/);
  });
});

describe("Home's health checks when a tool had nothing to look at", () => {
  const idle = { tone: "idle", line: "No managed buckets to check" }, ok = { tone: "ok", line: "Fine." }, off = { tone: "attention", line: "One differs." };
  const show = async (...checks: object[]) => {
    const only = tool("tubs", "Tubs");
    mockApi({ ...EMPTY, "/api/v1/plugins": { plugins: [only], registered: [reg("tubs")], folder: null },
      "/api/v1/plugins/tubs/pages/overview": { contract: "v1", kind: "summary", title: "Tubs", checks: checks.map((c, i) => ({ label: `Check ${i}`, ...c })) } });
    openAt("/");
    const list = (await screen.findByRole("list", { name: "Health checks" })).closest("section") as HTMLElement;
    const tile = screen.getByText("Health checks passing").closest(".kpi-card") as HTMLElement;
    return { list, tile };
  };

  it("no buckets: nothing to check yet, neither passing, nor in need of a look, nor healthy", async () => {
    const { list, tile } = await show(...Array.from({ length: 7 }, () => idle));
    expect(tile).toHaveTextContent("Health checks passing—Nothing to check yet");
    expect(tile.querySelector(".kpi-icon > span")).toHaveClass("text-muted");   // grey: green would say that something passed
    expect(within(list).getByText("Nothing to check yet")).toBeInTheDocument();
    expect(within(list).getAllByText("No managed buckets to check")).toHaveLength(7);
    for (const box of [list, tile]) expect(box).not.toHaveTextContent(/need a look|needs a look|healthy|of 7/i);
  });

  it.each([
    ["some not checked", [ok, ok, idle], "2of 2", "1 not checked yet"],
    ["one off, some not checked", [ok, off, idle, idle], "1of 2", "1 needs a look, 2 not checked yet"],
  ] as const)("%s: only what was checked is counted, in both cards alike", async (_n, checks, number, words) => {
    const { list, tile } = await show(...checks);
    expect(tile).toHaveTextContent(`Health checks passing${number}${words}`);
    expect(within(list).getByText(words)).toBeInTheDocument();
  });

  it("no checks at all: a grey icon, with the words it has", async () => {
    mockApi({ ...EMPTY, "/api/v1/plugins": { plugins: [tool("tubs", "Tubs")], registered: [reg("tubs")], folder: null },
      "/api/v1/plugins/tubs/pages/overview": { contract: "v1", kind: "summary", title: "Tubs" } });
    openAt("/");
    const words = await screen.findByText("No checks reported yet");
    expect(words.closest(".kpi-card")!.querySelector(".kpi-icon > span")).toHaveClass("text-muted");
  });

  it("all checked and fine is still healthy", async () => {
    const { list, tile } = await show(ok, ok);
    expect(tile.querySelector(".kpi-icon > span")).toHaveClass("text-ok");
    expect(tile).toHaveTextContent("2of 2Everything healthy");
    expect(within(list).getByText("All healthy")).toBeInTheDocument();
  });
});

// Six made-up tools, each sending something different.
const LAMPS = tool("lamps", "Lamps");
const FANS = tool("fans", "Fans");
const PUMPS = tool("pumps", "Pumps", { tabs: [{ key: "pumps", label: "Pumps", kind: "list", source: "/v1/pages/pumps" }] });
const BELLS = tool("bells", "Bells", { answering: false });
const CLOCKS = tool("clocks", "Clocks");
const KETTLES = tool("kettles", "Kettles");
const LAMPS_PAGE = {
  contract: "v1", kind: "summary", title: "Lamps overview",
  cards: [{ label: "Lamps on", value: 3, of: 8, series: [1, 2, 3], context: "this evening" },
    { label: "Power", value: 64.25, unit: "W", tone: "attention" }, { label: "Bulbs", value: 12, of: 12, tone: "broken" },
    { label: "Rooms", value: 5, context: "all reachable" }],
  charts: [{ key: "use", title: "Power use", unit: "kWh", kind: "bar", window: "Daily",
    series: [{ label: "Hall", points: [["2026-12-14", 2], ["2026-12-15", 3]] }, { label: "Kitchen", tone: "attention", points: [["2026-12-15", 1]] }],
    limit: { value: 6, label: "Budget" } }],
  checks: [{ label: "Bulbs", tone: "broken", line: "One bulb is out.", at: "2026-12-15T10:00:00Z" }, { label: "Wiring", tone: "ok", line: "Fine." }],
  activity: [{ at: "2026-12-15T09:00:00Z", what: "Hall lamp on", tone: "ok" }],
};
const FANS_PAGE = { contract: "v1", kind: "summary", title: "Fans overview",
  hero: { label: "Fans spinning", value: 4, of: 6, tone: "attention", line: "Two fans are stuck.", series: [3, 4], window: "now",
    tiles: [{ label: "Speed", value: "fast" }] },
  checks: [{ label: "Bearings", tone: "attention", line: "Noisy." }],
  activity: [{ at: "2026-12-15T11:00:00Z", what: "Attic fan stopped", tone: "attention" }] };
const CLOCKS_PAGE = { contract: "v1", kind: "summary", title: "Clocks overview",
  charts: [{ key: "late", title: "Lateness", unit: "s", series: [{ label: "Hall", points: [["2026-12-13", 1], ["2026-12-14", 3], ["2026-12-15", 2]] },
    { label: "Attic", points: [["2026-12-14", 4]] }] }] };
const KETTLES_PAGE = { contract: "v1", kind: "summary", title: "Kettles overview" };
const MANY = {
  "/api/v1/plugins": { plugins: [LAMPS, FANS, PUMPS, BELLS, CLOCKS, KETTLES],
    registered: [reg("lamps"), reg("fans"), reg("pumps"), reg("bells", "not_answering"), reg("clocks"), reg("kettles")], folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: ["Bells"] },
  "/api/v1/plugins/now": { lines: [
    { plugin: "lamps", label: "Lamps", tone: "broken", line: "One bulb is out.", numbers: [{ label: "Lamps on", value: 3 }] },
    { plugin: "fans", label: "Fans", tone: "attention", line: "Two fans stuck.", numbers: [] },
    { plugin: "pumps", label: "Pumps", tone: "ok", line: "Pumping.", numbers: [] },
    { plugin: "gone", label: "Gone", tone: "idle", line: "A tool that is no longer listed.", numbers: [] }] },
  "/api/v1/plugins/agents": { rows: [{ plugin: "lamps", key: "check", label: "Lamp check", tone: "broken", tab: "overview" },
    { plugin: "fans", key: "dust", label: "Dusting", tone: "ok", tab: "overview" }] },
  "/api/v1/catalog": { tools: [
    { id: "lamps", name: "Tidewater Lamps", what: "Lamps.", state: "installed", steps: [] },
    { id: "boats", name: "Tidewater Boats", what: "Boats.", state: "coming", steps: [] },
    { id: "kites", name: "Tidewater Kites", what: "Kites.", state: "coming", steps: [] }] },
  "/api/v1/plugins/lamps/pages/overview": LAMPS_PAGE,
  "/api/v1/plugins/fans/pages/overview": FANS_PAGE,
  "/api/v1/plugins/bells/pages/overview": fail(502, "Bells did not answer in time."),
  "/api/v1/plugins/clocks/pages/overview": CLOCKS_PAGE,
  "/api/v1/plugins/kettles/pages/overview": KETTLES_PAGE,
};

describe("Home with many tools", () => {
  it("a tool with neither an overview nor a Now line, as Catalog, has a card with its name and Open, and no words about it", async () => {
    mockApi({ ...MANY, "/api/v1/plugins/now": { lines: [] } });
    openAt("/");
    const pumps = await screen.findByRole("region", { name: "Pumps" });
    expect(within(pumps).getByRole("link", { name: /Open/ })).toHaveAttribute("href", "/app/p/pumps/pumps");
    expect(pumps.querySelector("p")).toBeNull();
    expect(screen.queryByText(/no overview page/)).toBeNull();
  });

  it("a tool with settings only, as the sample's EC2, has no card; one that does not answer keeps its card", async () => {
    const at = MANY["/api/v1/plugins"] as { plugins: Record<string, unknown>[] };
    const bare = (id: string, label: string, answering: boolean) => ({ ...at.plugins[0], id, name: label, section: { label }, answering, tabs: [], home: undefined, agents: [], now_checks: [] });
    mockApi({ ...MANY, "/api/v1/plugins": { ...at, plugins: [...at.plugins, bare("vents", "Vents", true), bare("wells", "Wells", false)] }, "/api/v1/plugins/now": { lines: [] } });
    openAt("/");
    await screen.findByRole("region", { name: "Wells" });
    expect(screen.queryByRole("region", { name: "Vents" })).toBeNull();
  });

  it("counts across every tool, draws one card each in order and joins their checks and activity", async () => {
    mockApi(MANY);
    openAt("/");
    const numbers = await screen.findByText("Tools plugged in");
    const kpis = numbers.closest('[data-card="numbers"]') as HTMLElement;
    expect(within(kpis).getByText("1 not answering")).toBeInTheDocument();
    // The same count under the list of tools, which also has the ones to come.
    expect(kpis).toHaveTextContent("5of 6");
    expect(await screen.findByText(/^5 of 6 plugged in\./)).toBeInTheDocument();
    await waitFor(() => expect(within(kpis).getByText("2 need a look")).toBeInTheDocument());   // checks: Bulbs, Bearings
    expect(within(kpis).getByText("1 needs a look")).toBeInTheDocument();                      // agents: Lamp check
    const order = Array.from(document.querySelectorAll("[data-card]")).map((e) => e.getAttribute("data-card"));
    expect(order).toEqual(["needs", "week", "now", "numbers", "tool:lamps", "tool:fans", "tool:pumps", "tool:bells", "tool:clocks", "tool:kettles",
      "checks", "activity", "tools"]);

    const lamps = screen.getByRole("region", { name: "Lamps" });
    await within(lamps).findByText("Lamps on · this evening");
    expect(within(lamps).getByText("One bulb is out.")).toBeInTheDocument();          // its Now line
    expect(within(lamps).getByText("Broken")).toBeInTheDocument();                     // its Now line's tone
    expect(within(lamps).getByText("64.25")).toBeInTheDocument();
    expect(within(lamps).getByRole("img", { name: "Lamps on trend" })).toBeInTheDocument();
    expect(within(lamps).queryByRole("region", { name: "Power use" })).toBeNull();     // the hero has its own trend: no second chart
    expect(within(lamps).getByRole("link", { name: /Open/ })).toHaveAttribute("href", "/app/p/lamps/overview");

    const fans = screen.getByRole("region", { name: "Fans" });
    expect(await within(fans).findByText("Two fans stuck.")).toBeInTheDocument();       // Now line beats the hero's line
    expect(within(fans).getByText("Fans spinning · now")).toBeInTheDocument();
    expect(within(fans).getByText("Speed")).toBeInTheDocument();

    const pumps = screen.getByRole("region", { name: "Pumps" });
    expect(within(pumps).getByText("Pumping.")).toBeInTheDocument();                   // no overview page: its Now line
    expect(within(pumps).getByRole("link", { name: /Open/ })).toHaveAttribute("href", "/app/p/pumps/pumps");

    const bells = screen.getByRole("region", { name: "Bells" });
    expect(await within(bells).findByTestId("numbers-failed")).toHaveTextContent("Its numbers could not be read just now. Bells did not answer in time.");
    expect(within(bells).getByText("Not answering")).toBeInTheDocument();

    const kettles = screen.getByRole("region", { name: "Kettles" });
    await waitFor(() => expect(within(kettles).queryByText("Loading its numbers…")).toBeNull());

    expect(screen.getByTestId("need-row")).toHaveTextContent("Bells is not answering");   // its own row, not said a second time above
    expect(screen.queryByText(/Not answering just now/)).toBeNull();
    const checks = within(screen.getByRole("list", { name: "Health checks" })).getAllByRole("listitem");
    expect(checks.map((c) => c.querySelector(".font-medium")?.textContent)).toEqual(["Lamps · Bulbs", "Fans · Bearings", "Lamps · Wiring"]);
    const events = within(screen.getByRole("list", { name: "Recent activity" })).getAllByRole("listitem");
    expect(events[0]).toHaveTextContent("Fans: Attic fan stopped");
    expect(events[1]).toHaveTextContent("Lamps: Hall lamp on");
    expect(screen.getByText(/Coming: Boats, Kites\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See them all" })).toHaveAttribute("href", "/app/services");
  });

  it("the Now box: one line per tool, worst in red or amber, linked to the tool, and how many need a look", async () => {
    mockApi(MANY);
    openAt("/");
    const now = await screen.findByRole("region", { name: "Now" });
    expect(await within(now).findByText("One bulb is out.")).toHaveClass("text-crit");
    expect(within(now).getByText("Two fans stuck.")).toHaveClass("text-warn");
    expect(within(now).getByText("3 lamps on")).toBeInTheDocument();
    expect(within(now).getByText(/1 need a look/)).toBeInTheDocument();
    expect(within(now).getByText("One bulb is out.").closest("a")).toHaveAttribute("href", "/app/p/lamps/overview");
    expect(within(now).getByText("A tool that is no longer listed.").closest("a")).toBeNull();
  });

  it("charts: stacked bars and lines read the point under the pointer, then the latest again", async () => {
    render(<ChartCard chart={{ ...LAMPS_PAGE.charts[0], kind: "bar" } as never} />);
    const svg = screen.getByRole("img", { name: "Power use: Hall, Kitchen" });
    expect(svg.querySelectorAll("rect[rx]")).toHaveLength(3);   // Kitchen has no reading on the first day: no bar, not a flat one
    const hit = svg.querySelectorAll('rect[fill="transparent"]');
    expect(screen.getByText("latest")).toBeInTheDocument();
    fireEvent.mouseEnter(hit[0]);
    expect(screen.queryByText("latest")).toBeNull();                 // the day under the pointer instead
    expect(svg.querySelector('[data-testid="chart-cursor"]')).toBeNull();   // bars draw no hover line
    fireEvent.mouseLeave(svg);
    fireEvent.click(hit[1]);
    expect(screen.queryByText("latest")).toBeNull();
    fireEvent.mouseLeave(svg);
    expect(screen.getByText("latest")).toBeInTheDocument();
  });

  it("charts: lines draw a hover line and each series' value at that day", () => {
    render(<ChartCard chart={CLOCKS_PAGE.charts[0] as never} />);
    const svg = screen.getByRole("img", { name: "Lateness: Hall, Attic" });
    expect(svg.querySelector('[data-testid="chart-cursor"]')).toBeNull();
    fireEvent.mouseEnter(svg.querySelectorAll('rect[fill="transparent"]')[1]);
    // the line at the time pointed at, in the words' ink (a rule's grey is too weak to see)
    expect(svg.querySelector('line[data-testid="chart-cursor"]')).toHaveAttribute("stroke", "rgb(var(--fg))");
    const legend = screen.getByText("Attic").closest("li")!;
    expect(legend).toHaveTextContent("Attic4");
    fireEvent.mouseEnter(svg.querySelectorAll('rect[fill="transparent"]')[0]);
    expect(legend).toHaveTextContent("Attic—");
  });
});

describe("Home when tools or the console fail", () => {
  it("says the feed and the Now box could not be read, instead of an empty card or 'all clear'", async () => {
    mockApi({ ...MANY, "/api/v1/plugins/needs": fail(502, "Needs could not be gathered."), "/api/v1/plugins/now": fail(500, "Now broke.") });
    openAt("/");
    const needs = (await screen.findByText("Needs you", { selector: "h2" })).closest("section") as HTMLElement;
    expect(await within(needs).findByText(/Needs you could not be read just now/)).toBeInTheDocument();
    expect(within(needs).queryByText(/All clear/)).toBeNull();
    const now = screen.getByRole("region", { name: "Now" });
    expect(await within(now).findByText(/What the tools are doing could not be read just now/)).toBeInTheDocument();
    expect(within(now).queryByText("No tool reports a Now line yet.")).toBeNull();
    const kpis = document.querySelector('[data-card="numbers"]') as HTMLElement;
    expect(within(kpis).queryByText("All clear")).toBeNull();
    expect(within(kpis).getByText("Could not be read")).toBeInTheDocument();
  });

  it("says when the list of tools itself could not be read", async () => {
    mockApi({ ...EMPTY, "/api/v1/plugins": fail(500, "Registry broke.") });
    openAt("/");
    expect(await screen.findByText(/The list of plugged-in tools could not be read just now/)).toBeInTheDocument();
    expect(screen.queryByText(/No tool is plugged in yet/)).toBeNull();
  });

  it("a tool whose overview page is at an address the console does not follow shows no numbers, not a load for ever", async () => {
    mockApi({ ...EMPTY, "/api/v1/plugins": { plugins: [tool("odd", "Odd", { tabs: [{ key: "o", label: "O", kind: "summary", source: "https://elsewhere.test/x" }] })],
      registered: [reg("odd")], folder: null } });
    openAt("/");
    const odd = await screen.findByRole("region", { name: "Odd" });
    expect(await within(odd).findByTestId("numbers-failed")).toBeInTheDocument();
  });
});

// The feed: questions from several tools, each answered on Home.
const Q = (id: string, extra: Record<string, unknown> = {}) => ({ id, title: "Question " + id + "?", why: "Because " + id + ".", plugin: "lamps", plugin_name: "Lamps",
  choices: [{ key: "yes", label: "Yes", what: "It goes ahead." }, { key: "no", label: "No", what: "Nothing happens.", suggested: true }], ...extra });

describe("the Needs you feed", () => {
  it("picks the suggested choice, sends it, and sends own words instead when typed", async () => {
    const calls = mockApi({ ...MANY, "/api/v1/plugins/needs": { items: [Q("a", { own_words: true, undo: "Can be undone.", details: "id a-1" })], total: 1, not_answering: [] },
      "POST /api/v1/plugins/lamps/needs/a/answer": { status: "done" } });
    openAt("/");
    const item = await openNeed("Question a?");
    expect(within(item).getByText("Nothing happens.")).toBeInTheDocument();
    expect(within(item).getByText("Can be undone.")).toBeInTheDocument();
    expect(within(item).getByText("id a-1")).toBeInTheDocument();
    await userEvent.click(within(item).getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/needs/a/answer", method: "POST", body: { choice: "no" } }));
    expect(await screen.findByText("Done.")).toBeInTheDocument();
    await userEvent.type(within(item).getByLabelText("Or in your own words"), "  only on Sundays ");
    await userEvent.click(within(item).getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/needs/a/answer", method: "POST", body: { own_words: "only on Sundays" } }));
  });

  it("says when an answer is snoozed, already done, or could not be sent", async () => {
    mockApi({ ...MANY, "/api/v1/plugins/needs": { items: [Q("s"), Q("n"), Q("f")], total: 3, not_answering: [] },
      "POST /api/v1/plugins/lamps/needs/s/answer": { status: "snoozed", until: "2026-12-18T09:00:00Z" },
      "POST /api/v1/plugins/lamps/needs/n/answer": { status: "nothing to do" },
      "POST /api/v1/plugins/lamps/needs/f/answer": fail(502, "Lamps did not take the answer.") });
    openAt("/");
    expect(await screen.findByText("4 things need you.")).toBeInTheDocument();   // and Bells is not answering
    const item = async (id: string) => { await userEvent.keyboard("{Escape}"); return openNeed("Question " + id + "?"); };
    await userEvent.click(within(await item("s")).getByRole("button", { name: "Answer" }));
    expect(await screen.findByText(/^Hidden until /)).toBeInTheDocument();
    await userEvent.click(within(await item("n")).getByRole("button", { name: "Answer" }));
    expect(await screen.findByText("Nothing to change.")).toBeInTheDocument();
    const f = await item("f");
    await userEvent.click(within(f).getByRole("button", { name: "Answer" }));
    expect(await within(f).findByRole("alert")).toHaveTextContent("Lamps did not take the answer.");
  });

  it("an answer that brings a plan opens it to confirm, and an item with one action runs its plan", async () => {
    const calls = mockApi({ ...MANY,
      "/api/v1/plugins/needs": { items: [Q("p"), Q("x", { choices: undefined, action: { key: "fix", label: "Fix the bulb", plan: { bulb: "hall" } } })], total: 2, not_answering: [] },
      "POST /api/v1/plugins/lamps/needs/p/answer": { status: "plan", plan: { bulb: "attic", seal: "p" }, summary: ["1. SwapBulb attic"] },
      "POST /api/v1/plugins/lamps/plan": { status: "planned", plan: { bulb: "hall", seal: "x" }, summary: "SwapBulb hall" },
      "POST /api/v1/plugins/lamps/apply": { status: "done" } });
    openAt("/");
    await userEvent.click(within(await openNeed("Question p?")).getByRole("button", { name: "Answer" }));
    expect(await screen.findByLabelText("The plan")).toHaveTextContent("1. SwapBulb attic");
    await userEvent.click(screen.getByRole("button", { name: "Make these changes" }));
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/apply", method: "POST", body: { plan: { bulb: "attic", seal: "p" } } }));
    await screen.findByText(/Read back after the change/);
    await userEvent.click(screen.getAllByRole("button", { name: "Close" }).find((b) => b.textContent === "Close")!);
    await waitFor(() => expect(screen.getAllByTestId("sheet")).toHaveLength(1));   // the plan's card has gone, the item's is still there
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());

    await userEvent.click(within(await openNeed("Question x?")).getByRole("button", { name: "Fix the bulb" }));
    expect(await screen.findByLabelText("The plan")).toHaveTextContent("SwapBulb hall");
    expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/plan", method: "POST", body: { bulb: "hall" } });
  });

  it("the plan an answer brings keeps the tool's own words on its button", async () => {
    mockApi({ ...MANY,
      "/api/v1/plugins/needs": { items: [Q("p")], total: 1, not_answering: [] },
      "POST /api/v1/plugins/lamps/needs/p/answer": { status: "plan", plan: { seal: "p" }, summary: ["Hall: on 08:00, off 18:00"], confirm_label: "Yes, use these times" } });
    openAt("/");
    await userEvent.click(within(await openNeed("Question p?")).getByRole("button", { name: "Answer" }));
    expect(await screen.findByRole("button", { name: "Yes, use these times" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Make these changes" })).toBeNull();
  });
});

describe("Customize Home, the rest", () => {
  it("a broken saved layout falls back to the default, and a hidden card can come back and move down", async () => {
    localStorage.setItem(LAYOUT_KEY, "{not json");
    expect(loadLayout()).toEqual({ order: [], hidden: [], size: {} });
    mockApi(MANY);
    openAt("/");
    await screen.findByRole("region", { name: "Lamps" });
    await userEvent.click(screen.getByRole("button", { name: "Customize" }));
    const sheet = await screen.findByTestId("sheet");
    const show = within(sheet).getByRole("checkbox", { name: "Show Needs you" });
    await userEvent.click(show);
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!).hidden).toEqual(["needs"]);
    await userEvent.click(within(sheet).getByRole("checkbox", { name: "Show Needs you" }));
    expect(JSON.parse(localStorage.getItem(LAYOUT_KEY)!).hidden).toEqual([]);
    await userEvent.click(within(sheet).getByRole("button", { name: "Move Numbers across the tools down" }));
    const saved = JSON.parse(localStorage.getItem(LAYOUT_KEY)!);
    expect(saved.order.indexOf("numbers")).toBe(saved.order.indexOf("tool:lamps") + 1);
    expect(within(sheet).getByRole("button", { name: "Move Numbers across the tools up" })).toBeEnabled();
  });

  it("with every card hidden, says how to bring them back", async () => {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ order: [], hidden: ["needs", "now", "tools"], size: {} }));
    mockApi(EMPTY);
    openAt("/");
    expect(await screen.findByText("Every card is hidden. Customize brings them back.")).toBeInTheDocument();
  });
});

// A tool's own dashboard board: every panel kind, and what it does with odd or missing parts.
const BOARD: { panels: BoardPanel[] }[] = [
  { panels: [{ kind: "hero", key: "h", label: "Lamps on", value: null, unit: "lamps", line: "none measured",
    ranges: [{ key: "7d", label: "7d", series: [1, null, 3, 4], from: "8 Dec", to: "15 Dec" }],
    status: { over: "Recipe", title: "All lamps match", tone: "ok", line: "Checked this morning." } }] },
  { panels: [
    { kind: "split", key: "sp", title: "Bulbs by kind", line: "By count.", segments: [
      { label: "LED", value: 8, display: "8 bulbs", ink: "teal" }, { label: "Halogen", value: 2, tone: "attention" }, { label: "Old", value: 0 }] },
    { kind: "figures", key: "fg", title: "Figures", line: "Made up.", button: { label: "Plan a check", action: { key: "chk", label: "Plan a check", plan: { check: true } } },
      rows: [{ label: "Watts", figure: "64 W", line: "now" }, { label: "Hours", figure: "", missing: "Not measured yet" }, { label: "Faults", figure: "1", tone: "broken" }] },
  ] },
  { panels: [
    { kind: "split", key: "sp2", title: "Split unknown", segments: [], missing: { line: "Cannot read bulbs.", settings: false } },
    { kind: "figures", key: "fg2", title: "Figures unknown", rows: [], missing: { line: "Cannot read figures." } },
    { kind: "trend", key: "tr", title: "Use", pill: "Last 30 days", items: [
      { key: "a", title: "hall", line: "Busy", series: [1, 2, null, 4] }, { title: "attic", series: [5] }] },
    { kind: "ranked", key: "rk", switch: [{ key: "s", label: "Size", title: "Top lamps", rows: [], empty: "No lamps to rank." }] },
  ] },
  { panels: [{ kind: "trend", key: "tr2", title: "Use unknown", items: [], missing: { line: "Cannot read use." } }] },
  { panels: [{ kind: "ranked", key: "rk2", switch: [] }, { kind: "stat", key: "st", label: "Budget", value: 30, unit: "$", of: 60, tone: "broken",
    meter: { value: 30, of: 60, tone: "attention" }, line: "Half used", button: { label: "See spend", open: "/v1/pages/spend" } }] },
  { panels: [{ kind: "timeline", key: "tl", title: "Lamps, 24 hours", sub: "made up", lanes: [{ key: "hall", label: "Hall", spans: [] }] }] },
  { panels: [] },
  { panels: [null as never, { kind: 3 } as never] },
];

describe("a tool's dashboard board", () => {
  it("draws split, figures, trend, ranked, stat and timeline panels, and says what each cannot read", () => {
    const run = vi.fn(), onOpen = vi.fn();
    render(<MemoryRouter><Board rows={BOARD} plugin="lamps" onOpen={onOpen} run={run} /></MemoryRouter>);
    expect(screen.getByTestId("hero-value")).toHaveTextContent("—");                  // never a unit after an unknown
    expect(screen.getByTestId("hero-value")).not.toHaveTextContent("lamps");
    expect(screen.getByText("Checked this morning.")).toBeInTheDocument();
    expect(screen.getByText("8 Dec")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "LED 8 bulbs, Halogen 2, Old 0" })).toBeInTheDocument();
    const legend = screen.getByRole("list", { name: "Bulbs by kind: legend" });
    expect(within(legend).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("Not measured yet")).toBeInTheDocument();
    expect(screen.getByText("1")).toHaveClass("text-crit");
    fireEvent.click(screen.getByRole("button", { name: "Plan a check" }));
    expect(run).toHaveBeenCalledWith({ key: "chk", label: "Plan a check", plan: { check: true } });
    const split = screen.getByLabelText("Split unknown");
    expect(within(split).getByRole("status")).toHaveTextContent("Cannot read bulbs.");
    expect(within(split).queryByRole("link")).toBeNull();                               // settings: false
    expect(within(screen.getByLabelText("Figures unknown")).getByRole("link", { name: "Open Settings" })).toHaveAttribute("href", "/settings/tools/lamps");
    expect(within(screen.getByLabelText("Use unknown")).getByRole("status")).toHaveTextContent("Cannot read use.");
    expect(screen.getByText("Last 30 days")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "hall: Use" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "attic: Use" })).toBeNull();          // one point is not a line
    expect(screen.getByText("No lamps to rank.")).toBeInTheDocument();
    expect(screen.getByText("of 60")).toBeInTheDocument();
    expect(screen.getByRole("meter", { name: "Budget: 50%" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "See spend" }));
    expect(onOpen).toHaveBeenCalledWith("/v1/pages/spend", "See spend");
    expect(screen.getByRole("group", { name: "Lamps, 24 hours" })).toBeInTheDocument();
  });

  it("an empty hero with a plan button runs it; a panel button with nothing to do draws nothing", () => {
    const run = vi.fn();
    render(<MemoryRouter><Board plugin="lamps" onOpen={vi.fn()} run={run} rows={[
      { panels: [{ kind: "hero", key: "h", label: "Lamps", empty: { title: "No lamps yet", line: "Add the first.", button: { label: "New lamp", action: { key: "n", label: "New lamp", form: "/v1/forms/lamp" } } } }] },
      { panels: [{ kind: "stat", key: "s", label: "Odd", value: 1, button: { label: "Nothing" } }] },
    ]} /></MemoryRouter>);
    expect(screen.getByText("Add the first.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "New lamp" }));
    expect(run).toHaveBeenCalled();
    expect(screen.queryByText("Odd")).toBeNull();                                          // hidden behind the empty hero
  });

  it("a stat's button with neither a page nor a plan draws no button", () => {
    render(<MemoryRouter><Board plugin="lamps" onOpen={vi.fn()} rows={[{ panels: [{ kind: "stat", key: "s", label: "Odd", value: 1, button: { label: "Nothing" } }] }]} /></MemoryRouter>);
    expect(screen.getByText("Odd")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nothing" })).toBeNull();
  });

  it("the board on a tool's page opens a panel's page in a pop-up card and runs its plan from there", async () => {
    const LAMP = tool("lamps", "Lamps");
    const calls = mockApi({ ...EMPTY,
      "/api/v1/plugins": { plugins: [LAMP], registered: [reg("lamps")], folder: null },
      "/api/v1/plugins/lamps/pages/overview": { contract: "v1", kind: "summary", title: "Lamps overview", example: true,
        board: [{ panels: [{ kind: "stat", key: "s", label: "Budget", value: 30, button: { label: "See spend", open: "/v1/pages/spend" } }] }],
        checks: [{ label: "Wiring", tone: "ok", line: "Fine." }], activity: [{ at: "2026-12-15T09:00:00Z", what: "Hall lamp on" }] },
      "/api/v1/plugins/lamps/pages/spend": { contract: "v1", kind: "detail", title: "Spend", facts: [{ label: "This month", value: "$30" }],
        actions: [{ key: "cap", label: "Cap spend", plan: { cap: 40 } }] },
      "POST /api/v1/plugins/lamps/plan": { status: "planned", plan: { cap: 40, seal: "c" }, summary: "SetCap 40" },
    });
    openAt("/p/lamps/overview");
    expect(await screen.findByTestId("board")).toBeInTheDocument();
    expect(screen.getByText("Sample data")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Health checks" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Recent activity" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "See spend" }));
    const sheet = await screen.findByTestId("sheet");
    expect(await within(sheet).findByText("$30")).toBeInTheDocument();
    await userEvent.click(within(sheet).getByRole("button", { name: "Cap spend" }));
    expect(await screen.findByLabelText("The plan")).toHaveTextContent("SetCap 40");
    expect(calls).toContainEqual({ url: "/api/v1/plugins/lamps/plan", method: "POST", body: { cap: 40 } });
  });
});

describe("the small parts", () => {
  it("draw nothing, or a plain word, where there is too little to draw", () => {
    const { container } = render(<div><Spark data={[1]} /><SegBar segments={[{ label: "a", value: 0 }]} weighted label="none" /></div>);
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector('[role="img"]')).toBeNull();
    render(<TrendLine series={[null, 2, null]} label="few" />);
    expect(screen.getByText("Not enough days measured yet.")).toBeInTheDocument();
    render(<TrendLine series={[2, 2, 2]} label="flat" />);
    expect(screen.getByRole("img", { name: "flat" })).toBeInTheDocument();
  });

  it("formats, inks, picks the worst tone and only follows safe addresses", () => {
    expect([fmt(""), fmt(null), fmt(1234), fmt(1.23456), fmt("7 h")]).toEqual(["—", "—", "1,234", "1.23", "7 h"]);
    expect(["accent-3", "teal", "ok", "warn", "muted", undefined].map((i) => inkColour(i as never))).toEqual([
      "color-mix(in srgb, rgb(var(--cat-1)) 28%, rgb(var(--panel)))", "rgb(var(--teal))", "rgb(var(--ok-solid))", "rgb(var(--warn-solid))",
      "rgb(var(--faint))", "rgb(var(--cat-1))"]);
    expect(inkColour(undefined, "nonsense" as never)).toBe("rgb(var(--faint))");
    const line = (tone: string) => ({ plugin: "x", label: "X", tone, line: "", numbers: [] }) as never;
    expect([worstTone(), worstTone([line("ok")]), worstTone([line("attention"), line("ok")]), worstTone([line("attention"), line("broken")])])
      .toEqual(["ok", "warn", "crit"].slice(0, 1).concat(["ok", "warn", "crit"]));
    expect(linkUrl("not a web address")).toBeNull();
    expect(linkUrl(42)).toBeNull();
    expect(linkUrl("https://example.com/a")).toBe("https://example.com/a");
    expect(formApi("lamps", "/v1/pages/x")).toBeNull();
    // a space in a form address is refused; written as %20 it is followed
    expect(formApi("lamps", "/v1/forms/new lamp")).toBeNull();
    expect(formApi("lamps", "/v1/forms/new%20lamp")).toBe("/api/v1/plugins/lamps/forms/new%20lamp");
    expect(formApi("lamps", "/v1/forms/new_lamp")).toBe("/api/v1/plugins/lamps/forms/new_lamp");
    const h = 3600_000;
    expect(busyMs([{ a: 0, b: 4 * h }, { a: h, b: 2 * h }, { a: 3 * h, b: 6 * h }] as never)).toBe(6 * h);   // one inside another counts once
  });

  it("the top bar's Now dot turns red when a tool is broken", async () => {
    mockApi(MANY);
    openAt("/services");
    const button = await screen.findByRole("button", { name: "Now: what the tools are doing" });
    await waitFor(() => expect(button.querySelector("span.rounded-full")?.getAttribute("style")).toContain("--crit"));
    await userEvent.click(button);
    expect(await within(await screen.findByTestId("sheet")).findByText("One bulb is out.")).toBeInTheDocument();
  });
});

describe("the feed's plan panel when things go wrong", () => {
  const needs = { items: [Q("x", { choices: undefined, action: { key: "fix", label: "Fix the bulb", plan: { bulb: "hall" } } })], total: 1, not_answering: [] };
  it("says when there is nothing to change", async () => {
    mockApi({ ...MANY, "/api/v1/plugins/needs": needs, "POST /api/v1/plugins/lamps/plan": { status: "nothing to do", plan: {} } });
    openAt("/");
    await userEvent.click(within(await openNeed("Question x?")).getByRole("button", { name: "Fix the bulb" }));
    expect(await screen.findByText("Nothing to change: it is already as asked.")).toBeInTheDocument();
  });

  it("a half-done change in plain words with its steps under Details; the cloud being busy says try again", async () => {
    mockApi({ ...MANY, "/api/v1/plugins/needs": needs,
      "POST /api/v1/plugins/lamps/plan": { status: "planned", plan: { bulb: "hall", seal: "x" }, summary: "SwapBulb hall", notes: ["Takes a minute."] },
      "POST /api/v1/plugins/lamps/apply": { status: "failed", result: { calls: [{ operation: "RemoveBulb hall", ok: true },
        { operation: "FitBulb hall", ok: false, error: "SlowDown: please reduce your request rate" }] } } });
    openAt("/");
    await userEvent.click(within(await openNeed("Question x?")).getByRole("button", { name: "Fix the bulb" }));
    expect(await screen.findByText("Takes a minute.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Make these changes" }));
    const sheet = (await screen.findAllByTestId("sheet")).at(-1)!;
    expect(await within(sheet).findByText(/The cloud was busy and turned this down. Try again in a minute. One step went through/)).toBeInTheDocument();
    const steps = within(sheet).getByRole("list", { name: "Steps" });
    expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["DoneRemoveBulb hall", "RefusedFitBulb hall (SlowDown: please reduce your request rate)"]);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.getAllByTestId("sheet")).toHaveLength(1));
  });

  it("an apply the console could not send shows why, and the plan stays to try again", async () => {
    mockApi({ ...MANY, "/api/v1/plugins/needs": needs,
      "POST /api/v1/plugins/lamps/plan": { status: "planned", plan: { bulb: "hall", seal: "x" }, summary: "SwapBulb hall" },
      "POST /api/v1/plugins/lamps/apply": fail(502, "Lamps stopped answering.") });
    openAt("/");
    await userEvent.click(within(await openNeed("Question x?")).getByRole("button", { name: "Fix the bulb" }));
    await userEvent.click(await screen.findByRole("button", { name: "Make these changes" }));
    expect(await within((await screen.findAllByTestId("sheet")).at(-1)!).findByText(/Lamps stopped answering/)).toBeInTheDocument();
    expect(screen.getByLabelText("The plan")).toHaveTextContent("SwapBulb hall");
  });
});

describe("a tool's summary page, the rest", () => {
  const LAMP = tool("lamps", "Lamps");
  const page = (doc: Record<string, unknown>, extra: Record<string, unknown> = {}) => mockApi({ ...EMPTY,
    "/api/v1/plugins": { plugins: [LAMP], registered: [reg("lamps")], folder: null },
    "/api/v1/plugins/lamps/pages/overview": { contract: "v1", kind: "summary", title: "Lamps overview", ...doc }, ...extra });

  it("draws the split bar of a page without meters, with its legend", async () => {
    page({ bar: [{ label: "On", value: 3, tone: "ok" }, { label: "Off", value: 1, tone: "nonsense" }] });
    openAt("/p/lamps/overview");
    expect(await screen.findByRole("img", { name: "On: 3, Off: 1" })).toBeInTheDocument();
  });

  it("a board button whose page fails, or is at an address the console does not follow, says so in the card", async () => {
    page({ board: [{ panels: [
      { kind: "stat", key: "a", label: "A", value: 1, button: { label: "Open broken", open: "/v1/pages/broken" } },
      { kind: "stat", key: "b", label: "B", value: 2, button: { label: "Open far", open: "https://elsewhere.test/x" } }] }] },
    { "/api/v1/plugins/lamps/pages/broken": fail(502, "The broken page did not answer.") });
    openAt("/p/lamps/overview");
    await userEvent.click(await screen.findByRole("button", { name: "Open broken" }));
    expect(await within(await screen.findByTestId("sheet")).findByText(/The broken page did not answer/)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "Open far" }));
    expect(await within(await screen.findByTestId("sheet")).findByText(/an address the console does not follow/)).toBeInTheDocument();
  });
});
