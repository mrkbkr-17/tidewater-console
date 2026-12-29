import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Query } from "@tanstack/react-query";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { BUSY_FAST, BUSY_SLOW, busyPoll, busyWords } from "@/lib/busy";
import { Spinner } from "@/components/blocks/plugin-kit";
import { cleanPage } from "@/lib/page-shape";
import type { PageDoc } from "@/lib/plugins";

// Busy buttons: no second press while a service is already starting. A made-up tool, Furnace, with one furnace page (like a warehouse: Start or Stop) and a list of ovens.
// While a thing is starting, resuming, pausing or stopping, its buttons and the confirm of its plan card wait, with a
// spinner, and the page is read again until it settles. All data made up.

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

const TOOL = {
  id: "furnace", name: "Furnace", version: "1.0.0", answering: true, section: { label: "Furnace" },
  tabs: [{ key: "furnace", label: "Furnace", kind: "detail", source: "/v1/pages/furnace" },
    { key: "ovens", label: "Ovens", kind: "list", source: "/v1/pages/ovens" }],
  request_types: [], agents: [], now_checks: [],
};
const START = { key: "start", label: "Start", plan: { action: "start" }, primary: true };
const STOP = { key: "stop", label: "Stop", plan: { action: "stop" }, primary: true };
const TUNE = { key: "tune", label: "Tune", plan: { action: "tune" } };
const furnace = (status: string, extra: Record<string, unknown> = {}) => ({
  contract: "v1", kind: "detail", title: "Furnace", status, tone: "ok", facts: [{ label: "Heat", value: "low" }],
  actions: [status === "Running" ? STOP : START, TUNE], ...extra,
});
const oven = (key: string, status: string, extra: Record<string, unknown> = {}) => ({
  key, title: `Oven ${key}`, status, tone: "ok", action: { key: "power", label: status === "Running" ? "Stop" : "Start", plan: { action: "power", oven: key } }, ...extra,
});
const ovens = (...rows: unknown[]) => ({ contract: "v1", kind: "list", title: "Ovens",
  actions: [{ key: "new", label: "New oven", plan: { action: "new" }, primary: true }], rows });

/** Answers in turn: each read gets the next one, the last one again after that. */
const inTurn = (...bodies: unknown[]) => { let n = 0; return () => ({ body: bodies[Math.min(n++, bodies.length - 1)] }); };
const reads = (calls: Call[], path: string) => calls.filter((c) => c.method === "GET" && c.url === path).length;
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
const FURNACE = "/api/v1/plugins/furnace/pages/furnace";
const OVENS = "/api/v1/plugins/furnace/pages/ovens";

function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "furnace", name: "Furnace", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 2, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [FURNACE]: furnace("Running"),
    [OVENS]: ovens(oven("a", "Running"), oven("b", "Paused")),
    "POST /api/v1/plugins/furnace/plan": { status: "planned", plan: { action: "start", seal: "s1" }, summary: "Start the furnace" },
    "POST /api/v1/plugins/furnace/apply": { status: "done", result: {} },
    ...extra,
  });
}
const main = () => within(screen.getByRole("main"));

describe("which words mean busy", () => {
  it("words in busy are shown; true uses the status; false is never busy", () => {
    expect(busyWords({ busy: "Resuming, ready in a few minutes", status: "Paused" })).toBe("Resuming, ready in a few minutes");
    expect(busyWords({ busy: true, status: "Warming" })).toBe("Warming");
    expect(busyWords({ busy: true })).toBe("Changing");
    expect(busyWords({ busy: "  ", status: "Running" })).toBeNull();
    expect(busyWords({ busy: false, status: "Starting" })).toBeNull();
    expect(busyWords(null)).toBeNull();
  });

  it.each(["Starting", "resuming", "PAUSING", "Stopping…", "Restarting (2 of 3)", "Rebooting", "Changing", "Modifying", "Resizing"])(
    "a status that starts with %s is busy without the field", (s) => {
    expect(busyWords({ status: s })).toBe(s);
  });

  it.each(["Running", "Paused", "Stopped", "Started", "Changes waiting", "Not usable", "", " starting"])(
    "a status %j is not busy", (s) => {
    expect(busyWords({ status: s })).toBe(s.trim().toLowerCase().startsWith("starting") ? s.trim() : null);
  });

  it("the page reader keeps busy as words or yes/no and leaves out any other shape", () => {
    const page = (busy: unknown) => cleanPage({ kind: "detail", title: "F", busy, rows: [{ key: "a", title: "A", busy }] }) as PageDoc;
    expect(page("Warming").busy).toBe("Warming");
    expect(page(true).busy).toBe(true);
    expect(page(false).busy).toBe(false);
    for (const odd of [1, { a: 1 }, ["x"], null]) {
      expect(page(odd).busy).toBeUndefined();
      expect(page(odd).rows![0].busy).toBeUndefined();
    }
  });

  it("a busy page is read again every 5 seconds for a minute, then every 15; a settled one is not", () => {
    vi.useFakeTimers();
    const q = { state: { data: { kind: "detail", title: "F", status: "Resuming" } } } as unknown as Query<PageDoc, Error, PageDoc, readonly unknown[]>;
    expect(busyPoll(q)).toBe(BUSY_FAST);
    vi.advanceTimersByTime(59_000);
    expect(busyPoll(q)).toBe(BUSY_FAST);
    vi.advanceTimersByTime(2_000);
    expect(busyPoll(q)).toBe(BUSY_SLOW);
    (q.state as { data: unknown }).data = { kind: "detail", title: "F", status: "Running" };
    expect(busyPoll(q)).toBe(false);
    (q.state as { data: unknown }).data = { kind: "list", title: "L", rows: [{ key: "a", title: "A", status: "Ok", busy: "Warming" }] };
    expect(busyPoll(q)).toBe(BUSY_FAST);   // a fresh start after it settled
    (q.state as { data: unknown }).data = undefined;
    expect(busyPoll(q)).toBe(false);
  });
});

describe("a page that is busy", () => {
  it("holds every button with a spinner and says why, then gives them back when it settles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = api({ [FURNACE]: inTurn(furnace("Paused", { busy: "Resuming, ready in a few minutes" }), furnace("Paused", { busy: "Resuming, ready in a few minutes" }), furnace("Running")) });
    openAt("/p/furnace/furnace");
    const status = await main().findByText(/These buttons come back when it settles/);
    expect(status).toHaveTextContent("Resuming, ready in a few minutes. These buttons come back when it settles.");
    expect(main().getByRole("button", { name: "Start" })).toBeDisabled();
    expect(main().getByRole("button", { name: "Tune" })).toBeDisabled();
    expect(main().getAllByTestId("spinner").length).toBeGreaterThan(0);
    await tick(BUSY_FAST);
    expect(reads(calls, FURNACE)).toBe(2);
    await tick(BUSY_FAST);
    await waitFor(() => expect(main().getByRole("button", { name: "Stop" })).toBeEnabled());
    expect(main().getByRole("button", { name: "Tune" })).toBeEnabled();
    expect(main().queryByTestId("spinner")).toBeNull();
    expect(await screen.findByText("Furnace: Running.")).toBeInTheDocument();
    // Settled: no more reads on the busy clock.
    await tick(BUSY_FAST * 4);
    expect(reads(calls, FURNACE)).toBe(3);
  });

  it("a tool that sends only the word Changing (as the Redshift tool does today) is busy too", async () => {
    api({ [FURNACE]: { ...furnace("Changing"), tone: "attention", actions: [TUNE] } });
    openAt("/p/furnace/furnace");
    expect(await main().findByRole("button", { name: "Tune" })).toBeDisabled();
    expect(main().getByRole("status", { name: "" })).toHaveTextContent("Changing. These buttons come back when it settles.");
  });

  it("busy: false keeps the buttons and reads no faster, whatever the status says", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = api({ [FURNACE]: furnace("Starting soon", { busy: false }) });
    openAt("/p/furnace/furnace");
    expect(await main().findByRole("button", { name: "Start" })).toBeEnabled();
    expect(main().queryByTestId("spinner")).toBeNull();
    await tick(BUSY_FAST * 3);
    expect(reads(calls, FURNACE)).toBe(1);
  });

  it("a busy list page holds its own buttons at the top", async () => {
    api({ [OVENS]: { ...ovens(oven("a", "Running")), busy: "Cleaning every oven" } });
    openAt("/p/furnace/ovens");
    const top = await main().findByRole("button", { name: "New oven" });
    expect(top).toBeDisabled();
    expect(top).toHaveAttribute("title", "Cleaning every oven: waits until it settles");
  });
});

describe("a row that is busy", () => {
  it("holds only that row's button, with the spinner and its words in place of the status", async () => {
    api({ [OVENS]: ovens(oven("a", "Running"), oven("b", "Starting")) });
    openAt("/p/furnace/ovens");
    const busy = await main().findByRole("status", { name: "Starting" });
    expect(within(busy).getByTestId("spinner")).toBeInTheDocument();
    const [stopA, startB] = main().getAllByRole("button", { name: /^(Stop|Start)$/ });
    expect(stopA).toHaveTextContent("Stop");
    expect(stopA).toBeEnabled();
    expect(startB).toBeDisabled();
    expect(startB).toHaveAttribute("aria-busy", "true");
    expect(main().getByRole("button", { name: "New oven" })).toBeEnabled();
  });

  it("the list is read again while a row is busy and the row's button comes back when it settles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = api({ [OVENS]: inTurn(ovens(oven("b", "Paused", { busy: "Resuming" })), ovens(oven("b", "Running"))) });
    openAt("/p/furnace/ovens");
    expect(await main().findByRole("button", { name: "Start" })).toBeDisabled();
    await tick(BUSY_FAST);
    expect(await main().findByRole("button", { name: "Stop" })).toBeEnabled();
    expect(await screen.findByText("Oven b: Running.")).toBeInTheDocument();
    await tick(BUSY_FAST * 3);
    expect(reads(calls, OVENS)).toBe(2);
  });
});

describe("the confirm of a plan card", () => {
  it("waits while the thing it came from turns busy, and comes back when it settles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Read 1: the page; read 2: the card looks again (someone else pressed Start meanwhile); read 3: settled.
    const calls = api({ [FURNACE]: inTurn(furnace("Paused"), furnace("Paused", { busy: "Resuming" }), furnace("Paused")) });
    openAt("/p/furnace/furnace");
    await userEvent.click(await main().findByRole("button", { name: "Start" }));
    const sheet = within(await screen.findByTestId("sheet"));
    await sheet.findByText("Start the furnace");
    const confirm = await sheet.findByRole("button", { name: "Make these changes" });
    await waitFor(() => expect(confirm).toBeDisabled());
    expect(sheet.getByText(/Confirm waits until it settles/)).toHaveTextContent("Resuming. Confirm waits until it settles.");
    await tick(BUSY_FAST);
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(sheet.queryByText(/Confirm waits/)).toBeNull();
    await userEvent.click(confirm);
    await waitFor(() => expect(calls.filter((c) => c.method === "POST" && c.url.endsWith("/apply"))).toHaveLength(1));
  });

  it("from a row: the confirm waits on that row only", async () => {
    const calls = api({ [OVENS]: inTurn(ovens(oven("a", "Running"), oven("b", "Paused")), ovens(oven("a", "Stopping"), oven("b", "Paused"))) });
    openAt("/p/furnace/ovens");
    await userEvent.click((await main().findAllByRole("button", { name: "Start" }))[0]);
    const sheet = within(await screen.findByTestId("sheet"));
    const confirm = await sheet.findByRole("button", { name: "Make these changes" });
    // The card read the list again: oven a is stopping now, oven b (where Start was pressed) is not.
    await waitFor(() => expect(reads(calls, OVENS)).toBe(2));
    await waitFor(() => expect(screen.getByRole("status", { name: "Stopping", hidden: true })).toBeInTheDocument());
    expect(confirm).toBeEnabled();
    expect(within(screen.getByTestId("sheet")).queryByText(/Confirm waits/)).toBeNull();
  });

  it("after a change, the page shows it busy and there is no second click", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let started = false;
    const calls = api({
      [FURNACE]: () => ({ body: started ? furnace("Paused", { busy: "Resuming" }) : furnace("Paused") }),
      "POST /api/v1/plugins/furnace/apply": () => { started = true; return { body: { status: "done", result: {} } }; },
    });
    openAt("/p/furnace/furnace");
    await userEvent.click(await main().findByRole("button", { name: "Start" }));
    const sheet = within(await screen.findByTestId("sheet"));
    await userEvent.click(await sheet.findByRole("button", { name: "Make these changes" }));
    await sheet.findByText("Done. Read back after the change: as planned.");
    await userEvent.click(sheet.getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(main().getByRole("button", { name: "Start" })).toBeDisabled());
    await userEvent.click(main().getByRole("button", { name: "Start" }), { pointerEventsCheck: 0 });
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(calls.filter((c) => c.method === "POST" && c.url.endsWith("/plan"))).toHaveLength(1);
  });
});

describe("the busy wheel for people who ask for less motion", () => {
  it("is a turning wheel that hides itself and a still hourglass that shows itself when motion is reduced", () => {
    render(<Spinner className="size-5" />);
    const box = screen.getByTestId("spinner");
    expect(box).toHaveAttribute("aria-hidden");
    const turning = box.querySelector("[data-motion=turning]")!, still = box.querySelector("[data-motion=still]")!;
    expect(turning.getAttribute("class")).toMatch(/animate-spin/);
    expect(turning.getAttribute("class")).toMatch(/motion-reduce:hidden/);
    expect(still.getAttribute("class")).toMatch(/(^| )hidden( |$)/);
    expect(still.getAttribute("class")).toMatch(/motion-reduce:inline-block/);
    expect(still.getAttribute("class")).not.toMatch(/animate-/);
    for (const icon of [turning, still]) expect(icon.getAttribute("class")).toMatch(/size-5/);
  });
});
