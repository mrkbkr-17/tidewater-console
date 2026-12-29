import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// How it works on an agent's page: the tab and its button are there
// only when the tool's page for the agent has steps. A tool that sends none got a tab that said only "has not
// described how this agent works". All data made up.

const KILN = { id: "kiln", name: "Kiln (made up)", version: "1.0.0", answering: true, section: { label: "Kiln" }, request_types: [],
  tabs: [{ key: "heat", label: "Heat", kind: "summary", source: "/v1/pages/heat" }], agents: [{ key: "firing", label: "Firing", tabs: ["heat"] }], now_checks: [] };
const ROW = { plugin: "kiln", key: "firing", label: "Firing", tone: "ok", line: "Fired 3 pots.", last_run: "2026-12-17T03:00:00Z",
  next_run: null, tab: "heat", tabs: ["heat"], page: "/v1/pages/agents/firing" };
const PAGE = { contract: "v1", kind: "summary", title: "Firing", cards: [{ label: "Pots fired", value: 3 }] };
const HOW = { steps: [{ title: "Heat up", line: "Slowly." }, { title: "Hold" }, { title: "Cool down" }], never: ["Opens the door hot."] };
const AT = "/api/v1/plugins/kiln/pages/agents/firing";

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

function api(extra: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [KILN], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [ROW] },
    "/api/v1/catalog": { tools: [] },
    [AT]: PAGE,
    ...extra,
  });
}
const tabNames = () => within(screen.getByRole("tablist")).getAllByRole("tab").map((t) => t.textContent);
const noHow = () => {
  expect(screen.queryByRole("tab", { name: "How it works" })).toBeNull();
  expect(screen.queryByRole("button", { name: /How it works/ })).toBeNull();
  expect(screen.queryByText(/has not described/)).toBeNull();
};

describe("An agent whose tool sends steps", () => {
  it("has the How it works tab between its own tabs and Activity, and the button opens it", async () => {
    api({ [AT]: { ...PAGE, how: HOW } });
    openAt("/agents/kiln/firing");
    await screen.findByText("Pots fired");
    expect(tabNames()).toEqual(["Summary", "How it works", "Activity"]);
    expect(within(screen.getByRole("tablist")).getByRole("link", { name: "Heat" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "How it works: Firing" }));
    expect(screen.getByRole("tab", { name: "How it works" })).toHaveAttribute("aria-selected", "true");
    expect(within(screen.getByRole("list", { name: "How it works" })).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("list", { name: "What it never does" })).toHaveTextContent("Opens the door hot.");
  });

  it("opens on its steps from an address that names the tab", async () => {
    api({ [AT]: { ...PAGE, how: { steps: [{ title: "Heat up" }] } } });
    openAt("/agents/kiln/firing?tab=how");
    expect(await screen.findByRole("list", { name: "How it works" })).toHaveTextContent("Heat up");
    expect(screen.queryByText("What it never does")).toBeNull();
  });
});

describe("An agent whose tool sends no steps", () => {
  it.each<[string, Record<string, unknown>]>([
    ["no how at all", {}],
    ["a how with no steps", { how: { steps: [] } }],
    ["only what it never does", { how: { never: ["Opens the door hot."] } }],
    ["steps that are not steps", { how: { steps: [null, { line: "No title." }, 7] } }],
  ])("has no How it works tab and no button: %s", async (_, rest) => {
    api({ [AT]: { ...PAGE, ...rest } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    openAt("/agents/kiln/firing");
    await screen.findByText("Pots fired");
    expect(tabNames()).toEqual(["Summary", "Activity"]);
    noHow();
    expect(within(screen.getByRole("tablist")).getByRole("link", { name: "Heat" })).toBeInTheDocument();
  });

  it("an address that names the tab opens Summary, and Summary does not point at it", async () => {
    api({ [AT]: { contract: "v1", kind: "summary", title: "Firing" } });
    openAt("/agents/kiln/firing?tab=how");
    expect(await screen.findByText("Kiln (made up) sends no figures of its own for this agent.")).toBeInTheDocument();
    expect(screen.getByText("Its runs are under Activity.")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Last run")).toBeInTheDocument();
    noHow();
    await userEvent.click(screen.getByRole("tab", { name: "Activity" }));
    expect(screen.getByText("No runs reported.")).toBeInTheDocument();
  });

  it("an agent with no page of its own has neither", async () => {
    api({ "/api/v1/plugins/agents": { rows: [{ ...ROW, page: undefined }] } });
    openAt("/agents/kiln/firing");
    expect(await screen.findByText(/sends no page of its own for this agent/)).toBeInTheDocument();
    expect(tabNames()).toEqual(["Summary", "Activity"]);
    noHow();
  });

  it("a page that could not be read shows neither, and says why", async () => {
    api({ [AT]: () => ({ status: 502, body: { error: "Kiln (made up): it did not answer" } }) });
    openAt("/agents/kiln/firing?tab=how");
    expect(await screen.findByRole("alert")).toHaveTextContent("it did not answer");
    await waitFor(() => expect(tabNames()).toEqual(["Summary", "Activity"]));
    noHow();
  });
});
