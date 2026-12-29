import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Call } from "@/components/blocks/ops-testkit";
import { leave } from "@/lib/aws-window";
import { open as goOn, questions } from "@/lib/one-window";
import { follow, save } from "./ConnectAws";
import { inFours } from "@/components/ui/account-number";
import { readReply, uploadPage } from "./connect-api";
import { ACCOUNT, EXACT, FAILS, NOT_AVAILABLE, NOT_SEEN, STEP_URL, TOOL, UPLOAD, VALUE, VALUE_2, standIn } from "./connect-stand-in";
import { C, HELP, OFF_AT_FIRST, OWN, REGIONS, explainText } from "./connect-words";
import { T } from "@/pages/setup/tools/words";
import { M } from "@/pages/setup/aws/manage";
import { W } from "./words";
import { said } from "@/test/account";
import { SIGN_UP } from "@/pages/sign-in/setup-words";

// Connect AWS in one visit (its contract, part A): the eight pages, the help dialogs and Explain with AI,
// against a stand-in that answers as the console's step does (connect-stand-in.ts). Offline, made-up values, no AWS.

const KEY = "AK" + "IA" + "ABCDEFGHIJKLMNOP"; // a made-up access key shape, built so no scan takes it for one
const BACK = { account: ACCOUNT, region: "us-east-1" }; // what the step read from AWS's value
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST" && !c.url.endsWith("/aws-link")).map((c) => c.body);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
/** The page of the steps on AWS. */
const long = () => title(T.confirm.of("Amazon S3"));
/** The step's first page. "Which tools do you want?" before it is setup/tools/tools.test.tsx's. */
const toS3 = () => title(T.may.title);
/** Its folded part, open. */
const details = async () => { await toS3(); await userEvent.click(screen.getByText(T.may.details)); };
/** Every test passed: the step is finished by itself, and the page says what is on. */
const isOn = () => title(T.on.title(T.s3));
/** "Is this the AWS account you want to use?": yes. */
const yes = () => press(T.yes.yes);
const names = () => within(screen.getByRole("list", { name: C.steps })).getAllByRole("listitem").map((li) => li.textContent);
function open(opts: Parameters<typeof standIn>[0] = {}, at = "/first-run") {
  const server = standIn(opts);
  const calls = mockApi({ "/api/v1/me": ADMIN_ME, ...server.answers });
  openAt(at, false, opts.start?.page ? { twConnect: opts.start.page } : {});   // a page of the step, as a reload has it; else setup opened afresh
  return { ...server, calls };
}

// "Go to AWS" opens a window (`opened`: the address put in it; `shut`: it was closed again, there being no page);
// `gone` is this window leaving, which nothing here does.
let gone: ReturnType<typeof vi.spyOn>;
let opened = vi.fn(), shut = vi.fn();
beforeEach(() => {
  sessionStorage.clear();
  gone = vi.spyOn(window.location, "assign").mockImplementation(() => {});
  opened = vi.fn(); shut = vi.fn();
  vi.spyOn(leave, "tab").mockImplementation(() => ({ to: opened, shut }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the way back to the console", () => {
  it.each(["intro", "which", "details", "aws", "paste"] as const)("is on the page %s, sends nothing, and setup does not come back by itself", async (page) => {
    const { calls } = open({ start: { page } });
    await title({ intro: T.may.title, which: T.account.title, details: T.region.title, aws: T.confirm.of("Amazon S3"), paste: C.paste.title }[page]);
    await userEvent.click(screen.getByRole("link", { name: W.toConsole }));
    expect(await screen.findByTestId("setup-left")).toBeVisible();
    expect(window.location.pathname + window.location.hash).toMatch(/^\/app\/?$/);
    expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1");
    expect(posts(calls)).toEqual([]);
  });
});

describe("the region list", () => {
  it("offers every region, starts with the one in use, and says when AWS keeps one off at first", async () => {
    const { calls } = open({ start: { page: "details", region: "eu-north-1" } });
    await title(T.region.title);
    const list = screen.getByLabelText(T.region.label);
    expect(list).toHaveValue("eu-north-1");
    expect(within(list).getAllByRole("option").map((o) => (o as HTMLOptionElement).value)).toEqual(Object.keys(REGIONS));
    expect(list).toHaveAccessibleDescription(T.region.help);
    expect(OFF_AT_FIRST.has("eu-south-2")).toBe(true);
    await userEvent.selectOptions(list, "eu-south-2");
    expect(list).toHaveAccessibleDescription(C.details.regionOff);
    vi.spyOn(save, "file").mockResolvedValue();
    await press(T.region.next);
    await title(T.confirm.of("Amazon S3"));
    expect(posts(calls)[0]).toEqual({ action: "details", input: { region: "eu-south-2" } });
  });

  it("keeps a region in use that the list does not have, also after another was looked at", async () => {
    open({ start: { page: "details", region: "sa-west-1" } });
    await title(T.region.title);
    const list = screen.getByLabelText(T.region.label);
    expect(list).toHaveValue("sa-west-1");
    await userEvent.selectOptions(list, "eu-west-1");
    await userEvent.selectOptions(list, "sa-west-1");
    expect(list).toHaveValue("sa-west-1");
  });
});

describe("someone with an AWS account", () => {
  it("reads what Tidewater will do, answers, and opens AWS's page in a new tab, the steps staying in view", async () => {
    const { calls } = open();
    expect(await toS3()).toHaveFocus();
    await userEvent.click(screen.getByText(T.may.details));
    for (const [what] of [...C.intro.canRows, ...C.intro.cantRows]) expect(screen.getAllByText(what).at(-1)).toBeVisible();   // some are a short line above too
    for (const [what, name] of C.made) { expect(screen.getByText(what)).toBeVisible(); expect(screen.getByText(name)).toBeVisible(); }
    expect(screen.getByText(C.intro.totalCost)).toBeVisible();
    expect(screen.queryByRole("button", { name: C.back })).toBeNull();
    // example data is left out: no button and no word of it on the page
    expect(screen.queryByRole("button", { name: /example data/i })).toBeNull();
    expect(document.body.textContent).not.toMatch(/example data|Look around|made-up buckets/i);

    expect(posts(calls)).toEqual([]); // nothing was sent yet
    await press(T.may.next);
    expect(await title(T.region.title)).toBeVisible();
    vi.spyOn(save, "file").mockResolvedValue();
    await userEvent.selectOptions(screen.getByLabelText(T.region.label), "eu-west-1");
    await press(T.region.next);
    expect(await long()).toBeVisible();
    expect(gone).not.toHaveBeenCalled(); // no page moves on by itself
    expect(opened).not.toHaveBeenCalled();
    await press("Open CloudFormation in AWS");
    await waitFor(() => expect(opened).toHaveBeenCalledWith(UPLOAD));
    expect(gone).not.toHaveBeenCalled(); // this tab stays as it was
    expect(shut).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1, name: T.confirm.of("Amazon S3") })).toBeVisible();
    expect(posts(calls)).toEqual([{ action: "choose", input: { path: "have" } }, { action: "details", input: { region: "eu-west-1" } },
      { action: "link", input: {} }]);
    expect(screen.queryByRole("link", { name: UPLOAD })).toBeNull(); // the address itself is for a window that was held back
  });

  it("shows AWS's address as a link when the browser opens no window, and this page stays", async () => {
    const { calls } = open({ start: { page: "aws" } });
    await long();
    vi.spyOn(leave, "tab").mockReturnValue(null);
    await press("Open CloudFormation in AWS");
    const link = await screen.findByRole("link", { name: UPLOAD });
    expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual([UPLOAD, "_blank"]);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(posts(calls)).toEqual([{ action: "link", input: {} }]);
    expect(gone).not.toHaveBeenCalled();
  });

  it("example data is left out of the first release: no setup page, help or AI prompt names it", () => {
    const words = /example data|Look around|made-up buckets/i;
    for (const page of ["intro", "which", "signup", "confirm", "paste", "done"] as const) expect(explainText(page)).not.toMatch(words);
    expect(JSON.stringify(HELP)).not.toMatch(words);
    expect(JSON.stringify(C)).not.toMatch(words);
  });

  it("comes back from AWS to the question, says yes, sees the test's three results and carries on", async () => {
    const { calls } = open({ start: { page: "confirm", region: "us-east-1", returned: BACK }, then: true });
    expect(await title(T.yes.title)).toBeVisible();
    expect(document.body).toHaveTextContent("AWS account4444 5555 6666");
    expect(screen.getByText(T.yes.check)).toBeVisible();
    expect(screen.getByText(T.yes.main)).toBeVisible();
    expect(posts(calls)).toEqual([]); // coming back tests nothing and saves nothing by itself
    await yes();
    expect(await isOn()).toHaveFocus(); // every test passed: the step is finished without another press
    expect(document.body).toHaveTextContent("Tidewater manages this AWS account:4444 5555 6666It found 2 buckets.");
    await press(W.continue);
    expect(await screen.findByRole("heading", { name: "Make your first bucket" })).toBeVisible();
    expect(posts(calls)).toEqual([{ action: "test", input: { account: ACCOUNT } }, { action: "finish", input: {} }]);
  });

  it("a yes to an account the step no longer has tests nothing, and says so", async () => {
    const { box } = open({ start: { page: "confirm", returned: BACK } });
    await title(T.yes.title);
    box.state.returned = { ...BACK, account: "111122223333" }; // another tab brought another value
    await yes();
    expect(await screen.findByRole("alert")).toHaveTextContent(NOT_SEEN);
    expect(box.state.checks).toBeNull();
  });

  it("a test that could not be tried yet is not drawn as passed, and is not in the way", async () => {
    const { box } = open({ start: { page: "confirm", returned: BACK }, noBucket: true });
    await title(T.yes.title);
    await yes();
    expect(await isOn()).toBeVisible();
    expect(document.body).toHaveTextContent("Tidewater manages this AWS account:4444 5555 6666It found no buckets.");
    await waitFor(() => expect(box.done).toBe(true));
  });

  it("waits, in words, when it is opened before AWS has sent anyone back", async () => {
    open({ start: { page: "confirm" } });
    expect(await title(C.confirm.waitTitle)).toBeVisible();
    expect(screen.queryByRole("button", { name: T.yes.yes })).toBeNull();
    await press(C.back);
    expect(await long()).toBeVisible();
  });

  it("says no: nothing is on, what happens next, and a new setup file with the other answers kept", async () => {
    const { box } = open({ start: { page: "confirm", region: "eu-west-2", returned: { ...BACK, region: "eu-west-2" } } });
    await title(T.yes.title);
    await press(T.yes.no);
    await title(T.notThis.title);
    expect(document.body).toHaveTextContent("Its setup file was used in this AWS account:4444 5555 6666");
    await press(T.notThis.next);
    expect(await long()).toBeVisible();
    expect(box.done).toBe(false);
    expect(box.state).toMatchObject({ returned: null, region: "eu-west-2" });
  });
});

// Two tabs: "Go to AWS" opens AWS in a new one, and AWS's last page brings the person back in that one. The other tab is
// the stand-in's state changed under the page; getting focus again is the window's own event.
describe("the first tab, once AWS has brought the person back in the other one", () => {
  const ARRIVED = { page: "confirm", returned: BACK, pasted: false, matched: false, checks: null };
  const RESULTS = [{ ok: true, words: "Without your password, and without you." }, { ok: true, words: "There are 2." }, { ok: true, words: "That’s the proof that your files stay yours." }];
  const focus = () => fireEvent(window, new Event("focus"));
  const main = () => within(screen.getByRole("main"));

  it("stays as it was until the return has arrived, then says so, with no button; a refresh opens the question", async () => {
    const { calls, box, answers } = open({ start: { page: "aws" } });
    await long();
    await press(/^Open CloudFormation in AWS/);
    const reads = () => calls.filter((c) => c.method === "GET" && c.url === STEP_URL).length;
    const before = reads();
    focus(); // back from a look at AWS, nothing made yet
    await waitFor(() => expect(reads()).toBe(before + 1));
    expect(screen.getByRole("heading", { level: 1, name: T.confirm.of("Amazon S3") })).toBeVisible();

    Object.assign(box.state, ARRIVED); // AWS's link, in the other tab
    focus();
    expect(await title("You’re back from AWS")).toHaveFocus();
    expect(main().getByText(C.firstTab.lead)).toBeVisible();
    expect(main().getByText(C.firstTab.closed)).toBeVisible();
    expect(main().queryAllByRole("button")).toEqual([]);
    expect(main().queryAllByRole("link")).toEqual([]);
    expect(screen.queryByText(/Carry on here instead/)).toBeNull();
    expect(document.body.textContent).not.toMatch(/4444|5555|6666/);
    expect(posts(calls)).toEqual([{ action: "link", input: {} }]); // the look asked nothing of the step but its state
    focus(); // and again: the same, and nothing more is asked
    await new Promise((r) => setTimeout(r, 50));
    expect(reads()).toBe(before + 2);
    expect(screen.getByRole("heading", { level: 1, name: C.firstTab.title })).toBeVisible();

    // The page opened again: the question.
    cleanup();
    mockApi({ "/api/v1/me": ADMIN_ME, ...answers });
    openAt("/first-run");
    expect(await title(T.yes.title)).toBeVisible();
    expect(box.state.checks).toBeNull();
    await yes();
    expect(await isOn()).toBeVisible();
  });

  const onlyTheLine = () => {
    expect(screen.getByRole("heading", { level: 1, name: "You’re back from AWS" })).toBeVisible();
    expect(main().getByText(C.firstTab.lead)).toBeVisible();
    expect(main().getByText(C.firstTab.closed)).toBeVisible();
    expect(main().queryAllByRole("button")).toEqual([]);
    expect(main().queryAllByRole("link")).toEqual([]);
    expect(screen.queryByRole("heading", { name: C.done.title })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Make your first bucket" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/4444|5555|6666/);
  };
  const reads = (calls: Call[]) => calls.filter((c) => c.method === "GET" && c.url === STEP_URL).length;

  /** Looked at again, as a browser says it: the window's focus, and the page visible (which is also when what is kept of setup is read again). */
  const seen = () => { focus(); fireEvent(document, new Event("visibilitychange", { bubbles: true })); };

  it("stays on that line whatever page setup reaches in the other tab, also once setup has ended; only a refresh makes it a tab like any other", async () => {
    const { calls, box, answers } = open({ start: { page: "aws" }, then: true });
    await long();
    Object.assign(box.state, ARRIVED);
    seen();
    await title(C.firstTab.title);
    Object.assign(box.state, { page: "done", matched: true, checks: RESULTS }); // the digits typed and the test run, over there
    seen();
    await new Promise((r) => setTimeout(r, 50));
    onlyTheLine();
    box.done = true; // Continue, over there: setup is on its next step
    seen();
    await new Promise((r) => setTimeout(r, 50));
    onlyTheLine();
    window.dispatchEvent(new PopStateEvent("popstate", { state: { twConnect: "details" } })); // the browser's Back
    await new Promise((r) => setTimeout(r, 50));
    onlyTheLine();
    expect(posts(calls)).toEqual([]); // nothing of this tab's acted on the step

    cleanup(); // refreshed: what is next, as in any tab
    mockApi({ "/api/v1/me": ADMIN_ME, ...answers });
    openAt("/first-run");
    expect(await screen.findByRole("heading", { name: "Make your first bucket" })).toBeVisible();
  });

  it("looked at only after the connection was tested, or the step finished, in the other tab: the line, never AWS is connected or the next step", async () => {
    for (const finished of [false, true]) {
      const { calls, box } = open({ start: { page: "aws" }, then: true });
      await long();
      Object.assign(box.state, ARRIVED, { page: "done", matched: true, checks: RESULTS });
      box.done = finished;
      seen();
      await title(C.firstTab.title);
      onlyTheLine();
      seen();
      await new Promise((r) => setTimeout(r, 50));
      onlyTheLine();
      expect(posts(calls)).toEqual([]);
      cleanup();
    }
  });

  it("never told it is looked at again (no focus event): it stays on Confirm on AWS, draws no later page, and a press says the line instead of acting on the step", async () => {
    for (const button of [/^Open CloudFormation in AWS/, C.back, M.links.paste]) {
      const { calls, box } = open({ start: { page: "aws" }, then: true });
      await long();
      Object.assign(box.state, ARRIVED, { page: "done", matched: true, checks: RESULTS });
      box.done = true; // setup is past this step, and this tab was told nothing
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.getByRole("heading", { level: 1, name: T.confirm.of("Amazon S3") })).toBeVisible();
      expect(reads(calls)).toBe(1);
      await press(button);
      await title(C.firstTab.title);
      onlyTheLine();
      expect(posts(calls)).toEqual([]);
      expect(opened).not.toHaveBeenCalled(); // no AWS page in the tab the press opened: it was shut again
      expect(gone).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("notices by itself, with no focus event, that AWS brought the person back in the other tab", async () => {
    const was = follow.every;
    follow.every = 20;
    try {
      const { calls, box } = open({ start: { page: "aws" }, then: true });
      await title(T.confirm.of("Amazon S3"));
      await waitFor(() => expect(reads(calls)).toBeGreaterThan(2));
      expect(screen.getByRole("heading", { level: 1, name: T.confirm.of("Amazon S3") })).toBeVisible();
      Object.assign(box.state, ARRIVED, { page: "done", matched: true, checks: RESULTS });
      await title(C.firstTab.title);
      onlyTheLine();
      const then = reads(calls);
      await new Promise((r) => setTimeout(r, 100));
      expect(reads(calls)).toBe(then); // it has stopped looking
      expect(posts(calls)).toEqual([]);
    } finally { follow.every = was; }
  });

  it("the other tab chose a different account before this one was looked at: no line, and this tab's buttons work", async () => {
    const { calls, box } = open({ start: { page: "aws" } });
    await long();
    Object.assign(box.state, { page: "aws", returned: null, other: true });
    focus();
    await waitFor(() => expect(reads(calls)).toBe(2));
    expect(screen.getByRole("heading", { level: 1, name: T.confirm.of("Amazon S3") })).toBeVisible();
    await press(/^Open CloudFormation in AWS/);
    await waitFor(() => expect(opened).toHaveBeenCalled());
    expect(posts(calls)).toEqual([{ action: "link", input: {} }]);
  });

  it("the same tab coming back from AWS (one tab) gets the question, and no line", async () => {
    open({ start: { ...ARRIVED } }, "/first-run#confirm");
    expect(await title(T.yes.title)).toBeVisible();
    focus();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.getByRole("heading", { level: 1, name: T.yes.title })).toBeVisible();
    expect(screen.queryByText(C.firstTab.lead)).toBeNull();
  });

  it("the tab that asks the question shows the connection too, when the other one got there first", async () => {
    const { calls, box } = open({ start: { page: "confirm", returned: BACK } });
    await title(T.yes.title);
    focus();
    await waitFor(() => expect(calls.filter((c) => c.url === STEP_URL).length).toBe(2));
    expect(screen.getByRole("heading", { level: 1, name: T.yes.title })).toBeVisible(); // nothing moves on by itself
    Object.assign(box.state, { page: "done", matched: true, checks: RESULTS });
    focus();
    expect(await isOn()).toBeVisible();
    expect(posts(calls)).toEqual([{ action: "finish", input: {} }]); // the test had passed over there
  });

  it("a tab that went Back to the AWS page itself, the value kept, is not told to carry on elsewhere; nor is one whose look failed", async () => {
    const { calls, answers } = open({ start: { page: "done", returned: BACK, matched: true, checks: FAILS.notReached } });
    await title("This computer couldn’t sign in");
    await press(C.back);
    await long();
    const reads = () => calls.filter((c) => c.method === "GET" && c.url === STEP_URL).length;
    focus();
    await waitFor(() => expect(reads()).toBe(2));
    expect(screen.getByRole("heading", { level: 1, name: T.confirm.of("Amazon S3") })).toBeVisible();
    answers[STEP_URL] = () => ({ status: 503, body: { error: "The console is busy." } });
    focus();
    await waitFor(() => expect(reads()).toBe(3));
    expect(screen.getByRole("heading", { level: 1, name: T.confirm.of("Amazon S3") })).toBeVisible();
    expect(screen.queryByText("The console is busy.")).toBeNull();
  });
});

describe("someone with no AWS account yet", () => {
  it("no AWS yet: a page for signing up, in a new tab, before the details", async () => {
    const { calls } = open();
    await toS3();
    await press(T.may.noAccount);
    expect(await title(C.signup.title)).toBeVisible();
    expect(names()).toHaveLength(6);
    expect(names()[1]).toBe("2" + C.names.signup);
    const out = screen.getByRole("link", { name: C.signup.open });
    expect(out).toHaveAttribute("href", SIGN_UP);
    expect(out).toHaveAttribute("target", "_blank");
    expect(screen.getByText(C.signup.note)).toBeVisible();
    await press(C.next);
    expect(await title(T.region.title)).toBeVisible();
    expect(posts(calls)).toEqual([{ action: "choose", input: { path: "none" } }, { action: "go", input: { page: "details" } }]);
  });
});

describe("the value pasted by hand", () => {
  it("takes only the value: nothing, a key and anything else are stopped on the page, and a key is cleared", async () => {
    const { calls } = open({ start: { page: "aws", region: "us-east-1" } });
    await long();
    await press(M.links.paste);
    expect(await title(C.paste.title)).toBeVisible();
    expect(names()[3]).toBe("4" + C.names.paste);
    const box = screen.getByLabelText(C.paste.label);
    await press(C.paste.test);
    expect(await screen.findByText(T.number.wrong)).toBeVisible();
    expect(screen.getByText(C.paste.empty)).toBeVisible();
    await userEvent.type(screen.getByLabelText(T.number.label), ACCOUNT);
    expect(screen.getByLabelText(T.number.label)).toHaveValue("4444 5555 6666");
    await userEvent.type(box, KEY);
    await press(C.paste.test);
    expect(await screen.findByText(C.paste.key)).toBeVisible();
    expect(box).toHaveValue("");
    await userEvent.type(box, "arn:aws:cloudformation:us-east-1:" + ACCOUNT + ":stack/tidewater");
    await press(C.paste.test);
    expect(await screen.findByText(C.paste.wrong)).toBeVisible();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(posts(calls)).toEqual([{ action: "go", input: { page: "paste" } }]);
    expect(JSON.stringify(calls)).not.toContain(KEY);
    // What looks right but the step refuses: its own sentence, and nothing is tested.
    await userEvent.clear(box);
    await userEvent.type(box, "tidewater-connect:9:made-up");
    await press(C.paste.test);
    expect(await screen.findByText("That isn’t a value Tidewater made.")).toBeVisible();
    expect(posts(calls).slice(1)).toEqual([{ action: "returned", input: { value: "tidewater-connect:9:made-up", account: ACCOUNT } }]);
    await userEvent.clear(box);
    fireEvent.change(box, { target: { value: "  " + VALUE + "\n" } });
    await press(C.paste.test);
    // The number typed beside it matched, so nothing more is asked.
    expect(await isOn()).toBeVisible();
    expect(screen.getByRole("img", { name: said(ACCOUNT) })).toBeVisible();
    expect(posts(calls).slice(2)).toEqual([{ action: "returned", input: { value: VALUE, account: ACCOUNT } }, { action: "test", input: {} }, { action: "finish", input: {} }]);
    cleanup();
    // One kept from before its account was typed: pasted again, with the number, and the page has no account to show.
    open({ start: { page: "confirm", returned: BACK, pasted: true } });
    expect(await title(C.paste.title)).toBeVisible();
    expect(document.body.textContent).not.toMatch(/4444|5555|6666/);
  });

  it("opens the paste box when AWS's link came back to someone not signed in, once the answers allow it", async () => {
    const { calls } = open({ start: { page: "aws" } }, "/first-run#paste");
    expect(await title(C.paste.title)).toBeVisible();
    expect(posts(calls)).toEqual([{ action: "go", input: { page: "paste" } }]);
    expect(window.location.hash).toBe(""); // read once: opening the page again starts where the step is
  });

  it.each([
    ["signed-out", "Almost there. You had to sign in first, so the value in AWS’s link was not kept."],
    ["old", "Then press Back here and download the setup file again, and upload that one."],
    ["unusable", "The value in AWS’s link could not be used."],
  ] as const)("says why the value is missing: %s", async (why, words) => {
    const { calls } = open({ start: { page: "aws" } }, "/first-run#paste-" + why);
    expect(await title(C.paste.title)).toBeVisible();
    expect(document.body).toHaveTextContent(words);
    expect(window.location.hash).toBe("");
    expect(posts(calls)).toEqual([{ action: "go", input: { page: "paste" } }]);
    await press(C.back); // said once: opened by hand from the AWS page, the paste box has nothing to explain
    await long();
    await press(M.links.paste);
    await title(C.paste.title);
    expect(document.body).not.toHaveTextContent(words);
  });

  it("waits for AWS as the steps do: a link that brought nothing keeps what is typed and says why, one that worked goes on", async () => {
    const to = vi.spyOn(goOn, "to").mockImplementation(() => {});
    let says: object = {};
    const { answers } = standIn({ start: { page: "paste" } });
    const calls = mockApi({ "/api/v1/me": ADMIN_ME, ...answers, "POST /api/v1/setup/windows": () => { const body = says; says = {}; return { body }; } });
    const asked = () => calls.filter((c) => c.url === "/api/v1/setup/windows").map((c) => c.body);
    questions.on = true;
    try {
      openAt("/first-run", false, { twConnect: "paste" });
      await title(C.paste.title);
      await waitFor(() => expect(asked()[0]).toMatchObject({ at: TOOL, last: false }));
      await userEvent.type(screen.getByLabelText(C.paste.label), "tidewater-connect:1:half");
      says = { goes_on: "x", to: "/app/first-run#paste-old" };
      window.dispatchEvent(new Event("focus"));
      expect(await screen.findByText(/That link doesn’t match your newest setup file/)).toBeVisible();
      expect(screen.getByLabelText(C.paste.label)).toHaveValue("tidewater-connect:1:half");
      expect(to).not.toHaveBeenCalled();
      says = { goes_on: "y", to: "/app/first-run#confirm" };
      window.dispatchEvent(new Event("focus"));
      await waitFor(() => expect(to).toHaveBeenCalledWith("/app/first-run#confirm"));
    } finally { questions.on = false; }
  });

  it("a reason it does not know adds no words", async () => {
    open({ start: { page: "aws" } }, "/first-run#paste-toString");
    expect(await title(C.paste.title)).toBeVisible();
    expect(document.body).not.toHaveTextContent(/undefined|function|native code/);
  });

  it("stays where setup is when the paste box cannot be opened yet", async () => {
    const { answers } = standIn({ start: { page: "which" } });
    mockApi({ ...answers, [`POST ${STEP_URL}`]: () => ({ status: 409, body: { error: "Finish the page before this one first." } }) });
    openAt("/first-run#paste");
    expect(await title(T.account.title)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("when the test is refused", () => {
  it("says the computer couldn't sign in, shows AWS's exact answer on request, and tests again", async () => {
    const { calls, box } = open({ start: { page: "confirm", region: "us-east-1", returned: BACK }, refuse: true });
    await title(T.yes.title);
    await yes();
    expect(await title(C.done.failTitle)).toBeVisible();
    expect(screen.getByText(M.failed.lead)).toBeVisible();
    expect(screen.queryByRole("button", { name: C.done.go })).toBeNull();
    expect(screen.queryByRole("button", { name: C.explain })).toBeNull();
    await press(C.done.exact);
    const card = await screen.findByRole("dialog", { name: "AWS’s exact answer" });
    expect(within(card).getByText(EXACT)).toBeVisible();
    await userEvent.click(within(card).getByRole("button", { name: C.close }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    box.refuse = false;
    await press(C.done.again);
    expect(await isOn()).toBeVisible();
    expect(posts(calls)).toEqual([{ action: "test", input: { account: ACCOUNT } }, { action: "test", input: {} }, { action: "finish", input: {} }]); // Test again asks nothing
  });

  const confirm = { page: "confirm", region: "us-east-1", returned: BACK };
  it.each(Object.entries(FAILS))("another failed test shows the tool's own reason, and setup still stops: %s", async (_name, fails) => {
    const { box } = open({ start: confirm, fails });
    await title(T.yes.title);
    await yes();
    const no = fails.find((c) => c.ok === false)!;
    expect(await title(no.title!)).toBeVisible();
    expect(screen.getByText(no.words)).toBeVisible();
    expect(screen.getByText(OWN.notConnected)).toBeVisible();
    // none of the sign-in page's words: they are not so here
    expect(document.body.textContent).not.toMatch(/AWS answered|nothing is broken|The usual cause/);
    expect(screen.queryByRole("button", { name: C.done.go })).toBeNull();
    expect(screen.getByRole("button", { name: C.back })).toBeVisible();
    // a second no the tool tried is said too; "not tried" after a failed sign-in is not
    expect(screen.queryAllByText("It couldn’t try to open a file")).toHaveLength(fails === FAILS.listRefused ? 1 : 0);
    expect(screen.queryByText(/^Not tried, because/)).toBeNull();
    box.fails = null;
    await press(C.done.again);
    expect(await isOn()).toBeVisible();
  });

  it("a failed test with nothing readable keeps the couldn't sign in page; a reason without a heading gets a plain one", async () => {
    open({ start: confirm, fails: [{ ok: false, words: " " }, { ok: false, words: "" }, { ok: false, words: "" }] });
    await title(T.yes.title);
    await yes();
    expect(await title(C.done.failTitle)).toBeVisible();
    expect(screen.getByText(M.failed.lead)).toBeVisible();
    cleanup();
    open({ start: confirm, fails: FAILS.tooWide.map(({ ok, words }) => ({ ok, words })) });
    await title(T.yes.title);
    await yes();
    expect(await title(OWN.testFailed)).toBeVisible();
    expect(screen.getByText(FAILS.tooWide[2].words)).toBeVisible();
  });
});

describe("help", () => {
  it("shows the exact rules from the first page", async () => {
    open();
    await details();
    await press(C.intro.rules);
    const card = await screen.findByRole("dialog", { name: HELP.rules.title });
    expect(within(card).getByText(/s3:GetObject\* open or copy a file/)).toBeVisible();
    // All five, the last by AWS's own name for it.
    expect(within(card).getByText(/s3:PutBucketAcl old-style public access s3:DeleteBucket[P]olicy$/)).toBeVisible();
    expect(within(card).getByText("The one exception")).toBeVisible();
    // What it can see and not change: the three by AWS's own names, and in plain words.
    expect(within(card).getByText(/iam:ListRoles the names of the roles iam:ListUsers the names of the users ec2:DescribeVpcs the names and ids of the private networks$/)).toBeVisible();
    expect(within(card).getByText(/^The names of the roles, users and private networks \(VPCs\) in the account.*AWS’s lists include some basic details.*uses only the names.*keeps them in memory only, and can’t change a role, a user or a network with them\.$/)).toBeVisible();
  });

  it("says on the first page that it sees the names of roles, users and private networks and cannot change them, and nowhere that it sees no users", async () => {
    open();
    await details();
    const row = screen.getByText("See the names of your roles, users and private networks (VPCs)");
    expect(row).toBeVisible();
    expect(screen.getByText(/^To offer them in a list when you give access to a bucket or add an access point\. It can’t change them\.$/)).toBeVisible();
    expect(screen.getByText(/^No servers, no databases, no billing settings\. It sees the names of your roles and users, and can read the people and groups in IAM Identity Center\. It can’t change any of them\.$/)).toBeVisible();
    expect(screen.queryByText(/no users/)).toBeNull();
    // Once in the short lines, once in the details.
    expect(screen.getAllByText(/private networks/)).toHaveLength(2);
  });

  it("says on the first page, in the exact rules and in the AI text that it can read contact details from Identity Center", async () => {
    open();
    await details();
    expect(screen.getByText("Read the people and groups in IAM Identity Center, if your account uses it")).toBeVisible();
    expect(screen.getByText("Names, email addresses and other contact details, and who is in which group. It can’t change them.")).toBeVisible();
    await press(C.intro.rules);
    const card = await screen.findByRole("dialog", { name: HELP.rules.title });
    expect(within(card).getByText(/^The people and groups in IAM Identity Center.*the whole entry.*phone numbers and postal addresses.*AWS can’t limit this to names\. The role has this right from the start.*It can’t change a person or a group with it\.$/)).toBeVisible();
    expect(within(card).getByText(/^sso:ListInstances finds Identity Center identitystore:ListUsers the people identitystore:ListGroups the groups identitystore:ListGroupMemberships who is in which group$/)).toBeVisible();
    expect(explainText("intro")).toContain("email addresses and other contact details");
  });

  it("says on the first page, in the exact rules and in the AI text that AWS lets it change the settings of any bucket, and that Tidewater keeps to its own", async () => {
    open();
    await details();
    expect(screen.getByText("Change the settings of any bucket in your account")).toBeVisible();
    expect(screen.getByText(/who may use a bucket, public access, encryption and clean-up rules .* request numbers on or off \(AWS charges for them while they’re on\), and delete an empty bucket\. That covers buckets Tidewater didn’t make\. Tidewater itself does this only on buckets it manages: the ones it made, and any you ask it to take over\. It shows the price of request numbers before you say yes\.$/)).toBeVisible();
    await press(C.intro.rules);
    const card = await screen.findByRole("dialog", { name: HELP.rules.title });
    expect(within(card).getByText("It can change the settings of any bucket")).toBeVisible();
    expect(within(card).getByText(/on any bucket in this account, not only the ones Tidewater manages\./)).toBeVisible();
    expect(within(card).getByText(/^s3:PutBucketPolicy who may use a bucket s3:PutBucketPublicAccessBlock public access s3:PutEncryptionConfiguration encryption s3:PutLifecycleConfiguration clean-up rules: when AWS removes old files s3:PutMetricsConfiguration request numbers on or off s3:DeleteBucket delete a bucket, only when it’s empty$/)).toBeVisible();
    expect(within(card).getByText(/That limit is in Tidewater, not in the role, so AWS doesn’t enforce it\.$/)).toBeVisible();
    expect(within(card).getByText(/AWS charges for them for as long as they are on\. Tidewater shows the price before you say yes\.$/)).toBeVisible();
    expect(explainText("intro")).toMatch(/AWS lets the role change the settings of any bucket in the account, not only the ones Tidewater made: .* It can also delete any bucket that is empty\./);
    expect(explainText("intro")).toContain("That limit is Tidewater’s own; AWS does not enforce it.");
  });

  it("says wherever it promises not to touch files that a clean-up rule and a rule about who may use a bucket still reach them", async () => {
    open();
    await details();
    const two = /a clean-up rule makes AWS remove old files.*, and a rule about who may use a bucket can let someone else open or change them/;
    expect(screen.getAllByText("Open, copy, change or delete your files itself").at(-1)).toBeVisible();
    expect(screen.getByText(two)).toHaveTextContent(/^AWS blocks it\./);
    await press(C.intro.rules);
    const card = await screen.findByRole("dialog", { name: HELP.rules.title });
    expect(within(card).getByText(two)).toHaveTextContent(/^This stops the role itself\./);
    expect(explainText("intro")).toMatch(two);
  });

  it("Explain with AI gives a text about the page that is open, to copy; Tidewater sends nothing", async () => {
    const copied: string[] = [];
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText: async (t: string) => { copied.push(t); } } });
    const { calls } = open({ start: { page: "signup", path: "none" } });
    await title(C.signup.title);
    const before = calls.length;
    await press(C.explain);
    const card = await screen.findByRole("dialog", { name: C.explain });
    expect(within(card).getByText(/Where I am: making my first AWS account\./)).toBeVisible();
    expect(within(card).getByText(/Assistants can be wrong\./)).toBeVisible();
    await userEvent.click(within(card).getByRole("button", { name: C.copy }));
    expect(await within(card).findByRole("button", { name: C.copied })).toBeVisible();
    expect(copied).toEqual([explainText("signup")]);
    expect(calls).toHaveLength(before);
  });

  it("has a text for every page, none asking for a secret", () => {
    for (const page of ["intro", "which", "signup", "confirm", "paste", "done"] as const) {
      const text = explainText(page);
      expect(text).toContain("Where I am: ");
      expect(text).toContain("Never ask me for passwords, sign-in codes, access keys or account numbers.");
    }
  });
});

describe("moving about", () => {
  it("Back on the page and the browser's own Back go to the page before, with what was picked kept, and the step keeps the page", async () => {
    const { box } = open({ start: { page: "intro" } });
    await title(T.may.title);
    await press(T.may.next);
    await title(T.region.title);
    expect(window.history.state.twConnect).toBe("details");
    await press(C.back);
    expect(await title(T.may.title)).toBeVisible();
    expect(box.state.page).toBe("intro"); // Back is saved: the page opened again starts here
    fireEvent(window, new PopStateEvent("popstate", { state: { twConnect: "details" } }));
    expect(await title(T.region.title)).toBeVisible();
    expect(box.state.page).toBe("details");
    fireEvent(window, new PopStateEvent("popstate", { state: { twConnect: "which" } }));
    expect(await title(T.account.title)).toBeVisible();
    expect(await title(T.account.title)).toHaveFocus();
  });

  it("stays on the page with the step's own words when the step refuses, or when the tool says no page of AWS", async () => {
    const { answers } = standIn({ start: { page: "intro" }, noPage: true });
    let refuse = true;
    const post = answers[`POST ${STEP_URL}`] as (u: string, b: unknown) => { status?: number; body: unknown };
    mockApi({ ...answers, [`POST ${STEP_URL}`]: (u: string, b: unknown) => refuse ? { status: 409, body: { error: "Setup is open in another window." } } : post(u, b) });
    openAt("/first-run");
    await toS3();
    await press(T.may.next);
    expect(await screen.findByRole("alert")).toHaveTextContent("Setup is open in another window.");
    expect(screen.getByRole("heading", { level: 1, name: T.may.title })).toBeVisible();
    refuse = false;
    await press(T.may.next);
    await title(T.region.title);
    vi.spyOn(save, "file").mockResolvedValue();
    await press(T.region.next);
    await long();
    await press("Open CloudFormation in AWS");
    expect(await screen.findByRole("alert")).toHaveTextContent(NOT_AVAILABLE);
    expect(gone).not.toHaveBeenCalled();
    expect(opened).not.toHaveBeenCalled();
    expect(shut).toHaveBeenCalledTimes(1); // the empty tab is not left open
  });
});

describe("what the step sends", () => {
  it("is read with care: a part left out is the empty start", () => {
    const at = { tool: "buckets", id: "aws-connect" };
    expect(readReply(null, at).state).toEqual({ page: "intro", path: "have", region: "", upload: "",
      returned: null, pasted: false, checks: null, aws_answer: "", other: false, account_checked: false });
    // Before its account matched, a pasted value has no account number: what came back is still there, without one.
    expect(readReply({ state: { returned: { region: "us-east-1", stack: "tidewater" }, pasted: true } }, at).state)
      .toMatchObject({ returned: { account: "", region: "us-east-1", stack: "tidewater" }, pasted: true });
    expect(readReply({ state: { returned: { account: "44", region: "us-east-1" } } }, at).state.returned).toEqual({ account: "", region: "us-east-1", stack: "tidewater" });
    // The button leads to AWS's own page and nowhere else.
    expect(readReply({ state: { upload: UPLOAD } }, at).state.upload).toBe(UPLOAD);
    expect(readReply({ state: { upload: "https://example.com/cloudformation/home?x" } }, at).state.upload).toBe("");
    for (const bad of ["javascript:alert(1)", "http://us-east-1.console.aws.amazon.com/cloudformation/home?x", "https://us-east-1.console.aws.amazon.com.example.com/cloudformation/home?x", 7])
      expect(uploadPage(bad)).toBe("");
    expect(readReply({ state: { returned: { ...BACK, stack: "files-1" } } }, at).state.returned).toEqual({ ...BACK, stack: "files-1" });
    expect(readReply({ state: { returned: { ...BACK, stack: "<b>" } } }, at).state.returned).toEqual({ ...BACK, stack: "tidewater" });
    const odd = readReply({ open: 7, field_errors: { value: "No.", email: 3 }, state: { page: "nowhere", path: 7, returned: { account: "44" }, aws_answer: "AWS said no",
      checks: [{ ok: "yes" }, null, { ok: null, words: "Not tried." }] } }, at);
    expect(odd.state).toMatchObject({ page: "intro", path: "have", returned: null, checks: [{ ok: false }, { ok: null, words: "Not tried." }], aws_answer: "AWS said no" });
    expect(odd).toMatchObject({ open: undefined, fieldErrors: { value: "No." } });
    expect(readReply({ state: { returned: BACK, other: true } }, at)).toMatchObject({ state: { returned: BACK, other: true } });
  });

  it("writes an account number out as AWS does", () => {
    expect(inFours(ACCOUNT)).toBe("4444 5555 6666");
  });
});

describe("giving AWS the setup file", () => {
  it("the window's title is setup's own, so the example's title does not stay after the example is left", async () => {
    document.title = "Example data · Tidewater";
    open({ start: { page: "aws" } });
    await long();
    await waitFor(() => expect(document.title).toBe("Let Tidewater manage Amazon S3 · Tidewater"));
  });

  it("the download is remembered for this tab and these answers, so Back from AWS does not ask for it again", async () => {
    vi.spyOn(save, "file").mockResolvedValue();
    open({ start: { page: "aws" } });
    await long();
    await press(C.aws.download);
    await screen.findByRole("button", { name: T.confirm.again });
    cleanup();
    open({ start: { page: "aws" } });
    await long();
    expect(await screen.findByRole("button", { name: T.confirm.again })).toBeVisible();
    expect(screen.getByRole("button", { name: "Open CloudFormation in AWS" })).toBeEnabled();
    cleanup();
    open({ start: { page: "aws", region: "eu-west-1" } }); // other answers make another file
    await long();
    expect(await screen.findByRole("button", { name: C.aws.download })).toBeVisible();
    expect(screen.getByRole("button", { name: "Open CloudFormation in AWS" })).toBeEnabled();
  });

  it("a file that cannot be had is said on the page, in the tool's words, and nothing is saved", async () => {
    const made = vi.fn();
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: made }));
    open({ start: { page: "aws" }, noFile: "This computer has no certificate yet." });
    await long();
    await press(C.aws.download);
    expect(await screen.findByRole("alert")).toHaveTextContent("This computer has no certificate yet.");
    expect(made).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: C.aws.download })).toBeVisible();
    expect(screen.getByRole("button", { name: "Open CloudFormation in AWS" })).toBeEnabled();
  });

  it("names the stack as AWS's value names it, when the test says no", async () => {
    const back = { ...BACK, stack: "files-for-tidewater" };
    open({ start: { page: "confirm", returned: back }, refuse: true });
    await title(T.yes.title);
    await yes();
    await title(C.done.failTitle);
    expect(document.body).toHaveTextContent("Choose the stack files-for-tidewater");
  });

  it("a pasted value of the second kind, with its stack's name, is taken too", async () => {
    open({ start: { page: "paste" } });
    await title(C.paste.title);
    await userEvent.type(screen.getByLabelText(C.paste.label), VALUE_2);
    await userEvent.type(screen.getByLabelText(T.number.label), ACCOUNT);
    await press(C.paste.test);
    await isOn();
    expect(VALUE).toMatch(/^tidewater-connect:1:/);
  });
});
