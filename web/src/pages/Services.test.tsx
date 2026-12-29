import { screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { pluginsWord } from "@/pages/Services";

// Operate > Services with made-up tools that are up, down, slow (past the deadline: down, "took too long") and
// written for the wrong contract (refused, one reason), as the console server reports them.
// Every tool, address and number here is made up.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const reg = (id: string, state: string, extra: Record<string, unknown> = {}) => ({
  id, name: id[0].toUpperCase() + id.slice(1) + " (made up)", state, reasons: [], version: "1.0.0",
  address: `http://127.0.0.1:2110${id.length}`, tabs: 1, checked_at: new Date(Date.now() - 20_000).toISOString(), ...extra,
});
const plugin = (id: string) => ({ id, name: id, version: "1.0.0", answering: true, section: { label: id },
  tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }], request_types: [], agents: [], now_checks: [] });
const BASE = {
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/catalog": { tools: [] },
};
const MIX = {
  ...BASE,
  "/api/v1/plugins": { folder: "/made/up/plugins.d", plugins: [plugin("lamps"), plugin("fans")], registered: [
    reg("lamps", "ok", { tabs: 3 }),
    reg("fans", "down", { reasons: ["did not answer at http://127.0.0.1:21104 (it did not answer)"] }),
    reg("bells", "down", { reasons: ["did not answer at http://127.0.0.1:21105 (it took too long to answer)"], version: null, tabs: 0 }),
    reg("clocks", "refused", { reasons: ["contract must be 'v1' (it says 'v2'): install a version of the tool made for contract v1"], version: null, tabs: 0, address: null }),
  ] },
  "/api/v1/plugins/now": { lines: [
    { plugin: "lamps", label: "Lamps", tone: "ok", line: "All lamps on.", numbers: [{ label: "Lamps", value: 3 }] },
    { plugin: "fans", label: "Fans", tone: "broken", line: "Fans (made up) did not answer.", numbers: [] },
  ] },
  "/api/v1/plugins/agents": { rows: [
    { plugin: "lamps", key: "check", label: "Lamp check", tone: "ok", line: "Ran.", last_run: "2026-12-16T10:00:00Z", next_run: "2026-12-17T10:00:00Z" },
    { plugin: "lamps", key: "dust", label: "Dusting", tone: "attention", line: "Two lamps dusty." },
    { plugin: "fans", key: "spin", label: "Spin check", tone: "broken", line: "Fans (made up) did not answer in time." },
    { plugin: "fans", key: "idle", label: "Idle check", tone: "idle" },
  ] },
};

const rowOf = (name: string) => screen.getByText(name).closest("div.border-t") as HTMLElement;

describe("Services with tools up, down, slow and on the wrong contract", () => {
  it("counts each state and says it in the header pill (refused first)", async () => {
    mockApi(MIX);
    openAt("/services");
    expect(await screen.findByText("Registered tools")).toBeInTheDocument();
    expect(screen.getByText("1 refused")).toBeInTheDocument();
    expect(screen.getByText("Some need a look below")).toBeInTheDocument();
    expect(screen.getByText("Asked again every few seconds")).toBeInTheDocument();
    expect(screen.getByText("Its file breaks a rule")).toBeInTheDocument();
    expect(screen.getByText("/made/up/plugins.d")).toBeInTheDocument();
  });

  it("shows each tool's state, version, address, reasons and Now line", async () => {
    mockApi(MIX);
    openAt("/services");
    await screen.findByText("Lamps (made up)");
    const lamps = rowOf("Lamps (made up)");
    expect(within(lamps).getByText("Plugged in")).toBeInTheDocument();
    expect(within(lamps).getByText("1.0.0")).toBeInTheDocument();
    expect(within(lamps).getByText(/3 tabs · checked 20 s ago|3 tabs · checked/)).toBeInTheDocument();
    await waitFor(() => expect(within(lamps).getByText("All lamps on.")).toBeInTheDocument());

    const fans = rowOf("Fans (made up)");
    expect(within(fans).getByText("Not answering")).toBeInTheDocument();
    expect(within(fans).getByText(/it did not answer\)$/)).toBeInTheDocument();
    expect(within(fans).getByText("Fans (made up) did not answer.")).toHaveClass("text-crit");

    const bells = rowOf("Bells (made up)");          // slow: past the deadline
    expect(within(bells).getByText("Not answering")).toBeInTheDocument();
    expect(within(bells).getByText(/it took too long to answer/)).toBeInTheDocument();
    expect(within(bells).getByText(/0 tabs/)).toBeInTheDocument();

    const clocks = rowOf("Clocks (made up)");        // wrong contract: one reason, no address
    expect(within(clocks).getByText("Refused")).toBeInTheDocument();
    expect(within(clocks).getAllByRole("listitem")).toHaveLength(1);
    expect(within(clocks).getByText(/it says 'v2'/)).toBeInTheDocument();
    expect(within(clocks).queryByText(/127\.0\.0\.1/)).toBeNull();
  });

  it("lists every agent with its tone in words, runs, and a link to its page", async () => {
    mockApi(MIX);
    openAt("/services");
    const list = await screen.findByRole("list", { name: "Agents" });
    const items = within(list).getAllByRole("link");
    expect(items.map((a) => a.getAttribute("href"))).toEqual(["/app/agents/lamps/check", "/app/agents/lamps/dust", "/app/agents/fans/spin", "/app/agents/fans/idle"]);
    expect(within(items[0]).getByText("Fine")).toBeInTheDocument();
    expect(items[0]).toHaveTextContent(/last \w{3} \d+ \d\d:\d\d · next \w{3} \d+ \d\d:\d\d$/);
    expect(within(items[1]).getByText("Needs a look")).toBeInTheDocument();
    expect(within(items[2]).getByText("Failed")).toBeInTheDocument();
    expect(within(items[2]).getByText("Fans (made up) did not answer in time.")).toBeInTheDocument();
    expect(within(items[3]).getByText("Not run yet")).toBeInTheDocument();
    expect(within(items[3]).getByText("not run yet")).toBeInTheDocument();
    expect(screen.getByText("4 tabs across the tools")).toBeInTheDocument();
  });

  it("a tool's Now line in amber when it needs attention", async () => {
    mockApi({ ...MIX, "/api/v1/plugins/now": { lines: [{ plugin: "lamps", label: "Lamps", tone: "attention", line: "One lamp off.", numbers: [] }] } });
    openAt("/services");
    expect(await screen.findByText("One lamp off.")).toHaveClass("text-warn");
  });

  it("a state this page does not know still draws, as Unknown state", async () => {
    mockApi({ ...MIX, "/api/v1/plugins": { folder: null, plugins: [], registered: [reg("kites", "checking")] } });
    openAt("/services");
    expect(await screen.findByText("Unknown state")).toBeInTheDocument();
    expect(screen.getByText("no folder (switched off)")).toBeInTheDocument();
  });
});

describe("Services when things cannot be read", () => {
  it("says so when the agents cannot be read, instead of 'no agent yet'", async () => {
    mockApi({ ...MIX, "/api/v1/plugins/agents": () => ({ status: 502, body: { error: "Something went wrong." } }) });
    openAt("/services");
    expect(await screen.findByText(/The agents could not be read just now/)).toBeInTheDocument();
    expect(screen.queryByText("No tool reports an agent yet.")).toBeNull();
    expect(screen.getByText("—")).toBeInTheDocument();
  });

  it("the tool list itself failing shows the problem in words", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": () => ({ status: 500, body: { error: "The console could not read its folder." } }),
      "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } });
    openAt("/services");
    expect(await screen.findByText(/could not read its folder|went wrong/)).toBeInTheDocument();
    expect(screen.queryByText("Registered tools")).toBeNull();
  });

  it("no tool plugged in: says so, with None and nothing to count", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": { folder: "/made/up/plugins.d", plugins: [], registered: [] },
      "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } });
    openAt("/services");
    expect(await screen.findByText("No tool is plugged in.")).toBeInTheDocument();
    expect(screen.getByText("None yet")).toBeInTheDocument();
    expect(await screen.findByText("No tool reports an agent yet.")).toBeInTheDocument();
  });
});

describe("pluginsWord", () => {
  it("refused before not answering before plugged in, None when empty", () => {
    expect(pluginsWord({ plugins: [] })).toEqual({ tone: "muted", word: "None" });
    expect(pluginsWord({ plugins: [], registered: [reg("a", "ok"), reg("b", "ok")] as never })).toEqual({ tone: "ok", word: "2 plugged in" });
    expect(pluginsWord({ plugins: [], registered: [reg("a", "ok"), reg("b", "down")] as never })).toEqual({ tone: "warn", word: "1 not answering" });
    expect(pluginsWord({ plugins: [], registered: [reg("a", "refused"), reg("b", "down")] as never })).toEqual({ tone: "crit", word: "1 refused" });
  });
});
