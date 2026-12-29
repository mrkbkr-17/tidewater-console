import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { withS3 } from "./kit";

// The way in, where it used to end or to say something untrue: a lost password, a locked setup
// code, AWS's link with nobody signed in or from an earlier setup file, Home with setup unfinished. Live consoles on this
// computer (signin_consoles.py); the setup step's and the tool's answers are made up here. Pictures go to E2E_SHOTS when set.

test.use({ ignoreHTTPSErrors: true, colorScheme: "light" });
const STAND_IN = process.env.E2E_SIGNIN || "";
const shots = process.env.E2E_SHOTS || "";
type Console = { base: string; name: string; password: string; code: string };
const fresh = async (request: APIRequestContext, kind: string) => await (await request.post(STAND_IN + "/control/console?kind=" + kind)).json() as Console;

const STEP = { tool: "buckets", tool_name: "S3 buckets", menu: "Amazon S3", id: "aws-connect", title: "Connect AWS", description: "", skippable: false,
  fields: [], state: "pending", made: [] };
const RUN = { phase: "steps", console_steps: [{ id: "setup-code", state: "done" }, { id: "owner", state: "done" }], steps: [STEP], waiting: [],
  current: { tool: "buckets", id: "aws-connect" }, pending: 1 };
const NOT_YET = "AWS is not set up yet. Finish the setup in the console. The first check of your buckets then runs by itself.";

/** The connect step at one of its pages, made up; go and back move it. */
async function step(page: Page, at: string) {
  const s = { page: at, path: "have", region: "us-east-1", other: false, upload: "https://example.com/upload", returned: at === "confirm" ? { account: "444455556666", region: "us-east-1", stack: "tidewater" } : null,
    pasted: false, checks: null, pages: ["intro", "which", "details", "aws", "confirm", "done"] };
  await page.route("**/api/v1/setup/steps", (r) => r.fulfill({ json: RUN }));
  await page.route("**/api/v1/setup/steps/buckets/aws-connect", (r) => {
    const sent = r.request().method() === "POST" ? r.request().postDataJSON() as { action: string; input?: { page?: string } } : null;
    if (sent?.action === "go") s.page = sent.input!.page!;
    if (sent?.action === "back") s.page = "aws";
    return r.fulfill({ json: { step: { tool: "buckets", id: "aws-connect", state: "pending", made: [] }, state: s } });
  });
}

for (const width of [1280, 390]) {
  const shot = async (page: Page, name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name + " fits").toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: shots + "/" + name + "-" + width + ".png", fullPage: true, animations: "disabled" });
  };
  const signIn = async (page: Page, c: Console, password = c.password) => {
    await page.getByLabel("Name").fill(c.name);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in as admin" }).click();
  };

  test("a lost password: from the sign-in page to the recovery code and a new password (" + width + ")", async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    const c = await fresh(request, "recovery");
    await page.goto(c.base + "/signin/local");
    await shot(page, "sign-in");
    await page.getByRole("link", { name: "type the recovery code here" }).click();
    await expect(page.getByRole("heading", { name: "Enter your recovery code" })).toBeVisible();
    await shot(page, "recovery-code");
    await page.getByLabel("Recovery code").fill(c.code);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { name: "Set a new password" })).toBeVisible();
    // Without a code waiting, in a setup that isn't over, the same link says that the account is there and how to change it.
    const other = await fresh(request, "owner");
    await page.goto(other.base + "/signin/setup");
    await expect(page.getByRole("heading", { name: "The admin account is ready" })).toBeVisible();
    await expect(page.getByText("To change it, get a new setup code.")).toBeVisible();
    await shot(page, "recovery-none");
    await page.getByRole("button", { name: "Next: choose how to sign in" }).click();
    await expect(page.getByRole("heading", { name: "Sign in to Tidewater" })).toBeVisible();
  });

  test("the install's link brings the setup code, and nothing of it is sent or kept in the address (" + width + ")", async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    const c = await fresh(request, "setup");
    const asked: string[] = [], refused: string[] = [];
    page.on("request", (r) => asked.push(r.url() + " " + (r.headers().referer || "")));
    page.on("console", (m) => { if (m.type() === "error") refused.push(m.text()); });
    // Without the link: the same page, with the box for the code.
    await page.goto(c.base + "/start");
    await expect(page.getByRole("heading", { name: "Create the admin account" })).toBeVisible();
    await expect(page.getByLabel("Setup code")).toBeFocused();
    await shot(page, "start-without-code");
    // An old link, put in the same tab: today's message at the box.
    await page.goto(c.base + "/start#AAAA-AAAA");
    await expect(page.getByText("That code isn’t right. You have 4 tries left.")).toBeVisible();
    expect(page.url()).not.toContain("#");
    await shot(page, "start-old-link");
    refused.length = 0;   // the browser notes the 403 itself
    await page.goto(c.base + "/start#" + c.code);
    await expect(page.getByText("Setup code accepted")).toBeVisible();
    await expect(page.getByText("It came with your link.")).toBeVisible();
    await expect(page.getByLabel("Setup code")).toHaveCount(0);
    await shot(page, "start-link");
    expect(page.url()).toBe(c.base + "/signin/setup");
    expect(asked.filter((a) => a.includes(c.code) || !a.startsWith(c.base + "/"))).toEqual([]);
    // The link opened again: still no box, and the address bar is cleared.
    await page.goto(c.base + "/start#" + c.code);
    await expect(page.getByText("It came with your link.")).toBeVisible();
    await expect.poll(() => page.url()).toBe(c.base + "/start");
    expect(refused).toEqual([]);
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByLabel("Password again").fill(c.password);
    await page.getByRole("button", { name: "Next: choose how to sign in" }).click();
    await page.waitForURL(/\/app/);
  });

  test("a locked setup code says what is next, and its address opens again (" + width + ")", async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    const c = await fresh(request, "setup");
    await page.goto(c.base + "/signin/setup");
    for (let n = 0; n < 5; n++) {
      await page.getByLabel("Setup code").fill("AAAA-AAAA");
      await page.getByLabel("Password", { exact: true }).fill(c.password);
      await page.getByLabel("Password again").fill(c.password);
      await page.getByRole("button", { name: "Next: choose how to sign in" }).click();
    }
    await expect(page.getByText("That setup code is locked after 5 wrong tries.")).toBeVisible();
    await shot(page, "setup-code-locked");
    await page.goto(c.base + "/signin/setup/code");   // the address in the bar, opened again
    await expect(page.getByText("That setup code is locked after 5 wrong tries.")).toBeVisible();
    await expect(page.getByRole("link", { name: "type the new code here" })).toHaveAttribute("href", "/signin/setup");
  });

  test("a locked sign-in names the way to unlock it (" + width + ")", async ({ page, request }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height: 844 });
    const c = await fresh(request, "owner");
    await page.goto(c.base + "/signin/local");
    // A wrong try makes the next one wait a little longer each time; a press that came too early is not counted.
    await expect(async () => {
      if (await page.getByLabel("Password").count()) await signIn(page, c, "not the password");
      await expect(page.getByText("This sign-in is locked for")).toBeVisible({ timeout: 500 });
    }).toPass({ timeout: 80_000 });
    await expect(page.getByText("It unlocks the sign-in at once")).toBeVisible();
    await shot(page, "sign-in-locked");
  });

  test("AWS's link with nobody signed in: said on the sign-in page and on the paste page (" + width + ")", async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    const c = await fresh(request, "chosen");
    await withS3(page);
    await step(page, "aws");
    await page.goto(c.base + "/setup/aws?key=" + "x".repeat(32) + "&from=made-up");
    await expect(page.getByText("You’re back from AWS.")).toBeVisible();
    await shot(page, "sign-in-from-aws");
    await signIn(page, c);
    await expect(page.getByRole("heading", { name: "Paste the value from AWS" })).toBeVisible();
    await expect(page.getByText("You had to sign in first")).toBeVisible();
    await shot(page, "paste-signed-out");
    for (const [why, words] of [["old", "download the setup file again, and upload that one"], ["unusable", "could not be used."]] as const) {
      await page.goto("about:blank");
      await page.goto(c.base + "/app/first-run?step=buckets/aws-connect#paste-" + why);
      await expect(page.getByText(words)).toBeVisible();
      await shot(page, "paste-" + why);
    }
  });

  test("Home with setup unfinished leads back to it (" + width + ")", async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    const c = await fresh(request, "chosen");
    await page.addInitScript(() => sessionStorage.setItem("tw_first_run_shown", "1"));   // setup opened by itself once already
    await step(page, "aws");
    await withS3(page);
    await page.route("**/api/v1/plugins/now", (r) => r.fulfill({ json: { lines: [{ plugin: "buckets", label: "Amazon S3", tone: "idle", line: NOT_YET, numbers: [] }] } }));
    await page.route("**/api/v1/plugins/buckets/pages/overview", (r) => r.fulfill({ json: { contract: "v1", kind: "summary", title: "Amazon S3",
      cards: [{ label: "Buckets", value: 0 }] } }));
    await page.goto(c.base + "/signin/local");
    await signIn(page, c);
    await expect(page.getByTestId("setup-left")).toContainText("Connect AWS to start using Amazon S3.");
    await expect(page.getByText(/All clear|Nothing needs you/)).toHaveCount(0);
    await shot(page, "home-setup-unfinished");
    await page.getByTestId("setup-left").getByRole("link", { name: "Finish setup" }).click();
    await expect(page.getByRole("heading", { name: "Let Tidewater manage Amazon S3" })).toBeVisible();
  });
}
