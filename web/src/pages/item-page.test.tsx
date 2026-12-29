import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { factCards, topActions } from "@/components/blocks/item-page";
import { cleanPage } from "@/lib/page-shape";

// One row as a page of its own (contract section 4). A made-up tool, Mill, with a list of wheels.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" },
  tabs: [{ key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels" }], request_types: [], agents: [], now_checks: [] };
const PAGE = "/api/v1/plugins/mill/pages/wheels", ONE = `${PAGE}/north`, PLAN = "POST /api/v1/plugins/mill/plan", APPLY = "POST /api/v1/plugins/mill/apply";
const button = (key: string, label: string, more = {}) => ({ key, label, plan: { action: key }, ...more });
const wheel = (key: string, more = {}) => ({ key, title: key, status: "Running", tone: "ok", open: `/v1/pages/wheels/${key}`, facets: { state: "Running" },
  actions: [button("stop", "Stop", { ask: { yes: "Stop it", no: "Keep running" } }), button("restart", "Restart"), button("remove", "Remove", { menu: true, warn: true, not_now: "Stop it first" })], ...more });
const LIST = { contract: "v1", kind: "list", title: "Wheels", rows_as: "page", search: true, columns: [{ key: "size", label: "Size" }], filters: [{ key: "state", label: "State" }], rows: [wheel("north"), wheel("south")] };
const NORTH = { contract: "v1", kind: "detail", title: "north", details: "4 m · oak · w-01", status: "Running", tone: "ok", status_line: "for 12 days",
  facts: [{ label: "Owner", value: "Priya N." }, { group: "Costs", group_line: "Stopping it saves $3.", label: "Together", value: "$4.00" },
    { group: "Who can reach it", label: "Gate", details: "Open to everyone", action: button("shut", "Shut it") },
    { group: "Who can reach it", label: "Lock", value: "Old", action: button("lock", "Change it", { ask: { yes: "Change the lock" } }) }],
  actions: [button("stop", "Stop"), button("paint", "Paint it")] };

function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, [PAGE]: LIST, [ONE]: NORTH,
    [PLAN]: { status: "planned", plan: { seal: "s1" }, summary: "Do it" }, [APPLY]: { status: "done", result: {} }, ...extra });
}
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST").map((c) => c.url.split("/").pop());
const page = () => screen.findByTestId("item-page");

describe("one row as a page of its own", () => {
  it("opens in the list's place, and Back shows the list with its words and filters", async () => {
    api(); openAt("/p/mill/wheels?q=nor&f.state=Running");
    await userEvent.click(await screen.findByRole("button", { name: "north" }));
    await page();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "north" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(window.location.search).toBe("?q=nor&f.state=Running&open=north");
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent(/north$/);
    await userEvent.click(screen.getByRole("button", { name: "Back to Wheels" }));
    expect(await screen.findByRole("searchbox")).toHaveValue("nor");
    expect(window.location.search).toBe("?q=nor&f.state=Running");
    expect(screen.getByRole("navigation", { name: "Breadcrumb" })).not.toHaveTextContent("north");
  });

  it("opened by its address, Back goes to the list, not out of it", async () => {
    api(); openAt("/p/mill/wheels?f.state=Running&open=north");
    await page();
    await userEvent.click(screen.getByRole("button", { name: "Back to Wheels" }));
    await screen.findByRole("button", { name: "south" });
    expect(window.location.search).toBe("?f.state=Running");
  });

  it("the top has the row's buttons and what only the page sends behind the menu; the facts stand in cards", async () => {
    api(); openAt("/p/mill/wheels?open=north");
    const at = within(await page());
    await at.findByText("4 m · oak · w-01");
    expect(at.getByTestId("item-state")).toHaveTextContent(/^Running\s*for 12 days$/);
    const top = within(at.getByRole("group", { name: "Buttons for north" }));
    expect(top.getAllByRole("button").map((b) => b.getAttribute("aria-label") || b.textContent)).toEqual(["Stop", "Restart", "More for north"]);
    await userEvent.click(top.getByRole("button", { name: "More for north" }));
    expect((await screen.findAllByRole("menuitem")).map((i) => i.textContent)).toEqual(["RemoveStop it first", "Paint it"]);
    await userEvent.keyboard("{Escape}");
    expect(at.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["About", "Costs", "Who can reach it"]);
    expect(at.getByText("Stopping it saves $3.")).toBeInTheDocument();
  });

  it("a fact's button opens the plan card; one with ask asks in its place, then plans and applies", async () => {
    const calls = api(); openAt("/p/mill/wheels?open=north");
    await userEvent.click(await screen.findByRole("button", { name: "Shut it" }));
    const card = await screen.findByRole("dialog");
    await within(card).findByRole("button", { name: "Make these changes" });
    expect(posts(calls)).toEqual(["plan"]);
    await userEvent.click(within(card).getByRole("button", { name: "Cancel" }));
    await userEvent.click(await screen.findByRole("button", { name: "Change it" }));
    expect(posts(calls)).toEqual(["plan"]);
    await userEvent.click(screen.getByRole("button", { name: "Change the lock" }));
    await screen.findByText("“Change it” went through for Lock.");
    expect(posts(calls)).toEqual(["plan", "plan", "apply"]);
  });

  it("while the row is busy every button waits, and the page is read again when it settles", async () => {
    const calls = api({ [PAGE]: { ...LIST, rows: [wheel("north", { busy: "Stopping" })] } });
    openAt("/p/mill/wheels?open=north");
    expect(await screen.findByRole("button", { name: "Shut it" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Restart" })).toBeDisabled();
    expect(screen.getByTestId("item-state")).toHaveTextContent(/^Stopping$/);
    expect(calls.some((c) => c.url === ONE)).toBe(true);
  });

  it("a row that is not there says so, and one whose page is gone leads back", async () => {
    api({ [ONE]: () => ({ status: 404, body: { error: "No such wheel." } }) });
    openAt("/p/mill/wheels?open=west");
    expect(await screen.findByTestId("record-missing")).toHaveTextContent("Not in this list");
    window.history.pushState({}, "", "/app/p/mill/wheels?open=north");
    window.dispatchEvent(new PopStateEvent("popstate"));
    const gone = await screen.findByTestId("record-gone");
    await userEvent.click(within(gone).getByRole("button", { name: "Back to Wheels" }));
    await screen.findByRole("button", { name: "south" });
  });
});

describe("a tool that does not ask for it", () => {
  it("keeps the pop-up card, with the fact's button in it", async () => {
    const calls = api({ [PAGE]: { ...LIST, rows_as: undefined } }); openAt("/p/mill/wheels");
    await userEvent.click(await screen.findByRole("button", { name: "north" }));
    const card = within(await screen.findByRole("dialog"));
    expect(screen.queryByTestId("item-page")).toBeNull();
    await userEvent.click(await card.findByRole("button", { name: "Change it" }));
    await screen.findByRole("button", { name: "Make these changes" });
    expect(posts(calls)).toEqual(["plan"]);
  });
});

it("odd shapes: a fact keeps its place without a broken button, a group stands once, an old row's one action is the button", () => {
  const doc = cleanPage({ kind: "detail", title: "W", facts: [{ label: "A", value: 1, action: { label: "Nothing" } }, { label: "B", group: "G" }, { label: "C" }, { label: "D", group: "G", group_line: "Foot" }] })!;
  expect(doc.facts![0].action).toBeUndefined();
  expect(factCards(doc.facts!).map((c) => [c.title, c.line, c.facts.map((f) => f.label)])).toEqual([["About", undefined, ["A", "C"]], ["G", "Foot", ["B", "D"]]]);
  const row = { key: "a", title: "A", status: "", tone: "idle" as const, action: button("x", "X") };
  expect(topActions(row).map((a) => a.key)).toEqual(["x"]);
  expect(topActions({ ...row, action: undefined }, { kind: "detail", title: "", actions: [button("y", "Y", { confirm_name: "a" })] })).toMatchObject([{ key: "y", warn: true }]);
});
