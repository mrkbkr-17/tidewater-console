import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { PLAN_WAIT_MS } from "@/lib/ask-plan";

// A plan asked for while its tool is still starting: the console has just restarted and the tool takes over
// a second to answer. The page waits and asks again. A made-up tool, Mill.

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" },
  tabs: [{ key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels" }], request_types: [], agents: [], now_checks: [] };
const reg = (state: string) => ({ id: "mill", name: "mill", state, reasons: [], version: null, address: null, tabs: 1, checked_at: null });
const UP = { plugins: [TOOL], waiting: 0, registered: [reg("ok")], folder: null };
const STARTING = { plugins: [], waiting: 1, registered: [reg("starting")], folder: null };
const GONE = { plugins: [], waiting: 0, registered: [], folder: null };
const SAID = "This tool is not plugged in just now. It may still be starting, or it was removed.";
const NO = { status: 404, body: { error: SAID } };
const YES = { status: 200, body: { status: "planned", plan: { action: "stop", seal: "s1" }, summary: "Stop the north wheel" } };
const row = { key: "north", title: "north", status: "Running", tone: "ok", actions: [{ key: "stop", label: "Stop", plan: { action: "stop" }, ask: { yes: "Stop it", no: "Keep running" } }] };
const PAGE = { contract: "v1", kind: "list", title: "Wheels", rows: [row], actions: [{ key: "all", label: "Stop all", plan: { action: "stop" } }, { key: "new", label: "New wheel", form: "/v1/forms/wheel" }] };
const FORM = { contract: "v1", kind: "form", title: "New wheel", fields: [{ key: "name", label: "Wheel name", kind: "text", required: true }], submit: { label: "Show the plan", plan: { action: "new" } } };

/** `list` is what the server says of its tools once the first plan was asked for; `plan` what it says to a plan. */
function world(list: unknown, plan: { status: number; body: unknown }) {
  const w = { list, plan, asked: 0 };
  const extra: Record<string, Answer> = {
    "/api/v1/plugins": () => ({ body: w.asked ? w.list : UP }),
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/plugins/mill/pages/wheels": PAGE,
    "/api/v1/plugins/mill/forms/wheel": () => { w.asked++; return w.plan; },
    "POST /api/v1/plugins/mill/plan": () => { w.asked++; return w.plan; },
    "POST /api/v1/plugins/mill/apply": { status: "done", result: {} } };
  return Object.assign(w, { calls: mockApi(extra) });
}
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const user = () => userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTimeAsync(ms) });
const press = async (name: string) => user().click(await screen.findByRole("button", { name }));
const card = () => within(screen.getByTestId("sheet"));

beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

describe("a plan asked for while the tool is still starting", () => {
  it("waits in its card, asks again and shows the plan", async () => {
    const w = world(STARTING, NO);
    openAt("/p/mill/wheels");
    await press("Stop all");
    await tick(1_500);
    expect(w.asked).toBeGreaterThan(1);
    expect(card().getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText(SAID)).toBeNull();
    w.list = UP; w.plan = YES;
    await tick(1_500);
    expect(await card().findByText("Stop the north wheel")).toBeInTheDocument();
  });

  it("a button in a row waits too, and its change is sent once", async () => {
    const w = world(STARTING, NO);
    openAt("/p/mill/wheels");
    await press("Stop");
    await press("Stop it");
    await tick(1_500);
    expect(screen.queryByTestId("row-trouble")).toBeNull();
    w.list = UP; w.plan = YES;
    await tick(1_500);
    expect(await screen.findByText("“Stop” went through for north.")).toBeInTheDocument();
    expect(w.calls.filter((c) => c.url.endsWith("/apply"))).toHaveLength(1);
  });

  it("a tool that was removed is said at once, with one request", async () => {
    const w = world(GONE, NO);
    openAt("/p/mill/wheels");
    await press("Stop all");
    expect(await card().findByText(SAID)).toBeInTheDocument();
    await tick(3_000);
    expect(w.asked).toBe(1);
  });

  it("a tool that never comes is said in the end", async () => {
    const w = world(STARTING, NO);
    openAt("/p/mill/wheels");
    await press("Stop all");
    // The list in the menu is read again every minute; this is over before that.
    await tick(PLAN_WAIT_MS + 2_000);
    expect(await screen.findByText(SAID)).toBeInTheDocument();
    const asked = w.asked;
    await tick(3_000);
    expect(w.asked).toBe(asked);
  });

  it("a card that was closed asks no more", async () => {
    const w = world(STARTING, NO);
    openAt("/p/mill/wheels");
    await press("Stop all");
    await user().keyboard("{Escape}");
    const asked = w.asked;
    await tick(4_000);
    expect(w.asked).toBe(asked);
  });
});

describe("a form opened from a button while the tool is still starting", () => {
  it("waits in its card, asks again and shows the form, with no Try again", async () => {
    const w = world(STARTING, NO);
    openAt("/p/mill/wheels");
    await press("New wheel");
    await tick(1_500);
    expect(w.asked).toBeGreaterThan(1);
    expect(card().getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText(SAID)).toBeNull();
    expect(card().queryByRole("button", { name: "Try again" })).toBeNull();
    w.list = UP; w.plan = { status: 200, body: FORM };
    await tick(1_500);
    expect(await card().findByLabelText("Wheel name")).toBeInTheDocument();
  });

  it("of a tool that was removed is said at once, with one request", async () => {
    const w = world(GONE, NO);
    openAt("/p/mill/wheels");
    await press("New wheel");
    expect(await card().findByText(SAID)).toBeInTheDocument();
    await tick(3_000);
    expect(w.asked).toBe(1);
  });

  it("of a tool that never comes is said in the end, with Try again", async () => {
    world(STARTING, NO);
    openAt("/p/mill/wheels");
    await press("New wheel");
    await tick(PLAN_WAIT_MS + 2_000);
    expect(await card().findByText(SAID)).toBeInTheDocument();
    expect(card().getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("asks no more once its card is closed", async () => {
    const w = world(STARTING, NO);
    openAt("/p/mill/wheels");
    await press("New wheel");
    await user().keyboard("{Escape}");
    const asked = w.asked;
    await tick(4_000);
    expect(w.asked).toBe(asked);
  });
});
