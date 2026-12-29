import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { forgetDrafts } from "@/lib/drafts";
import { cleanPlanAnswer, type PlanAnswer } from "@/lib/plugins";

// The calmer plan card (contract section 4, "A calmer plan"), with a made-up tool, Orchard: what to know first, the rest in two closed rows.

afterEach(() => { cleanup(); forgetDrafts(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TOOL = { id: "orchard", name: "Orchard", version: "1.0.0", answering: true, section: { label: "Orchard" },
  tabs: [{ key: "trees", label: "Trees", kind: "list", source: "/v1/pages/trees" }], request_types: [], agents: [], now_checks: [] };
const TREES = { contract: "v1", kind: "list", title: "Trees", empty: "No trees.", rows: [], actions: [{ key: "new", label: "New tree", form: "/v1/forms/tree" }] };
const FORM = { contract: "v1", kind: "form", title: "New tree", look: "calm", submit: { label: "Continue", plan: { action: "plant" } },
  fields: [{ key: "kind", label: "Kind", kind: "text", required: true }, { key: "owner", label: "Owner", kind: "text", default: "ana", row: { key: "owner", label: "Owner" } }] };
const PLAN = { action: "plant", tree: "pear-1", checksum: "sha256:0f3c9a" };
const CALM = { status: "planned", plan: PLAN, title: "Check the new tree", lead: "Nothing has been planted yet.", cost: "A tree costs nothing.", confirm_label: "Plant tree",
  good_title: "Good to know before you plant it", good_to_know: ["It grows <b>slowly</b>.", "It needs water."],
  chosen: [{ label: "Tree name", value: "pear-1", name: true }, { label: "Kind", value: "Pear" }, { label: "Owner", value: "ana" }],
  steps: ["Dig a hole", "Plant the tree"], details: ["1. DigHole", "2. PlantTree", "Also noted:", "  Birds may come."], summary: ["Plant pear-1"],
  notes: ["It needs water.", "Birds may come.", "A note nobody thought of."] };
const HARD = { ...CALM, confirm_name: "pear-1", confirm_warning: { title: "This can't be undone.", line: "The tree stays for good." } };

function world(plan: unknown) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "orchard", name: "Orchard", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/orchard/pages/trees": TREES, "/api/v1/plugins/orchard/forms/tree": FORM,
    "POST /api/v1/plugins/orchard/plan": plan, "POST /api/v1/plugins/orchard/apply": { status: "done", result: {} },
  });
}
const sheet = () => screen.getByTestId("sheet"), s = () => within(sheet());
const press = (name: string) => userEvent.click(s().getByRole("button", { name }));
async function plant(plan: unknown) {
  const calls = world(plan);
  openAt("/p/orchard/trees");
  await userEvent.click(await screen.findByRole("button", { name: "New tree" }));
  await userEvent.type(await screen.findByLabelText(/^Kind/), "Pear");
  await press("Change owner");
  await press("Continue");
  await screen.findByTestId("plan-calm");
  return calls.filter.bind(calls, (c) => c.method === "POST" && c.url.endsWith("/apply")) as () => typeof calls;
}

describe("the calmer plan card", () => {
  it("says it in order: lead, name, cost, what to know, a note said nowhere else, then two closed rows", async () => {
    await plant(CALM);
    expect(sheet()).toHaveAccessibleName("Check the new tree");
    expect(screen.getByTestId("plan-calm").textContent).toBe("Nothing has been planted yet.pear-1A tree costs nothing.Good to know before you plant itIt grows <b>slowly</b>.It needs water."
      + "A note nobody thought of.Everything you choseTechnical details");
    expect(s().getByTestId("plan-name")).toHaveClass("font-mono");
    expect(s().getByRole("list", { name: "Good to know before you plant it" }).querySelector("b")).toBeNull();
    expect(s().getByRole("button", { name: "Everything you chose" })).toHaveAttribute("aria-expanded", "false");
    await press("Everything you chose");
    expect(s().getAllByRole("term").map((t) => t.textContent)).toEqual(["Kind", "Owner"]);
    await press("Technical details");
    expect(within(s().getByRole("list", { name: "The plan" })).getAllByRole("listitem").map((l) => l.textContent)).toEqual(CALM.steps);
    expect(s().getByText(/1\. DigHole/)).toHaveTextContent("Birds may come.");
    expect(s().getByRole("button", { name: /^Copy/ })).toBeInTheDocument();
  });

  it("Back stands in Cancel's place and opens the form as it was, its open row too", async () => {
    const applied = await plant(CALM);
    expect(s().queryByRole("button", { name: "Cancel" })).toBeNull();
    await press("Back");
    expect(await screen.findByLabelText(/^Kind/)).toHaveValue("Pear");
    expect(s().getByRole("button", { name: "Done with owner" })).toBeInTheDocument();
    await press("Continue");
    await userEvent.click(await screen.findByRole("button", { name: "Plant tree" }));
    await waitFor(() => expect(applied()).toHaveLength(1));
    expect(applied()[0].body).toEqual({ plan: PLAN });
  });

  it("a wrong name sends nothing and says so; the right one goes", async () => {
    const applied = await plant(HARD);
    expect(s().getByTestId("confirm-warning")).toHaveTextContent("This can't be undone. The tree stays for good.");
    const box = s().getByLabelText("Type the tree's name to confirm");
    for (const wrong of ["", "pear"]) {
      await userEvent.clear(box);
      if (wrong) await userEvent.type(box, wrong);
      await press("Plant tree");
      expect(s().getByText("The name doesn't match. Type pear-1 exactly.")).toBeInTheDocument();
      await waitFor(() => expect(box).toHaveFocus());
      expect(box).toHaveAttribute("aria-invalid", "true");
    }
    expect(applied()).toHaveLength(0);
    await userEvent.type(box, "-1");
    expect(s().queryByText(/doesn't match/)).toBeNull();
    await press("Plant tree");
    await waitFor(() => expect(applied()).toHaveLength(1));
    expect(applied()[0].body).toEqual({ plan: PLAN, confirm: "pear-1" });
  });

  it("asks for the name without a warning too, and shows a plan nobody can confirm with Back and Close", async () => {
    await plant({ ...CALM, confirm_name: "pear-1" });
    expect(s().getByLabelText("Type the tree's name to confirm")).toBeInTheDocument();
    expect(s().queryByTestId("confirm-warning")).toBeNull();
    cleanup(); forgetDrafts();
    await plant({ ...HARD, apply: null });
    expect(s().getByText("This only shows what would change.")).toBeInTheDocument();
    expect(s().queryByRole("button", { name: "Plant tree" })).toBeNull();
    expect(s().queryByLabelText(/to confirm$/)).toBeNull();
    expect(s().getByRole("button", { name: "Back" })).toBeInTheDocument();
  });

  it("odd parts are left out, and without good_to_know nothing changes", async () => {
    const odd = cleanPlanAnswer({ status: "planned", plan: {}, lead: 7, good_title: {}, good_to_know: [null, " ", "One."], chosen: ["x", { label: "A" }, { label: "B", value: 2, name: "yes" }], confirm_warning: "no" } as unknown as PlanAnswer);
    expect(odd).toMatchObject({ lead: "7", good_title: undefined, good_to_know: ["One."], chosen: [{ label: "B", value: "2" }], confirm_warning: undefined });
    expect(cleanPlanAnswer({ status: "planned", plan: {}, good_to_know: [] }).good_to_know).toBeUndefined();
    world({ ...CALM, good_to_know: undefined });
    openAt("/p/orchard/trees");
    await userEvent.click(await screen.findByRole("button", { name: "New tree" }));
    await userEvent.type(await screen.findByLabelText(/^Kind/), "Pear");
    await press("Continue");
    expect(await s().findByRole("list", { name: "The plan" })).toBeInTheDocument();
    expect(screen.queryByTestId("plan-calm")).toBeNull();
    expect(s().getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});
