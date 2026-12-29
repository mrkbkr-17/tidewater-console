import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { against, readBudget, readEarly, readItself, readWarns } from "@/lib/costs-budget";
import { costsHome } from "@/lib/costs-home";
import { COSTS_TOOL, costsAnswer, type State } from "@/test/costs-answer";
import { budgetPages, itselfPage, type EarlyState, type ItselfState } from "@/test/costs-budget-answer";

// "Monthly budget" with its early warning, and "Reading by itself" with the new yes, against a made-up newer Costs tool.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const API = "/api/v1/plugins/ledger", PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`;
function api({ early, itself, state = "overview", tool = {}, extra = {} }: { early?: EarlyState; itself?: ItselfState; state?: State; tool?: { setup_page?: boolean }; extra?: Record<string, Answer> }): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [{ ...COSTS_TOOL, ...tool }], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    ...Object.fromEntries(["overview", "idle", "settings", "change", "where"].map((a) => [`${API}/pages/${a}`, costsAnswer(a, state)])),
    ...(early ? Object.fromEntries(Object.entries(budgetPages(early, state)).map(([k, v]) => [`${API}/pages/${k}`, v])) : {}),
    ...(itself ? { [`${API}/pages/by-itself`]: itselfPage(itself) } : {}),
    [PLAN]: (_url: string, body: unknown) => ({ body: { status: "ready", plan: body } }), [APPLY]: { status: "done", message: "Saved.", new_yes: null }, ...extra });
}
const sent = (calls: Call[], end = "/apply") => calls.filter((c) => c.method === "POST" && c.url.endsWith(end)).map((c) => c.body);
const open = () => openAt("/p/ledger/costs-overview");
const card = async (name: string) => within(await screen.findByRole("dialog", { name }));
const press = async (name: string | RegExp, at: { getByRole: typeof screen.getByRole } = screen) => userEvent.click(at.getByRole("button", { name }));

describe("the early warning on Overview", () => {
  it("likely over: the tool's words, what to do, and Got it", async () => {
    const calls = api({ early: "likely", extra: { [APPLY]: { status: "done", message: "Hidden until next month. The first box still shows it." } } }); open();
    const box = await screen.findByTestId("costs-early");
    expect(box).toHaveTextContent("This month will likely go over your budgetAWS's guess is $668, $68 more than your $600. At this pace you pass it around Dec 29.");
    expect(screen.getByRole("button", { name: /^Likely this month/ })).toHaveTextContent("$668 of your $600 budget$68 over. AWS’s own guess for all of December.See the budget");
    await press("See what changed", within(box));
    await userEvent.keyboard("{Escape}");
    await press("Got it", within(box));
    expect(await screen.findByText("Hidden until next month. The first box still shows it.")).toBeInTheDocument();
    expect(sent(calls)).toEqual([{ plan: { action: "seen", id: "budget-2026-12-likely-9d" } }]);
  });
  it("under the budget: no box; who only looks gets no Got it and no field", async () => {
    api({ early: "ok" }); const page = open();
    expect(await screen.findByRole("button", { name: /^Likely this month/ })).toHaveTextContent("$668 of your $700 budget$32 under. AWS’s own guess");
    expect(screen.queryByTestId("costs-early")).toBeNull();
    page.unmount();
    api({ early: "likely", state: "reader" }); open();
    const box = await screen.findByTestId("costs-early");
    expect(within(box).queryByRole("button", { name: "Got it" })).toBeNull();
    await press("See the budget", within(box));
    const at = await card("Monthly budget");
    expect(at.queryByRole("textbox")).toBeNull();
    expect(at.queryByRole("button", { name: "Save" })).toBeNull();
  });
  it("old numbers: no guess is shown, and why no warning can come", async () => {
    api({ early: "old", itself: "wrong", tool: { setup_page: true } }); const page = open();
    expect(await screen.findByTestId("costs-itself")).toHaveTextContent("An admin can fix it under AWS connection. No early warning can come until this is fixed.Open AWS connection");
    expect(screen.getByRole("link", { name: "Open AWS connection" })).toHaveAttribute("href", "/app/settings/tools/ledger#aws-connection");
    expect(screen.queryByText(/AWS said no/)).toBeNull();
    expect(screen.getByRole("button", { name: /^Likely this month/ })).toHaveTextContent("? of your $600 budgetNot known while the numbers are old.");
    await press(/^Likely this month/);
    const at = await card("Monthly budget");
    expect(await at.findByText(/the guess is old, so it is not shown/)).toBeInTheDocument();
    expect(at.queryByTestId("budget-guess")).toBeNull();
    page.unmount();
    api({ early: "old" }); open();   // a tool with no page on reading by itself: its own sentence, and the same why
    expect(await screen.findByText(/has to allow it\. No early warning can come until this is fixed\./)).toBeInTheDocument();
  });
  it("made-up data has no AWS connection page: the box says what is wrong, with no button to a page that is not there", async () => {
    api({ early: "old", itself: "wrong" }); open();
    expect(await screen.findByTestId("costs-itself")).toHaveTextContent(/^AWS did not accept this computer.*No early warning can come until this is fixed\.$/);
    expect(screen.queryByRole("link", { name: "Open AWS connection" })).toBeNull();
  });
});

describe("the card Monthly budget", () => {
  it("no budget yet: a first one is typed, the line follows, and only what changed is sent", async () => {
    const calls = api({ early: "none" }); open();
    expect(await screen.findByRole("button", { name: /^Likely this month/ })).toHaveTextContent("There is no budget to compare it with.Set a budget");
    await press(/^Likely this month/);
    const at = await card("Monthly budget"), field = at.getByLabelText("Your budget for a month, in dollars");
    expect(await at.findByText("No budget yet.")).toBeInTheDocument();
    expect(at.queryByTestId("budget-cross")).toBeNull();
    await userEvent.type(field, "600");
    expect(at.getByText("Likely passed around Dec 29.")).toBeInTheDocument();
    expect(at.getByTestId("budget-cross")).toBeInTheDocument();
    await userEvent.click(at.getByLabelText(/When 80% of it is spent/));
    await press("Save", at);
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(sent(calls)).toEqual([{ plan: { action: "settings", values: { budget: "600", early_warning: ["likely", "spent"] } } }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("how it adds up; words that are no number send nothing; empty is none; a no from the tool stays in the card", async () => {
    const calls = api({ early: "likely", extra: { [PLAN]: () => ({ status: 422, body: { error: "Costs: it could not use what was sent", fields: { budget: "too much" } } }) } }); open();
    await userEvent.click(await screen.findByRole("button", { name: "See the budget" }));
    const at = await card("Monthly budget"), field = at.getByLabelText("Your budget for a month, in dollars");
    expect(await at.findByText("Likely for December")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toHaveTextContent("Dec 23AWS has not counted this day yet, so it is in neither number.—");
    await userEvent.clear(field);
    await userEvent.type(field, "lots");
    await press("Save", at);
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(sent(calls, "/plan")).toEqual([]);
    await userEvent.clear(field);
    await press("Save", at);
    expect(await at.findAllByText("too much")).not.toHaveLength(0);
    expect(sent(calls, "/plan")).toEqual([{ action: "settings", values: { budget: null } }]);
  });
  it("Settings has no second field for it: it points to the card", async () => {
    api({ early: "likely" }); open();
    await screen.findByTestId("costs-early");
    await press("Settings");
    const at = await card("Ledger settings");
    expect(at.getByText("$600, with an early warning")).toBeInTheDocument();
    expect(at.queryByLabelText("Monthly budget")).toBeNull();
    await press("Change the monthly budget", at);
    expect(await screen.findByRole("dialog", { name: "Monthly budget" })).toBeInTheDocument();
  });
});

describe("reading by itself", () => {
  it("every morning: the line, and how much is paid", async () => {
    api({ itself: "on" }); open();
    expect(await screen.findByTestId("costs-paid")).toHaveTextContent("Paid to AWS for reading, this month$0.07 of $3.005 cents each morning. At $3.00 it stops until next month.");
    expect(screen.getByText("Last read by itself Dec 24 11:10 UTC. Next reading: Dec 25 06:00 UTC.")).toBeInTheDocument();
    expect(screen.queryByTestId("costs-itself")).toBeNull();
  });
  it("a raised limit: both amounts, and the yes sends the plan with the amount in it", async () => {
    const calls = api({ itself: "new_yes", state: "raised", extra: { [APPLY]: { status: "done", message: "Saved. Next reading: Dec 25 06:00 UTC." } } }); open();
    expect(await screen.findByTestId("costs-itself")).toHaveTextContent("The higher limit needs your yesYou raised the limit to $5.00 a month.");
    await press("See the new amount");
    const at = await card("Read the costs by itself?");
    expect(screen.getByRole("dialog")).toHaveTextContent("$3.00at most until now$5.00at most from now on$0.07paid so far in December");
    expect(at.getByLabelText(/Every morning \(suggested\)/)).toBeChecked();
    await userEvent.click(at.getByLabelText(/Once a week/));
    await press("Yes, at most $5.00", at);
    expect(await screen.findByText("Saved. Next reading: Dec 25 06:00 UTC.")).toBeInTheDocument();
    expect(sent(calls)).toEqual([{ plan: { action: "daily", read: "week", most: "5.00" } }]);
  });
  it("raising the limit in Settings opens the card; Not now sends nothing more", async () => {
    let raised = false;
    const calls = api({ itself: "on", extra: { [`${API}/pages/by-itself`]: () => ({ body: itselfPage(raised ? "new_yes" : "on") }),
      [APPLY]: () => { raised = true; return { body: { status: "done", message: "Saved. Until you say yes to $5.00.", new_yes: { read: "day", from: "3.00", to: "5.00", words: "" } } }; } } }); open();
    await screen.findByTestId("costs-paid");
    await press("Settings");
    const settings = await card("Ledger settings"), limit = settings.getByLabelText("Most to pay AWS for reading, a month");
    expect(screen.getByRole("dialog")).toHaveTextContent("If you raise it, you are asked for a new yes.");
    await userEvent.clear(limit);
    await userEvent.type(limit, "5");
    await press("Save", settings);
    const at = await card("Read the costs by itself?");
    expect(at.getByText("Not now changes nothing: it goes on as before and stops at $3.00.")).toBeInTheDocument();
    await press("Not now", at);
    expect(sent(calls)).toHaveLength(1);
  });
  it("the limit changed meanwhile: said in the card, and the amounts are read again", async () => {
    const why = "The monthly limit was changed after this card was opened. Open it again to see the amount.";
    const calls = api({ itself: "new_yes", extra: { [PLAN]: () => ({ status: 422, body: { error: "Costs: no", fields: { limit: why } } }) } }); open();
    await userEvent.click(await screen.findByRole("button", { name: "See the new amount" }));
    const at = await card("Read the costs by itself?"), asked = () => calls.filter((c) => c.url.endsWith("/by-itself")).length, before = asked();
    await press("Yes, at most $5.00", at);
    expect(await at.findByText(why)).toBeInTheDocument();
    await waitFor(() => expect(asked()).toBe(before + 1));
    expect(sent(calls)).toEqual([]);
  });
  it("no yes yet, and stopped: one box each, with the way on", async () => {
    api({ itself: "needs_yes", state: "no-yes" }); const page = open();
    expect(await screen.findByTestId("costs-itself")).toHaveTextContent("Costs are not read by themselves yet");
    expect(screen.queryByTestId("costs-ask")).toBeNull();
    expect(screen.queryByTestId("costs-paid")).toBeNull();
    page.unmount();
    api({ itself: "stopped", state: "limit" }); open();
    expect(await screen.findByTestId("costs-itself")).toHaveTextContent("Reading stopped at $3.00 for this month");
    expect(screen.queryByText(/The monthly limit for paid cost questions is reached/)).toBeNull();
    await press("Raise the limit");
    expect(await screen.findByRole("dialog", { name: "Ledger settings" })).toBeInTheDocument();
  });
  it("who only looks: the line and the bar, no box", async () => {
    api({ itself: "reader", state: "reader" }); open();
    expect(await screen.findByText(/until an admin says yes to the new amount\./)).toBeInTheDocument();
    expect(screen.getByTestId("costs-paid")).toHaveTextContent("$0.07 of $5.00");
    expect(screen.queryByTestId("costs-itself")).toBeNull();
  });
});

describe("an older tool, and odd answers", () => {
  it("knows none of it: the page is as it was, with no error", async () => {
    const calls = api({}); open();
    await screen.findByText("Next reading: Dec 25 06:00 UTC.");
    await waitFor(() => expect(calls.some((c) => c.url.endsWith("/by-itself"))).toBe(true));
    for (const id of ["costs-early", "costs-itself", "costs-paid"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByText(/could not be read|not found/i)).toBeNull();
    expect(screen.getByRole("button", { name: /^Likely this month/ })).toHaveTextContent("See how it adds up");
    await press("Settings");
    expect((await card("Ledger settings")).getByLabelText("Monthly budget")).toHaveValue("600");
  });
  it("are read as nothing, never as a wrong number", () => {
    for (const odd of [null, "x", [], {}, { data: null }, { screen: "by-itself", data: { early_warning: [], card: "x" } }]) {
      expect([readEarly(odd), readWarns(odd), readBudget(odd), readItself(odd)]).toEqual([null, null, null, null]);
    }
    const odd = readItself({ screen: "by-itself", data: { line: "", box: { title: "T", button: { label: "Go", opens: "https://example.com" } }, meter: null, card: { choices: [{ key: "day", says: "s", plan: { action: "delete" } }] } } })!;
    expect([odd.box!.button, odd.card]).toEqual([null, null]);
    const b = readBudget({ data: { card: { state: "ok", budget: "abc", likely: "1e9", line: [{ day: "moon" }, { day: "2026-12-01", spent: "5" }] } } })!;
    expect([b.budget, b.likely, b.line]).toEqual([null, null, [{ day: "2026-12-01", spent: 5, guess: null }]]);
  });
  it("another amount than the saved one is worked out from the line", () => {
    const b = readBudget(budgetPages("ok").budget)!;
    expect(against(b, 450)).toMatchObject({ title: "Passed on Dec 21.", words: "The month will likely end $218.05 over.", warn: true });
    expect(against(b, 800)).toMatchObject({ title: "Likely to stay under.", words: "AWS’s guess leaves $131.95 to spare.", passes: null });
    expect(against(b, null)).toMatchObject({ title: "No budget yet.", words: "AWS’s guess for December is $668.05. A round number a little above it is a good start." });
    expect(against(readBudget(budgetPages("old").budget)!, 100)).toMatchObject({ title: "", passes: null });
  });
});

describe("Home's card", () => {
  it("has the budget beside the things that need a look; none from an older tool", () => {
    const hero = (early: EarlyState) => costsHome(budgetPages(early, "calm").overview, costsAnswer("idle", "calm"))!.hero!;
    expect(hero("likely").tiles![0]).toEqual({ label: "Budget", value: "Likely over by $68", context: "AWS's guess is $668 of your $600.", tone: "attention" });
    expect(hero("likely").tone).toBe("attention");
    expect([hero("ok").tone, hero("none").tone, hero("none").tiles![0].value]).toEqual(["ok", "ok", "None"]);
    expect(costsHome(costsAnswer("overview"), costsAnswer("idle"))!.hero!.tiles).toHaveLength(1);
  });
});
