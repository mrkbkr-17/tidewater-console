import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// Plug-in plan screens with a made-up tool, Orchard: long plans,
// plan parts of the wrong shape, plans that fail, the confirm pressed twice, and Cancel while a plan or a change is
// under way. The basics (one ask, nothing to do, the typed name) are in forms-coverage.test.tsx.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TOOL = {
  id: "orchard", name: "Orchard", version: "1.0.0", answering: true, section: { label: "Orchard" },
  tabs: [{ key: "trees", label: "Trees", kind: "list", source: "/v1/pages/trees" }],
  request_types: [], agents: [], now_checks: [],
};
const TREES = {
  contract: "v1", kind: "list", title: "Trees", empty: "No trees.",
  actions: [{ key: "new", label: "New tree", form: "/v1/forms/tree", primary: true }],
  rows: [{ key: "pear", title: "Pear tree", status: "Fruiting", tone: "ok", open: "/v1/pages/trees/pear" },
    { key: "plum", title: "Plum tree", status: "Bare", tone: "ok", open: "/v1/pages/trees/plum" }],
};
const tree = (key: string) => ({
  contract: "v1", kind: "detail", title: key[0].toUpperCase() + key.slice(1) + " tree", facts: [{ label: "Age", value: "4" }],
  actions: [{ key: "prune", label: "Prune", plan: { action: "prune", tree: key } },
    { key: "fell", label: "Fell", plan: { action: "fell", tree: key }, confirm_name: key }],
});
const FORM = { contract: "v1", kind: "form", title: "New tree", fields: [{ key: "name", label: "Tree name", kind: "text", required: true }],
  submit: { label: "Show the plan", plan: { action: "plant" } } };
const PRUNE = { status: "planned", plan: { action: "prune", tree: "pear", seal: "p1" }, summary: "Prune the pear tree" };

type Call = { url: string; method: string; body: unknown };
function world(extra: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "orchard", name: "Orchard", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/orchard/pages/trees/pear": tree("pear"),
    "/api/v1/plugins/orchard/pages/trees/plum": tree("plum"),
    "/api/v1/plugins/orchard/pages/trees": TREES,
    "/api/v1/plugins/orchard/forms/tree": FORM,
    "POST /api/v1/plugins/orchard/plan": PRUNE,
    "POST /api/v1/plugins/orchard/apply": { status: "done", result: { read_back: "as planned" } },
    ...extra,
  });
}
const plans = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/plan"));
const applies = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/apply"));
const sheet = () => screen.getByTestId("sheet");
const closeBtn = () => within(sheet()).getAllByRole("button", { name: "Close" }).at(-1)!;
const gone = () => waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());

/** Holds every call whose address ends with `end` until the returned function is called (one at a time, in order). */
function hold(end: string) {
  const waiting: (() => void)[] = [];
  const fetch0 = globalThis.fetch;
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).endsWith(end)) await new Promise<void>((r) => waiting.push(r));
    return (fetch0 as typeof fetch)(url, init);
  }));
  return async () => { await waitFor(() => expect(waiting.length).toBeGreaterThan(0)); await act(async () => { waiting.shift()!(); await new Promise((r) => setTimeout(r, 20)); }); };
}

/** Opens a tree's card from the Trees list and presses one of its actions. */
async function act_(row: RegExp, label: string) {
  if (!screen.queryByRole("button", { name: row })) openAt("/p/orchard/trees");
  await userEvent.click(await screen.findByRole("button", { name: row }));
  await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: label }));
}
async function newTree(name = "apple") {
  openAt("/p/orchard/trees");
  await userEvent.click(await screen.findByRole("button", { name: "New tree" }));
  const f = within(await screen.findByRole("form", { name: "New tree" }));
  await userEvent.type(f.getByLabelText("Tree name"), name);
  return f;
}

describe("long plans", () => {
  it("a plan of 3,000 lines is shown whole, with no box that scrolls inside the card (2026-12-23), and sent back exactly as it came", async () => {
    const lines = Array.from({ length: 3000 }, (_, n) => `${n + 1}. Prune branch ${n + 1}`);
    const big = { action: "prune", tree: "pear", branches: Array.from({ length: 3000 }, (_, n) => ({ n, cut: n % 7 === 0 })) };
    const calls = world({ "POST /api/v1/plugins/orchard/plan": { status: "planned", plan: big, summary: lines } });
    await act_(/Pear tree/, "Prune");
    const box = await within(sheet()).findByLabelText("The plan");
    expect(box.textContent!.split("\n")).toHaveLength(3000);
    expect(box).toHaveTextContent("1. Prune branch 1");
    expect(box).toHaveTextContent("3000. Prune branch 3000");
    expect(box.className).not.toMatch(/overflow-(y-)?(auto|scroll)|max-h-/);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await waitFor(() => expect(applies(calls)).toHaveLength(1));
    expect(applies(calls)[0].body).toEqual({ plan: big });
  });

  it("one very long word in the plan, a note or the cost wraps instead of running out of the card", async () => {
    const word = "x".repeat(5000);
    world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, summary: word, notes: [word], cost: word } });
    await act_(/Pear tree/, "Prune");
    const box = await within(sheet()).findByLabelText("The plan");
    expect(box.className).toMatch(/overflow-wrap:anywhere|break-all|break-words/);
    expect(within(sheet()).getByTestId("plan-cost").className).toMatch(/overflow-wrap:anywhere|break-all|break-words/);
    expect(within(sheet()).getByRole("list", { name: "Notes" }).className).toMatch(/overflow-wrap:anywhere|break-all|break-words/);
  });

  it("400 notes, some the same, are each shown once per line with no clash", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const notes = Array.from({ length: 400 }, (_, n) => (n % 2 ? "Wear gloves." : `Note ${n}`));
    world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, notes } });
    await act_(/Pear tree/, "Prune");
    const list = await within(sheet()).findByRole("list", { name: "Notes" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(400);
    expect(within(list).getAllByText("Wear gloves.")).toHaveLength(200);
    expect(errors.mock.calls.flat().join(" ")).not.toMatch(/same key/);
  });

  it("a long name to type back still works, and a name that differs only by a space is not taken", async () => {
    const name = "pear-" + "long".repeat(20);
    const calls = world({ "POST /api/v1/plugins/orchard/plan": { status: "planned", plan: { action: "fell" }, summary: "Fell it", confirm_name: name } });
    await act_(/Pear tree/, "Fell");
    const box = await within(sheet()).findByLabelText(`Type ${name} to confirm`);
    const go = within(sheet()).getByRole("button", { name: "Make these changes" });
    fireEvent.change(box, { target: { value: name + " " } });
    expect(go).toBeDisabled();
    fireEvent.change(box, { target: { value: name } });
    expect(go).toBeEnabled();
    await userEvent.click(go);
    await waitFor(() => expect(applies(calls)).toHaveLength(1));
    expect(applies(calls)[0].body).toEqual({ plan: { action: "fell" }, confirm: name });
  });
});

describe("the plan card's title", () => {
  it.each([["the tool's own", "Make pear-2?", "Make pear-2?"], ["the button's words when the tool sends none", undefined, "Prune"], ["the button's words when it is no text", { a: 1 }, "Prune"], ["the button's words when it is blank", " ", "Prune"]])(
    "is %s", async (_, title, shown) => {
    world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, title } });
    await act_(/Pear tree/, "Prune");
    await within(sheet()).findByRole("button", { name: "Make these changes" });
    expect(within(sheet()).getByRole("heading", { name: shown })).toBeInTheDocument();
  });
});

describe("plan parts of the wrong shape", () => {
  it("notes sent as one text are one note, not a broken page", async () => {
    world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, notes: "Wear gloves." } });
    await act_(/Pear tree/, "Prune");
    expect(await within(sheet()).findByText("Wear gloves.")).toBeInTheDocument();
    expect(within(sheet()).getByRole("button", { name: "Make these changes" })).toBeEnabled();
  });

  it("parts that are not words (objects, lists of objects, numbers, true) are left out or read as words; the rest draws", async () => {
    world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, summary: ["Prune the pear tree", { step: 2 }, 3, null],
      notes: [{ a: 1 }, "Wear gloves.", 7], cost: { usd: 4 }, confirm_label: ["Go"] } });
    await act_(/Pear tree/, "Prune");
    const box = await within(sheet()).findByLabelText("The plan");
    expect(box.textContent).toBe("Prune the pear tree\n3");
    expect(within(sheet()).getByRole("list", { name: "Notes" })).toHaveTextContent("Wear gloves.");
    expect(within(sheet()).getAllByRole("listitem")).toHaveLength(2);
    expect(within(sheet()).queryByTestId("plan-cost")).toBeNull();
    expect(within(sheet()).getByRole("button", { name: "Make these changes" })).toBeEnabled();
  });

  it("a summary that is an object is not drawn, and the confirm still works", async () => {
    const calls = world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, summary: { first: "prune" } } });
    await act_(/Pear tree/, "Prune");
    await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    await waitFor(() => expect(applies(calls)).toHaveLength(1));
    expect(within(sheet()).queryByLabelText("The plan")).toBeNull();
  });

  it("a name to type back sent as a number is typed as its digits; a blank one asks for nothing", async () => {
    const calls = world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, confirm_name: 42 } });
    await act_(/Pear tree/, "Fell");
    await userEvent.type(await within(sheet()).findByLabelText("Type 42 to confirm"), "42");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await waitFor(() => expect(applies(calls)).toHaveLength(1));
    expect(applies(calls)[0].body).toEqual({ plan: PRUNE.plan, confirm: "42" });
    cleanup(); vi.unstubAllGlobals();

    world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, confirm_name: "   " } });
    await act_(/Pear tree/, "Fell");
    expect(await within(sheet()).findByRole("button", { name: "Make these changes" })).toBeEnabled();
    expect(within(sheet()).queryByLabelText(/to confirm/)).toBeNull();
  });
});

describe("plans that fail", () => {
  const cases: [string, Answer, RegExp, "crit" | "warn"][] = [
    ["not answering", () => ({ status: 502, body: { error: "Orchard did not answer." } }), /Orchard did not answer/, "crit"],
    ["too slow", () => ({ status: 504, body: { error: "Orchard did not answer in time." } }), /did not answer in time/, "crit"],
    ["broken", () => ({ status: 500, body: { error: "Something went wrong in the console." } }), /Something went wrong/, "crit"],
    ["not allowed", () => ({ status: 403, body: { error: "Orchard: only the grounds team prunes." } }), /only the grounds team prunes/, "warn"],
    ["busy", () => ({ status: 409, body: { error: "Orchard: another change to this tree is under way." } }), /another change/, "warn"],
  ];
  for (const [what, answer, words, tone] of cases) {
    it(`an action's plan that fails (${what}) says why in the card, with Close and no confirm`, async () => {
      const calls = world({ "POST /api/v1/plugins/orchard/plan": answer });
      await act_(/Pear tree/, "Prune");
      const alert = await within(sheet()).findByRole("alert");
      expect(alert).toHaveTextContent(words);
      expect(alert).toHaveAttribute("data-tone", tone);
      expect(within(sheet()).queryByText("Working out the exact changes…")).toBeNull();
      expect(within(sheet()).queryByRole("button", { name: "Make these changes" })).toBeNull();
      await userEvent.click(closeBtn());
      await gone();
      expect(applies(calls)).toHaveLength(0);
    });
  }

  it("a plan the network never brought back says so in words", async () => {
    world();
    const fetch0 = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/plan")) throw new TypeError("Failed to fetch");
      return (fetch0 as typeof fetch)(url, init);
    }));
    await act_(/Pear tree/, "Prune");
    expect(await within(sheet()).findByRole("alert")).toHaveTextContent(/.{10,}/);
    expect(within(sheet()).queryByRole("button", { name: "Make these changes" })).toBeNull();
  });

  it("a form's plan that fails keeps the answers; asked again, the old failure goes and the plan shows", async () => {
    let n = 0;
    const calls = world({ "POST /api/v1/plugins/orchard/plan": () => (++n === 1
      ? { status: 502, body: { error: "Orchard did not answer." } } : { body: { ...PRUNE, summary: "Plant an apple tree" } }) });
    const f = await newTree();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(await within(sheet()).findByRole("alert")).toHaveTextContent("Orchard did not answer.");
    expect(f.getByLabelText("Tree name")).toHaveValue("apple");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(await within(sheet()).findByLabelText("The plan")).toHaveTextContent("Plant an apple tree");
    expect(within(sheet()).queryByRole("alert")).toBeNull();
    expect(plans(calls)).toHaveLength(2);
  });
});

describe("a change refused after its plan", () => {
  const no = (status: number, error: string, fields = {}): Answer => () => ({ status, body: { error, fields } });
  const atTop = () => waitFor(() => expect(document.getElementById("form-refusal")).toHaveFocus());

  it("brings the reason at the top into sight with the keyboard on it, each time, and a line beside the button says so", async () => {
    const seen: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this); };
    try {
      world({ "POST /api/v1/plugins/orchard/apply": no(422, "Orchard: the ladder is out.") });
      await act_(/Pear tree/, "Prune");
      const confirm = await within(sheet()).findByRole("button", { name: "Make these changes" });
      const line = within(sheet()).getByTestId("needs-look");
      expect(line).toBeEmptyDOMElement();
      for (const times of [1, 2]) {
        await userEvent.click(confirm);
        await atTop();
        expect(document.activeElement).toHaveTextContent("the ladder is out");
        expect(seen.filter((el) => el.id === "form-refusal")).toHaveLength(times);
        expect(line).toHaveTextContent("Something above needs a look.");
        expect(within(sheet()).getByLabelText("The plan")).toBeInTheDocument();
      }
    } finally { delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView; }
  });

  it("also when the plan no longer holds, or the tool declines in its answer", async () => {
    for (const answer of [no(409, "Orchard: someone pruned it."), { status: "refused", message: "Orchard: someone pruned it." }] as Answer[]) {
      world({ "POST /api/v1/plugins/orchard/apply": answer });
      await act_(/Pear tree/, "Prune");
      await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
      await atTop();
      expect(document.activeElement).toHaveTextContent("someone pruned it");
      expect(within(sheet()).queryByTestId("needs-look")).toBeNull();   // a short card with no plan left
      cleanup(); vi.unstubAllGlobals();
    }
  });

  it("a refused name has the keyboard in its own box", async () => {
    world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, confirm_name: "pear" },
      "POST /api/v1/plugins/orchard/apply": no(422, "Orchard: not that name.", { confirm: "type the whole name" }) });
    await act_(/Pear tree/, "Fell");
    await userEvent.type(await within(sheet()).findByLabelText("Type pear to confirm"), "pear");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByText(/type the whole name/i);
    await waitFor(() => expect(within(sheet()).getByLabelText("Type pear to confirm")).toHaveFocus());
  });

  it("a tool that asks for a name its plan did not say gets a box for it, and the name that is typed", async () => {
    const calls = world({ "POST /api/v1/plugins/orchard/plan": PRUNE, "POST /api/v1/plugins/orchard/apply": (_url: string, body: unknown) => ((body as { confirm?: string }).confirm === "pear"
      ? { body: { status: "done", result: {} } } : { status: 422, body: { error: "Orchard: check it.", fields: { confirm: "type the tree's name back to apply (pear)" } } }) });
    await act_(/Pear tree/, "Prune");
    await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    const box = await within(sheet()).findByLabelText("Type the name to confirm");
    expect(within(sheet()).getByText(/type the tree's name back/i)).toBeInTheDocument();
    expect(within(sheet()).getByRole("button", { name: "Make these changes" })).toBeDisabled();
    await userEvent.type(box, "pear");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByText(/^Done\. /);
    expect(applies(calls).map((c) => c.body)).toEqual([{ plan: PRUNE.plan }, { plan: PRUNE.plan, confirm: "pear" }]);
  });

  it("pressed again, the old reason goes when the change is sent and does not stand above Done; the typed name stays", async () => {
    let n = 0;
    const calls = world({ "POST /api/v1/plugins/orchard/plan": { ...PRUNE, confirm_name: "pear" },
      "POST /api/v1/plugins/orchard/apply": () => (++n === 1
        ? { status: 422, body: { error: "Orchard: the ladder is out.", fields: { confirm: "type it once more" } } }
        : { body: { status: "done", result: { read_back: "as planned" } } }) });
    await act_(/Pear tree/, "Fell");
    await userEvent.type(await within(sheet()).findByLabelText("Type pear to confirm"), "pear");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByText(/the ladder is out/);
    const release = hold("/apply");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByRole("button", { name: "Making the changes…" });
    expect(document.getElementById("form-refusal")).toBeNull();
    expect(within(sheet()).queryByText(/type it once more/i)).toBeNull();
    expect(within(sheet()).getByLabelText("Type pear to confirm")).toHaveValue("pear");
    await release();
    await within(sheet()).findByText("Done. Read back after the change: as planned.");
    expect(within(sheet()).queryByText(/the ladder is out/)).toBeNull();
    expect(applies(calls).map((c) => (c.body as { confirm: string }).confirm)).toEqual(["pear", "pear"]);
  });
});

describe("a plan refused for want of the name", () => {
  const WHY = "type the tree's name back to fell it (pear)";
  const needsName = (_url: string, body: unknown) => ((body as { confirm?: string }).confirm === "pear"
    ? { body: { status: "planned", plan: { action: "fell", tree: "pear" }, summary: "Fell the pear tree", confirm_name: "pear" } }
    : { status: 422, body: { error: `Orchard: ${WHY}`, fields: { confirm: WHY } } });
  const show = () => within(sheet()).getByRole("button", { name: "Show the plan" });

  it("has an empty box with the tool's sentence, asks again with what was typed, and the plan still asks before the change", async () => {
    const calls = world({ "POST /api/v1/plugins/orchard/plan": needsName });
    await act_(/Pear tree/, "Fell");
    const box = await within(sheet()).findByLabelText("Type the name to confirm");
    expect(box).toHaveValue("");
    await waitFor(() => expect(box).toHaveFocus());
    expect(within(sheet()).getAllByText(/type the tree's name back to fell it/i)).toHaveLength(1);
    expect(show()).toBeDisabled();
    await userEvent.type(box, "plum");
    await userEvent.click(show());
    await waitFor(() => expect(plans(calls)).toHaveLength(2));
    expect(await within(sheet()).findByLabelText("Type the name to confirm")).toHaveValue("plum");   // still there to put right
    await userEvent.clear(within(sheet()).getByLabelText("Type the name to confirm"));
    await userEvent.type(within(sheet()).getByLabelText("Type the name to confirm"), " pear ");
    await userEvent.click(show());
    expect(await within(sheet()).findByLabelText("Type pear to confirm")).toHaveValue("");
    expect(within(sheet()).queryByText(/type the tree's name back/i)).toBeNull();
    expect(applies(calls)).toHaveLength(0);
    await userEvent.type(within(sheet()).getByLabelText("Type pear to confirm"), "pear");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByText(/^Done\. /);
    const ask = { action: "fell", tree: "pear" };
    expect(plans(calls).map((c) => c.body)).toEqual([ask, { ...ask, confirm: "plum" }, { ...ask, confirm: "pear" }]);
    expect(applies(calls).map((c) => c.body)).toEqual([{ plan: ask, confirm: "pear" }]);
  });

  it("a new plan, after the old one no longer holds, asks for the name again", async () => {
    const calls = world({ "POST /api/v1/plugins/orchard/plan": needsName,
      "POST /api/v1/plugins/orchard/apply": () => ({ status: 409, body: { error: "Orchard: someone pruned it." } }) });
    await act_(/Pear tree/, "Fell");
    await userEvent.type(await within(sheet()).findByLabelText("Type the name to confirm"), "pear");
    await userEvent.click(show());
    await userEvent.type(await within(sheet()).findByLabelText("Type pear to confirm"), "pear");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await userEvent.click(await within(sheet()).findByRole("button", { name: "Make a new plan" }));
    expect(await within(sheet()).findByLabelText("Type the name to confirm")).toHaveValue("");
    expect(plans(calls).at(-1)!.body).toEqual({ action: "fell", tree: "pear" });
  });

  it("from a form: the box comes on the card, and Back has the form as it was filled in", async () => {
    const calls = world({ "POST /api/v1/plugins/orchard/plan": needsName });
    await newTree("apple");
    await userEvent.click(show());
    await userEvent.type(await within(sheet()).findByLabelText("Type the name to confirm"), "pear");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Back" }));
    expect(await within(sheet()).findByLabelText("Tree name")).toHaveValue("apple");
    await userEvent.click(show());
    await userEvent.type(await within(sheet()).findByLabelText("Type the name to confirm"), "pear");
    await userEvent.click(show());
    await within(sheet()).findByLabelText("Type pear to confirm");
    expect(plans(calls).at(-1)!.body).toEqual({ action: "plant", fields: { name: "apple" }, confirm: "pear" });
  });

  it("another reason beside it, or a plan that no longer holds, has no box", async () => {
    for (const answer of [{ status: 422, body: { error: "Orchard: check it.", fields: { confirm: WHY, tree: "no such tree" } } },
      { status: 409, body: { error: "Orchard: it is gone.", fields: { confirm: WHY } } }]) {
      world({ "POST /api/v1/plugins/orchard/plan": () => answer });
      await act_(/Pear tree/, "Fell");
      await within(sheet()).findByRole("alert");
      expect(within(sheet()).queryByLabelText("Type the name to confirm")).toBeNull();
      cleanup(); vi.unstubAllGlobals();
    }
  });
});

describe("the confirm pressed twice", () => {
  it("a double click sends the change once", async () => {
    const calls = world();
    await act_(/Pear tree/, "Prune");
    await userEvent.dblClick(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    expect(await within(sheet()).findByText("Done. Read back after the change: as planned.")).toBeInTheDocument();
    expect(applies(calls)).toHaveLength(1);
  });

  it("while the change is made, the button says so and cannot be pressed, nor can Cancel; it is sent once", async () => {
    const calls = world();
    const release = hold("/apply");
    await act_(/Pear tree/, "Prune");
    await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    const busy = await within(sheet()).findByRole("button", { name: "Making the changes…" });
    expect(busy).toBeDisabled();
    expect(within(sheet()).getByRole("button", { name: "Cancel" })).toBeDisabled();
    await userEvent.click(busy);
    fireEvent.click(busy);
    await release();
    expect(await within(sheet()).findByText("Done. Read back after the change: as planned.")).toBeInTheDocument();
    expect(applies(calls)).toHaveLength(1);
  });

  it("after Done the card offers only Close; the same action again asks for a fresh plan", async () => {
    let n = 0;
    const calls = world({ "POST /api/v1/plugins/orchard/plan": () => ({ body: { ...PRUNE, plan: { ...PRUNE.plan, seal: `p${++n}` } } }) });
    await act_(/Pear tree/, "Prune");
    await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByText("Done. Read back after the change: as planned.");
    expect(within(sheet()).queryByRole("button", { name: "Make these changes" })).toBeNull();
    await userEvent.click(closeBtn());
    await gone();
    await act_(/Pear tree/, "Prune");
    await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByText("Done. Read back after the change: as planned.");
    expect(plans(calls)).toHaveLength(2);
    expect(applies(calls).map((c) => (c.body as { plan: { seal: string } }).plan.seal)).toEqual(["p1", "p2"]);
  });
});

describe("Cancel while a plan or a change is under way", () => {
  it("Cancel on a form while its plan is worked out: the card stays closed when the plan comes", async () => {
    const calls = world();
    const release = hold("/plan");
    await newTree();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await userEvent.click(within(sheet()).getByRole("button", { name: "Cancel" }));
    await gone();
    await release();
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(screen.queryByText("These are the exact changes. Nothing changes until you confirm.")).toBeNull();
    expect(applies(calls)).toHaveLength(0);
  });

  it("Escape while an action's plan is worked out: the card stays closed, and a failure that comes late is not shown", async () => {
    world({ "POST /api/v1/plugins/orchard/plan": () => ({ status: 502, body: { error: "Orchard did not answer." } }) });
    const release = hold("/plan");
    await act_(/Pear tree/, "Prune");
    await within(sheet()).findByText("Working out the exact changes…");
    await userEvent.keyboard("{Escape}");
    await gone();
    await release();
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(screen.queryByText("Orchard did not answer.")).toBeNull();
  });

  it("a plan that comes after it was cancelled never takes the place of the next action's plan", async () => {
    const calls = world({ "POST /api/v1/plugins/orchard/plan": (_u: string, b: unknown) => {
      const t = (b as { tree: string }).tree;
      return { body: { status: "planned", plan: { action: "prune", tree: t }, summary: `Prune the ${t} tree` } };
    } } as Record<string, Answer>);
    const release = hold("/plan");
    await act_(/Pear tree/, "Prune");
    await userEvent.keyboard("{Escape}");
    await gone();
    await act_(/Plum tree/, "Prune");
    await release();                 // the pear plan arrives late
    expect(within(sheet()).queryByText("Prune the pear tree")).toBeNull();
    await release();                 // then the plum plan
    expect(await within(sheet()).findByLabelText("The plan")).toHaveTextContent("Prune the plum tree");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    await waitFor(() => expect(applies(calls)).toHaveLength(1));
    expect(applies(calls)[0].body).toEqual({ plan: { action: "prune", tree: "plum" } });
  });

  it("Escape while the change is made: the card stays closed, and the toast still says Done", async () => {
    const calls = world();
    const release = hold("/apply");
    await act_(/Pear tree/, "Prune");
    await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByRole("button", { name: "Making the changes…" });
    await userEvent.keyboard("{Escape}");
    await gone();
    await release();
    expect(await screen.findByText("Done.")).toBeInTheDocument();
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(applies(calls)).toHaveLength(1);
  });

  it("a change that fails after its card was closed says so in a toast, and the card stays closed", async () => {
    world({ "POST /api/v1/plugins/orchard/apply": () => ({ status: 502, body: { error: "Orchard did not answer." } }) });
    const release = hold("/apply");
    await act_(/Pear tree/, "Prune");
    await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    await within(sheet()).findByRole("button", { name: "Making the changes…" });
    await userEvent.keyboard("{Escape}");
    await gone();
    await release();
    expect(await screen.findByText("Orchard did not answer.")).toBeInTheDocument();
    expect(screen.queryByTestId("sheet")).toBeNull();
  });

  it("Cancel after the plan shows sends nothing; the action again asks afresh and shows no old failure", async () => {
    let n = 0;
    const calls = world({ "POST /api/v1/plugins/orchard/plan": () => (++n === 1
      ? { status: 409, body: { error: "Orchard: another change to this tree is under way." } } : { body: PRUNE }) });
    await act_(/Pear tree/, "Prune");
    await within(sheet()).findByRole("alert");
    await userEvent.click(closeBtn());
    await gone();
    await act_(/Pear tree/, "Prune");
    expect(await within(sheet()).findByLabelText("The plan")).toHaveTextContent("Prune the pear tree");
    expect(within(sheet()).queryByRole("alert")).toBeNull();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Cancel" }));
    await gone();
    expect(plans(calls)).toHaveLength(2);
    expect(applies(calls)).toHaveLength(0);
  });
});
