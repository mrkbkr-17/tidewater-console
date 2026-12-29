import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { open as goOn, questions } from "@/lib/one-window";
import { save } from "@/pages/first-run/ConnectAws";
import { standIn, STEP_URL } from "@/pages/first-run/connect-stand-in";
import { C } from "@/pages/first-run/connect-words";
import { T } from "@/pages/setup/tools/words";
import { FILE_NAME, NEW_ACCOUNT, readNew, switchRole } from "./new-account";
import { W } from "./setup-words";

// A separate AWS account for Tidewater: its three pages from the sign-in pages and from the tools, the link back, "Open the new account"
// and "This isn’t the new account". The server is a stand-in that answers as tool_steps/new_account.py does; made-up numbers, no AWS.

const N = W.apart, NUMBER = "444455556666", MAIL = "aws-lab@example.com";
const UPLOAD = "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/template?stackName=tidewater-new-account";
const FIRST = { choice: "aws", aws_ready: false, on: false, from_settings: false, problem: "", next: "/app/first-run#start", first_setup: true };
const IC = { base: "", address: "https://console.test", file_saved: false, tested: null, on: false, group: "", has_admin: false,
  last_test: null, from_settings: false, provider: "identity-center" };
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const path = () => window.location.pathname;
const place = (apart: string) => localStorage.setItem("tw_sign_in_place", JSON.stringify({ fits: null, page: "", apart }));

function open(at: string, opts: { state?: string; first?: boolean; connect?: Parameters<typeof standIn>[0]; number?: string | null; more?: Record<string, Answer> } = {}) {
  const now = { offered: true, state: opts.state ?? "off", name: "", email: "", account: "", role: "OrganizationAccountAccessRole", stack: "tidewater-new-account", upload: UPLOAD };
  if (now.state !== "off") Object.assign(now, { name: "Lab", email: MAIL });
  if (now.state === "made") Object.assign(now, { email: "", account: NUMBER, upload: "" });
  const connect = standIn(opts.connect);
  let number = opts.number ?? null;
  const calls = mockApi({ "/api/v1/me": ADMIN_ME, "/api/v1/identity-center": IC, "/api/v1/signin-choice": { ...FIRST, first_setup: opts.first ?? true },
    ...connect.answers, "/api/v1/setup/aws-account": () => ({ body: { number } }),
    "POST /api/v1/setup/aws-account": (_u: string, b: unknown) => { number = (b as { number: string | null }).number; return { body: { number } }; },
    [NEW_ACCOUNT]: () => ({ body: { ...now } }),
    ["POST " + NEW_ACCOUNT]: (_u: string, b: unknown) => {
      const { action, input } = b as { action: string; input: Record<string, string> };
      if (action === "not_made") now.state = "named";
      if (action === "have") {
        if (!/^\d{12}$/.test(input.account.replace(/ /g, ""))) return { body: { ...now, field_errors: { account: "Type the new account’s number. It has 12 digits." } } };
        Object.assign(now, { state: "made", account: input.account.replace(/ /g, "") });
      }
      if (action === "save") {
        if (now.state === "started") return { status: 409, body: { error: "AWS may have made this account already." } };
        Object.assign(now, input, { state: "named" });
      }
      return { body: { ...now } };
    }, ...opts.more });
  saved.mockImplementation(async (from: string) => { if (from.startsWith(NEW_ACCOUNT)) now.state = "started"; });
  const view = openAt(at);
  return { now, calls, connect, view, posts: () => calls.filter((c) => c.method === "POST" && !c.url.endsWith("/aws-link")).map((c) => c.body) };
}
let saved: ReturnType<typeof vi.fn<(from: string, name: string) => Promise<void>>>;
beforeEach(() => { sessionStorage.clear(); localStorage.clear(); sessionStorage.setItem("tw_first_run_shown", "1"); saved = vi.fn(); vi.spyOn(save, "file").mockImplementation(saved); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("its pages", () => {
  it("name, email, AWS: a side way without a count", async () => {
    const { posts } = open("/first-run/new-account-name", { first: false });
    await title(N.name.title);
    expect(screen.queryByText(/^Step \d/)).toBeNull();
    await press(N.name.next);
    expect(screen.getByText(N.name.empty)).toBeVisible();
    await userEvent.type(screen.getByLabelText(N.name.label), "Lab");
    await press(N.name.next);
    await title(N.email.title);
    await userEvent.type(screen.getByLabelText("Email address for Lab"), "aws-lab");
    await press(N.email.next);
    expect(screen.getByText(N.email.wrong)).toBeVisible();
    await userEvent.type(screen.getByLabelText("Email address for Lab"), "@example.com");
    await press(N.email.next);
    await title(N.make.title);
    expect(saved).not.toHaveBeenCalled();   // only its own button downloads it
    await press(N.make.download);
    expect(saved).toHaveBeenCalledWith(NEW_ACCOUNT + "/file", FILE_NAME);
    await screen.findByRole("button", { name: N.make.again });
    expect(posts()).toEqual([{ action: "save", input: { name: "Lab", email: MAIL } }]);
  });
  it("with the file handed out, other answers need the person's word that AWS made none", async () => {
    const { posts } = open("/first-run/new-account-email", { first: false, state: "started" });
    await userEvent.type(await screen.findByLabelText("Email address for Lab"), ".org");
    await press(N.email.next);
    expect(await screen.findByText("AWS may have made this account already.")).toBeVisible();
    await press(N.email.notMade);
    await title(N.make.title);
    expect(posts().slice(-2)).toEqual([{ action: "not_made", input: {} }, { action: "save", input: { name: "Lab", email: MAIL + ".org" } }]);
  });
  it.each(["signed-out", "old", "unusable"])("a link that kept no number says why (%s)", async (why) => {
    open("/sign-in/new-account#" + why, { first: false, state: "started" });
    await title(N.make.title);
    expect(screen.getByRole("alert")).toHaveTextContent(N.make.why[why][0]);
  });
  it("waits for AWS once the file was handed out, says so, and goes on where the server says", async () => {
    const to = vi.spyOn(goOn, "to").mockImplementation(() => {});
    let says: object = {};
    questions.on = true;
    try {
      const { calls } = open("/first-run/new-account-make", { first: false, state: "named", more: { "POST /api/v1/setup/windows": () => ({ body: says }) } });
      const asked = () => calls.filter((c) => c.url === "/api/v1/setup/windows").map((c) => c.body);
      await title(N.make.title);
      expect(document.body).toHaveTextContent("Then open the link in the row BackToTidewater. This window then shows the next step by itself.");
      expect(asked()).toEqual([]);
      await press(N.make.download);
      await waitFor(() => expect(asked()[0]).toMatchObject({ at: "new-account", last: false }));
      says = { goes_on: "x", to: "/app/sign-in/new-account" };
      window.dispatchEvent(new Event("focus"));
      await waitFor(() => expect(to).toHaveBeenCalledWith("/app/sign-in/new-account"));
    } finally { questions.on = false; }
  });
  it("the account is there when the page is looked at again: on to the account", async () => {
    const { now } = open("/first-run/new-account-make", { first: false, state: "started" });
    await title(N.make.title);
    Object.assign(now, { state: "made", account: NUMBER });
    window.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(path()).toBe("/app/first-run"));
  });
});

describe("what the new account costs", () => {
  it.each(["/first-run"])("the page about the name starts with it (%s)", async (base) => {
    open(base + "/new-account-name", { first: base === "/sign-in" });
    await title(N.name.title);
    expect(screen.getByText("AWS creates a separate, empty account under your main one. AWS doesn’t charge for the account itself, and your main account pays for what is used in it.")).toBeVisible();
  });
});

describe("AWS's free plan", () => {
  it.each(["/first-run"])("the page about the name warns what a second account does to it, in a yellow box before the name (%s)", async (base) => {
    open(base + "/new-account-name", { first: base === "/sign-in" });
    await title(N.name.title);
    const box = screen.getByText("Is your main account on AWS’s free plan?").parentElement!, field = screen.getByLabelText(N.name.label);
    expect(box).toBeVisible();
    expect(box).toHaveClass("bg-warn-soft", "text-warn");
    expect(box).toHaveTextContent(/^Is your main account on AWS’s free plan\? ?Creating a second account ends your free credits\. From then on AWS bills what you use\.$/);
    expect(box.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(field).toHaveAccessibleDescription(expect.stringContaining(N.name.plan[1]));   // also for someone who tabs straight to the field
  });
});

describe("from the tools", () => {
  it("the region page offers it only when no number is known; its pages have no count and stay under Connect to AWS", async () => {
    const { view } = open("/first-run", { first: false, connect: { start: { page: "details" } }, number: "111122223333" });
    await title(T.region.title);
    await waitFor(() => expect(screen.queryByRole("button", { name: N.link })).toBeNull());
    view.unmount();
    open("/first-run", { first: false, connect: { start: { page: "details" } } });
    await userEvent.click(await screen.findByRole("button", { name: N.link }));
    await title(N.name.title);
    expect(path()).toBe("/app/first-run/new-account-name");
    expect(screen.queryByText(/^Page /)).toBeNull();
    await press(N.name.old);
    await title(T.region.title);
  });

  it("after AWS's link: the region with the box, then the new account is opened, then the setup file", async () => {
    place("tools");
    const { posts } = open("/sign-in/new-account", { first: false, state: "made", connect: { start: { page: "details" } } });
    await title(T.region.title);
    expect(screen.getByText("For this AWS account").parentElement).toHaveTextContent("For this AWS account4444 5555 6666Lab");
    await press(C.apart.nextOpen);
    await title(C.apart.title);
    expect(posts()).toEqual([{ action: "choose", input: { path: "new" } }, { action: "details", input: { region: "us-east-1" } }]);
    const aws = screen.getByRole("link", { name: /^Open the new account/ });
    expect(aws).toHaveAttribute("href", "https://signin.aws.amazon.com/switchrole?account=444455556666&roleName=OrganizationAccountAccessRole&displayName=Lab");
    await press(C.apart.root);
    expect(await screen.findByRole("dialog", { name: "If you use the root email address" })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await press(C.apart.next);
    await title(T.confirm.of("Amazon S3"));
    expect(document.body).toHaveTextContent("Use this AWS account4444 5555 6666LabIt’s the number you gave. AWS shows it at the top right.");
    expect(document.body.textContent).not.toMatch(/main AWS account|about 5 minutes|A new AWS account/);
    await press(C.back);
    await title(C.apart.title);
  });

  it("the setup done in the main account: nothing is connected, and on in the new one", async () => {
    place("tools");
    open("/first-run#paste-other-account", { first: false, state: "made", connect: { start: { page: "aws", path: "new" } } });
    await title(C.apart.main.title);
    expect(screen.getByRole("alert")).toHaveTextContent("Nothing is connectedThe setup was done in another account, probably your main one, not in Lab.");
    expect(window.location.hash).toBe("");
    await press(C.apart.main.again("Lab"));
    await title(C.apart.title);
  });
  it("the same for a value that was pasted", async () => {
    place("tools");
    open("/first-run", { first: false, state: "made", connect: { start: { page: "paste", path: "new" } }, more: {
      ["POST " + STEP_URL]: () => ({ body: { step: { state: "pending", made: [] }, state: { page: "paste", path: "new", region: "us-east-1" }, field_errors: { value: "Another account." }, in_main: true } }) } });
    await title(C.paste.title);
    await userEvent.type(screen.getByLabelText(C.paste.label), "tidewater-connect:1:x");
    await press(C.paste.test);
    await title(C.apart.main.title);
  });
});

it("reads the server's answer with care", () => {
  expect(readNew(null)).toMatchObject({ offered: false, state: "off" });
  expect(readNew({ offered: true, state: "made", account: "12", upload: "https://evil.example/" })).toMatchObject({ state: "off", account: "", upload: "" });
  expect(switchRole(readNew({ offered: true, state: "made", account: NUMBER, name: "A & B" }))).toContain("&displayName=A%20%26%20B");
});
