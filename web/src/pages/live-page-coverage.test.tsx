import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";

// The live parts of the console with made-up tools: the Now box (Home and
// the top bar's Now button, read every 30 seconds), the agent page (its row and page read every 30 seconds) and Peek
// (a running run read every 2 seconds), with no data, many tools and slow or failing updates. All data made up.

const tool = (id: string, extra: Record<string, unknown> = {}) => ({
  id, name: `${id[0].toUpperCase()}${id.slice(1)} (made up)`, version: "1.0.0", answering: true, section: { label: id },
  tabs: [{ key: id, label: `${id} list`, kind: "list", source: `/v1/pages/${id}` }], request_types: [],
  agents: [], now_checks: [{ key: id, label: id }], ...extra,
});
const reg = (id: string, state = "ok") => ({ id, name: id, state, reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null });
const KILN = tool("kiln", { agents: [{ key: "firing", label: "Firing" }] });
const ROW = { plugin: "kiln", key: "firing", label: "Firing", tone: "ok", line: "Fired 3 pots.", last_run: "2026-12-17T03:00:00Z",
  next_run: null, tab: "kiln", page: "/v1/pages/agents/firing" };
const PAGE = { contract: "v1", kind: "summary", title: "Firing", cards: [{ label: "Pots fired", value: 3 }],
  runs: [{ key: "r1", title: "Night firing", status: "Running", tone: "ok", running: true, peek: "/v1/pages/agents/firing/runs/r1" }] };
const PEEK = "/api/v1/plugins/kiln/pages/agents/firing/runs/r1";

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [KILN], registered: [reg("kiln")], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [ROW] },
    "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/kiln/pages/agents/firing": PAGE,
    ...extra,
  });
}
/** An answer that comes back by count: the n-th read gets answers[n] (the last one after that). */
const inTurn = (...answers: Array<{ status?: number; body: unknown }>) => {
  let n = 0;
  return () => answers[Math.min(n++, answers.length - 1)];
};
const nowBox = () => screen.findByRole("region", { name: "Now" });
const reads = (calls: Call[], path: string) => calls.filter((c) => c.url === path || c.url.startsWith(path + "?")).length;
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

describe("The Now box: no data", () => {
  it("no tool plugged in: nothing running, said in words", async () => {
    api({ "/api/v1/plugins": { plugins: [], registered: [], folder: null } });
    openAt("/");
    const box = await nowBox();
    expect(await within(box).findByText("No tool reports a Now line yet.")).toBeInTheDocument();
    expect(within(box).getByRole("link", { name: /Tools\s*0 plugged in/ })).toBeInTheDocument();
  });

  it("a line with a zero number shows the zero", async () => {
    api({ "/api/v1/plugins/now": { lines: [{ plugin: "kiln", label: "Kiln", tone: "ok", line: "Cold.", numbers: [{ label: "Pots", value: 0 }] }] } });
    openAt("/");
    const box = await nowBox();
    expect(await within(box).findByText("0 pots")).toBeInTheDocument();
  });
});

describe("The Now box: many tools", () => {
  it("fifty tools: fifty lines, each opening its own tool, a broken one in red, the tools count", async () => {
    const ids = Array.from({ length: 50 }, (_, i) => `kiln${String(i).padStart(2, "0")}`);
    api({
      "/api/v1/plugins": { plugins: ids.map((id) => tool(id)), registered: [...ids.map((id) => reg(id)), reg("gone", "down")], folder: null },
      "/api/v1/plugins/now": { lines: ids.map((id, i) => ({ plugin: id, label: id, tone: i === 7 ? "broken" : "ok",
        line: i === 7 ? `${id} did not answer in time.` : `${id} is fine.`, numbers: [{ label: "Pots", value: i }] })) },
    });
    openAt("/");
    const box = await nowBox();
    await within(box).findByText("kiln49 is fine.");
    const links = within(box).getAllByRole("link");
    expect(links).toHaveLength(51);
    expect(links[0]).toHaveTextContent(/50\s*plugged in · 1 need a look/);
    expect(links[1]).toHaveAttribute("href", "/app/p/kiln00/kiln00");
    expect(within(box).getByText("kiln07 did not answer in time.")).toHaveClass("text-crit");
  });
});

describe("The Now box: slow and failing updates", () => {
  it("a slow first read says it is loading, and draws the lines when they come", async () => {
    let release: (v: unknown) => void = () => {};
    const slow = new Promise((r) => { release = r; });
    const calls = api();
    const base = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/v1/plugins/now") {
        await slow;
        return new Response(JSON.stringify({ lines: [{ plugin: "kiln", label: "Kiln", tone: "ok", line: "Warm.", numbers: [] }] }),
          { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return base(url, init);
    }));
    openAt("/");
    const box = await nowBox();
    expect(within(box).getByRole("status")).toHaveTextContent("Loading what's running…");
    release(null);
    expect(await within(box).findByText("Warm.")).toBeInTheDocument();
    expect(calls).toBeDefined();
  });

  it("every 30 seconds the lines are read again and the new ones replace the old", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = api({ "/api/v1/plugins/now": inTurn(
      { body: { lines: [{ plugin: "kiln", label: "Kiln", tone: "ok", line: "Warming up.", numbers: [] }] } },
      { body: { lines: [{ plugin: "kiln", label: "Kiln", tone: "attention", line: "Too hot.", numbers: [] }] } }) });
    openAt("/");
    const box = await nowBox();
    await within(box).findByText("Warming up.");
    await tick(30_000);
    expect(await within(box).findByText("Too hot.")).toHaveClass("text-warn");
    expect(within(box).queryByText("Warming up.")).toBeNull();
    expect(reads(calls, "/api/v1/plugins/now")).toBe(2);
  });

  it("a read that fails after a good one keeps the last lines and says when they are from", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api({ "/api/v1/plugins/now": inTurn(
      { body: { lines: [{ plugin: "kiln", label: "Kiln", tone: "ok", line: "Warming up.", numbers: [] }] } },
      { status: 502, body: { error: "Kiln did not answer." } }) });
    openAt("/");
    const box = await nowBox();
    await within(box).findByText("Warming up.");
    await tick(30_000);
    expect(await within(box).findByText(/could not be read just now/)).toHaveTextContent(/the lines above are from \d\d:\d\d/);
    expect(within(box).getByText("Warming up.")).toBeInTheDocument();
  });

  it("the first read failing says so, not 'nothing running'", async () => {
    api({ "/api/v1/plugins/now": () => ({ status: 503, body: { error: "Busy." } }) });
    openAt("/");
    const box = await nowBox();
    expect(await within(box).findByText(/could not be read just now/)).toBeInTheDocument();
    expect(within(box).queryByText("No tool reports a Now line yet.")).toBeNull();
  });

  it("the top bar's Now dot is not green when the lines could not be read", async () => {
    api({ "/api/v1/plugins/now": () => ({ status: 503, body: { error: "Busy." } }) });
    openAt("/services");
    const button = await screen.findByRole("button", { name: "Now: what the tools are doing" });
    await waitFor(() => expect(button.querySelector("span[style]")!.getAttribute("style")).toContain("--warn"));
  });

  it("the top bar's Now dot follows the worst line, read again", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api({ "/api/v1/plugins/now": inTurn(
      { body: { lines: [{ plugin: "kiln", label: "Kiln", tone: "ok", line: "Fine.", numbers: [] }] } },
      { body: { lines: [{ plugin: "kiln", label: "Kiln", tone: "broken", line: "Out.", numbers: [] }] } }) });
    openAt("/services");
    const button = await screen.findByRole("button", { name: "Now: what the tools are doing" });
    const dot = () => button.querySelector("span[style]")!.getAttribute("style");
    await waitFor(() => expect(dot()).toContain("--ok"));
    await tick(30_000);
    await waitFor(() => expect(dot()).toContain("--crit"));
  });
});

describe("The agent page: no data and failing reads", () => {
  it("the agent list failing is said in words, not 'this agent is not reported'", async () => {
    api({ "/api/v1/plugins/agents": () => ({ status: 502, body: { error: "The console could not read the agents." } }) });
    openAt("/agents/kiln/firing");
    expect(await screen.findByText(/could not be read just now/)).toBeInTheDocument();
    expect(screen.queryByText(/is not reported by a plugged-in tool/)).toBeNull();
  });

  it("the tool list failing is said in words too", async () => {
    api({ "/api/v1/plugins": () => ({ status: 503, body: { error: "Busy." } }) });
    openAt("/agents/kiln/firing");
    expect(await screen.findByText(/could not be read just now/)).toBeInTheDocument();
    expect(screen.queryByText(/is not reported by a plugged-in tool/)).toBeNull();
  });

  it("an agent no tool reports is still Not here", async () => {
    api();
    openAt("/agents/kiln/glazing");
    expect(await screen.findByText(/is not reported by a plugged-in tool/)).toBeInTheDocument();
  });

  it("a page with nothing in it: not run, not planned, nothing running, no runs, no steps", async () => {
    api({ "/api/v1/plugins/agents": { rows: [{ ...ROW, last_run: null, line: null }] },
      "/api/v1/plugins/kiln/pages/agents/firing": { contract: "v1", kind: "summary", title: "Firing" } });
    openAt("/agents/kiln/firing");
    expect(await screen.findByText("Not run yet")).toBeInTheDocument();
    expect(screen.getByText("Not planned")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Running now").nextSibling).toHaveTextContent("Nothing"));
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(await screen.findByText("No runs reported.")).toBeInTheDocument();
    // No steps: no How it works tab and no button (agent-how.test.tsx).
    expect(screen.queryByRole("tab", { name: "How it works" })).toBeNull();
    expect(screen.queryByRole("button", { name: /How it works/ })).toBeNull();
  });

  it("a run that is running without a Peek still shows as running now", async () => {
    api({ "/api/v1/plugins/kiln/pages/agents/firing": { ...PAGE, runs: [{ key: "r1", title: "Night firing", status: "Running", tone: "ok", running: true }] } });
    openAt("/agents/kiln/firing");
    await screen.findByText("Pots fired");
    await waitFor(() => expect(screen.getByText("Running now").nextSibling).toHaveTextContent("Night firing"));
    expect(screen.queryByRole("button", { name: /Peek/ })).toBeNull();
  });

  it("a run time that is not a time is shown as sent", async () => {
    api({ "/api/v1/plugins/agents": { rows: [{ ...ROW, last_run: "last night" }] },
      "/api/v1/plugins/kiln/pages/agents/firing": { ...PAGE, runs: [{ key: "r1", title: "Night firing", status: "Done", tone: "ok", at: "soon" }] } });
    openAt("/agents/kiln/firing?tab=activity");
    expect(await screen.findByText("soon")).toBeInTheDocument();
    expect(screen.queryByText(/Invalid Date/)).toBeNull();
    await userEvent.click(screen.getByRole("tab", { name: "Summary" }));
    expect(await screen.findByText("last night")).toBeInTheDocument();
  });
});

describe("The agent page: many runs and updates", () => {
  it("two thousand runs: the latest are drawn, the rest counted", async () => {
    const runs = Array.from({ length: 2000 }, (_, i) => ({ key: `r${i}`, title: `Firing ${i}`, status: "Done", tone: "ok" }));
    api({ "/api/v1/plugins/kiln/pages/agents/firing": { ...PAGE, runs } });
    openAt("/agents/kiln/firing?tab=activity");
    const list = await screen.findByRole("list", { name: "Runs" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(50);
    expect(within(list).getByText("Firing 0")).toBeInTheDocument();
    expect(screen.getByText("1,950 more runs not shown.")).toBeInTheDocument();
  });

  it("the agent's page is read again every 30 seconds and shows the new numbers", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = api({ "/api/v1/plugins/kiln/pages/agents/firing": inTurn(
      { body: PAGE }, { body: { ...PAGE, cards: [{ label: "Pots fired", value: 9 }], runs: [] } }) });
    openAt("/agents/kiln/firing");
    await screen.findByText("Pots fired");
    await waitFor(() => expect(screen.getByText("Running now").nextSibling).toHaveTextContent("Night firing"));
    await tick(30_000);
    await waitFor(() => expect(screen.getByText("Running now").nextSibling).toHaveTextContent("Nothing"));
    expect(screen.getByText("9")).toBeInTheDocument();
    expect(reads(calls, "/api/v1/plugins/kiln/pages/agents/firing")).toBe(2);
  });

  it("the page failing on a later read keeps what it showed and says why", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api({ "/api/v1/plugins/kiln/pages/agents/firing": inTurn({ body: PAGE }, { status: 502, body: { error: "Kiln did not answer." } }) });
    openAt("/agents/kiln/firing");
    await screen.findByText("Pots fired");
    await tick(30_000);
    expect(await screen.findByText(/Kiln did not answer/)).toBeInTheDocument();
    expect(screen.getByText("Pots fired")).toBeInTheDocument();
  });
});

describe("Peek: slow updates, failures and long logs", () => {
  const open = async () => {
    openAt("/agents/kiln/firing");
    await userEvent.click(await screen.findByRole("button", { name: "Peek at Firing, running now" }));
    return screen.findByTestId("sheet");
  };
  const peekDoc = (log: unknown[], running = true) => ({ contract: "v1", kind: "detail", title: "Night firing",
    status: running ? "Running" : "Done", tone: "ok", running, log });

  it("a log time that is not a time is left out, never 'Invalid Date'", async () => {
    api({ [PEEK]: peekDoc([{ at: "soon", text: "Heating" }, { at: "2026-12-17T03:00:05Z", text: "Hot" }], false) });
    const sheet = await open();
    expect(await within(sheet).findByText("Heating")).toBeInTheDocument();
    expect(within(sheet).queryByText(/Invalid Date/)).toBeNull();
    expect(within(sheet).getByText("Hot").previousSibling).toHaveTextContent(/\d\d:\d\d:\d\d/);
  });

  it("lines it cannot draw are counted and said once; a sound log says nothing", async () => {
    api({ [PEEK]: peekDoc([{ text: "Heating" }, { line: "Hot" }, { words: "Hotter" }, null], false) });
    const sheet = await open();
    expect(await within(sheet).findByText("Heating")).toBeInTheDocument();
    const said = within(sheet).getAllByText("2 parts of what this run wrote can’t be shown. An update may help: look under Settings > Updates.");
    expect(said).toHaveLength(1);
    expect(said[0]).toHaveAttribute("data-tone", "warn");
  });

  it("what the run's page lost outside its lines is not Peek's to say", async () => {
    api({ [PEEK]: { ...peekDoc([]), facts: [{ value: "a fact Peek never draws" }] } });
    const sheet = await open();
    expect(await within(sheet).findByText("Nothing written yet.")).toBeInTheDocument();
    expect(within(sheet).queryByText(/can’t be shown/)).toBeNull();
  });

  it("a run with nothing written yet says so", async () => {

    api({ [PEEK]: peekDoc([]) });
    const sheet = await open();
    expect(await within(sheet).findByText("Nothing written yet.")).toBeInTheDocument();
  });

  it("a read slower than 2 seconds is not asked again until it comes back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = api();
    const base = globalThis.fetch as unknown as (u: string, i?: RequestInit) => Promise<Response>;
    let n = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === PEEK) {
        n += 1;
        calls.push({ url, method: "GET", body: undefined });
        if (n > 1) await new Promise((r) => setTimeout(r, 7000));
        return new Response(JSON.stringify(peekDoc([{ text: `read ${n}` }])), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return base(url, init);
    }));
    const sheet = await open();
    await within(sheet).findByText("read 1");
    await tick(6000);
    expect(reads(calls, PEEK)).toBe(2);
    await tick(1500);
    expect(await within(sheet).findByText("read 2")).toBeInTheDocument();
  });

  it("a read failing mid-run keeps the last log and says it could not be read, and the next read brings it back", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api({ [PEEK]: inTurn({ body: peekDoc([{ text: "Heating" }]) }, { status: 504, body: { error: "Kiln took too long to answer." } },
      { body: peekDoc([{ text: "Heating" }, { text: "Hot" }]) }) });
    const sheet = await open();
    await within(sheet).findByText("Heating");
    await tick(2000);
    expect(await within(sheet).findByText(/Kiln took too long to answer/)).toBeInTheDocument();
    expect(within(sheet).getByRole("status")).toHaveTextContent("Could not be read just now: this is what it said last.");
    await tick(2000);
    expect(await within(sheet).findByText("Hot")).toBeInTheDocument();
    expect(within(sheet).queryByText(/Kiln took too long/)).toBeNull();
    expect(within(sheet).getByRole("status")).toHaveTextContent("Live: read again every 2 seconds.");
  });

  it("twenty thousand log lines: the last 500 are drawn, the rest counted", async () => {
    const log = Array.from({ length: 20000 }, (_, i) => ({ text: `line ${i}` }));
    api({ [PEEK]: peekDoc(log) });
    const sheet = await open();
    const list = await within(sheet).findByRole("list", { name: "What it is doing" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(500);
    expect(within(list).getByText("line 19999")).toBeInTheDocument();
    expect(within(list).queryByText("line 19499")).toBeNull();
    expect(within(sheet).getByText("19,500 earlier lines not shown.")).toBeInTheDocument();
  });

  it("closing Peek stops the reads", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const calls = api({ [PEEK]: peekDoc([{ text: "Heating" }]) });
    const sheet = await open();
    await within(sheet).findByText("Heating");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    const before = reads(calls, PEEK);
    await tick(10_000);
    expect(reads(calls, PEEK)).toBe(before);
  });
});
