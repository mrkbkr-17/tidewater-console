import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Call } from "@/components/blocks/ops-testkit";
import { leave } from "@/lib/aws-window";
import { save } from "@/pages/first-run/ConnectAws";
import { ACCOUNT, FAILS, STEP_URL, UPLOAD, VALUE, standIn } from "@/pages/first-run/connect-stand-in";
import { C, OWN } from "@/pages/first-run/connect-words";
import { W } from "@/pages/first-run/words";
import { A } from "@/pages/setup/aws/words";
import { readLeft, readOther } from "./state";
import { M } from "@/pages/setup/aws/manage";
import { T } from "./words";

// The short pages of the first setup: the region, "Confirm on AWS", the pages about the account and
// "Amazon S3 is on", against the stand-in for the step. Offline, made-up accounts, no AWS.

const KEPT = "/api/v1/setup/aws-account", USE = "/api/v1/setup/tools/buckets/use-account", OTHER = "111122223333";
const BACK = { account: ACCOUNT, region: "us-east-1" };
const FOUR = { "4444 5555 6666": /4444 5555 6666/, "1111 2222 3333": /1111 2222 3333/ };
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST" && !c.url.endsWith("/aws-link")).map((c) => c.body);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const isOn = () => title(T.on.title(T.s3));

/** The console with this account number entered in its first setup (none: null). */
function open(opts: Parameters<typeof standIn>[0] = {}, number: string | null = ACCOUNT, at = "/first-run", signIn: object = {}) {
  const kept = { number };
  const server = standIn({ entered: () => kept.number, ...opts });
  const calls = mockApi({ "/api/v1/me": ADMIN_ME, ...server.answers, [KEPT]: () => ({ body: { number: kept.number } }), "/api/v1/identity-center": { on: false, file_saved: false, ...signIn },
    [`POST ${KEPT}`]: (_u: string, b: unknown) => { kept.number = (b as { number: string }).number; return { body: { number: kept.number } }; },
    [`POST ${USE}`]: (_u: string, b: unknown) => { kept.number = (b as { account: string }).account; return { body: { number: kept.number } }; } });
  openAt(at, false, opts.start?.page ? { twConnect: opts.start.page } : {});   // a page of the step, as a reload has it; else setup opened afresh
  return { ...server, calls, kept };
}
let opened = vi.fn(), saved: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  sessionStorage.clear();
  opened = vi.fn();
  vi.spyOn(leave, "tab").mockImplementation(() => ({ to: opened, shut: vi.fn() }));
  saved = vi.spyOn(save, "file").mockResolvedValue();
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the region, then AWS", () => {
  it("the region's button downloads nothing; the download, the name to copy and AWS's page are in their steps", async () => {
    const { calls } = open({ start: { page: "intro" } });
    await title(T.may.title);
    await press(T.may.next);
    expect(await title(T.region.title)).toHaveFocus();
    expect(document.body).toHaveTextContent(T.region.lead);
    await userEvent.selectOptions(screen.getByLabelText(T.region.label), "eu-west-1");
    await press(T.region.next);
    expect(await title(T.confirm.of("Amazon S3"))).toHaveFocus();
    expect(saved).not.toHaveBeenCalled();
    const steps = screen.getAllByRole("listitem").filter((li) => li.querySelector("b"));
    const step = (name: string) => steps.find((li) => li.querySelector("b")?.textContent === name)!;
    const want: (string | null | undefined)[] = ["Open AWS in account 4444 5555 6666", M.upload.title, M.name.title, M.tick.title, M.done.title, M.wait.title];
    expect(steps.map((li) => li.querySelector("b")?.textContent).filter((t) => want.includes(t))).toEqual(want);
    expect(within(step(M.open.title + "4444 5555 6666")).getByRole("button", { name: T.confirm.s3.open })).toBeEnabled();   // there before the file is
    expect([M.upload, M.name, M.tick, M.done, M.wait].map((s) => within(step(s.title)).getByTestId("step-why").textContent)).toEqual([A.why.upload, A.why.name, A.why.tick, A.why.submit, A.why.end]);
    expect(within(step(M.name.title)).getByRole("button", { name: "Copy tidewater-s3" })).toBeVisible();
    await userEvent.click(within(step(M.upload.title)).getByRole("button", { name: C.aws.download }));
    expect(saved).toHaveBeenCalledTimes(1);
    expect(saved).toHaveBeenCalledWith(`${STEP_URL}/file`, "tidewater-s3-setup.yaml");
    expect(await within(step(M.upload.title)).findByText(A.saved)).toBeVisible();
    expect(within(step(M.upload.title)).getByRole("button", { name: T.confirm.again })).toBeVisible();
    expect(document.body).toHaveTextContent(M.wait.closed[1]("Europe (Ireland), eu-west-1", "tidewater-s3"));   // the region chosen here
    expect(document.body).toHaveTextContent("To undo it, delete the stack named tidewater-s3 in AWS. What you already have in AWS stays.");
    await press(T.confirm.s3.open);
    await waitFor(() => expect(opened).toHaveBeenCalledWith(UPLOAD)); // the step's own address, with no way in by the sign-in page
    expect(posts(calls)).toEqual([{ action: "choose", input: { path: "have" } }, { action: "details", input: { region: "eu-west-1" } },
      { action: "link", input: {} }]);
    expect(calls.some((c) => c.url.includes(ACCOUNT) || (!c.url.endsWith("/aws-link") && JSON.stringify(c.body ?? "").includes(ACCOUNT)))).toBe(false);
  });

  it("an older tool still names its stack tidewater: every place says the tool's own name, and the help that names another stack is not there", async () => {
    open({ start: { page: "aws", upload: UPLOAD.replace("tidewater-s3", "tidewater") } });
    await title(T.confirm.of("Amazon S3"));
    expect(screen.getByRole("button", { name: "Copy tidewater" })).toBeVisible();
    expect(document.body).toHaveTextContent("To undo it, delete the stack named tidewater in AWS.");
    expect(document.body.textContent!.replaceAll("tidewater-s3-setup.yaml", "")).not.toContain("tidewater-s3");
    expect(screen.queryByRole("button", { name: "Show me how" })).toBeNull();
  });

  it("no window opens: AWS's address is a link under the button", async () => {
    open({ start: { page: "aws" } });
    await title(T.confirm.of("Amazon S3"));
    await press(C.aws.download);
    vi.spyOn(leave, "tab").mockReturnValue(null);
    await userEvent.click(await screen.findByRole("button", { name: T.confirm.s3.open }));
    expect(await screen.findByRole("link", { name: UPLOAD })).toHaveAttribute("href", UPLOAD);
    expect(screen.queryByText(/in this window instead/)).toBeNull();
  });

  it("a file that can't be had is said, and the same button tries again; AWS's button is there all the time", async () => {
    saved.mockRejectedValueOnce(new Error("This computer has no certificate yet."));
    open({ start: { page: "details" } });
    await title(T.region.title);
    await press(T.region.next);
    await title(T.confirm.of("Amazon S3"));
    await press(C.aws.download);
    expect(await screen.findByRole("alert")).toHaveTextContent("This computer has no certificate yet.");
    expect(document.body).not.toHaveTextContent(A.saved);
    expect(screen.getByRole("button", { name: T.confirm.s3.open })).toBeEnabled();
    await press(C.aws.download);
    expect(await screen.findByText(A.saved)).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("Back from the region is the page about what it may do, from AWS the region with what was picked", async () => {
    open({ start: { page: "aws", region: "eu-west-2" } });
    await title(T.confirm.of("Amazon S3"));
    await press(C.back);
    await title(T.region.title);
    expect(screen.getByLabelText(T.region.label)).toHaveValue("eu-west-2");
    await press(C.back);
    expect(await title(T.may.title)).toBeVisible();
  });

  it("the account comes first, and how to get there by what is known: the server's four cases", async () => {
    const at = { start: { page: "aws" } } as const, PORTAL = "https://example.awsapps.com/start", THERE = PORTAL + "/#/console?account_id=" + ACCOUNT + "&destination=x";
    const way = (number: string | null, kind: string, open: string, portal = "") => {
      cleanup();
      const server = standIn({ entered: () => number, ...at });
      mockApi({ "/api/v1/me": ADMIN_ME, ...server.answers, [KEPT]: { number }, "POST /api/v1/setup/aws-link": { v: 1, kind, open, page: UPLOAD, portal } });
      openAt("/first-run", false, { twConnect: "aws" });
    };
    const heads = () => screen.getAllByRole("listitem").map((li) => li.querySelector("b")?.textContent).filter(Boolean);
    way(ACCOUNT, "both", THERE, PORTAL);
    await screen.findByText(M.open.portal, { exact: false });
    await userEvent.click(await screen.findByText(M.open.access[0]));
    const [main, plain] = screen.getAllByRole("button", { name: /^Open CloudFormation in AWS|^Open it/ });
    await userEvent.click(main);
    await waitFor(() => expect(opened).toHaveBeenLastCalledWith(THERE));
    await userEvent.click(plain);
    await waitFor(() => expect(opened).toHaveBeenLastCalledWith(UPLOAD));
    way(null, "portal", UPLOAD, PORTAL);
    expect(await screen.findByRole("link", { name: A.portal.open })).toHaveAttribute("href", PORTAL);
    expect(heads().filter((t) => [A.portal.title, M.open.any, M.upload.title].some((w) => w === t))).toEqual([A.portal.title, M.open.any, M.upload.title]);
    way(ACCOUNT, "number", UPLOAD);
    await waitFor(() => expect(document.body).toHaveTextContent("If AWS asks you to sign in, sign in to account 4444 5555 6666."));
    expect(screen.getByText(M.open.another[0])).toBeInTheDocument();
    way(null, "none", UPLOAD);
    expect(await screen.findByText(M.open.any)).toBeInTheDocument();
    expect(screen.queryByText(M.open.access[0])).toBeNull();
  });
});

describe("the account's number", () => {
  it("the file is for the number it was downloaded with: another number, or none, asks for the download again", async () => {
    const start = { page: "aws" } as const;
    open({ start });
    await title(T.confirm.of("Amazon S3"));
    await press(C.aws.download);
    expect(await screen.findByText(A.saved)).toBeVisible();
    cleanup();
    open({ start });                                                 // the same number: the file is still good
    expect(await screen.findByText(A.saved)).toBeVisible();
    for (const number of [OTHER, null]) {
      cleanup();
      open({ start }, number);
      expect(await screen.findByRole("button", { name: C.aws.download })).toBeEnabled();
      expect(document.body).not.toHaveTextContent(A.saved);
    }
  });

  it("known and the same: nothing is asked, the test runs once, and the page says what is on", async () => {
    const { calls } = open({ start: { page: "confirm", returned: BACK }, then: true }, ACCOUNT, "/first-run#confirm");
    expect(await isOn()).toHaveFocus();
    expect(posts(calls)).toEqual([{ action: "test", input: {} }, { action: "finish", input: {} }]);
    expect(document.body).toHaveTextContent("Tidewater manages this AWS account:4444 5555 6666It found 2 buckets.");
    expect(within(screen.getByRole("list", { name: T.on.showed })).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText(T.on.undo)).toBeVisible();
    expect(screen.queryByText(T.remove.unused)).toBeNull(); // no stack was left anywhere
    await press(W.continue);
    expect(await screen.findByRole("heading", { name: "Make your first bucket" })).toBeVisible();
  });

  it("known and another: nothing is connected, moving on is the main button, and the same setup file is still good", async () => {
    const { calls, box } = open({ start: { page: "confirm", returned: { ...BACK, account: OTHER } } });
    expect(await title(T.other.title)).toHaveFocus();
    expect(screen.getByRole("alert")).toHaveTextContent("You gave4444 5555 6666The setup file for Amazon S3 was used in1111 2222 3333");
    expect(box).toMatchObject({ done: false, state: { returned: null, checks: null } });
    await userEvent.click(screen.getByRole("radio", { name: /the one I gave/ }));
    await press(T.other.right);
    expect(await title(T.confirm.of("Amazon S3"))).toBeVisible();
    expect(posts(calls)).toEqual([{ action: "go", input: { page: "aws" } }]);
  });

  it("the stack to remove is folded, with its own name and region", async () => {
    open({ start: { page: "confirm", returned: { account: OTHER, region: "eu-west-1", stack: "files-for-tidewater" } } });
    await title(T.other.title);
    const fold = () => screen.getByText("Remove the stack from account", { exact: false, selector: "summary" });
    expect(screen.getByText(T.remove.when(T.s3))).not.toBeVisible();
    await userEvent.click(fold());
    expect(screen.getByText(T.remove.when(T.s3))).toBeVisible();
    expect(document.body).toHaveTextContent("1111 2222 3333");
    expect(document.body).toHaveTextContent("Choose the stack files-for-tidewater");
    expect(document.body).toHaveTextContent("“Tidewater S3: bucket encryption in eu-west-1”");
    expect(within(fold().closest("details")!).getByRole("link", { name: new RegExp(T.confirm.s3.open) })).toHaveAttribute("href",
      "https://eu-west-1.console.aws.amazon.com/cloudformation/home?region=eu-west-1#/stacks?filteringText=files-for-tidewater");
  });

  it("a link with a wrong key opens the paste box, and the different account is still said behind it", async () => {
    const { calls } = open({ start: { page: "confirm", returned: { ...BACK, account: OTHER } } }, ACCOUNT, "/first-run#paste-old");
    expect(await title(C.paste.title)).toBeVisible();
    expect(document.body).toHaveTextContent("download the setup file again, and upload that one");
    expect(window.location.hash).toBe("");
    expect(posts(calls)).toEqual([]);
    await press(C.back);
    expect(await title(T.other.title)).toHaveFocus();
    expect(posts(calls)).toEqual([]);
  });

  it("a value pasted there is taken as ever, and a mistake is said in the box", async () => {
    const { box } = open({ start: { page: "confirm", returned: { ...BACK, account: OTHER } } }, ACCOUNT, "/first-run#paste-old");
    await title(C.paste.title);
    const paste = async (value: string) => { await userEvent.clear(screen.getByLabelText(C.paste.label)); await userEvent.type(screen.getByLabelText(C.paste.label), value); await press(C.paste.test); };
    await paste("tidewater-connect:9:made-up");   // the step's own refusal
    expect(await screen.findByText("That isn’t a value Tidewater made.")).toBeVisible();
    expect(screen.getByRole("heading", { level: 1, name: C.paste.title })).toBeVisible();
    await paste(VALUE);
    await isOn();
    expect(box.done).toBe(true);
  });

  it("Use that one instead saves it, connects nothing yet, and names it on AWS's page", async () => {
    const { calls, kept, box } = open({ start: { page: "confirm", returned: { ...BACK, account: OTHER } } });
    await title(T.other.title);
    await userEvent.click(screen.getByRole("radio", { name: /the one AWS answered from/ }));
    await press(T.other.change);
    await title(T.confirm.of("Amazon S3"));
    expect(kept.number).toBe(OTHER);
    expect(box.done).toBe(false);
    expect(posts(calls)).toContainEqual({ account: OTHER });
    await waitFor(() => expect(document.body.textContent).toMatch(FOUR["1111 2222 3333"]));
    expect(document.body.textContent).not.toMatch(FOUR["4444 5555 6666"]);
  });

  it("not known: the page shows the account and only the yes tests it", async () => {
    const { calls } = open({ start: { page: "confirm", returned: BACK } }, null);
    expect(await title(T.yes.title)).toBeVisible();
    expect(posts(calls)).toEqual([]);
    await press(T.yes.yes);
    expect(await isOn()).toBeVisible();
    expect(posts(calls)[0]).toEqual({ action: "test", input: { account: ACCOUNT } });
  });

  it("no to that account: its stack can be removed now, and is spoken of again on the last page", async () => {
    const { box } = open({ start: { page: "confirm", returned: { ...BACK, account: OTHER } } }, null);
    await title(T.yes.title);
    await press(T.yes.no);
    await title(T.notThis.title);
    expect(screen.getByText("Remove the stack from account", { exact: false, selector: "summary" })).toBeVisible();
    await press(T.notThis.next);
    await title(T.confirm.of("Amazon S3"));
    expect(saved).not.toHaveBeenCalled();
    await press(M.links.paste);
    await title(C.paste.title);
    await userEvent.type(screen.getByLabelText(C.paste.label), VALUE);
    await userEvent.type(screen.getByLabelText(T.number.label), ACCOUNT);
    await press(C.paste.test);
    await isOn();
    expect(box.done).toBe(true);
    await userEvent.click(screen.getByText("Remove the stack from account", { exact: false, selector: "summary" }));
    expect(screen.getByText(T.remove.unused)).toBeVisible();
    expect(screen.queryByText(T.remove.when(T.s3))).toBeNull();
  });

  it("a number changed since the download means a new one", async () => {
    sessionStorage.setItem("tw_connect_file", ["have", "us-east-1", "Tidewater files", "", OTHER].join("|"));
    open({ start: { page: "aws" } });
    await title(T.confirm.of("Amazon S3"));
    expect(screen.getByRole("button", { name: C.aws.download })).toBeVisible();
    expect(document.body).not.toHaveTextContent(A.saved);
  });

  it("changed between the test and the end: the step refuses, and the setup does not say S3 is on", async () => {
    const { answers, box } = standIn({ start: { page: "done", returned: BACK, matched: true, checks: [{ ok: true, words: "" }, { ok: true, words: "There are 2." }] } });
    const post = answers[`POST ${STEP_URL}`] as (u: string, b: unknown) => { status: number; body: object };
    mockApi({ "/api/v1/me": ADMIN_ME, ...answers, [KEPT]: { number: OTHER }, [`POST ${STEP_URL}`]: (u: string, b: unknown) => {
      if ((b as { action: string }).action !== "finish") return post(u, b);
      Object.assign(box.state, { page: "aws", returned: null, matched: false, checks: null });
      const r = post(u, { action: "go", input: { page: "aws" } });
      return { ...r, body: { ...r.body, other_account: { entered: OTHER, connected: ACCOUNT } } };
    } });
    openAt("/first-run");
    expect(await title(T.other.title)).toBeVisible();
    expect(screen.queryByRole("heading", { name: T.on.title(T.s3) })).toBeNull();
  });

  it("a failed test stops as before, and Back is AWS's page, not the same test again", async () => {
    const { calls } = open({ start: { page: "confirm", returned: BACK }, fails: FAILS.notReached });
    expect(await title("This computer couldn’t sign in")).toBeVisible();
    expect(screen.getByText(OWN.notConnected)).toBeVisible();
    await press(C.back);
    expect(await title(T.confirm.of("Amazon S3"))).toBeVisible();
    expect(posts(calls)).toEqual([{ action: "test", input: {} }, { action: "go", input: { page: "aws" } }]);
  });

  it("the first tab still only says to carry on in the other one", async () => {
    const { calls, box } = open({ start: { page: "aws" } });
    await title(T.confirm.of("Amazon S3"));
    Object.assign(box.state, { page: "confirm", returned: BACK });
    fireEvent(window, new Event("focus"));
    expect(await title(C.firstTab.title)).toBeVisible();
    expect(within(screen.getByRole("main")).queryAllByRole("button")).toEqual([]);
    expect(posts(calls)).toEqual([]);
  });

  it("reads account numbers only, and links only to AWS's own list", () => {
    const link = "https://eu-west-1.console.aws.amazon.com/cloudformation/home?region=eu-west-1#/stacks?filteringText=tidewater", left = { region: "eu-west-1", stack: "tidewater" };
    expect(readOther({ entered: ACCOUNT, connected: OTHER })).toEqual({ entered: ACCOUNT, connected: OTHER });
    expect(readOther({ entered: ACCOUNT, connected: 7 })).toEqual({ entered: ACCOUNT });
    for (const bad of [null, {}, { entered: "4444" }]) expect(readOther(bad)).toBeUndefined();
    expect(readLeft({ ...left, link, account: OTHER })).toEqual({ ...left, link, account: OTHER });
    expect(readLeft({ ...left, link: "https://example.com/", account: "3333" })).toEqual(left);
    for (const bad of [null, {}, { ...left, region: "<b>" }, { ...left, stack: "no good" }]) expect(readLeft(bad)).toBeUndefined();
  });
});
