import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockApi, openAt, type Call } from "@/components/blocks/ops-testkit";
import { ACCOUNT, STEP_URL, TOOL } from "@/pages/first-run/connect-stand-in";
import { open as goOn, questions } from "@/lib/one-window";
import { follow, save } from "@/pages/first-run/ConnectAws";
import { EC2, ec2File, OTHER, TOOLS, toolsStandIn } from "./stand-in";
import { said } from "@/test/account";

const button = (name: string | RegExp) => screen.findByRole("button", { name });
const press = async (name: string | RegExp) => userEvent.click(await button(name));
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const posts = (calls: Call[], url: string) => calls.filter((c) => c.method === "POST" && c.url === url).map((c) => c.body);
const start = (path: string, opts?: Parameters<typeof toolsStandIn>[0]) => {
  const side = toolsStandIn(opts), calls = mockApi(side.answers);
  openAt(path);
  return { ...side, calls };
};
beforeEach(() => {
  vi.stubGlobal("open", vi.fn(() => ({ opener: null, location: { href: "", replace: () => {} }, focus: () => {}, close: () => {}, closed: false })));
  URL.createObjectURL = vi.fn(() => "blob:made-up");
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

it("offers only the tools that can be chosen, and the button names the first pick", async () => {
  const { calls } = start("/first-run#start");
  await title("Which tools do you want?");
  expect(screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-label"))).toEqual(["Amazon S3", "Amazon EC2"]);
  expect(screen.getByText("Choose one or more. You turn them on one at a time, and can add others later.")).toBeVisible();
  expect(screen.queryAllByRole("checkbox", { checked: true })).toEqual([]);
  expect(await button("Next: set up your tools")).toBeDisabled();
  await userEvent.click(screen.getByRole("checkbox", { name: "Amazon EC2" }));
  await press("Next: turn on Amazon EC2");
  await title("What Tidewater may do with your servers");
  expect(posts(calls, TOOLS)).toEqual([{ picked: ["ec2"], next: "ec2" }]);
});

it("Skip for now sends nothing and opens Tidewater, which does not lead back; Finish setup opens the list again", async () => {
  const { calls } = start("/first-run#start");
  await userEvent.click(await screen.findByRole("checkbox", { name: "Amazon EC2" }));
  await userEvent.click(screen.getByRole("link", { name: "Skip for now" }));
  await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
  expect(posts(calls, TOOLS)).toEqual([]);
  expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1");
  await userEvent.click(within(await screen.findByTestId("setup-left")).getByRole("link", { name: "Finish setup" }));
  await title("Which tools do you want?");
});

it("the keyboard alone: choose, and the next page starts at its title", async () => {
  start("/first-run#start");
  const box = await screen.findByRole("checkbox", { name: "Amazon EC2" });
  box.focus();
  await userEvent.keyboard(" ");
  expect(box).toBeChecked();
  (await button("Next: turn on Amazon EC2")).focus();
  await userEvent.keyboard("{Enter}");
  const h = await title("What Tidewater may do with your servers");
  await waitFor(() => expect(h).toHaveFocus());
});

it("Amazon S3: three pages, AWS, the account checked by itself, then the next tool", async () => {
  const { calls, s3 } = start("/first-run#start", { picked: [TOOL, "ec2"] });
  await press("Next: turn on Amazon S3");
  await title("What Tidewater may do with Amazon S3");
  expect(screen.getByRole("img", { name: said("4444 5555 6666") })).toBeVisible();
  await press("Next: choose a region");
  await title("Where should new buckets be?");
  await press("Next: the steps on AWS");
  await title("Let Tidewater manage Amazon S3");
  expect(await button("Download the setup file")).toBeVisible();
  expect(posts(calls, STEP_URL)).toEqual([{ action: "choose", input: { path: "have" } }, { action: "details", input: { region: "us-east-1" } }]);
  cleanup();
  // Back by AWS's link.
  Object.assign(s3.state, { returned: { account: ACCOUNT, region: "us-east-1" }, page: "confirm" });
  openAt("/first-run#confirm");
  await title("What Tidewater may do with your servers");   // right on to the next tool
  expect(posts(calls, STEP_URL).slice(-2)).toEqual([{ action: "test", input: {} }, { action: "finish", input: {} }]);
  expect(posts(calls, TOOLS).at(-1)).toEqual({ picked: [TOOL, "ec2"], next: "ec2" });
  expect(posts(calls, TOOLS)).toHaveLength(2);
});

const PORTAL = "https://example.awsapps.com/start", UPLOAD_PAGE = "https://us-east-1.console.aws.amazon.com/cloudformation/home?region=us-east-1#/stacks/create/template?stackName=tidewater";
const onAws = { page: "aws" } as const, FILE_KEPT = async () => { await press("Download the setup file"); await button("Download the setup file again"); };
it("Amazon S3 on AWS, with the address of the sign-in page: that page first, then CloudFormation; the address goes nowhere else", async () => {
  localStorage.setItem("tw_sign_in_place", JSON.stringify({ link: PORTAL }));
  const server = toolsStandIn({ picked: [TOOL], s3: { start: onAws } }), calls = mockApi({ ...server.answers, "POST /api/v1/setup/aws-link": { kind: "portal", open: UPLOAD_PAGE, page: UPLOAD_PAGE, portal: PORTAL } });
  openAt(`/first-run?step=${TOOL}/aws-connect`);
  await title("Let Tidewater manage Amazon S3");
  await FILE_KEPT();
  expect(screen.getByRole("link", { name: /Open your AWS sign-in page/ })).toHaveAttribute("href", PORTAL);
  await press(/Open CloudFormation in AWS/);
  await waitFor(() => expect(posts(calls, STEP_URL)).toContainEqual({ action: "link", input: {} }));
  expect(window.open).toHaveBeenCalledWith("about:blank", "_blank", expect.stringContaining("popup"));
  expect(JSON.stringify(calls)).not.toMatch(/awsapps|ssoins/);
});

const keptLink = () => localStorage.getItem("tw_sign_in_place") ?? "";
const AWS_IS_ON = { "/api/v1/signin-choice": { choice: "aws", aws_ready: true, on: true, first_setup: false } };
it("the address of the sign-in page: still there for S3 with AWS sign-in on, also after a look at Home, and when the setup is finished", async () => {
  localStorage.setItem("tw_sign_in_place", JSON.stringify({ link: PORTAL }));
  sessionStorage.setItem("tw_first_run_shown", "1");
  const side = toolsStandIn({ picked: [TOOL], s3: { start: onAws } }), calls = mockApi({ ...side.answers, ...AWS_IS_ON });
  openAt("/");
  await waitFor(() => expect(calls.some((c) => c.url === TOOLS)).toBe(true));
  cleanup();
  openAt(`/first-run?step=${TOOL}/aws-connect`);
  await title("Let Tidewater manage Amazon S3");
  await FILE_KEPT();
  expect(keptLink()).toContain("awsapps");
  cleanup();
  Object.assign(side.s3.state, { returned: { account: ACCOUNT, region: "us-east-1" }, page: "confirm" });
  openAt("/first-run#confirm");
  await title("Amazon S3 is on");
  await new Promise((r) => setTimeout(r, 50));
  expect(keptLink()).toContain("awsapps");
});

it("the address of the sign-in page: kept with a tool left, and after Skip for now, as the setup is not over", async () => {
  localStorage.setItem("tw_sign_in_place", JSON.stringify({ link: PORTAL }));
  start("/first-run", { picked: [TOOL, "ec2"], on: [TOOL] });
  await title("What Tidewater may do with your servers");
  expect(keptLink()).toContain("awsapps");
  cleanup();
  start("/first-run#start");
  await title("Which tools do you want?");
  expect(keptLink()).toContain("awsapps");
  await userEvent.click(screen.getByRole("link", { name: "Skip for now" }));
  await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
  expect(keptLink()).toContain("awsapps");
});

it("the address of the sign-in page: still there once the setup is over, for a tool that is added later", async () => {
  localStorage.setItem("tw_sign_in_place", JSON.stringify({ link: PORTAL }));
  start("/first-run#start", { picked: [], over: true });
  await title("Which tools do you want?");
  cleanup();
  openAt("/");
  await new Promise((r) => setTimeout(r, 50));
  expect(keptLink()).toContain("awsapps");
});

it("Amazon S3 in another account: the number typed takes the place of the one kept", async () => {
  const { box } = start(`/first-run?step=${TOOL}/aws-connect`, { picked: [TOOL] });
  await press("Use another account");
  await userEvent.type(await screen.findByRole("textbox"), OTHER);
  await press("Next: what Tidewater may do");
  await title("What Tidewater may do with Amazon S3");
  expect(screen.getByRole("img", { name: said("7777 8888 9999") })).toBeVisible();
  expect(box.number).toBe(OTHER);
});

const cameBack = { page: "confirm", returned: { account: ACCOUNT, region: "us-east-1" } };
it("no number entered: the whole number is shown, and only the person's yes tests", async () => {
  const { calls } = start("/first-run#confirm", { picked: [TOOL], entered: null, s3: { start: cameBack } });
  await title("Is this the AWS account you want to use?");
  expect(document.body.textContent).toContain("AWS account4444 5555 6666");
  expect(posts(calls, STEP_URL)).toEqual([]);
  await press("Yes, test the connection");
  await title("Amazon S3 is on");
  expect(screen.getByText("What the test showed")).toBeVisible();
  // The next tool's link from AWS loads the page anew: what this one found is there for "Tidewater is ready" all the same.
  const kept = JSON.parse(sessionStorage.getItem("tw_setup_found")!) as { checks: unknown[] };
  expect(kept.checks).toHaveLength(3);
  await press("Open Tidewater");
  await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
});

it("the number changed after the test: the last step is refused, and no page says the tool is on", async () => {
  const side = toolsStandIn({ picked: [TOOL, "ec2"], s3: { start: cameBack } }), post = side.answers[`POST ${STEP_URL}`] as (u: string, b: unknown) => { body: Record<string, unknown> };
  const calls = mockApi({ ...side.answers, [`POST ${STEP_URL}`]: (u: string, b: unknown) => {
    if ((b as { action: string }).action !== "finish") return post(u, b);
    side.box.number = OTHER;   // in another tab
    const now = (side.answers[STEP_URL] as () => { body: { state: object } })().body;
    return { body: { ...now, state: { ...now.state, page: "aws", returned: null, checks: null, account_checked: false }, other_account: { entered: OTHER, connected: ACCOUNT } } };
  } });
  openAt("/first-run#confirm");
  await title("AWS answered from a different account");
  expect(posts(calls, STEP_URL).map((b) => (b as { action: string }).action)).toEqual(["test", "finish"]);
  await new Promise((r) => setTimeout(r, 50));
  expect(document.body.textContent).not.toMatch(/is on|Next tool/);
  expect(posts(calls, TOOLS)).toEqual([]);
});

it("several tools: turned on in the order they were ticked; the page between says On, Next, Later or Not picked", async () => {
  const { box, calls } = start("/first-run#start", { more: [["ledger", "Ledger"], ["redshift", "Redshift"]] });
  await title("Which tools do you want?");
  expect(screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-label"))).toEqual(["Amazon S3", "Amazon EC2", "Amazon Redshift", "Ledger"]);
  for (const name of ["Ledger", "Amazon EC2", "Amazon S3"]) await userEvent.click(screen.getByRole("checkbox", { name }));
  expect(await button("Next: turn on Ledger")).toBeEnabled();
  await userEvent.click(screen.getByRole("checkbox", { name: "Ledger" }));
  await userEvent.click(screen.getByRole("checkbox", { name: "Ledger" }));   // ticked again: now the last
  await press("Next: turn on Amazon EC2");
  await waitFor(() => expect(posts(calls, TOOLS)).toEqual([{ picked: ["ec2", TOOL, "ledger"], next: "ec2" }]));
  cleanup();
  box.on.add("ec2");
  openAt("/first-run");
  await title("What Tidewater may do with Amazon S3");   // right on to the next one
  cleanup();
  for (const id of [TOOL, "ledger"]) box.on.add(id);
  openAt("/first-run#on");   // the last picked one is on, and Redshift, which was not picked, holds nothing up
  await screen.findByText("Tidewater is ready");
  expect(screen.queryByText(/Next tool|Stop here/)).toBeNull();
  await press("Open Tidewater");
  await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
});

it("another account: nothing is connected; try again, or use that one, which goes to AWS again", async () => {
  const { box, s3 } = start("/first-run#confirm", { picked: [TOOL], entered: OTHER, s3: { start: cameBack } });
  await title("AWS answered from a different account");
  expect(screen.getByText("Nothing is connected. Amazon S3 stays off until you choose.")).toBeVisible();
  expect(s3.done).toBe(false);
  expect(await button("Next")).toBeDisabled();
  await userEvent.click(screen.getByRole("radio", { name: /the one I gave/ }));
  await press("Next: start again in the right account");
  await title("Let Tidewater manage Amazon S3");
  expect(box.number).toBe(OTHER);
});

it("another account, and use that one instead", async () => {
  const { box, calls, s3 } = start("/first-run#confirm", { picked: [TOOL], entered: OTHER, s3: { start: cameBack } });
  await userEvent.click(await screen.findByRole("radio", { name: /the one AWS answered from/ }));
  await press("Change the number");
  await title("Let Tidewater manage Amazon S3");
  expect(box.number).toBe(ACCOUNT);
  expect(s3.done).toBe(false);
  expect(posts(calls, `${TOOLS}/${TOOL}/use-account`)).toEqual([{ account: ACCOUNT }]);
  expect(posts(calls, STEP_URL).map((b) => (b as { action: string }).action)).not.toContain("other");   // the setup file, and the stack that is there, stay good
});

it("a refused sign-in shows today's page for it, and finishes nothing", async () => {
  const { s3, box } = start("/first-run#confirm", { picked: [TOOL], s3: { start: cameBack, refuse: true } });
  await title("This computer couldn’t sign in");
  expect(s3.done).toBe(false);
  expect(box.on.size).toBe(0);
});

// Without a page of its own its file comes from the details, and it is gone on from here (own-file.ts).
const EC2_AT = "/first-run?step=ec2/turn-on", ONE = { picked: ["ec2"], noPage: true };
it("Amazon EC2 in its own three pages, with Back one page at a time", async () => {
  const { calls } = start(EC2_AT, ONE);
  await userEvent.click(await screen.findByRole("radio", { name: /View/ }));
  expect(screen.queryByRole("button", { name: /skip/i })).toBeNull();
  await press("Next: choose a region");
  await title("Which region should hold Tidewater’s role?");
  await press("Back");
  await title("What Tidewater may do with your servers");
  expect(posts(calls, EC2)).toEqual([{ action: "continue", input: { level: "look" } }, { action: "back", input: {} }]);
  await press("Next: choose a region");
  await press("Next: the steps on AWS");
  await title("Confirm on AWS");
  expect(await screen.findByRole("link", { name: /Open CloudFormation in AWS/ })).toHaveAttribute("target", "_blank");
  await press("Continue");
  expect(await screen.findByText("Tidewater is ready")).toBeVisible();   // the step's own last page has the same title for a moment
  await title("Amazon EC2 is on");
  expect(document.body.textContent).toContain("Tidewater manages this AWS account:4444 5555 6666It sees 3 servers.");
  expect(await button("Open Tidewater")).toBeVisible();
  expect(posts(calls, TOOLS).at(-1)).toEqual({ picked: ["ec2"], next: null });
});

it("Amazon EC2's setup file is saved as S3's is, letter for letter, for the choices just made", async () => {
  const saved = vi.spyOn(save, "blob").mockImplementation(() => {});
  const last = async () => { const [blob, name] = saved.mock.lastCall!; return [await new Response(blob).text(), name]; };
  start(EC2_AT, ONE);
  await press("Next: choose a region");
  expect(saved).not.toHaveBeenCalled();
  await press("Next: the steps on AWS");
  await title("Confirm on AWS");
  expect(saved).not.toHaveBeenCalled();
  expect(screen.getByText("AWS shows you what is added before you agree.")).toBeVisible();
  expect(screen.queryByText(/under Details/)).toBeNull();
  await press("Download the setup file");
  expect(await last()).toEqual([ec2File("basic", "us-east-1"), "tidewater-ec2-setup.json"]);
  await press("Download the setup file again");
  expect(saved).toHaveBeenCalledTimes(2);
  expect(await last()).toEqual([ec2File("basic", "us-east-1"), "tidewater-ec2-setup.json"]);
  // Another level: another file, saved anew.
  await press("Back");
  await press("Back");
  await userEvent.click(await screen.findByRole("radio", { name: /View/ }));
  await press("Next: choose a region");
  await press("Next: the steps on AWS");
  await title("Confirm on AWS");
  expect(saved).toHaveBeenCalledTimes(2);
  await press("Download the setup file");
  expect((await last())[0]).toBe(ec2File("look", "us-east-1"));
});

it("a file of other choices, or none, in this tab: it is downloaded with its button; AWS's is there all the time", async () => {
  const saved = vi.spyOn(save, "blob").mockImplementation(() => {});
  sessionStorage.setItem("tw_own_file_ec2", ec2File("look", "us-east-1"));
  const side = toolsStandIn(ONE);
  side.box.page = "setup-confirm";
  mockApi(side.answers);
  openAt(EC2_AT);
  const get = await button("Download the setup file");
  expect(await screen.findByRole("link", { name: /Open CloudFormation in AWS/ })).toBeVisible();
  expect(screen.queryByText("Saved to your Downloads folder.")).toBeNull();
  await userEvent.click(get);
  expect(saved).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Saved to your Downloads folder.")).toBeVisible();
  cleanup();
  openAt(EC2_AT);   // read again in the same tab
  expect(await button("Download the setup file again")).toBeVisible();
});

it("a file that did not come whole is not saved: the page stays as the tool sent it", async () => {
  const saved = vi.spyOn(save, "blob").mockImplementation(() => {});
  start(EC2_AT, { ...ONE, noFile: true });
  await press("Next: choose a region");
  await press("Next: the steps on AWS");
  await title("Confirm on AWS");
  expect(saved).not.toHaveBeenCalled();
  expect(screen.getByText(/Copy the text under Details/)).toBeVisible();
  expect(screen.getByRole("link", { name: /Open AWS/ })).toBeVisible();
});

it("Back on a tool's first page is the choice of tools", async () => {
  start(EC2_AT, ONE);
  await title("What Tidewater may do with your servers");
  await press("Back");
  await title("Which tools do you want?");
  expect(screen.getByRole("checkbox", { name: "Amazon EC2" })).toBeChecked();
});

it("Amazon EC2 in another account, and a page without a mode drawn as before", async () => {
  const { box } = start(EC2_AT, { ...ONE, found: OTHER });
  await press("Next: choose a region");
  await press("Next: the steps on AWS");
  await press("Continue");
  await title("AWS answered from a different account");
  await userEvent.click(screen.getByText("Remove the stack from account", { exact: false, selector: "summary" }));
  expect(screen.getByText("tidewater-ec2")).toBeVisible();   // EC2's own stack, not S3's
  await userEvent.click(screen.getByRole("radio", { name: /the one AWS answered from/ }));
  await press("Change the number");
  await title("Confirm on AWS");
  expect(box.number).toBe(OTHER);
  expect(box.on.has("ec2")).toBe(false);
  cleanup();
  start(EC2_AT, { ...ONE, plain: true });
  await press("Next: choose a region");
  await press("Next: the steps on AWS");
  await press("Continue");
  expect(await screen.findByText("Which warehouse")).toBeVisible();
});

it("a server from before, and a tool that is not the next one, get the pages of before", async () => {
  start("/first-run#start", { old: true });
  await screen.findByText("Back to the console");
  expect(screen.queryByText("Which tools do you want?")).toBeNull();
  cleanup();
  start(`/first-run?step=${TOOL}/aws-connect`, ONE);
  await screen.findByRole("heading", { level: 1 });
  await waitFor(() => expect(screen.queryByText("Let Tidewater manage Amazon EC2")).toBeNull());
});

it.each([[false], [true]])("steps that cannot be read are asked for a few times, not for ever (a server from before: %s)", async (old) => {
  const side = toolsStandIn({ picked: [TOOL, "ec2"], over: true, old });
  const calls = mockApi({ ...side.answers, "/api/v1/setup/steps": () => ({ status: 500, body: { error: "Made up." } }) });
  openAt("/first-run");
  await screen.findAllByText(/Made up/);
  await new Promise((r) => setTimeout(r, 300));
  expect(calls.filter((c) => c.url === "/api/v1/setup/steps").length).toBeLessThan(5);
});
it("back from AWS with another account: the page says so, wherever AWS's link lands", async () => {
  const link = "https://eu-west-1.console.aws.amazon.com/cloudformation/home?region=eu-west-1#/stacks?filteringText=files-two";
  for (const [picked, stack] of [[[TOOL], link], [["ec2"], "https://example.com/#/stacks?filteringText=x"]] as const) {
    const side = toolsStandIn({ picked: [...picked] }), at = side.answers[STEP_URL] as () => { body: object };
    mockApi({ ...side.answers, [STEP_URL]: () => ({ body: { ...at().body, other_account: { entered: OTHER, connected: ACCOUNT }, left_stack: { region: "eu-west-1", stack: "files-two", link: stack, account: ACCOUNT } } }) });
    openAt(`/first-run?step=${TOOL}/aws-connect#other-account`);
    await title("AWS answered from a different account");
    await userEvent.click(screen.getByText("Remove the stack from account", { exact: false, selector: "summary" }));
    expect(screen.getAllByText("files-two")[0]).toBeVisible();
    const open = screen.queryByRole("link", { name: /Open CloudFormation in AWS/ });
    if (stack === link) expect(open).toHaveAttribute("href", link);
    else expect(open).toBeNull();   // only AWS's own page is ever linked
    expect(window.location.hash).toBe("");
    cleanup();
  }
});

it("a second press while an answer is on its way does nothing, and the second click of a double click not on the next page either", async () => {
  const { calls } = start(EC2_AT, ONE);
  const go = await button("Next: choose a region");
  go.click(); go.click();
  await title("Which region should hold Tidewater’s role?");
  expect(posts(calls, EC2)).toHaveLength(1);
  fireEvent.click(await button("Next: the steps on AWS"), { detail: 2 });
  await new Promise((r) => setTimeout(r, 100));
  expect(posts(calls, EC2)).toHaveLength(1);
  fireEvent.click(await button("Next: the steps on AWS"), { detail: 1 });
  await title("Confirm on AWS");
});

it("the first setup was over before: nobody is asked, and a chosen tool that was disconnected is connected on the pages of before", async () => {
  start("/first-run", { over: true });
  await screen.findByRole("heading", { level: 1 });
  expect(screen.queryByText("Which tools do you want?")).toBeNull();
  cleanup();
  start(`/first-run?step=${TOOL}/aws-connect`, { picked: [TOOL], over: true });
  await waitFor(() => expect(window.location.pathname).toBe(`/app/tools/${TOOL}`));   // its own page
});

it.each([[null, "/app/first-run"], [["ec2"], "/app/first-run"], [[], "/app/"]])("a new sign-in, chosen so far %j: leads to %s", async (picked, to) => {
  start("/", { picked, on: picked ? [TOOL] : [] });
  await waitFor(() => expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1"));
  await waitFor(() => expect(window.location.pathname.replace(/^\/app$/, "/app/")).toBe(to));
});

const LINKED = { picked: ["ec2", TOOL] }, OWN = `${TOOLS}/ec2`;
const toConfirm = async () => {
  await press("Next: choose a region");
  await press("Next: the steps on AWS");
  await title("Let Tidewater manage Amazon EC2");
  await button("Download the setup file");
};
it("Amazon EC2 with a page of its own: its file for the choices just made, S3's words, and no line to copy", async () => {
  const saved = vi.spyOn(save, "blob").mockImplementation(() => {});
  const { calls } = start(EC2_AT, LINKED);
  await toConfirm();
  expect(posts(calls, OWN)).toEqual([]);
  expect(saved).not.toHaveBeenCalled();
  expect(document.body.textContent).toContain("You do it by building the stack tidewater-ec2 on AWS.");
  expect(screen.getByRole("button", { name: "Copy tidewater-ec2" })).toBeVisible();
  await press("Download the setup file");
  await button("Download the setup file again");
  expect(posts(calls, OWN)).toEqual([{ action: "first", input: { level: "basic", region: "us-east-1" } }]);
  expect(saved).toHaveBeenCalledTimes(1);
  expect(saved.mock.lastCall![1]).toBe("tidewater-ec2-setup.json");
  expect(screen.getByText("Open the link in the row FinishInTidewater.")).toBeVisible();
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  await press("Open CloudFormation in AWS");
  await waitFor(() => expect(posts(calls, OWN).at(-1)).toEqual({ action: "open", input: { first: true } }));
  // Back, another level: a file of its own.
  await press("Back");
  await press("Back");
  await userEvent.click(await screen.findByRole("radio", { name: /View/ }));
  await toConfirm();
  await press("Download the setup file");   // another level: the file from before is not offered as this one
  await button("Download the setup file again");
  expect(posts(calls, OWN).at(-1)).toEqual({ action: "first", input: { level: "look", region: "us-east-1" } });
  expect(saved).toHaveBeenCalledTimes(2);
});

it("back by AWS's link: the account checked by itself, the green box and the next tool", async () => {
  const side = toolsStandIn(LINKED);
  side.box.page = "setup-confirm";
  Object.assign(side.box.own, { begun: true, first: true, got: true, level: "basic", region: "us-east-1" });
  side.cameBack();
  const calls = mockApi(side.answers);
  openAt(EC2_AT + "#confirm");
  await title("What Tidewater may do with Amazon S3");
  expect(posts(calls, OWN)).toEqual([{ action: "connect", input: {} }]);
  expect(posts(calls, EC2)).toEqual([]);
});

it.each(["arrived", "on"])("the page that stayed on Confirm on AWS, once AWS's answer is %s in the other one: it says to carry on there, stays so, and tests nothing", async (how) => {
  const was = follow.every;
  follow.every = 20;
  try {
    vi.spyOn(save, "blob").mockImplementation(() => {});
    const { box, calls, cameBack } = start(EC2_AT, LINKED);
    await toConfirm();
    await press("Download the setup file");
    await button("Download the setup file again");
    await press("Open CloudFormation in AWS");
    if (how === "arrived") cameBack(); else box.on.add("ec2");   // in the window that AWS's link came back to
    await title("You’re back from AWS");
    expect(screen.getByText("Carry on in the window AWS opened. You can close this one.")).toBeVisible();
    box.on.add("ec2");
    fireEvent(window, new Event("focus"));
    fireEvent(document, new Event("visibilitychange", { bubbles: true }));
    await new Promise((r) => setTimeout(r, 150));
    await title("You’re back from AWS");
    expect(screen.queryByText("Amazon EC2 is on")).toBeNull();
    expect(posts(calls, OWN).map((b) => (b as { action: string }).action)).toEqual(["first", "open"]);
  } finally { follow.every = was; }
});

it("a value pasted in the page that waits is its own: it goes on itself", async () => {
  vi.spyOn(save, "blob").mockImplementation(() => {});
  const { calls } = start(EC2_AT, LINKED);
  await toConfirm();
  await press("Download the setup file");
  await button("Download the setup file again");
  await press("The link on AWS didn’t bring me back");
  await userEvent.type(await screen.findByRole("textbox", { name: "ConnectionValue" }), "made-up");
  await press("Test the connection");
  await title("What Tidewater may do with Amazon S3");
  expect(posts(calls, OWN).map((b) => (b as { action: string }).action)).toEqual(["first", "returned", "connect"]);
});

it("the value can be pasted when the link does not work, and another account connects nothing", async () => {
  vi.spyOn(save, "blob").mockImplementation(() => {});
  const { box, calls } = start(EC2_AT, { ...LINKED, found: OTHER });
  await toConfirm();
  await press("Download the setup file");
  await button("Download the setup file again");
  await press("The link on AWS didn’t bring me back");
  await userEvent.type(await screen.findByRole("textbox", { name: "ConnectionValue" }), "made-up");
  expect(screen.queryByRole("textbox", { name: "Account number" })).toBeNull();   // it was entered: nobody types it again
  await press("Test the connection");
  await title("AWS answered from a different account");
  expect(document.body.textContent).toContain("You gave4444 5555 6666The setup file for Amazon EC2 was used inAnother account");
  expect(document.body.textContent).not.toMatch(/7777|8888|9999/);   // pasted: anybody's, so its account is not said
  expect(screen.queryByRole("radio")).toBeNull();
  expect(box.on.has("ec2")).toBe(false);
  await press("Next: start again in the right account");
  await title("Let Tidewater manage Amazon EC2");
  expect(posts(calls, OWN).at(-1)).toEqual({ action: "go", input: { step: 5 } });
});

it("a link that was not used, while a value is typed in the box: it says why and the value stays", async () => {
  const to = vi.spyOn(goOn, "to").mockImplementation(() => {});
  const side = toolsStandIn(LINKED);
  let says: object = {};
  side.box.page = "setup-confirm";
  Object.assign(side.box.own, { begun: true, first: true, step: 5, got: true, level: "basic", region: "us-east-1" });
  mockApi({ ...side.answers, "POST /api/v1/setup/windows": () => { const body = says; says = {}; return { body }; } });
  questions.on = true;
  try {
    openAt(EC2_AT + "#paste");
    await userEvent.type(await screen.findByRole("textbox", { name: "ConnectionValue" }), "half");
    says = { goes_on: "x", to: EC2_AT + "#paste-old" };
    fireEvent(window, new Event("focus"));
    expect(await screen.findByText(/That link doesn’t match your newest setup file/)).toBeVisible();
    expect(screen.getByRole("textbox", { name: "ConnectionValue" })).toHaveValue("half");
    expect(to).not.toHaveBeenCalled();
  } finally { questions.on = false; }
});

it("a link that was not used says why, no number entered asks for a yes, and a refused sign-in finishes nothing", async () => {
  const at = (opts: Parameters<typeof toolsStandIn>[0], came: boolean, hash: string) => {
    const side = toolsStandIn({ ...LINKED, ...opts });
    side.box.page = "setup-confirm";
    Object.assign(side.box.own, { begun: true, first: true, step: 5, got: true, level: "basic", region: "us-east-1" });
    if (came) side.cameBack();
    mockApi(side.answers);
    openAt(EC2_AT + hash);
    return side;
  };
  at({}, false, "#paste-old");
  expect(await screen.findByText(/That link doesn’t match your newest setup file/)).toBeVisible();
  expect(await screen.findByRole("textbox", { name: "ConnectionValue" })).toBeVisible();
  cleanup();
  const none = at({ entered: null }, true, "#confirm");
  await title("Is this the AWS account you want to use?");
  expect(document.body.textContent).toContain("AWS account4444 5555 6666");
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(none.box.on.size).toBe(0);
  await press("Yes, test the connection");
  await title("What Tidewater may do with Amazon S3");
  cleanup();
  const other = at({ entered: null }, true, "#confirm");
  await title("Is this the AWS account you want to use?");
  await press("No, it’s the wrong account");
  await title("Start again in another AWS account");
  await press("Next: the steps on AWS");
  await title("Let Tidewater manage Amazon EC2");
  expect([other.box.on.size, other.box.own.got, other.box.own.back]).toEqual([0, false, false]);
  cleanup();
  // Pasted, no number entered: the twelve digits beside it; another account's is not said, and the right one goes on by itself.
  const pasted = at({ entered: null }, false, "#paste-old");
  const value = await screen.findByRole("textbox", { name: "ConnectionValue" }), beside = screen.getByRole("textbox", { name: "Number of the AWS account you used" });
  await userEvent.type(value, "made-up");
  await userEvent.type(beside, "6666");
  await press("Test the connection");
  expect(beside).toHaveAccessibleDescription(/Type all twelve digits\./);
  await userEvent.clear(beside);
  await userEvent.type(beside, OTHER);
  await press("Test the connection");
  await title("AWS answered from a different account");
  expect(document.body.textContent).toContain("You gave7777 8888 9999The setup file for Amazon EC2 was used inAnother account");
  expect(document.body.textContent).not.toMatch(/4444|5555|6666/);
  expect(pasted.box.on.size).toBe(0);
  await press("I entered the wrong number");
  await userEvent.type(await screen.findByRole("textbox", { name: "ConnectionValue" }), "made-up");
  await userEvent.type(screen.getByRole("textbox", { name: "Number of the AWS account you used" }), ACCOUNT);
  await press("Test the connection");
  await title("What Tidewater may do with Amazon S3");
  cleanup();
  const no = at({ refuse: true }, true, "#confirm");
  expect(await screen.findByText("This computer couldn’t sign in")).toBeVisible();
  expect(no.box.on.size).toBe(0);
});

it("no account is known yet: Amazon EC2's page has the way to a new one, and Back leads to its steps", async () => {
  const side = toolsStandIn({ ...LINKED, entered: null });
  side.box.page = "setup-confirm";
  Object.assign(side.box.own, { begun: true, first: true, step: 5, got: false, level: "basic", region: "us-east-1" });
  mockApi(side.answers);
  openAt(EC2_AT);
  await title("Let Tidewater manage Amazon EC2");
  await press("I need a new AWS account");
  await title("Create your AWS account");
  await press("Next: the steps on AWS");
  await title("Let Tidewater manage Amazon EC2");
});

const BUDGET = "/api/v1/setup/budget", NEW_ACCOUNT = "/api/v1/setup/new-account";

it("after the last tool comes the last page, with nothing of a budget where none is offered", async () => {
  const side = toolsStandIn({ picked: [TOOL], s3: { start: { page: "confirm", returned: { account: ACCOUNT, region: "us-east-1" } } } });
  const calls = mockApi({ ...side.answers, [BUDGET]: { offered: false, tool: "", account: ACCOUNT, state: "off" } });
  openAt("/first-run#confirm");
  await title("Amazon S3 is on");
  expect(window.location.pathname + window.location.hash).toBe("/app/first-run#on");
  expect(await screen.findByText("Tidewater is ready")).toBeVisible();
  expect(document.body.textContent).not.toMatch(/budget/i);
  expect(calls.some((c) => c.method === "POST" && c.url === BUDGET)).toBe(false);
  await press("Open Tidewater");
  await waitFor(() => expect(window.location.pathname).toMatch(/^\/app\/?$/));
});

it.each([[TOOL, "aws-connect", "Where should new buckets be?"], ["ec2", "turn-on", "Which region should hold Tidewater’s role?"]])("in a new account the region page of %s names it, and the main account's number is not shown", async (id, stepId, heading) => {
  localStorage.setItem("tw_sign_in_place", JSON.stringify({ apart: "tools" }));
  const side = toolsStandIn({ picked: [id] });
  mockApi({ ...side.answers, [NEW_ACCOUNT]: { offered: true, state: "made", name: "Lab", email: "", account: OTHER, role: "OrganizationAccountAccessRole", upload: "" } });
  openAt(`/first-run?step=${id}/${stepId}`);
  await press("Next: choose a region");
  await title(heading);
  expect(await screen.findByRole("img", { name: said("7777 8888 9999") })).toBeVisible();
  expect(screen.queryByRole("img", { name: said("4444 5555 6666") })).toBeNull();
  expect(screen.queryByRole("button", { name: "Change it" })).toBeNull();
});

it("a step that only says whether the tool is on opens the tool's own page, as Athena's does", async () => {
  const side = toolsStandIn({ picked: ["ec2"] });
  Object.assign(side.box.own, { begun: true, first: true, step: 5, level: "basic", region: "us-east-1" });
  side.answers[EC2] = () => ({ body: { step: { tool: "ec2", id: "turn-on", state: side.box.on.has("ec2") ? "done" : "pending", made: [] },
    answer: { status: side.box.on.has("ec2") ? "done" : "waiting", made: [], view: { heading: "Let Tidewater manage Amazon EC2", lead: "Open Amazon EC2 in the menu and set it up on its own page." } } } });
  mockApi(side.answers);
  openAt("/first-run?step=ec2/turn-on");
  expect(await button("Download the setup file")).toBeVisible();
  expect(screen.queryByText(/set it up on its own page/)).toBeNull();
});
