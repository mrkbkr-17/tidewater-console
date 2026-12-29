import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { cleanPluginList, pluginAgentRows, pluginSettings, pluginTabs } from "@/lib/plugins";
import { buildNav, buildSections } from "./nav";

// The menu across tools: the entries in the server's order (by id), duplicates
// (labels, tool ids, tab keys, agent rows), hidden entries, and a tool list of the wrong shape, with made-up tools.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
beforeEach(() => localStorage.clear());

const tabOf = (key: string, label: string, kind = "summary") => ({ key, label, kind, source: `/v1/pages/${key}` });
const tool = (id: string, label: string, tabs = [tabOf("main", "Main")], more: object = {}) =>
  ({ id, name: label, version: "1", answering: true, section: { label }, request_types: [], tabs, ...more });
const PAGE = { kind: "summary", title: "A page", cards: [] };
const BASE = { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/plugins/anchors/pages": PAGE,
  "/api/v1/plugins/buoys/pages": PAGE, "/api/v1/plugins/charts/pages": PAGE };

const main = () => screen.getByRole("navigation", { name: "Main" });
const bar = () => screen.getByRole("navigation", { name: "Sections" });
const names = (nav: HTMLElement) => within(nav).getAllByRole("link").map((a) => a.textContent);
const lit = (nav: HTMLElement) => within(nav).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page")
  .map((a) => a.getAttribute("href"));

describe("entries in order, and duplicates", () => {
  it("two tools with the same label each keep an entry of their own; only the one shown is lit", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": { plugins: [tool("anchors", "Harbour"), tool("buoys", "Harbour")], registered: [] } });
    openAt("/p/buoys/main");
    await within(main()).findAllByRole("link", { name: "Harbour" });
    expect(names(main())).toEqual(["Home", "Harbour", "Harbour", "Operate", "Settings"]);
    expect(lit(main())).toEqual(["/app/p/buoys/main"]);
    expect(lit(bar())).toEqual(["/app/p/buoys/main"]);
  });

  it("a tool named like a console entry gets its own entry, and the console's own Settings stays the one lit there", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": { plugins: [tool("anchors", "Settings")], registered: [] } });
    openAt("/settings/appearance");
    await waitFor(() => expect(within(main()).getAllByRole("link", { name: "Settings" })).toHaveLength(2));
    expect(names(main())).toEqual(["Home", "Settings", "Operate", "Settings"]);
    expect(lit(main())).toEqual(["/app/settings/tags"]);
  });

  it("the same tool twice in a list is one entry, the first; the same tab twice is one tab", () => {
    const list = { plugins: [
      tool("anchors", "Anchors", [tabOf("log", "Log"), tabOf("log", "Log again"), tabOf("map", "Map")]),
      tool("anchors", "Anchors again", [tabOf("other", "Other")]),
      tool("buoys", "Buoys"),
    ] } as never;
    expect(pluginTabs(list).map((t) => [t.plugin, t.sectionLabel, t.key, t.label])).toEqual([
      ["anchors", "Anchors", "log", "Log"], ["anchors", "Anchors", "map", "Map"], ["buoys", "Buoys", "main", "Main"]]);
    const s = buildSections(buildNav(ADMIN_ME as never), pluginTabs(list));
    expect(s.map((x) => x.key)).toEqual(["home", "plugin:anchors", "plugin:buoys", "operate", "settings"]);
    expect(new Set(s.flatMap((x) => x.tabs.map((t) => t.key))).size).toBe(s.flatMap((x) => x.tabs).length);
  });

  it("two tools with the same label and settings each get their own Settings page", () => {
    const list = { plugins: [tool("anchors", "Harbour", undefined, { settings: true }), tool("buoys", "Harbour", undefined, { settings: true })] } as never;
    expect(pluginSettings(list)).toEqual([
      { plugin: "anchors", label: "Harbour", to: "/settings/tools/anchors" },
      { plugin: "buoys", label: "Harbour", to: "/settings/tools/buoys" }]);
  });

  it("the same agent twice is one row; the same agent key in two tools is two rows", () => {
    const rows = pluginAgentRows([
      { plugin: "anchors", key: "watch", label: "Watch", tone: "ok" },
      { plugin: "anchors", key: "watch", label: "Watch again", tone: "broken" },
      { plugin: "buoys", key: "watch", label: "Watch", tone: "attention" },
    ] as never);
    expect(rows.map((r) => [r.plugin, r.key, r.label, r.dot])).toEqual([
      ["anchors", "watch", "Watch", "fine"], ["buoys", "watch", "Watch", "held"]]);
  });

  it("hiding one tool's agent leaves another tool's agent of the same key in the menu", async () => {
    const user = (await import("@testing-library/user-event")).default.setup();
    mockApi({ ...BASE, "/api/v1/plugins": { plugins: [tool("anchors", "Anchors"), tool("buoys", "Buoys")], registered: [] },
      "/api/v1/plugins/agents": { rows: [
        { plugin: "anchors", key: "watch", label: "Anchor watch", tone: "ok" },
        { plugin: "buoys", key: "watch", label: "Buoy watch", tone: "ok" }] } });
    openAt("/");
    const agents = await screen.findByRole("navigation", { name: "Agents" });
    await within(agents).findByRole("link", { name: /Buoy watch/ });
    await user.click(within(agents).getByRole("button", { name: "Hide Anchor watch from menu" }));
    expect(within(agents).queryByRole("link", { name: /Anchor watch/ })).toBeNull();
    expect(within(agents).getByRole("link", { name: /Buoy watch/ })).toBeTruthy();
    expect(within(agents).getByRole("button", { name: "Show 1 hidden" })).toBeTruthy();
  });
});

describe("a tool list of the wrong shape", () => {
  const ODD = { plugins: [
    null, "anchors", 7, [],
    { name: "No id", tabs: [tabOf("main", "Main")] },
    { id: "bad id/..", name: "Bad", tabs: [tabOf("main", "Main")] },
    { id: "no-tabs", name: "No tabs" },
    { id: "tabs-word", name: "Word", tabs: "main" },
    { id: "odd-tabs", name: "Odd tabs", section: "S", tabs: [null, { key: "k" }, { label: "No key" }, { key: 5, label: "Five" },
      { key: "../x", label: "Way out" }, tabOf("fine", "Fine")] },
    tool("buoys", "Buoys"),
  ], registered: [] };

  it("is read as far as it is sound: odd tools and tabs left out, the rest in order", () => {
    const clean = cleanPluginList(ODD);
    expect(clean.plugins.map((p) => [p.id, p.tabs.map((t) => t.key)])).toEqual([
      ["no-tabs", []], ["tabs-word", []], ["odd-tabs", ["fine"]], ["buoys", ["main"]]]);
    expect(pluginTabs(clean).map((t) => [t.plugin, t.sectionLabel, t.key])).toEqual([
      ["odd-tabs", "Odd tabs", "fine"], ["buoys", "Buoys", "main"]]);
    for (const bad of [undefined, null, "x", 5, [], {}, { plugins: "x" }, { plugins: {} }]) {
      expect(cleanPluginList(bad).plugins).toEqual([]);
    }
    expect(cleanPluginList({ plugins: [], registered: [{ id: "x" }], folder: "/f" })).toMatchObject({ registered: [{ id: "x" }], folder: "/f" });
  });

  it("keeps the console drawing its menu instead of stopping every page", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": ODD });
    openAt("/");
    await within(main()).findByRole("link", { name: "Buoys" });
    expect(names(main())).toEqual(["Home", "Odd tabs", "Buoys", "Operate", "Settings"]);
  });
});
