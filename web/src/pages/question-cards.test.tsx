import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { RUNNING_POLL } from "@/lib/running";

// A question with cards, and work that shows how it goes (contract section 4). The answers are made up, in the shapes the Redshift
// tool sends for its Pause card and for start, tidy and pause again.

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

const TOOL = { id: "redshift", name: "Amazon Redshift", version: "0.9.0", answering: true, section: { label: "Data" },
  tabs: [{ key: "data", label: "Data", kind: "detail", source: "/v1/pages/data" }], request_types: [], agents: [], now_checks: [] };
const PAGE = { contract: "v1", kind: "detail", title: "Data", status: "Paused", tone: "idle", facts: [{ label: "Size", value: "1 node" }],
  actions: [{ key: "pause", label: "Pause it", form: "/v1/forms/redshift_pause" }, { key: "tidy", label: "Tidy them", form: "/v1/forms/redshift_tidy?what=vacuum" }] };
const SELF = { value: "self", label: "Pause it by itself from now on", suggested: true, with: "minutes", line: "After this long without work. It has been idle for 3 hours, so it also pauses now." };
const NOW = { value: "now", label: "Pause it now", line: "Stops the $0.54 an hour." };
const MINUTES = { key: "minutes", label: "After this long without work", kind: "choice", required: true, default: "60", help: "This computer does the pausing, so it must be on.",
  choices: [{ value: "30", label: "30 minutes" }, { value: "60", label: "1 hour" }, { value: "120", label: "2 hours" }] };
const pick = (choices: unknown[], more = {}) => ({ key: "pick", label: "What to do", kind: "choice", drawn: "cards", required: true, choices, ...more });
const FORM = { kind: "form", title: "Pause orders", state: "idle", can: true, intro: "orders has been running for 3 hours with nobody using it.", line: "all of it in one text",
  fields: [pick([SELF, NOW, { value: "leave", label: "Leave it running", line: "Hidden until tomorrow." }], { default: "self" }), MINUTES],
  submit: { label: "Continue", plan: { type: "redshift", action: "stop" } } };
const no = "Tidewater may not do this yet.";
const LOOK = { ...FORM, can: false, fields: [pick([{ ...SELF, with: undefined, suggested: undefined, disabled: true, line: no }, { ...NOW, disabled: true, line: no }])],
  note: { tone: "attention", title: "Tidewater may only look here.", text: "An admin gives it one more level.", links: [{ key: "level", label: "Change what it may do", go: "level" },
    { key: "aws", label: "Open it in AWS", url: "https://us-east-1.console.aws.amazon.com/redshiftv2/home", new_window: true }, { key: "bad", label: "Elsewhere", url: "javascript:alert(1)" }] } };
const PLAN = { status: "planned", title: "Pause orders", confirm_label: "Turn on and pause now", apply: "/v1/apply", will: ["After 1 hour without work it pauses orders"],
  wont: ["Your data, tables and backups stay"], undo: "To undo this, open this card again.", details: "Rule on this computer: orders, 1 hour", summary: ["only for an older console"], plan: { kind: "pause-card", seal: "s1" } };
const step = (label: string, state: string, text: string) => ({ key: label, label, state, text });
const work = (state: string, running: boolean, note: object, steps: object[], actions: object[] = []) => ({ kind: "detail", title: "Tidy 4 tables", status: "said by the note", tone: "idle", busy: false, state, running,
  note, steps, facts: [{ label: "How it goes", value: "for an older console" }], log: [], actions });
const WORKING = work("working", true, { tone: "idle", title: "Working.", line: "You can close this card." },
  [step("Start orders", "done", "5 min"), step("Tidy 4 tables", "now", "Now, 2 of 4 done"), step("See whether anybody uses it", "wait", "a moment"), step("Pause it again", "wait", "2 min")],
  [{ key: "stop", label: "Stop after this step", plan: { type: "redshift", action: "tidy-stop" } }]);
const STUCK = work("stuck", false, { tone: "broken", title: "The tables are tidy, but orders could not be paused.", line: "It costs $0.54 an hour until it is paused." },
  [step("Start orders", "done", "5 min"), step("Pause it again", "bad", "Did not work")], [{ key: "pause", label: "Try to pause again", form: "/v1/forms/redshift_pause", primary: true }]);
const HELD = { status: "held", message: "Starting orders. You can close this card.", result: { status: "held", message: "starting", calls: [] }, open: "/v1/pages/warehouse/tidy" };

function open(more: Record<string, Answer> = {}) {
  const calls = mockApi({ "/api/v1/plugins": { plugins: [TOOL], waiting: 0, registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/plugins/redshift/pages/data": PAGE,
    "/api/v1/plugins/redshift/forms/redshift_pause": FORM, "/api/v1/plugins/redshift/forms/redshift_tidy": { ...FORM, title: "Tidy 4 tables", fields: [pick([{ ...NOW, value: "pause", label: "Start it, tidy, and pause it again" }], { default: "pause" })] },
    "POST /api/v1/plugins/redshift/plan": PLAN, "POST /api/v1/plugins/redshift/apply": { status: "done", message: "orders pauses by itself from now on.", next: "It was not paused now. Somebody is using it." },
    "/api/v1/plugins/redshift/pages/warehouse/tidy": WORKING, ...more });
  openAt("/p/redshift/data");
  return calls;
}
const card = () => within(screen.getByTestId("sheet"));
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const sent = (calls: ReturnType<typeof open>, end: string) => calls.filter((c) => c.method === "POST" && c.url.endsWith(end)).map((c) => c.body);

describe("a question with cards", () => {
  it("draws each pick as a box, with the waiting time inside its own, and sends both", async () => {
    const calls = open();
    await press("Pause it");
    const self = await card().findByRole("radio", { name: /Pause it by itself/ });
    expect(self).toBeChecked();
    expect(card().getByText("Suggested")).toBeInTheDocument();
    expect(card().getByText(FORM.intro)).toBeInTheDocument();
    expect(card().queryByText(FORM.line)).toBeNull();
    const wait = card().getByRole("combobox", { name: "After this long without work" });
    expect(wait.closest("[data-choice]")).toHaveAttribute("data-choice", "self");
    await userEvent.click(card().getByRole("radio", { name: /Pause it now/ }));
    // Another time picks its box again.
    await userEvent.selectOptions(wait, "120");
    expect(self).toBeChecked();
    await press("Continue");
    await waitFor(() => expect(sent(calls, "/plan")).toEqual([{ type: "redshift", action: "stop", fields: { pick: "self", minutes: "120" } }]));
  });

  it("the second step says what will happen, Back keeps the pick, and the end always shows the next line", async () => {
    const calls = open();
    await press("Pause it");
    await userEvent.click(await card().findByRole("radio", { name: /Pause it now/ }));
    await press("Continue");
    expect(await card().findByRole("region", { name: "What will happen" })).toHaveTextContent(PLAN.will[0]);
    expect(card().getByRole("region", { name: "What will not change" })).toHaveTextContent(PLAN.wont[0]);
    expect(card().getByRole("region", { name: "To undo" })).toHaveTextContent(PLAN.undo);
    expect(card().queryByText("only for an older console")).toBeNull();
    await press("Back");
    expect(await card().findByRole("radio", { name: /Pause it now/ })).toBeChecked();
    expect(card().queryByTestId("draft-back")).toBeNull();
    await press("Continue");
    await press("Turn on and pause now");
    expect(await card().findByText("It was not paused now. Somebody is using it.")).toBeInTheDocument();
    expect(card().getByText("orders pauses by itself from now on.")).toBeInTheDocument();
    expect(sent(calls, "/apply")).toEqual([{ plan: PLAN.plan }]);
  });

  it("a plan the tool only shows has Back beside Close, so another pick can be looked at", async () => {
    const calls = open({ "POST /api/v1/plugins/redshift/plan": { ...PLAN, apply: null } });
    await press("Pause it");
    await userEvent.click(await card().findByRole("radio", { name: /Pause it now/ }));
    await press("Continue");
    expect(await card().findByText("This only shows what would change.")).toBeInTheDocument();
    expect(card().queryByRole("button", { name: "Turn on and pause now" })).toBeNull();
    await press("Back");
    expect(await card().findByRole("radio", { name: /Pause it now/ })).toBeChecked();
    expect(sent(calls, "/apply")).toEqual([]);
  });

  it("the field's own help stands under the boxes, but not when it only says a box's line again", async () => {
    const form = (help: string) => ({ ...FORM, fields: [pick([{ ...SELF, with: undefined }, NOW], { default: "now", help })] });
    open({ "/api/v1/plugins/redshift/forms/redshift_pause": form("A warehouse follows one of them."), "/api/v1/plugins/redshift/forms/redshift_tidy": form(NOW.line) });
    await press("Pause it");
    expect(await card().findByText("A warehouse follows one of them.")).toBeInTheDocument();
    await press("Cancel");
    await press("Tidy them");
    expect(await card().findAllByText(NOW.line)).toHaveLength(1);
  });

  it("look only: nothing can be picked, no Continue, a note with the links the console follows", async () => {
    open({ "/api/v1/plugins/redshift/forms/redshift_pause": LOOK });
    await press("Pause it");
    expect(await card().findByText("Tidewater may only look here.")).toBeInTheDocument();
    for (const r of card().getAllByRole("radio")) { expect(r).toBeDisabled(); expect(r).not.toBeChecked(); }
    expect(card().queryByRole("button", { name: "Continue" })).toBeNull();
    expect(card().getByRole("link", { name: /Open it in AWS/ })).toHaveAttribute("rel", "noopener noreferrer");
    expect(card().queryByText("Elsewhere")).toBeNull();
    // This tool has no steps in the console for another level, so no button that leads nowhere.
    expect(card().queryByRole("button", { name: "Change what it may do" })).toBeNull();
  });

  it("a refusal of the waiting time stands beside it", async () => {
    open({ "POST /api/v1/plugins/redshift/plan": () => ({ status: 422, body: { error: "Check the form.", fields: { minutes: "Pick another time." } } }) });
    await press("Pause it");
    await press("Continue");
    expect(await card().findByRole("combobox", { name: "After this long without work" })).toHaveAccessibleDescription(/Pick another time/);
  });

  it("an older tool's form and plan are drawn as before", async () => {
    open({ "/api/v1/plugins/redshift/forms/redshift_pause": { kind: "form", title: "Pause orders", line: "Pause it?", fields: [{ key: "pick", label: "What to do", kind: "choice", required: true, choices: ["now", "later"], default: "now" }], submit: FORM.submit },
      "POST /api/v1/plugins/redshift/plan": { status: "planned", plan: {}, summary: ["Pause orders"] } });
    await press("Pause it");
    expect(await card().findByText("Pause it?")).toBeInTheDocument();
    expect(card().queryByText("Suggested")).toBeNull();
    await press("Continue");
    expect(await card().findByLabelText("The plan")).toHaveTextContent("Pause orders");
    expect(card().getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  });
});

describe("work that shows how it goes", () => {
  const start = async () => { await press("Tidy them"); await press("Continue"); await press("Turn on and pause now"); };

  it("opens in the card after the yes, moves by itself, and stops being read once it is done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let page: unknown = WORKING;
    const calls = open({ "POST /api/v1/plugins/redshift/apply": HELD, "/api/v1/plugins/redshift/pages/warehouse/tidy": () => ({ body: page }) });
    await start();
    const steps = await card().findByRole("list", { name: "Steps" });
    expect(within(steps).getAllByRole("listitem").map((l) => l.dataset.state)).toEqual(["done", "now", "wait", "wait"]);
    expect(card().queryByText("for an older console")).toBeNull();
    expect(card().queryByText("said by the note")).toBeNull();
    page = STUCK;
    await act(() => vi.advanceTimersByTimeAsync(RUNNING_POLL + 100));
    expect(await card().findByText(/could not be paused/)).toBeInTheDocument();
    const reads = () => calls.filter((c) => c.url.endsWith("/warehouse/tidy")).length, before = reads();
    await act(() => vi.advanceTimersByTimeAsync(RUNNING_POLL * 4));
    expect(reads()).toBe(before);
    await press("Try to pause again");
    expect(await card().findByRole("radio", { name: /Pause it by itself/ })).toBeInTheDocument();
  });

  it("Stop after this step asks first, then the card shows again", async () => {
    let applied = 0;
    const calls = open({ "POST /api/v1/plugins/redshift/apply": () => ({ body: applied++ ? { status: "done", message: "It stops after this step." } : HELD }) });
    await start();
    await press("Stop after this step");
    await press("Turn on and pause now");
    expect(await screen.findByText("It stops after this step.")).toBeInTheDocument();
    expect(await card().findByRole("list", { name: "Steps" })).toBeInTheDocument();
    expect(sent(calls, "/plan")[1]).toEqual({ type: "redshift", action: "tidy-stop" });
  });

  it.each([
    ["with an error", { status: 422, body: { error: "This cannot go ahead yet.", fields: { plan: "no tidy is at work any more. Look at the card again." } } }],
    ["in its answer", { status: 200, body: { status: "refused", message: "no tidy is at work any more. Look at the card again." } }],
  ])("a stop refused %s, as the work ended meanwhile, has a way back to the card", async (_, no) => {
    let asked = 0;
    open({ "POST /api/v1/plugins/redshift/apply": HELD, "POST /api/v1/plugins/redshift/plan": () => (asked++ ? no : { body: PLAN }) });
    await start();
    await press("Stop after this step");
    expect((await card().findAllByText(/Look at the card again/)).length).toBeGreaterThan(0);
    await press("Back");
    expect(await card().findByRole("list", { name: "Steps" })).toBeInTheDocument();
    expect(card().queryByText(/Look at the card again/)).toBeNull();
  });

  it("an address the console does not follow, or a card that cannot be read, leaves no blank card", async () => {
    open({ "POST /api/v1/plugins/redshift/apply": { ...HELD, open: "https://example.com/x" } });
    await start();
    expect(await card().findByText("Started")).toBeInTheDocument();
  });

  it("a card that cannot be read says so", async () => {
    open({ "POST /api/v1/plugins/redshift/apply": HELD, "/api/v1/plugins/redshift/pages/warehouse/tidy": () => ({ status: 502, body: { error: "The tool did not answer." } }) });
    await start();
    expect(await card().findByText(/did not answer/)).toBeInTheDocument();
    expect(card().getAllByRole("button", { name: "Close" }).length).toBeGreaterThan(0);
  });
});
