import { screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { cleanPage } from "@/lib/page-shape";
import { cleanPluginList, pluginHeadings, pluginTabs } from "@/lib/plugins";
import { buildNav, buildSections } from "./nav";

// Tools with odd names, titles and headings in the menu and on their pages.
// The server's side is in tests/test_odd_names.py, how it is drawn in web/e2e/tests/odd-names.spec.ts.

beforeEach(() => localStorage.clear());
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const tool = (id: string, name: string, group?: string) => ({ id, name, version: "1", answering: true, section: { label: name, group }, request_types: [],
  tabs: [{ key: "pans", label: "Pans", kind: "list", source: "/v1/pages/pans" }] });
const menuOf = (plugins: unknown[]) => buildSections(buildNav(ADMIN_ME as never), pluginTabs(cleanPluginList({ plugins }))).map((s) => [s.heading, s.label]);

describe("the menu's headings", () => {
  it("are one however the tools write them; the first tool's spelling shows, the tools stay in order", () => {
    const plugins = [tool("a", "zebra", "Caf\u{e9}"), tool("b", "Boats", "AWS"), tool("c", "Aardvark", "Cafe\u{301}"), tool("d", "Oars", "aws"),
      tool("e", "Nets", "A\u{200b}WS"), tool("f", "Alone"), tool("g", "Lock  keeper", "Lock  keeper"), tool("h", "Gate", "Lock keeper")];
    expect(menuOf(plugins)).toEqual([[undefined, "Home"], [undefined, "Alone"], ["Caf\u{e9}", "zebra"], [undefined, "Aardvark"], ["AWS", "Boats"], [undefined, "Oars"],
      [undefined, "Nets"], ["Lock  keeper", "Lock  keeper"], [undefined, "Gate"], ["Console", "Operate"], [undefined, "Settings"]]);
    expect(new Set(pluginHeadings(cleanPluginList({ plugins })).map((h) => h.heading)).size).toBe(4);
  });

  it("stay apart when they are other words", () => {
    expect(menuOf([tool("a", "A", "Cafe"), tool("b", "B", "Caf\u{e9}")]).slice(1, 3)).toEqual([["Cafe", "A"], ["Caf\u{e9}", "B"]]);
  });
});

describe("a page's title", () => {
  it("that nobody can see is none; anything else is kept as sent", () => {
    const title = (t: unknown) => cleanPage({ kind: "summary", title: t })!.title;
    for (const t of ["", "  ", "\u{200b}", " \u{2060}\u{feff} ", "\u{3164}", "\u{301}", undefined, null, {}]) expect(title(t), JSON.stringify(t)).toBe("");
    for (const t of ["0", "?", "\u{6c34}", "\u{1f373}", "a\u{200b}b"]) expect(title(t)).toBe(t);
    expect(title(7)).toBe("7");
  });

  it("missing, takes the tab's name: the page, its list and its search box", async () => {
    mockApi({ "/api/v1/plugins": { plugins: [tool("kettles", "Kettles")], registered: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
      "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
      "/api/v1/plugins/kettles/pages/pans": { kind: "list", title: " \u{200b}", search: true, rows: [{ key: "p1", title: "Pan one" }, { key: "p2", title: "Pan two" }] } });
    openAt("/p/kettles/pans");
    expect(await screen.findByRole("heading", { level: 1, name: "Pans" })).toBeVisible();
    const list = await screen.findByRole("list", { name: "Pans" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.getByRole("heading", { level: 2, name: "Pans" })).toBeVisible();
  });
});
