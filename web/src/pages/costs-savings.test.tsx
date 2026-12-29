import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { LOOKS } from "@/components/blocks/costs-savings";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { monthAgainst, readBudgets, readSaving, readSavings } from "@/lib/costs-savings";
import { costsHome } from "@/lib/costs-home";
import { COSTS_TOOL, costsAnswer } from "@/test/costs-answer";
import { COSTS_TOOL_SAVINGS, costsSavingsAnswer, LEFT_OUT, OLD_BOX, SHOP_WARNING, type SavingsState } from "@/test/costs-savings-answer";

// Costs' Savings and Budgets (contract costs-1), against a made-up tool.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const API = "/api/v1/plugins/ledger", PAGES = `${API}/pages/`, PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`;
const other = (id: string, name: string) => ({ ...COSTS_TOOL, id, name, section: { label: name, group: "AWS" }, tabs: [{ key: "list", label: "Things", kind: "list", source: "/v1/pages/list" }] });
function api(state: SavingsState = "fine", extra: Record<string, Answer> = {}, tool: unknown = COSTS_TOOL_SAVINGS): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [tool, other("ec2", "Amazon EC2"), other("redshift", "Amazon Redshift")], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [PAGES]: (url: string) => { const body = costsSavingsAnswer(url.slice(PAGES.length), state); return body ? { body } : { status: 404, body: { error: "No such page." } }; }, ...extra });
}
const makes = (message: string, undo: unknown = null): Record<string, Answer> => ({ [PLAN]: { status: "ready", line: "It will be so.", plan: { kind: "costs-plan", checksum: "x" } }, [APPLY]: { status: "done", message, undo } });
const asked = (calls: Call[], page: string) => calls.filter((c) => c.url.startsWith(PAGES + page)).map((c) => c.url.slice(PAGES.length));
const sent = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url.startsWith(API)).map((c) => c.body);
const press = async (name: string | RegExp, at: { getByRole: typeof screen.getByRole } = screen) => userEvent.click(at.getByRole("button", { name }));

describe("Savings", () => {
  const table = () => screen.findByRole("table", { name: "Savings" });
  const open = async (name: string) => { await press(name, within(await table())); const card = await screen.findByRole("dialog"); await within(card).findByText("Could save"); return card; };

  it("the three boxes, then every find, each with the way to the tool that can change it", async () => {
    api(); openAt("/p/ledger/costs-savings");
    const rows = within(await table()).getAllByRole("row");
    expect(screen.getByRole("heading", { level: 1, name: "Savings" })).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent("WhatWhyHow sureA month");
    expect(rows[1]).toHaveTextContent("forecast-labServer · EC2Less than 5% busy for 9 daysLook first$70.08Open it in EC2");
    expect(rows[5]).toHaveTextContent("nightly-mergeJob · GlueAll 9 runs in 30 days failedSureNot known");
    expect(screen.getByTestId("savings-boxes")).toHaveTextContent("You can save about$143.51a month5 things to look at.Of that, sure$16.00a month");
    expect(within(rows[1]).getByRole("link")).toHaveAttribute("href", "/app/p/ec2/list");
    expect(within(rows[2]).getByRole("link")).toHaveAttribute("href", expect.stringContaining("https://us-east-1.console.aws.amazon.com/"));
    expect(within(rows[5]).queryByRole("link")).toBeNull(); // this person has no Glue in the menu
    expect(screen.getByRole("button", { name: "Put off 1" })).toBeInTheDocument();
  });

  it("put off: one month is picked, the tool's words come after, and Undo sends what the tool said", async () => {
    const undo = { action: "savings-undo", id: "ec2:forecast-lab" }, calls = api("fine", makes("forecast-lab is put off until Jan 24.", undo)); openAt("/p/ledger/costs-savings");
    const card = await open("forecast-lab");
    expect(card).toHaveTextContent("Other ways, not added upOff every night and weekend would save $49.22 instead.");
    await press("Put off", within(card));
    expect(within(card).getByRole("radio", { name: /One month/ })).toBeChecked();
    await press("Put it off", within(card));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByTestId("costs-said")).toHaveTextContent("forecast-lab is put off until Jan 24.");
    await press("Undo");
    await waitFor(() => expect(sent(calls)).toHaveLength(4));
    expect([sent(calls)[0], sent(calls)[2]]).toEqual([{ id: "ec2:forecast-lab", action: "put-off", for: "month" }, undo]);
  });

  it("not for us waits for a reason; Back leads to the find; a refusal is said on the card", async () => {
    api("fine", { [PLAN]: () => ({ status: 422, body: { error: "This can’t be done.", fields: { id: "this is not in the list any more" } } }) }); openAt("/p/ledger/costs-savings");
    const card = await open("forecast-lab");
    await press("Not for us", within(card));
    expect(within(card).getByRole("button", { name: "Not for us" })).toBeDisabled();
    await press("Back", within(card));
    expect(card).toHaveTextContent("How sure: Look first");
    await press("Not for us", within(card));
    await userEvent.click(within(card).getByRole("radio", { name: "We need it" }));
    await press("Not for us", within(card));
    expect(await within(card).findByText(/not in the list any more/)).toBeInTheDocument();
  });

  it("what was put off has its day, who said it, and Bring it back", async () => {
    const calls = api("fine", makes("map-tiles is back in the list.")); openAt("/p/ledger/costs-savings");
    await table();
    await press("Put off 1");
    expect(await screen.findByText("Put off by Alex M.")).toBeInTheDocument();
    expect(screen.getByText("Until Jan 24")).toBeInTheDocument();
    await press("Bring it back, map-tiles");
    await waitFor(() => expect(sent(calls)[0]).toEqual({ action: "bring-back", id: "ec2:map-tiles" }));
    expect(await screen.findByTestId("costs-said")).toHaveTextContent("map-tiles is back in the list.");
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("thousands of finds: the tool searches, narrows and sends page after page", async () => {
    const calls = api("many"); openAt("/p/ledger/costs-savings");
    expect(within(await table()).getAllByRole("row")).toHaveLength(26);
    await press("Next");
    expect(await screen.findByText("Showing 26 to 50 of 2,400. 25 on a page.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Tool" }), "Amazon EC2");
    await userEvent.type(screen.getByRole("searchbox"), "zebra");
    expect(await screen.findByRole("heading", { name: "Nothing fits" })).toBeInTheDocument();
    await press("Show everything");
    expect(await screen.findByText("Showing 1 to 25 of 2,400. 25 on a page.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Tool" })).toHaveValue("");
    expect(asked(calls, "savings")).toEqual(expect.arrayContaining(["savings", "savings?skip=25", "savings?tool=ec2", "savings?q=zebra&tool=ec2"]));
  });

  it("nothing to save, an old list, and tools this person may not open", async () => {
    api("empty"); const page = openAt("/p/ledger/costs-savings");
    expect(await screen.findByRole("heading", { name: "Nothing to save right now" })).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
    page.unmount();
    api("old"); const next = openAt("/p/ledger/costs-savings");
    expect(await screen.findByTestId("savings-box")).toHaveTextContent(OLD_BOX.title + OLD_BOX.text);
    expect(screen.getAllByText("As it was on Dec 21").length).toBeGreaterThan(0);
    next.unmount();
    api("closed"); openAt("/p/ledger/costs-savings");
    expect(await screen.findByText(LEFT_OUT.title)).toBeInTheDocument();
  });

  it("Try again beside an old list asks the tools anew, and the box goes when a newer list came", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      let state: SavingsState = "old";
      const calls = api("old", { [`POST ${API}/lists/again`]: { status: "asked" }, [PAGES]: (url: string) => ({ body: costsSavingsAnswer(url.slice(PAGES.length), state) }) });
      openAt("/p/ledger/costs-savings");
      const box = await screen.findByTestId("savings-box"), button = within(box).getByRole("button", { name: "Try again" });
      fireEvent.click(button);
      expect(await within(box).findByText("Asking the tools again. This can take a minute.")).toBeInTheDocument();
      expect(button).toBeDisabled();
      expect(calls.filter((c) => c.url === `${API}/lists/again`)).toHaveLength(1);
      await act(() => vi.advanceTimersByTimeAsync(LOOKS[3] * 1000));
      expect(await within(box).findByText("The tools were asked again. They still say the same.")).toBeInTheDocument();
      fireEvent.click(button);
      await waitFor(() => expect(button).toBeDisabled());
      state = "fine";
      await act(() => vi.advanceTimersByTimeAsync(LOOKS[0] * 1000));
      await waitFor(() => expect(screen.queryByTestId("savings-box")).toBeNull());
    } finally { vi.useRealTimers(); }
  });

  it("Try again says why when the console could not ask, and is not there when the tool sends no button", async () => {
    api("old", { [`POST ${API}/lists/again`]: () => ({ status: 403, body: { error: "Only an editor or admin of Ledger can ask the tools again." } }) }); const page = openAt("/p/ledger/costs-savings");
    await press("Try again", within(await screen.findByTestId("savings-box")));
    expect(await screen.findByText(/Only an editor or admin of Ledger/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
    page.unmount();
    api("old", { [PAGES]: (url: string) => { const doc = costsSavingsAnswer(url.slice(PAGES.length), "old") as { data: { box?: unknown } }; return { body: { ...doc, data: { ...doc.data, ...(doc.data?.box ? { box: { ...OLD_BOX, button: null } } : {}) } } }; } });
    openAt("/p/ledger/costs-savings");
    expect(within(await screen.findByTestId("savings-box")).queryByRole("button")).toBeNull();
  });

  it("is there before AWS sent any costs", async () => {
    const never = (url: string) => { const doc = costsSavingsAnswer(url.slice(PAGES.length)); return doc ? { body: { ...doc, state: "never", words: "AWS has not been asked for costs yet.", ...(url.includes("overview") && { data: null }) } } : { status: 404, body: {} }; };
    api("fine", { [PAGES]: never }); openAt("/p/ledger/costs-savings");
    expect(await table()).toBeInTheDocument();
    expect(screen.queryByText("The costs have not been read yet")).toBeNull();
  });

  it("who only looks gets no button to put off", async () => {
    api("reader"); openAt("/p/ledger/costs-savings");
    const card = await open("forecast-lab");
    expect(card).toHaveTextContent("Only an editor or admin of Ledger can put this off.");
    expect(within(card).queryByRole("button", { name: "Put off" })).toBeNull();
  });
});

describe("Budgets", () => {
  const table = () => screen.findByRole("table", { name: "Budgets" });

  it("the early warnings, the boxes, and each project with how its month goes", async () => {
    api(); openAt("/p/ledger/costs-budgets");
    const rows = within(await table()).getAllByRole("row");
    expect(rows[0]).toHaveTextContent("ProjectThis month, counted to Dec 22Budget");
    expect(rows[1]).toHaveTextContent("reports$139.10 so far, likely $195.84Passed$130.00Change");
    expect(rows[4]).toHaveTextContent("website$15.70 so far, likely $22.10No budgetNoneSet a budget");
    expect(screen.getAllByTestId("budgets-early")[1]).toHaveTextContent(SHOP_WARNING);
    expect(screen.getByTestId("budgets-boxes")).toHaveTextContent("Whole account, likely$668.05of $600.00$68.05 over. So far $474.10.Projects with a budget3of 4");
    expect(screen.getByText(/has no project tag, so no project's budget counts it/)).toBeInTheDocument();
    await press("3 more early warnings");
    expect(await screen.findByText("Showing 1 to 2 of 2. 10 on a page.")).toBeInTheDocument();
  });

  it("an admin sets a budget: the line follows what is typed, and only a new amount can be saved", async () => {
    const undo = { action: "budget", name: "shop", amount: "220.00" }, calls = api("fine", makes("The budget for project shop is $250.00 a month.", undo)); openAt("/p/ledger/costs-budgets");
    await table();
    await press("Change, shop");
    const card = await screen.findByRole("dialog", { name: "Budget for project shop" }), box = within(card).getByRole("textbox"), save = within(card).getByRole("button", { name: "Save" });
    expect(card).toHaveTextContent("So far this month$166.90Likely this month$234.98November$226.81");
    expect(card).toHaveTextContent("This month will likely go over that, by $14.98. You get one early warning.");
    expect(save).toBeDisabled();
    const type = async (words: string) => { await userEvent.clear(box); if (words) await userEvent.type(box, words); };
    await type("100"); expect(card).toHaveTextContent("This month is over that already, by $66.90.");
    await type("lots"); expect(card).toHaveTextContent("Type an amount in dollars, more than 0."); expect(save).toBeDisabled();
    await type("0"); expect(save).toBeDisabled();
    await type(""); expect(card).toHaveTextContent("Type an amount, or pick one above."); expect(save).toBeDisabled();
    await press("$240.00, a little over likely", within(card)); expect(box).toHaveValue("240");
    await type("$250"); expect(card).toHaveTextContent("This month will likely stay under that, with $15.02 to spare.");
    await userEvent.click(save);
    expect(await screen.findByTestId("costs-said")).toHaveTextContent("The budget for project shop is $250.00 a month.");
    await press("Undo");
    await waitFor(() => expect(sent(calls)).toHaveLength(4));
    expect([sent(calls)[0], sent(calls)[2]]).toEqual([{ action: "budget", name: "shop", amount: "250" }, undo]);
  });

  it("a budget is removed, a warning put away, and the tool's no stands under the field", async () => {
    const calls = api("fine", makes("Done so.")); const page = openAt("/p/ledger/costs-budgets");
    await table();
    await userEvent.click(within(screen.getAllByTestId("budgets-early")[0]).getByRole("button", { name: "Got it" }));
    await waitFor(() => expect(sent(calls)).toHaveLength(2));
    await userEvent.click(within(screen.getAllByTestId("budgets-early")[1]).getByRole("button", { name: "See the budget" }));
    await press("Remove this budget", within(await screen.findByRole("dialog")));
    await waitFor(() => expect(sent(calls)).toHaveLength(4));
    expect([sent(calls)[0], sent(calls)[2]]).toEqual([{ action: "budget-seen", id: "budget-reports" }, { action: "budget", name: "shop", amount: null }]);
    page.unmount();
    api("fine", { [PLAN]: () => ({ status: 422, body: { error: "No.", fields: { amount: "this is the budget already" } } }) }); openAt("/p/ledger/costs-budgets");
    await table();
    await press("Set a budget, website");
    const card = await screen.findByRole("dialog");
    await userEvent.type(within(card).getByRole("textbox"), "30{Enter}");
    expect(await within(card).findByText("This is the budget already")).toBeInTheDocument();
  });

  it("no budget yet, tags not switched on, old numbers", async () => {
    api("none"); let page = openAt("/p/ledger/costs-budgets");
    expect(await screen.findByTestId("budgets-none")).toHaveTextContent("No project has a budget yet");
    await press("Set a budget for reports");
    expect(await screen.findByRole("dialog", { name: "Budget for project reports" })).toBeInTheDocument();
    page.unmount();
    api("off"); page = openAt("/p/ledger/costs-budgets");
    expect(await screen.findByRole("heading", { name: "AWS is not splitting costs by project yet" })).toBeInTheDocument();
    await press("Show me how");
    expect(await screen.findByRole("heading", { name: "Turn on your tags in AWS’s bill" })).toBeInTheDocument();
    page.unmount();
    api("old"); openAt("/p/ledger/costs-budgets");
    expect(await screen.findByTestId("budgets-old")).toHaveTextContent("Ledger could not read AWS since Dec 20.");
    expect(screen.getByText("Numbers are old")).toBeInTheDocument();
    expect(screen.getByTestId("budgets-boxes")).toHaveTextContent("Whole account, likely?");
    await press("Change, shop");
    expect(await screen.findByRole("dialog")).toHaveTextContent("The numbers are old, so it can’t say how this month goes.");
  });

  it("thousands of projects come in pages of 10; who is no admin changes nothing", async () => {
    api("many"); const page = openAt("/p/ledger/costs-budgets");
    expect(within(await table()).getAllByRole("row")).toHaveLength(11);
    await press("Next");
    expect(await screen.findByText("Showing 11 to 20 of 1,200. 10 on a page.")).toBeInTheDocument();
    page.unmount();
    api("reader"); openAt("/p/ledger/costs-budgets");
    await table();
    expect(screen.queryByText("Only an admin of Ledger may change budgets.")).toBeNull();   // the console is only for admins
    expect(screen.queryByRole("button", { name: /Change|Set a budget|Got it/ })).toBeNull();
  });
});

describe("Overview's box Not in use, from Savings", () => {
  const FIRST = { id: "ec2:forecast-lab", name: "forecast-lab", kind: "Server", why: "Less than 5% busy for 9 days", from: "ec2", amount: "70.08", url: null };
  const FULL = { amount: "194.68", count: 10, not_known: 1, text: "10 things to look at. 1 has no amount yet and is not counted.", first: [FIRST], not_shown: "", box: null, empty: null, tab: "costs-savings" };
  const NONE = { ...FULL, amount: "0.00", count: 0, not_known: 0, text: "Nothing to look at.", first: [] };
  const over = (idle: object) => { const a = costsAnswer("overview") as { data: object }; return { ...a, data: { ...a.data, idle } }; };
  const show = async (idle: object) => { api("fine", { [`${PAGES}overview`]: over(idle) }); openAt("/p/ledger/costs-overview"); return screen.findByTestId("costs-unused"); };
  const tile = () => screen.getByRole("button", { name: /^Not in use/ });
  const savings = () => screen.findByRole("heading", { level: 1, name: "Savings" });

  it("shows the sum and words of Savings, and a press leads there", async () => {
    const card = await show(FULL);
    expect(tile()).toHaveTextContent("Not in use$194.68 a month10 things to look at. 1 has no amount yet and is not counted.See them");
    expect(card).toHaveTextContent("Not in use$194.68 a monthforecast-labLess than 5% busy for 9 days$70.08See all 10");
    await userEvent.click(tile());
    expect(await savings()).toBeInTheDocument();
  });

  it("an old list: the sum stays, with the tool's words, and the card leads to Savings too", async () => {
    const card = await show({ ...FULL, box: { ...OLD_BOX, button: null } });
    expect(tile()).toHaveTextContent("$194.68 a month");
    expect(tile()).toHaveTextContent("EC2's list is old");
    expect(card).toHaveTextContent(OLD_BOX.text);
    await press("See all 10");
    expect(await savings()).toBeInTheDocument();
  });

  it("none yet: the tool's words in place of a sum", async () => {
    const empty = { title: "Nothing has looked yet", text: "Turn on Amazon EC2 and what it finds appears here.", button: null }, card = await show({ ...NONE, empty });
    expect(tile()).toHaveTextContent(/^Not in useNothing has looked yetOpen Savings$/);
    expect(card).toHaveTextContent("Not in useNothing has looked yetTurn on Amazon EC2 and what it finds appears here.Open Savings");
  });

  it("not readable: no sum is guessed, and the rest of Overview is there", async () => {
    const card = await show({ ...NONE, amount: null, text: "", box: { title: "Savings can't be shown", text: "An admin can help.", button: null } });
    expect(tile()).toHaveTextContent(/^Not in use\?Savings can't be shownOpen Savings$/);
    expect(card).toHaveTextContent("An admin can help.");
    expect(card).not.toHaveTextContent("$");
    expect(screen.getByRole("button", { name: /So far, Dec 1 to 22/ })).toHaveTextContent("$474.10");
  });

  it("Home counts the same things", () => {
    const home = (idle: object) => costsHome(over(idle), costsAnswer("idle"), { now: new Date("2026-12-24T15:00:00Z") })!.hero!.tiles![0];
    expect(home(FULL)).toMatchObject({ value: 10 });
    expect(home({ ...NONE, empty: { title: "Nothing to save right now", text: "" } })).toMatchObject({ value: 0, context: "Nothing to save right now" });
    expect(home({ ...NONE, amount: null, box: { title: "Savings can't be shown", text: "" } })).toMatchObject({ value: "—", context: "Savings can't be shown" });
  });
});

describe("the tool's answers", () => {
  it("an older tool keeps Not in use; what is no such page is null; an amount is set against the month", async () => {
    api("fine", {}, COSTS_TOOL); openAt("/p/ledger/costs-idle");
    // The title is there while the page is read too, and is drawn again with it.
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Not in use" })).toBeInTheDocument());
    for (const odd of [null, "x", {}, { data: null }, { data: { rows: "x" } }]) expect([readSavings(odd), readSaving(odd)]).toEqual([null, null]);
    expect(readBudgets({ data: null })).toBeNull();
    const row = { spent: 100, likely: 150 };
    expect([monthAgainst(row, 90), monthAgainst(row, 100), monthAgainst(row, 150), monthAgainst({ spent: 1, likely: null }, 5)])
      .toEqual([{ how: "over", by: 10 }, { how: "likely", by: 50 }, { how: "under", by: 0 }, null]);
  });
});
