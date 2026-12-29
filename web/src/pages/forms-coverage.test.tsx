import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// Plug-in forms with a made-up tool, Greenhouse: required fields, choices,
// the plan, the confirm, and refusals from the tool and the console, from opening a form to the read-back.

afterEach(() => vi.unstubAllGlobals());

const TOOL = {
  id: "greenhouse", name: "Greenhouse", version: "1.0.0", answering: true, section: { label: "Greenhouse" },
  tabs: [{ key: "beds", label: "Beds", kind: "list", source: "/v1/pages/beds" },
    { key: "sow", label: "Sow", kind: "form", source: "/v1/pages/sow" }],
  request_types: [], agents: [], now_checks: [],
};
const BEDS = {
  contract: "v1", kind: "list", title: "Beds", empty: "No beds.",
  actions: [{ key: "new", label: "New bed", form: "/v1/forms/bed", primary: true }],
  rows: [{ key: "north", title: "North bed", status: "Planted", tone: "ok", open: "/v1/pages/beds/north" }],
};
const NORTH = {
  contract: "v1", kind: "detail", title: "North bed", facts: [{ label: "Crop", value: "Leeks" }],
  actions: [{ key: "water", label: "Water", plan: { action: "water", bed: "north" }, undo: "Watering cannot be undone." },
    { key: "clear", label: "Clear", plan: { action: "clear", bed: "north" }, confirm_name: "north" }],
};
const FIELDS = [
  { key: "name", label: "Bed name", kind: "text", required: true },
  { key: "size", label: "Size", kind: "number", required: true, help: "Square metres." },
  { key: "soil", label: "Soil", kind: "choice", required: true, choices: [{ value: "loam", label: "Loam" }, { value: "clay", label: "Clay" }, { value: "sand", label: "Sand" }] },
  { key: "crops", label: "Crops", kind: "choices", required: true, choices: [{ value: "leeks", label: "Leeks" }, { value: "kale", label: "Kale" }, { value: "beans", label: "Beans" }] },
  { key: "note", label: "Note", kind: "text" },
  { key: "site", label: "Site", kind: "hidden", default: "east" },
];
const FORM = (fields: unknown[] = FIELDS, extra: Record<string, unknown> = {}) => ({
  contract: "v1", kind: "form", title: "New bed", fields, submit: { label: "Show the plan", plan: { action: "create" } }, ...extra });
const PLAN = { status: "planned", plan: { action: "create", bed: "west", seal: "s1" }, summary: ["1. Make the west bed", "2. Sow it"], notes: ["Takes a day."] };

function world(extra: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "greenhouse", name: "Greenhouse", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 2, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/greenhouse/pages/beds/north": NORTH,
    "/api/v1/plugins/greenhouse/pages/beds": BEDS,
    "/api/v1/plugins/greenhouse/pages/sow": FORM(),
    "/api/v1/plugins/greenhouse/forms/bed": FORM(),
    "POST /api/v1/plugins/greenhouse/plan": PLAN,
    "POST /api/v1/plugins/greenhouse/apply": { status: "done", result: { read_back: "as planned" } },
    ...extra,
  });
}
const plans = (calls: { url: string; method: string; body: unknown }[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/plan"));
const applies = (calls: { url: string; method: string; body: unknown }[]) => calls.filter((c) => c.method === "POST" && c.url.endsWith("/apply"));
const sheet = () => screen.getByTestId("sheet");

/** Opens New bed from the Beds list (a pop-up form card). */
async function openNewBed() {
  openAt("/p/greenhouse/beds");
  await userEvent.click(await screen.findByRole("button", { name: "New bed" }));
  return within(await screen.findByRole("form", { name: "New bed" }));
}
async function fillAll(f: ReturnType<typeof within>) {
  await userEvent.type(f.getByLabelText("Bed name"), "west");
  await userEvent.type(f.getByLabelText("Size"), "12");
  await userEvent.click(f.getByRole("radio", { name: "Clay" }));
  await userEvent.click(f.getByRole("checkbox", { name: "Kale" }));
}

describe("required fields", () => {
  it("asks for every required field left empty, by the field, and sends nothing", async () => {
    const calls = world();
    const f = await openNewBed();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(f.getAllByText("Fill this in.")).toHaveLength(4);
    expect(f.getByLabelText("Bed name")).toHaveAttribute("aria-describedby", "pf-name-err");
    expect(f.getByText("Note (optional)")).toBeInTheDocument();
    expect(plans(calls)).toHaveLength(0);
  });

  it("only spaces is not an answer, and words are sent without the spaces around them", async () => {
    const calls = world();
    const f = await openNewBed();
    await fillAll(f);
    await userEvent.clear(f.getByLabelText("Bed name"));
    await userEvent.type(f.getByLabelText("Bed name"), "   ");
    await userEvent.type(f.getByLabelText("Note (optional)"), "  ");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(f.getByText("Fill this in.")).toBeInTheDocument();
    expect(plans(calls)).toHaveLength(0);
    await userEvent.type(f.getByLabelText("Bed name"), "west  ");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { name: "west", size: 12, soil: "clay", crops: ["kale"], site: "east" } });
  });

  it("a required pick-several field with nothing picked asks to be filled in", async () => {
    const calls = world();
    const f = await openNewBed();
    await fillAll(f);
    await userEvent.click(f.getByRole("checkbox", { name: "Kale" }));   // unpicked again
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(f.getByText("Fill this in.")).toBeInTheDocument();
    expect(plans(calls)).toHaveLength(0);
  });

  it("a number that is not a number says so, and a number is sent as a number", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([{ key: "size", label: "Size", kind: "number", required: true }]) });
    const f = await openNewBed();
    const box = f.getByLabelText("Size") as HTMLInputElement;
    box.type = "text";   // as a browser that lets any text through (or a pasted 1e999)
    await userEvent.type(box, "1e999");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(f.getByText("Enter a number.")).toBeInTheDocument();
    expect(plans(calls)).toHaveLength(0);
    await userEvent.clear(box);
    await userEvent.type(box, " 2.5 ");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { size: 2.5 } });
  });

  it("a number typed in another number format is read as one number, or asked again, never cut short", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([{ key: "size", label: "Size", kind: "number", required: true }]) });
    const f = await openNewBed();
    const box = f.getByLabelText("Size") as HTMLInputElement;
    expect(box.type).toBe("text");   // a browser's number box dropped what it could not read: "12abc" went as 12
    const send = async (typed: string) => {
      await userEvent.clear(box);
      await userEvent.type(box, typed);
      await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    };
    await send("12abc");
    expect(f.getByText("Enter a number.")).toBeInTheDocument();
    await send("1,500");
    expect(f.getByText('Write 1500, or 1.5 for the decimal ("1,500" can be read either way).')).toBeInTheDocument();
    await send("1.500");
    expect(f.getByText(/"1\.500" can be read either way/)).toBeInTheDocument();
    expect(plans(calls)).toHaveLength(0);
    await send("1,5");
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { size: 1.5 } });  });

  it("digits of another script are the same digits", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([{ key: "size", label: "Size", kind: "number", required: true }]) });
    const f = await openNewBed();
    await userEvent.type(f.getByLabelText("Size"), String.fromCodePoint(0x661, 0x662, 0x66b, 0x665));   // Arabic-Indic 12.5
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { size: 12.5 } });
  });

  it("a problem goes once the field is filled and the form sent again", async () => {
    const calls = world();
    const f = await openNewBed();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await fillAll(f);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(await within(sheet()).findByLabelText("The plan")).toBeInTheDocument();
  });

  it("required only while another answer asks for it (vary)", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([
      { key: "kind", label: "Kind", kind: "choice", default: "open", choices: [{ value: "open", label: "Open" }, { value: "glass", label: "Under glass" }] },
      { key: "pane", label: "Glass maker", kind: "text", vary: { field: "kind", values: { glass: { required: true } } } },
    ]) });
    const f = await openNewBed();
    await userEvent.click(f.getByRole("radio", { name: "Under glass" }));
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(f.getByText("Fill this in.")).toBeInTheDocument();
    await userEvent.click(f.getByRole("radio", { name: "Open" }));
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { kind: "open" } });
  });
});

describe("choices", () => {
  it("sends a choice's value as the tool gave it (a number stays a number)", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([
      { key: "rows", label: "Rows", kind: "choice", required: true, choices: [{ value: 2, label: "Two" }, { value: 4, label: "Four" }] },
      { key: "trays", label: "Trays", kind: "choices", choices: [{ value: 1, label: "One" }, { value: 3, label: "Three" }] },
      { key: "depth", label: "Depth", kind: "choice", choices: [1, 2, 3, 4, 5, 6].map((n) => ({ value: n * 10, label: n * 10 + " cm" })) },
    ]) });
    const f = await openNewBed();
    await userEvent.click(f.getByRole("radio", { name: "Four" }));
    await userEvent.click(f.getByRole("checkbox", { name: "Three" }));
    await userEvent.selectOptions(f.getByLabelText("Depth (optional)"), "30");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { rows: 4, trays: [3], depth: 30 } });
  });

  it("a long list starts on Choose… and a required one asks; Other… needs the person's own words", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([
      { key: "crop", label: "Crop", kind: "choice", required: true, allow_other: true,
        choices: ["Leeks", "Kale", "Beans", "Peas", "Chard"].map((c) => ({ value: c.toLowerCase(), label: c })) },
    ]) });
    const f = await openNewBed();
    expect((f.getByLabelText("Crop") as HTMLSelectElement).value).toBe("");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(f.getByText("Fill this in.")).toBeInTheDocument();
    await userEvent.selectOptions(f.getByLabelText("Crop"), "__other");
    const own = f.getByLabelText("Crop: your own value");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(f.getByText("Fill this in.")).toBeInTheDocument();
    expect(plans(calls)).toHaveLength(0);
    await userEvent.type(own, "  Fennel ");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { crop: "Fennel" } });
  });

  it("an optional Other… left blank sends nothing", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([
      { key: "crop", label: "Crop", kind: "choice", allow_other: true, choices: [{ value: "leeks", label: "Leeks" }] },
    ]) });
    const f = await openNewBed();
    await userEvent.selectOptions(f.getByLabelText("Crop (optional)"), "__other");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: {} });
  });

  it("a starting value that is not one of the choices is not sent unseen", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([
      { key: "soil", label: "Soil", kind: "choice", required: true, default: "peat", choices: [{ value: "loam", label: "Loam" }, { value: "clay", label: "Clay" }] },
    ]) });
    const f = await openNewBed();
    expect(f.getByRole("radio", { name: "Loam" })).not.toBeChecked();
    expect(f.getByRole("radio", { name: "Clay" })).not.toBeChecked();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(f.getByText("Fill this in.")).toBeInTheDocument();
    expect(plans(calls)).toHaveLength(0);
  });

  it("a starting pick and starting ticks are shown and sent", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([
      { key: "soil", label: "Soil", kind: "choice", default: "clay", choices: [{ value: "loam", label: "Loam" }, { value: "clay", label: "Clay" }] },
      { key: "crops", label: "Crops", kind: "choices", default: ["kale"], choices: [{ value: "leeks", label: "Leeks" }, { value: "kale", label: "Kale" }] },
      { key: "heat", label: "Heated", kind: "check", default: true },
      { key: "cover", label: "Covered", kind: "check" },
    ]) });
    const f = await openNewBed();
    expect(f.getByRole("radio", { name: "Clay" })).toBeChecked();
    expect(f.getByRole("checkbox", { name: "Kale" })).toBeChecked();
    await userEvent.click(f.getByRole("checkbox", { name: "Leeks" }));
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { soil: "clay", crops: ["kale", "leeks"], heat: true, cover: false } });
  });

  it("fields a tool sent in the wrong shape are left out; the rest of the form still works", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": FORM([
      null, "name", { label: "No key", kind: "text" }, { key: "x y", label: "Odd key", kind: "text" },
      { key: "soil", label: "Soil", kind: "choice", choices: [null, { value: "loam", label: "Loam" }, { label: "No value" }, "clay"] },
      { key: "crops", label: "Crops", kind: "choices", choices: "leeks" },
      { key: "name", label: "Bed name", kind: "text", required: true },
      { key: "name", label: "Bed name again", kind: "text" },
      { key: "size", label: { words: "Size" }, kind: "number" },
    ]) });
    const f = await openNewBed();
    expect(f.queryByText("No key")).toBeNull();
    expect(f.queryByText("Bed name again")).toBeNull();
    expect(f.getByRole("radio", { name: "Loam" })).toBeInTheDocument();
    expect(f.getByRole("radio", { name: "clay" })).toBeInTheDocument();
    expect(f.queryByRole("radio", { name: "No value" })).toBeNull();
    await userEvent.type(f.getByLabelText("Bed name"), "west");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { name: "west", crops: [] } });
  });

  it("a form that is not a form says so in words", async () => {
    world({ "/api/v1/plugins/greenhouse/forms/bed": ["not", "a", "form"] });
    openAt("/p/greenhouse/beds");
    await userEvent.click(await screen.findByRole("button", { name: "New bed" }));
    expect(await within(sheet()).findByText(/sent a form the console cannot read/)).toBeInTheDocument();
  });
});

describe("the plan", () => {
  it("shows the exact changes, its notes and undo line, and nothing changes until the confirm", async () => {
    const calls = world({ "POST /api/v1/plugins/greenhouse/plan": { ...PLAN, summary: "Water the north bed", plan: { action: "water", bed: "north" } } });
    openAt("/p/greenhouse/beds");
    await userEvent.click(await screen.findByRole("button", { name: /North bed/ }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Water" }));
    expect(await within(sheet()).findByLabelText("The plan")).toHaveTextContent("Water the north bed");
    expect(within(sheet()).getByText("Takes a day.")).toBeInTheDocument();
    expect(within(sheet()).getByText("Watering cannot be undone.")).toBeInTheDocument();
    expect(plans(calls)[0].body).toEqual({ action: "water", bed: "north" });
    expect(applies(calls)).toHaveLength(0);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(applies(calls)).toHaveLength(0);
  });

  it("a form's answers go with the form's own plan words, hidden fields too, and the plan is sent back as it came", async () => {
    const calls = world();
    const f = await openNewBed();
    await fillAll(f);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(await within(sheet()).findByLabelText("The plan")).toHaveTextContent("1. Make the west bed 2. Sow it");
    expect(plans(calls)[0].body).toEqual({ action: "create", fields: { name: "west", size: 12, soil: "clay", crops: ["kale"], site: "east" } });
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    expect(await within(sheet()).findByText("Done. Read back after the change: as planned.")).toBeInTheDocument();
    expect(applies(calls)[0].body).toEqual({ plan: PLAN.plan });
  });

  it("a form with no plan words of its own sends its answers alone", async () => {
    const calls = world({ "/api/v1/plugins/greenhouse/forms/bed": { contract: "v1", kind: "form", title: "New bed", fields: [{ key: "name", label: "Bed name", kind: "text" }] } });
    const f = await openNewBed();
    await userEvent.type(f.getByLabelText("Bed name (optional)"), "west");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
    expect(plans(calls)[0].body).toEqual({ fields: { name: "west" } });
  });

  it("asks once however often the button is pressed while the plan is worked out", async () => {
    let release: () => void = () => {};
    const calls = world();
    const slow = new Promise<void>((r) => { release = r; });
    const fetch0 = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/plan")) await slow;
      return (fetch0 as typeof fetch)(url, init);
    }));
    const f = await openNewBed();
    await fillAll(f);
    const go = within(sheet()).getByRole("button", { name: "Show the plan" });
    await userEvent.click(go);
    expect(await within(sheet()).findByRole("button", { name: "Working…" })).toBeDisabled();
    await userEvent.click(within(sheet()).getByRole("button", { name: "Working…" }));
    release();
    expect(await within(sheet()).findByLabelText("The plan")).toBeInTheDocument();
    expect(plans(calls)).toHaveLength(1);
  });

  it("nothing to change says so and offers no confirm", async () => {
    world({ "POST /api/v1/plugins/greenhouse/plan": { status: "nothing to do", plan: {} } });
    const f = await openNewBed();
    await fillAll(f);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(await within(sheet()).findByText("Nothing to change: it is already as asked.")).toBeInTheDocument();
    expect(within(sheet()).queryByRole("button", { name: "Make these changes" })).toBeNull();
  });

  it("a plan answer with no plan in it is never offered for confirm", async () => {
    for (const odd of [{ status: "planned" }, { status: "planned", plan: "all of it" }, { plan: { a: 1 } }, { status: "error", message: "it broke" }]) {
      world({ "POST /api/v1/plugins/greenhouse/plan": odd });
      const f = await openNewBed();
      await fillAll(f);
      await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
      expect(await within(sheet()).findByRole("alert")).toHaveTextContent(/sent a plan the console cannot read/);
      expect(within(sheet()).queryByRole("button", { name: "Make these changes" })).toBeNull();
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});

describe("refusals", () => {
  it("the tool's problems show by their fields, and one for a field not on the form is still shown", async () => {
    world({ "POST /api/v1/plugins/greenhouse/plan": () => ({ status: 422, body: { error: "Greenhouse: check the bed.", fields: { name: "that bed exists", site: "the east site is full", bench: "no bench free" } } }) });
    const f = await openNewBed();
    await fillAll(f);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(await f.findByText("That bed exists.")).toBeInTheDocument();
    const alert = within(sheet()).getByRole("alert");
    expect(alert).toHaveTextContent("Greenhouse: check the bed.");
    expect(alert).toHaveAttribute("data-tone", "warn");
    expect(within(sheet()).getByText("The east site is full.")).toBeInTheDocument();
    expect(within(sheet()).getByText("No bench free.")).toBeInTheDocument();
    // What the person typed is still there to change.
    expect(f.getByLabelText("Bed name")).toHaveValue("west");
  });

  it("a plan the console refused (too much, not JSON) reads in words, amber", async () => {
    world({ "POST /api/v1/plugins/greenhouse/plan": () => ({ status: 413, body: { error: "That is too much to send at once (at most 1 MB)." } }) });
    const f = await openNewBed();
    await fillAll(f);
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    expect(await within(sheet()).findByRole("alert")).toHaveTextContent("That is too much to send at once");
    expect(within(sheet()).getByRole("alert")).toHaveAttribute("data-tone", "warn");
  });

  it("a form the tool will not give (gone, not answering) says so in words", async () => {
    world({ "/api/v1/plugins/greenhouse/forms/bed": () => ({ status: 502, body: { error: "Greenhouse: it did not answer" } }) });
    openAt("/p/greenhouse/beds");
    await userEvent.click(await screen.findByRole("button", { name: "New bed" }));
    expect(await within(sheet()).findByText(/it did not answer/)).toBeInTheDocument();
  });
});

describe("the confirm", () => {
  async function clearNorth() {
    openAt("/p/greenhouse/beds");
    await userEvent.click(await screen.findByRole("button", { name: /North bed/ }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Clear" }));
  }
  const CLEAR = { status: "planned", plan: { action: "clear", bed: "north" }, summary: "Clear the north bed", confirm_name: "north" };

  it("a removal waits for the exact name, then sends it with the plan", async () => {
    const calls = world({ "POST /api/v1/plugins/greenhouse/plan": CLEAR });
    await clearNorth();
    const box = await within(sheet()).findByLabelText("Type north to confirm");
    const go = within(sheet()).getByRole("button", { name: "Make these changes" });
    expect(go).toBeDisabled();
    await userEvent.type(box, "North");
    expect(go).toBeDisabled();
    await userEvent.clear(box);
    await userEvent.type(box, "north");
    expect(go).toBeEnabled();
    await userEvent.click(go);
    await waitFor(() => expect(applies(calls)).toHaveLength(1));
    expect(applies(calls)[0].body).toEqual({ plan: CLEAR.plan, confirm: "north" });
  });

  it("the tool refusing the typed name shows it under the box, amber, and the card stays to try again", async () => {
    let n = 0;
    const calls = world({ "POST /api/v1/plugins/greenhouse/plan": CLEAR,
      "POST /api/v1/plugins/greenhouse/apply": () => (++n === 1
        ? { status: 422, body: { error: "Greenhouse: type the bed's name to confirm.", fields: { confirm: "type the name" } } }
        : { body: { status: "done" } }) });
    await clearNorth();
    await userEvent.type(await within(sheet()).findByLabelText("Type north to confirm"), "north");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    expect(await within(sheet()).findByText("Type the name.")).toBeInTheDocument();
    expect(within(sheet()).getByRole("alert")).toHaveAttribute("data-tone", "warn");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    expect(await within(sheet()).findByText("Done. Read back after the change: as planned.")).toBeInTheDocument();
    expect(applies(calls)).toHaveLength(2);
  });

  it("an apply that breaks stays red; the typed name is kept", async () => {
    world({ "POST /api/v1/plugins/greenhouse/plan": CLEAR,
      "POST /api/v1/plugins/greenhouse/apply": () => ({ status: 502, body: { error: "Greenhouse: it did not answer" } }) });
    await clearNorth();
    await userEvent.type(await within(sheet()).findByLabelText("Type north to confirm"), "north");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Make these changes" }));
    expect(await within(sheet()).findByRole("alert")).toHaveAttribute("data-tone", "crit");
    expect(within(sheet()).getByLabelText("Type north to confirm")).toHaveValue("north");
  });

  it("a second action starts with an empty name box", async () => {
    world({ "POST /api/v1/plugins/greenhouse/plan": CLEAR });
    await clearNorth();
    await userEvent.type(await within(sheet()).findByLabelText("Type north to confirm"), "nor");
    await userEvent.click(within(sheet()).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    await userEvent.click(await screen.findByRole("button", { name: /North bed/ }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Clear" }));
    expect(await within(sheet()).findByLabelText("Type north to confirm")).toHaveValue("");
  });

  it.each([
    ["plan", { message: "Already resuming, ready in a few minutes", result: { state: "busy" } }, "Already resuming, ready in a few minutes."],
    ["apply", { result: { message: "Already running.", state: "busy" } }, "Already running."],
    ["apply", { message: { state: "busy" } }, "The tool declined this change."],
  ] as const)("shows the %s refusal with the full answer folded away", async (where, fields, words) => {
    const answer = { status: "refused", ...fields };
    world({ [`POST /api/v1/plugins/greenhouse/${where}`]: answer });
    await fillAll(await openNewBed());
    await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
    if (where === "apply") await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
    const card = within(sheet());
    expect((await card.findByRole("alert")).textContent).toBe(words);
    expect(card.queryByText("Refused")).toBeNull();
    expect(card.queryByRole("button", { name: "Make these changes" })).toBeNull();
    const raw = card.getByTestId("problem-details");
    expect(raw).not.toBeVisible();
    await userEvent.click(card.getByText("Details"));
    expect(raw).toBeVisible();
    expect(JSON.parse(raw.textContent!)).toEqual(answer);
  });

  it("the read-back: differs, failed part-way, refused by the cloud, each in words", async () => {
    const cases: [unknown, RegExp][] = [
      [{ status: "differs", result: { read_back: "leeks" } }, /read-back differs from the plan/],
      [{ status: "failed", result: { calls: [{ operation: "Dig", ok: true }, { operation: "Sow", ok: false, error: "Seed tray empty" }] } }, /One step went through before it stopped/],
      [{ status: "failed", result: { calls: [{ operation: "Dig", ok: false, error: "AccessDenied" }] } }, /The cloud refused this change/],
    ];
    for (const [answer, words] of cases) {
      world({ "POST /api/v1/plugins/greenhouse/apply": answer as Answer });
      const f = await openNewBed();
      await fillAll(f);
      await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
      await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
      expect(await within(sheet()).findByText(words)).toBeInTheDocument();
      cleanup();
      vi.unstubAllGlobals();
    }
  });

  it("an apply answer the console cannot read says so instead of going blank", async () => {
    for (const odd of [{}, { result: 1 }, { status: 7 }, "done", null]) {
      world({ "POST /api/v1/plugins/greenhouse/apply": odd as Answer });
      const f = await openNewBed();
      await fillAll(f);
      await userEvent.click(within(sheet()).getByRole("button", { name: "Show the plan" }));
      await userEvent.click(await within(sheet()).findByRole("button", { name: "Make these changes" }));
      expect(await within(sheet()).findByText(/sent an answer the console cannot read/)).toBeInTheDocument();
      cleanup();
      vi.unstubAllGlobals();
    }
  });
});
