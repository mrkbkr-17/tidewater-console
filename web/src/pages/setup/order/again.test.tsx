import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { TOOL } from "@/pages/first-run/connect-stand-in";
import { toolsStandIn } from "@/pages/setup/tools/stand-in";
import { CHOICES, FACTS, INSTALL } from "./state";

// "... needs your OK again", the same page for every tool. Offline, made-up.

const LEVELS = [{ value: "look", title: "View", text: "", allows: "" }, { value: "basic", title: "Operate", text: "Now also restarts.", allows: "" }];
const fact = (id: string, name: string, can: string) => ({ id, name, line: "", levels: LEVELS, can: [{ title: can, text: "" }], cant: [{ title: "See your AWS password", text: "" }] });
const each = { s3: { level: "basic", region: "us-east-1", account: null, on: false }, ec2: { level: "basic", region: "us-west-2", account: null, on: false }, redshift: { level: "look", region: "us-west-2", account: null, on: false } };
function server(tools: (keyof typeof each)[], again: string[], confirm?: () => { status: number; body: unknown } | undefined) {
  const side = toolsStandIn({ entered: null, picked: tools.map((t) => (t === "s3" ? TOOL : t)), installed: [TOOL, "ec2"] });
  const kept = { v: 1, mark: "m1", admin: "admin", tools, signin: "admin", each: Object.fromEntries(tools.map((t) => [t, each[t]])), confirmed: again.length ? null : "2026-12-26T20:00:00Z", begun: true, again };
  const calls = mockApi({ ...side.answers, "/api/v1/setup/aws-account": { number: "444455556666" }, "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0, waiting: [] }, "/api/v1/setup/place": { v: 1, kept: null },
    "/api/v1/signin-choice": { choice: "password", aws_ready: false, on: false, from_settings: false, problem: "", next: "", first_setup: false },
    [CHOICES]: () => ({ body: kept }), ["POST " + CHOICES + "/confirm"]: () => confirm?.() ?? (Object.assign(kept, { again: [], confirmed: "2026-12-26T20:00:00Z" }), { body: kept }),
    [FACTS]: { tools: [fact("s3", "Amazon S3", "Its own list for S3"), fact("ec2", "Amazon EC2", "Its own list for EC2"), fact("redshift", "Amazon Redshift", "Its own list for Redshift")] },
    [INSTALL]: { here: true, running: false, tools: tools.map((id) => ({ id, state: "installed" })) } });
  return { ...side, kept, calls };
}
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const confirms = (calls: { method: string; url: string; body?: unknown }[]) => calls.filter((c) => c.method === "POST" && c.url === CHOICES + "/confirm").map((c) => c.body);
beforeEach(() => { vi.stubGlobal("open", vi.fn(() => null)); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

it.each([["s3", "Amazon S3", "S3"], ["ec2", "Amazon EC2", "EC2"], ["redshift", "Amazon Redshift", "Redshift"]] as const)("%s: its own list and one button, for that tool only", async (id, name, short) => {
  const { calls } = server(["s3", "ec2", "redshift"], [id]);
  openAt("/first-run");
  await title(name + " needs your OK again");
  expect(screen.getByText("What it may do has changed since you confirmed. This is its own list.")).toBeVisible();
  expect(screen.getByText("Its own list for " + short)).toBeVisible();
  expect(screen.queryByText("Check your choices")).toBeNull();
  await press("Confirm for " + name);
  await waitFor(() => expect(confirms(calls)).toEqual([{ mark: "m1", tool: id }]));
});

it("it changed once more under the button: nothing is confirmed, and the next press is for the new list", async () => {
  let first = true;
  const { calls, kept } = server(["ec2"], ["ec2"], () => { if (!first) return undefined; first = false; kept.mark = "m2"; return { status: 409, body: { error: "Your choices changed after you opened this page. Check them again." } }; });
  openAt("/first-run");
  await press("Confirm for Amazon EC2");
  expect(await screen.findByText("Your choices changed after you opened this page. Check them again.")).toBeVisible();
  await press("Confirm for Amazon EC2");
  await waitFor(() => expect(confirms(calls)).toEqual([{ mark: "m1", tool: "ec2" }, { mark: "m2", tool: "ec2" }]));
});
