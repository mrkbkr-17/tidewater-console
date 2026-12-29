import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { cleanPage } from "@/lib/page-shape";
import { placeOf, viewsOf, type Tab } from "@/lib/page-views";
import { cleanPlanAnswer, type PlanAnswer } from "@/lib/plugins";

// Views under a tab, steps one after the other, and a list in pages asked from the page itself (contract section 4). A made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "home", label: "Home", kind: "summary", source: "/v1/pages/home" }, { key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels" }] };
const TABS = TOOL.tabs as Tab[];
const AT = "/api/v1/plugins/mill/pages/";
const list = (title: string, more = {}) => ({ contract: "v1", kind: "list", title, rows: [{ key: "a", title: `${title} one` }], ...more });
const view = (key: string, label: string, open: string) => ({ key, label, open });
const VIEWS = [view("list", "List", "/v1/pages/wheels"), view("rows", "Rows", "/v1/pages/rows"), view("turns", "All turns", "/v1/pages/wheels/turns")];
const FAILED = { kind: "figures", title: "Failed most", rows: [{ label: "wheel-9", figure: "3 of 30", meter: { value: 3, of: 30, tone: "broken" },
  button: { label: "Show them", open: "/v1/pages/wheels/turns?search=wheel-9&show=failed", in_place: true } }] };

function turns(url: string) {
  const ask = new URL(url, "http://x").searchParams, q = ask.get("search") || "", show = ask.get("show") || "all", page = Number(ask.get("page")) || 1;
  const total = q ? 3 : 300, to = (n: number) => `/v1/pages/wheels/turns?${new URLSearchParams({ ...(q && { search: q }), page: String(n) })}`;
  return { body: list("All turns", { views: VIEWS, search: false, rows: [{ key: "t", title: q || `turn on page ${page}` }],
    board: [{ panels: [{ kind: "note", title: "Old news", button: { label: "Try again", open: "/v1/pages/wheels/turns?fresh=1", in_place: true } }, FAILED] }],
    paged: { source: "/v1/pages/wheels/turns", search: { key: "search", value: q, placeholder: "Search turns" }, total, from: page * 10 - 9, to: page * 10,
      previous: page > 1 ? to(page - 1) : null, next: q ? null : to(page + 1),
      filters: [{ key: "show", label: "Result", picked: show, as: "chips", choices: [{ value: "all", label: "All" }, { value: "failed", label: "Failed" }] }] } }) };
}
const ROWS = list("Rows", { rows: [{ key: "r", title: "night", open: "/v1/pages/rows/night", cells: { steps: { text: "3 steps", parts: ["fine", "failed", 7] } } }],
  columns: [{ key: "title", label: "Row" }, { key: "steps", label: "Steps" }],
  links: [view("view-list", "List", "/v1/pages/wheels"), view("view-turns", "All turns", "/v1/pages/wheels/turns"), view("help", "About rows", "/v1/pages/about")] });
const NIGHT = { contract: "v1", kind: "detail", title: "night", facts: [{ label: "Starts", value: "At two" }], links: [view("all", "Show all its turns", "/v1/pages/wheels/turns?search=wheel-9")],
  board: [{ panels: [{ kind: "figures", title: "Steps", look: "steps", rows: [{ n: 1, label: "wash", line: "Took 2 minutes", state: "fine", tone: "ok" }, { n: 2, label: "dry", state: "failed" }, { n: 3, label: "fold", state: "not-run" }] }] },
    { panels: [{ kind: "note", title: "It was too wet.", tone: "broken", at_step: 2 }] }, { panels: [{ kind: "note", title: "No such step", at_step: 9 }] }] };

function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [AT + "wheels"]: list("Wheels", { views: VIEWS }), [AT + "wheels/turns"]: turns, [AT + "rows"]: ROWS, [AT + "rows/night"]: NIGHT, ...extra });
}
const here = () => decodeURIComponent(window.location.pathname + window.location.search);
const asked = (calls: Call[]) => calls.filter((c) => c.url.startsWith(AT)).map((c) => c.url.slice(AT.length));
const views = async () => within(await screen.findByRole("navigation", { name: "Views" }));

describe("the second row of tabs", () => {
  it("lead from one to the other in the tab's place, the open one marked", async () => {
    api(); openAt("/p/mill/wheels");
    expect((await views()).getByRole("link", { name: "List" })).toHaveAttribute("aria-current", "page");
    await userEvent.click((await views()).getByRole("link", { name: "All turns" }));
    expect(await screen.findByText("turn on page 1")).toBeInTheDocument();
    expect(here()).toBe("/app/p/mill/wheels?part=wheels/turns");
    expect((await views()).getByRole("link", { name: "All turns" })).toHaveAttribute("aria-current", "page");
    await userEvent.click((await views()).getByRole("link", { name: "List" }));
    expect(await screen.findByText("Wheels one")).toBeInTheDocument();
    expect(here()).toBe("/app/p/mill/wheels");
  });

  it("sent as links, the page itself stands after the tab's own, and only the other links are links", async () => {
    api(); openAt("/p/mill/wheels?part=rows");
    expect((await views()).getAllByRole("link").map((a) => a.textContent)).toEqual(["List", "Rows", "All turns"]);
    expect(screen.getByText("About rows")).toBeInTheDocument();
    expect(screen.getAllByText("All turns")).toHaveLength(1);
  });

  it("a page the tool does not have says so, and an address that is not the tool's is not asked for", async () => {
    const calls = api({ [AT + "gone"]: () => ({ status: 404, body: { detail: "No such page." } }) }); openAt("/p/mill/wheels?part=gone");
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Wheels");
    await waitFor(() => expect(asked(calls)).toContain("gone"));
    expect(screen.queryByRole("navigation", { name: "Views" })).toBeNull();
    openAt("/p/mill/wheels?part=../../../me");
    expect(asked(calls).some((a) => a.includes(".."))).toBe(false);
  });
});

describe("a list in pages asked from its own page", () => {
  it("puts the question in the address; its own word reads again with the search kept", async () => {
    const calls = api(); openAt("/p/mill/wheels?part=wheels/turns&p.page=2");
    expect(await screen.findByText("turn on page 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(asked(calls).map(decodeURIComponent)).toContain("wheels/turns?page=2&fresh=1"));
    expect(await screen.findByText("turn on page 2")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Show them" }));
    await waitFor(() => expect(here()).toBe("/app/p/mill/wheels?part=wheels/turns&p.search=wheel-9&p.show=failed"));
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveValue("wheel-9"));
    expect(document.querySelector(".board-figures .bg-crit")).not.toBeNull();
  });
});

describe("steps one after the other", () => {
  it("stand on a line in the card before its facts, each note under its step; a list opened from there takes its place on the tab", async () => {
    api(); openAt("/p/mill/wheels?part=rows");
    expect((await screen.findByTestId("step-bar")).children).toHaveLength(3);
    await userEvent.click(screen.getByRole("button", { name: /night/ }));
    const flow = await screen.findByTestId("step-flow");
    const steps = within(flow).getAllByRole("listitem");
    expect(steps.map((s) => s.dataset.state)).toEqual(["fine", "failed", "not-run"]);
    expect(within(steps[1]).getByTestId("step-note")).toHaveTextContent("It was too wet.");
    expect(within(flow).queryByText("No such step")).toBeNull();
    expect(screen.getByText("No such step")).toBeInTheDocument();
    expect(flow.compareDocumentPosition(screen.getByText("At two")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: /Show all its turns/ }));
    await waitFor(() => expect(here()).toBe("/app/p/mill/wheels?part=wheels/turns&p.search=wheel-9"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("what a tool sends is cleaned", () => {
  const page = (more: object) => cleanPage({ contract: "v1", kind: "list", title: "T", rows: [], ...more })!;
  it("odd views, steps and parts do no harm", () => {
    expect(page({ views: 7 }).views).toBeUndefined();
    expect(viewsOf(page({ views: [7, { key: "a" }, VIEWS[0]] }), "/v1/pages/wheels", TABS)).toEqual([]);
    expect(viewsOf(page({ links: [view("other", "Other", "/v1/pages/x")] }), "/v1/pages/wheels", TABS)).toEqual([]);
    const cell = page({ rows: [{ key: "a", title: "a", cells: { steps: { text: "x", parts: ["fine", null, 3] } } }] }).rows![0].cells!.steps;
    expect(cell).toMatchObject({ parts: ["fine", "", ""] });
  });
  it("a list with no way to a tab stays in its card", () => {
    expect(placeOf(page({ views: [VIEWS[1], VIEWS[2]] }), "/v1/pages/rows", TABS)).toBeNull();
    expect(placeOf(page({}), "/v1/pages/wheels", TABS)).toBeNull();
    expect(placeOf(page({ views: VIEWS }), "/v1/pages/rows", TABS)).toEqual({ tab: "wheels", search: "part=rows" });
  });
  it("a plan's exact calls may come as `technical`", () => {
    expect(cleanPlanAnswer({ technical: ["glue:StartTrigger x"] } as PlanAnswer).details).toEqual(["glue:StartTrigger x"]);
    expect(cleanPlanAnswer({ technical: ["b"], details: ["a"] } as PlanAnswer).details).toEqual(["a"]);
  });
});