import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { W } from "./words";

// The first run's pages (docs/tool-steps.md): the progress list, a tool's step, Back, Skip, Continue, Try again,
// the help text for an AI assistant, the done page, and the visit after a tool was installed.

const STEP = (id: string, more: Record<string, unknown> = {}) => ({ tool: "buckets", tool_name: "Amazon S3", id, title: `Step ${id}`,
  description: `About ${id}.`, skippable: false, fields: [], state: "pending", made: [], ...more });
const OWN = [{ id: "setup-code", state: "done" }, { id: "owner", state: "done" }];
const RUN = (steps: unknown[], current: unknown, more: Record<string, unknown> = {}) =>
  ({ phase: current ? "steps" : "done", console_steps: OWN, steps, waiting: [], current, pending: current ? 1 : 0, ...more });
const URL = "/api/v1/setup/steps/buckets";
const BASE = { "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/plugins/now": { lines: [] } };

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("the step shell", () => {
  it("with no tool installed ends on the done page with how to add one", async () => {
    mockApi({ "/api/v1/setup/steps": RUN([], null) });
    openAt("/first-run");
    expect(await screen.findByRole("heading", { name: W.doneTitle })).toBeVisible();
    expect(screen.getByText(W.noToolsCommand)).toBeVisible();
    const list = screen.getByRole("list", { name: "Setup steps" });
    expect(within(list).getByText("Setup code")).toBeVisible();
    expect(within(list).getByText("Your sign-in")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.openConsole }));
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
  });

  it("a new setup with no step here goes on to Home, where each tool has its own page", async () => {
    mockApi({ "/api/v1/setup/steps": RUN([], null) });
    openAt("/first-run#start");
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
  });

  it("names each step of the list by its title, not by its number", async () => {
    mockApi({ "/api/v1/setup/steps": RUN([STEP("aws", { title: "Connect AWS" }), STEP("b", { title: "AWS changes" })],
      { tool: "buckets", id: "aws" }) });
    openAt("/first-run");
    const list = await screen.findByRole("list", { name: "Setup steps" });
    expect(within(list).getByRole("button", { name: "Connect AWS" })).toBeVisible();
    expect(within(list).getByRole("button", { name: "AWS changes" })).toBeInTheDocument();
    expect(within(list).queryByRole("button", { name: /^\d/ })).toBeNull();
  });

  it("runs a tool's step: its view, fields, Continue, then the next step", async () => {
    let done = false;
    const calls = mockApi({
      "/api/v1/setup/steps": () => ({ body: done ? RUN([STEP("a", { state: "done" }), STEP("b")], { tool: "buckets", id: "b" })
        : RUN([STEP("a"), STEP("b")], { tool: "buckets", id: "a" }) }),
      [`${URL}/a`]: { step: { tool: "buckets", id: "a", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: {
        heading: "Name the project", lead: "A made-up step.", continue_label: "Save it", note: "You can change it later.",
        details: "made-up details", fields: [{ key: "keep", label: "Keep notes", kind: "choice", default: "never",
          options: [{ value: "never", label: "Never" }, { value: "30d", label: "30 days", hint: "S3 does it" }] },
        { key: "name", label: "Project name", kind: "text", help: "Plain words." }] } } },
      [`POST ${URL}/a`]: () => { done = true; return { body: { step: { tool: "buckets", id: "a", state: "done", made: [] },
        answer: { status: "done", made: [], view: {} } } }; },
      [`${URL}/b`]: { step: { tool: "buckets", id: "b", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: { heading: "Second" } } },
    });
    openAt("/first-run");
    expect(await screen.findByRole("heading", { name: "Name the project" })).toBeVisible();
    expect(screen.getByLabelText("Keep notes")).toHaveValue("never");
    expect(screen.getByText("Details")).toBeVisible();
    await userEvent.type(screen.getByLabelText("Project name"), "photos");
    await userEvent.click(screen.getByRole("button", { name: "Save it" }));
    const sent = calls.find((c) => c.method === "POST");
    expect(sent?.body).toEqual({ action: "start", input: { keep: "never", name: "photos" } });
    expect(await screen.findByRole("heading", { name: "Second" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.back }));
    expect(await screen.findByText(W.stepDone)).toBeVisible();
  });

  it("long choices are rows that show all their words, not a list box that cuts them off", async () => {
    const field = { key: "level", label: "What it may do", kind: "choice", default: "basic", options: [{ value: "look", label: "View", hint: "See pots, glazes and firings. It changes nothing." },
      { value: "basic", label: "Look, light and cool (suggested)", hint: "Also lighting, cooling and resting by itself." }] };
    const calls = mockApi({
      "/api/v1/setup/steps": RUN([STEP("c")], { tool: "buckets", id: "c" }),
      [`${URL}/c`]: { step: { tool: "buckets", id: "c", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: { heading: "Pick", fields: [field] } } },
      [`POST ${URL}/c`]: { step: { tool: "buckets", id: "c", state: "pending", made: [] }, answer: { status: "waiting", made: [],
        view: { heading: "Pick", fields: [field], field_errors: { level: "Pick one of the two." } } } },
    });
    openAt("/first-run");
    const group = await screen.findByRole("radiogroup", { name: "What it may do" });
    expect(within(group).getByText("See pots, glazes and firings. It changes nothing.")).toBeVisible();
    expect(within(group).getByRole("radio", { name: /^Look, light and cool/ })).toBeChecked();
    expect(screen.queryByRole("combobox")).toBeNull();
    await userEvent.click(within(group).getByRole("radio", { name: /^View/ }));
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ action: "start", input: { level: "look" } });
    await waitFor(() => expect(screen.getByRole("radiogroup")).toHaveFocus());   // the problem is where the cursor is
    expect(screen.getByRole("radiogroup")).toHaveAccessibleDescription("Pick one of the two.");
  });

  it("shows what was made when a step was partly done, and Try again carries on", async () => {
    const calls = mockApi({
      "/api/v1/setup/steps": RUN([STEP("c", { state: "partly-done", made: ["A limited role"] })], { tool: "buckets", id: "c" }),
      [`${URL}/c`]: { step: { tool: "buckets", id: "c", state: "partly-done", made: ["A limited role"] }, answer: { status: "partly-done",
        made: ["A limited role"], view: { heading: "One change didn’t go through", error: "AWS said no to the access log bucket.",
          help_topic: "refused", details: "AccessDenied", items: [{ label: "A limited role", state: "made" },
            { label: "A bucket for access logs", state: "failed", text: "Records who used your buckets." }], cost: "Free" } } },
      [`POST ${URL}/c`]: { step: { tool: "buckets", id: "c", state: "partly-done", made: ["A limited role"] },
        answer: { status: "working", made: [], view: { poll: true } } },
      "POST /api/v1/setup/help": { text: "I’m setting up Tidewater for Amazon S3." },
    });
    openAt("/first-run");
    expect(await screen.findByText("AWS said no to the access log bucket.")).toBeVisible();
    expect(screen.getByText(W.partly)).toBeVisible();
    expect(screen.getByText(W.notMade)).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.ai.button }));
    expect(await screen.findByText("I’m setting up Tidewater for Amazon S3.")).toBeVisible();
    const help = calls.find((c) => c.url === "/api/v1/setup/help");
    expect(help?.body).toEqual({ topic: "refused", tool: "buckets", error: "AccessDenied" });
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: W.tryAgain }));
    expect(calls.find((c) => c.method === "POST" && c.url === `${URL}/c`)?.body).toEqual({ action: "retry", input: {} });
  });

  it("the help text that could not be read: says so, and the next press asks again", async () => {
    let fails = true;
    mockApi({
      "/api/v1/setup/steps": RUN([STEP("c")], { tool: "buckets", id: "c" }),
      [`${URL}/c`]: { step: { tool: "buckets", id: "c", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: { heading: "Pick", help_topic: "refused" } } },
      "POST /api/v1/setup/help": () => (fails ? { status: 500, body: { error: "The made-up help is away." } } : { body: { text: "I’m setting up Tidewater for Amazon S3." } }),
    });
    openAt("/first-run");
    await userEvent.click(await screen.findByRole("button", { name: W.ai.button }));
    expect(await screen.findByText(/The made-up help is away/)).toBeVisible();
    fails = false;
    await userEvent.keyboard("{Escape}");
    await userEvent.click(screen.getByRole("button", { name: W.ai.button }));
    expect(await screen.findByText("I’m setting up Tidewater for Amazon S3.")).toBeVisible();
  });

  it("when a tool needs its sign-in again, says why and takes the person there, then back", async () => {
    let at = "changes"; // changes: the sign-in is gone; signin: opened again; after: signed in again
    const S = () => [STEP("signin", { state: at === "signin" ? "pending" : "done" }), STEP("changes")];
    mockApi({
      "/api/v1/setup/steps": () => ({ body: RUN(S(), { tool: "buckets", id: at === "signin" ? "signin" : "changes" }) }),
      [`${URL}/changes`]: () => {
        if (at === "after") return { body: { step: { tool: "buckets", id: "changes", state: "pending", made: [] },
          answer: { status: "waiting", made: [], view: { heading: "What do you need?" } } } };
        at = "signin";
        return { body: { step: { tool: "buckets", id: "changes", state: "pending", made: [] }, back: { tool: "buckets", id: "signin" },
          answer: { status: "waiting", made: [], view: { heading: "Connect to AWS again", lead: "The sign-in ran out.", continue_label: "Connect again" } } } };
      },
      [`${URL}/signin`]: { step: { tool: "buckets", id: "signin", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: { heading: "Sign in here" } } },
      [`POST ${URL}/signin`]: () => { at = "after"; return { body: { step: { tool: "buckets", id: "signin", state: "done", made: [] },
        answer: { status: "done", made: [], view: {} } } }; },
    });
    openAt("/first-run");
    expect(await screen.findByText("The sign-in ran out.")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Connect again" }));
    expect(await screen.findByRole("heading", { name: "Sign in here" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: "What do you need?" })).toBeVisible();
    expect(screen.queryByText("The sign-in ran out.")).toBeNull();
  });

  it("sends back the tool's own values as it last gave them, and what the person picked", async () => {
    const field = { key: "logs", label: "Keep a log?", kind: "choice", default: "no", options: [{ value: "no", label: "No" }, { value: "yes", label: "Yes" }] };
    const say = (view: unknown, status = "waiting") => ({ step: { tool: "buckets", id: "c", state: "pending", made: [] }, answer: { status, made: [], view } });
    let plan = "one";
    const calls = mockApi({
      "/api/v1/setup/steps": RUN([STEP("c")], { tool: "buckets", id: "c" }),
      [`${URL}/c`]: () => ({ body: say({ heading: `List ${plan}`, fields: [field], values: { logs: "no", plan } }) }),
      [`POST ${URL}/c`]: () => { plan = "two"; return { body: say({ heading: "Looking", poll: true }, "working") }; },
    });
    openAt("/first-run");
    expect(await screen.findByRole("heading", { name: "List one" })).toBeVisible();
    await userEvent.selectOptions(screen.getByLabelText("Keep a log?"), "yes");
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: "List two" }, { timeout: 5000 })).toBeVisible();   // found by asking again
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    const sent = calls.filter((c) => c.method === "POST" && c.url === `${URL}/c`).map((c) => (c.body as { input: unknown }).input);
    expect(sent).toEqual([{ logs: "yes", plan: "one" }, { logs: "yes", plan: "two" }]);
  });

  it("skips a step that may be skipped, and says a refusal in plain words", async () => {
    const calls = mockApi({
      "/api/v1/setup/steps": RUN([STEP("d", { skippable: true })], { tool: "buckets", id: "d" }, {
        waiting: [{ tool: "late", name: "Late tool", why: "waiting" }, { tool: "odd", name: "Odd tool", why: "refused" }] }),
      [`${URL}/d`]: { step: { tool: "buckets", id: "d", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: {} } },
      [`POST ${URL}/d/skip`]: () => ({ status: 409, body: { error: "This step cannot be skipped." } }),
    });
    openAt("/first-run");
    expect(await screen.findByText(W.waitingTool("Late tool"))).toBeVisible();
    expect(screen.getByText(W.refusedTool("Odd tool"))).toBeVisible();
    expect(await screen.findByRole("heading", { name: "Step d" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.skip }));
    expect(await screen.findByText("This step cannot be skipped.")).toBeVisible();
    expect(calls.some((c) => c.url === `${URL}/d/skip`)).toBe(true);
  });

  it("a tool's refused questions keep every other answer", async () => {
    const view = { heading: "Name the project", fields: [{ key: "keep", label: "Keep notes", kind: "choice", default: "never",
      options: [{ value: "never", label: "Never" }, { value: "30d", label: "30 days" }] }, { key: "name", label: "Project name", kind: "text" },
    { key: "owner", label: "Who runs it", kind: "text" }] };
    const step = (v: unknown) => ({ step: { tool: "buckets", id: "a", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: v } });
    mockApi({ "/api/v1/setup/steps": RUN([STEP("a")], { tool: "buckets", id: "a" }), [`${URL}/a`]: step(view),
      [`POST ${URL}/a`]: step({ ...view, values: { keep: "", name: "Photos!", owner: "" }, field_errors: { name: "Small letters only." } }) });
    openAt("/first-run");
    await userEvent.type(await screen.findByLabelText("Project name"), "Photos!");
    await userEvent.type(screen.getByLabelText("Who runs it"), "Robin");
    await userEvent.selectOptions(screen.getByLabelText("Keep notes"), "30d");
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByText("Small letters only.")).toBeVisible();
    await waitFor(() => expect(screen.getByLabelText("Project name")).toHaveFocus());
    expect(screen.getByLabelText("Project name")).toHaveValue("Photos!");
    expect(screen.getByLabelText("Who runs it")).toHaveValue("Robin");
    expect(screen.getByLabelText("Keep notes")).toHaveValue("30d");
  });

  it("before the owner exists sends to setup", async () => {
    mockApi({ "/api/v1/setup/steps": { phase: "owner", setup: "/signin/setup" } });
    const go = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign: go, pathname: "/app/first-run" });
    openAt("/first-run");
    await userEvent.click(await screen.findByRole("button", { name: W.toSetup }));
    expect(go).toHaveBeenCalledWith("/signin/setup");
  });

  it("says when where setup stands cannot be read", async () => {
    mockApi({ "/api/v1/setup/steps": () => ({ status: 500, body: { error: "Something broke." } }) });
    openAt("/first-run");
    expect(await screen.findByText("Something broke.")).toBeVisible();
  });
});

describe("no page without a way on", () => {
  const DONE = STEP("aws", { title: "Connect AWS", state: "done", made: ["AWS account Website (ending 6666)."] });
  const NEXT = STEP("changes", { title: "AWS changes" });

  it("Back to a finished step says what was made and has Continue", async () => {
    mockApi({ "/api/v1/setup/steps": RUN([DONE, NEXT], { tool: "buckets", id: "changes" }),
      [`${URL}/changes`]: { step: { tool: "buckets", id: "changes", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: { heading: "What do you need?" } } },
      [`${URL}/aws`]: { step: { tool: "buckets", id: "aws", state: "done", made: DONE.made }, answer: { status: "done", made: [], view: { heading: "AWS is connected" } } } });
    openAt("/first-run");
    await screen.findByRole("heading", { name: "What do you need?" });
    await userEvent.click(screen.getByRole("button", { name: W.back }));
    expect(await screen.findByText(DONE.made[0])).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: "What do you need?" })).toBeVisible();
  });

  it("a page that makes things stays when it is finished, with each item made, until Continue", async () => {
    let done = false;
    const state = () => (done ? "done" : "pending");
    mockApi({ "/api/v1/setup/steps": () => ({ status: 200, body: done ? { ...RUN([{ ...NEXT, state: "done", made: ["A key"] }], null), phase: "done" } : RUN([NEXT], { tool: "buckets", id: "changes" }) }),
      [`${URL}/changes`]: () => ({ status: 200, body: { step: { tool: "buckets", id: "changes", state: state(), made: [] }, answer: done
        ? { status: "done", made: ["A key"], view: { heading: "AWS is set up" } }
        : { status: "working", made: [], view: { heading: "Making it", poll: true, items: [{ label: "A key", state: "making" }, { label: "A role", state: "waiting" }] } } } }) });
    openAt("/first-run");
    await screen.findByRole("heading", { name: "Making it" });
    done = true;
    expect(await screen.findByRole("heading", { name: "AWS is set up" }, { timeout: 4000 })).toBeVisible();
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getAllByText(W.made)).toHaveLength(2);
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: W.doneTitle })).toBeVisible();
    expect(screen.getByText("A key")).toBeVisible();   // the last page says what was set up
  });
});

describe("after a tool is installed", () => {
  it("the console team is taken to its steps once per browser session", async () => {
    mockApi({ ...BASE, "/api/v1/me": { ...ADMIN_ME, identity: "identity-center" },
      "/api/v1/setup/steps": RUN([STEP("e")], { tool: "buckets", id: "e" }),
      [`${URL}/e`]: { step: { tool: "buckets", id: "e", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: {} } } });
    openAt("/");
    expect(await screen.findByRole("heading", { name: "Step e" })).toBeVisible();
    expect(window.location.pathname).toBe("/app/first-run");
    expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1");
  });

  it("Back to the console opens Home, sends nothing and is not sent back into setup", async () => {
    const calls = mockApi({ ...BASE, "/api/v1/me": { ...ADMIN_ME, identity: "identity-center" },
      "/api/v1/setup/steps": RUN([STEP("e")], { tool: "buckets", id: "e" }),
      [`${URL}/e`]: { step: { tool: "buckets", id: "e", state: "pending", made: [] }, answer: { status: "waiting", made: [], view: {} } } });
    openAt("/first-run");
    expect(await screen.findByRole("heading", { name: "Step e" })).toBeVisible();
    await userEvent.click(screen.getByRole("link", { name: W.toConsole }));
    expect(await screen.findByTestId("setup-left")).toBeVisible(); // Home, with the way back into setup
    expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1");
    expect(window.location.pathname + window.location.hash).toMatch(/^\/app\/?$/);
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  });

  it("setup is not asked for on the pages of an admin who is not the owner: the answer would be a refusal", async () => {
    sessionStorage.removeItem("tw_first_run_shown");
    const calls = mockApi({ ...BASE, "/api/v1/me": { ...ADMIN_ME, identity: "identity-center", runs_setup: false },
      "/api/v1/setup/steps": () => ({ status: 403, body: { error: "Only the console's owner can run setup." } }) });
    openAt("/");
    expect(await screen.findByText("Nothing needs you right now.")).toBeVisible();
    expect(calls.filter((c) => c.url.startsWith("/api/v1/setup/steps"))).toEqual([]);
    expect(screen.queryByTestId("setup-left")).toBeNull();
  });

  it("Back to the console opened in a new tab, which has no mark of its own, is not sent into setup either", async () => {
    mockApi({ ...BASE, "/api/v1/me": { ...ADMIN_ME, identity: "identity-center" }, "/api/v1/setup/steps": RUN([STEP("e")], { tool: "buckets", id: "e" }) });
    openAt("/#from-setup");
    expect(await screen.findByTestId("setup-left")).toBeVisible();
    expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1");
    expect(window.location.pathname + window.location.hash).toMatch(/^\/app\/?$/);
  });

  it("there is no way to the console before its own sign-in is made", async () => {
    mockApi({ "/api/v1/setup/steps": { phase: "owner", setup: "/signin/setup" } });
    openAt("/first-run");
    expect(await screen.findByText(W.notReady)).toBeVisible();
    expect(screen.queryByRole("link", { name: W.toConsole })).toBeNull();
  });

  it("nobody is moved when nothing is pending", async () => {
    mockApi({ ...BASE, "/api/v1/setup/steps": RUN([], null) });
    openAt("/");
    await waitFor(() => expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1"));
    expect(window.location.pathname).toBe("/app/");
  });
});
