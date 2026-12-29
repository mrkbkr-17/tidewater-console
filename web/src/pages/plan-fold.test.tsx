import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// The confirm step, folded, with a made-up tool, Orchard: the cost, the
// plain steps, the notes, the line about undoing and the box for the name stay in view; the exact calls sit under one closed
// row, "Technical details", with a Copy button. A tool that sends only its full text has it shown whole, with no such row.
// Nothing in the card scrolls by itself, and the plan goes back exactly as it came.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TOOL = {
  id: "orchard", name: "Orchard", version: "1.0.0", answering: true, section: { label: "Orchard" },
  tabs: [{ key: "trees", label: "Trees", kind: "list", source: "/v1/pages/trees" }],
  request_types: [], agents: [], now_checks: [],
};
const TREES = { contract: "v1", kind: "list", title: "Trees", empty: "No trees.",
  rows: [{ key: "pear", title: "Pear tree", status: "Fruiting", tone: "ok", open: "/v1/pages/trees/pear" }] };
const PEAR = { contract: "v1", kind: "detail", title: "Pear tree", facts: [{ label: "Age", value: "4" }],
  actions: [{ key: "fell", label: "Fell", plan: { action: "fell", tree: "pear" }, confirm_name: "pear", undo: "Cannot be undone: the tree is gone." }] };
const PLAN = { action: "fell", tree: "pear", checksum: "sha256:0f3c9a", calls: [{ operation: "FellTree", parameters: { Tree: "pear" } }, { operation: "DeleteStump", parameters: { Tree: "pear" } }] };
const STEPS = ["Fell the pear tree", "Delete its stump"];
const DETAILS = ["  1. FellTree: fell the tree", "     service orchard; parameters: {\"Tree\": \"pear\"}", "  2. DeleteStump: delete the stump", "     service orchard; parameters: {\"Tree\": \"pear\"}"];
const SUMMARY = ["What this plan does:", "  - Fell the pear tree", "  - Delete its stump", "", "Details, the exact calls in order:", ...DETAILS];
const FOLDED = { status: "planned", plan: PLAN, summary: SUMMARY, steps: STEPS, details: DETAILS, cost: "About $2 for the saw.",
  notes: ["The stump is deleted. This cannot be undone."], confirm_name: "pear" };

type Call = { url: string; method: string; body: unknown };
function world(plan: Answer) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "orchard", name: "Orchard", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/orchard/pages/trees/pear": PEAR,
    "/api/v1/plugins/orchard/pages/trees": TREES,
    "POST /api/v1/plugins/orchard/plan": plan,
    "POST /api/v1/plugins/orchard/apply": { status: "done", result: { read_back: "as planned" } },
  });
}
const applies = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/apply"));
const sheet = () => screen.getByTestId("sheet");
async function fell() {
  openAt("/p/orchard/trees");
  await userEvent.click(await screen.findByRole("button", { name: /Pear tree/ }));
  await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Fell" }));
  return within(sheet()).findByLabelText("The plan");
}
const row = () => within(sheet()).getByRole("button", { name: /^Technical details/ });

describe("the confirm step of a tool that sends plain steps and exact calls", () => {
  it("shows the cost, the steps as a list, the notes, the undo line and the name box; the calls are under a closed row", async () => {
    world(FOLDED);
    const plan = await fell();
    expect(plan.tagName).toBe("OL");
    expect(within(plan).getAllByRole("listitem").map((l) => l.textContent)).toEqual(STEPS);
    const s = within(sheet());
    expect(s.getByTestId("plan-cost")).toHaveTextContent("About $2 for the saw.");
    expect(within(s.getByRole("list", { name: "Notes" })).getByText("The stump is deleted. This cannot be undone.")).toBeVisible();
    expect(s.getByText("Cannot be undone: the tree is gone.")).toBeVisible();
    expect(s.getByLabelText("Type pear to confirm")).toBeVisible();
    expect(row()).toHaveAttribute("aria-expanded", "false");
    expect(row()).toHaveAccessibleName("Technical details The exact calls, in order.");
    expect(s.queryByText(/FellTree/)).toBeNull();
    expect(s.queryByText(/What this plan does/)).toBeNull();
    expect(s.queryByRole("button", { name: /^Copy/ })).toBeNull();
    // Nothing in the card scrolls by itself.
    for (const e of sheet().querySelectorAll("pre, ol, ul")) expect(e.className).not.toMatch(/overflow-(y-)?(auto|scroll)|max-h-/);
  });

  it("the row opens by keyboard with the exact calls, whole, and a Copy button, and closes again", async () => {
    world(FOLDED);
    await fell();
    const u = userEvent.setup();
    row().focus();
    await u.keyboard("{Enter}");
    expect(row()).toHaveAttribute("aria-expanded", "true");
    const opened = document.getElementById(row().getAttribute("aria-controls")!)!;
    // Whole, less the two spaces every line starts with.
    expect(opened.querySelector("code")!.textContent).toBe(DETAILS.map((l) => l.slice(2)).join("\n"));
    expect(within(opened).getByRole("button", { name: "Copy Technical details" })).toBeInTheDocument();
    for (const e of opened.querySelectorAll("pre, code")) expect(e.className).not.toMatch(/overflow-(x-|y-)?(auto|scroll)|max-h-/);
    await u.keyboard(" ");
    expect(row()).toHaveAttribute("aria-expanded", "false");
  });

  it("applies the same plan: sent back exactly as it came, checksum and all, row open or not", async () => {
    const calls = world(FOLDED);
    await fell();
    await userEvent.click(row());
    const confirm = within(sheet()).getByRole("button", { name: "Make these changes" });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(sheet()).getByLabelText("Type pear to confirm"), "pear");
    await userEvent.click(confirm);
    await waitFor(() => expect(applies(calls)).toHaveLength(1));
    expect(applies(calls)[0].body).toEqual({ plan: PLAN, confirm: "pear" });
  });

  it("steps without the calls: the tool's full text is what the row holds", async () => {
    world({ ...FOLDED, details: undefined });
    await fell();
    await userEvent.click(row());
    const opened = document.getElementById(row().getAttribute("aria-controls")!)!;
    expect(opened.querySelector("code")!.textContent).toBe(SUMMARY.join("\n"));
  });

  it("steps of the wrong shape are left out, and the full text is shown as before", async () => {
    world({ ...FOLDED, steps: [{ odd: 1 }, null, "  "], details: 7 });
    const plan = await fell();
    expect(plan.tagName).toBe("PRE");
    expect(within(sheet()).queryByRole("button", { name: /^Technical details/ })).toBeNull();
  });
});

describe("the confirm step of a tool that sends only its full text", () => {
  it("shows it whole, with no inner scroll and no Technical details row", async () => {
    const lines = Array.from({ length: 400 }, (_, n) => `${n + 1}. FellTree branch ${n + 1}`);
    world({ status: "planned", plan: PLAN, summary: lines, notes: ["Wear gloves."], confirm_name: "pear" });
    const plan = await fell();
    expect(plan.tagName).toBe("PRE");
    expect(plan.textContent!.split("\n")).toHaveLength(400);
    expect(plan.className).not.toMatch(/overflow-(y-)?(auto|scroll)|max-h-/);
    expect(within(sheet()).queryByRole("button", { name: /^Technical details/ })).toBeNull();
    expect(within(sheet()).getByText("Wear gloves.")).toBeVisible();
    expect(within(sheet()).getByLabelText("Type pear to confirm")).toBeVisible();
  });
});

describe("the confirm step of a plan that comes as a bill, without steps", () => {
  const BILL = ["Name        pear", "", "Saw         $2.00"];
  it("shows the bill whole and folds its technical lines", async () => {
    world({ ...FOLDED, steps: undefined, summary: BILL });
    const plan = await fell();
    expect(plan.tagName).toBe("PRE");
    expect(plan.textContent).toBe(BILL.join("\n"));
    expect(row()).toHaveAttribute("aria-expanded", "false");
    expect(within(sheet()).queryByText(/FellTree/)).toBeNull();
    await userEvent.click(row());
    const opened = document.getElementById(row().getAttribute("aria-controls")!)!;
    expect(opened.querySelector("code")!.textContent).toBe(DETAILS.map((l) => l.slice(2)).join("\n"));
  });

  it("a full text that holds the same lines already gets no second copy of them", async () => {
    world({ ...FOLDED, steps: undefined });
    await fell();
    expect(within(sheet()).queryByRole("button", { name: /^Technical details/ })).toBeNull();
  });
});
