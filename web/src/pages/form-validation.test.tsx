import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, openNeed, type Answer, type Call } from "@/components/blocks/ops-testkit";

// Every form says what is wrong next to the field, keeps what was typed and sends once.
// A made-up tool, Greenhouse; every answer here is made up.

afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

const TOOL = {
  id: "greenhouse", name: "Greenhouse", version: "1.0.0", answering: true, section: { label: "Greenhouse" }, settings: true,
  tabs: [{ key: "beds", label: "Beds", kind: "list", source: "/v1/pages/beds" }, { key: "sow", label: "Sow", kind: "form", source: "/v1/pages/sow" },
    { key: "chat", label: "Chat", kind: "chat", source: "/v1/pages/chat" }],
  request_types: [], agents: [], now_checks: [],
};
const BEDS = { contract: "v1", kind: "list", title: "Beds", empty: "No beds.", rows: [], actions: [{ key: "new", label: "New bed", form: "/v1/forms/bed", primary: true }] };
const FORM = (fields: unknown[]) => ({ contract: "v1", kind: "form", title: "New bed", fields, submit: { label: "Show the plan", plan: { action: "create" } } });
const NAME = { key: "name", label: "Bed name", kind: "text", required: true };
const PLAN = { status: "planned", plan: { action: "create", seal: "s1" }, summary: ["1. Make the bed"] };
const RULES = [{ key: "Owner", rule: "required", values: [], help: "Who is responsible for it" }, { key: "Project", rule: "required", values: [], help: "What it is for" }, { key: "Environment", rule: "required", values: ["dev"], help: "" },
  { key: "Stage", rule: "required", values: [], help: "" }];
const TAGS = { file: "/x/tags.toml", exists: true, rules: RULES, base: "a", problem: null };
const NAMING = { file: "/x/naming.toml", exists: true, base: "a", problem: null, services: [{ service: "s3", label: "S3 bucket", pattern: "{scope}-{code}",
  default: "{scope}-{code}", source: "file", fields: ["code", "scope"], chars: "lowercase letters", max: 63, help: "Needs {code}.", examples: { project: "crm-a7f3", personal: "ana-a7f3" } }] };
const SETTINGS = { plugin: { id: "greenhouse", name: "Greenhouse", label: "Greenhouse" }, line: null, base: "a", waiting: {}, status: [], problem: null, answering: true,
  sections: [{ key: "air", label: "Air", fields: [{ key: "fan", label: "Fan", kind: "toggle", default: false }, { key: "heat", label: "Heat", kind: "number", min: 5, max: 30 },
    { key: "note", label: "Note", kind: "text", max_length: 10 }] }], values: { fan: false, heat: 20, note: "" } };
const API = "/api/v1/plugins/greenhouse";

function world(extra: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/pages/beds`]: BEDS, [`${API}/forms/bed`]: FORM([NAME]), [`${API}/pages/sow`]: FORM([NAME]), [`${API}/settings`]: SETTINGS,
    [`POST ${API}/plan`]: PLAN, [`POST ${API}/apply`]: { status: "done" },
    "/api/v1/settings/tags": TAGS, "/api/v1/settings/naming": NAMING, ...extra,
  });
}
const no = (fields: Record<string, string>, status = 422) => () => ({ status, body: { error: "Something needs a change.", fields } });
const sent = (calls: Call[], end = "") => calls.filter((c) => c.method !== "GET" && c.url.endsWith(end));
/** Two presses before the page has drawn anything in between. */
const twice = (b: HTMLElement) => act(async () => { b.click(); b.click(); });
const sheet = () => within(screen.getByTestId("sheet"));
const press = (name: string) => userEvent.click(sheet().getByRole("button", { name }));
async function opened(path: string, button: string | RegExp) {
  openAt(path);
  await userEvent.click(await screen.findByRole("button", { name: button }));
  await screen.findByTestId("sheet");
}
async function newBed(fields: unknown[], extra: Record<string, Answer> = {}) {
  const calls = world({ [`${API}/forms/bed`]: FORM(fields), ...extra });
  await opened("/p/greenhouse/beds", "New bed");
  await screen.findByRole("form", { name: "New bed" });
  return calls;
}

describe("a tool's form", () => {
  const TWO = [NAME, { key: "size", label: "Size", kind: "number", required: true }];

  it("puts the keyboard on the first field that is wrong, and its reason goes once it is changed", async () => {
    const calls = await newBed(TWO);
    await press("Show the plan");
    const [name, size] = [sheet().getByLabelText("Bed name"), sheet().getByLabelText("Size")];
    await waitFor(() => expect(name).toHaveFocus());
    expect(name).toHaveAccessibleDescription("Fill this in.");
    await userEvent.type(name, "w");
    expect(name).not.toHaveAttribute("aria-invalid");
    expect(size).toHaveAccessibleDescription("Fill this in.");
    await userEvent.type(size, "12x");
    await press("Show the plan");
    await waitFor(() => expect(size).toHaveFocus());
    expect(size).toHaveValue("12x");
    expect(sent(calls)).toHaveLength(0);
  });

  it("a refusal is brought into sight and a line beside the button says so, until it is dealt with", async () => {
    const seen: Element[] = [];
    Element.prototype.scrollIntoView = function (this: Element) { seen.push(this); };
    try {
      await newBed([...TWO, { key: "kind", label: "Kind", kind: "choice", required: true, default: "raised", choices: ["raised", "flat"] }],
        { [`POST ${API}/plan`]: no({ kind: "flat only here" }) });
      const line = sheet().getByTestId("needs-look");
      expect(line).toHaveAttribute("role", "status");
      expect(line).toBeEmptyDOMElement();
      await press("Show the plan");
      expect(line).toHaveTextContent("Something above needs a look.");
      await waitFor(() => expect(seen).toContain(sheet().getByLabelText("Bed name").parentElement));
      await userEvent.type(sheet().getByLabelText("Bed name"), "west");
      expect(line).not.toBeEmptyDOMElement();   // the size is still missing
      await userEvent.type(sheet().getByLabelText("Size"), "4");
      expect(line).toBeEmptyDOMElement();
      await press("Show the plan");
      // Buttons to pick from: the whole field, not its hidden radio button.
      const picked = sheet().getByRole("radio", { name: "raised" });
      await waitFor(() => expect(picked).toHaveFocus());
      expect(seen.at(-1)).toBe(sheet().getByRole("radiogroup", { name: "Kind" }).parentElement);
      expect(line).toHaveTextContent("Something above needs a look.");
      await userEvent.click(sheet().getByRole("radio", { name: "flat" }));
      expect(line).toBeEmptyDOMElement();
    } finally { delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView; }
  });

  it("a tool's settings card says it too, also for a problem on no setting of the card", async () => {
    world({ [`PUT ${API}/settings`]: no({ roof: "open it first" }) });
    await opened("/settings/tools/greenhouse", "Edit Air");
    await press("Save");
    await waitFor(() => expect(document.getElementById("settings-refusal")).toHaveFocus());
    expect(document.activeElement).toHaveTextContent("open it first");
    expect(sheet().getByTestId("needs-look")).toHaveTextContent("Something above needs a look.");
  });

  it("a tool's settings card says each reason once and never a field's inner key", async () => {
    world({ [`PUT ${API}/settings`]: () => ({ status: 422, body: { error: "Greenhouse: fan: too fast; roof: open it first", fields: { fan: "too fast", roof: "open it first" } } }) });
    await opened("/settings/tools/greenhouse", "Edit Air");
    await press("Save");
    await waitFor(() => expect(sheet().getByRole("checkbox", { name: "Fan" })).toHaveAccessibleDescription("Too fast."));
    expect(document.getElementById("settings-refusal")!.textContent).toBe("Greenhouse: open it first");
    expect(sheet().getAllByText(/too fast/i)).toHaveLength(1);
    expect(sheet().queryByText(/(fan|roof):/)).toBeNull();
  });

  it("a settings save refused after its page was left says the reason in a toast, without the inner key", async () => {
    let answer = () => {};
    world();
    await opened("/settings/tools/greenhouse", "Edit Air");
    const mocked = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (init?.method === "PUT" ? new Promise<Response>((ok) => {
      answer = () => ok(new Response(JSON.stringify({ error: "Greenhouse: fan: too fast", fields: { fan: "too fast" } }), { status: 422, headers: { "Content-Type": "application/json" } }));
    }) : mocked(url, init)));
    await press("Save");
    act(() => { window.history.pushState({}, "", "/app/settings/tags"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    await act(async () => { answer(); });
    expect(await screen.findByText("Greenhouse: too fast")).toBeInTheDocument();
    expect(screen.queryByText(/fan:/)).toBeNull();
  });

  it("a refusal that names no field, or none on the form, has the keyboard at the top message", async () => {
    let answer = no({});
    await newBed([NAME], { [`POST ${API}/plan`]: () => answer() });
    await userEvent.type(sheet().getByLabelText("Bed name"), "west");
    for (const fields of [{}, { soil: "too wet" }] as Record<string, string>[]) {
      answer = no(fields);
      await press("Show the plan");
      await waitFor(() => expect(document.getElementById("form-refusal")).toHaveFocus());
      expect(document.activeElement).toHaveTextContent("Something needs a change.");
      expect(sheet().getByTestId("needs-look")).toHaveTextContent("Something above needs a look.");
    }
  });

  it("a reason the tool also sends as its message, with the field's inner key, is said once: by the field", async () => {
    await newBed(TWO, { [`POST ${API}/plan`]: () => ({ status: 422, body: { error: "Greenhouse: size: at most 40", fields: { size: "at most 40" } } }) });
    await userEvent.type(sheet().getByLabelText("Bed name"), "west");
    await userEvent.type(sheet().getByLabelText("Size"), "400");
    await press("Show the plan");
    await waitFor(() => expect(sheet().getByLabelText("Size")).toHaveAccessibleDescription("At most 40."));
    expect(document.getElementById("form-refusal")).toHaveTextContent("Greenhouse: This cannot go ahead yet: one thing needs changing first.");
    expect(sheet().getAllByText(/at most 40/i)).toHaveLength(1);
    expect(sheet().queryByText(/size:/)).toBeNull();
  });

  it("the tool's reason stands by its field with all that was typed, until that field is changed", async () => {
    await newBed(TWO, { [`POST ${API}/plan`]: no({ size: "at most 40" }) });
    await userEvent.type(sheet().getByLabelText("Bed name"), "west");
    await userEvent.type(sheet().getByLabelText("Size"), "400");
    await press("Show the plan");
    const size = sheet().getByLabelText("Size");
    await waitFor(() => expect(size).toHaveAccessibleDescription("At most 40."));
    await waitFor(() => expect(size).toHaveFocus());
    expect(size).toHaveValue("400");
    expect(sheet().getByLabelText("Bed name")).toHaveValue("west");
    await userEvent.type(size, "{Backspace}");
    expect(sheet().queryByText("At most 40.")).toBeNull();
    await press("Show the plan");   // refused again for the same reason: said again
    await waitFor(() => expect(size).toHaveAccessibleDescription("At most 40."));
  });

  it("someone who types on in another box meanwhile is left there", async () => {
    let answer = () => {};
    await newBed(TWO);
    const mocked = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (url.endsWith("/plan") ? new Promise<Response>((ok) => {
      answer = () => ok(new Response(JSON.stringify({ error: "No.", fields: { size: "at most 40" } }), { status: 422, headers: { "Content-Type": "application/json" } }));
    }) : mocked(url, init)));
    await userEvent.type(sheet().getByLabelText("Bed name"), "west");
    await userEvent.type(sheet().getByLabelText("Size"), "400");
    await press("Show the plan");
    await userEvent.type(sheet().getByLabelText("Bed name"), "2");
    answer();
    await sheet().findByText("At most 40.");
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(sheet().getByLabelText("Bed name")).toHaveFocus();
  });

  it("a box to tick, buttons to pick from, several picks and a list to search all say their reason and take the keyboard", async () => {
    const pick = (n: number) => Array.from({ length: n }, (_, i) => ({ value: `v${i}`, label: `Pick ${i}` }));
    await newBed([
      { key: "wet", label: "Water it", kind: "check" }, { key: "soil", label: "Soil", kind: "choice", choices: pick(3), default: "v1" },
      { key: "crops", label: "Crops", kind: "choices", choices: pick(2) }, { key: "who", label: "Who", kind: "choice", search: true, choices: pick(9), default: "v2" },
    ], { [`POST ${API}/plan`]: (() => { const say = ["wet", "soil", "crops", "who"]; let n = 0; return () => no({ [say[n]]: `no to ${say[n++]}` })(); })() });
    await press("Show the plan");
    const wet = sheet().getByRole("checkbox", { name: "Water it" });
    await waitFor(() => expect(wet).toHaveFocus());
    expect(wet).toHaveAccessibleDescription("No to wet.");
    await press("Show the plan");
    await waitFor(() => expect(sheet().getByRole("radio", { name: "Pick 1" })).toHaveFocus());
    expect(sheet().getByRole("radiogroup", { name: "Soil" })).toHaveAccessibleDescription("No to soil.");
    await press("Show the plan");
    await waitFor(() => expect(sheet().getByRole("checkbox", { name: "Pick 0" })).toHaveFocus());
    await press("Show the plan");
    const who = sheet().getByRole("combobox", { name: /^Who/ });
    await waitFor(() => expect(who).toHaveFocus());
    expect(who).toHaveAttribute("aria-invalid", "true");
    expect(who).toHaveAttribute("aria-expanded", "false");   // open, it would cover the reason
    await userEvent.click(who);
    expect(who).toHaveAttribute("aria-expanded", "true");
  });

  it("a value with no key beside it is asked about here, and nothing is sent", async () => {
    const calls = await newBed([{ key: "tags", label: "Tags", kind: "list", pairs: true, rows: [] }]);
    await userEvent.click(sheet().getByRole("button", { name: "Add tag" }));
    await userEvent.type(sheet().getByRole("textbox", { name: "Value 1 (row 1)" }), "north");
    await press("Show the plan");
    expect(sheet().getByText("Fill in the key beside “north”.")).toBeInTheDocument();
    await waitFor(() => expect(sheet().getByRole("textbox", { name: "Key 1" })).toHaveFocus());
    expect(sent(calls)).toHaveLength(0);
    await userEvent.type(sheet().getByRole("textbox", { name: "Key 1" }), "side");
    await press("Show the plan");
    await waitFor(() => expect(sent(calls)[0]?.body).toEqual({ action: "create", fields: { tags: [{ key: "side", value: "north" }] } }));
  });

  it("a name's box and a folded field opened by a reason stay open while they are put right", async () => {
    await newBed([{ key: "name", label: "Bed name", kind: "text", suggest: "{side}-bed" }, { key: "side", label: "Side", kind: "text", default: "north" },
      { key: "note", label: "Note", kind: "text", more: true }], { [`POST ${API}/plan`]: no({ name: "taken", note: "too odd" }) });
    await press("Show the plan");
    const name = await sheet().findByRole("textbox", { name: /^Bed name/ });
    await waitFor(() => expect(name).toHaveFocus());
    await userEvent.type(name, "-2");
    expect(sheet().getByRole("textbox", { name: /^Bed name/ })).toHaveValue("north-bed-2");
    await userEvent.type(sheet().getByRole("textbox", { name: /^Note/ }), "ok");
    expect(sheet().getByRole("textbox", { name: /^Note/ })).toHaveValue("ok");
  });

  it("two quick presses ask for one plan and make one change", async () => {
    const calls = await newBed([NAME]);
    await userEvent.type(sheet().getByLabelText("Bed name"), "west");
    await twice(sheet().getByRole("button", { name: "Show the plan" }));
    await twice(await sheet().findByRole("button", { name: "Make these changes" }));
    await screen.findByText("Done. Read back after the change: as planned.");
    expect(sent(calls, "/plan")).toHaveLength(1);
    expect(sent(calls, "/apply")).toHaveLength(1);
  });

  it("the same on a form that is a page: one plan, and the reason beside the field with the keyboard on it", async () => {
    const calls = world({ [`POST ${API}/plan`]: no({ name: "one word" }) });
    openAt("/p/greenhouse/sow");
    const name = await screen.findByLabelText("Bed name");
    await userEvent.type(name, "west side");
    await twice(screen.getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(screen.getByLabelText("Bed name")).toHaveAccessibleDescription("One word."));
    await waitFor(() => expect(screen.getByLabelText("Bed name")).toHaveFocus());
    expect(screen.getByLabelText("Bed name")).toHaveValue("west side");
    expect(sent(calls)).toHaveLength(1);
  });

  it("a form that is a page says each reason once too, by its field or in the list, and never the inner key", async () => {
    world({ [`POST ${API}/plan`]: () => ({ status: 422, body: { error: "Greenhouse: name: one word; soil: too wet", fields: { name: "one word", soil: "too wet" } } }) });
    openAt("/p/greenhouse/sow");
    await userEvent.type(await screen.findByLabelText("Bed name"), "west side");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    await waitFor(() => expect(screen.getByLabelText("Bed name")).toHaveAccessibleDescription("One word."));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(screen.getAllByText(/one word/i)).toHaveLength(1);
    expect(screen.getByRole("list", { name: "Also to change" })).toHaveTextContent(/^Too wet\.$/);
    expect(screen.queryByText(/(name|soil):/)).toBeNull();
  });
});

describe("Settings", () => {
  it("Tags: a rule with no key is asked about at once, and nothing is sent", async () => {
    const calls = world();
    await opened("/settings/tags", "Add a tag");
    await userEvent.type(sheet().getByLabelText(/^What it is for/), "Kept");
    await press("Save");
    const key = sheet().getByLabelText(/^Name/);
    await waitFor(() => expect(key).toHaveFocus());
    expect(key).toHaveAccessibleDescription("Enter a name for the tag, like cost-center.");
    expect(sheet().getByLabelText(/^What it is for/)).toHaveValue("Kept");
    expect(sent(calls)).toHaveLength(0);
    await userEvent.type(key, "T");
    expect(key).toHaveAttribute("aria-invalid", "false");
  });

  it("Tags: each reason stands by its own field, read out with it; one goes when its field is changed, the rest stay", async () => {
    world({ "PUT /api/v1/settings/tags": no({ "rules.3.values": "A value is at most 256 characters.", "rules.3.help": "Help is one line of at most 200 characters.", "rules.3.rule": "Pick required or suggested." }) });
    await opened("/settings/tags", "Edit Stage");
    await press("Save");
    const values = sheet().getByLabelText(/^Values/, { selector: "input" });
    await waitFor(() => expect(values).toHaveAccessibleDescription("A value is at most 256 characters."));
    expect(sheet().getByLabelText(/^What it is for/)).toHaveAccessibleDescription("Help is one line of at most 200 characters.");
    expect(sheet().getByRole("radiogroup", { name: "On the form" })).toHaveAccessibleDescription("Pick required or suggested.");
    await waitFor(() => expect(sheet().getByRole("radio", { name: /Required/ })).toHaveFocus());
    await userEvent.type(values, "a");
    expect(values).toHaveAccessibleDescription("To add several, put a comma between them.");
    expect(sheet().getByLabelText(/^What it is for/)).toHaveAttribute("aria-invalid", "true");
  });

  it("two quick presses save once: a tag rule, its removal, a naming pattern", async () => {
    const calls = world({ "PUT /api/v1/settings/tags": TAGS, "PUT /api/v1/settings/naming": NAMING });
    await opened("/settings/tags", "Edit Stage");
    await twice(sheet().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(sent(calls)).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Edit Stage" }));
    await press("Remove from the list");
    await screen.findByRole("dialog", { name: "Remove Stage from the list?" });
    await twice(sheet().getByRole("button", { name: "Remove Stage from the list" }));
    await screen.findByText("Stage is off the list. Nothing in AWS changed.");
    expect(sent(calls)).toHaveLength(2);
    await userEvent.click(screen.getAllByRole("link", { name: /Naming/ })[0]);
    await userEvent.click(await screen.findByRole("button", { name: "Edit S3 bucket" }));
    await twice(sheet().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(sent(calls, "/naming")).toHaveLength(1);
  });

  it("Naming: the reason is by the pattern with the keyboard on it, and goes when a part is added", async () => {
    world({ "PUT /api/v1/settings/naming": no({ "patterns.s3": "A pattern needs {code}, so names stay apart." }) });
    await opened("/settings/naming", "Edit S3 bucket");
    const box = sheet().getByLabelText("Pattern");
    await userEvent.clear(box);
    await userEvent.type(box, "{{scope}");
    await press("Save");
    await waitFor(() => expect(box).toHaveAccessibleDescription("A pattern needs {code}, so names stay apart."));
    await waitFor(() => expect(box).toHaveFocus());
    expect(box).toHaveValue("{scope}");
    await press("{code}");
    expect(box).toHaveAttribute("aria-invalid", "false");
    expect(box).toHaveValue("{scope}-{code}");
  });

  it("a tool's settings: reasons by the fields, the first one gets the keyboard, and two quick presses save once", async () => {
    let refuse = true;
    const calls = world({ [`PUT ${API}/settings`]: () => (refuse ? no({ fan: "the fan stays on in summer", note: "at most 10 characters" })() : { body: SETTINGS }) });
    await opened("/settings/tools/greenhouse", "Edit Air");
    const heat = sheet().getByLabelText("Heat");
    await userEvent.clear(heat);
    await userEvent.type(heat, "99");
    await press("Save");
    await waitFor(() => expect(heat).toHaveFocus());
    expect(heat).toHaveAccessibleDescription("At most 30.");
    expect(sent(calls)).toHaveLength(0);
    await userEvent.clear(heat);
    await userEvent.type(heat, "9");
    await userEvent.type(sheet().getByLabelText("Note"), "far too long a note");
    await press("Save");
    const fan = sheet().getByRole("checkbox", { name: "Fan" });
    await waitFor(() => expect(fan).toHaveFocus());
    expect(fan).toHaveAccessibleDescription("The fan stays on in summer.");
    expect(sheet().getByLabelText("Note")).toHaveValue("far too long a note");
    await userEvent.click(fan);
    expect(sheet().queryByText("The fan stays on in summer.")).toBeNull();
    refuse = false;
    await twice(sheet().getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(sent(calls)).toHaveLength(2);
  });
});

describe("answers and messages", () => {
  const NEED = { plugin: "greenhouse", plugin_name: "Greenhouse", id: "n1", title: "Which seeds?", why: "The packet is empty.", own_words: true,
    choices: [{ key: "a", label: "Leeks", what: "Leeks go in.", suggested: true }, { key: "b", label: "Kale", what: "Kale goes in." }] };

  it("Needs you: a refused answer in own words says why under the box, keeps the words, and is sent once", async () => {
    const calls = world({ "/api/v1/plugins/needs": { items: [NEED], total: 1, not_answering: [] }, [`POST ${API}/needs/n1/answer`]: no({ own_words: "Name one seed." }) });
    openAt("/");
    await openNeed("Which seeds?");
    const own = await screen.findByRole("textbox", { name: "Or in your own words" });
    await userEvent.type(own, "both");
    await twice(screen.getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(own).toHaveAccessibleDescription("Name one seed."));
    expect(own).toHaveValue("both");
    expect(sent(calls)).toHaveLength(1);
    await userEvent.type(own, "!");
    expect(screen.queryByText("Name one seed.")).toBeNull();
  });

  it("chat: one message for two quick presses, and a full box says so", async () => {
    const calls = world({ [`${API}/pages/chat`]: { contract: "v1", kind: "chat", title: "Chat", send: "/v1/pages/chat/send", lines: [], updates: [], status: "",
      cards: [{ id: "c1", kind: "question", title: "Seeds", text: "Which seeds?", choices: [], words: true }] }, [`POST ${API}/chat/chat`]: { v: 1 } });
    openAt("/p/greenhouse/chat");
    const words = await screen.findByRole("textbox", { name: "Your own words for: Which seeds?" });
    await userEvent.click(words);
    await userEvent.paste("x".repeat(299));
    expect(screen.queryByText(/That is all that fits here/)).toBeNull();
    await userEvent.type(words, "yz");
    expect(words).toHaveValue("x".repeat(299) + "y");
    expect(screen.getByText("That is all that fits here (300 characters).")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("textbox", { name: "Message to Greenhouse" }), "Hello");
    await twice(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Message to Greenhouse" })).toHaveValue(""));
    expect(sent(calls)).toHaveLength(1);
  });
});
