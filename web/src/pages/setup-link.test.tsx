import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, openNeed } from "@/components/blocks/ops-testkit";
import { W } from "./first-run/words";

// A tool's way to its own setup step (docs/tool-steps.md, "A link to a setup step"): from its page, a button and a Needs you
// item; the address that opens the step; and "Not set up" on Home and Now. The tool and its words are made up.

const KILN = { id: "kiln", name: "Tidewater Kiln", version: "1.0.0", answering: true, section: { label: "Kiln" },
  tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }],
  request_types: [], agents: [], now_checks: [{ key: "kiln", label: "Kiln" }], setup_steps: [{ id: "turn-on", title: "Turn on the kiln" }] };
const PAGE = { kind: "summary", title: "Kiln overview", line: "The kiln is not turned on yet.", cards: [{ label: "Pots", value: 0 }] };
const STEP = (id: string, more: Record<string, unknown> = {}) => ({ tool: "kiln", tool_name: "Tidewater Kiln", id, title: `Step ${id}`,
  description: "Made up.", skippable: true, fields: [], state: "pending", made: [], ...more });
const RUN = (steps: unknown[], current: string | null) => ({ phase: current ? "steps" : "done",
  console_steps: [{ id: "setup-code", state: "done" }, { id: "owner", state: "done" }], steps, waiting: [],
  current: current ? { tool: "kiln", id: current } : null, pending: current ? 1 : 0 });
const VIEW = (id: string, state = "pending") => ({ step: { tool: "kiln", id, state, made: [] }, answer: { status: "waiting", made: [], view: { heading: `Page of ${id}` } } });
const world = (more: Record<string, unknown> = {}) => mockApi({
  "/api/v1/plugins": { plugins: [KILN], registered: [] },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/catalog": { tools: [] },
  "/api/v1/plugins/kiln/pages/overview": PAGE,
  "/api/v1/setup/steps": RUN([STEP("turn-on", { state: "skipped" })], null),
  "/api/v1/setup/steps/kiln/turn-on": VIEW("turn-on", "skipped"),
  ...more,
});
const here = () => window.location.pathname + window.location.search;
const THERE = "/app/first-run?step=kiln/turn-on";

beforeEach(() => sessionStorage.setItem("tw_first_run_shown", "1"));
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

describe("a tool's way to its own setup step", () => {
  it("a page that names a step has a button with the step's title, which opens it in the same window", async () => {
    world({ "/api/v1/plugins/kiln/pages/overview": { ...PAGE, setup_step: "turn-on" } });
    openAt("/p/kiln/overview");
    const link = await screen.findByRole("link", { name: "Turn on the kiln" });
    expect(link).toHaveAttribute("href", THERE);
    expect(link).not.toHaveAttribute("target");
    await userEvent.click(link);
    expect(await screen.findByRole("heading", { name: "Page of turn-on" })).toBeVisible();
    expect(here()).toBe(THERE);
  });

  it("a page without the key, or naming a step the tool does not have, has no such button", async () => {
    world({ "/api/v1/plugins/kiln/pages/overview": { ...PAGE, setup_step: "elsewhere" } });
    openAt("/p/kiln/overview");
    expect(await screen.findByText("Pots")).toBeVisible();
    expect(screen.queryByRole("link", { name: "Turn on the kiln" })).toBeNull();
    expect(screen.queryByRole("link", { name: /elsewhere/ })).toBeNull();
  });

  it("a button that names a step opens it, and asks the tool for no plan", async () => {
    const calls = world({ "/api/v1/plugins/kiln/pages/overview": { ...PAGE, actions: [{ key: "on", label: "Light it", setup_step: "turn-on" }] } });
    openAt("/p/kiln/overview");
    await userEvent.click(await screen.findByRole("button", { name: "Light it" }));
    expect(await screen.findByRole("heading", { name: "Page of turn-on" })).toBeVisible();
    expect(here()).toBe(THERE);
    expect(calls.some((c) => c.method === "POST")).toBe(false);
  });

  it("a Needs you item has the button and keeps its choices", async () => {
    world({ "/api/v1/plugins/needs": { total: 1, not_answering: [], items: [{ id: "off", title: "The kiln is not turned on yet", why: "No pots until it is.",
      plugin: "kiln", plugin_name: "Tidewater Kiln", setup_step: "turn-on", choices: [{ key: "later", label: "Not now", what: "Asks again tomorrow." }] }] } });
    openAt("/");
    await openNeed("The kiln is not turned on yet");
    expect(await screen.findByRole("link", { name: "Turn on the kiln" })).toHaveAttribute("href", THERE);
    expect(screen.getByText("Asks again tomorrow.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Answer" })).toBeEnabled();
  });

  it("a tool with a page of its own: the button has its name in the menu, not the longer one", async () => {
    world({ "/api/v1/plugins": { plugins: [{ ...KILN, name: "Pots (Amazon Kiln)", section: { label: "Amazon Kiln" }, setup_page: true }], registered: [] },
      "/api/v1/plugins/needs": { total: 1, not_answering: [], items: [{ id: "off", title: "The kiln is not turned on yet", why: "", plugin: "kiln", plugin_name: "Pots (Amazon Kiln)", setup_step: "turn-on" }] } });
    openAt("/");
    expect(await screen.findByRole("link", { name: "Turn on Amazon Kiln" })).toHaveAttribute("href", "/app/tools/kiln");
  });

  it("a Needs you item with only a step has the button and nothing to answer", async () => {
    world({ "/api/v1/plugins/needs": { total: 1, not_answering: [], items: [{ id: "off", title: "The kiln is not turned on yet", why: "",
      plugin: "kiln", plugin_name: "Tidewater Kiln", setup_step: "turn-on" }] } });
    openAt("/");
    expect(await screen.findByRole("link", { name: "Turn on the kiln" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Answer" })).toBeNull();
  });
});

describe("an address that names a step", () => {
  it("opens a skipped step at once, with doing it as the main button; without the name it is the done page", async () => {
    world();
    openAt("/first-run?step=kiln/turn-on");
    expect(await screen.findByRole("heading", { name: "Page of turn-on" })).toBeVisible();
    expect(screen.getByText(W.stepSkipped)).toBeVisible();
    expect(screen.getByRole("button", { name: W.doNow })).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: W.doneTitle })).toBeVisible();
  });

  it("doing the skipped step stays on it, also when an earlier step still waits", async () => {
    let state = "skipped";
    world({
      "/api/v1/setup/steps": () => ({ body: RUN([STEP("first"), STEP("turn-on", { state })], "first") }),
      "/api/v1/setup/steps/kiln/first": VIEW("first"),
      "POST /api/v1/setup/steps/kiln/turn-on": () => { state = "pending"; return { body: { ...VIEW("turn-on"), answer: { status: "waiting", made: [], view: { heading: "Pick a level" } } } }; },
    });
    openAt("/first-run?step=kiln/turn-on");
    await userEvent.click(await screen.findByRole("button", { name: W.doNow }));
    expect(await screen.findByRole("heading", { name: "Pick a level" })).toBeVisible();
    await waitFor(() => expect(screen.queryByText(W.stepSkipped)).toBeNull());
    expect(screen.queryByRole("heading", { name: "Page of first" })).toBeNull();
  });

  it.each(["kiln/turn-on", "kiln/none", "other/turn-on", "kiln", "kiln/turn-on/x", "//example.com", "https://example.com/"])(
    "%s, waiting for its turn or not a step: the step to do now", async (step) => {
      world({ "/api/v1/setup/steps": RUN([STEP("first"), STEP("turn-on")], "first"), "/api/v1/setup/steps/kiln/first": VIEW("first") });
      openAt(`/first-run?step=${step}`);
      expect(await screen.findByRole("heading", { name: "Page of first" })).toBeVisible();
    });
});

describe("Connect on one tool while another tool's step still waits", () => {
  const OTHER = { tool: "furnace", tool_name: "Tidewater Furnace" };
  const two = (first: string, steps: unknown[]) => ({ ...RUN(steps, first), current: { tool: "furnace", id: first } });

  it("opens the tool's own step, with no Back to the other tool's", async () => {
    const calls = world({ "/api/v1/setup/steps": two("light", [STEP("light", OTHER), STEP("turn-on")]),
      "/api/v1/setup/steps/furnace/light": VIEW("light"), "/api/v1/setup/steps/kiln/turn-on": VIEW("turn-on") });
    openAt("/first-run?step=kiln/turn-on");
    expect(await screen.findByRole("heading", { name: "Page of turn-on" })).toBeVisible();
    expect(screen.queryByRole("button", { name: W.back })).toBeNull();
    expect(calls.some((c) => c.url.endsWith("/furnace/light"))).toBe(false);
  });

  it("also when the step that waits is Connect AWS, which stays on the page once it is there", async () => {
    world({ "/api/v1/setup/steps": two("aws-connect", [STEP("aws-connect", OTHER), STEP("turn-on")]),
      "/api/v1/setup/steps/kiln/turn-on": VIEW("turn-on") });
    openAt("/first-run?step=kiln/turn-on");
    expect(await screen.findByRole("heading", { name: "Page of turn-on" })).toBeVisible();
  });

  it("a step that waits for its own tool's step does not open: that tool's own first one does", async () => {
    world({ "/api/v1/setup/steps": two("light", [STEP("light", OTHER), STEP("first"), STEP("turn-on")]),
      "/api/v1/setup/steps/kiln/first": VIEW("first") });
    openAt("/first-run?step=kiln/turn-on");
    expect(await screen.findByRole("heading", { name: "Page of first" })).toBeVisible();
  });

  /** Both tools wait; pressing Continue or Skip for now on one of the kiln's steps is kept, as the server does. */
  const live = (ids: string[]) => {
    const is: Record<string, string> = Object.fromEntries(ids.map((id) => [id, "pending"]));
    const press = (id: string, state: string) => () => { is[id] = state; return { body: VIEW(id, state) }; };
    return world({
      "/api/v1/setup/steps": () => ({ body: two("light", [STEP("light", { ...OTHER, state: "partly-done" }), ...ids.map((id) => STEP(id, { state: is[id] }))]) }),
      "/api/v1/setup/steps/furnace/light": VIEW("light", "partly-done"),
      ...Object.fromEntries(ids.flatMap((id) => [[`/api/v1/setup/steps/kiln/${id}`, () => ({ body: VIEW(id, is[id]) })],
        [`POST /api/v1/setup/steps/kiln/${id}`, press(id, "done")], [`POST /api/v1/setup/steps/kiln/${id}/skip`, press(id, "skipped")]])),
    });
  };

  it("goes on to the same tool's next step and ends there, with the other tool's half-done step left alone", async () => {
    const calls = live(["turn-on", "pots"]);
    openAt("/first-run?step=kiln/turn-on");
    expect(await screen.findByRole("heading", { name: "Page of turn-on" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: "Page of pots" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: W.toolDone("Tidewater Kiln") })).toBeVisible();
    expect(screen.queryByText(W.doneTitle)).toBeNull();
    expect(calls.some((c) => c.url.includes("/furnace/"))).toBe(false);
  });

  it("a skipped one says it is not fully set up", async () => {
    live(["turn-on"]);
    openAt("/first-run?step=kiln/turn-on");
    await userEvent.click(await screen.findByRole("button", { name: W.skip }));
    expect(await screen.findByRole("heading", { name: W.toolLater("Tidewater Kiln") })).toBeVisible();
  });

  it("the list on the left opens any tool's next step, and setup then goes on with that tool, then the other", async () => {
    live(["turn-on", "pots"]);
    openAt("/first-run");
    expect(await screen.findByRole("heading", { name: "Page of light" })).toBeVisible();
    expect(screen.getByRole("button", { name: /^Step pots/ })).toBeDisabled(); // waits for the kiln's own first step
    await userEvent.click(screen.getByRole("button", { name: /^Step turn-on/ }));
    expect(await screen.findByRole("heading", { name: "Page of turn-on" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: "Page of pots" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: W.continue }));
    expect(await screen.findByRole("heading", { name: "Page of light" })).toBeVisible();
  });
});

describe("Not set up", () => {
  const line = (more: Record<string, unknown>) => ({ "/api/v1/plugins/now": { lines: [{ plugin: "kiln", label: "Kiln", tone: "idle", line: "The kiln is off.", numbers: [], ...more }] } });
  const card = async () => within(await screen.findByLabelText(/^(Lead: )?Kiln$/));

  it("a grey tool that waits for its setup step reads Not set up on Home and in Now", async () => {
    world(line({ setup_step: "turn-on" }));
    openAt("/");
    expect(await (await card()).findByText("Not set up")).toBeVisible();
    expect(await within(screen.getByRole("region", { name: "Now" })).findByText("Not set up. The kiln is off.")).toBeVisible();
    expect(screen.queryByText("Idle")).toBeNull();
  });

  it("a line that says it already is not said twice", async () => {
    world(line({ setup_step: "turn-on", line: "Not set up. The kiln is off." }));
    openAt("/");
    expect(await within(await screen.findByRole("region", { name: "Now" })).findByText("Not set up. The kiln is off.")).toBeVisible();
  });

  it("its agent is not set up either: a grey dot in the menu, and Home does not say All fine", async () => {
    world({ ...line({ setup_step: "turn-on" }), "/api/v1/plugins/agents": { rows: [
      { plugin: "kiln", key: "watch", label: "Kiln watch", tone: "idle", line: "Not set up. The kiln is off.", setup_step: "turn-on" }] } });
    openAt("/");
    const dot = await within(await screen.findByRole("navigation", { name: "Agents" })).findByRole("img", { name: "Not set up" });
    expect(dot).toHaveAttribute("data-dot", "off");
    expect(screen.queryByText("All fine")).toBeNull();
  });

  it("an empty page of a tool that waits for its setup does not say it fills in by itself", async () => {
    world({ "/api/v1/plugins/kiln/pages/overview": { kind: "list", title: "Pots", rows: [], empty: "Your pots show here once the kiln is on.", setup_step: "turn-on" } });
    openAt("/p/kiln/overview");
    expect(await screen.findByText("Your pots show here once the kiln is on.")).toBeVisible();
    expect(screen.queryByText(/fills in by itself/)).toBeNull();
  });

  it.each([
    ["list", { rows: [], actions: [{ key: "new", label: "New pot", form: "/v1/forms/new" }] }], ["summary", {}], ["detail", {}],
  ])("nor does it to a person who gets no button, when the server marked the page (%s)", async (kind, more) => {
    world({ "/api/v1/plugins/kiln/pages/overview": { kind, title: "Pots", empty: "Your pots show here once the kiln is on.", not_set_up: true, ...more },
      "/api/v1/me": { person: { id: "r", name: "R" }, roles: ["reader"], team_role: "", product: { name: "Tidewater" }, environment: null, signed_in: true, sample: false, identity: "cognito", about: {} } });
    openAt("/p/kiln/overview");
    expect(await screen.findByText("This page fills in once Kiln is turned on.")).toBeVisible();
    expect(screen.getAllByText(/Sign in with the admin account to turn it on\./)).toHaveLength(2);
    expect(screen.queryByText(/fills in by itself|to start\.$/)).toBeNull();
    expect(screen.queryByRole("link", { name: "Turn on the kiln" })).toBeNull();
  });

  it.each([
    ["summary", { line: "Kiln can't connect to AWS yet. You can look around with the sample data.", cards: [] }, true],
    ["summary", { line: "Kiln can’t connect to AWS yet.", cards: [] }, true],
    ["list", { empty: "Kiln can't connect to AWS yet.", rows: [] }, true],
    ["summary", { line: "Pots and their glaze.", cards: [] }, false],
  ])("a page of a tool that says it can't connect to AWS does not say it fills in by itself (%s, %o)", async (kind, more, off) => {
    world({ "/api/v1/plugins/kiln/pages/overview": { kind, title: "Pots", ...more } });
    openAt("/p/kiln/overview");
    const box = await screen.findByTestId("no-data");
    if (off) expect(box).not.toHaveTextContent(/fills in by itself/);
    else expect(box).toHaveTextContent(/It fills in by itself\./);
  });

  it("a grey tool without the key reads Idle, as before", async () => {
    world(line({}));
    openAt("/");
    expect(await (await card()).findByText("Idle")).toBeVisible();
    expect(screen.queryByText(/Not set up/)).toBeNull();
  });
});
