import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt as open, type Answer } from "@/components/blocks/ops-testkit";
import { SETUP_OVER } from "@/pages/first-run/Nudge";
import { AWS_ON } from "./AwsOnBox";
import { PATH as PATH_NAMES, stepOf, type PathPage } from "./path";

// The first setup's path: the frame with its one bar, who is taken to the sign-in part from which address, and the green box after
// AWS sign-in was turned on. first_setup is the server's word; its rule is tested in tests/test_setup_path.py.

const CHOICE = "/api/v1/signin-choice", IC = "/api/v1/identity-center";
const ASK = { choice: null, aws_ready: false, on: false, from_settings: false, problem: "", next: "/app/first-run#start", first_setup: true };
const OVER = { ...ASK, choice: "password", first_setup: false };
const NEW = { base: "", address: "https://console.test", file_saved: false, tested: null, on: false, group: "", has_admin: false,
  last_test: null, from_settings: false, provider: "identity-center" };
const STEP = { tool: "buckets", tool_name: "Amazon S3", id: "a", title: "Step a", description: "", skippable: false, fields: [], state: "pending", made: [] };
const RUN = { phase: "steps", console_steps: [], steps: [STEP], waiting: [], current: { tool: "buckets", id: "a" }, pending: 1 };
const answers = (choice: Answer, more: Record<string, Answer> = {}) => mockApi({
  "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/setup": { authenticator: false },
  "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0 }, "/api/v1/setup/steps/buckets/a": { step: STEP, answer: { status: "waiting", made: [], view: { heading: "Step a" } } },
  [IC]: NEW, [CHOICE]: choice, ...more });
const path = () => window.location.pathname.replace(/(.)\/$/, "$1");
const menu = () => screen.queryByRole("navigation", { name: "Main" });
const openAt = (to: string) => open(to, true);   // a browser that never saw this console
/** To another page without loading the app again, as a link does. */
const press = (to: string) => { window.history.pushState({}, "", "/app" + to); fireEvent.popState(window); };

beforeEach(() => { sessionStorage.setItem("tw_first_run_shown", "1"); localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

describe("the frame", () => {
  it("has one bar and says which step of how many it is, by its name", async () => {
    answers({ ...ASK, choice: "aws" }, { "/api/v1/setup/choices": { v: 1, mark: "1", admin: "admin", tools: [], signin: "aws", signin_fixed: false, confirmed: null, begun: true, each: {} }, "/api/v1/setup/aws-account": { number: "444455556666" } });
    openAt("/sign-in/add");
    expect(await screen.findByText(/^Step \d+ of \d+ · /)).toHaveTextContent(PATH_NAMES.add);
    expect(menu()).toBeNull();
  });
  it("counts a tool from the first page on, as the server's own page does, and one page less only after the answer \"no tool\"", async () => {
    const choices = { v: 1, mark: "1", admin: "admin", tools: [] as string[], signin: "admin", signin_fixed: false, confirmed: null as string | null, begun: true, each: {} };
    const at = async (tools: string[], picked: string[] | null) => {
      answers({ ...ASK, choice: "password" }, { "/api/v1/setup/choices": { ...choices, tools }, "/api/v1/setup/tools": { picked, next: null } });
      const { unmount } = open("/sign-in/choose", true);
      const said = (await screen.findByText(/^Step \d+ of \d+ · /)).textContent;
      unmount();
      return said;
    };
    expect(await at([], null)).toMatch(/^Step 4 of 9 · /);
    expect(await at(["s3"], ["s3"])).toMatch(/^Step 4 of 9 · /);
    expect(await at([], [])).toMatch(/^Step 4 of 8 · /);
  });
  it("counts the pages of each way through", () => {
    const n = (page: PathPage, aws: boolean, root: boolean, tools = true) => stepOf(page, { aws, root, tools });
    expect(n("install", false, false)?.n).toBe(1);
    expect(n("account", true, false)!.n).toBeLessThan(n("how", true, false)!.n);
    expect(n("admins", true, false)!.n).toBeLessThan(n("tools", true, false)!.n);
    expect(n("tools", true, true)!.of).toBe(n("tools", true, false)!.of + 2);   // turning it on, and adding yourself
    expect(n("ready", false, false)!.n).toBe(n("ready", false, false)!.of);
  });
});

describe("who is taken to the sign-in part", () => {
  const PATH = "/app/sign-in/choose";
  const viewer = { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"] } }, sample = { "/api/v1/me": { ...ADMIN_ME, sample: true } };
  const inside = ["/", "/p/lamps/lamps", "/first-run", "/settings/sign-in", "/settings/people", "/settings/tags", "/no-such-page"];
  const rows: [string, Answer, Record<string, Answer>, string[], string | null][] = [
    ["a new console", ASK, {}, inside, PATH],
    ["a new console, the pages let through", ASK, {}, ["/settings/aws", "/settings/appearance", "/signed-in", "/sign-in/choose"], null],
    ["skipped", OVER, {}, inside, null],
    ["AWS is on", { ...OVER, choice: "aws", on: true, aws_ready: true }, {}, inside, null],
    ["a tool connected, nobody ever chose", { ...ASK, first_setup: false }, {}, inside, null],
    ["named in the settings file", { ...OVER, choice: "aws", from_settings: true }, {}, inside, null],
    ["a server that does not say it", { ...ASK, first_setup: undefined }, {}, inside, null],
    ["a viewer", ASK, viewer, inside, null],
    ["sample mode", ASK, sample, inside, null],
    ["the choice cannot be read", () => ({ status: 500, body: { error: "Broken." } }), {}, inside, null],
    ["no such address on the server", () => ({ status: 404, body: { error: "not found" } }), {}, inside, null],
  ];
  it.each(rows.flatMap(([who, choice, more, from, to]) => from.map((f) => [who, f, to ?? "/app" + f, choice, more] as const)))("%s: %s", async (_who, from, to, choice, more) => {
    const calls = answers(choice, more);
    openAt(from);
    await waitFor(() => expect(calls.some((c) => c.url === "/api/v1/me") || from === "/signed-in").toBe(true));
    await waitFor(() => { expect(path()).toBe(to.replace(/(.)\/$/, "$1")); expect(screen.queryByText("Loading the page…")).toBeNull(); });
    await new Promise((r) => setTimeout(r, 30));   // nothing moves the person after that
    expect(path()).toBe(to.replace(/(.)\/$/, "$1"));
    if (to === PATH) expect(menu()).toBeNull();
  });

  it("goes on at the page they were on", async () => {
    localStorage.setItem("tw_sign_in_place", JSON.stringify({ fits: "alone", page: "turn-on" }));
    answers({ ...ASK, choice: "aws" });
    openAt("/");
    await waitFor(() => expect(path()).toBe("/app/sign-in/turn-on"));
  });

  it("shows the loading line while the choice is read, never the page first", async () => {
    let answer = () => {};
    const kept = new Promise<void>((r) => { answer = r; });
    answers(ASK);
    const real = window.fetch;
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => { if (url === CHOICE) await kept; return real(url, init); });
    openAt("/");
    await waitFor(() => expect(screen.getByText("Loading the page…")).toBeVisible());
    await new Promise((r) => setTimeout(r, 50));
    expect(menu()).toBeNull();
    expect(path()).toBe("/app");
    answer();
    await waitFor(() => expect(path()).toBe(PATH));
  });

  it("a browser that remembers the setup as over draws the menu at once, and still goes where the server says", async () => {
    answers(OVER);
    const { unmount } = open("/");
    expect(menu()).not.toBeNull();
    unmount();
    answers(ASK);   // the console was made anew at the same address
    open("/");
    await waitFor(() => expect(path()).toBe(PATH));
    expect(localStorage.getItem(SETUP_OVER)).toBeNull();
  });

  it("holds on every page change, and Back does not loop", async () => {
    answers(ASK);
    openAt("/settings/appearance");
    await waitFor(() => expect(menu()).not.toBeNull());
    for (const to of ["/", "/settings/people", "/"]) {
      press(to);
      await waitFor(() => expect(path()).toBe(PATH));
    }
    window.history.back();   // the address that led here was replaced, so this is a page of the path again
    await new Promise((r) => setTimeout(r, 100));
    expect(path()).toBe(PATH);
    expect(await screen.findByRole("heading", { level: 1 })).toBeVisible();
  });

  it("a second tab is let through after a skip in the first", async () => {
    let choice: unknown = ASK;
    answers(() => ({ body: choice }));
    openAt("/");
    await waitFor(() => expect(path()).toBe(PATH));
    choice = OVER;   // in the other tab
    press("/");
    await waitFor(() => expect(menu()).not.toBeNull());
    expect(path()).toBe("/app");
  });

  it("tools' steps do not open by themselves before the sign-in part is over", async () => {
    sessionStorage.clear();
    answers(ASK, { "/api/v1/setup/steps": RUN });
    openAt("/settings/appearance");
    await waitFor(() => expect(menu()).not.toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(path()).toBe("/app/settings/appearance");
  });
});

describe("the sign-in pages", () => {
  it.each(["choose", "main"])("/sign-in/%s is outside the menu", async (page) => {
    answers(OVER);
    openAt("/sign-in/" + page);
    expect(await screen.findByRole("heading", { level: 1 })).toBeVisible();
    expect(menu()).toBeNull();
  });
  it("say why when who is signed in cannot be read", async () => {
    answers(ASK, { "/api/v1/me": () => ({ status: 500, body: { error: "Something broke." } }) });
    openAt("/sign-in/main");
    expect(await screen.findByText("Something broke.")).toBeVisible();
  });
});

describe("AWS is on", () => {
  const openOn = (to: string) => { openAt("/sign-in/choose"); window.history.pushState({ usr: { awsOn: true }, key: "x", idx: 1 }, "", "/app" + to); fireEvent.popState(window, { state: window.history.state }); };
  const box = () => screen.queryByText(AWS_ON.title);
  it("is said on Home, once", async () => {
    answers({ ...OVER, choice: "aws", on: true });
    openOn("/");
    expect(await screen.findByText(AWS_ON.title)).toBeVisible();
    expect(screen.getByText(AWS_ON.line)).toBeVisible();
    await waitFor(() => expect((window.history.state as { usr?: unknown }).usr ?? null).toBeNull());
    expect(box()).not.toBeNull();
    press("/settings/appearance");
    await waitFor(() => expect(box()).toBeNull());
    press("/");
    await waitFor(() => expect(path()).toBe("/app"));
    expect(box()).toBeNull();
  });
  it("is said over the tools' steps, and goes with the first step", async () => {
    let at = "a";
    const B = { ...STEP, id: "b", title: "Step b" };
    answers({ ...OVER, choice: "aws", on: true }, { "/api/v1/setup/steps": () => ({ body: { ...RUN, steps: [{ ...STEP, state: at === "a" ? "pending" : "done" }, B], current: { tool: "buckets", id: at } } }),
      "POST /api/v1/setup/steps/buckets/a": () => { at = "b"; return { body: { step: { ...STEP, state: "done" }, answer: { status: "done", made: [], view: {} } } }; },
      "/api/v1/setup/steps/buckets/b": { step: B, answer: { status: "waiting", made: [], view: { heading: "Step b" } } } });
    openOn("/first-run#start");
    expect(await screen.findByRole("heading", { name: "Step a" })).toBeVisible();
    expect(box()).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByRole("heading", { name: "Step b" })).toBeVisible();
    expect(box()).toBeNull();
  });
  it("is not said to anyone else", async () => {
    answers(OVER);
    openAt("/");
    await waitFor(() => expect(menu()).not.toBeNull());
    expect(box()).toBeNull();
  });
});
