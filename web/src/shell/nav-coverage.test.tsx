import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { pluginHeadings, pluginSettings, pluginTabs, type PluginList } from "@/lib/plugins";
import { PageBoundary } from "./ErrorBoundary";
import { isHere } from "./NavLinkItem";
import { buildAgentRows, buildNav, buildSections, hiddenAgents, saveHiddenAgents } from "./nav";

// The menu built from made-up plug-ins' manifests: one entry per tool, its tabs
// across the top, the team's parts, agent rows, the phone's tab bar, Ctrl K, and what a person may not see.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
beforeEach(() => localStorage.clear());

const tabOf = (key: string, label: string, kind = "summary") => ({ key, label, kind, source: `/v1/pages/${key}` });
const TEAM_LIST: PluginList = {
  plugins: [
    { id: "anchors", name: "Anchor log", version: "1", answering: true, section: { label: "Anchor log" }, request_types: [],
      tabs: [{ ...tabOf("log", "Log", "list"), find: true }] },
    { id: "buoys", name: "Buoy watch", version: "1", answering: true, section: { label: "Buoys" }, request_types: [],
      tabs: [tabOf("overview", "Overview"), tabOf("fleet", "Fleet", "list"), tabOf("admin", "Admin", "list")], settings: true },
    { id: "charts", name: "Chart room", version: "1", answering: false, request_types: [], tabs: [tabOf("both", "Both", "list")] },
  ] as never,
  registered: [],
};
const SHORT_LIST: PluginList = { plugins: [
  { ...TEAM_LIST.plugins[0] },
  { ...TEAM_LIST.plugins[1], tabs: [tabOf("overview", "Overview")], settings: undefined },
] as never };
const PAGES = {
  "/api/v1/plugins/anchors/pages/log": { kind: "list", title: "Log", rows: [
    { key: "a1", title: "north-anchor", status: "Set", tone: "ok", open: "/v1/pages/log/a1" },
    { key: "a2", title: "south-anchor", status: "Set", tone: "ok" }] },
  "/api/v1/plugins/buoys/pages/overview": { kind: "summary", title: "Overview", cards: [] },
  "/api/v1/plugins/buoys/pages/fleet": { kind: "list", title: "Fleet", rows: [] },
  "/api/v1/plugins/charts/pages/both": { kind: "list", title: "Both", rows: [] },
};
const BASE = { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, ...PAGES };

const main = () => screen.getByRole("navigation", { name: "Main" });
const bar = () => screen.getByRole("navigation", { name: "Sections" });
const names = (nav: HTMLElement) => within(nav).getAllByRole("link").map((a) => a.textContent);
const hrefs = (nav: HTMLElement) => within(nav).getAllByRole("link").map((a) => a.getAttribute("href"));

describe("the menu from the plug-ins", () => {
  it("the team: Home, each tool's own entry in the order the server lists them, Operate, Settings", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    openAt("/");
    await within(main()).findByRole("link", { name: "Buoys" });
    // Chart room is not answering: one thing for Home's count.
    expect(names(main())).toEqual(["Home1", "Anchor log", "Buoys", "Chart room", "Operate", "Settings"]);
    // Each entry opens its first tab; a tool with no section label is named by its name.
    expect(hrefs(main())).toEqual(["/app", "/app/p/anchors/log", "/app/p/buoys/overview", "/app/p/charts/both", "/app/services", "/app/settings/tags"]);
    // The phone's tab bar has room for these six, so it needs no More.
    expect(names(bar())).toEqual(["Home1", "Anchor log", "Buoys", "Chart room", "Operate", "Settings"]);
    expect(within(bar()).queryByRole("button", { name: "More" })).toBeNull();
  });

  it("a tool's tabs sit across the top in its order, with the entry lit and the crumbs naming both", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    openAt("/p/buoys/fleet");
    const tabs = await screen.findByRole("navigation", { name: "Buoys" });
    expect(names(tabs)).toEqual(["Overview", "Fleet", "Admin"]);
    expect(within(tabs).getByRole("link", { name: "Fleet" })).toHaveAttribute("aria-current", "page");
    expect(within(main()).getByRole("link", { name: "Buoys" })).toHaveAttribute("aria-current", "page");
    expect(within(main()).getByRole("link", { name: /^Home/ })).not.toHaveAttribute("aria-current");
    expect(within(bar()).getByRole("link", { name: "Buoys" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("BuoysFleet");
    await userEvent.click(within(tabs).getByRole("link", { name: "Overview" }));
    expect(await screen.findByRole("heading", { name: "Overview", level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/p/buoys/overview");
  });

  it("a tool with one tab has no tab row, and the crumbs name only the entry", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    openAt("/p/anchors/log");
    expect(await screen.findByRole("heading", { name: "Log", level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Anchor log" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(/^Anchor log$/);
  });

  it("Settings: Tags, Naming, Sign-in, Updates, each tool with settings by its entry label, then Appearance", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST, "/api/v1/settings/tags": { rules: [] } });
    openAt("/settings/appearance");
    const tabs = await screen.findByRole("navigation", { name: "Settings" });
    await within(tabs).findByRole("link", { name: "Buoys" });
    expect(names(tabs)).toEqual(["Tags", "Naming", "Sign-in", "People", "Updates", "Tell me", "Budget", "Buoys", "Appearance"]);
    expect(within(tabs).getByRole("link", { name: "Buoys" })).toHaveAttribute("href", "/app/settings/tools/buoys");
  });

  it("a tab that is not there, typed into the address bar, says Not here", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": SHORT_LIST });
    openAt("/p/buoys/admin");
    expect(await screen.findByRole("heading", { name: "Not here" })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(/^Console$/);
  });

  it("when the tool list cannot be read, a tool's page says so instead of Not here", async () => {
    // Found by these tests: it said the page was not plugged in.
    mockApi({ ...BASE, "/api/v1/plugins": () => ({ status: 503, body: { error: "The console could not read its tools just now." } }) });
    openAt("/p/buoys/fleet");
    expect(await screen.findByRole("alert")).toHaveTextContent("The console could not read its tools just now.");
    expect(screen.queryByRole("heading", { name: "Not here" })).toBeNull();
    // The menu keeps the console's own entries.
    expect(names(main())).toEqual(["Home", "Operate", "Settings"]);
  });

  it("Home's count of what needs you shows on Home's entry in the menu and the tab bar", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST, "/api/v1/plugins/needs": { items: [], total: 3, not_answering: [] } });
    openAt("/services");
    expect(await within(main()).findByLabelText("4 waiting")).toBeInTheDocument();
    expect(within(bar()).getByLabelText("4 waiting")).toBeInTheDocument();
  });

  it("when the console cannot reach its server the frame says so and offers no tool entries", async () => {
    mockApi({ ...BASE, "/api/v1/me": () => ({ status: 503, body: { error: "down" } }) });
    openAt("/");
    expect(await screen.findByText("down")).toBeInTheDocument();
    expect(within(main()).queryAllByRole("link")).toEqual([]);
  });

  it("a page outside every entry (an agent's) lights no entry", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    openAt("/nowhere");
    expect(await screen.findByRole("heading", { name: "Not here" })).toBeInTheDocument();
    await within(main()).findByRole("link", { name: "Buoys" });
    expect(within(main()).queryAllByRole("link").filter((a) => a.getAttribute("aria-current"))).toEqual([]);
  });
});

describe("agent rows and other screens", () => {
  const AGENTS = { rows: [
    { plugin: "buoys", key: "wind", label: "Wind check", tone: "broken" },
    { plugin: "buoys", key: "tide", label: "Tide check", tone: "attention" },
    { plugin: "charts", key: "plot", label: "Plotter", tone: "ok" },
    { plugin: "charts", key: "new", label: "New one", tone: "idle" },
  ] };

  it("each agent a row with its dot in words; hide one, undo, hide again, show hidden", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST, "/api/v1/plugins/agents": AGENTS });
    openAt("/");
    const agents = await screen.findByRole("navigation", { name: "Agents" });
    await within(agents).findByRole("link", { name: /Wind check/ });
    expect(within(agents).getAllByRole("img").map((d) => d.getAttribute("aria-label"))).toEqual(["Failed", "Needs a look", "Fine", "Not run yet"]);
    expect(within(agents).getAllByRole("img").map((d) => d.getAttribute("data-dot"))).toEqual(["failed", "held", "fine", "off"]);
    expect(within(agents).getByRole("link", { name: /Plotter/ })).toHaveAttribute("href", "/app/agents/charts/plot");
    await userEvent.click(within(agents).getByRole("button", { name: "Hide Tide check from menu" }));
    expect(within(agents).queryByRole("link", { name: /Tide check/ })).toBeNull();
    expect(hiddenAgents()).toEqual(["plugin:buoys:tide"]);
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(within(agents).getByRole("link", { name: /Tide check/ })).toBeInTheDocument();
    expect(hiddenAgents()).toEqual([]);
    await userEvent.click(within(agents).getByRole("button", { name: "Hide Plotter from menu" }));
    await userEvent.click(within(agents).getByRole("button", { name: "Show 1 hidden" }));
    expect(within(agents).getByRole("link", { name: /Plotter/ })).toBeInTheDocument();
  });

  it("a hidden agent no tool reports any more is not counted", async () => {
    saveHiddenAgents(["plugin:gone:old", "plugin:buoys:wind"]);
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST, "/api/v1/plugins/agents": AGENTS });
    openAt("/");
    const agents = await screen.findByRole("navigation", { name: "Agents" });
    expect(await within(agents).findByRole("button", { name: "Show 1 hidden" })).toBeInTheDocument();
  });

  it("other screens open in a new tab, in the menu and in the phone's You card", async () => {
    const other = [{ label: "Old reports", url: "https://reports.example.test/" }];
    mockApi({ ...BASE, "/api/v1/me": { ...ADMIN_ME, other_screens: other }, "/api/v1/plugins": TEAM_LIST });
    openAt("/");
    const nav = await screen.findByRole("navigation", { name: "Other screens" });
    expect(within(nav).getByRole("link", { name: /Old reports/ })).toHaveAttribute("target", "_blank");
    await userEvent.click(screen.getByRole("button", { name: "You: Robin" }));
    const phone = await screen.findByRole("navigation", { name: "Other screens (phone)" });
    expect(within(phone).getByRole("link", { name: /Old reports/ })).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("Theme is a row of the Signed in as box, right above Sign out, once in the menu and once in the phone's card, which it closes", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    openAt("/");
    const above = async (place: HTMLElement) => {
      const theme = await within(place).findByRole("link", { name: "Theme" });   // fails when there are two
      const out = within(place).getByRole("button", { name: "Sign out" });
      expect(theme.parentElement).toHaveTextContent("Signed in as");
      expect(theme.nextElementSibling).toContainElement(out);
      expect(out).toHaveClass(...[...theme.classList]);   // the same look, height and spacing
      return theme;
    };
    await above(screen.getByRole("complementary"));
    await userEvent.click(screen.getByRole("button", { name: "You: Robin" }));
    await userEvent.click(await above(await screen.findByRole("dialog", { name: "You" })));
    expect(screen.queryByRole("dialog", { name: "You" })).toBeNull();
    expect(window.location.pathname).toBe("/app/settings/appearance");
  });

  it("the saved hidden list survives junk and a browser that will not store", () => {
    localStorage.setItem("tidewater.menu.hidden-agents", "{not json");
    expect(hiddenAgents()).toEqual([]);
    localStorage.setItem("tidewater.menu.hidden-agents", JSON.stringify({ a: 1 }));
    expect(hiddenAgents()).toEqual([]);
    localStorage.setItem("tidewater.menu.hidden-agents", JSON.stringify(["a", 2, "b"]));
    expect(hiddenAgents()).toEqual(["a", "b"]);
    saveHiddenAgents(["a", "a"]);
    expect(localStorage.getItem("tidewater.menu.hidden-agents")).toBe('["a"]');
    saveHiddenAgents([]);
    expect(localStorage.getItem("tidewater.menu.hidden-agents")).toBeNull();
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    expect(() => saveHiddenAgents(["x"])).not.toThrow();
    set.mockRestore();
  });
});

describe("Ctrl K over the menu", () => {
  it("finds tabs by their words and their entry, moves with the arrows and opens with Enter", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    openAt("/");
    await within(main()).findByRole("link", { name: "Buoys" });
    await userEvent.keyboard("{Control>}k{/Control}");
    const box = await screen.findByRole("combobox", { name: "Search tasks, settings, pages and names" });
    expect(box).toHaveAttribute("placeholder", "Search tasks, settings, pages and names");
    await userEvent.type(box, "buoys");
    const found = () => screen.getAllByRole("option").map((o) => o.textContent);
    expect(found()).toEqual(["OverviewBuoys", "BuoysSettings", "FleetBuoys", "AdminBuoys"]);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(screen.getAllByRole("option")[3]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: "Admin", level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/p/buoys/admin");
  });

  it("finds a row in a list marked find, and says when nothing matches", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    openAt("/");
    await within(main()).findByRole("link", { name: "Buoys" });
    await userEvent.keyboard("{Control>}k{/Control}");
    const box = await screen.findByRole("combobox", { name: "Search tasks, settings, pages and names" });
    await userEvent.type(box, "north");
    expect(await screen.findByRole("option", { name: /north-anchor/ })).toBeInTheDocument();
    await userEvent.clear(box);
    await userEvent.type(box, "zzz");
    expect(await screen.findByText(/Nothing found for/)).toBeInTheDocument();
  });

  it("/ opens it but not while typing", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": SHORT_LIST });
    openAt("/");
    await within(main()).findByRole("link", { name: "Buoys" });
    await userEvent.keyboard("/");
    const box = await screen.findByRole("combobox", { name: "Search tasks, settings, pages and names" });
    await userEvent.type(box, "a/");
    expect(box).toHaveValue("a/");
  });
});

describe("the menu's parts on their own", () => {
  it("pluginTabs and pluginSettings: entry label, else the name; addresses escaped", () => {
    const list = { plugins: [{ id: "a-b", name: "A b", tabs: [{ key: "x_1", label: "X" }], settings: true },
      { id: "c", name: "C", section: { label: "See" }, tabs: [] }] } as never;
    expect(pluginTabs(list)).toEqual([{ plugin: "a-b", sectionLabel: "A b", key: "x_1", label: "X", to: "/p/a-b/x_1" }]);
    expect(pluginSettings(list)).toEqual([{ plugin: "a-b", label: "A b", to: "/settings/tools/a-b" }]);
    expect(pluginTabs(undefined)).toEqual([]);
    expect(pluginSettings(undefined)).toEqual([]);
  });

  it("buildSections: one entry per tool however its tabs arrive, a tab that is not a console address left out", () => {
    const team = buildNav(ADMIN_ME as never, { needsYou: 2 });
    const s = buildSections(team, [
      { plugin: "a", sectionLabel: "A", key: "one", label: "One", to: "/p/a/one", count: 2 },
      { plugin: "b", sectionLabel: "B", key: "x", label: "X", to: "https://elsewhere.test/" },
      { plugin: "a", sectionLabel: "A again", key: "two", label: "Two", to: "/p/a/two" },
      { plugin: "c", sectionLabel: "A", key: "z", label: "Z", to: "/p/c/z" },
    ], [{ plugin: "a", label: "A", to: "/settings/tools/a" }, { plugin: "bad", label: "Bad", to: "javascript:alert(1)" }]);
    expect(s.map((x) => [x.key, x.label, x.tabs.map((t) => t.label), x.count])).toEqual([
      ["home", "Home", ["Home"], 2],
      ["plugin:a", "A", ["One", "Two"], 2],
      ["plugin:c", "A", ["Z"], undefined],
      ["operate", "Operate", ["Services"], undefined],
      ["settings", "Settings", ["Tags", "Naming", "Sign-in", "People", "Updates", "Tell me", "Budget", "A", "Appearance"], undefined],
    ]);
    expect(buildAgentRows([{ plugin: "a", key: "k", label: "K", to: "/agents/a/k", dot: "fine", words: "Fine" }])[0].key).toBe("plugin:a:k");
    expect(buildAgentRows()).toEqual([]);
  });

  it("buildSections: tools with a group sit together under its heading, after the others; Console heads the entries after them", () => {
    const team = buildNav(ADMIN_ME as never);
    const s = buildSections(team, [
      { plugin: "s3", sectionLabel: "Amazon S3", group: "AWS", key: "o", label: "Overview", to: "/p/s3/o" },
      { plugin: "orchard", sectionLabel: "Orchard", key: "q", label: "Queue", to: "/p/orchard/q" },
      { plugin: "rs", sectionLabel: "Amazon Redshift", group: "AWS", key: "w", label: "Warehouse", to: "/p/rs/w" },
    ]);
    expect(s.map((x) => [x.key, x.heading])).toEqual([
      ["home", undefined], ["plugin:orchard", undefined], ["plugin:s3", "AWS"], ["plugin:rs", undefined],
      ["operate", "Console"], ["settings", undefined],
    ]);
    expect(buildSections(team, [{ plugin: "i", sectionLabel: "I", key: "q", label: "Q", to: "/p/i/q" }])
      .every((x) => !x.heading)).toBe(true);
    const list = { plugins: [{ id: "s3", name: "S3", section: { label: "Amazon S3", group: " AWS " },
      tabs: [tabOf("o", "Overview")] }] } as unknown as PluginList;
    expect(pluginTabs(list)[0].group).toBe("AWS");
  });

  it("buildAgentRows: each tool's agents under its heading, ungrouped tools first, then the groups", () => {
    const list = { plugins: [
      { id: "s3", name: "S3", section: { label: "Amazon S3", group: "AWS" }, tabs: [tabOf("o", "Overview")] },
      { id: "orchard", name: "Orchard", tabs: [tabOf("q", "Queue")] },
      { id: "ec2", name: "EC2", section: { label: "Amazon EC2", group: "AWS" }, tabs: [tabOf("o", "Overview")] },
    ] } as unknown as PluginList;
    const h = pluginHeadings(list);
    expect(h).toEqual([{ plugin: "orchard", heading: "Orchard" }, { plugin: "s3", heading: "AWS" }, { plugin: "ec2", heading: "AWS" }]);
    const row = (plugin: string, key: string) => ({ plugin, key, label: key, to: `/agents/${plugin}/${key}`, dot: "fine" as const, words: "Fine" });
    const rows = buildAgentRows([row("s3", "check"), row("ec2", "guard"), row("orchard", "claude"), row("gone", "x"), row("orchard", "codex")], h);
    expect(rows.map((r) => [r.key, r.heading])).toEqual([
      ["plugin:orchard:claude", "Orchard"], ["plugin:orchard:codex", "Orchard"], ["plugin:s3:check", "AWS"], ["plugin:ec2:guard", "AWS"],
      ["plugin:gone:x", undefined]]);
    expect(pluginHeadings(undefined)).toEqual([]);
  });

  it("isHere: the path, the path's own pages, a query when the item has one, never Home for another page", () => {
    expect(isHere("/", "/", "")).toBe(true);
    expect(isHere("/", "/p/a/b", "")).toBe(false);
    expect(isHere("/p/a/b", "/p/a/b", "?open=x")).toBe(true);
    expect(isHere("/p/a/b", "/p/a/b/c", "")).toBe(true);
    expect(isHere("/p/a/b", "/p/a/bc", "")).toBe(false);
    expect(isHere("/p/a/b", "/p/a/b", "?view=mine")).toBe(false);
    expect(isHere("/r?view=mine", "/r", "?view=mine")).toBe(true);
    expect(isHere("/r?view=mine", "/r", "?view=all")).toBe(false);
  });

  it("a page that fails to draw keeps the menu and says what to do, with no link to a console that is not there", () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const Boom = () => { throw new Error("bad shape"); };
    const { rerender } = render(<MemoryRouter><PageBoundary resetKey="/a" title="Buckets"><Boom /></PageBoundary></MemoryRouter>);
    // Found by these tests: it offered the "classic console", which this console does not have.
    expect(screen.getByRole("alert")).toHaveTextContent("This page didn’t open");
    // The page keeps its title, and the card is under it.
    expect(screen.getAllByRole("heading").map((h) => `${h.tagName} ${h.textContent}`)).toEqual(["H1 Buckets", "H2 This page didn’t open"]);
    expect(screen.queryByRole("link")).toBeNull();
    act(() => rerender(<MemoryRouter><PageBoundary resetKey="/b"><p>Fine again</p></PageBoundary></MemoryRouter>));
    expect(screen.getByText("Fine again")).toBeInTheDocument();
    err.mockRestore();
  });
});
