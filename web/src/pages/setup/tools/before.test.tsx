import { cleanup, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Call } from "@/components/blocks/ops-testkit";
import { save } from "@/pages/first-run/ConnectAws";
import { ACCOUNT, type standIn, STEP_URL, TOOL } from "@/pages/first-run/connect-stand-in";
import { C } from "@/pages/first-run/connect-words";
import { W } from "@/pages/first-run/words";
import { AWS_ON } from "@/pages/setup/AwsOnBox";
import { TOOLS, toolsStandIn } from "./stand-in";
import { T } from "./words";

// "Which tools do you want?", "What Tidewater may do with Amazon S3" and "Which AWS account is for your buckets?", against the stand-in
// for the step. Offline, made-up accounts, no AWS.

const SIGN_IN = "111122223333";
/** What was sent, without the choice of tools. */
const posts = (calls: Call[]) => calls.filter((c) => c.method === "POST" && c.url !== TOOLS).map((c) => c.body);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const tick = () => userEvent.click(screen.getByRole("checkbox", { name: "Amazon S3" }));
/** From the question, or from the tool when it was picked before. */
const toS3 = async () => { await title(T.pick.title); if (!(screen.getByRole("checkbox", { name: "Amazon S3" }) as HTMLInputElement).checked) await tick(); await press("Next: turn on Amazon S3"); return title(T.may.title); };

function open({ number = null, hash = "", state, signIn, installed = [TOOL], picked = null, ...s3 }: Parameters<typeof standIn>[0] & { number?: string | null; hash?: string; state?: object;
  /** The tools installed, by id. */ installed?: string[]; picked?: string[] | null;
  /** AWS sign-in: on or not, and the other account its file seems to come from. */ signIn?: { on: boolean; other_account: string | null } } = {}) {
  const server = toolsStandIn({ entered: number, s3, installed, picked });
  const calls = mockApi({ "/api/v1/me": ADMIN_ME, ...server.answers, ...(signIn ? { "/api/v1/identity-center": signIn } : {}) });
  openAt("/first-run" + hash, false, state);
  return { calls, kept: server.box };
}
beforeEach(() => { sessionStorage.clear(); vi.spyOn(save, "file").mockResolvedValue(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Which tools do you want?", () => {
  it("lists the tool installed, not ticked; the button is off until it is, and then names it", async () => {
    const { calls } = open({ hash: "#start", state: { usr: { awsOn: true }, key: "x", idx: 1 } });
    expect(await title(T.pick.title)).toBeVisible();
    expect(screen.getByText(AWS_ON.title)).toBeVisible();
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: "Amazon S3" })).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Next: set up your tools" })).toBeDisabled();
    expect(await screen.findByText("Tidewater for Amazon S3 is the only tool installed. You can add others later.")).toBeVisible();
    await tick();
    expect(screen.getByRole("button", { name: "Next: turn on Amazon S3" })).toBeEnabled();
    await tick();
    expect(screen.getByRole("button", { name: "Next: set up your tools" })).toBeDisabled();
    await toS3();
    expect(screen.queryByText(AWS_ON.title)).toBeNull();   // on no page of Amazon S3
    expect(posts(calls)).toEqual([]);
  });

  it("does not call it the only tool when another one is installed, also one that has no steps", async () => {
    open({ installed: [TOOL, "catalog"] });
    await title(T.pick.title);
    expect(document.body).not.toHaveTextContent("only tool installed");
    expect(document.body).not.toHaveTextContent(T.pick.lead);
    expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  });

  it("Skip for now on Amazon S3 sends nothing, Home says setup is not finished, and Finish setup opens Amazon S3 again", async () => {
    const { calls } = open();
    await toS3();
    await userEvent.click(screen.getByRole("link", { name: "Skip for now" }));
    expect(await screen.findByTestId("setup-left")).toHaveTextContent(W.left.need("Amazon S3", true));
    expect(window.location.pathname + window.location.hash).toMatch(/^\/app\/?$/);
    expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1");
    expect(posts(calls)).toEqual([]);
    await userEvent.click(screen.getAllByRole("link", { name: W.left.go })[0]);
    expect(await title(T.may.title)).toBeVisible();
  });

  it("is passed once the setup file was downloaded, also from the page before it", async () => {
    open({ start: { page: "aws" }, picked: [TOOL] });
    expect(await title(T.confirm.of("Amazon S3"))).toBeVisible();
    cleanup();
    open();
    await toS3();
    await press(T.may.next);
    await title(T.region.title);
    await press(T.region.next);
    await title(T.confirm.of("Amazon S3"));
    await press(C.back);
    await title(T.region.title);
    await userEvent.click(screen.getByRole("link", { name: "Tidewater" }));
    await userEvent.click((await screen.findAllByRole("link", { name: W.left.go }))[0]);
    expect(await title(T.region.title)).toBeVisible();
  });

  it("is never on the way back from AWS", async () => {
    open({ start: { page: "intro" }, hash: "#paste-old", picked: [TOOL] });
    expect(await title(C.paste.title)).toBeVisible();
    expect(screen.queryByText(T.pick.title)).toBeNull();
  });

  it("Back and the browser's own Back lead to it from the tool's first page", async () => {
    open();
    await toS3();
    await press(C.back);
    expect(await title(T.pick.title)).toBeVisible();
    await toS3();
    window.history.back();
    expect(await title(T.pick.title)).toBeVisible();
  });

  it("without a tool, today's page stays", async () => {
    mockApi({ "/api/v1/me": ADMIN_ME, "/api/v1/setup/steps": { phase: "done", console_steps: [], steps: [], waiting: [], current: null, pending: 0 } });
    openAt("/first-run");
    expect(await screen.findByText(W.noTools)).toBeVisible();
    expect(screen.queryByText(T.pick.title)).toBeNull();
  });
});

describe("What Tidewater may do with Amazon S3", () => {
  it("is short, with today's texts folded under All the details", async () => {
    open({ number: ACCOUNT });
    await toS3();
    for (const words of [T.may.lead, ...T.may.can, ...T.may.cant, T.may.view, T.may.cost, T.may.undo]) expect(screen.getAllByText(words)[0]).toBeVisible();
    expect(document.body).toHaveTextContent("In AWS account 4444 5555 6666. Use another account");
    expect(screen.queryByText(T.may.noAccount)).toBeNull();
    expect(document.body.textContent).not.toMatch(/budget/i);   // S3 reads none
    const all = screen.getByText(T.may.details).closest("details")!;
    expect(all.open).toBe(false);
    for (const [name, text] of [...C.intro.canRows, ...C.intro.cantRows]) { expect(all).toHaveTextContent(name); expect(all).toHaveTextContent(text); }
    for (const [what] of C.made) expect(all).toHaveTextContent(what);
    for (const words of [T.may.allCan, T.may.allCant, C.intro.rules, C.intro.madeTitle, C.intro.plus, C.intro.undo]) expect(all).toHaveTextContent(words);
    expect(all).toHaveTextContent(C.intro.undoText.replaceAll("`", ""));
  });

  it("without a number says so; no account yet is today's page, and Back comes back", async () => {
    open();
    await toS3();
    expect(document.body).toHaveTextContent(T.may.noNumber);
    expect(screen.queryByText(T.may.another)).toBeNull();
    await press(T.may.noAccount);
    await title(C.signup.title);
    await press(C.back);
    expect(await title(T.may.title)).toBeVisible();
  });
});

describe("Which AWS account is for your buckets?", () => {
  const another = async (signIn?: { on: boolean; other_account: string | null }) => {
    const all = open({ number: ACCOUNT, signIn });
    await toS3();
    await press(T.may.another);
    await title(T.account.title);
    return all;
  };

  it("takes the number typed, in place of the one kept, and refuses anything that is not twelve digits", async () => {
    const { calls, kept } = await another();
    const box = screen.getByLabelText(T.account.other);
    await userEvent.type(box, "1111 2222");
    await press(T.account.use);
    expect(box).toHaveAccessibleDescription(/^Type all twelve digits\./);
    expect(box).toHaveFocus();
    expect(kept.number).toBe(ACCOUNT);
    await userEvent.type(box, "3333");
    await press(T.account.use);
    expect(await title(T.may.title)).toBeVisible();
    expect(document.body).toHaveTextContent("In AWS account 1111 2222 3333.");
    expect(kept.number).toBe(SIGN_IN);
    expect(calls.some((c) => c.url === STEP_URL)).toBe(true);
    expect(posts(calls)).toEqual([{ action: "go", input: { page: "which" } }, { number: SIGN_IN }, { action: "go", input: { page: "intro" } }]);
  });

  it("offers the account of the AWS sign-in only when it is known and that sign-in is on", async () => {
    const { kept } = await another({ on: true, other_account: SIGN_IN });
    await userEvent.click(await screen.findByRole("radio", { name: T.account.signIn }));
    expect(document.body).toHaveTextContent("1111 2222 3333. If this is your company’s main account, AWS advises keeping work out of it.");
    expect(screen.queryByRole("textbox")).toBeNull();
    await press(T.account.use);
    await title(T.may.title);
    expect(kept.number).toBe(SIGN_IN);
    for (const signIn of [{ on: false, other_account: SIGN_IN }, { on: true, other_account: null }]) {
      cleanup();
      const { calls } = await another(signIn);
      await waitFor(() => expect(calls.some((c) => c.url === "/api/v1/identity-center")).toBe(true));
      await new Promise((r) => setTimeout(r, 50));
      expect(screen.queryByRole("radio")).toBeNull();
      expect(screen.getByLabelText(T.account.other)).toBeVisible();
    }
  });

  it("I don't know the number takes the kept one away", async () => {
    const { kept } = await another();
    await press(T.account.unknown);
    await title(T.may.title);
    expect(kept.number).toBeNull();
    expect(document.body).toHaveTextContent(T.may.noNumber);
  });

  it("I need a new AWS account opens today's page; the old number goes only when they go on from there", async () => {
    const { kept } = await another();
    await press(T.account.fresh);
    await title(C.signup.title);
    expect(kept.number).toBe(ACCOUNT);
    await press(C.next);
    await title(T.region.title);
    expect(kept.number).toBeNull();
  });
});
