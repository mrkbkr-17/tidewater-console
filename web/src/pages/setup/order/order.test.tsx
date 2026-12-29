import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { STEP_URL, TOOL } from "@/pages/first-run/connect-stand-in";
import { toolPath } from "@/lib/tool-page";
import { fromSetup } from "@/pages/setup/budget/state";
import { B } from "@/pages/setup/budget/words";
import { EC2, TOOLS, toolsStandIn } from "@/pages/setup/tools/stand-in";
import { CHOICES, FACTS, INSTALL, placeOf, type Choices } from "./state";
import { E, O } from "./words";

// The first setup in the new order: everything is chosen, then confirmed, and only then something happens. The pages of the other parts
// (setup/install, setup/choices) are plain buttons here, with the contract's properties; the server's half is made up.

vi.mock("@/pages/setup/install", () => ({
  ChooseTools: ({ onNext, onSkip, onBack }: { onNext: (ids: string[], picks: object) => void; onSkip: () => void; onBack: () => void }) => <><h1>Tools</h1><button onClick={onBack}>Back</button>
    <button onClick={() => onNext(["s3", "ec2"], { s3: { level: "basic" }, ec2: { level: "look" } })}>both</button><button onClick={() => onNext(["s3"], { s3: { level: "basic" } })}>one</button><button onClick={onSkip}>skip</button></>,
  InstallTools: ({ ids, onDone, onBack }: { ids: string[]; onDone: (ids: string[]) => void; onBack: () => void }) => <><h1>Install {ids.join()}</h1>
    <button onClick={() => { (window as unknown as { put: () => void }).put(); onDone(ids); }}>installed</button><button onClick={onBack}>back</button></>,
}));
const Check = ({ onConfirmed, onChange }: { onConfirmed: () => void; onChange: (what: string) => void }) => <><h1>Check</h1>
    <button onClick={() => { void fetch(CHOICES + "/confirm", { method: "POST", body: "{}" }).then(onConfirmed); }}>confirm</button>
    {["tools", "signin"].map((w) => <button key={w} onClick={() => onChange(w)}>{"change " + w}</button>)}</>;
vi.mock("@/pages/setup/choices/CheckChoices", () => ({ CheckChoices: (p: Parameters<typeof Check>[0]) => <Check {...p} />, CheckPage: () => null }));
vi.mock("@/pages/setup/choices", async (real) => ({
  ...(await real<typeof import("@/pages/setup/choices")>()),
  BesideChoices: ({ box, at, children }: { box: boolean; at?: string; children: ReactNode }) => <>{children}{box && <aside data-testid="box" data-at={at} />}</>,
  YourChoices: ({ at }: { at?: string }) => <aside data-testid="box" data-at={at} />,
}));

const LEVELS = [{ value: "look", title: "View", text: "It can change nothing.", allows: "" }, { value: "basic", title: "Operate", text: "Also on and off.", allows: "", suggested: true }];
const fact = (id: string, name: string, levels: unknown[], can: string) => ({ id, name, line: "", levels, can: [{ title: can, text: "" }], cant: [{ title: "See your AWS password", text: "" }],
  region: { question: "Which region should hold Tidewater’s role?", lead: "It still sees your servers." } });
const facts = { tools: [fact("s3", "Amazon S3", LEVELS.slice(1), "Create buckets"), fact("ec2", "Amazon EC2", LEVELS, "See your servers")] };

type Kept = Choices & { v: 1; admin: string };
/** kept: the choices on the server. signin: how the older parts of the server stand. installed: by the console's ids. */
function server(opts: { kept?: Partial<Kept>; signin?: Record<string, unknown>; installed?: string[]; tools?: Parameters<typeof toolsStandIn>[0]; more?: Record<string, Answer> } = {}) {
  const side = toolsStandIn({ entered: "444455556666", ...opts.tools }), installed = new Set(opts.installed ?? []);
  const kept: Kept = { v: 1, mark: "1", admin: "admin", tools: [], signin: "admin", each: {}, confirmed: null, ...opts.kept };
  const signin: Record<string, unknown> = { choice: null, aws_ready: false, on: false, from_settings: false, problem: "", next: "/app/first-run#start", first_setup: true, ...opts.signin };
  const isOn = (id: string) => side.box.on.has(id === "s3" ? TOOL : id) || (id === "s3" && side.s3.done);
  const say = () => ({ body: { ...kept, each: Object.fromEntries(kept.tools.map((id) => [id, { ...{ level: null, region: null, account: null }, ...kept.each[id], on: isOn(id) }])) } });
  const plugins = (side.answers["/api/v1/plugins"] as { plugins: { id: string; name: string }[] }).plugins;
  const there = () => plugins.filter((p) => installed.has(p.id));
  const older = side.answers[TOOLS] as () => { body: Record<string, unknown> };
  (window as unknown as { put: () => void }).put = () => { for (const id of kept.tools) installed.add(id === "s3" ? TOOL : id); };
  /** The install helper: a tool is there once `arrive` says so; else as `states` has it. */
  const states: Record<string, { state: string; reason?: string; detail?: string }> = {}, box = { here: true };
  const helper = () => { const tools = [["s3", "Amazon S3"], ["ec2", "Amazon EC2"]].map(([id, name]) => ({ id, name, package: "tidewater-" + id, ...(installed.has(id === "s3" ? TOOL : id) ? { state: "installed" } : states[id] ?? { state: "available" }) }));
    return { body: { here: box.here, running: tools.some((t) => ["waiting", "installing"].includes(t.state)), tools } }; };
  const arrive = (id: string) => { installed.add(id === "s3" ? TOOL : id); };
  const calls = mockApi({
    ...side.answers,
    "/api/v1/plugins": () => ({ body: { plugins: there(), registered: there().map(({ id, name }) => ({ id, name, state: "answering" })) } }),
    [TOOLS]: () => { const { body } = older(); return { body: { ...body, first_setup: signin.first_setup !== true && installed.size > 0 && body.first_setup } }; },
    "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0, waiting: [] }, [STEP_URL]: side.answers[STEP_URL], [EC2]: side.answers[EC2],
    "/api/v1/signin-choice": () => ({ body: signin }),
    "POST /api/v1/signin-choice": (_u: string, b: unknown) => { const { choice } = b as { choice: string }; Object.assign(signin, { choice, ...(choice === "password" ? { first_setup: false } : {}) }); return { body: signin }; },
    "/api/v1/identity-center": { base: "", address: "https://console.test", file_saved: false, tested: null, on: false, group: "", has_admin: false, last_test: null, from_settings: false, provider: "" },
    [CHOICES]: say,
    ["POST " + CHOICES + "/confirm"]: () => { kept.confirmed = "2026-12-26T20:00:00Z"; return say(); },
    [FACTS]: facts,
    [INSTALL]: helper, ["POST " + INSTALL]: (_u: string, b: unknown) => { for (const id of (b as { tools: string[] }).tools) states[id] = { state: "waiting" }; return { ...helper(), status: 202 }; },
    ["PATCH " + CHOICES]: (_u: string, b: unknown) => {
      const { each, without, ...rest } = b as Partial<Kept> & { without?: string[] };
      if (without) { kept.tools = kept.tools.filter((id) => !without.includes(id)); return say(); }
      Object.assign(kept, rest, { begun: true, mark: kept.mark + "1", confirmed: null });
      if (rest.tools && !rest.tools.length) side.box.picked = [];   // "Skip for now" is kept as an answer (setup_choices/store.py), and the header asks for it again on the next page
      for (const [id, one] of Object.entries(each ?? {})) kept.each = { ...kept.each, [id]: { ...kept.each[id], ...one } };
      return say();
    },
    ...opts.more,
  });
  return { ...side, kept, signin, calls, states, helper: box, arrive };
}
const where = () => window.location.pathname.replace(/^\/app/, "") + window.location.hash;
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));
/** Everything sent that is more than choosing. */
const done = (calls: Call[]) => calls.filter((c) => c.method !== "GET" && c.url !== CHOICES).map((c) => c.url.replace("/api/v1/", ""));
const ALL = { s3: { level: "basic", region: "us-east-1", account: null, on: false }, ec2: { level: "look", region: "us-west-2", account: null, on: false } };
const CHOSEN = { tools: ["s3", "ec2"], signin: "admin" as const, each: ALL }, OK = { ...CHOSEN, confirmed: "2026-12-26T20:00:00Z" };
const HOW = "How do you want to sign in from now on?";
const ACCOUNT_PAGE = "Which AWS account should Tidewater manage?";
const AT_TOOLS = { signin: { choice: "password", first_setup: false }, installed: [TOOL, "ec2"] };

beforeEach(() => { vi.stubGlobal("open", vi.fn(() => null)); URL.createObjectURL = vi.fn(() => "blob:made-up"); URL.revokeObjectURL = vi.fn(); HTMLAnchorElement.prototype.click = vi.fn(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

describe("the order", () => {
  it("chooses everything, confirms, and only then installs, keeps the sign-in and opens the first tool's page for AWS", async () => {
    const { calls, kept, arrive } = server();
    openAt("/", true);
    await title("Tools");
    expect(where()).toBe("/first-run#start");
    expect(document.body.textContent).not.toMatch(/Amazon|bucket|\d{4} \d{4}/i);
    await press("both");
    await title("Check");
    expect(done(calls)).toEqual([]);
    expect(kept).toMatchObject({ tools: ["s3", "ec2"], signin: "admin", each: { s3: { level: "basic", region: "us-east-1" }, ec2: { level: "look", region: "us-east-1" } } });
    await press("confirm");
    await title("Let Tidewater manage Amazon S3");
    await screen.findByText("The steps on AWS show here as soon as Tidewater for Amazon S3 is installed.");
    await waitFor(() => expect(done(calls)).toEqual(["setup/choices/confirm", "setup/tool-install"]));
    arrive("s3");
    await screen.findByText("Upload the setup file", undefined, { timeout: 8000 });
    expect(calls.filter((c) => c.method === "POST" && c.url === "/api/v1/signin-choice").map((c) => c.body)).toEqual([{ choice: "password", from: "setup" }]);
    expect(calls.filter((c) => c.method === "POST" && c.url === TOOLS).map((c) => c.body)).toEqual([{ picked: [TOOL, "ec2"], next: TOOL }]);   // EC2 is still being installed, and stays picked
    expect(screen.getByText("You don’t have to wait. Go on with the steps below.")).toBeVisible();
    expect(calls.filter((c) => c.method === "POST" && c.url === STEP_URL).map((c) => c.body)).toEqual([{ action: "choose", input: { path: "have" } }, { action: "details", input: { region: "us-east-1", level: "basic" } }]);
  }, 30_000);

  it("Back works on every page, and Back from the page for AWS leads to the choices", async () => {
    server({ kept: CHOSEN });
    openAt("/first-run");
    await title("Check");
    const was = { usr: { moved: true }, key: "made-up", idx: 1 };
    window.history.pushState(was, "", "/app/first-run#start");
    window.dispatchEvent(new PopStateEvent("popstate", { state: was }));
    for (const to of ["Tools", ACCOUNT_PAGE]) { await title(to); await press("Back"); }
    await title(HOW);
    cleanup();
    server({ kept: OK, ...AT_TOOLS });
    openAt("/first-run");
    await title("Let Tidewater manage Amazon S3");
    await press("Back");
    await title("Check");
  });

  it("a change from Check your choices comes back there after one answer", async () => {
    const { kept } = server({ kept: CHOSEN });
    openAt("/first-run");
    await press("change signin");
    await title(HOW);
    await press("Back");
    await title("Check");
    await press("change tools");
    await title("Tools");
    await press("one");
    await title("Check");
    expect(kept.tools).toEqual(["s3"]);
  });

  it("the second tool gets its own confirmed level and region", async () => {
    const { calls, box } = server({ kept: OK, ...AT_TOOLS, tools: { on: [TOOL], picked: [TOOL, "ec2"] } });
    openAt("/first-run");
    await title("Let Tidewater manage Amazon EC2");
    expect(calls.filter((c) => c.method === "POST" && c.url === EC2).map((c) => c.body)).toEqual([{ action: "continue", input: { level: "look" } }, { action: "continue", input: { region: "us-west-2" } }]);
    expect([box.level, box.region]).toEqual(["look", "us-west-2"]);
  });
});

describe("the tools install while the person is on AWS", () => {
  const SLOW = { timeout: 8000 }, STEPS = "Upload the setup file", GO = "You don’t have to wait. Go on with the steps below.";
  const pills = () => screen.getAllByText(/^(Waiting|Installing|Installed|Not installed)$/).map((x) => x.parentElement!.textContent);
  const START = { kept: OK, signin: AT_TOOLS.signin };

  it("the first tool's steps show as soon as it is there, and stay while the second one arrives", async () => {
    const { states, arrive, calls } = server(START);
    openAt("/first-run");
    await title("Let Tidewater manage Amazon S3");
    await screen.findByText("Tidewater is installing your tools on this computer");
    expect(screen.queryByText(STEPS)).toBeNull();
    arrive("s3");
    states.ec2 = { state: "installing" };
    await screen.findByText(STEPS, undefined, SLOW);
    expect(pills()).toEqual(["Tidewater for Amazon S3Installed", "Tidewater for Amazon EC2Installing"]);
    expect(screen.getByText(GO)).toBeVisible();
    const steps = screen.getByText(STEPS);
    arrive("ec2");
    await screen.findByText("Your tools are installed on this computer", undefined, SLOW);
    expect(screen.getByText(STEPS)).toBe(steps);   // the same page, not drawn anew
    expect(screen.queryByText(GO)).toBeNull();
    expect(calls.filter((c) => c.method === "POST" && c.url === INSTALL).map((c) => c.body)).toEqual([{ tools: ["s3", "ec2"] }]);
  }, 30_000);

  it("the second one wasn't installed: said in the card, tried again, left out; the steps stay", async () => {
    const { states, calls, kept } = server({ ...START, installed: [TOOL] });
    states.ec2 = { state: "failed", reason: "no_connection", detail: "Could not resolve host: apt.tidewater.tools" };
    openAt("/first-run");
    await screen.findByText(STEPS);
    expect(await screen.findByText("Tidewater for Amazon EC2 wasn’t installed")).toBeVisible();
    expect(screen.getByText(/^This computer couldn’t reach apt/)).toBeVisible();
    await press("Try again");
    await waitFor(() => expect(calls.filter((c) => c.method === "POST" && c.url === INSTALL).map((c) => c.body)).toEqual([{ tools: ["ec2"] }]));
    states.ec2 = { state: "failed", reason: "other" };
    await screen.findByText("This computer stopped the installation.", undefined, SLOW);
    await press("Continue without Tidewater for Amazon EC2");
    await screen.findByText("Tidewater for Amazon S3 is installed on this computer", undefined, SLOW);
    expect(kept.tools).toEqual(["s3"]);
    expect(screen.getByText(STEPS)).toBeVisible();
  }, 30_000);

  it("the only tool left out: on as if no tool was chosen", async () => {
    const { states } = server({ ...START, kept: { ...OK, begun: true, tools: ["s3"] } });
    states.s3 = { state: "failed", reason: "other" };
    openAt("/first-run");
    await press("Continue without Tidewater for Amazon S3");
    await title("Tidewater is ready");
  });

  it("a computer that can't install by itself: one command with every tool, and Check again", async () => {
    const { helper, arrive, calls } = server(START);
    helper.here = false;
    openAt("/first-run");
    expect(await screen.findByText("sudo apt install -y tidewater-s3 tidewater-ec2")).toBeVisible();
    await press("Check again");
    await screen.findByText(/aren’t installed yet/);
    arrive("s3"); arrive("ec2");
    await press("Check again");
    await screen.findByText(STEPS, undefined, SLOW);
    expect(calls.filter((c) => c.method === "POST" && c.url === INSTALL)).toEqual([]);
  }, 30_000);

  it("a tool is on and the next one is still being installed: the setup is not over", async () => {
    const { states, arrive } = server({ ...START, installed: [TOOL], tools: { on: [TOOL], picked: [TOOL, "ec2"] } });
    states.ec2 = { state: "installing" };
    openAt("/first-run#on");
    await title("Let Tidewater manage Amazon EC2");
    expect(await screen.findByText("The steps on AWS show here as soon as Tidewater for Amazon EC2 is installed.")).toBeVisible();
    arrive("ec2");
    await screen.findByText("Upload the setup file", undefined, SLOW);
  }, 30_000);

  it("AWS's link comes back before the tool is there: it waits, then goes on", async () => {
    const { states, arrive } = server({ ...START, kept: { ...OK, tools: ["ec2"] } });
    states.ec2 = { state: "installing" };
    openAt("/first-run?step=ec2/turn-on#confirm");
    expect(await screen.findByText("Installing Tidewater for Amazon EC2…")).toBeVisible();
    arrive("ec2");
    await waitFor(() => expect(screen.queryByText("Installing Tidewater for Amazon EC2…")).toBeNull(), SLOW);
  }, 30_000);
});

describe("the place is kept", () => {
  const half = { tools: ["s3"], each: {} };
  it.each<[string, Parameters<typeof server>[0], string]>([
    ["nothing chosen", { kept: { signin: null } }, HOW],
    ["the sign-in", { tools: { entered: null } }, ACCOUNT_PAGE],
    ["the account", {}, "Tools"],
    ["the tools, not all of them answered", { kept: half }, "Tools"],
    ["everything", { kept: CHOSEN }, "Check"],
    ["confirmed", { kept: OK }, "Let Tidewater manage Amazon S3"],
    ["installed", { kept: OK, signin: AT_TOOLS.signin, installed: AT_TOOLS.installed }, "Let Tidewater manage Amazon S3"],
  ])("%s: from Home's address and from the setup's own", async (_n, how, page) => {
    for (const from of ["/", "/first-run", "/first-run#start"]) {
      server(structuredCopy(how));
      openAt(from, true);
      await title(page);
      cleanup();
      sessionStorage.clear();
    }
  });
  it("a page further on cannot be opened by its address, nor AWS sign-in before the choices are confirmed", async () => {
    const { calls } = server({ kept: half });
    for (const from of ["/first-run#check", "/first-run#install", "/first-run#region-s3", "/sign-in/account", `/first-run?step=${TOOL}/aws-connect`]) {
      openAt(from, true);
      await title("Tools");
      cleanup();
    }
    expect(done(calls)).toEqual([]);
  });
  it.each(["/first-run", "/sign-in/choose", "/sign-in/account"])("choices that cannot be read are said, and nothing goes on, never the order of before: %s", async (from) => {
    let down = true;
    const { calls } = server({ more: { [CHOICES]: () => (down ? { status: 500, body: { error: "Made up." } } : { body: { v: 1, mark: "1", admin: "admin", tools: [], signin: "admin", each: {}, confirmed: null } }) } });
    openAt(from, true);
    expect((await screen.findAllByText(/Made up/)).length).toBeGreaterThan(0);
    await new Promise((r) => setTimeout(r, 300));
    expect(where()).toBe(from);
    expect(screen.queryByText(HOW)).toBeNull();
    expect(done(calls)).toEqual([]);
    expect(calls.filter((c) => c.url === CHOICES).length).toBeLessThan(4);
    down = false;
    await press("Try again");
    await title(from === "/sign-in/choose" ? HOW : "Tools");
  });
});

// AWS sign-in, the last part: last-part.test.tsx.

it("Skip for now: only the console, checked and confirmed like any other choice", async () => {
  server({ signin: { choice: "password", first_setup: false } });
  openAt("/", true);
  await press("skip");
  await title("Check");
  await press("confirm");
  await title("Tidewater is ready");
});

it.each([["off", true], ["on", false]])("no tool: the last page has an optional card for a budget, not for one that is on (%s)", async (state, there) => {
  const BUDGET = "/api/v1/setup/budget";
  const { calls } = server({ signin: { choice: "password", first_setup: false }, more: { "/api/v1/me": ADMIN_ME, [BUDGET]: { offered: true, state } } });
  openAt("/", true);
  await press("skip");
  await title("Check");
  await press("confirm");
  await title("Tidewater is ready");
  await waitFor(() => expect(calls.some((c) => c.url === BUDGET)).toBe(true));
  if (!there) { expect(screen.queryByText(E.budget.title)).toBeNull(); return; }
  expect(await screen.findByText(E.budget.text)).toBeVisible();
  await press(B.settings.setUp);
  await title(B.settings.title);
  expect(where()).toBe("/settings/budget");
  expect(fromSetup.now()).not.toBeNull();   // "Done" leads back to the last page
});

it("no tool chosen, Amazon S3 installed by hand later: Connect S3 opens its steps, and once it is on nothing says there are no tools", async () => {
  const none = { signin: AT_TOOLS.signin, installed: [TOOL], kept: { tools: [], confirmed: OK.confirmed, begun: true } };
  server({ ...none, tools: { picked: [] } });
  openAt(`/first-run?step=${TOOL}/aws-connect`);
  await waitFor(() => expect(where()).toBe(toolPath(TOOL)));   // its own page, where a tool that has one is set up
  expect(screen.queryByText("No tools yet")).toBeNull();
  cleanup();
  server({ ...none, tools: { picked: [], on: [TOOL], over: true } });
  openAt("/first-run");
  await waitFor(() => expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(1));
  expect(screen.queryByText("No tools yet")).toBeNull();
});

it("no tool chosen: Home says there are none yet, and no longer once one is installed by hand and waits to be connected", async () => {
  const none = { signin: AT_TOOLS.signin, kept: { tools: [], confirmed: OK.confirmed }, tools: { picked: [] } };
  server(none);
  openAt("/");
  await screen.findByRole("link", { name: O.choose });
  cleanup();
  server({ ...none, installed: [TOOL], more: { "/api/v1/plugins": { plugins: [{ id: TOOL, name: "S3 buckets", version: "1.0.0", answering: true, section: { label: "Amazon S3" }, setup_page: true }], registered: [] },
    "/api/v1/setup/tools": { runs: true, tools: { [TOOL]: { on: false, name: "Amazon S3" } } } } });
  openAt("/");
  expect(await screen.findByRole("heading", { name: "Tools you can add" })).toBeVisible();
  await new Promise((r) => setTimeout(r, 300));
  expect(screen.queryByText(O.start)).toBeNull();
  expect(screen.queryByRole("link", { name: O.choose })).toBeNull();
});

describe("somebody on the order of before", () => {
  it("the sign-in chosen, no tool picked: the tools", async () => {
    server(AT_TOOLS);
    openAt("/first-run");
    await title("Tools");
  });
  it("a tool picked and half connected: that tool's page goes on", async () => {
    const { calls } = server({ ...AT_TOOLS, tools: { picked: [TOOL], s3: { start: { page: "aws" } } } });
    openAt("/first-run");
    await title("Let Tidewater manage Amazon S3");
    expect(calls.filter((c) => c.method !== "GET" && c.url !== "/api/v1/setup/aws-link")).toEqual([]);   // the link only asks for an address
  });
  it("set up already: Home stays Home, the setup's address says what is on, and Settings asks how to sign in as before", async () => {
    const all = { ...AT_TOOLS, tools: { on: [TOOL, "ec2"], picked: [TOOL, "ec2"], over: true } };
    server(all);
    openAt("/");
    await waitFor(() => expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeNull());
    await new Promise((r) => setTimeout(r, 100));
    expect(where()).toMatch(/^\/?$/);
    expect(screen.queryByTestId("setup-left")).toBeNull();
    cleanup();
    server(all);
    openAt("/sign-in/choose");
    await title(HOW);
    expect(screen.queryByTestId("box")).toBeNull();
    await screen.findByRole("button", { name: "Next: set up your tools" });
  });
  it("one tool on: Home's head has no \"Choose a tool\", and the list under it leads to the next tool's page", async () => {
    const ec2 = { id: "ec2", ids: ["ec2"], name: "Tidewater for Amazon EC2", what: "", state: "available", steps: [], apt: "tidewater-ec2", place: 1,
      page: { name: "Amazon EC2", line: "Servers", does: [{ title: "See every server", text: "In one list." }] } };
    const { calls } = server({ ...AT_TOOLS, installed: [TOOL], kept: { ...OK, tools: ["s3"] }, tools: { on: [TOOL], picked: [TOOL], over: true }, more: { "/api/v1/catalog": { source: "built-in", tools: [ec2] } } });
    openAt("/");
    expect(await screen.findByRole("heading", { name: "Tools you can add" })).toBeVisible();
    expect(await screen.findByRole("link", { name: "Open the page of Amazon EC2" })).toHaveAttribute("href", expect.stringMatching(/\/tools\/ec2$/));
    await waitFor(() => expect(calls.some((c) => c.url === CHOICES)).toBe(true));
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("link", { name: O.choose })).toBeNull();
  });
  it("set up with every choice kept, and a change not confirmed: nothing is asked again", () => {
    const on = { ...ALL.s3, on: true };
    expect(placeOf({ choices: { v: 1, mark: "1", admin: "admin", tools: ["s3"], signin: "admin", each: { s3: on }, confirmed: null }, all: [] })).toBe("connect");
  });
});

const structuredCopy = <T,>(x: T): T => JSON.parse(JSON.stringify(x ?? {})) as T;
