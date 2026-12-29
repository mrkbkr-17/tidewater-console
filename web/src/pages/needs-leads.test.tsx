import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// "N needs you" beside a tool page's title leads to its item, and an empty list shows its one message only.
const LAMPS = { id: "lamps", name: "Lamps", version: "1.0.0", answering: true, agents: [], request_types: [], now_checks: [],
  tabs: [{ key: "lamps", label: "Lamps", kind: "list", source: "/v1/pages/lamps" }] };
const need = (id: string, title: string, plugin = "lamps", plugin_name = "Lamps") => ({ id, plugin, plugin_name, title, why: "Off since 2026-12-24 05:21 UTC.",
  choices: [{ key: "on", label: "Switch it on", what: "Shows the plan first.", suggested: true }, { key: "later", label: "Not now", what: "Hides it." }] });
const PAGE = { contract: "v1", kind: "list", title: "Lamps", noun: { one: "lamp" }, rows: [{ key: "hall", title: "Hall", status: "Off", tone: "attention" }] };

function api(page: object, items: object[], extra: Record<string, unknown> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [LAMPS], registered: [], folder: "/plugins.d" },
    "/api/v1/plugins/needs": { items, total: items.length, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/lamps/pages/lamps": page, ...extra,
  });
}
afterEach(() => vi.unstubAllGlobals());

describe("N needs you on a tool's page", () => {
  it("one item: a press opens it there, to be answered", async () => {
    const calls = api({ ...PAGE, head: { needs: 1 } }, [need("hall", "The hall lamp is off"), need("fan", "The fan is off", "fans", "Fans")],
      { "POST /api/v1/plugins/lamps/needs/hall/answer": { status: "done" } });
    openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByRole("button", { name: "1 needs you" }));
    const sheet = await screen.findByTestId("sheet");
    expect(within(sheet).getByText("The hall lamp is off")).toBeInTheDocument();
    expect(within(sheet).queryByText("The fan is off")).toBeNull();
    expect(sheet).not.toHaveTextContent("2026-12-24 05:21 UTC");
    const read = () => calls.filter((c) => c.url.startsWith("/api/v1/plugins/lamps/pages/lamps")).length, before = read();
    await userEvent.click(within(sheet).getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST" && c.url.endsWith("/needs/hall/answer"))).toBe(true));
    await waitFor(() => expect(read()).toBeGreaterThan(before));  // the count beside the title is the page's own
  });

  it("more than one: the tool's list; the console's own count lists every tool's", async () => {
    api({ ...PAGE, head: { needs: 2 } }, [need("a", "Lamp A is off"), need("b", "Lamp B is off")]);
    const one = openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByTestId("own-needs"));  // the page's own pill, not the one shown until it is read
    expect(within(await screen.findByTestId("sheet")).getAllByRole("listitem")).toHaveLength(2);
    one.unmount();
    api(PAGE, [need("a", "Lamp A is off"), need("fan", "The fan is off", "fans", "Fans")]);
    openAt("/p/lamps/lamps");
    await userEvent.click(await screen.findByRole("button", { name: "2 need you" }));
    const sheet = await screen.findByTestId("sheet");
    expect(within(sheet).getByText("Lamp A is off")).toBeInTheDocument();
    expect(within(sheet).getByText("The fan is off")).toBeInTheDocument();
  });

  it("a tool that lists no item: the count is plain words, never a button to nothing", async () => {
    api({ ...PAGE, head: { needs: 1 } }, []);
    openAt("/p/lamps/lamps");
    await waitFor(() => expect(screen.getByTestId("own-needs").tagName).toBe("SPAN"));
    expect(screen.getByTestId("own-needs")).toHaveTextContent("1 needs you");
  });
});

describe("a list with no rows", () => {
  it("says its one message: no count, search or filters", async () => {
    api({ ...PAGE, rows: [], search: true, filters: [{ key: "room", label: "Room" }], empty: "No lamps yet. Buy one first." }, []);
    openAt("/p/lamps/lamps?q=hall");
    expect(await screen.findByText("No lamps yet. Buy one first.")).toBeInTheDocument();
    expect(screen.getAllByTestId("no-data")).toHaveLength(1);
    expect(screen.queryByText(/\b0 lamps/)).toBeNull();
    expect(screen.queryByRole("searchbox")).toBeNull();
    expect(screen.queryByRole("button", { name: /Room|Clear all/ })).toBeNull();
  });
});
