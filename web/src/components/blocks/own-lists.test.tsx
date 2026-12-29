import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { mockApi, openAt, type Answer } from "./ops-testkit";
import { cleanPage } from "@/lib/page-shape";

// A list on a card of its own under a tab, with its button; the tab's rows it has instead; empty, unreadable, and an address that opens such a row. Made up.

const TOOL = { id: "ferry", name: "Ferry", version: "1", answering: true, section: { label: "Ferry" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "costs", label: "Costs", kind: "list", source: "/v1/pages/costs" }] };
const row = (key: string, show: string) => ({ key, title: `Thing ${key}`, status: "Open", tone: "idle", open: `/v1/pages/things/${key}`, facets: { show } });
const COSTS = { contract: "v1", kind: "list", title: "Costs", line: "What it costs.", filters: [{ key: "show", label: "Show", values: ["Boats", "Hidden"] }],
  rows: [row("boat", "Boats"), row("rope", "Hidden")], own_lists: [{ source: "/v1/pages/hidden", instead_of: { filter: "show", value: "Hidden" } }] };
const hidden = (n: number, more = {}) => ({ contract: "v1", kind: "list", title: "Hidden costs", line: "Paid for, used by nothing.", empty: "Nothing is paid for and unused.",
  noun: { one: "hidden cost", many: "hidden costs" }, file: { source: "/v1/pages/csv/hidden", name: "ferry-hidden" },
  rows: Array.from({ length: n }, (_, i) => ({ key: `h${i}`, title: `Rope ${i}`, status: "Unused", tone: "idle" })), ...more });

function show(list: Answer, page: object = COSTS, query = "") {
  mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: "/plugins.d" }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/ferry/pages/costs": page, "/api/v1/plugins/ferry/pages/hidden": list,
    "/api/v1/plugins/ferry/pages/things/rope": { contract: "v1", kind: "detail", title: "The rope", status: "Unused", tone: "idle", facts: [] } });
  openAt("/p/ferry/costs" + query);
}
const card = async () => within(await screen.findByTestId("own-list"));

describe("a list on a card of its own", () => {
  it("has its button, its words and its pages, and its rows are not in the tab's list too", async () => {
    show(hidden(60));
    const c = await card();
    expect(c.getByText("All 60 hidden costs")).toBeInTheDocument();
    expect(c.getByText(/Paid for, used by nothing\./)).toBeInTheDocument();
    expect(screen.getByText("Thing boat")).toBeInTheDocument();
    expect(screen.queryByText("Thing rope")).toBeNull();
    expect(c.getByText("1 to 25 of 60")).toBeInTheDocument();
    expect(c.queryByText("Rope 25")).toBeNull();
    await userEvent.click(c.getByRole("button", { name: "Next" }));
    await userEvent.click(c.getByRole("button", { name: "Next" }));
    expect(c.getByText("51 to 60 of 60")).toBeInTheDocument();
    expect(c.getByRole("button", { name: "Next" })).toBeDisabled();
    await userEvent.type(c.getByRole("searchbox"), "Rope 59");
    expect(await c.findByText("Only the 1 hidden cost you filtered")).toBeInTheDocument();
    expect(c.getByText("1 to 1 of 1")).toBeInTheDocument();
  });

  it("empty: the tool's words, and a grey button", async () => {
    show(hidden(0));
    const c = await card();
    expect(c.getByText("Nothing is paid for and unused.")).toBeInTheDocument();
    expect(c.getByRole("button", { name: "Download as CSV" })).toBeDisabled();
  });

  it("not read: it says so in its place, and the tab's own list stays", async () => {
    show(() => ({ status: 502, body: { error: "Ferry: it did not answer" } }));
    expect(await screen.findByText("Ferry: it did not answer")).toBeInTheDocument();
    expect(screen.getByText("Thing boat")).toBeInTheDocument();
  });

  it("an address that opens a row of the card still opens it", async () => {
    show(hidden(2), COSTS, "?open=rope");
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(screen.queryByText("Not in this list")).toBeNull();
  });

  it("a tool that sends none, or an odd one, has its page as before", async () => {
    show(hidden(2), { ...COSTS, own_lists: undefined });
    expect(await screen.findByText("Thing rope")).toBeInTheDocument();
    expect(screen.queryByTestId("own-list")).toBeNull();
    for (const own_lists of [null, "x", [null], [{}], [{ source: 3 }]]) expect(cleanPage({ ...COSTS, own_lists })!.own_lists?.filter((l) => l.source !== "3") ?? []).toEqual([]);
  });
});
