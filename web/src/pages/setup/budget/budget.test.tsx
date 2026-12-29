import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { W as DISCONNECT } from "@/pages/aws-connection";
import { HELP_WORDS } from "@/pages/setup/help-texts";
import { BUDGET_PAGES, BUDGET_PARTS } from "@/pages/setup/help-texts-budget";
import { amountOf, emailsOf, fromSetup, isEmail, linkBack } from "./state";
import { B } from "./words";
import { said } from "@/test/account";

// The monthly budget's pages and Settings > Budget against a stand-in for the step on the server, which answers as budget.py does
// (tests/test_tool_steps_budget.py). Nothing here is AWS.

const URL_ = "/api/v1/setup/budget";
const UPLOAD = "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/template?stackName=tidewater-budget";
const NEW = { offered: true, tool: "", account: "444455556666" as string | null, account_name: "", state: "off", amount: "", emails: [] as string[], currency: "USD",
  points: [50, 80, 100], stack: "tidewater-budget", ledger: false, own_file: "", upload: UPLOAD, look: null as string | null, looked_at: null, look_problem: "", look_reason: "" };
const THERE = { amount: 50, spent: 21.4 as number | null, points: [50, 80, 100], emails: ["alex@example.com"], read_at: new Date(Date.now() - 5 * 60_000 - 5000).toISOString() };
const SAVED = { ...NEW, state: "chosen", amount: "50", emails: ["alex@example.com"] };
const ON = { ...SAVED, state: "on" };
const LEDGERS = { ...SAVED, ledger: true, tool: "Ledger" };

/** The step on the server. aws, only asked for Ledger: what a look finds: the budget, null for none, or why it cannot be read (and the tool's word for it, which no page reads). */
function server(start: Partial<typeof NEW> = {}, aws: { now: typeof THERE | null | string; reason?: string } = { now: null }, more: Record<string, Answer> = {}) {
  let at = { ...NEW, ...start };
  const calls = mockApi({
    "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/setup": { authenticator: false },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0 },
    [URL_]: () => ({ body: at }), [URL_ + "/file"]: { made: "up" },
    ["POST " + URL_]: (_u: string, b: unknown) => {
      const { action, input } = b as { action: string; input: { amount: string; emails: string[] } };
      if (action === "save") at = { ...at, state: "chosen", amount: input.amount, emails: input.emails };
      if (action === "made") at = { ...at, state: "on" };
      if (action === "amount") at = { ...at, amount: input.amount };
      if (action === "gone") at = { ...at, state: "off", amount: "", emails: [] };
      if (action !== "check" && action !== "read") return { body: at };
      if (typeof aws.now === "string") { at = { ...at, look: "no_answer", look_problem: aws.now, look_reason: aws.reason ?? "" }; return { body: at }; }
      at = { ...at, look: aws.now ? "found" : "not_found", look_problem: "", look_reason: "", state: aws.now ? "on" : at.state === "on" ? "deleted" : at.state };
      return { body: { ...at, budget: aws.now } };
    }, ...more });
  return { calls, aws, sent: () => calls.filter((c) => c.method === "POST" && c.url === URL_).map((c) => c.body) };
}
const path = () => window.location.pathname.replace(/\/$/, "");
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const REASONS = ["no_answer", "refused", "other_kind"];
const SAID = "AWS refused. Do both steps there, and connect again.";   // made up: whatever the tool says stands as it is
let saved: string[];

beforeEach(() => {
  sessionStorage.setItem("tw_first_run_shown", "1");
  localStorage.clear();
  saved = [];
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined }));
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { if (this.download) saved.push(this.download); });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

describe("the pages", () => {
  it.each(["", "/want", "/amount", "/who", "/missing", "/confirm", "/back"])("an old draft that stood on %s goes to Settings, Budget, and nothing is sent", async (page) => {
    const s = server(SAVED);
    openAt("/setup/budget" + page);
    await waitFor(() => expect(path()).toBe("/app/settings/budget"));
    expect(s.sent()).toEqual([]);
  });

  it("a budget with a file of its own: a second visit to AWS, then the look for it", async () => {
    const s = server({ ...LEDGERS, own_file: "tidewater-budget-setup.json", account_name: "Lab" });
    openAt("/setup/budget/aws");
    await title(B.aws.title);
    expect(screen.queryByTestId("step-why")).toBeNull();   // its stack makes no role and connects no tool
    expect(document.body).toHaveTextContent("Use this AWS account4444 5555 6666Lab");
    expect(screen.getByRole("button", { name: B.aws.next })).toBeDisabled();
    await press(B.aws.download);
    await screen.findByRole("button", { name: B.aws.again });
    expect(saved).toEqual(["tidewater-budget-setup.json"]);
    s.aws.now = THERE;
    await press(B.aws.next);
    await title(B.confirm.title);
  });

  it("not found says so, and Check again finds it", async () => {
    const s = server({ ...LEDGERS, look: "not_found" });
    openAt("/setup/budget/missing");
    await title(B.missing.title);
    expect(screen.getByRole("alert")).toHaveTextContent("It isn’t in account 4444 5555 6666");
    s.aws.now = THERE;
    await press(B.missing.check);
    await title(B.confirm.title);
    expect(screen.getByTestId("step-why")).toHaveTextContent(B.confirm.why);
    expect(screen.getByText("The budget is on").parentElement).toHaveTextContent("$50 a month, for this AWS account:4444 5555 6666");
    expect(screen.getByText("It goes to alex@example.com, from an address that ends in @aws.com.")).toBeVisible();
    expect(screen.getByRole("link", { name: /Open Budgets in AWS/ })).toBeVisible();
    await press(B.confirm.done);
    await waitFor(() => expect(path()).toBe("/app"));
  });

  it("not found: nothing is made again where the budget has no file of its own", async () => {
    server({ ...LEDGERS, look: "not_found" });
    openAt("/setup/budget/missing");
    await title(B.missing.title);
    expect(screen.queryByRole("button", { name: B.missing.create })).toBeNull();
    expect(screen.getByRole("button", { name: B.confirm.done })).toBeVisible();
  });

  it("Ledger can't read it: the email is to be confirmed all the same, and nobody is told that the budget is on", async () => {
    server({ ...LEDGERS, state: "off", look: "no_answer", look_problem: SAID });
    openAt("/setup/budget/confirm");
    await title(B.confirm.title);
    expect(screen.getByText(B.cantRead).parentElement).toHaveTextContent(SAID + " " + B.settings.itself);
    expect(screen.queryByText(B.confirm.on)).toBeNull();
    expect(document.body).toHaveTextContent("It goes to alex@example.com");
  });

  it.each(["", ...REASONS])("no answer (%s) is not \"not found\": one sentence, and nothing to create again", async (reason) => {
    const s = server({ ...LEDGERS, look: "no_answer", look_problem: SAID, look_reason: reason });
    openAt("/setup/budget/missing");
    await title(B.settings.title);
    expect(screen.getByRole("alert").textContent).toBe(B.cantRead + SAID);
    expect(screen.queryByText(/It isn’t in/)).toBeNull();
    expect(screen.queryByText(B.settings.itself)).toBeNull();   // only in Settings
    expect(screen.queryByRole("button", { name: B.missing.create })).toBeNull();
    s.aws.now = THERE;
    await press(B.missing.check);
    await title(B.confirm.title);
  });

  it.each([[THERE, "/confirm"], [null, "/missing"], ["Down.", "/missing"]] as const)("with Ledger, back after a sign-in looks once: %o", async (now, to) => {
    const s = server(LEDGERS, { now });
    openAt("/setup/budget/back");
    await waitFor(() => expect(path()).toBe("/app/setup/budget" + to));
    expect(s.sent()).toEqual([{ action: "check", input: {} }]);
  });

  it("back after a sign-in with the file's own key: AWS's link is opened once more", async () => {
    const again = vi.spyOn(linkBack, "again").mockImplementation(() => undefined), s = server(SAVED);
    openAt("/setup/budget/back?key=made-up-key-of-the-file");
    await waitFor(() => expect(again).toHaveBeenCalledWith("made-up-key-of-the-file"));
    expect(s.sent()).toEqual([]);
  });
});

describe("left out", () => {
  const cases: [string, Record<string, Answer>][] = [
    ["a console from before budgets", { [URL_]: () => ({ status: 404, body: { error: "not found" } }) }],
    ["the sample's answer", { [URL_]: { ...NEW, offered: false } }],
    ["nobody but an admin", { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"] } }],
  ];
  it.each(cases)("%s: no page, no step", async (_who, more) => {
    const { calls } = server({}, undefined, more);
    openAt("/settings/budget");
    expect(await screen.findByRole("heading", { name: "Not here", level: 1 })).toBeVisible();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });
  it("nobody but an admin: its pages lead Home", async () => {
    server({}, undefined, cases[2][1]);
    openAt("/setup/budget/amount");
    await waitFor(() => expect(path()).toBe("/app"));
  });
  it("setup ends as before", async () => {
    server({}, undefined, { [URL_]: { ...NEW, offered: false } });
    openAt("/first-run");
    expect(await screen.findByRole("button", { name: "Open the console" })).toBeVisible();
  });
});

describe("the end of the tools' steps", () => {
  it.each(["off", "chosen", "on"])("%s: setup is over, and nobody is asked about a budget", async (state) => {
    server({ ...SAVED, state });
    openAt("/first-run");
    expect(await screen.findByRole("button", { name: "Open the console" })).toBeVisible();
    expect(path()).toBe("/app/first-run");
  });
});

describe("Settings > Budget", () => {
  const amount = () => screen.getByLabelText(B.fields.amount[0]), emails = () => screen.getByLabelText(B.fields.emails[0]);

  it("has its entry in the menu, and says what is wrong at each box, with nothing sent", async () => {
    const s = server();
    openAt("/settings/budget");
    await title(B.settings.title);
    expect(await within(await screen.findByRole("navigation", { name: "Settings" })).findByRole("link", { name: "Budget" })).toHaveAttribute("href", "/app/settings/budget");
    await press(B.form.next);
    expect(screen.getByText(B.amount.wrong)).toBeVisible();
    expect(screen.getByText(B.who.none)).toBeVisible();
    expect(amount()).toHaveFocus();
    await userEvent.type(amount(), "50");
    await userEvent.type(emails(), "sam");
    await press(B.form.next);
    expect(screen.queryByText(B.amount.wrong)).toBeNull();
    expect(screen.getByText(B.who.wrong("sam"))).toBeVisible();
    expect(emails()).toHaveFocus();
    expect(s.sent()).toEqual([]);
    expect(document.body.textContent).not.toMatch(/Ledger/);
  });

  it("the whole way: amount, AWS, email, and it is on; Back keeps what was typed", async () => {
    const s = server();
    openAt("/settings/budget");
    await title(B.settings.title);
    await userEvent.type(amount(), "50");
    await userEvent.type(emails(), "alex@example.com");
    await press(B.form.next);
    await title(B.aws.title);
    expect(document.body).toHaveTextContent("Use this AWS account4444 5555 6666");
    expect(document.body).toHaveTextContent("Wait about a minute, until it says CREATE_COMPLETE. Then open the link in the row BackToTidewater.");
    expect(screen.getByRole("button", { name: HELP_WORDS.how })).toBeVisible();
    await press("Back");
    await title(B.settings.title);
    expect(amount()).toHaveValue("50");
    expect(emails()).toHaveValue("alex@example.com");
    await press(B.form.next);
    await title(B.aws.title);
    expect(screen.getByRole("button", { name: B.aws.next })).toBeDisabled();
    await press(B.aws.download);
    await screen.findByRole("button", { name: B.aws.again });
    expect(saved).toEqual(["tidewater-budget.yaml"]);
    await press(B.aws.next);
    await title(B.confirm.title);
    expect(screen.getByText(B.confirm.on).parentElement).toHaveTextContent("$50 a month, for this AWS account:4444 5555 6666");
    expect(screen.getByText("Open the link in it within 12 hours")).toBeVisible();
    await press(B.confirm.ready);
    await waitFor(() => expect(path()).toBe("/app/settings/budget"));
    expect(document.body).toHaveTextContent("$50 a month");
    expect(s.sent().map((b) => (b as { action: string }).action)).toEqual(["save", "save", "made"]);   // nothing is looked up in AWS
  });

  it("Done leads back to the setup's last page for whoever came from there, once", async () => {
    fromSetup.keep();
    server(ON);
    openAt("/setup/budget/confirm");
    await title(B.confirm.title);
    await press(B.confirm.ready);
    await waitFor(() => expect(path()).toBe("/app/first-run"));
    expect(fromSetup.now()).toBeNull();
  });

  it("on: what was chosen, and nothing of the spending", async () => {
    const s = server(ON);
    openAt("/settings/budget");
    await title(B.settings.title);
    for (const t of ["50%, 80% and 100%", "alex@example.com"]) expect(screen.getByText(t)).toBeVisible();
    expect(screen.getByRole("img", { name: said("4444 5555 6666") })).toBeVisible();
    expect(screen.queryByText(B.settings.read)).toBeNull();
    expect(screen.queryByText(B.settings.noSpentLine)).toBeNull();
    expect(screen.queryByRole("img", { name: /percent/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/Ledger/);
    expect(s.sent()).toEqual([]);
  });

  it("on: the help says how to change the budget and turn it off, and to come back here after each", async () => {
    server(ON);
    openAt("/settings/budget");
    await title(B.settings.title);
    await press(HELP_WORDS.how);
    expect(await screen.findByText("Come back to Tidewater and type the same amount there.")).toBeVisible();
    await press("Next: turn the budget off");
    expect(await screen.findByText(`Come back to Tidewater and choose “${B.manage.gone}”.`)).toBeVisible();
  });

  it("the help names the page's own button, and every step stands in its prompt", () => {
    expect(BUDGET_PARTS["budget-create"].different).toContain(`choose “${B.aws.next}”.`);
    expect(BUDGET_PARTS["budget-back"].see).toBe("Tidewater opens again, and your budget is set up.");
    for (const { parts, prompt } of Object.values(BUDGET_PAGES)) parts.flatMap((k) => [...BUDGET_PARTS[k].steps]).forEach((s, i) => expect(prompt).toContain(`\n${i + 1}. ${s}\n`));
  });

  it("a changed amount is typed here too, as AWS's is not seen", async () => {
    const s = server(ON);
    openAt("/settings/budget");
    await title(B.settings.title);
    await press(B.manage.change);
    expect(screen.getByText(B.manage.same[1])).toBeVisible();
    const box = screen.getByLabelText(B.manage.newAmount);
    await userEvent.clear(box);
    await press(B.manage.save);
    expect(screen.getByText(B.amount.wrong)).toBeVisible();
    await userEvent.type(box, "75");
    await press(B.manage.save);
    await waitFor(() => expect(document.body).toHaveTextContent("$75 a month"));
    expect(screen.queryByText(B.manage.same[0])).toBeNull();
    expect(s.sent()).toEqual([{ action: "amount", input: { amount: "75" } }]);
  });

  it("the steps open one at a time, and turned off leads back to the form", async () => {
    const s = server(ON);
    openAt("/settings/budget");
    await title(B.settings.title);
    await press(B.manage.mail);
    expect(screen.getByText(B.confirm.late[1])).toBeVisible();
    await press(B.manage.off);
    expect(screen.queryByText(B.confirm.late[1])).toBeNull();
    expect(screen.getByText("tidewater-budget")).toBeVisible();
    await press(B.manage.gone);
    await screen.findByRole("button", { name: B.form.next });
    expect(s.sent()).toEqual([{ action: "gone", input: {} }]);
  });

  it("the account is not known: no number is made up", async () => {
    server({ ...ON, account: null });
    openAt("/settings/budget");
    expect(await screen.findByText(B.settings.wholePlain)).toBeVisible();
  });

  it("the small sentences, word for word", () => {
    expect([B.cantRead, B.missing.box(""), B.settings.wholePlain, B.settings.noSpentLine, B.settings.ago(0), B.settings.ago(1), B.settings.itself]).toEqual([
      "Tidewater can’t read the budget", "It isn’t in this account",
      "For the whole AWS account.", "AWS hasn’t calculated this month’s spending yet.", "Read just now", "Read 1 minute ago",
      "AWS sends the warnings itself. They don’t depend on Tidewater."]);
  });

  it("with Ledger it opens Ledger's own tab", async () => {
    const s = server({ ...LEDGERS, state: "on" }, { now: THERE });
    openAt("/settings/budget");
    await waitFor(() => expect(path()).toBe("/app/p/ledger/costs-budgets"));
    expect(s.sent()).toEqual([]);
  });
});

describe("a tool's own tab in Settings, Disconnect", () => {
  const tool = (id: string, name: string, step: string, stack: string) => ({ tool: id, name, state: "connected", step, can_pause: false, account: "444455556666", region: "us-east-1", stack,
    link: "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks" });
  const AWS = { "/api/v1/me": { ...ADMIN_ME, aws_disconnect_page: true }, "/api/v1/settings/aws/tools": { tools: [tool("buckets", "Buckets", "aws-connect", "tidewater"), tool("ec2", "EC2", "turn-on", "tidewater-ec2")] },
    "/api/v1/plugins": { plugins: [["buckets", "aws-connect"], ["ec2", "turn-on"]].map(([id, step]) => ({ id, name: id, version: "1.0.0", answering: true, section: { label: id }, settings: true, tabs: [], request_types: [], agents: [], now_checks: [], setup_steps: [{ id: step, title: "Connect" }] })) },
    "/api/v1/plugins/buckets/settings": () => ({ status: 404, body: { error: "no" } }), "/api/v1/plugins/ec2/settings": () => ({ status: 404, body: { error: "no" } }) };
  const ask = async (name: string) => { await userEvent.click(await screen.findByRole("button", { name: DISCONNECT.go(name) })); return screen.findByRole("dialog"); };
  it("says before S3 is disconnected that the budget stays, and nothing of it for another tool", async () => {
    server(ON, { now: null }, AWS);
    const page = openAt("/settings/tools/buckets");
    const s3 = await ask("S3");
    await waitFor(() => expect(s3).toHaveTextContent(B.stays));
    page.unmount();
    openAt("/settings/tools/ec2");
    expect(await ask("EC2")).not.toHaveTextContent(B.stays);
  });
  it("says nothing of one that is not there", async () => {
    const s = server({}, { now: null }, AWS);
    openAt("/settings/tools/buckets");
    const s3 = await ask("S3");
    await waitFor(() => expect(s.calls.some((c) => c.url === URL_)).toBe(true));
    expect(s3).not.toHaveTextContent(B.stays);
  });
});

describe("what is typed", () => {
  it.each([["50", 50], [" $1,200.50 ", 1200.5], ["0", 0], ["0.00", 0], ["-5", 0], ["1,50", 0], ["1e3", 0], ["", 0], ["1.234", 0]])("amount %s", (typed, want) => expect(amountOf(typed)).toBe(want));
  it("addresses", () => {
    expect(emailsOf(" a@example.com;b@example.com ,  c@example.com\n")).toEqual(["a@example.com", "b@example.com", "c@example.com"]);
    expect(["a@example.com", "a+b@example.com"].every(isEmail)).toBe(true);
    expect(["a@example", "a b@example.com", "{{x}}@example.com", "@example.com"].some(isEmail)).toBe(false);
  });
  it("no prompt has a number, an address or an amount in it", () => {
    for (const p of Object.values(BUDGET_PAGES)) expect(p.prompt).not.toMatch(/\d{4}|example\.com|\$\d/);
  });
});