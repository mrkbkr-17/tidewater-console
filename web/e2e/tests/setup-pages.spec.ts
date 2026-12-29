import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { FAILS, STEP_URL, standIn, UPLOAD, VALUE } from "../../src/pages/first-run/connect-stand-in";
import { HELP } from "../../src/pages/first-run/connect-words";
import { pastSetup, S3_LIST, setupOver, withS3 } from "./kit";
import { readQr } from "./read-qr";

// The setup pages as a first reader meets them, on a live console with no owner yet (signin_consoles.py): the code, the name, the
// authenticator app skipped and found again under Settings > Sign-in, and a tool's step, whose
// answers are made up here. Screenshots go to E2E_SHOTS when it is set, with the app's key covered. Last: Connect AWS in one visit,
// its pages in a browser against a stand-in for the step that answers as the console's does; AWS's own page is never opened.

test.use({ ignoreHTTPSErrors: true });
const STAND_IN = process.env.E2E_SIGNIN || "";
const shots = process.env.E2E_SHOTS || "";
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

const STEP = { tool: "buckets", tool_name: "Amazon S3", id: "turn-on", title: "Connect AWS", description: "", skippable: false, fields: [], state: "pending", made: [] };
const RUN = { phase: "steps", console_steps: [{ id: "setup-code", state: "done" }, { id: "owner", state: "done" }], steps: [STEP], waiting: [],
  current: { tool: "buckets", id: "turn-on" }, pending: 1 };
const VIEW = { heading: "Name the project", lead: "A made-up step." };

/** The choice of sign-in made and the account given, so the first setup's first pages are over and the tools' steps open. */
const passwordOnly = async (page: Page) => {
  expect(await page.evaluate(async () => (await fetch("/api/v1/signin-choice", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ choice: "password" }) })).status)).toBe(200);
  await setupOver(page);
};

/** Then on past the authenticator app: Home, which lists the tools, as no tool waits. */
const atHome = (page: Page) => page.waitForURL(/\/app\/?$/);

for (const width of [1280, 320]) {
  test("setup says what to type and what skipping means (" + width + ")", async ({ page, request }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 844 });
    // Nothing on these pages may be held back by the console's rules (browser_safety.py): the setup pages keep their own,
    // stricter one, the web app's pages the console's.
    const held: string[] = [];
    await page.exposeFunction("heldBack", (h: string) => { held.push(h); });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (e) => {
        (window as unknown as { heldBack: (h: string) => void }).heldBack(e.violatedDirective + " " + location.pathname);
      });
    });
    page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) held.push(m.text()); });
    const shot = async (name: string) => {
      expect(await wide(page), name + " fits").toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: shots + "/setup-" + name + "-" + width + ".png", fullPage: true, mask: [page.locator(".card .mono, .qr svg")] });
    };
    const c = await (await request.post(STAND_IN + "/control/console?kind=setup")).json() as { base: string; name: string; password: string; code: string };
    await page.goto(c.base + "/signin/setup");
    await expect(page.getByText(/^Step 3 of \d+ · Create the admin account$/)).toBeVisible();
    await shot("code");
    await page.getByLabel("Setup code").fill(c.code);

    await expect(page.getByLabel("Admin name")).toHaveAccessibleDescription("You type it each time you sign in.");
    await expect(page.getByLabel("Admin name")).toHaveValue("admin");
    await shot("owner");
    await page.getByLabel("Admin name").fill(c.name);
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByLabel("Password again").fill(c.password);
    await page.getByRole("button", { name: "Next: choose how to sign in" }).click();
    await page.waitForURL(/\/app\/sign-in\/choose/);   // on to the choice of sign-in; the authenticator app has a page of its own
    await passwordOnly(page);
    await page.goto(new URL("/signin/setup/authenticator", page.url()).href);

    await expect(page.locator(".qr svg")).toBeVisible();   // the code to scan
    await page.getByText("Can’t scan it?").click();
    await expect(page.getByText("Type this key without the spaces")).toBeVisible();
    await expect(page.getByText("You can turn it on in Settings once setup is finished.")).toBeVisible();
    await shot("authenticator");
    await page.getByRole("button", { name: "Skip for now" }).click();
    await atHome(page);
    await page.goto(c.base + "/app/settings/sign-in");
    await page.getByRole("button", { name: "Turn it on" }).click();   // what the page promised
    await expect(page.getByLabel("The 6 digits your app shows")).toBeVisible();
    expect(held).toEqual([]);
  });
}

const start = async (page: Page, c: { base: string; code: string }) => {
  await page.goto(c.base + "/start#" + c.code);
  await expect(page.getByText("It came with your link.")).toBeVisible();
};

for (const width of [1280, 320]) {
  test("a refused password keeps the name and says why at its box (" + width + ")", async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    const c = await (await request.post(STAND_IN + "/control/console?kind=setup")).json() as { base: string; password: string; code: string };
    let posts = 0;
    page.on("request", (r) => { if (r.url().endsWith("/signin/setup/owner")) posts++; });
    await start(page, c);
    const name = page.getByLabel("Admin name"), first = page.getByLabel("Password", { exact: true }), second = page.getByLabel("Password again");
    const make = page.getByRole("button", { name: "Next: choose how to sign in" });
    await expect(first).toBeFocused();   // the name is filled in already
    await name.fill("Sam O’Neill");
    await first.fill("too short");
    await second.fill("too short");
    await make.click();
    expect(await first.evaluate((e: HTMLInputElement) => e.validity.tooShort)).toBe(true);   // the browser stops it before it is sent
    expect(posts).toBe(0);
    await page.locator("form").evaluate((f: HTMLFormElement) => { f.noValidate = true; });   // a browser that lets it by: the server does not
    await make.click();
    await expect(first).toHaveAccessibleDescription(/At least 14 characters.*too short/);
    await expect(first).toBeFocused();
    expect(posts).toBe(1);

    await first.fill(c.password);
    await second.fill(c.password + "x");
    await make.click();
    await expect(second).toHaveAccessibleDescription("The two passwords are not the same.");
    await expect(second).toBeFocused();
    await expect(name).toHaveValue("Sam O’Neill");
    await expect(first).toHaveValue("");
    await expect(second).toHaveValue("");
    expect(await page.content()).not.toContain(c.password);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: shots + "/setup-refused-" + width + ".png", fullPage: true });
    await first.fill(c.password);
    await second.fill(c.password);
    await make.click();
    await page.waitForURL(/\/app\/sign-in\/choose/);
  });
}

for (const [colorScheme, hasTouch] of [["light", false], ["dark", true]] as const) {
  test("the authenticator step: the code is read off the screen, the key copies without spaces (" + colorScheme + ")", async ({ browser, request }) => {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, colorScheme, hasTouch, isMobile: hasTouch, viewport: { width: hasTouch ? 390 : 1280, height: 844 } });
    const page = await context.newPage();
    const c = await (await request.post(STAND_IN + "/control/console?kind=setup")).json() as { base: string; name: string; password: string; code: string };
    await start(page, c);
    await page.getByLabel("Admin name").fill(c.name);
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByLabel("Password again").fill(c.password);
    await page.getByRole("button", { name: "Next: choose how to sign in" }).click();
    await page.waitForURL(/\/app\/sign-in\/choose/);   // on to the choice of sign-in; the authenticator app has a page of its own
    await passwordOnly(page);
    await page.goto(new URL("/signin/setup/authenticator", page.url()).href);
    const picture = page.getByRole("img", { name: "QR code for your authenticator app" });
    const link = page.locator("a[href^='otpauth:']");
    const address = await link.getAttribute("href");
    expect(await readQr(picture, request)).toEqual([address]);
    await expect(link).toBeVisible({ visible: hasTouch });
    const key = new URL(address!.replace("otpauth:", "https:")).searchParams.get("secret");
    await page.getByText("Can’t scan it?").click();
    await page.locator(".key").click();
    expect(await page.evaluate(() => getSelection()!.toString().trim())).toBe(key);

    await page.getByLabel("The 6 digits your app shows").fill("00000x");
    await page.getByRole("button", { name: "Turn it on" }).click();
    await expect(page.getByLabel("The 6 digits your app shows")).toBeFocused();
    await expect(page.getByLabel("The 6 digits your app shows")).toHaveAccessibleDescription(/didn’t match/);
    expect(await readQr(picture, request)).toEqual([address]);
    expect(await wide(page)).toBeLessThanOrEqual(0);

    // The same on Settings > Sign-in, in the look the computer asks for.
    await page.goto(c.base + "/app/settings/sign-in");
    await page.getByRole("button", { name: "Turn it on" }).click();
    await expect(picture).toBeVisible();
    expect(await readQr(picture, request)).toEqual([address]);
    await page.getByText("Can’t scan it?").click();
    await expect(link).toBeVisible({ visible: hasTouch });
    expect((await page.getByTestId("copy-box").locator("code").first().textContent())).toBe(key);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await context.close();
  });
}

// ---- Connect AWS in one visit (docs/tool-steps.md, "A step with the id aws-connect"). The step's answers are those of the page tests'
// stand-in (connect-stand-in.ts); AWS's page is opened with the new tab made up (the address it would get is only written down), so
// nothing leaves this computer.
const CONNECT = { ...STEP, id: "aws-connect" };
type Reply = { status: number; body: Record<string, unknown> };
/** number: the account number entered in the first setup, null when there is none. */
function connectStandIn(fails?: NonNullable<Parameters<typeof standIn>[0]>["fails"], number: () => string | null = () => null) {
  const { box, answers } = standIn({ fails, noBucket: true, entered: number });
  const s = box.state, asked: string[] = [];
  const give = answers as unknown as Record<string, (url: string, body?: unknown) => Reply>;
  const answer = () => give[STEP_URL](STEP_URL);
  const act = (action: string, input: Record<string, string>) => { asked.push(action); return give["POST " + STEP_URL](STEP_URL, { action, input }); };
  /** Where setup stands: on this step, or finished once it is (the step is the only one). */
  const run = () => ({ ...RUN, phase: box.done ? "done" : RUN.phase, steps: [{ ...CONNECT, state: box.done ? "done" : CONNECT.state }], current: box.done ? null : { tool: "buckets", id: "aws-connect" } });
  /** The step finished in another tab. */
  const finish = () => { box.done = true; };
  const nothing = { returned: null, checks: null, matched: false, pasted: false };
  /** As before AWS was visited. */
  const restart = () => { box.done = false; Object.assign(s, nothing, { page: "aws" }); };
  /** AWS's link, as the return address keeps it: the value read, the question next, and not a pasted one. */
  const cameBack = () => { const [, , account, region] = VALUE.split(":"); Object.assign(s, nothing, { returned: { account, region }, page: "confirm" }); };
  /** The same with a number entered that is another one: refused as it arrives. */
  const refused = () => { cameBack(); give["POST " + STEP_URL](STEP_URL, { action: "test" }); };
  /** The step's answers in this tab. */
  const wire = async (p: Page) => {
    await withS3(p);
    await p.route("**/api/v1/setup/steps", (r) => r.fulfill({ json: run() }));
    await p.route("**/api/v1/setup/steps/buckets/aws-connect", (r) => {
      const sent = r.request().method() === "POST" ? r.request().postDataJSON() as { action: string; input?: Record<string, string> } : null;
      const { status, body } = sent ? act(sent.action, sent.input ?? {}) : answer();
      return r.fulfill({ status, json: body });
    });
  };
  return { s, asked, answer, cameBack, refused, run, finish, restart, wire };
}

for (const width of [1280, 320]) {
  test("Connect AWS in one visit: the pages, Back kept, the value pasted, a different account (" + width + ")", async ({ page, request }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 844 });
    const held: string[] = [];
    await page.exposeFunction("heldBack", (h: string) => { held.push(h); });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (e) => {
        (window as unknown as { heldBack: (h: string) => void }).heldBack(e.violatedDirective + " " + location.pathname);
      });
    });
    // The new tab "Go to AWS" opens is made up: what would be opened, and the address AWS's page would have in it, are kept.
    await page.addInitScript(() => {
      const kept = window as unknown as { twTabs: string[] };
      kept.twTabs = [];
      window.open = ((to?: string | URL) => {
        kept.twTabs.push("opened " + String(to));
        return { opener: null, location: { replace: (u: string) => { kept.twTabs.push(u); } }, close: () => { kept.twTabs.push("shut"); } } as unknown as Window;
      }) as typeof window.open;
    });
    const away: string[] = [];   // nothing here may ask AWS for anything
    page.on("request", (r) => { if (/amazon|aws\.com/.test(new URL(r.url()).hostname)) away.push(r.url()); });
    const shot = async (name: string) => {
      expect(await wide(page), name + " fits").toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: shots + "/connect-" + name + "-" + width + ".png", fullPage: true });
    };
    const c = await pastSetup(page, request);

    let typed: string | null = "444455556666";
    const step = connectStandIn(undefined, () => typed);
    await step.wire(page);
    // The setup file can't be had here, so the page says so.
    await page.route("**/api/v1/setup/steps/buckets/aws-connect/file", (r) => r.fulfill({ status: 502, json: { error: "Made up: no setup file here." } }));
    await page.route("**/api/v1/setup/aws-account", (r) => r.fulfill({ json: { number: typed } }));   // typed earlier in the setup, until AWS's answer comes
    await page.goto(c.base + "/app/first-run?step=buckets/aws-connect");
    const h1 = (name: string) => page.getByRole("heading", { level: 1, name });
    // Which tools to turn on is asked before this page when the console has them installed: choose-tools.spec.ts and several-tools.spec.ts.
    await expect(h1("What Tidewater may do with Amazon S3")).toBeVisible();
    await expect(page.getByText("In AWS account 4444 5555 6666.")).toBeVisible();
    await shot("intro");
    await page.getByText("All the details").click();
    await page.getByRole("button", { name: "Show the exact rules" }).click();
    await expect(page.getByRole("dialog", { name: "The exact rules" })).toContainText("s3:DeleteBucket" + "Pol" + "icy");
    // The names it can see and not change, on the page and in the rules, at this width.
    const rules = page.getByRole("dialog", { name: "The exact rules" });
    for (const name of ["iam:ListRoles", "iam:ListUsers", "ec2:DescribeVpcs", "sso:ListInstances", "identitystore:ListUsers", "identitystore:ListGroups", "identitystore:ListGroupMemberships", "s3:PutMetricsConfiguration", "s3:PutBucketPublicAccessBlock", "s3:PutLifecycleConfiguration"]) await expect(rules).toContainText(name);
    // The page's own words, read from where the page keeps them, so this cannot fall behind them again.
    const said = HELP.rules.body.find((part) => part.some(([kind, words]) => kind === "h2" && words === "It can also see"))?.find(([kind]) => kind === "p")?.[1];
    const sees = typeof said === "string" ? said : "";
    expect(sees, "the paragraph under \"It can also see\" says it changes none of them").toMatch(/can’t change a role, a user or a network/);
    await expect(rules).toContainText(sees);
    await shot("rules");
    await page.keyboard.press("Escape");
    await expect(page.getByText("See the names of your roles, users and private networks (VPCs)")).toBeVisible();
    await expect(page.getByText("Read the people and groups in IAM Identity Center, if your account uses it")).toBeVisible();
    await expect(page.getByText("Change the settings of any bucket in your account")).toBeVisible();
    await expect(page.getByText("Open, copy, change or delete your files itself")).toHaveCount(2);   // short, and in the details
    await expect(page.getByText("No servers, no databases, no billing settings. It sees the names of your roles and users, and can read the people and groups in IAM Identity Center. It can’t change any of them.")).toBeVisible();

    expect(step.asked).toEqual([]);

    await page.getByRole("button", { name: "Use another account" }).click();
    await expect(h1("Which AWS account is for your buckets?")).toBeFocused();
    await shot("which");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("button", { name: "Next: choose a region" }).click();
    await expect(h1("Where should new buckets be?")).toBeVisible();
    await page.getByLabel("Region").selectOption("eu-west-1");
    await shot("details");
    await page.getByRole("button", { name: "Next: the steps on AWS" }).click();
    await expect(h1("Let Tidewater manage Amazon S3")).toBeVisible();
    await expect(h1("Let Tidewater manage Amazon S3")).toBeFocused();
    await page.getByRole("button", { name: "Download the setup file" }).click();
    await expect(page.getByRole("alert")).toContainText("Made up: no setup file here.");
    await expect(page.getByText(/AWS’s page “Create stack”, with the account number 4444\s*5555\s*6666 and the region Ireland at the top right\./)).toBeVisible();
    await shot("confirm-on-aws");
    // The button to AWS opens AWS's page in a new tab, and this one stays as it was, the steps in view.
    const tabs = () => page.evaluate(() => (window as unknown as { twTabs: string[] }).twTabs);
    expect(await tabs()).toEqual([]);
    await page.getByRole("button", { name: "Open CloudFormation in AWS" }).click();
    await expect.poll(tabs).toEqual(["opened about:blank", UPLOAD.replaceAll("us-east-1", "eu-west-1")]);   // in the region chosen before
    await expect(h1("Let Tidewater manage Amazon S3")).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/app/first-run");
    expect(step.s.page).toBe("aws");

    // Back is kept by the step, the page's and the browser's: a page opened again is the page that was left.
    await page.goBack();
    await expect(h1("Where should new buckets be?")).toBeVisible();
    expect(step.s.page).toBe("details");
    await page.reload();
    await expect(h1("Where should new buckets be?")).toBeVisible();
    await expect(page.getByLabel("Region")).toHaveValue("eu-west-1");
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(h1("What Tidewater may do with Amazon S3")).toBeVisible();
    expect(step.s.page).toBe("intro");
    await page.getByRole("button", { name: "Next: choose a region" }).click();
    await page.getByRole("button", { name: "Next: the steps on AWS" }).click();
    await expect(h1("Let Tidewater manage Amazon S3")).toBeVisible();
    typed = null;   // from here no number is known: a pasted value needs it beside it

    // AWS's link came back to someone not signed in: after the sign-in, the page with the paste box.
    await page.goto("about:blank");   // the sign-in sends the browser there afresh
    await page.goto(c.base + "/app/first-run?step=buckets/aws-connect#paste-signed-out");
    await expect(h1("Paste the value from AWS")).toBeVisible();
    expect(new URL(page.url()).hash).toBe("");
    const box = page.getByLabel("TidewaterConnection");
    await box.fill("AK" + "IA" + "ABCDEFGHIJKLMNOP");
    await page.getByRole("button", { name: "Test the connection" }).click();
    await expect(box).toHaveAccessibleDescription("That looks like an access key, so we cleared it. Tidewater never needs one.");
    await expect(box).toHaveValue("");
    await shot("paste");
    // No number was entered, so the account is typed beside the value. A value from another account never has its number shown.
    const sent: string[] = [];   // what the step answers from here on
    page.on("response", async (r) => { if (r.url().endsWith("/aws-connect")) sent.push(await r.text().catch(() => "")); });
    const beside = page.getByLabel("Number of the AWS account you used");
    await box.fill(VALUE);
    await page.getByRole("button", { name: "Test the connection" }).click();
    await expect(beside).toHaveAccessibleDescription(/Type all twelve digits\./);
    expect(step.asked.filter((a) => a === "returned")).toEqual([]);   // stopped on the page
    await beside.pressSequentially("111122223333");
    await expect(beside).toHaveValue("1111 2222 3333");
    await page.getByRole("button", { name: "Test the connection" }).click();
    await expect(h1("AWS answered from a different account")).toBeFocused();
    await expect(page.getByText("Nothing is connected. Amazon S3 stays off until you choose.")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(/You gave\s*1111 2222 3333\s*The setup file for Amazon S3 was used in\s*Another account/);
    await expect(page.getByRole("button", { name: /instead$/ })).toHaveCount(0);
    expect(await page.locator("body").innerText()).not.toMatch(/4444|5555|6666/);
    expect(sent.join("\n")).not.toMatch(/4444|6666/);
    expect(step.s.returned).toBeNull();
    expect(step.asked.filter((a) => a === "test")).toEqual([]);   // nothing was tested
    await shot("different-pasted");
    await page.getByRole("button", { name: "I entered the wrong number" }).click();
    await expect(h1("Paste the value from AWS")).toBeVisible();
    await box.fill(VALUE);
    await beside.fill("444455556666");
    await page.getByRole("button", { name: "Test the connection" }).click();
    await expect(h1("Amazon S3 is on")).toBeFocused();   // the account matched and every test passed: finished without another press
    await expect(page.getByRole("status").filter({ hasText: "4444 5555 6666" })).toContainText("It found no buckets.");
    await expect(page.getByText("Tidewater is ready", { exact: true })).toBeVisible();   // nothing follows: no other step, no budget question
    await expect(page.getByRole("button", { name: "Open Tidewater" })).toBeEnabled();
    await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
    await shot("done");
    expect(step.asked.filter((a) => a === "returned" || a === "test" || a === "finish")).toEqual(["returned", "returned", "test", "finish"]);

    // AWS's link instead, no number entered: the page shows the account and asks. No: nothing is connected, and another is chosen.
    step.restart();
    step.cameBack();
    await page.goto("about:blank");
    await page.goto(c.base + "/app/first-run?step=buckets/aws-connect#confirm");
    await expect(h1("Is this the AWS account you want to use?")).toBeVisible();
    await expect(page.getByText("4444 5555 6666").first()).toBeVisible();
    await shot("confirm");
    await page.getByRole("button", { name: "No, it’s the wrong account" }).click();
    await expect(h1("Start again in another AWS account")).toBeVisible();
    await expect(page.getByText("Amazon S3 is not turned on")).toBeVisible();
    await expect(page.getByText(/^The first one no longer works\./)).toBeVisible();
    await shot("different-no");
    await page.getByRole("button", { name: "Next: the steps on AWS" }).click();   // straight to the new setup file, in the region chosen before
    await expect(h1("Let Tidewater manage Amazon S3")).toBeVisible();
    expect(step.s.returned).toBeNull();

    // A number entered, and AWS's link from another account: compared, and a link of an earlier setup file does not take the page away.
    typed = "111122223333";
    step.restart();
    step.refused();
    await page.goto("about:blank");
    await page.goto(c.base + "/app/first-run?step=buckets/aws-connect#other-account");
    await expect(h1("AWS answered from a different account")).toBeVisible();
    await expect(page.getByRole("alert")).toContainText(/You gave\s*1111 2222 3333\s*The setup file for Amazon S3 was used in\s*4444 5555 6666/);
    await shot("different");
    await page.goto("about:blank");
    await page.goto(c.base + "/app/first-run?step=buckets/aws-connect#paste-old");
    await expect(h1("Paste the value from AWS")).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(h1("AWS answered from a different account")).toBeFocused();
    await expect(page.getByRole("button", { name: "Next", exact: true })).toBeDisabled();   // which account is asked first
    await page.getByRole("radio", { name: /the one I gave/ }).check();
    await page.getByRole("button", { name: "Next: start again in the right account" }).click();
    await expect(h1("Let Tidewater manage Amazon S3")).toBeVisible();
    expect(step.asked.filter((a) => a === "test" || a === "finish")).toEqual(["test", "finish"]);   // the first time's
    expect(step.asked.filter((a) => a === "link")).toEqual(["link"]);   // asked for once, by "Go to AWS"; "this window" never pressed
    expect(away).toEqual([]);
    expect(held).toEqual([]);
  });
}

// A failed connection test says the tool's own reason: the three that are not a refused sign-in.
for (const [name, fails] of Object.entries(FAILS)) {
  test("Connect AWS: a failed test shows the tool's own reason (" + name + ")", async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 844 });
    const c = await pastSetup(page, request);
    const step = connectStandIn(fails);
    step.cameBack();
    await step.wire(page);
    await page.goto(c.base + "/app/first-run?step=buckets/aws-connect");
    await page.getByRole("button", { name: "Yes, test the connection" }).click();
    const no = fails.find((f) => f.ok === false)!;
    await expect(page.getByRole("heading", { level: 1, name: no.title })).toBeFocused();
    await expect(page.getByText(no.words)).toBeVisible();
    await expect(page.getByText(/AWS answered|nothing is broken/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Continue" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Test again" })).toBeEnabled();
    expect(await wide(page)).toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: shots + "/test-" + name + "-1280.png", fullPage: true });
  });
}

// Two tabs: the button to AWS opens AWS in a new one and AWS's last page brings the person back in that one, so the first tab is
// left on "Let Tidewater manage Amazon S3". Both tabs are real pages of one browser here, on the one made-up step; AWS's own page is never
// opened (the return is the step's state changed and the second tab opened at the address the console sends it to).
for (const width of [1280, 320]) {
  test("Connect AWS in one visit, two tabs: the first one says You’re back from AWS and keeps to it while the other tests and finishes; a refresh shows where setup is (" + width + ")", async ({ page, request }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 844 });
    const away: string[] = [];
    const step = connectStandIn();
    const wire = async (p: Page) => {
      p.on("request", (r) => { if (/amazon|aws\.com/.test(new URL(r.url()).hostname)) away.push(r.url()); });
      await p.addInitScript(() => {   // the new tab the button to AWS opens is made up
        window.open = (() => ({ opener: null, location: { replace: () => {} }, close: () => {} }) as unknown as Window) as typeof window.open;
      });
      await step.wire(p);
    };
    /** The tab is looked at again: brought to the front, and told so (a test browser's tabs all count as in front). */
    const lookAt = async (p: Page) => { await p.bringToFront(); await p.evaluate(() => { window.dispatchEvent(new Event("focus")); }); };
    const h1 = (p: Page, name: string) => p.getByRole("heading", { level: 1, name });
    const shot = async (p: Page, name: string) => {
      expect(await wide(p), name + " fits").toBeLessThanOrEqual(0);
      if (shots) await p.screenshot({ path: shots + "/connect-" + name + "-" + width + ".png", fullPage: true });
    };
    const c = await pastSetup(page, request);

    await wire(page);
    Object.assign(step.s, { page: "aws" });   // the answers given: the first tab is on "Let Tidewater manage Amazon S3"
    await page.goto(c.base + "/app/first-run?step=buckets/aws-connect");
    await expect(h1(page, "Let Tidewater manage Amazon S3")).toBeVisible();
    await page.getByRole("button", { name: "Open CloudFormation in AWS" }).click();
    await expect.poll(() => step.asked).toEqual(["link"]);
    await expect(page.getByRole("button", { name: "Open CloudFormation in AWS" })).toBeEnabled();   // the step has answered

    // Until AWS has brought the person back, the first tab stays exactly as it was, also when it is looked at again.
    const reads = { n: 0 };
    page.on("response", (r) => { if (r.url().endsWith("/aws-connect") && r.request().method() === "GET") reads.n++; });
    await lookAt(page);
    await expect.poll(() => reads.n).toBeGreaterThan(0);
    await expect(h1(page, "Let Tidewater manage Amazon S3")).toBeVisible();

    // AWS's link, FinishInTidewater: that tab becomes Tidewater and asks the question.
    const second = await page.context().newPage();
    await second.setViewportSize({ width, height: 844 });
    await wire(second);
    step.cameBack();
    await second.goto(c.base + "/app/first-run?step=buckets/aws-connect#confirm");
    await expect(h1(second, "Is this the AWS account you want to use?")).toBeVisible();
    await expect(second.getByText("4444 5555 6666").first()).toBeVisible();
    await expect(h1(page, "Let Tidewater manage Amazon S3")).toBeVisible();   // nothing moves on by itself

    // The first tab notices by itself, untouched: three sentences, and nothing to press.
    await expect(h1(page, "You’re back from AWS")).toBeVisible({ timeout: 10_000 });
    await lookAt(page);
    await expect(h1(page, "You’re back from AWS")).toBeFocused();
    const main = page.getByRole("main");
    await expect(main.getByText("Carry on in the window AWS opened. You can close this one.")).toBeVisible();
    await expect(main.getByText("If you already closed it, refresh this page.")).toBeVisible();
    await expect(main.getByRole("button")).toHaveCount(0);
    await expect(main.getByRole("link")).toHaveCount(0);
    await expect(page.getByText("Carry on here instead")).toHaveCount(0);
    expect(await page.locator("body").innerText()).not.toMatch(/4444|5555|6666/);
    expect(step.asked).toEqual(["link"]);   // looking asked nothing of the step
    await shot(page, "first-tab");

    // The other tab carries on: the yes, the test, "Amazon S3 is on". The first tab stays on its line each time
    // it is looked at, whatever page setup has reached.
    const stillTheLine = async () => {
      await lookAt(page);
      await page.evaluate(() => { document.dispatchEvent(new Event("visibilitychange", { bubbles: true })); });
      await page.waitForTimeout(300);
      await expect(h1(page, "You’re back from AWS")).toBeVisible();
      await expect(page.getByRole("heading")).toHaveCount(1);
      await expect(main.getByRole("button")).toHaveCount(0);
      await expect(main.getByRole("link")).toHaveCount(0);
      expect(await page.locator("body").innerText()).not.toMatch(/4444|5555|6666|Amazon S3 is on|Setup is finished/);
    };
    await second.bringToFront();
    await second.getByRole("button", { name: "Yes, test the connection" }).click();
    await expect(h1(second, "Amazon S3 is on")).toBeVisible();
    await stillTheLine();
    // Setup ends in the other tab: still the line.
    step.finish();
    await stillTheLine();
    expect(step.asked).toEqual(["link", "test", "finish"]);   // "link" was this tab's button to AWS; nothing of its since
    await shot(page, "first-tab-finished");

    // Refreshed: a tab like any other, on what setup has reached.
    await page.reload();
    await expect(page.getByRole("heading", { name: "AWS is connected" })).toBeVisible();   // the address names this step
    await expect(page.getByText("You’re back from AWS")).toHaveCount(0);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Amazon S3 is on" })).toBeVisible();
    await expect(page.getByText("Tidewater is ready", { exact: true })).toBeVisible();
    expect(away).toEqual([]);
    await second.close();
  });

  test("Connect AWS, two tabs: a first tab that looks only after the other one tested the connection says You’re back from AWS; refreshed (the other tab closed) it asks on (" + width + ")", async ({ page, request }) => {
    test.setTimeout(60_000);
    const t = await twoTabs(page, request, width);
    await expect(t.h1(page, "Let Tidewater manage Amazon S3")).toBeVisible();
    const second = await t.other();
    t.step.cameBack();
    await second.goto(t.base + "/app/first-run?step=buckets/aws-connect#confirm");
    await expect(t.h1(second, "Is this the AWS account you want to use?")).toBeVisible();
    await second.getByRole("button", { name: "Yes, test the connection" }).click();
    await expect(t.h1(second, "Amazon S3 is on")).toBeVisible();
    await t.lookAt(page);
    await expect(t.h1(page, "You’re back from AWS")).toBeVisible();
    await expect(page.getByRole("main").getByText("Carry on in the window AWS opened. You can close this one.")).toBeVisible();
    await expect(page.getByRole("main").getByText("If you already closed it, refresh this page.")).toBeVisible();
    await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
    await expect(page.getByText("Amazon S3 is on")).toHaveCount(0);
    await second.close();
    // Refreshed: the page setup has reached.
    await page.reload();
    await expect(page.getByRole("heading", { name: "AWS is connected" })).toBeVisible();   // the address names this step
    expect(t.step.asked).toEqual(["test", "finish"]);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Amazon S3 is on" })).toBeVisible();
    await expect(page.getByText("Tidewater is ready", { exact: true })).toBeVisible();
    expect(t.away).toEqual([]);
  });

  test("Connect AWS, one tab: the same tab coming back from AWS gets the question and no line (" + width + ")", async ({ page, request }) => {
    test.setTimeout(60_000);
    const t = await twoTabs(page, request, width);
    await expect(t.h1(page, "Let Tidewater manage Amazon S3")).toBeVisible();
    // AWS's address opened by hand in this tab, and AWS's last page: this same tab is sent back to the console.
    t.step.cameBack();
    await page.goto("about:blank");   // away at AWS: the way back is a page load, not a move within the page
    await page.goto(t.base + "/app/first-run?step=buckets/aws-connect#confirm");
    await expect(t.h1(page, "Is this the AWS account you want to use?")).toBeVisible();
    await t.lookAt(page);
    await page.waitForTimeout(300);
    await expect(t.h1(page, "Is this the AWS account you want to use?")).toBeVisible();
    await expect(page.getByText("You’re back from AWS")).toHaveCount(0);
    await expect(page.getByText("Carry on in the window AWS opened")).toHaveCount(0);
    await page.getByRole("button", { name: "Yes, test the connection" }).click();
    await expect(t.h1(page, "Amazon S3 is on")).toBeVisible();
    expect(t.away).toEqual([]);
  });

  test("Connect AWS, two tabs: a first tab never told it is looked at stays on Confirm on AWS, draws no later page, and its buttons say the line instead of acting (" + width + ")", async ({ page, request }) => {
    test.setTimeout(60_000);
    const t = await twoTabs(page, request, width);
    await expect(t.h1(page, "Let Tidewater manage Amazon S3")).toBeVisible();
    // A browser that holds back the timers of a tab out of sight: this one's own look every few seconds does not run.
    await page.evaluate(() => { for (let i = 1; i < 10_000; i++) clearInterval(i); });
    const second = await t.other();
    t.step.cameBack();
    await second.goto(t.base + "/app/first-run?step=buckets/aws-connect#confirm");
    await second.getByRole("button", { name: "Yes, test the connection" }).click();
    await expect(t.h1(second, "Amazon S3 is on")).toBeVisible();
    t.step.finish();   // setup ended over there
    await page.bringToFront();   // no focus event is sent
    await page.waitForTimeout(500);
    await expect(t.h1(page, "Let Tidewater manage Amazon S3")).toBeVisible();
    await expect(page.getByText(/Amazon S3 is on|Setup is finished/)).toHaveCount(0);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(t.h1(page, "You’re back from AWS")).toBeVisible();
    await expect(page.getByRole("main").getByRole("button")).toHaveCount(0);
    expect(t.step.asked).toEqual(["test", "finish"]);   // the press asked nothing of the step
    expect(t.away).toEqual([]);
    await second.close();
  });
}

/** A console past its own sign-in steps, with the made-up Connect AWS step on "Let Tidewater manage Amazon S3" in the first tab. */
async function twoTabs(page: Page, request: APIRequestContext, width: number) {
  await page.setViewportSize({ width, height: 844 });
  const away: string[] = [];
  const step = connectStandIn();
  const wire = async (p: Page) => {
    p.on("request", (r) => { if (/amazon|aws\.com/.test(new URL(r.url()).hostname)) away.push(r.url()); });
    await p.addInitScript(() => {   // the new tab the button to AWS opens is made up
      window.open = (() => ({ opener: null, location: { replace: () => {} }, close: () => {} }) as unknown as Window) as typeof window.open;
    });
    await step.wire(p);
  };
  const c = await pastSetup(page, request);
  await wire(page);
  Object.assign(step.s, { page: "aws" });
  await page.goto(c.base + "/app/first-run?step=buckets/aws-connect");
  return { step, away, base: c.base,
    h1: (p: Page, name: string) => p.getByRole("heading", { level: 1, name }),
    /** The tab is looked at again: brought to the front, and told so (a test browser's tabs all count as in front). */
    lookAt: async (p: Page) => { await p.bringToFront(); await p.evaluate(() => { window.dispatchEvent(new Event("focus")); }); },
    other: async () => { const p = await page.context().newPage(); await p.setViewportSize({ width, height: 844 }); await wire(p); return p; } };
}

for (const width of [1280, 390]) {
  test("Back to the console is on both kinds of setup page, in this tab and in a new one, and setup does not come back by itself (" + width + ")", async ({ page, context, request }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 844 });
    const c = await pastSetup(page, request);

    const step = connectStandIn();
    let run: unknown = RUN;
    const posts: string[] = [];
    context.on("request", (r) => { if (r.method() !== "GET") posts.push(r.url()); });
    // The made-up answers are given inside the page, not with context.route: with that on, the test tool leaves about one new tab in
    // ten hanging on "Still loading the console" (without it none hung). Only reads: a change would reach the
    // console and be seen in posts.
    await context.exposeFunction("madeUp", (path: string): unknown => ({
      "/api/v1/plugins": S3_LIST,
      "/api/v1/setup/steps": run,
      "/api/v1/setup/steps/buckets/turn-on": { step: STEP, answer: { status: "waiting", made: [], view: VIEW } },
      "/api/v1/setup/steps/buckets/aws-connect": step.answer().body,
    } as Record<string, unknown>)[path] ?? null);
    await context.addInitScript(() => {
      const real = window.fetch.bind(window);
      window.fetch = async (what, how) => {
        const url = new URL(what instanceof Request ? what.url : String(what), location.href);
        const method = how?.method ?? (what instanceof Request ? what.method : "GET");
        if (method.toUpperCase() !== "GET" || !/^\/api\/v1\/(setup\/steps|plugins$)/.test(url.pathname)) return real(what, how);
        const json = await (window as unknown as { madeUp: (path: string) => Promise<unknown> }).madeUp(url.pathname);
        return json ? Response.json(json) : real(what, how);
      };
    });
    for (const kind of ["general", "connect"]) {
      if (kind === "connect") run = step.run();
      await page.goto(c.base + "/app/first-run");
      await page.evaluate(() => sessionStorage.clear());
      const link = page.getByRole("link", { name: "Back to the console" });
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(link).toBeInViewport();
      expect((await link.boundingBox())!.y).toBeLessThan(120);   // right under the three steps
      expect(await wide(page)).toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: shots + "/exit-" + kind + "-" + width + ".png" });
      const opens = context.waitForEvent("page");
      await link.click({ modifiers: ["ControlOrMeta"] });
      const tab = await opens;
      await expect(tab.getByTestId("setup-left")).toBeVisible();
      expect(new URL(tab.url()).pathname).toMatch(/^\/app\/?$/);
      await tab.close();
      await link.click();
      await expect(page.getByTestId("setup-left")).toBeVisible();
      expect(new URL(page.url()).pathname).toMatch(/^\/app\/?$/);
    }
    expect(posts).toEqual([]);
  });
}

for (const width of [1100, 375]) {
  test("until AWS sign-in is set up or skipped, every page leads to it, with no menu (" + width + ")", async ({ page, request }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width, height: 844 });
    const c = await (await request.post(STAND_IN + "/control/console?kind=setup")).json() as { base: string; name: string; password: string; code: string };
    await start(page, c);
    await page.getByLabel("Admin name").fill(c.name);
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByLabel("Password again").fill(c.password);
    await page.getByRole("button", { name: "Next: choose how to sign in" }).click();
    await page.waitForURL(/\/app\/sign-in\/choose/);
    const menu = page.getByRole("navigation", { name: "Main" });
    for (const from of ["/app/", "/app/settings/people", "/app/first-run", "/app/settings/tags"]) {
      await page.goto(c.base + from);
      await page.waitForURL(/\/app\/sign-in\/choose/);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(menu).toHaveCount(0);
      expect(await wide(page)).toBeLessThanOrEqual(0);
    }
    // One of the path's pages in the frame: how far the setup is, and no menu.
    await page.goto(c.base + "/app/sign-in/main");
    await expect(page.getByText(/^Step \d+ of \d+ · /)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(menu).toHaveCount(0);
    expect(await wide(page)).toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: shots + "/path-frame-" + width + ".png" });
    await page.goto(c.base + "/app/settings/appearance");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/app/settings/appearance");
    await page.goto(c.base + "/app/sign-in/choose");
    await passwordOnly(page);
    await page.goto(c.base + "/app/settings/tags");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname).toBe("/app/settings/tags");
  });
}
