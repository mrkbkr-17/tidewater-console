import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { howItWent, readPlan, together } from "@/lib/several";

// Several rows with one plan (contract section 4, "Several at once"), with a made-up tool, Mill.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" },
  tabs: [{ key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels" }], request_types: [], agents: [], now_checks: [] };
const PAGE = "/api/v1/plugins/mill/pages/wheels", PLAN = "POST /api/v1/plugins/mill/plan", APPLY = "POST /api/v1/plugins/mill/apply";
const wheel = (n: string, state = "Running", more = {}) => ({ key: `k-${n}`, title: n, status: state, tone: "ok", facets: { state, bank: "north" }, pick: { name: n, id: `w-${n}` }, ...more });
const ACTIONS = [{ key: "start", label: "Start", doing: "Starting", did: "Started", plan: { type: "mill", action: "start" } },
  { key: "stop", label: "Stop", doing: "Stopping", did: "Stopped", plan: { type: "mill", action: "stop" } }];
const LIST = { contract: "v1", kind: "list", title: "Wheels", noun: { one: "wheel", many: "wheels" }, columns: [{ key: "title", label: "Name" }],
  filters: [{ key: "bank", label: "Bank" }], several: { by: "bank", most: 3, actions: ACTIONS },
  rows: [wheel("a"), wheel("b"), wheel("c"), wheel("d"), wheel("far", "Running", { facets: { state: "Running", bank: "south" } }),
    wheel("w-9", "Running", { pick: { id: "w-9", not: "Give it a name to pick it here." } }), wheel("group", "3 wheels", { pick: undefined })] };
const thing = (n: string) => ({ id: `w-${n}`, name: n, region: "north", state: "running", to: "stopped", per_month: 10.5 });
const PLANNED = { status: "planned", plan: { action: "stop", seal: "s1" }, servers: [thing("a"), thing("b")],
  left_out: [{ id: "w-c", name: "c", why: "is tagged Keep. To stop it anyway, open it and do it there." }], money: { kind: "saves", per_month: 21, unknown: 0 },
  notes: ["Together this saves about $21.00 a month if they stay stopped.", "The wheels stay.", "Left out, 1 in all:", "c (is tagged Keep)"], technical: ["StopWheel a"] };
const FAILED_B = { status: "differs", message: "Stopped 1 of 2 wheels.", undo_plan: { action: "start", seal: "u1", notes: ["Undo: only these."] },
  result: { found: { "w-a": "stopped" }, calls: [{ operation: "StopWheel", ok: true, instance: "w-a" }, { operation: "StopWheel", ok: false, error: "IncorrectState", instance: "w-b" }] } };

function world(extra: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [PAGE]: LIST, [PLAN]: PLANNED, [APPLY]: FAILED_B, ...extra });
}
const sheet = () => within(screen.getByTestId("sheet"));
const titled = (name: string) => screen.findByRole("heading", { name });
const bar = () => within(screen.getByRole("group", { name: "What you picked" }));
async function pick(...names: string[]) {
  openAt("/p/mill/wheels");
  for (const n of names) await userEvent.click(await screen.findByRole("checkbox", { name: `Pick ${n}` }));
}
const sent = (calls: { url: string; body: unknown }[], end: string) => calls.filter((c) => c.url.endsWith(end)).map((c) => c.body);

describe("picking", () => {
  it("a tool that sends none of it gets no ticks", async () => {
    world({ [PAGE]: { ...LIST, several: undefined } });
    openAt("/p/mill/wheels");
    await screen.findByText("far");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
  it("parts of the wrong shape are left out, and the list still opens", async () => {
    world({ [PAGE]: { ...LIST, several: { actions: [null, 3] } } });
    openAt("/p/mill/wheels");
    await screen.findByText("far");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
  it("an empty list has no bar and says so", async () => {
    world({ [PAGE]: { ...LIST, rows: [], empty: "No wheels yet." } });
    openAt("/p/mill/wheels");
    expect(await screen.findByText(/No wheels yet/)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "What you picked" })).toBeNull();
  });
  it("a row without a name says why, one that is no such thing has no tick, and Clear takes all off", async () => {
    world();
    await pick("a", "b");
    expect(screen.getByRole("checkbox", { name: "Pick w-9" })).toBeDisabled();
    expect(screen.getByText("Give it a name to pick it here.")).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Pick group" })).toBeNull();
    expect(bar().getByText("2 picked")).toBeInTheDocument();
    await userEvent.click(bar().getByRole("button", { name: "Clear" }));
    expect(screen.queryByRole("group", { name: "What you picked" })).toBeNull();
  });
  it("two banks, or too many, turn the buttons off and say why", async () => {
    world();
    await pick("a", "far");
    expect(bar().getByText("One plan covers one bank. You picked 1 in north and 1 in south.")).toBeInTheDocument();
    expect(bar().getByRole("button", { name: "Stop" })).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: "Pick far" }));
    for (const n of ["b", "c", "d"]) await userEvent.click(screen.getByRole("checkbox", { name: `Pick ${n}` }));
    expect(bar().getByText("One plan takes at most 3 wheels.")).toBeInTheDocument();
  });
});

describe("the plan, the change and Undo", () => {
  it("asks for one plan by name, shows what is left out, and changes nothing before the yes", async () => {
    const calls = world();
    await pick("a", "b", "c");
    await userEvent.click(bar().getByRole("button", { name: "Stop" }));
    await titled("Stop 2 wheels?");
    expect(sent(calls, "/plan")).toEqual([{ type: "mill", action: "stop", bank: "north", several: { names: ["a", "b", "c"] } }]);
    expect(within(sheet().getByRole("group", { name: "Left out" })).getByRole("listitem")).toHaveTextContent("c is tagged Keep. To stop it anyway, open it and do it there.");
    expect(sheet().getByText("Together this saves about $21.00 a month if they stay stopped.")).toBeInTheDocument();
    expect(sheet().getByRole("group", { name: "Notes" })).toHaveTextContent(/^The wheels stay\.$/);
    await userEvent.click(sheet().getByRole("button", { name: "Cancel" }));
    expect(sent(calls, "/apply")).toEqual([]);
    expect(bar().getByText("3 picked")).toBeInTheDocument();
  });
  it("names the one that failed, and Undo shows a plan of its own, once", async () => {
    const calls = world();
    await pick("a", "b");
    await userEvent.click(bar().getByRole("button", { name: "Stop" }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop 2 wheels" }));
    await titled("Stopped 1 of 2 wheels");
    expect(sheet().getByText("AWS refused it (IncorrectState). It was left as it is.")).toBeInTheDocument();
    await userEvent.click(sheet().getByRole("button", { name: "Undo" }));
    await titled("Start 1 wheel?");
    expect(sheet().getByText("Together this costs about $10.50 a month if they stay running.")).toBeInTheDocument();
    expect(sent(calls, "/apply")).toHaveLength(1);
    await userEvent.click(sheet().getByRole("button", { name: "Start 1 wheel" }));
    await waitFor(() => expect(sent(calls, "/apply")).toHaveLength(2));
    expect(sent(calls, "/apply")[1]).toEqual({ plan: FAILED_B.undo_plan });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).toBeNull());
  });
  it("nothing that can be stopped: says why, with only Close", async () => {
    world({ [PLAN]: { status: "nothing to do", servers: [], left_out: PLANNED.left_out } });
    await pick("c");
    await userEvent.click(bar().getByRole("button", { name: "Stop" }));
    await titled("Nothing to stop");
    expect(sheet().getByText("None of the wheels you picked can be stopped here.")).toBeInTheDocument();
    expect(sheet().queryByRole("button", { name: /Stop/ })).toBeNull();
  });
  it("a tool that refuses the plan, or does not answer the change, is said on the card", async () => {
    world({ [PLAN]: () => ({ status: 422, body: { error: "One of these wheels is gone." } }) });
    await pick("a");
    await userEvent.click(bar().getByRole("button", { name: "Stop" }));
    expect(await screen.findByText("One of these wheels is gone.")).toBeInTheDocument();
    cleanup();
    world({ [APPLY]: () => ({ status: 502, body: { error: "Mill did not answer." } }) });
    await pick("a");
    await userEvent.click(bar().getByRole("button", { name: "Stop" }));
    await userEvent.click(await screen.findByRole("button", { name: "Stop 2 wheels" }));
    expect(await titled("It is not known how this went")).toBeInTheDocument();
    expect(sheet().getByText("Mill did not answer.")).toBeInTheDocument();
  });
});

describe("a change that takes longer", () => {
  const start = async (rows: () => object[], answers: object[]) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const calls = world({ [PAGE]: () => ({ body: { ...LIST, rows: rows() } }), [APPLY]: () => ({ body: answers.length > 1 ? answers.shift()! : answers[0] }) });
    openAt("/p/mill/wheels");
    for (const n of ["a", "b"]) await user.click(await screen.findByRole("checkbox", { name: `Pick ${n}` }));
    await user.click(bar().getByRole("button", { name: "Stop" }));
    await user.click(await screen.findByRole("button", { name: "Stop 2 wheels" }));
    await titled("Stopping 2 wheels");
    return calls;
  };
  it("waits for the list, then asks once how it went", async () => {
    let state = "Stopping";
    const calls = await start(() => [wheel("a", state), wheel("b")], [{ status: "accepted", message: "Under way." }, FAILED_B]);
    await vi.advanceTimersByTimeAsync(9_000);
    expect(sent(calls, "/apply")).toHaveLength(1);
    state = "Stopped";
    await vi.advanceTimersByTimeAsync(9_000);
    await titled("Stopped 1 of 2 wheels");
    expect(sent(calls, "/apply")).toHaveLength(2);
    expect(sheet().getByRole("button", { name: "Undo" })).toBeInTheDocument();
  });
  it("sends nothing again when nothing changed", async () => {
    const calls = await start(() => [wheel("a"), wheel("b")], [{ status: "accepted", message: "Under way." }]);
    await vi.advanceTimersByTimeAsync(12_000);
    await titled("None was stopped");
    expect(sent(calls, "/apply")).toHaveLength(1);
  });
});

describe("reading a tool's words", () => {
  it("odd parts are left out", () => {
    expect(readPlan(null)).toMatchObject({ things: [], left: [], notes: [] });
    expect(readPlan({ servers: [null, 3, { id: "x", per_month: "much" }], left_out: "no" }).things).toEqual([expect.objectContaining({ id: "x", name: "x", month: null })]);
  });
  it("a price that is not known is not counted as none", () =>
    expect(together([{ id: "a", name: "a", to: "stopped", month: 2 }, { id: "b", name: "b", to: "stopped", month: null }], "saves"))
      .toBe("Together this saves about $2.00 a month if they stay stopped. 1 with no known price is not in it."));
  it("AWS not reached is not said to be a refusal", () =>
    expect(howItWent([{ id: "a", name: "a", to: "stopped" }], { status: "failed", result: { calls: [{ ok: false, error: "EndpointConnectionError", instance: "a" }] } })[0].why)
      .toBe("AWS was not reached (EndpointConnectionError). It was left as it is."));
});
