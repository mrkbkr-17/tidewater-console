import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leave } from "@/lib/aws-window";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { WHY as WHY_TITLE } from "@/pages/setup/look";
import { I } from "./idc-words";
import { W } from "./setup-words";
import { forgetPlace, carryOn, inApp, keepPlace, OWN_FILE, placeNow, portalAddress, whoOf, type Fits, type IdentityCenter, type Place, type Reason, type SignInChoice } from "./state";
import { fill, P, S } from "./words";

// How people sign in: the question, AWS sign-in set up one page at a time, and Settings > Sign-in. The server's part is in
// tests/test_signin_pages.py; both together, against a stand-in for AWS, in web/e2e/tests/signin-settings.spec.ts.

const OWNER = { ...ADMIN_ME, person: { id: "owner", name: "Sam" }, identity: "owner" };
const NEW: IdentityCenter = { base: "", address: "https://console.test", file_saved: false, tested: null, on: false, group: "", has_admin: false,
  last_test: null, from_settings: false, provider: "identity-center" };
const KEPT = (admins: string) => [{ id: "admins", aws_group: admins, name: "" }];
const ON: IdentityCenter = { ...NEW, base: "https://console.test", on: true, group: "crew", groups: KEPT("crew"), has_admin: true,  last_test: { at: Math.floor(Date.now() / 1000) - 120, worked: true } };
const ASK: SignInChoice = { choice: null, aws_ready: false, on: false, from_settings: false, problem: "", next: "/app/first-run#start" };
const USED: SignInChoice = { ...ASK, choice: "aws", aws_ready: true, on: true, next: "/app/" };
const FIRST: SignInChoice = { ...ASK, first_setup: true };
const WHY = { said: "The console’s own sentence.", again: false, acs: "https://192.0.2.10:21090/signin/saml/acs", audience: "https://192.0.2.10:21090/signin/saml" };
const IC = "/api/v1/identity-center", ACCOUNT = "/api/v1/setup/aws-account", CHOICE = "/api/v1/signin-choice";
const XML = new File(["<xml/>"], "aws.xml", { type: "text/xml" });
const at = (view: () => IdentityCenter, choice: () => SignInChoice = () => ASK, more: Record<string, Answer> = {}) => mockApi({
  "/api/v1/plugins": { plugins: [], registered: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/setup": { authenticator: false },
  "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0 }, "/api/v1/me": OWNER, [IC]: () => ({ body: view() }), [CHOICE]: () => ({ body: choice() }), ...more });
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const title = (name: string) => screen.findByRole("heading", { level: 1, name });
const path = () => window.location.pathname.replace(/\/$/, "");   // Home is /app or /app/

beforeEach(() => { sessionStorage.setItem("tw_first_run_shown", "1"); localStorage.clear(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); sessionStorage.clear(); localStorage.clear(); });

describe("words and places", () => {
  it("fills in a name, and leaves what AWS fills in", () => {
    expect(fill("{name}: ${user:groups}", { name: "Robin" })).toBe("Robin: ${user:groups}");
    expect(inApp("/app/first-run#start")).toBe("/first-run#start");
    expect(inApp("/app/")).toBe("/");
  });
  it("carries on as far as this browser got, never past what the server has", () => {
    const to = (v: Partial<IdentityCenter>, page: Place["page"] = "", fits: Fits | null = null) => carryOn({ ...NEW, ...v }, { fits, page });
    expect(to({})).toBe("/sign-in/how");
    expect(to({ base: "b" })).toBe("/sign-in/add");
    expect(to({ base: "b", on: true })).toBe("/sign-in/how");
    expect(to({}, "main")).toBe("/sign-in/main");
    expect(to({}, "turn-on")).toBe("/sign-in/turn-on");
    expect(to({}, "assign")).toBe("/sign-in/add");
    expect(to({}, "group")).toBe("/sign-in/add");
    expect(to({ file_saved: true }, "group")).toBe("/sign-in/group");
    expect(to({}, "test")).toBe("/sign-in/add");
    expect(to({ file_saved: true })).toBe("/sign-in/maps");
    expect(to({ file_saved: true }, "assign")).toBe("/sign-in/assign");
    expect(to({ file_saved: true }, "add")).toBe("/sign-in/add");   // the upload and Submit on AWS come after the file
    expect(to({ file_saved: true, tested: { name: "R", groups: [] } })).toBe("/sign-in/test");
    expect(to({ file_saved: true, tested: { name: "R", groups: ["a"] } })).toBe("/sign-in/admins");
  });
});

describe("the address of the AWS sign-in page", () => {
  const ID = "ssoins-1234567890abcdef", CLASSIC = "https://example.awsapps.com/start", AT = "@";
  it.each([["example.awsapps.com/start", CLASSIC], ["  https://Example.awsapps.com/start/#/?tab=accounts ", CLASSIC], ["https://d-1234567890.awsapps.com/start?x=1", "https://d-1234567890.awsapps.com/start"],
    [ID + ".portal.us-east-1.app.aws", `https://${ID}.portal.us-east-1.app.aws/`], [`https://${ID}.eu-west-1.portal.amazonaws.com/x?y#z`, `https://${ID}.eu-west-1.portal.amazonaws.com/`],
  ])("takes %s, and keeps the host only", (typed, kept) => {
    expect(portalAddress(typed)).toBe(kept);
    expect(portalAddress(kept)).toBe(kept);
  });
  const REFUSED = ["", "https://example.awsapps.com.evil.test/start", "https://evil.test/example.awsapps.com/start", "https://evilawsapps.com/start", "https://awsapps.com/start", "https://a.b.awsapps.com/start",
    `https://${ID}.portal.us-east-1.app.aws.evil.test/`, `https://evil-${ID}.portal.us-east-1.app.aws/`, `https://x.${ID}.portal.us-east-1.app.aws/`, `https://${ID}.us-east-1.portal.amazonaws.com.evil.test/`,
    `https://${ID}.portalxus-east-1.app.aws/`, "http://example.awsapps.com/start", "https://example.awsapps.com:8443/start", "example.awsapps.com:443/start", `https://me${AT}example.awsapps.com/start`,
    `https://me:pw${AT}example.awsapps.com/start`, `https://example.awsapps.com${AT}evil.test/start`, `https://evil.test\\${AT}example.awsapps.com/start`, "https://example.awsapps.com/", "https://example.awsapps.com/started",
    "https://example.awsapps.com/start/../x", "javascript:alert(1)//example.awsapps.com/start", "data:text/html,example.awsapps.com/start", `https://${ID}.portal.us-gov-west-1.app.aws/`,
    `https://${ID}.cn-north-1.portal.amazonaws.com/`, "https://444455556666.signin.aws.amazon.com/console", "https://identitycenter.amazonaws.com/" + ID,
    "https://ex\u{430}mple.awsapps.com/start", "https://xn--exmple-4nf.awsapps.com/start", "XN--exmple-4nf.awsapps.com/start",   // a look-alike letter, and the name it turns into
    `https://${ID}.portal.us-abcdefghijklm-1.app.aws/`, `https://${ID}.us-abcdefghijklm-1.portal.amazonaws.com/`];
  it.each(REFUSED)("refuses %s", (typed) => {
    expect(portalAddress(typed)).toBe("");
    localStorage.setItem("tw_sign_in_place", JSON.stringify({ fits: "have", page: "add", link: typed }));   // changed in the browser's store
    expect(placeNow().link).toBeUndefined();
  });
  it("stays when the sign-in part is over, for the pages of the tools", () => {
    keepPlace({ fits: "have", page: "test", link: CLASSIC });
    forgetPlace();
    expect(placeNow()).toMatchObject({ fits: null, page: "", link: CLASSIC });
  });
  it("while the first setup goes on, how they sign in to AWS stays too: the steps are counted from it", () => {
    keepPlace({ fits: "alone", page: "test", part: "now" });
    forgetPlace(true);
    expect(placeNow()).toMatchObject({ fits: "alone", page: "" });
    expect(placeNow().part).toBeUndefined();
  });
  it("refuses a region of any length, and takes AWS's longest", () => {
    expect(portalAddress(`https://${ID}.portal.us-${"a".repeat(1_000_000)}-1.app.aws`)).toBe("");
    expect(portalAddress(`${ID}.portal.ap-northeast-1.app.aws`)).toBe(`https://${ID}.portal.ap-northeast-1.app.aws/`);
  });
  it("a value in the store that is no text is none", () => {
    for (const link of [1, {}, [CLASSIC], null]) { localStorage.setItem("tw_sign_in_place", JSON.stringify({ fits: "have", page: "add", link })); expect(placeNow().link).toBeUndefined(); }
  });

  it("stays with AWS sign-in on and setup over: a tool that is added later needs it too", async () => {
    for (const where of ["/settings/sign-in", "/sign-in/choose", "/sign-in/add"]) {
      at(() => ON, () => USED);
      keepPlace({ fits: "have", page: "add", link: CLASSIC });
      const one = openAt(where);
      await new Promise((r) => setTimeout(r, 50));
      expect(placeNow()).toMatchObject({ fits: "have", link: CLASSIC });
      one.unmount();
    }
  });
});

describe("How do you want to sign in", () => {
  it("the admin account only goes straight on to the tools", async () => {
    const calls = at(() => NEW, () => FIRST, { ["POST " + CHOICE]: { ...ASK, choice: "password" } });
    openAt("/sign-in/choose");
    await title(W.choose.title);
    expect(await screen.findAllByRole("radio")).toHaveLength(2);   // the company's own sign-in is not offered
    expect(screen.getAllByRole("radio")[0]).toBe(screen.getByRole("radio", { name: "With the admin account only" }));
    expect(screen.getAllByRole("radio")[0]).toBeChecked();
    expect(screen.queryByText(/suggested/)).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "With AWS" }));
    expect(screen.queryByRole("button", { name: P.common.back })).toBeNull();   // the admin account is made already
    await userEvent.click(screen.getByRole("radio", { name: W.choose.password[0] }));
    await press(W.tools);
    await waitFor(() => expect(path()).toBe("/app/first-run"));
    expect(calls.find((c) => c.method === "POST")?.body).toEqual({ choice: "password", from: "setup" });
  });
  it("with AWS on, the admin account only is asked about first", async () => {
    const calls = at(() => ON, () => USED, { ["POST " + CHOICE]: { ...USED, choice: "password", on: false } });
    openAt("/sign-in/choose");
    await userEvent.click(await screen.findByRole("radio", { name: W.choose.password[0] }));
    await press(W.tools);
    expect(await screen.findByText(P.settings.ask.lines[0])).toBeVisible();
    expect(calls.some((c) => c.method === "POST")).toBe(false);
    await press(P.settings.ask.yes);
    await waitFor(() => expect(path()).toBe("/app"));
  });
  it("AWS that was set up before is on again at once; nobody but an admin is asked", async () => {
    at(() => ON, () => ({ ...USED, on: false, choice: "password" }), { ["POST " + CHOICE]: USED });
    const { unmount } = openAt("/sign-in/choose");
    await userEvent.click(await screen.findByRole("radio", { name: W.choose.aws[0] }));
    await press(W.choose.again);
    await waitFor(() => expect(path()).toBe("/app/settings/sign-in"));
    unmount();
    at(() => NEW, () => ASK, { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"] } });
    openAt("/sign-in/choose");
    expect(await screen.findByText(P.beyond.teamOnly)).toBeVisible();
  });
  it("is the first page after signing in while nobody chose, and not after that", async () => {
    sessionStorage.clear();
    at(() => NEW, () => ASK, { [CHOICE]: { ...ASK, first_setup: true } });
    const { unmount } = openAt("/");
    await title(W.choose.title);
    unmount();
    sessionStorage.clear();
    at(() => NEW, () => ({ ...ASK, choice: "password" }));
    openAt("/");
    await waitFor(() => expect(sessionStorage.getItem("tw_first_run_shown")).toBe("1"));
    expect(path()).toBe("/app");
  });
});

/** The group the person made, and two others, as AWS sends them. */
const OWN = "1234567890-0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d", OTHER = "1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809", THIRD = "2a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809";

/** The console as it answers while somebody goes through the pages. */
function live(first: Partial<IdentityCenter> = {}, more: Record<string, Answer> = {}) {
  const now = { view: { ...NEW, ...first } as IdentityCenter, choice: FIRST, number: null as string | null, other: null as string | null };
  const calls = at(() => now.view, () => now.choice, {
    // A tool still to answer keeps /first-run on the page; with none it goes straight on to Home, too fast to be seen here.
    "/api/v1/setup/steps": { phase: "done", steps: [], pending: 0, waiting: [{ tool: "made-up", name: "Made up", why: "waiting" }] },
    [ACCOUNT]: () => ({ body: { number: now.number } }),
    ["POST " + ACCOUNT]: (_u: string, b: unknown) => { now.number = (b as { number: string | null }).number; return { body: { number: now.number } }; },
    ["POST " + CHOICE]: (_u: string, b: unknown) => { const c = (b as { choice: "aws" | "password" }).choice; now.choice = { ...now.choice, choice: c, first_setup: c === "aws" }; return { body: now.choice }; },
    "/signin/identity-center/metadata.xml": () => { now.view = { ...now.view, base: "https://console.test" }; return { body: {} }; },
    ["POST " + IC + "/file"]: () => { now.view = { ...now.view, base: "b", file_saved: true, other_account: now.other }; return { body: { ok: true, other_account: now.other } }; },
    ["POST " + IC + "/group"]: (_u: string, b: unknown) => { const g = b as { id: string; name: string }; now.view = { ...now.view, own_group: { id: g.id.toLowerCase(), name: g.name } }; return { body: { ok: true } }; },
    ["POST " + IC + "/test"]: { ok: true, go: "https://aws.test/start" },
    ["POST " + IC + "/activate"]: () => { now.view = ON; now.choice = USED; return { body: { ok: true } }; },
    ...more,
  });
  return { now, calls };
}
const back = async (to: string) => { await press(P.common.back); await title(to); };
const give = async () => { await userEvent.upload(await screen.findByLabelText(W.file.label), XML); };

describe("AWS sign-in, one page at a time", () => {
  it("with one's first AWS sign-in: every page, to on", async () => {
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push(this.download); });
    const went = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    vi.spyOn(leave, "tab").mockReturnValue(null);   // the browser opens no window: then in this one
    const { now, calls } = live();
    const one = openAt("/sign-in/how");
    await title(W.how.title);
    expect(screen.getByRole("button", { name: W.how.nextOpen })).toBeDisabled();   // nothing is picked beforehand
    await userEvent.click(screen.getByRole("radio", { name: new RegExp(W.how.options.alone[0]) }));
    await press(W.how.next);
    await title(W.main.title);
    await press(W.main.next.alone);
    expect(await screen.findByLabelText(W.main.label)).toHaveAttribute("aria-invalid", "true");
    await userEvent.type(screen.getByLabelText(W.main.label), "111122223333");
    await press(W.main.next.alone);
    await title(W.turnOn.title);
    expect(placeNow().main).toBe("111122223333");
    expect(document.body.textContent).toMatch(/1111\s?2222\s?3333/);   // which account to be in on AWS
    await press(W.turnOn.next);
    await title(W.user.title);
    await press(W.user.next);
    await title(W.add.title);
    await press(W.add.download);
    await screen.findByRole("button", { name: W.add.again });
    expect(saved).toEqual([OWN_FILE]);
    expect(screen.getByRole("button", { name: W.add.next })).toBeDisabled();
    await give();
    expect(await screen.findByText(W.file.isIn)).toBeVisible();
    await press(W.add.next);
    await title(W.maps.title);
    expect(screen.getByText("${user:groups}")).toBeVisible();
    await press(W.maps.next);
    await title(W.group.title);
    const box = () => screen.getByLabelText(new RegExp("^" + W.group.idLabel));
    await userEvent.type(box(), "Tidewater admins");
    await press(W.group.next);
    expect(await screen.findByText(W.group.wrong)).toBeVisible();
    expect(calls.some((c) => c.url === IC + "/group")).toBe(false);
    await userEvent.clear(box());
    await userEvent.type(box(), "  " + OWN.toUpperCase() + " ");
    await press(W.group.next);
    await title(W.assign.title);
    expect(now.view.own_group).toEqual({ id: OWN, name: "Tidewater admins" });
    await press(W.assign.next);
    await title(W.test.title);
    await press(W.test.button);
    await waitFor(() => expect(went).toHaveBeenCalledWith("https://aws.test/start"));
    one.unmount();
    now.view = { ...now.view, tested: { name: "Robin", email: "robin@example.com", groups: [OWN] } };
    openAt("/sign-in/admins");   // where the server brings the test back to
    expect(await screen.findByText("AWS signed you in as Robin (robin@example.com). Nothing is turned on yet.")).toBeVisible();
    await press(W.admins.button);
    await waitFor(() => expect(calls.find((c) => c.url === IC + "/activate")?.body).toEqual({ admins: OWN, admins_name: "Tidewater admins" }));
    await waitFor(() => expect(placeNow().page).toBe(""));
  });

  it("the main AWS account is bold in the lead of the first page, and not on its button", async () => {
    live();
    openAt("/sign-in/how");
    await title(W.how.title);
    const name = screen.getByText("main AWS account", { selector: "b" });
    expect(name.parentElement).toHaveTextContent(W.how.lead);
    await userEvent.click(screen.getByRole("radio", { name: new RegExp(W.how.options.have[0]) }));
    expect(screen.getByRole("button", { name: W.how.next }).querySelector("b")).toBeNull();
  });

  it("with AWS's sign-in in place: straight to adding Tidewater, and Back goes the same way", async () => {
    live();
    openAt("/sign-in/how");
    await userEvent.click(await screen.findByRole("radio", { name: new RegExp(W.how.options.have[0]) }));
    await press(W.how.next);
    await title(W.main.title);
    await userEvent.type(screen.getByLabelText(W.main.label), "111122223333");
    await press(W.main.next.have);
    await title(W.add.title);
    await back(W.main.title);
    expect(screen.getByLabelText(W.main.label)).toHaveValue("1111 2222 3333");   // asked once
    await back(W.how.title);
  });

  it("adding Tidewater in AWS says why, at the top and at each step it belongs to", async () => {
    live();
    openAt("/sign-in/add");
    await title(W.add.title);
    const Y = W.add.why;
    expect(screen.getByRole("region", { name: WHY_TITLE })).toHaveTextContent(Y.page);
    const said = screen.getAllByTestId("step-why").map((p) => [p.closest("li")!.querySelector("b")!.textContent, p.textContent]);
    expect(said).toEqual([[I.open, Y.open], [W.add.apps[0], Y.apps], [W.add.start, Y.start], [W.add.kind[0], Y.kind], [W.add.name[0], Y.name], [W.add.get[0], Y.get],
      [W.add.give[0], Y.give], [W.add.upload[0], Y.upload], [W.add.submit[0], Y.submit]]);
  });

  it.each([
    ["turn-on", W.turnOn.title, W.turnOn.steps.map(([step], n) => [step, W.turnOn.why[n]])],
    ["user", W.user.title, [[W.user.add[0], W.user.why.add], [W.user.mail[0], W.user.why.mail]]],
    ["maps", W.maps.title, [[W.maps.subject[0], W.maps.why.subject], [W.maps.add[0], W.maps.why.add]]],
    ["group", W.group.title, [[W.group.open[0], W.group.why.open], [W.group.you[0], W.group.why.you], [W.group.copy[0], W.group.why.copy]]],
    ["assign", W.assign.title, [[W.assign.group[0] + W.group.name, W.assign.why]]],
    ["test", W.test.title, [[W.test.press[0], W.test.why]]],
  ])("the page %s says why at the steps it belongs to", async (page, name, want) => {
    live({ file_saved: true });
    openAt("/sign-in/" + page);
    await title(name);
    expect(screen.getAllByTestId("step-why").map((p) => [p.closest("li")!.querySelector("b")!.textContent, p.textContent])).toEqual(want);
  });

  it("gives AWS's file right after its download, Submit is last, and the numbers in the texts fit, also with a step more before", async () => {
    for (const [tidewater, more] of [[null, 0], ["444455556666", 1]] as const) {
      keepPlace({ main: "111122223333" });
      live({}, { [ACCOUNT]: { number: tidewater } });
      const one = openAt("/sign-in/add");
      await title(W.add.title);
      await waitFor(() => expect(screen.queryAllByText(I.out.title)).toHaveLength(more));
      const items = screen.getAllByTestId("step-why")[0].closest("ol")!.querySelectorAll(":scope > li");
      const last = [...items].slice(-4);
      expect(items).toHaveLength(9 + more);
      expect(last.map((li) => li.querySelector("b")!.textContent)).toEqual([W.add.get[0], W.add.give[0], W.add.upload[0], W.add.submit[0]]);
      expect(last[0]).toHaveTextContent(`Don’t choose the Submit button yet. You do that in step ${items.length}.`);
      expect(last[3]).toHaveTextContent(W.add.submitSee);
      one.unmount();
    }
  });

  it("a refused file is said at its box, in the server's words", async () => {
    const refusals = ["That file is empty or too large to be Identity Center's metadata file.", "That file is not an identity provider's metadata file."];
    live({}, { ["POST " + IC + "/file"]: () => ({ status: 422, body: { error: refusals[0] } }) });
    openAt("/sign-in/add");
    await userEvent.upload(await screen.findByLabelText(W.file.label), new File([new Uint8Array(256 * 1024 + 1)], "big.xml", { type: "text/xml" }));
    expect(await screen.findByText(refusals[0])).toBeVisible();
    refusals.shift();
    await give();
    expect(await screen.findByText(refusals[0])).toBeVisible();
  });


  const EVERY = [["new", W.new], ["how", W.how], ["main", W.main], ["turn-on", W.turnOn], ["user", W.user], ["add", W.add], ["maps", W.maps], ["group", W.group], ["assign", W.assign], ["test", W.test]] as const;
  it("each page can be loaded again, and can be left for later in the first setup", async () => {
    for (const [name, words] of EVERY) {
      live({ file_saved: ["maps", "group", "assign", "test"].includes(name) });
      const one = openAt("/sign-in/" + name);
      await title(words.title);
      expect(path()).toBe("/app/sign-in/" + name);
      expect(screen.queryAllByRole("button", { name: W.later })).toHaveLength(name === "new" ? 0 : 1);
      one.unmount();
    }
  });
  it.each([["maps", W.maps], ["group", W.group], ["assign", W.assign]] as const)("%s: the first step has the link to IAM Identity Center", async (name, words) => {
    live({ file_saved: true });
    openAt("/sign-in/" + name);
    await title(words.title);
    const link = await screen.findByRole("link", { name: /^IAM Identity Center page/ });
    expect(link).toHaveAttribute("href", expect.stringContaining("singlesignon"));
    expect(link.closest("li")).toHaveTextContent("Open the IAM Identity Center page");
  });
  it("a page ahead of its turn leads back to the one that is due", async () => {
    for (const name of ["maps", "group", "assign", "test", "admins"]) {
      live();
      const { unmount } = openAt("/sign-in/" + name);
      await title(W.add.title);
      unmount();
    }
  });

  it("a test with no groups leads to the test again; a refusal is said", async () => {
    live({ base: "b", file_saved: true, tested: { name: "Robin", groups: [] } }, { ["POST " + IC + "/test"]: () => ({ status: 409, body: { error: "Give the console the file first." } }) });
    openAt("/sign-in/admins");
    await title(W.test.title);
    expect(screen.queryByRole("alert")).toBeNull();
    await press(W.test.button);
    expect(await screen.findByText("Give the console the file first.")).toBeVisible();
  });

  const REASONS = (Object.keys(P.failed.reasons) as Reason[]).filter((r) => r !== "not_in_group");
  it.each(REASONS)("a failed test (%s): why, what to do, and the way on", async (reason) => {
    const R = P.failed.reasons[reason];
    keepPlace({ fits: "have", page: "test" });
    const { calls } = live({ base: "b", file_saved: true, failed: { ...WHY, reason } }, { ["POST " + IC + "/test"]: () => ({ status: 409, body: { error: "Not now." } }) });
    openAt("/sign-in/test-failed");
    await title(P.failed.title);
    expect(screen.getByRole("alert")).toHaveTextContent(R.box + R.why);
    for (const s of R.steps.flat()) expect(screen.getByText(s)).toBeInTheDocument();
    expect(screen.getByText(WHY.said)).toBeInTheDocument();
    expect(screen.queryAllByRole("link", { name: /Open IAM Identity Center/ })).toHaveLength(reason === "time" ? 0 : 1);
    if (reason === "file") { await press(W.file.again); await title(W.add.title); return; }
    await press(P.failed.again);
    expect(await screen.findByText("Not now.")).toBeVisible();
    expect(calls.filter((c) => c.method === "POST" && c.url.startsWith(IC)).map((c) => c.url)).toEqual([IC + "/test"]);
    await back(W.test.title);
  });
  it("tested again from Settings by somebody outside the group: which group, and the way back there", async () => {
    const R = P.failed.reasons.not_in_group;
    at(() => ({ ...ON, failed: { ...WHY, reason: "not_in_group", again: true } }), () => USED);
    openAt("/sign-in/test-failed");
    await title(P.failed.title);
    expect(screen.getByRole("alert")).toHaveTextContent(R.box + fill(R.why, { group: "crew" }));
    expect(screen.queryByText(W.later)).toBeNull();
    await press(P.failed.settings);
    await title(P.settings.title);
  });

  it("over plain http there is no file to download", async () => {
    live({ address: "" });
    openAt("/sign-in/add");
    expect(await screen.findByText(P.beyond.http.line)).toBeVisible();
    expect(screen.queryByRole("button", { name: W.add.download })).toBeNull();
  });

  it("a refused skip is said, and nothing moves", async () => {
    live({}, { ["POST " + CHOICE]: () => ({ status: 500, body: { error: "Not now." } }) });
    keepPlace({ fits: "have" });
    openAt("/sign-in/how");
    await press(W.later);
    expect(await screen.findByText("Not now.")).toBeVisible();
    expect(path()).toBe("/app/sign-in/how");
  });
});

describe("the last page: who is an admin", () => {
  const NAMES = "/api/v1/people/group-names?" + [OWN, OTHER, THIRD].map((g) => "group=" + g).join("&");
  const last = (own: { id: string; name: string } | null, groups: string[], names: Record<string, string> = {}, person: Partial<IdentityCenter["tested"] & object> = {}) => {
    const l = live({ base: "b", file_saved: true, own_group: own, tested: { name: "Robin", email: "robin@example.com", groups, ...person } },
      { [NAMES]: { names }, ["/api/v1/people/group-names?group=" + groups[0]]: { names } });
    openAt("/sign-in/admins");
    return l;
  };
  const sent = (calls: { url: string; body?: unknown }[]) => calls.find((c) => c.url === IC + "/activate")?.body;

  it("says who signed in: the name with the address, or the address alone", () => {
    expect(whoOf({ name: "Alex Rivera", email: "alex@example.com" })).toBe("Alex Rivera (alex@example.com)");
    for (const name of ["alex", "alex@example.com"]) expect(whoOf({ name, email: "alex@example.com" })).toBe("alex@example.com");
    expect(whoOf({ name: "Alex Rivera" })).toBe("Alex Rivera");   // a test from before the address was kept
  });

  it("AWS's own name comes before the one typed", async () => {
    const { calls } = last({ id: OWN, name: "Harbor crew" }, [OWN, OTHER, THIRD], { [OWN]: "Finance", [OTHER]: "Sales", [THIRD]: "Legal" });
    expect(await screen.findByText("Finance")).toBeVisible();
    await press(W.admins.button);
    await waitFor(() => expect(sent(calls)).toEqual({ admins: OWN, admins_name: "Finance" }));
  });
  it("not in the list: why, and Test again; another group stays possible", async () => {
    const { calls } = last({ id: OWN, name: "Harbor crew" }, [OTHER]);
    expect(await screen.findByRole("alert")).toHaveTextContent(fill(W.miss.box[0], { name: "Harbor crew" }) + W.miss.box[1]);
    expect(screen.queryByText(W.admins.worked)).toBeNull();
    expect(screen.getByRole("button", { name: W.miss.again })).toBeVisible();
    await userEvent.click(screen.getByText("Use another group you’re in (1)"));
    await userEvent.click(screen.getByRole("radio", { name: new RegExp(OTHER) }));
    await userEvent.click(screen.getByText(W.admins.button));
    await waitFor(() => expect(sent(calls)).toEqual({ admins: OTHER }));
  });
  it("no Group ID: nothing is picked for them", async () => {
    const { calls } = last({ id: "", name: "Tidewater admins" }, ["readers", "crew"]);
    await title(W.admins.title);
    await press(W.admins.button);
    expect(await screen.findByText(P.beyond.noGroup)).toBeVisible();
    await userEvent.click(screen.getByRole("radio", { name: /crew/ }));
    await press(W.admins.button);
    await waitFor(() => expect(sent(calls)).toEqual({ admins: "crew", admins_name: "crew" }));
  });
});

describe("Settings, Sign-in", () => {
  it("on: who, where, the last test, and back to password only after a question", async () => {
    let choice = USED;
    const went = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    const calls = at(() => ON, () => choice, { ["POST " + IC + "/test"]: { ok: true, go: "https://aws.test/again" },
      ["POST " + CHOICE]: (_u: string, b: unknown) => { const c = (b as { choice: "aws" | "password" }).choice; choice = { ...USED, choice: c, on: c === "aws" }; return { body: choice }; } });
    openAt("/settings/sign-in");
    expect(await screen.findByText(P.settings.first)).toBeVisible();
    expect(screen.getByText(fill(P.settings.group, { name: "crew" }))).toBeVisible();
    expect(screen.getByText("2m ago")).toBeVisible();
    await press(P.settings.again);
    await waitFor(() => expect(went).toHaveBeenCalledWith("https://aws.test/again"));
    expect(calls.some((c) => c.url === IC + "/test?what=active")).toBe(true);
    await press(P.settings.back);
    await press(P.settings.ask.keep);
    expect(calls.some((c) => c.method === "POST" && c.url === CHOICE)).toBe(false);
    await press(P.settings.back);
    expect(await screen.findByText(P.settings.ask.lines[0])).toBeVisible();
    await userEvent.click((await screen.findAllByRole("button", { name: P.settings.ask.yes })).at(-1)!);
    expect(await screen.findByText(P.settings.offLine)).toBeVisible();
    await press(P.settings.turnOn);
    expect(await screen.findByText(P.settings.first)).toBeVisible();
  });

  it("with AWS on, a tab left on a setup page is nothing to carry on with; a new file is", async () => {
    localStorage.setItem("tw_sign_in_place", JSON.stringify({ fits: "have", page: "maps" }));
    at(() => ON, () => USED);
    const { unmount } = openAt("/settings/sign-in");
    expect(await screen.findByRole("button", { name: P.settings.again })).toBeVisible();
    expect(screen.queryByRole("button", { name: P.beyond.carryOn })).toBeNull();
    unmount();
    at(() => ({ ...ON, file_saved: true }), () => USED);
    openAt("/settings/sign-in");
    expect(await screen.findByRole("button", { name: P.beyond.carryOn })).toBeVisible();
  });
  it("an admin who is not the owner reads that they are signed out too, and is", async () => {
    const went = vi.spyOn(window.location, "assign").mockImplementation(() => undefined);
    at(() => ON, () => USED, { "/api/v1/me": { ...ADMIN_ME, identity: "identity-center" }, ["POST " + CHOICE]: { ...USED, on: false } });
    openAt("/settings/sign-in");
    await press(P.settings.back);
    expect(await screen.findByText(P.beyond.notOwner)).toBeVisible();
    await userEvent.click((await screen.findAllByRole("button", { name: P.settings.ask.yes })).at(-1)!);
    await waitFor(() => expect(went).toHaveBeenCalledWith("/signin/local"));
  });

  it("one switched on before people were kept by ID says who is an admin; a failed test is said", async () => {
    at(() => ({ ...ON, has_admin: false, last_test: { at: Math.floor(Date.now() / 1000), worked: false } }), () => USED);
    openAt("/settings/sign-in");
    expect(await screen.findByText(P.beyond.noAdmin)).toBeVisible();
    expect(screen.getByText(/Didn’t work/)).toBeVisible();
  });

  it.each([["identity-center", P.beyond.onLine], ["entra", P.beyond.entraOn]])("set in the settings file (%s): read only", async (provider, line) => {
    at(() => ({ ...ON, from_settings: true, admin_group: "console-admins", provider }), () => ({ ...USED, from_settings: true }));
    openAt("/settings/sign-in");
    expect(await screen.findByText(line)).toBeVisible();
    expect(screen.getByText(P.beyond.fileSettings)).toBeVisible();
    expect(screen.getByText("console-admins")).toBeVisible();
    expect(screen.queryByRole("button", { name: P.settings.choices })).toBeNull();
    expect(screen.queryByRole("button", { name: P.settings.back })).toBeNull();
  });

  it.each([["identity-center", P.beyond.onLine], ["entra", P.beyond.entraOn]])("a console with no owner's sign-in (%s)", async (identity, line) => {
    const none = () => ({ status: 404, body: { error: "x" } });
    at(() => NEW, () => ASK, { [IC]: none, [CHOICE]: none, "/api/v1/setup": none, "/api/v1/me": { ...ADMIN_ME, identity } });
    openAt("/settings/sign-in");
    expect(await screen.findByText(line)).toBeVisible();
    expect(screen.queryByText(P.settings.ownLine)).toBeNull();
  });

  it("sample mode and a person who is not an admin", async () => {
    at(() => NEW, () => ASK, { "/api/v1/me": { ...ADMIN_ME, sample: true } });
    const { unmount } = openAt("/settings/sign-in");
    expect(await screen.findByText(P.beyond.teamOnly)).toBeVisible();
    unmount();
    at(() => NEW, () => ASK, { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"] } });
    openAt("/settings/sign-in");
    expect(await screen.findByText(P.beyond.teamOnly)).toBeVisible();
  });

  it("a group's name, not its long ID, once it can be read; the hint only while an ID shows", async () => {
    const id = "1234567890-0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d", names = "/api/v1/people/group-names?group=" + id;
    at(() => ({ ...ON, groups: KEPT(id) }), () => USED, { [names]: { names: { [id]: "Tidewater users" } } });
    const one = openAt("/settings/sign-in");
    expect(await screen.findByText(fill(P.settings.group, { name: "Tidewater users" }))).toBeVisible();
    expect(screen.queryByText(new RegExp(id))).toBeNull();
    one.unmount();
    const tested = () => ({ ...NEW, base: "b", file_saved: true, tested: { name: "Robin", groups: [id] } });
    at(tested, () => ASK, { [names]: { names: { [id]: "Tidewater users" } } });
    const two = openAt("/sign-in/admins");
    expect(await screen.findByRole("radio", { name: "Tidewater users" })).toBeVisible();
    expect(screen.queryByText(W.admins.onlyIds)).toBeNull();
    two.unmount();
    at(tested, () => ASK, { [names]: { names: {} } });
    openAt("/sign-in/admins");
    expect(await screen.findByRole("radio", { name: id })).toBeVisible();
    expect(screen.getByText(W.admins.onlyIds)).toBeVisible();
  });

  it("what cannot be read is said, with Try again", async () => {
    at(() => NEW, () => ASK, { [IC]: () => ({ status: 500, body: { error: "The sign-in file is damaged." } }), "/api/v1/setup": () => ({ status: 500, body: { error: "The setup file is damaged." } }) });
    openAt("/settings/sign-in");
    expect(await screen.findByText("The sign-in file is damaged.")).toBeVisible();
    expect(screen.getByText("The setup file is damaged.")).toBeVisible();
  });
});

describe("the authenticator app", () => {
  it("is turned on later; wrong digits are said beside the box", async () => {
    let on = false;
    const calls = at(() => NEW, () => ASK, { "/api/v1/setup": () => ({ body: { authenticator: on } }),
      "/api/v1/setup/authenticator": { key: "MADEUP", grouped: "MADE UP", link: "otpauth://totp/made-up", qr: "data:image/svg+xml,made-up" },
      "POST /signin/setup/authenticator": (_u: string, b: unknown) => {
        if ((b as { digits: string }).digits !== "123456") return { status: 422, body: { error: "Those digits didn’t match." } };
        on = true;
        return { body: { ok: true } };
      } });
    openAt("/settings/sign-in");
    await screen.findByText(S.app.offLine);
    expect(calls.some((c) => c.url.endsWith("/authenticator"))).toBe(false);   // no key is made before the press
    await press(S.app.start);
    expect(await screen.findByRole("img", { name: S.app.qr })).toHaveAttribute("src", "data:image/svg+xml,made-up");
    await userEvent.click(screen.getByText(S.app.cantScan));
    expect(await screen.findByText("MADE UP")).toBeVisible();
    await press(S.app.cancel);
    expect(calls.some((c) => c.url === "/signin/setup/authenticator")).toBe(false);   // Cancel sends nothing
    expect(screen.queryByText("MADE UP")).toBeNull();
    await press(S.app.start);
    const box = await screen.findByLabelText(S.app.digits);
    expect(screen.getByText(S.app.open)).toHaveAttribute("href", "otpauth://totp/made-up");
    await userEvent.type(box, "000000{Enter}");
    expect(await screen.findByText("Those digits didn’t match.")).toBeVisible();
    expect(box).toHaveFocus();
    expect(screen.getByRole("img", { name: S.app.qr })).toHaveAttribute("src", "data:image/svg+xml,made-up");   // the same key stays
    await userEvent.clear(box);
    await userEvent.type(box, "123456{Enter}");
    expect(await screen.findByText(S.app.lostCommand)).toBeVisible();
    expect(screen.queryByText("MADE UP")).toBeNull();
  });

  it("someone signed in with AWS reads that the owner turns it on; a refused key is said", async () => {
    at(() => NEW, () => ASK, { "/api/v1/me": { ...ADMIN_ME, identity: "identity-center" } });
    const { unmount } = openAt("/settings/sign-in");
    expect(await screen.findByText(S.app.ownerOnly)).toBeVisible();
    expect(screen.queryByRole("button", { name: S.app.start })).toBeNull();
    unmount();
    at(() => NEW, () => ASK, { "/api/v1/setup/authenticator": () => ({ status: 409, body: { error: "It is on already." } }) });
    openAt("/settings/sign-in");
    await screen.findByText(S.app.offLine);
    await press(S.app.start);
    expect(await screen.findByText("It is on already.")).toBeVisible();
  });
});
