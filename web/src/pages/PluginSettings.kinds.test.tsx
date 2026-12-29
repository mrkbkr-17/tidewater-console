import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { NOT_SAVED } from "@/lib/lost";
import { ASKS_FIRST_LINE, shown } from "./PluginSettings";

// Settings > a tool, with a stub tool ("Kettle", made up) whose settings use every field kind the contract
// (docs/console-plugins.md section 5, "Settings") allows, and the refusals a save can meet.

afterEach(() => vi.unstubAllGlobals());

const PLUGINS = { plugins: [{ id: "kettle", name: "Kettle (stub)", version: "0.0.1", answering: true, section: { label: "Kettle" },
  tabs: [{ key: "pots", label: "Pots", kind: "list", source: "/v1/pages/pots" }], request_types: [], settings: true }] };
const EMPTY = { "/api/v1/plugins": PLUGINS, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const TEAS = ["Assam", "Ceylon", "Darjeeling", "Earl Grey", "Genmaicha", "Gunpowder", "Hojicha", "Keemun", "Lapsang",
  "Matcha", "Nilgiri", "Oolong", "Sencha"].map((t) => ({ value: t.toLowerCase().replace(" ", "-"), label: t }));
const SECTIONS = [
  { key: "brew", label: "Brew", fields: [
    { key: "greeting", label: "Greeting", kind: "text", placeholder: "Words on the kettle's screen" },
    { key: "cups", label: "Cups", kind: "number", min: 1, max: 12 },
    { key: "tea", label: "Tea", kind: "choice", choices: TEAS },
    { key: "size", label: "Pot size", kind: "choice", default: "m",
      choices: [{ value: "s", label: "Small" }, { value: "m", label: "Medium" }, { value: "l", label: "Large" }] },
    { key: "days", label: "Days", kind: "list", choices: [{ value: "mon", label: "Mon" }, { value: "tue", label: "Tue" }] },
    { key: "guests", label: "Guests", kind: "list" },
    { key: "notes", label: "Notes", kind: "list", help: "Names, one per line." }] },
  { key: "power", label: "Power", line: "How the kettle uses power.", fields: [
    { key: "eco", label: "Eco mode", kind: "toggle", default: true, help: "Boils a little slower." },
    { key: "meter", label: "Cloud meter", kind: "toggle", needs_aws: true }] },
];
const VALUES = { greeting: "Good\nmorning", cups: null, tea: "", size: "m", days: [], guests: "not a list", notes: ["ana"],
  eco: true, meter: false };
const DOC = { plugin: { id: "kettle", name: "Kettle (stub)", label: "Kettle" }, sections: SECTIONS, values: VALUES,
  base: null, waiting: {}, status: [], problem: null, answering: true };
const API = "/api/v1/plugins/kettle/settings";

/** Every fetch the page makes, with what it sent (method, credentials, headers). */
function spyFetch() {
  const inner = globalThis.fetch;
  const seen: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", (url: string, init?: RequestInit) => { seen.push({ url, init }); return inner(url, init); });
  return seen;
}

async function openCard(section: string) {
  await userEvent.click(await screen.findByRole("button", { name: "Edit " + section }));
  return screen.findByTestId("sheet");
}

describe("Settings > a tool: every kind of setting", () => {
  it("shows each kind's value in plain words, the tool's default line and no status card when it sends none", async () => {
    mockApi({ ...EMPTY, [API]: DOC });
    openAt("/settings/tools/kettle");
    expect(await screen.findByText("How Kettle (stub) is set up. Saved to the tool straight away.")).toBeInTheDocument();
    const brew = screen.getByRole("table", { name: "Brew" });
    const row = (label: string) => within(brew).getByText(label).closest("tr")!;
    expect(within(row("Greeting")).getByText(/Good\s+morning/)).toHaveClass("whitespace-pre-wrap");
    expect(within(row("Cups")).getByText("Not set")).toBeInTheDocument();
    expect(within(row("Tea")).getByText("Not set")).toBeInTheDocument();
    expect(within(row("Pot size")).getByText("Medium")).toBeInTheDocument();
    expect(within(row("Pot size")).getByText("Default")).toBeInTheDocument();
    expect(within(row("Days")).getByText("None")).toBeInTheDocument();
    expect(within(row("Guests")).getByText("None")).toBeInTheDocument();
    expect(within(row("Notes")).getByText("ana")).toBeInTheDocument();
    const power = screen.getByRole("table", { name: "Power" });
    expect(within(power).getByText("On")).toBeInTheDocument();
    expect(within(power).getByText("Asks you first")).toBeInTheDocument();
    expect(screen.getByText("How the kettle uses power.")).toBeInTheDocument();
  });

  it("edits every kind in the card and sends that section, typed as the tool takes it, by PUT with the session cookie", async () => {
    const calls = mockApi({ ...EMPTY, [API]: DOC,
      [`PUT ${API}`]: (_u: string, body: { values: Record<string, unknown> }) => ({ body: { ...DOC, values: { ...VALUES, ...body.values }, saved: true } }) });
    const seen = spyFetch();
    openAt("/settings/tools/kettle");
    const card = await openCard("Brew");
    expect(within(card).getByText(/One per line\./)).toBeInTheDocument();
    expect(within(card).queryByText(/Names, one per line\. One per line/)).toBeNull();
    const greeting = within(card).getByLabelText("Greeting");
    expect(greeting).toHaveAttribute("placeholder", "Words on the kettle's screen");
    await userEvent.clear(greeting);
    await userEvent.type(greeting, "  Hello  ");
    await userEvent.type(within(card).getByLabelText("Cups"), "4");
    const tea = within(card).getByRole("combobox", { name: "Tea" });
    await userEvent.click(tea);
    await userEvent.type(tea, "oolo");
    await userEvent.click(within(card).getByRole("option", { name: "Oolong" }));
    await userEvent.click(within(card).getByText("Large"));
    await userEvent.click(within(card).getByLabelText("Tue"));
    await userEvent.type(within(card).getByLabelText("Guests"), "bo{enter}  cy {enter}bo{enter}");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ section: "brew", values: {
      greeting: "Hello", cups: 4, tea: "oolong", size: "l", days: ["tue"], guests: ["bo", "cy"], notes: ["ana"] } });
    const put = seen.find((s) => s.init?.method === "PUT")!;
    expect(put.url).toBe(API);
    expect(put.init!.credentials).toBe("same-origin");
    expect(put.init!.headers).toMatchObject({ "Content-Type": "application/json" });
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Brew" })).getByText("Oolong")).toBeInTheDocument();
  });

  it("checks a number before it goes: empty, not a number, under the least", async () => {
    const calls = mockApi({ ...EMPTY, [API]: DOC });
    openAt("/settings/tools/kettle");
    const card = await openCard("Brew");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/a number/i)).toBeInTheDocument();
    const cups = within(card).getByLabelText("Cups");
    await userEvent.type(cups, "0");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/at least 1/i)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("a number typed with thousands marks or a decimal comma is asked again or read right", async () => {
    const calls = mockApi({ ...EMPTY, [API]: DOC,
      [`PUT ${API}`]: (_u: string, body: { values: Record<string, unknown> }) => ({ body: { ...DOC, values: { ...VALUES, ...body.values }, saved: true } }) });
    openAt("/settings/tools/kettle");
    const card = await openCard("Brew");
    const cups = within(card).getByLabelText("Cups") as HTMLInputElement;
    expect(cups.type).toBe("text");
    expect(cups.inputMode).toBe("decimal");   // never below 1: a phone offers its number pad
    await userEvent.clear(cups);
    await userEvent.type(cups, "1.000");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/Write 1000, or 1 for the decimal/)).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
    await userEvent.clear(cups);
    await userEvent.type(cups, "2,5");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect((calls.find((c) => c.method === "PUT")!.body as { values: Record<string, unknown> }).values.cups).toBe(2.5);
  });

  it("help that fits on two lines is shown whole in the card; longer help keeps more", async () => {
    const short = "One per line: Key = Value. Part of every managed bucket's recipe, so each bucket carries it.";   // over one line, under two
    const long = "Total size and the kettle's check first, then six cards; cards and chips on the other tabs. Off: the older layout. It counts only while the tiles and pop-ups are switched on as well.";
    mockApi({ ...EMPTY, [API]: { ...DOC, sections: [{ key: "brew", label: "Brew", fields: [
      { key: "greeting", label: "Greeting", kind: "text", help: short }, { key: "motto", label: "Motto", kind: "text", help: long }] }],
      values: { greeting: "", motto: "" } } });
    openAt("/settings/tools/kettle");
    const card = await openCard("Brew");
    expect(within(card).getAllByRole("button", { name: "more" })).toHaveLength(1);
    expect(within(card).getByText(short)).toHaveClass("line-clamp-2");   // two lines' room, and it fits: no "more"
    expect(within(card).getByText(long)).toHaveClass("line-clamp-2");
    await userEvent.click(within(card).getByRole("button", { name: "more" }));
    expect(within(card).getByText(long)).not.toHaveClass("line-clamp-2");
    expect(within(card).getByRole("button", { name: "less" })).toBeInTheDocument();
  });

  it("a toggle that changes AWS: the card says it waits for a yes; the tool's own message wins over the console's", async () => {
    mockApi({ ...EMPTY, [API]: DOC,
      [`PUT ${API}`]: () => ({ body: { ...DOC, message: "Kettle keeps it and asks in Needs you." } }) });
    openAt("/settings/tools/kettle");
    const card = await openCard("Power");
    expect(within(card).getByText("Boils a little slower.")).toBeInTheDocument();
    expect(within(card).getByText("Asks you first")).toBeInTheDocument();
    expect(within(card).getByText(ASKS_FIRST_LINE)).toBeInTheDocument();
    expect(ASKS_FIRST_LINE).toBe("Saving here doesn't change AWS yet. The change waits under Needs you. Once you agree to it there, Tidewater still asks before it changes each bucket.");
    expect(within(card).queryByText(/Needs your yes|Changing this changes AWS/)).toBeNull();
    await userEvent.click(within(card).getByLabelText("Cloud meter"));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Kettle keeps it and asks in Needs you.")).toBeInTheDocument();
  });

  it("Cancel closes the card and sends nothing", async () => {
    const calls = mockApi({ ...EMPTY, [API]: DOC });
    openAt("/settings/tools/kettle");
    const card = await openCard("Power");
    await userEvent.click(within(card).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });
});

describe("Settings > a tool: refusals and failures", () => {
  it("409: someone else saved; says so, reads the settings again, and the card stays with what was changed", async () => {
    const calls = mockApi({ ...EMPTY, [API]: { ...DOC, base: "rev-1" },
      [`PUT ${API}`]: () => ({ status: 409, body: { error: "Someone changed these settings since you opened them. Read them again." } }) });
    openAt("/settings/tools/kettle");
    const card = await openCard("Power");
    await userEvent.click(within(card).getByLabelText("Eco mode"));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone changed these settings/)).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ base: "rev-1" });
    await waitFor(() => expect(calls.filter((c) => c.method === "GET" && c.url === API).length).toBe(2));
    expect(await within(screen.getByTestId("sheet")).findByTestId("draft-moved")).toHaveTextContent("press Save again");
    expect(within(screen.getByTestId("sheet")).getByLabelText("Eco mode")).not.toBeChecked();
  });

  it("a toggle's problem shows under it", async () => {
    mockApi({ ...EMPTY, [API]: DOC,
      [`PUT ${API}`]: () => ({ status: 422, body: { error: "Kettle (stub): Not today.", fields: { eco: "eco mode stays on in winter" } } }) });
    openAt("/settings/tools/kettle");
    const card = await openCard("Power");
    await userEvent.click(within(card).getByLabelText("Eco mode"));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText("Eco mode stays on in winter.")).toBeInTheDocument();
    expect(within(card).getByLabelText("Eco mode")).toHaveAccessibleDescription("Eco mode stays on in winter.");
  });

  it("a problem the tool names by a key not on the card is still shown, with the tool's words", async () => {
    mockApi({ ...EMPTY, [API]: DOC,
      [`PUT ${API}`]: () => ({ status: 422, body: { error: "Kettle (stub): Not today.", fields: { boiler: "the boiler is being serviced" } } }) });
    openAt("/settings/tools/kettle");
    const card = await openCard("Power");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent("Kettle (stub): Not today.");
    expect(alert).toHaveTextContent("the boiler is being serviced");
    expect(screen.getByTestId("sheet")).toBeInTheDocument();
  });

  it("a refusal with no fields, and a console that does not answer, are said on the card, which stays open", async () => {
    let answer = { status: 422, body: { error: "No such settings section." } as Record<string, unknown> };
    mockApi({ ...EMPTY, [API]: DOC, [`PUT ${API}`]: () => answer });
    openAt("/settings/tools/kettle");
    const card = await openCard("Power");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("No such settings section.")).toBeInTheDocument();
    answer = { status: 502, body: {} };
    await userEvent.click(within(card).getByLabelText("Eco mode"));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(NOT_SAVED)).toBeInTheDocument();
    expect(screen.getByTestId("sheet")).toBeInTheDocument();
  });

  it("when the console cannot be reached, says so in plain words", async () => {
    mockApi({ ...EMPTY, [API]: DOC });
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      init?.method === "PUT" ? Promise.reject(new TypeError("Failed to fetch")) : inner(url, init));
    openAt("/settings/tools/kettle");
    const card = await openCard("Power");
    await userEvent.click(within(card).getByLabelText("Eco mode"));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(NOT_SAVED)).toBeInTheDocument();
    expect(screen.queryByText("Failed to fetch")).toBeNull();
  });

  it("while saving, Save says Saving and cannot be pressed twice", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const calls = mockApi({ ...EMPTY, [API]: DOC, [`PUT ${API}`]: () => ({ body: DOC }) });
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => { if (init?.method === "PUT") await gate; return inner(url, init); });
    openAt("/settings/tools/kettle");
    const card = await openCard("Power");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    const busy = await within(card).findByRole("button", { name: "Saving…" });
    expect(busy).toBeDisabled();
    release();
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(1);
  });

  it("a settings page that cannot be read says why", async () => {
    mockApi({ ...EMPTY, [API]: () => ({ status: 404, body: { error: "Kettle (stub) has no settings." } }) });
    openAt("/settings/tools/kettle");
    expect(await screen.findByRole("heading", { name: "Not here" })).toBeInTheDocument();
  });

  it("words a value plainly whatever the tool sends", () => {
    expect(shown({ key: "a", label: "A", kind: "toggle" }, undefined)).toBe("Off");
    expect(shown({ key: "a", label: "A", kind: "number" }, 3)).toBe("3");
    expect(shown({ key: "a", label: "A", kind: "number", unit: "%" }, 40)).toBe("40%");
    expect(shown({ key: "a", label: "A", kind: "choice", choices: [{ value: "x", label: "Ex" }] }, "y")).toBe("y");
    expect(shown({ key: "a", label: "A", kind: "text" }, null)).toBe("Not set");
  });
});
