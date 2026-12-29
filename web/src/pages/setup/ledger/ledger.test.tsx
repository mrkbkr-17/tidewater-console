import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { ACCOUNT } from "@/pages/first-run/connect-stand-in";
import { B } from "@/pages/setup/budget/words";
import { choosing, placeOf, type Choices } from "@/pages/setup/order/state";
import { toolsStandIn } from "@/pages/setup/tools/stand-in";
import { T } from "@/pages/setup/tools/words";
import { BudgetOnTab } from "./BudgetOnTab";
import { levelOf, wantsOf } from "./state";
import { M } from "@/pages/setup/aws/manage";
import { Y } from "@/pages/setup/choices/words";
import { L } from "./words";

// Ledger among the choices of the first setup, on AWS, on the last page and on its own tab, against a stand-in for the server
// (tests/test_ledger_setup.py has the real one). Made-up values; nothing here is AWS.

const CHOICES = "/api/v1/setup/choices", OWN = "/api/v1/setup/tools/ledger", BUDGET = "/api/v1/setup/budget";
const level = (value: string) => ({ value, title: "The tool's title " + value, text: "The tool's text.", allows: "", suggested: false });
const LEVELS = ["look", "budget", "both"].map(level);
const REGION = "Which region should hold Tidewater’s role?";
type Each = Choices["each"][string];

function server(opts: { later?: boolean; levels?: typeof LEVELS; each?: Partial<Each>; confirmed?: string | null; look?: string; budget?: Record<string, unknown>; more?: Record<string, Answer> } = {}) {
  const side = toolsStandIn({ picked: ["ledger"], more: [["ledger", "Ledger"]], installed: ["ledger"] }), levels = opts.levels ?? LEVELS;
  const each: Each = { level: null, region: null, account: null, on: false, ...opts.each };
  const kept = { v: 1, mark: "1", admin: "admin", tools: ["ledger"], signin: "admin", signin_fixed: true, begun: true, later: opts.later ?? true, confirmed: opts.confirmed ?? null };
  const say = () => { const warns = wantsOf(each.level).budget; return { body: { ...kept, each: { ledger: { ...each, budget: warns ? each.budget ?? { amount: "", emails: [] } : undefined } } } }; };
  const own = { begun: true, first: true, change: false, step: 5, level: each.level, region: each.region, path: "have", got: false, tries: [], done: false, checks: null, back: false };
  const page = () => ({ body: { tool: "ledger", runs: true, state: own, page: { on: each.on, level: each.on ? each.level : undefined, account: each.on ? ACCOUNT : undefined, name: "Ledger", things: "costs", shows: "", levels, stack: "tidewater-ledger",
    file: "tidewater-ledger-setup.json", region: { question: REGION, lead: "" }, does: { can: [], cannot: [], made: [], monthly: "", undo: "the tool's undo", rules: "" } } } });
  const budget = { supported: true, offered: true, ledger: true, tool: "Ledger", account: ACCOUNT, account_name: "", own_file: "", stack: "tidewater-budget", state: "on", amount: "50", emails: ["alex@example.com"], upload: "", look: opts.look ?? "found", look_problem: "", ...opts.budget } as Record<string, unknown> & { look: string; emails: string[] };
  const patched: unknown[] = [];
  const plugin = { id: "ledger", name: "Ledger", label: "Ledger", menu: "Ledger", tabs: [], request_types: [], setup_page: true, setup_steps: [] };
  const calls = mockApi({ ...side.answers, "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0, waiting: [] }, "/api/v1/signin-choice": { choice: "password", first_setup: false, on: false },
    "/api/v1/plugins": { plugins: opts.confirmed ? [plugin] : [], registered: opts.confirmed ? [{ id: "ledger", name: "Ledger", state: "answering" }] : [] },
    "/api/v1/setup/tools": () => ({ body: { tools: { ledger: { on: each.on, name: "Ledger" } }, picked: ["ledger"], next: each.on ? null : "ledger", first_setup: !each.on } }),
    "/api/v1/setup/tool-facts": { tools: [{ id: "ledger", name: "Ledger", levels, can: [], cant: [], region: { question: REGION, lead: "The tool's lead." } }] },
    "/api/v1/setup/tool-install": { here: true, running: false, tools: [{ id: "ledger", state: opts.confirmed ? "installed" : "available" }] },
    [CHOICES]: say, ["PATCH " + CHOICES]: (_u: string, b: unknown) => {
      const one = (b as { each: { ledger: Partial<Each> } }).each.ledger;
      patched.push(one);
      Object.assign(each, one, one.budget ? { budget: Object.assign({ amount: "", emails: [] }, each.budget, one.budget) } : {});
      return say();
    },
    [OWN]: page, ["POST " + OWN]: page, [BUDGET]: () => ({ body: budget }), ["POST " + BUDGET]: () => ({ body: { ...budget, ...(budget.look === "found" ? { budget: { amount: 50, spent: 29.4, points: [50, 80, 100], emails: budget.emails, read_at: new Date().toISOString() } } : {}) } }), ...opts.more });
  return { calls, patched, each };
}
const where = () => window.location.pathname.replace(/^\/app/, "") + window.location.hash;
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));
const tick = (name: string) => userEvent.click(screen.getByRole("checkbox", { name }));

beforeEach(() => { sessionStorage.setItem("tw_first_run_shown", "1"); });
afterEach(() => { vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

describe("the choices of a tool that is added later", () => {
  it("two ticks, both off, and nothing ticked keeps Next grey; the amount and the addresses are asked under them, then the check", async () => {
    const s = server();
    openAt("/first-run");
    await title(L.title);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    expect(screen.queryAllByRole("checkbox", { checked: true })).toEqual([]);
    expect(screen.getByRole("button", { name: /^Next/ })).toBeDisabled();
    expect(document.body.textContent).not.toMatch(/The tool's/);
    await tick(L.costs.title);
    await tick(L.budget.title);
    const amount = screen.getByLabelText(L.card.amount[0]), who = screen.getByLabelText(L.card.who[0]);
    expect([amount, who].map((b) => (b as HTMLInputElement).value)).toEqual(["", ""]);
    fireEvent.change(amount, { target: { value: "0" } });
    await press(Y.next.checkOne);
    expect(screen.getByText(B.amount.wrong)).toBeVisible();
    fireEvent.change(amount, { target: { value: "60" } });
    for (const [typed, words] of [["", B.who.none], ["me", "“me” isn’t a full email address."], [Array.from({ length: 11 }, (_, n) => `a${n}@example.com`).join(","), "That is 11 addresses. AWS allows 10."]]) {
      fireEvent.change(who, { target: { value: typed } });
      await press(Y.next.checkOne);
      expect(screen.getByText(words)).toBeVisible();
    }
    expect(s.patched).toEqual([]);
    fireEvent.change(who, { target: { value: "alex@example.com" } });
    await press(Y.next.checkOne);
    await title(Y.titleOne);
    expect(screen.getByText("Your costs, and budget warnings at $60 a month.")).toBeVisible();
    expect(s.patched).toEqual([{ level: "both", budget: { amount: "60", emails: ["alex@example.com"] }, region: "us-east-1" }]);
    expect(s.calls.some((c) => c.url.startsWith(BUDGET) && c.method === "POST")).toBe(false);
  });

  it("costs alone: nothing of a budget on any page after it", async () => {
    server();
    openAt("/first-run");
    await title(L.title);
    await tick(L.costs.title);
    expect(screen.queryByLabelText(L.card.amount[0])).toBeNull();
    await press(Y.next.checkOne);
    await title(Y.titleOne);
    expect(screen.getByText("Your costs.")).toBeVisible();
  });

  it("a Ledger that offers no budget warnings has no tick for them", async () => {
    server({ levels: LEVELS.slice(0, 1) });
    openAt("/first-run");
    await title(L.title);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: L.costs.title })).toBeVisible();
    expect(screen.queryByText(L.awsBudget)).toBeNull();
  });

});

it("the levels and the two ticks are the same thing", () => {
  for (const l of ["look", "budget", "both", ""]) expect(levelOf(wantsOf(l))).toBe(l);
});

it("the amount and the addresses are asked once, after every tool, and only with budget warnings", () => {
  const c = (level: string | null, budget?: Each["budget"], later = true): Choices => ({ v: 1, later, mark: "1", admin: "a", tools: ["ledger", "ec2"], signin: "admin", signin_fixed: true, confirmed: null, begun: true,
    each: { ledger: { level, region: "us-east-1", account: null, on: false, budget }, ec2: { level: "look", region: "us-east-1", account: null, on: false } } });
  expect(choosing(c("both"))).toEqual(["tools", "may-ledger", "may-ec2", "check"]);
  expect(choosing(c("look"))).toContain("check");
  const at = (x: Choices) => placeOf({ choices: x, all: [] });
  expect([at(c("budget")), at(c("budget", { amount: "50", emails: [] })), at(c("budget", { amount: "50", emails: ["a@example.com"] })), at(c("look"))]).toEqual(["may-ledger", "may-ledger", "check", "check"]);
  // In the first setup it is asked on the card, on the page with the tools.
  expect(choosing(c("both", undefined, false))).toEqual(["account", "tools", "check"]);
  expect(placeOf({ choices: c("budget", { amount: "50", emails: [] }, false), all: [], number: ACCOUNT })).toBe("tools");
});

describe("on AWS and after it", () => {
  const BOTH = { level: "both", region: "us-east-1", budget: { amount: "50", emails: ["alex@example.com"] } }, confirmed = "2026-12-26T22:00:00Z";
  it.each([["both", true], ["look", false]] as const)("one page, one stack; how to undo it says what goes too (%s)", async (level, too) => {
    server({ each: { ...BOTH, level }, confirmed });
    openAt("/first-run");
    await title("Let Tidewater manage Ledger");
    expect(screen.getByText(M.undo("tidewater-ledger", false, too ? " That deletes the budget too." : ""))).toBeVisible();
  });

  it.each([["found", T.on.ready], ["no_answer", T.on.ready], ["not_found", B.missing.title]] as const)("once Ledger is on the budget is looked for: %s", async (look, heading) => {
    const s = server({ each: { ...BOTH, on: true }, confirmed, look });
    s.each.on = false;
    openAt("/first-run?step=ledger/turn-on");
    await title("Let Tidewater manage Ledger");
    s.each.on = true;
    fireEvent.focus(window);
    document.dispatchEvent(new Event("visibilitychange"));
    await screen.findByRole("heading", { level: 1, name: heading }, { timeout: 8000 });
    if (look !== "not_found") expect(screen.getByText(/^AWS sent an email to alex@example\.com\./)).toBeVisible();   // a box on the last page, not a page
    else await press("Continue");
    await waitFor(() => expect(where()).toBe("/first-run#on"));
    expect(await screen.findByText(L.explorer.title)).toBeVisible();
    expect(screen.getByText("Tidewater is ready")).toBeVisible();
  }, 15_000);
});

describe("Ledger, Budgets", () => {
  const show = () => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><BudgetOnTab /></MemoryRouter></QueryClientProvider>);
  it("shows the budget AWS has, and the steps for each button", async () => {
    server({ each: { level: "both", region: "us-east-1", on: true }, confirmed: "x" });
    show();
    expect(await screen.findByText("of $50 this month")).toBeVisible();
    await press(L.tab.change);
    expect(screen.getByText("Choose tidewater-budget, then the Edit button")).toBeVisible();
    await press(L.tab.mail);
    expect(screen.getByText(B.confirm.late[1])).toBeVisible();
    expect(await screen.findByRole("button", { name: L.tab.off })).toBeVisible();
  });
  it("can't be read: that is said, and no number is shown", async () => {
    server({ each: { level: "both", region: "us-east-1", on: true }, confirmed: "x", look: "no_answer", budget: { look_problem: "AWS refused." } });
    show();
    expect(await screen.findByRole("alert")).toHaveTextContent("AWS refused.");
    expect(document.body.textContent).not.toMatch(/\$\d/);
  });
  it("without Ledger's budget there is nothing", async () => {
    const s = server({ budget: { ledger: false } });
    show();
    await waitFor(() => expect(s.calls.some((c) => c.url === BUDGET)).toBe(true));
    expect(screen.queryByTestId("budget-in-aws")).toBeNull();
  });
});