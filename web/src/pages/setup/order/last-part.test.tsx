import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { toolsStandIn } from "@/pages/setup/tools/stand-in";
import { W } from "@/pages/sign-in/setup-words";
import { placeNow, type SignInChoice } from "@/pages/sign-in/state";
import { placeOf, type Choices, type Install } from "./state";
import { E } from "./words";

// The first setup's last part: the tools first, then the page between, then AWS sign-in, which can wait. The choices are the real module's; the server is made up.

const ACCOUNT = "444455556666", KEPT = "/api/v1/setup/place", CHOICE = "/api/v1/signin-choice";
const S: SignInChoice = { choice: null, aws_ready: false, on: false, from_settings: false, problem: "", next: "/app/first-run", first_setup: true };
const each = (on: boolean) => ({ level: "basic", region: "us-east-1", account: on ? ACCOUNT : null, on });
const base = (over: Partial<Choices> = {}): Choices => ({ v: 1, mark: "1", admin: "admin", tools: ["s3"], signin: "aws", signin_fixed: false, confirmed: "2026-12-26T20:00:00Z", begun: true, each: { s3: each(true) }, ...over }) as Choices;
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const path = () => (window.location.pathname + window.location.hash).replace(/^\/app/, "") || "/";

function server(c: Choices, kept: Record<string, unknown> = {}, signin: Partial<SignInChoice> = {}, more: Parameters<typeof mockApi>[0] = {}) {
  const now = { choices: c, kept, signin: { ...S, ...signin } };
  const calls = mockApi({ ...toolsStandIn({ picked: ["buckets"], installed: ["buckets"], on: ["buckets"] } as Parameters<typeof toolsStandIn>[0]).answers, "/api/v1/me": { ...ADMIN_ME, identity: "owner" },
    [KEPT]: () => ({ body: { v: 1, kept: now.kept } }),
    ["PATCH " + KEPT]: (_u: string, b: unknown) => { now.kept = Object.fromEntries(Object.entries({ ...now.kept, ...(b as object) }).filter(([, v]) => v !== null)); return { body: { v: 1, kept: now.kept } }; },
    [CHOICE]: () => ({ body: now.signin }),
    ["POST " + CHOICE]: (_u: string, b: unknown) => { const choice = (b as { choice: "aws" | "password" }).choice; now.signin = { ...now.signin, choice, first_setup: false }; now.choices = { ...now.choices, signin_fixed: true }; return { body: now.signin }; },
    "/api/v1/setup/choices": () => ({ body: now.choices }), "/api/v1/identity-center": { base: "", address: "https://console.test", file_saved: false, tested: null, on: false, group: "", has_admin: false, last_test: null, from_settings: false, provider: "identity-center" },
    "/api/v1/setup/tool-install": { here: true, running: false, tools: [{ id: "s3", state: "installed" }] }, ...more });
  return { now, calls };
}
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); sessionStorage.setItem("tw_first_run_shown", "1"); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

describe("the order", () => {
  const install = { here: true, running: false, tools: [{ id: "s3", state: "installed" }] } as Install;
  const at = (c: Choices, signin: Partial<SignInChoice> = {}) => placeOf({ choices: c, signin: { ...S, ...signin }, all: [], install, number: ACCOUNT });
  it("sets up AWS sign-in before the tools", () => {
    expect(at(base({ each: { s3: each(false) } } as Partial<Choices>))).toBe("aws");
    expect(at(base(), { on: true, choice: "aws" })).toBe("connect");
    expect(at(base({ signin: "admin" }), { first_setup: false, choice: "password" })).toBe("connect");
  });
  it("asks for the AWS account first, once", () => {
    expect(placeOf({ choices: base({ confirmed: null, begun: false, each: {}, tools: [] } as unknown as Partial<Choices>), signin: S, all: [], install, number: null })).toBe("account");
  });
});

describe("Set up AWS sign-in in Settings, People", () => {
  const people = (c: Choices, signin: Partial<SignInChoice>, on: boolean) => {
    const off = toolsStandIn({ picked: ["buckets"], installed: ["buckets"], on: on ? ["buckets"] : [] } as Parameters<typeof toolsStandIn>[0]).answers;
    return server(c, {}, signin, { ...(on ? {} : off), "/api/v1/people/list": { mode: "password", minutes: 60, read: null, cut: false, people: [], groups: [] } });
  };
  it("leads to where the setup stands while no AWS account is chosen, and says so", async () => {
    people(base({ tools: [], each: {}, confirmed: null } as Partial<Choices>), {}, false);
    openAt("/settings/people");
    expect(await screen.findByText(new RegExp(E.first))).toBeVisible();
    expect(screen.queryByRole("button", { name: "Set up AWS sign-in" })).toBeNull();
  });
  it("goes straight to its first page when the tools are on and it is next", async () => {
    people(base(), {}, true);
    openAt("/settings/people");
    await press("Set up AWS sign-in");
    await title(W.how.title);
    expect(screen.queryByText(new RegExp(E.first))).toBeNull();
  });
  it("asks how to sign in when that was settled and a tool is on, and goes on from there", async () => {
    people(base({ tools: ["s3", "ec2"], each: { s3: each(true), ec2: each(false) }, signin: "admin", signin_fixed: true } as Partial<Choices>), { choice: "password", first_setup: false }, true);
    openAt("/settings/people");
    await press("Set up AWS sign-in");
    await title(W.choose.title);
    await userEvent.click(screen.getByRole("radio", { name: new RegExp(W.choose.aws[0]) }));
    await press(W.choose.next);
    await title(W.how.title);
  });
});

describe("AWS sign-in, put off", () => {
  it("Keep the admin account only takes the card away", async () => {
    const { now } = server(base(), { part: "later" }, { choice: "password", first_setup: false });
    openAt("/");
    await press(E.home.drop[0]);
    await waitFor(() => expect(screen.queryByText(E.home.signin[0])).toBeNull());
    expect(now.kept.part).toBeUndefined();
    expect(placeNow().fits).toBeNull();
    expect(path()).toBe("/");
  });
});
