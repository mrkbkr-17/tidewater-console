import type { Answer } from "@/components/blocks/ops-testkit";

// A stand-in for the step `aws-connect` (its contract, part B), for the tests of the pages: it keeps the
// state and answers the actions as the console's step does (tidewater_console/tool_steps/connect_step.py), with made-up values
// only (AWS's documentation account numbers). Nothing here reaches AWS or anything else.

/** The made-up values the stand-in answers with, for the tests to compare. */
export const TOOL = "buckets";
export const STEP_URL = `/api/v1/setup/steps/${TOOL}/aws-connect`;
export const ACCOUNT = "444455556666";
export const VALUE = `tidewater-connect:1:${ACCOUNT}:us-east-1:3f9c2a71-5b0e-4c1d-9a62-e0d4b7a81c55:b81d04ce-7a23-4f6e-8c90-2d5f1e63a9b7`;
export const UPLOAD = "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/template?stackName=tidewater-s3";
export const VALUE_2 = `tidewater-connect:2:${ACCOUNT}:us-east-1:3f9c2a71-5b0e-4c1d-9a62-e0d4b7a81c55:b81d04ce-7a23-4f6e-8c90-2d5f1e63a9b7:files-for-tidewater`;
export const FILE = "Description: made up\nParameters:\n  BucketRegion:\n    Default: \"us-east-1\"\n";
export const EXACT = "AccessDeniedException: Untrusted certificate. Insufficient certificate";
export const NOT_TRIED = "Not tried yet: there is no bucket to try it in.";

interface Said { ok: boolean | null; words: string; title?: string }
const SIGNED = { ok: true, words: "Without your password, and without you." };
const NOT_TRIED_EITHER = [{ ok: false, title: "It didn’t look for your buckets", words: "Not tried, because this computer couldn’t sign in." },
  { ok: false, title: "It didn’t try to open a file", words: "Not tried, because this computer couldn’t sign in." }];
/** The three failed tests that are not a refused sign-in, in the S3 tool's own words. */
export const FAILS: Record<"tooWide" | "listRefused" | "notReached", Said[]> = {
  tooWide: [SIGNED, { ok: true, words: "There are 2." },
    { ok: false, title: "It could open a file", words: "The role allows more than Tidewater’s does. Delete the stack named tidewater-s3 in AWS and connect again." }],
  listRefused: [SIGNED, { ok: false, title: "It couldn’t see your buckets", words: "AWS refused the list. The role may have been changed since it was made." },
    { ok: false, title: "It couldn’t try to open a file", words: "There was no file to try, so this stays unproven for now." }],
  notReached: [{ ok: false, title: "This computer couldn’t sign in", words: "AWS could not be reached. Check this computer’s network and clock." }, ...NOT_TRIED_EITHER],
};

interface State { page: string; path: string; region: string; upload: string;
  /** As the step keeps it. The pages get a pasted one's account only once it matched. */
  returned: { account: string; region: string; stack?: string } | null; checks: Said[] | null; aws_answer?: string; other: boolean;
  matched: boolean; pasted: boolean }
/** The server's own sentences for a refusal. */
export const NOT_AVAILABLE = "Connecting to AWS this way is not available on this console yet.";
export const TWELVE = "Type all twelve digits.", NOT_SEEN = "This page is out of date, so nothing was tested. Reload the page.";

/** The stand-in: give its answers to mockApi. opts sets how the made-up AWS behaves. */
export function standIn(opts: { start?: Partial<State>; /** The test's sign-in is refused, until this is switched off. */ refuse?: boolean;
  /** Another failed test: the tool's three answers, until this is taken away (FAILS). */ fails?: Said[];
  /** A tool that says no page of AWS to upload on: there is nothing to open. */ noPage?: boolean;
  /** The setup file cannot be had: the tool's refusal. */ noFile?: string; /** A step after this one. */ then?: boolean;
  /** The account has no bucket yet: the third test cannot be tried. */ noBucket?: boolean;
  /** The account number entered in the first setup: AWS's value is compared with it, and nothing is kept of another account. */ entered?: () => string | null } = {}) {
  const state: State = { page: "intro", path: "have", region: "us-east-1",
    upload: opts.noPage ? "" : UPLOAD, returned: null, checks: null, other: false, matched: false, pasted: false, ...opts.start };
  // What was refused, and the stack that is left (account_check.py). A pasted value's account is never in them.
  let other: Record<string, string> | null = null, left: Record<string, string> | null = null, against: string | null = null;
  const entered = () => (state.path === "new" ? null : opts.entered?.() ?? null);
  const stackLeft = (v: { account: string; region: string; stack?: string }, pasted: boolean) => { const stack = v.stack ?? "tidewater";
    left = { region: v.region, stack, link: `https://${v.region}.console.aws.amazon.com/cloudformation/home?region=${v.region}#/stacks?filteringText=${stack}`, ...(pasted ? {} : { account: v.account }) }; };
  const refuse = (v: { account: string; region: string; stack?: string }, number: string, pasted: boolean) => {
    against = entered();
    other = { entered: number, ...(pasted ? {} : { connected: v.account }) };
    stackLeft(v, pasted);
    Object.assign(state, NO_VALUE, { page: "aws" });
  };
  const NO_VALUE = { returned: null, checks: null, matched: false, pasted: false };
  // AWS's link brought another account than the one entered: refused as it arrived.
  if (state.returned && !state.matched && entered() && entered() !== state.returned.account) refuse(state.returned, entered()!, state.pasted);
  const box = { state, done: false, refuse: !!opts.refuse, fails: opts.fails ?? null };
  const order = () => ["intro", "which", ...(state.path === "none" ? ["signup"] : []), "details", "aws", state.page === "paste" ? "paste" : "confirm", "done"];
  const step = (id: string, title: string, done: boolean) => ({ tool: TOOL, tool_name: "Amazon S3", id, title, description: "", skippable: false,
    fields: [], state: done ? "done" : "pending", made: [] });
  const shown = () => {
    const { matched, returned, ...rest } = state;
    return { ...rest, returned: returned && { region: returned.region, stack: returned.stack ?? "tidewater", ...(matched || !state.pasted ? { account: returned.account } : {}) }, pages: order(),
      ...(returned && (matched || entered() === returned.account) ? { account_checked: true } : {}) };
  };
  const reply = (more: Record<string, unknown> = {}, status = 200) => ({ status, body: {
    step: { tool: TOOL, id: "aws-connect", state: box.done ? "done" : "pending", made: [] }, state: shown(),
    ...(other && against === entered() ? { other_account: other } : {}), ...(left && !(state.matched && left.account === state.returned?.account) ? { left_stack: left } : {}), ...more } });
  const refused = (status: number, error: string) => ({ status, body: { error } });
  const post = (_url: string, body: unknown) => {
    const { action, input = {} } = body as { action: string; input?: Record<string, string> };
    other = null;   // read: whatever is pressed next goes on from it
    if (action === "go") state.page = input.page;
    else if (action === "back") state.page = state.page === "paste" ? "aws" : state.page === "confirm" && state.pasted && state.returned ? "paste" : order()[Math.max(0, order().indexOf(state.page) - 1)];
    else if (action === "choose") { state.path = input.path; state.page = input.path === "none" ? "signup" : "details"; }
    else if (action === "details") {
      Object.assign(state, { region: input.region, page: "aws" });
    } else if (action === "link") {
      if (opts.noPage) return refused(409, NOT_AVAILABLE);
      return reply({ open: UPLOAD });
    } else if (action === "returned") {
      const m = /^tidewater-connect:[12]:(\d{12}):([a-z0-9-]+):[0-9a-f-]+:[0-9a-f-]+(?::([A-Za-z][A-Za-z0-9-]*))?$/.exec(input.value);
      if (!m) return reply({ field_errors: { value: "That isn’t a value Tidewater made." } });
      const came = { account: m[1], region: m[2], stack: m[3] ?? "tidewater" }, number = entered() ?? (input.account ?? "").replace(/[\s-]/g, "");
      if (!/^\d{12}$/.test(number)) return reply({ field_errors: { account: TWELVE } });
      if (number !== came.account) { refuse(came, number, true); return reply(); }
      // Nothing is tested here. The action is the paste box's; AWS's link comes by the return address.
      Object.assign(state, { returned: came, region: m[2], checks: null, matched: !entered(), pasted: true, page: "confirm" });
    } else if (action === "other") {
      if (state.returned) { stackLeft(state.returned, state.pasted && !state.matched); other = state.pasted ? null : { connected: state.returned.account }; against = entered(); }
      Object.assign(state, NO_VALUE, { other: true, page: "details" });
    }
    else if (action === "test") {
      if (!state.returned) return refused(409, "There is no value from AWS yet. Go to AWS first, or paste the value.");
      if (!state.matched) {
        const number = entered();
        if (number && number !== state.returned.account) { refuse(state.returned, number, state.pasted); return reply(); }
        if (!number && state.pasted) { Object.assign(state, NO_VALUE, { page: "paste" }); return reply({ field_errors: { account: TWELVE } }); }
        if (!number && input.account !== state.returned.account) return refused(409, NOT_SEEN);
        state.matched = true;
      }
      state.checks = box.fails ?? (box.refuse ? [{ ok: false, title: "This computer couldn’t sign in", words: "AWS answered, but it didn’t accept this computer." }, ...NOT_TRIED_EITHER]
        : [{ ok: true, words: "Without your password, and without you." }, { ok: true, words: opts.noBucket ? "There are none yet." : "There are 2." },
          opts.noBucket ? { ok: null, words: NOT_TRIED } : { ok: true, words: "That’s the proof that your files stay yours." }]);
      state.aws_answer = box.refuse ? EXACT : undefined;
      state.page = "done";
    } else if (action === "finish") box.done = true;
    else return refused(422, "The step has no such action.");
    return reply();
  };
  const answers: Record<string, Answer> = {
    "/api/v1/setup/steps": () => {
      const steps = [step("aws-connect", "Connect AWS", box.done), ...(opts.then ? [step("first-bucket", "First bucket", false)] : [])];
      const current = box.done ? (opts.then ? { tool: TOOL, id: "first-bucket" } : null) : { tool: TOOL, id: "aws-connect" };
      return { body: { phase: current ? "steps" : "done", console_steps: [{ id: "setup-code", state: "done" }, { id: "owner", state: "done" }], steps,
        waiting: [], current, pending: current ? 1 : 0 } };
    },
    [STEP_URL]: () => reply(),
    [`POST ${STEP_URL}`]: post,
    [`${STEP_URL}/file`]: () => (opts.noFile ? refused(502, opts.noFile) : { body: FILE }),
    [`/api/v1/setup/steps/${TOOL}/first-bucket`]: { step: { tool: TOOL, id: "first-bucket", state: "pending", made: [] },
      answer: { status: "waiting", made: [], view: { heading: "Make your first bucket" } } },
    "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/plugins/now": { lines: [] },
  };
  return { box, answers };
}
