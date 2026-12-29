import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { partPath, partSource } from "@/lib/page-part";
import { cleanPage } from "@/lib/page-shape";

// Several pages in one tab, what cannot be undone in a row, and round buttons with an All of their own (contract section 4). A made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "tidy", label: "Tidy", kind: "list", source: "/v1/pages/tidy" }, { key: "home", label: "Home", kind: "summary", source: "/v1/pages/home" }] };
const AT = "/api/v1/plugins/mill/pages/";
const VIEWS = { label: "Tidy", items: [{ key: "list", label: "What to tidy", open: "/v1/pages/tidy" }, { key: "rule", label: "The rule", open: "/v1/pages/tidy-rule" }] };

/** Two long lists; without `views` the tool sends only a link to the other one, as Tidewater S3 does. */
const list = (path: string, title: string, other: [string, string], views: boolean) => (url: string) => {
  const ask = new URL(url, "http://x").searchParams, page = Number(ask.get("page")) || 1, show = ask.get("show") || "all";
  return { body: { contract: "v1", kind: "list", title, columns: [{ key: "title", label: "Wheel" }, { key: "what", label: "What would happen" }],
    rows: [{ key: "a", title: `${title} ${show} ${page}`, cells: { what: { text: "It is oiled.", warn: "The old oil is gone." } } }],
    links: [{ key: "other", label: other[0], open: other[1], in_place: true }, { key: "again", label: "Read again", open: `/v1/pages/${path}?again=1`, in_place: true },
      { key: "about", label: "About", open: "/v1/pages/about" }],
    ...(views ? { views: VIEWS } : {}),
    long: { source: `/v1/pages/${path}`, matched: 20, pager: { page, pages: 2, ask: "page", previous: page > 1, next: page < 2 },
      pick: { key: "show", label: "Show", as: "chips", value: show, choices: [{ value: "all", label: "All", count: 20 }, { value: "old", label: "Old", count: 3 }] } } } };
};
function api(views = false, extra: Record<string, Answer> = {}): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [AT + "tidy"]: list("tidy", "Tidy", ["The rule", "/v1/pages/tidy-rule"], views), [AT + "tidy-rule"]: list("tidy-rule", "Rule", ["What to tidy", "/v1/pages/tidy"], views), ...extra });
}
const here = () => window.location.search;

describe("several pages in one tab", () => {
  it("a link in the page's place leads to the other page, with its own buttons and pages, and Back returns", async () => {
    const calls = api(); openAt("/p/mill/tidy?show=old");
    await userEvent.click(await screen.findByRole("link", { name: "The rule" }));
    expect(await screen.findByText("Rule all 1")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(here()).toBe("?part=tidy-rule");
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("Rule all 2")).toBeInTheDocument();
    expect(here()).toBe("?part=tidy-rule&page=2");
    expect(calls.map((c) => c.url)).toContain(AT + "tidy-rule?page=2");
    window.history.back();
    expect(await screen.findByText("Tidy old 1")).toBeInTheDocument();
  });

  it("a shared address opens it; a link of the page drawn now is asked again as it stands", async () => {
    const calls = api(); openAt("/p/mill/tidy?part=tidy-rule&page=2");
    expect(await screen.findByText("Rule all 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Read again" }));
    await waitFor(() => expect(calls.map((c) => c.url)).toContain(AT + "tidy-rule?again=1&page=2"));
    expect(here()).toBe("?part=tidy-rule&page=2");
    expect(screen.getByRole("link", { name: "What to tidy" })).toHaveAttribute("href", "/app/p/mill/tidy");
  });

  it("with `views` they are a second row of tabs, in place of the link", async () => {
    api(true); openAt("/p/mill/tidy");
    const tabs = await screen.findByRole("navigation", { name: "Tidy" });
    expect(within(tabs).getByText("What to tidy")).toHaveAttribute("aria-current", "page");
    expect(screen.getAllByText("The rule")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Read again" })).toBeInTheDocument();
    await userEvent.click(within(tabs).getByRole("link", { name: "The rule" }));
    expect(await screen.findByText("Rule all 1")).toBeInTheDocument();
    expect(within(screen.getByRole("navigation", { name: "Tidy" })).getByText("The rule")).toHaveAttribute("aria-current", "page");
  });

  it("a panel's button leads there too", async () => {
    api(false, { [AT + "home"]: { contract: "v1", kind: "summary", title: "Home", board: [{ panels: [
      { kind: "note", title: "Nothing to tidy", card: true, button: { label: "See the rule", open: "/v1/pages/tidy-rule", in_place: true } }] }] } });
    openAt("/p/mill/home");
    await userEvent.click(await screen.findByRole("link", { name: "See the rule" }));
    expect(await screen.findByText("Rule all 1")).toBeInTheDocument();
    expect(window.location.pathname + here()).toBe("/app/p/mill/home?part=tidy-rule");
  });

  it("with `settings`, a panel's button and a link lead to the tool's page in Settings", async () => {
    const way = { label: "Choose a wheel", open: "/v1/pages/tidy-rule", in_place: true, settings: true };
    api(false, { [AT + "home"]: { contract: "v1", kind: "summary", title: "Home", links: [{ key: "choose", ...way, label: "Choose" }], board: [{ panels: [
      { kind: "note", title: "No wheel yet", card: true, button: way }] }] } });
    openAt("/p/mill/home");
    expect(await screen.findByRole("link", { name: "Choose a wheel" })).toHaveAttribute("href", "/app/settings/tools/mill");
    expect(screen.getByRole("link", { name: "Choose" })).toHaveAttribute("href", "/app/settings/tools/mill");
  });
});

describe("a long list's rows and round buttons", () => {
  it("what cannot be undone has a line of its own; a tool's own All stands alone", async () => {
    api(); openAt("/p/mill/tidy");
    expect(await screen.findByTestId("cell-warn")).toHaveTextContent("The old oil is gone.");
    expect(within(screen.getByRole("group", { name: "Show" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["All 20", "Old 3"]);
  });
});

describe("addresses", () => {
  const TAB = { key: "tidy", source: "/v1/pages/tidy" };
  it("an odd page in the address is passed over", () => {
    expect(partSource(TAB.source, "tidy-rule")).toBe("/v1/pages/tidy-rule");
    for (const odd of [null, "", "..", "../me", "a//b", "a?b=1", "a%2Fb", "/x", "tidy", "x".repeat(130)]) expect(partSource(TAB.source, odd)).toBe(TAB.source);
  });
  it("only a page of the tool's own has one, and a link cannot set the console's words", () => {
    expect(partPath("mill", TAB, TAB.source, "/v1/pages/tidy-rule?show=none&display=1&part=x")).toBe("/p/mill/tidy?show=none&part=tidy-rule");
    expect(partPath("mill", TAB, "/v1/pages/tidy-rule", "/v1/pages/tidy")).toBe("/p/mill/tidy");
    expect(partPath("mill", TAB, TAB.source, "/v1/pages/tidy?again=1")).toBe("");
    for (const odd of ["/v1/apply", "https://example.com/v1/pages/x", "/v1/pages/../plan", "/v1/pages/a b"]) expect(partPath("mill", TAB, TAB.source, odd)).toBeNull();
  });
  it("views without an address are left out", () => {
    const page = cleanPage({ contract: "v1", kind: "list", title: "T", rows: [], views: { items: [{ key: "a", label: "A" }, VIEWS.items[1]] } })!;
    expect(page.views!.items.map((v) => v.key)).toEqual(["rule"]);
  });
});