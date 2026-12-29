import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { leave } from "@/lib/aws-window";
import { save } from "@/pages/first-run/ConnectAws";
import { ACCOUNT, TOOL, standIn } from "@/pages/first-run/connect-stand-in";
import { W as F } from "@/pages/first-run/words";
import { W as S } from "@/pages/sign-in/setup-words";
import { forgetPortal, keepPlace, placeNow } from "@/pages/sign-in/state";
import { AWS_ON } from "./AwsOnBox";
import { B } from "./budget/words";
import { TOOLS, toolsStandIn } from "./tools/stand-in";
import { A } from "./aws/words";
import { T } from "./tools/words";

// The address of the person's AWS sign-in page through the whole first setup, and how the last page ends. Offline, made-up accounts, no AWS.

const LINK = "https://example.awsapps.com/start", GROUP = "1111aaaa-2222-3333-4444-5555aaaa7777";
const CHOICE = "/api/v1/signin-choice", IC = "/api/v1/identity-center", BUDGET = "/api/v1/setup/budget";
const kept = () => localStorage.getItem("tw_sign_in_place") ?? "";
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
/** The server's answer, as aws_link.py makes it from what was kept. */
const WAY = { "POST /api/v1/setup/aws-link": () => { const link = placeNow().link, open = "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/template?stackName=tidewater";
  return { body: link ? { kind: "both", open: link + "/#/console?account_id=" + ACCOUNT + "&destination=x", page: open, portal: link } : { kind: "number", open, page: open, portal: "" } }; } };

/** Amazon S3 alone to choose from, on once its step is done. */
function choice(step: { box: { done: boolean } }): Record<string, Answer> {
  let picked: string[] | null = null;
  const now = () => ({ picked, next: picked && !step.box.done ? TOOL : null, first_setup: !step.box.done });
  return { "/api/v1/plugins": toolsStandIn({ installed: [TOOL] }).answers["/api/v1/plugins"], [TOOLS]: () => ({ body: { tools: { [TOOL]: { on: step.box.done } }, ...now() } }),
    ["POST " + TOOLS]: (_u: string, b: unknown) => { picked = (b as { picked: string[] }).picked; return { body: now() }; } };
}

/** A console in its first setup: the sign-in part's answers beside the S3 step's stand-in. */
function live(opts: Parameters<typeof standIn>[0] & { on?: boolean; /** With the choice of tools. */ tools?: boolean } = {}, more: Record<string, Answer> = {}) {
  const now = { on: opts.on ?? true, first: false };
  const step = standIn({ entered: () => ACCOUNT, ...opts });
  const signIn = () => ({ choice: now.on ? "aws" : "password", aws_ready: now.on, on: now.on, from_settings: false, problem: "", next: "/app/first-run", first_setup: now.first });
  const ic = () => ({ base: "b", address: "https://console.test", file_saved: true, on: now.on, group: "", has_admin: true, last_test: null, from_settings: false,
    provider: "identity-center", own_group: { id: GROUP, name: "Harbor crew" }, tested: now.on ? null : { name: "Robin", groups: [GROUP] } });
  const calls = mockApi({ "/api/v1/me": ADMIN_ME, ...WAY, ...step.answers, "/api/v1/setup/aws-account": { number: ACCOUNT }, [CHOICE]: () => ({ body: signIn() }), [IC]: () => ({ body: ic() }),
    ["POST " + IC + "/activate"]: () => { Object.assign(now, { on: true, first: false }); return { body: { ok: true } }; },
    ["POST " + CHOICE]: () => { Object.assign(now, { on: false, first: false }); return { body: signIn() }; }, ...(opts.tools ? choice(step) : {}), ...more });
  return { ...step, now, calls };
}
const confirmPage = { start: { page: "aws" } };

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  sessionStorage.setItem("tw_first_run_shown", "1");
  vi.spyOn(leave, "tab").mockImplementation(() => ({ to: vi.fn(), shut: vi.fn() }));
  vi.spyOn(save, "file").mockResolvedValue();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the address of the AWS sign-in page", () => {
  it("is on the page after a wrong account too", async () => {
    keepPlace({ link: LINK });
    live({ start: { page: "confirm", returned: { account: "111122223333", region: "us-east-1" } } });
    openAt("/first-run", false, { twConnect: "confirm" });
    await title(T.other.title);
    await userEvent.click(screen.getByRole("radio", { name: /the one I gave/ }));
    await press("Next: start again in the right account");
    await title(T.confirm.of("Amazon S3"));
    expect(await screen.findByText("It opens your AWS sign-in page with this account chosen.", { exact: false })).toBeInTheDocument();
  });

  it("stays after Skip for now and Back to the console", async () => {
    keepPlace({ link: LINK });
    live();
    openAt("/first-run");
    await userEvent.click(await screen.findByRole("link", { name: F.skip }));
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
    cleanup();
    openAt("/first-run", false, { twConnect: "intro" });
    await userEvent.click(await screen.findByRole("link", { name: F.toConsole }));
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
    await new Promise((r) => setTimeout(r, 50));
    expect(placeNow().link).toBe(LINK);
  });

  it("is not shown to somebody who is no admin", async () => {
    keepPlace({ link: LINK });
    live(confirmPage, { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"] } });
    openAt("/first-run", false, { twConnect: "aws" });
    await title(T.confirm.of("Amazon S3"));
    expect(screen.queryByText(A.portal.open)).toBeNull();
    expect(document.body.innerHTML).not.toContain("awsapps");
  });

  it("stays when AWS sign-in is put off, as every tool uses it", async () => {
    keepPlace({ fits: "have", page: "add", link: LINK });
    live({ on: false }).now.first = true;
    openAt("/sign-in/add");
    await press(S.later);
    await waitFor(() => expect(placeNow()).toMatchObject({ fits: "have", page: "add", link: LINK, part: "later" }));
  });

  it("goes on Sign out, and stays when that did not work", async () => {
    keepPlace({ link: LINK });
    const went = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    let ok = false;
    live({}, { "POST /signin/sign-out": () => (ok ? { body: { signed_out: true, next: "" } } : { status: 403, body: { error: "No." } }) });
    openAt("/settings/appearance");
    await userEvent.click((await screen.findAllByRole("button", { name: "Sign out" }))[0]);
    await screen.findAllByText("No.");
    expect(placeNow().link).toBe(LINK);
    ok = true;
    await userEvent.click(screen.getAllByRole("button", { name: "Sign out" })[0]);
    await waitFor(() => expect(went).toHaveBeenCalled());
    expect(kept()).not.toContain("awsapps");
    forgetPortal();   // nothing kept: nothing to do
  });
});

describe("the last page", () => {
  const done = { start: { page: "confirm", returned: { account: ACCOUNT, region: "us-east-1" } } };
  const on = () => title(T.on.title(T.s3));
  const budget = (state: string) => ({ [BUDGET]: { offered: true, state, tool: "", account: ACCOUNT } });

  it.each([["no word of a budget", {}], ["with the optional budget", budget("off")]])("%s: Tidewater is ready, and Open Tidewater opens Home", async (_why, more) => {
    live(done, more);
    openAt("/first-run#confirm");
    await on();
    const open = await screen.findByRole("button", { name: B.confirm.done });
    expect(open.className).toContain("bg-accent");
    expect(screen.getByText(T.on.ready).parentElement).toHaveTextContent(T.on.ready + AWS_ON.line);
    expect(screen.queryByRole("button", { name: F.continue })).toBeNull();
    await userEvent.click(open);
    await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
  });

  it.each([["another step", { then: true }, {}, "Make your first bucket"]])("%s follows: Continue, as before", async (_why, opts, more, next) => {
    live({ ...done, ...opts }, more);
    openAt("/first-run#confirm");
    await on();
    await press(F.continue);
    expect(await screen.findByRole("heading", { name: next })).toBeVisible();
  });

  it("has no line about AWS sign-in where that is off", async () => {
    live({ ...done, on: false });
    openAt("/first-run#confirm");
    await on();
    expect(await screen.findByRole("button", { name: B.confirm.done })).toBeVisible();
    expect(screen.getByText(T.on.ready)).toBeVisible();
    expect(screen.queryByText(new RegExp(AWS_ON.line))).toBeNull();
  });
});