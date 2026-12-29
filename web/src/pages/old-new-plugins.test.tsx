import { screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// Tools made for an older, a newer or an unknown console: the card says which and
// what to do; the contract words stay folded. Every tool here is made up.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const reg = (id: string, name: string, state: string, which?: string, reasons: string[] = []) => ({ id, name, state, reasons, version: "4.2.0", address: null, tabs: 0, checked_at: null,
  fit: which ? { which, line: name + " line.", next: name + " step." } : null });
const world = (...registered: object[]) => mockApi({ "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/plugins": { plugins: [], registered, folder: null } });
const WHY = "contract must be 'v1' (it says 'v2')";
const rowOf = async (name: string) => (await screen.findByText(name)).closest("div.border-t") as HTMLElement;

describe("Services", () => {
  it.each([["newer", "Needs a newer console"], ["older", "Needs an update"], ["unknown", "Does not fit"], ["sideways", "Does not fit"]])(
    "a tool that is %s says so, with what to do, and the technical part folded", async (which, word) => {
      world(reg("orrery", "Orrery", "refused", which, [WHY]));
      openAt("/services");
      const row = await rowOf("Orrery");
      expect(within(row).getByText(word)).toBeInTheDocument();
      expect(within(row).queryByText("Refused")).toBeNull();
      expect(within(row).getByText("Orrery line.")).toHaveClass("text-crit");
      expect(within(row).getByText("Orrery step.")).toBeInTheDocument();
      expect(within(row).getByText(WHY).closest("details")).not.toHaveAttribute("open");
      expect(screen.getByText("Made for another console")).toBeInTheDocument();
      expect(screen.queryByText("Its file breaks a rule")).toBeNull();
    });

  it("a tool with some newer parts stays Plugged in, in amber, with the parts listed", async () => {
    world(reg("orrery", "Orrery", "ok", "partly", ["tab 'atlas'"]));
    openAt("/services");
    const row = await rowOf("Orrery");
    expect(within(row).getByText("Plugged in")).toBeInTheDocument();
    expect(within(row).getByText("Orrery line.")).toHaveClass("text-warn");
    expect(within(row).getByText("tab 'atlas'").closest("details")).toBeNull();
  });

  it("beside a tool that breaks a rule, the count sends to each one's own reason", async () => {
    world(reg("orrery", "Orrery", "refused", "newer", [WHY]), reg("bad", "Bad", "refused", undefined, ["name is missing"]));
    openAt("/services");
    expect(within(await rowOf("Bad")).getByText("Refused")).toBeInTheDocument();
    expect(screen.getByText("name is missing").closest("details")).toBeNull();
    expect(screen.getByText("Each says why below")).toBeInTheDocument();
  });
});

describe("the tool's own address", () => {
  it("says which and what to do, and the ways on", async () => {
    world(reg("orrery", "Orrery", "refused", "older", [WHY]));
    openAt("/p/orrery/sky");
    const card = await screen.findByTestId("tool-refused");
    expect(card).toHaveTextContent("Orrery does not fit this console");
    expect(card).toHaveTextContent("Orrery line.");
    expect(card).toHaveTextContent("Orrery step.");
    expect(within(card).getByText(WHY).closest("details")).not.toHaveAttribute("open");
    expect(within(card).getByRole("link", { name: "See every tool" })).toHaveAttribute("href", "/app/services");
  });

  it("without a reason there is no empty Details", async () => {
    world(reg("orrery", "Orrery", "refused", "newer"));
    openAt("/p/orrery/sky");
    expect(within(await screen.findByTestId("tool-refused")).queryByText("Details")).toBeNull();
  });
});
