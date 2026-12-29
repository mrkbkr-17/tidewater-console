import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { pluginsWord } from "@/pages/Services";

// Operate > Services for plug-in registration: a folder the console cannot
// read, refusals with many reasons (some the same words), a tool plugged in whose token file cannot be used, and
// tools past the limit, as the console server reports them. Every tool, folder and address here is made up.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const reg = (id: string, state: string, extra: Record<string, unknown> = {}) => ({
  id, name: id[0].toUpperCase() + id.slice(1) + " (made up)", state, reasons: [], version: "0.1.0",
  address: "http://127.0.0.1:21190", tabs: 2, checked_at: new Date(Date.now() - 5_000).toISOString(), ...extra,
});
const QUIET = { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/catalog": { tools: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const rowOf = (name: string) => screen.getByText(name).closest("div.border-t") as HTMLElement;

describe("Services and registration", () => {
  it("a folder that cannot be read is said in red, not 'No tool is plugged in'", async () => {
    mockApi({ ...QUIET, "/api/v1/plugins": { folder: "/made/up/plugins.d", folder_problem: "the plug-ins folder /made/up/plugins.d cannot be read", plugins: [], registered: [] } });
    openAt("/services");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("the plug-ins folder /made/up/plugins.d cannot be read. The tools registered there cannot be shown");
    expect(alert).toHaveClass("text-crit");
    expect(screen.queryByText(/No tool is plugged in/)).toBeNull();
    expect(screen.getByText("Folder cannot be read")).toBeInTheDocument();
    expect(screen.getByText("Some need a look below")).toBeInTheDocument();
  });

  it("a refused tool lists every reason in red, the same words twice included", async () => {
    const reasons = ["tab 'Bad0': key must be lower case letters, digits, - or _", "agent 'x': the key is used twice",
      "agent 'x': the key is used twice", "and 4 more problems like these"];
    mockApi({ ...QUIET, "/api/v1/plugins": { folder: "/made/up/plugins.d", plugins: [], registered: [reg("kettles", "refused", { reasons, version: null, tabs: 0 })] } });
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    openAt("/services");
    await screen.findByText("Kettles (made up)");
    const items = within(rowOf("Kettles (made up)")).getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(reasons);
    expect(items[0].closest("ul")).toHaveClass("text-crit");
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/same key/);
    errors.mockRestore();
  });

  it("a tool plugged in whose token file cannot be used: still plugged in, the reason in amber", async () => {
    const why = "its token file can be read by others (it must be readable by its owner only: chmod 600): its pages cannot be opened until that is fixed";
    mockApi({ ...QUIET, "/api/v1/plugins": { folder: "/made/up/plugins.d", plugins: [], registered: [reg("kettles", "ok", { reasons: [why] })] } });
    openAt("/services");
    await screen.findByText("Kettles (made up)");
    const row = rowOf("Kettles (made up)");
    expect(within(row).getByText("Plugged in")).toBeInTheDocument();
    expect(within(row).getByText(why).closest("ul")).toHaveClass("text-warn");
    expect(screen.getByText("Some need a look below")).toBeInTheDocument();
    expect(screen.getByText("1 plugged in")).toBeInTheDocument();
  });

  it("tools past the limit show as refused with the reason, by name", async () => {
    const over = "more than 50 tools are registered: this one is left out (remove a registration file you no longer use)";
    mockApi({ ...QUIET, "/api/v1/plugins": { folder: "/made/up/plugins.d", plugins: [], registered: [
      reg("kettles", "ok"), reg("toasters", "refused", { reasons: [over], address: null, version: null, tabs: 0 })] } });
    openAt("/services");
    await screen.findByText("Toasters (made up)");
    const row = rowOf("Toasters (made up)");
    expect(within(row).getByText("Refused")).toBeInTheDocument();
    expect(within(row).getByText(over).closest("ul")).toHaveClass("text-crit");
    expect(screen.getByText("1 refused")).toBeInTheDocument();
  });

  it("pluginsWord: a folder that cannot be read comes first", () => {
    expect(pluginsWord({ plugins: [], folder_problem: "x cannot be read", registered: [reg("a", "refused")] as never }))
      .toEqual({ tone: "crit", word: "Folder cannot be read" });
  });
});
