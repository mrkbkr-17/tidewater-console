import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, openNeed, type Answer } from "@/components/blocks/ops-testkit";
import { failedWords } from "@/components/blocks/plugin-kit";
import { ownSentence, saysNo } from "@/lib/own-words";
import { W as AWS } from "@/pages/aws-connection";
import { C } from "./first-run/connect-words";
import { standIn } from "./first-run/connect-stand-in";
import { W } from "./first-run/words";
import { T } from "./setup/tools/words";

// No refusal ever shows a success mark. Every kind of action the console draws is given each way
// a tool or the console says no, and fails here when a green tick, or anything else in the success colour, stands beside it.

beforeEach(() => sessionStorage.clear());
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

/** Ticks in the success colour, anywhere on the page. */
const ticks = () => [...document.querySelectorAll("svg.lucide-check, svg.lucide-circle-check")].filter((s) => s.closest(".text-ok")).length;
/** Looked at at once, while the words are there: a short message goes by itself, and its mark with it. */
function noSuccess(before: number) {
  expect(document.querySelectorAll("[data-testid=toast] .text-ok, [data-testid=sheet] .text-ok")).toHaveLength(0);
  expect(ticks(), "no new tick").toBeLessThanOrEqual(before);
}

const NO = "The tank is locked by its rule.";
type No = [string, () => { status?: number; body: Record<string, unknown> }];
/** The refusals and failures the page can get from the console's server. */
const HTTP_NOES: No[] = [400, 403, 404, 409, 410, 422, 429, 502].map((status) => [`HTTP ${status}`, () => ({ status, body: { error: NO } })]);
/** And a tool's no in a 200 answer, which a plan and an apply pass on. To a save or a question the server makes it a 422
 *  (tests/test_refusals.py, tests/test_contract.py). */
const NOES: No[] = [["refused in a 200 answer", () => ({ body: { status: "refused", message: NO } })], ...HTTP_NOES];

const TOOL = { id: "tanks", name: "Tanks", version: "1.0.0", answering: true, section: { label: "Tanks" }, settings: true,
  tabs: [{ key: "tanks", label: "Tanks", kind: "list", source: "/v1/pages/tanks" }], request_types: [], agents: [], now_checks: [] };
const NEED = { id: "q", title: "Empty the tank?", why: "It is full.", plugin: "tanks", plugin_name: "Tanks",
  choices: [{ key: "yes", label: "Yes", what: "It goes ahead.", suggested: true }, { key: "no", label: "No", what: "Nothing happens." }] };
const SETTINGS = "/api/v1/plugins/tanks/settings";
const TAGS = "/api/v1/settings/tags";
const NAMING = "/api/v1/settings/naming";
function world(extra: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/me": { ...ADMIN_ME, aws_disconnect_page: true },
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "tanks", name: "Tanks", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/tanks/pages/tanks": { contract: "v1", kind: "list", title: "Tanks", empty: "None.", rows: [],
      actions: [{ key: "drain", label: "Drain", plan: { action: "drain" }, primary: true }] },
    "POST /api/v1/plugins/tanks/plan": { status: "planned", plan: { action: "drain" }, summary: "Drain the tank" },
    [SETTINGS]: { plugin: { id: "tanks", name: "Tanks", label: "Tanks" }, line: "", base: "b1", waiting: {}, status: [], problem: null, answering: true,
      sections: [{ key: "house", label: "House", fields: [{ key: "note", label: "Note", kind: "text", default: "" }] }], values: { note: "a" } },
    [TAGS]: { file: "/x/rules.toml", exists: true, base: "t1", problem: null, rules: [{ key: "Owner", rule: "required", values: [], help: "" }, { key: "Project", rule: "required", values: [], help: "What it is for" }, { key: "Environment", rule: "required", values: ["dev"], help: "" }] },
    [NAMING]: { file: "/x/naming.toml", exists: true, base: "n1", problem: null, services: [{ service: "s3", label: "S3 bucket", pattern: "{scope}-{code}",
      default: "{scope}-{code}", source: "tool", fields: ["code", "scope"], chars: "letters", max: 63, help: "", examples: { project: "crm-a7f3", personal: "ana-a7f3" } }] },
    "/api/v1/settings/aws/tools": { tools: [{ tool: "buckets", name: "S3 buckets", step: "aws-connect", state: "connected", stack: "tidewater", account: "444455556666", region: "us-east-1", link: "" }] },
    ...extra,
  });
}
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));
const inCard = async (name: string) => userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name }));
const said = () => waitFor(() => expect(document.body.textContent).toContain(NO));
const notSaved = () => waitFor(() => expect(document.body.textContent).toMatch(/The tank is locked|is not saved/));

describe("no refusal shows a success mark", () => {
  it.each(NOES)("a plan: %s", async (_n, no) => {
    world({ "POST /api/v1/plugins/tanks/plan": no });
    openAt("/p/tanks/tanks");
    await screen.findByRole("button", { name: "Drain" });
    const before = ticks();
    await press("Drain");
    await said();
    noSuccess(before);
    expect(screen.queryByRole("button", { name: "Make these changes" })).toBeNull();
  });

  const MORE: No[] = ["held", "failed", "declined"].map((status) => [`"${status}" in a 200 answer`, () => ({ body: { status, message: NO } })]);
  it.each([...NOES, ...MORE])("an apply: %s", async (_n, no) => {
    world({ "POST /api/v1/plugins/tanks/apply": no });
    openAt("/p/tanks/tanks");
    await press("Drain");
    await screen.findByRole("button", { name: "Make these changes" });
    const before = ticks();
    await inCard("Make these changes");
    await said();
    noSuccess(before);
  });

  it.each(NOES)("an apply whose card was closed meanwhile: %s", async (_n, no) => {
    let go = () => {};
    world({ "POST /api/v1/plugins/tanks/apply": no });
    const fetch0 = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).endsWith("/apply")) await new Promise<void>((r) => { go = r; });
      return (fetch0 as typeof fetch)(url, init);
    }));
    openAt("/p/tanks/tanks");
    await press("Drain");
    await screen.findByRole("button", { name: "Make these changes" });
    await inCard("Make these changes");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    const before = ticks();
    go();
    expect(await screen.findByTestId("toast")).toHaveTextContent(NO);
    noSuccess(before);
  });

  it.each(NOES)("an answer to a question: %s", async (_n, no) => {
    world({ "/api/v1/plugins/needs": { items: [NEED], total: 1, not_answering: [] }, "POST /api/v1/plugins/tanks/needs/q/answer": no });
    openAt("/");
    await openNeed(NEED.title);
    const before = ticks();
    await press("Answer");
    await said();
    noSuccess(before);
  });

  it.each(HTTP_NOES)("a save of a tool's settings: %s", async (_n, no) => {
    world({ ["PUT " + SETTINGS]: no });
    openAt("/settings/tools/tanks");
    await press("Edit House");
    const before = ticks();
    await userEvent.type(within(await screen.findByTestId("sheet")).getByLabelText(/^Note/), "b");
    await inCard("Save");
    await notSaved();
    noSuccess(before);
  });

  it.each(HTTP_NOES)("a save of the tag rules: %s", async (_n, no) => {
    world({ ["PUT " + TAGS]: no });
    openAt("/settings/tags");
    await press("Edit Project");
    const before = ticks();
    await userEvent.type(within(await screen.findByTestId("sheet")).getByLabelText(/^What it is for/), "b");
    await inCard("Save");
    await notSaved();
    noSuccess(before);
  });

  it.each(HTTP_NOES)("a save of a naming pattern: %s", async (_n, no) => {
    world({ ["PUT " + NAMING]: no });
    openAt("/settings/naming");
    await press(/^Edit .*S3 bucket/);
    const before = ticks();
    await userEvent.type(within(await screen.findByTestId("sheet")).getByRole("textbox"), "-x");
    await inCard("Save");
    await notSaved();
    noSuccess(before);
  });

  it.each(HTTP_NOES)("a setup step: %s", async (_n, no) => {
    const step = { tool: "tanks", id: "a", state: "pending", made: [] };
    world({ "/api/v1/setup/steps": { phase: "steps", console_steps: [{ id: "owner", state: "done" }], waiting: [], pending: 1, current: { tool: "tanks", id: "a" },
      steps: [{ ...step, tool_name: "Tanks", title: "Step a", description: "About a.", skippable: false, fields: [] }] },
    "/api/v1/setup/steps/tanks/a": { step, answer: { status: "waiting", made: [], view: { heading: "Make the tank" } } },
    "POST /api/v1/setup/steps/tanks/a": no });
    openAt("/first-run");
    await screen.findByRole("heading", { name: "Make the tank" });
    const before = ticks();
    await press(W.continue);
    await said();
    noSuccess(before);
    expect(screen.queryByText(W.stepDone)).toBeNull();
  });

  it.each(HTTP_NOES)("disconnecting from AWS: %s", async (_n, no) => {
    const S3 = { ...TOOL, id: "buckets", name: "S3 buckets", tabs: [], setup_steps: [{ id: "aws-connect", title: "Connect" }] };
    world({ "/api/v1/plugins": { plugins: [S3] }, "/api/v1/plugins/buckets/settings": { plugin: { id: "buckets", name: "S3 buckets", label: "S3 buckets" }, line: "", base: "b1", waiting: {}, status: [], problem: null, answering: true, sections: [], values: {} },
      "POST /api/v1/settings/aws/tools/buckets/disconnect": no });
    openAt("/settings/tools/buckets");
    await press(AWS.go("S3"));
    const before = ticks();
    await inCard(AWS.go("S3"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    noSuccess(before);
    expect(screen.queryByText(AWS.gone("S3"))).toBeNull();
    expect(screen.getByText("Connected")).toBeInTheDocument();
  });

  it("connecting to AWS: a test AWS refused has no tick, and one with no answer is not drawn as passed", async () => {
    const at = { page: "done" as const, returned: { account: "444455556666", region: "us-east-1" }, matched: true };
    for (const checks of [[{ ok: false, words: NO }, { ok: true, words: "x" }, { ok: true, words: "x" }], [{ ok: true, words: "x" }]]) {
      mockApi({ "/api/v1/me": ADMIN_ME, ...standIn({ start: { ...at, checks } }).answers });
      openAt("/first-run");
      const failed = checks.some((c) => !c.ok);
      expect(await screen.findByRole("heading", { level: 1, name: failed ? C.done.failTitle : T.on.title(T.s3) })).toBeVisible();
      if (failed) expect(screen.queryByText("Yes:")).toBeNull();
      else expect(within(screen.getByRole("list", { name: T.on.showed })).getAllByText("Yes:")).toHaveLength(1);
      cleanup();
    }
  });
});

describe("a tool's own sentence on a failed change", () => {
  const AWS_NO = "AWS refused this: the tool's role is missing the permission guardduty:ListMalwareProtectionPlans; nothing denies it.";
  it("is shown in place of the console's general words, with how far it came", () => {
    const calls = [{ operation: "A", ok: false, error: "AccessDenied" }];
    expect(failedWords({ status: "failed", message: AWS_NO, result: { calls } })).toBe(AWS_NO);
    expect(failedWords({ status: "failed", result: { message: AWS_NO, calls } })).toBe(AWS_NO);
    expect(failedWords({ status: "failed", message: AWS_NO, result: { calls: [{ operation: "Z", ok: true }, ...calls] } }))
      .toBe(`${AWS_NO} One step went through before it stopped; see Details.`);
  });

  it("is not taken from a stack trace, a library's error, a web page, JSON or a bare code", () => {
    for (const raw of ["Traceback (most recent call last): x", "An error occurred (AccessDenied) when calling the PutX operation: no", "KeyError: 'valve' was there",
      "AccessDenied", "<html><body>502 Bad Gateway</body></html>", '{"a": "b c"}', "one line\nand another", "", "  ", null, 5, { a: 1 }])
      expect(ownSentence(raw), String(raw)).toBeNull();
    expect(failedWords({ status: "failed", message: "An error occurred (AccessDenied) when calling the PutX operation: no" })).toMatch(/^The cloud refused this change/);
    expect(ownSentence("x ".repeat(600))!.length).toBeLessThanOrEqual(500);
  });

  it("knows the words that say no", () => {
    for (const s of ["refused", "Failed", "declined", "access denied", "held", "not saved", "differs", "error"]) expect(saysNo(s), s).toBe(true);
    for (const s of ["done", "nothing to do", "snoozed", "answered", "moved", "Running"]) expect(saysNo(s), s).toBe(false);
  });
});
