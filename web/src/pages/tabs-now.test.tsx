import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// Tabs that come and go (contract section 5): a tool with nothing in it yet is one page. A made-up tool, Kiln.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TABS = [["overview", "Overview", "summary"], ["pots", "Pots", "list"], ["costs", "Costs", "summary"]].map(([key, label, kind]) => ({ key, label, kind, source: `/v1/pages/${key}` }));
const tool = (now: string[]) => ({ id: "kiln", name: "Kiln", version: "1", answering: true, section: { label: "Kiln" }, request_types: [], agents: [], now_checks: [],
  tabs: TABS.filter((t) => now.includes(t.key)), away: TABS.map((t) => t.key).filter((k) => !now.includes(k)) });
const NONE = { title: "No pots yet", line: "A pot is made of clay. The smallest costs $2.00.",
  looked: { line: "Looked in account ending 6666, at 16:31.", button: { label: "Look again", open: "/v1/pages/pots?fresh=1", in_place: true } },
  more: [{ label: "Look in another region", open: "/v1/pages/pots/regions" }] };
const pots = (now: string[], rows: unknown[] = []) => ({ contract: "v1", kind: "list", title: "Pots", rows, tabs_now: now, none: NONE,
  actions: [{ key: "new", label: "New pot", form: "/v1/forms/new", primary: true }] });
const ALL = TABS.map((t) => t.key);

/** The tool as it is now: `state.list` in the tool list, `state.page` on its pages. */
function kiln(state: { list: string[]; page: string[] }) {
  return mockApi({ "/api/v1/plugins": () => ({ body: { plugins: [tool(state.list)], registered: [], folder: null } }), "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/kiln/pages/overview": { kind: "summary", title: "Overview", cards: [{ label: "Pots", value: 1 }] },
    "/api/v1/plugins/kiln/pages/pots": () => ({ body: pots(state.page, state.page.length > 1 ? [{ key: "a", title: "First pot" }] : []) }) });
}
const main = () => within(screen.getByRole("main"));

describe("a tool with nothing in it yet", () => {
  it("is one page: no row of tabs, one button, where it looked and the small buttons", async () => {
    kiln({ list: ["pots"], page: ["pots"] }); openAt("/p/kiln/pots");
    const box = await screen.findByTestId("none-yet");
    expect(box).toHaveTextContent("No pots yet");
    expect(within(box).getByTestId("looked")).toHaveTextContent("Looked in account ending 6666, at 16:31.");
    expect(within(box).getAllByRole("button").map((b) => b.textContent)).toEqual(["New pot", "Look again", "Look in another region"]);
    expect(main().getAllByRole("button", { name: "New pot" })).toHaveLength(1);
    expect(screen.queryByRole("link", { name: "Overview" })).toBeNull();
    expect(screen.getAllByRole("link", { name: /^Kiln/ })[0]).toHaveAttribute("href", "/app/p/kiln/pots");
  });

  it.each(["/p/kiln/overview?q=x", "/p/kiln/costs/at/costs/one", "/p/kiln/costs/slow"])("an old address opens the one page (%s)", async (at) => {
    kiln({ list: ["pots"], page: ["pots"] }); openAt(at);
    expect(await screen.findByTestId("none-yet")).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/app/p/kiln/pots");
  });

  it("has its tabs with the answer that shows the first thing, without a reload", async () => {
    const state = { list: ["pots"], page: ["pots"] }, calls = kiln(state);
    openAt("/p/kiln/pots");
    await screen.findByTestId("none-yet");
    state.list = ALL; state.page = ALL;
    await userEvent.click(screen.getByRole("button", { name: "Look again" }));
    expect(await screen.findByText("First pot")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Overview" })).toHaveAttribute("href", "/app/p/kiln/overview");
    expect(screen.queryByTestId("none-yet")).toBeNull();
    // Both agree now: nothing asks again and again.
    const asked = calls.length;
    await new Promise((r) => setTimeout(r, 150));
    expect(calls.length).toBe(asked);
  });

  it("a page and a list that never agree are not asked for ever", async () => {
    const calls = kiln({ list: ["pots"], page: ALL }); openAt("/p/kiln/pots");
    await screen.findByText("First pot");
    await waitFor(() => expect(calls.filter((c) => c.url === "/api/v1/plugins").length).toBeGreaterThan(1));
    await new Promise((r) => setTimeout(r, 150));
    expect(calls.filter((c) => c.url === "/api/v1/plugins").length).toBeLessThan(4);
  });
});
