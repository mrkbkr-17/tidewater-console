import { fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, openNeed, type Answer } from "@/components/blocks/ops-testkit";
import { TAB_KEY } from "@/lib/tabs";

// Two tabs or two people changing the same thing at once: the second one is told, sees
// what is there now, and cannot confirm the old plan again. Made-up tool, Orchard.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const TOOL = { id: "orchard", name: "Orchard", version: "1.0.0", answering: true, section: { label: "Orchard" },
  tabs: [{ key: "trees", label: "Trees", kind: "list", source: "/v1/pages/trees" }], request_types: [], agents: [], now_checks: [] };
const PLAN = "POST /api/v1/plugins/orchard/plan", APPLY = "POST /api/v1/plugins/orchard/apply";

function orchard(extra: Record<string, Answer> = {}) {
  const house = { status: "Fruiting" };
  const calls = mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/orchard/pages/trees": () => ({ body: { contract: "v1", kind: "list", title: "Trees", empty: "No trees.",
      rows: [{ key: "pear", title: "Pear tree", status: house.status, tone: "ok",
        action: { key: "prune", label: "Prune", plan: { action: "prune", tree: "pear" } } }] } }),
    [PLAN]: { status: "planned", plan: { action: "prune", seal: "p1" }, summary: "Prune the pear tree" },
    [APPLY]: () => { house.status = "Pruned"; return { status: 409, body: { error: "Orchard: someone pruned it already." } }; },
    ...extra,
  });
  return { calls, house, made: (end: string) => calls.filter((c) => c.method === "POST" && c.url.endsWith(end)) };
}
const sheet = () => within(screen.getAllByTestId("sheet").at(-1)!);
async function confirm() {
  await userEvent.click(await screen.findByRole("button", { name: /Prune/ }));
  await userEvent.click(await sheet().findByRole("button", { name: "Make these changes" }));
}

describe("a plan someone else was faster with", () => {
  it("says so, shows what is there now, and offers a new plan in place of the old confirm", async () => {
    let n = 0;
    const o = orchard({ [PLAN]: () => ({ body: n++ ? { status: "nothing to do" }
      : { status: "planned", plan: { action: "prune", seal: "p1" }, summary: "Prune the pear tree" } }) });
    openAt("/p/orchard/trees");
    await confirm();
    const alert = await sheet().findByRole("alert");
    expect(alert).toHaveTextContent("someone pruned it already");
    expect(sheet().getByText(/The page now shows what is there\. Make a new plan/)).toBeInTheDocument();
    expect(alert).toHaveAttribute("data-tone", "warn");
    expect(sheet().queryByRole("button", { name: "Make these changes" })).toBeNull();
    expect(await screen.findByText("Pruned")).toBeInTheDocument();
    await userEvent.click(sheet().getByRole("button", { name: "Make a new plan" }));
    expect(await sheet().findByText(/it is already as asked/)).toBeInTheDocument();
    expect(sheet().queryByRole("alert")).toBeNull();
    expect(o.made("/plan").map((c) => c.body)).toEqual([{ action: "prune", tree: "pear" }, { action: "prune", tree: "pear" }]);
    expect(o.made("/apply")).toHaveLength(1);
  });

  it("the new plan is confirmed with its own seal", async () => {
    let n = 0;
    const o = orchard({ [PLAN]: () => ({ body: { status: "planned", plan: { seal: `p${++n}` }, summary: "Prune the pear tree" } }),
      [APPLY]: (_u: string, b: unknown) => ((b as { plan: { seal: string } }).plan.seal === "p2" ? { body: { status: "done" } }
        : { status: 409, body: { error: "Orchard: it changed." } }) });
    openAt("/p/orchard/trees");
    await confirm();
    await userEvent.click(await sheet().findByRole("button", { name: "Make a new plan" }));
    await userEvent.click(await sheet().findByRole("button", { name: "Make these changes" }));
    expect(await sheet().findByText(/Read back after the change/)).toBeInTheDocument();
    expect(o.made("/apply").map((c) => c.body)).toEqual([{ plan: { seal: "p1" } }, { plan: { seal: "p2" } }]);
  });

  it("any other refusal keeps the plan and its confirm, as before", async () => {
    orchard({ [APPLY]: () => ({ status: 422, body: { error: "Orchard: not in the rain." } }) });
    openAt("/p/orchard/trees");
    await confirm();
    expect(await sheet().findByRole("alert")).toHaveTextContent("not in the rain");
    expect(sheet().getByRole("button", { name: "Make these changes" })).toBeEnabled();
    expect(sheet().queryByRole("button", { name: "Make a new plan" })).toBeNull();
  });

  it("a plan that came with an answer in Needs you has nothing to ask again: it says to close and look", async () => {
    orchard({ "/api/v1/plugins/needs": { items: [{ id: "q1", plugin: "orchard", plugin_name: "Orchard", title: "Prune the pear tree?", why: "It is time.",
      choices: [{ key: "yes", label: "Prune it", what: "Shows the plan." }, { key: "no", label: "Not now", what: "Leaves it." }] }], total: 1, not_answering: [] },
    "POST /api/v1/plugins/orchard/needs/q1/answer": { status: "plan", plan: { seal: "n1" }, summary: "Prune the pear tree" } });
    openAt("/");
    await userEvent.click(within(await openNeed("Prune the pear tree?")).getByRole("button", { name: "Answer" }));
    await userEvent.click(await sheet().findByRole("button", { name: "Make these changes" }));
    expect(await sheet().findByText("Close this and look at what is there now.")).toBeInTheDocument();
    expect(sheet().queryByRole("button", { name: "Make a new plan" })).toBeNull();
  });
});

describe("a tool's page in two tabs", () => {
  it("a change made here is told to the other tabs", async () => {
    orchard({ [APPLY]: { status: "done" } });
    openAt("/p/orchard/trees");
    await confirm();
    await sheet().findByText(/Read back after the change/);
    expect(JSON.parse(localStorage.getItem(TAB_KEY)!)).toMatchObject({ kind: "changed", plugin: "orchard" });
  });

  it("a change made in another tab shows here at once", async () => {
    const o = orchard();
    openAt("/p/orchard/trees");
    expect(await screen.findByText("Fruiting")).toBeInTheDocument();
    o.house.status = "Pruned";
    const msg = JSON.stringify({ id: "many-1", from: "another-tab", kind: "changed", plugin: "orchard" });
    fireEvent(window, Object.assign(new Event("storage"), { key: TAB_KEY, newValue: msg }));
    expect(await screen.findByText("Pruned")).toBeInTheDocument();
  });
});
