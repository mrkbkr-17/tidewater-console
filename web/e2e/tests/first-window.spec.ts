import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";
import { giveAccount, setupOver } from "./kit";

// When AWS sends the person back, the window they started from goes on by itself (lib/one-window.ts), in Chromium, Firefox and WebKit, on a
// live console against a stand-in for AWS (signin_consoles.py). AWS's pages are answered here and never opened. Screenshots: E2E_SHOTS.

test.use({ ignoreHTTPSErrors: true });
test.setTimeout(120_000);
const STAND_IN = process.env.E2E_SIGNIN || "", shots = process.env.E2E_SHOTS || "";
interface Console { base: string; name: string; password: string }
const post = async (request: APIRequestContext, path: string) => (await request.post(STAND_IN + path)).json();
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const title = (page: Page, name: string) => expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
const numbered = (base: string) => base.replace("localhost", "127.0.0.1");

async function signIn(page: Page, base: string, c: Console, to: string) {
  await page.goto(base + "/signin/start?next=" + encodeURIComponent("/app" + to));
  await page.getByLabel(/^(Admin name|Name)$/).fill(c.name);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: /^Sign in( as admin)?$/ }).click();
  await page.waitForURL(/\/app/);
  await (to.startsWith("/setup/budget") ? setupOver(page) : giveAccount(page));   // the first setup's own pages have their walks elsewhere
  await page.goto(base + "/app" + to);
}
/** The first setup's choices, confirmed as its pages send them. */
const choose = (page: Page, tools: string[], signin: string) => page.evaluate(async ([ids, how]) => {
  const send = async (method: string, path: string, body?: unknown) => {
    const r = await fetch("/api/v1/setup/" + path, { method, headers: { "Content-Type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!r.ok) throw new Error(path + " " + r.status + " " + await r.text());
    return r.json();
  };
  const facts = (await send("GET", "tool-facts")).tools as { id: string; levels?: { value: string }[] }[];
  const each = Object.fromEntries((ids as string[]).map((id) => { const level = facts.find((t) => t.id === id)?.levels?.[0]?.value; return [id, { region: "us-east-1", ...(level ? { level } : {}) }]; }));
  const now = await send("PATCH", "choices", { tools: ids, signin: how, ...((ids as string[]).length ? { each } : {}) });
  await send("POST", "choices/confirm", { mark: now.mark });
}, [tools, signin] as const);
async function fresh(page: Page, request: APIRequestContext) {
  const c = await post(request, "/control/console?kind=back") as Console;
  await post(request, "/control/back?base=" + encodeURIComponent(c.base));
  await page.context().route(/^https:\/\/[^/]*amazon\.com\//, (r) => r.fulfill({ contentType: "text/html", body: "<title>AWS</title><h1>Stand-in for AWS</h1>" }));
  return { c };
}
async function budget(page: Page, request: APIRequestContext, base?: string) {
  const { c } = await fresh(page, request);
  const { key } = await post(request, "/control/made?base=" + encodeURIComponent(c.base)) as { key: string };
  await signIn(page, base ? numbered(c.base) : c.base, c, "/setup/budget/aws");
  await title(page, "Create the budget on AWS");
  return { ...c, link: c.base + "/setup/budget?key=" + key };   // link: AWS's way back
}
/** The page's button to AWS, and AWS's window. */
async function toAws(page: Page, button: () => Promise<void>) {
  const [aws] = await Promise.all([page.context().waitForEvent("page"), button()]);
  await aws.waitForLoadState();
  return aws;
}
const goBudget = (page: Page) => toAws(page, () => page.getByRole("link", { name: /AWS/ }).first().click());
/** AWS's link, in that window or in a new tab as AWS opens it. */
async function back(aws: Page, context: BrowserContext, url: string, where: string) {
  const at = where === "the same window" ? aws : await context.newPage();
  await at.goto(url).catch(() => undefined);   // it may close itself before it is loaded
  return at;
}
/** That window closed itself, or says it is done. */
const closedOrDone = (at: Page) => expect.poll(async () => at.isClosed() || await at.getByRole("heading", { name: /^Done$|^.+: done on AWS$/ }).isVisible().catch(() => at.isClosed())).toBe(true);
const shot = async (page: Page, name: string, browser: string) => { if (shots) await page.screenshot({ path: `${shots}/first-window-${name}-${browser}.png` }); };

for (const where of ["the same window", "a new tab"]) {
  test("the budget, back in " + where, async ({ page, context, request, browserName }) => {
    const c = await budget(page, request);
    const aws = await goBudget(page);
      const at = await back(aws, context, c.link, where);
    await expect(page).toHaveURL(/\/setup\/budget\/confirm$/);
    await expect(page.getByText("The budget is on")).toBeVisible();
    if (where === "the same window") await expect.poll(() => at.isClosed()).toBe(true);
    else { await closedOrDone(at); await shot(at, "done", browserName).catch(() => undefined); }
    await shot(page, "budget", browserName);
  });

  test("a tool, back in " + where, async ({ page, context, request, browserName }) => {
    const { c } = await fresh(page, request);
    await post(request, "/control/made?base=" + encodeURIComponent(c.base));   // S3 is on: EC2 is added
    await post(request, "/control/plug?base=" + encodeURIComponent(c.base));
    await signIn(page, c.base, c, "/tools/ec2");
    await expect(page.getByRole("button", { name: "Set up Amazon EC2" })).toBeVisible({ timeout: 40_000 });
    await press(page, "Set up Amazon EC2");
    const download = page.getByRole("button", { name: "Download the setup file" });
    await title(page, "What may Tidewater do with Amazon EC2?");
    await page.getByRole("button", { name: /^Next/ }).click();
    await press(page, "Confirm and set up");
    await title(page, "Let Tidewater manage Amazon EC2");
    const [file] = await Promise.all([page.waitForEvent("download"), download.click()]);
    const link = (JSON.parse(readFileSync((await file.path())!, "utf8")) as { back: string }).back;
    const waits = page.waitForResponse((r) => r.url().endsWith("/api/v1/setup/windows"));   // nobody is back from AWS sooner than that
    const aws = await toAws(page, () => page.getByRole("main").getByText("Open CloudFormation in AWS", { exact: true }).first().click());
    await waits;
    const at = await back(aws, context, link, where);
    if (where === "the same window") await expect.poll(() => at.isClosed()).toBe(true);
    else { await closedOrDone(at); if (!at.isClosed()) { await title(at, "Amazon EC2: done on AWS"); await shot(at, "tool-done", browserName); } }
    await expect(page.getByText("AWS did not let Tidewater in yet.")).toBeVisible();   // and it is this window's to go on in
  });

  test("Amazon S3, back in " + where, async ({ page, context, request }) => {
    const { c } = await fresh(page, request);
    await signIn(page, c.base, c, "/first-run");
    await title(page, "What do you want to set up?");
    await choose(page, ["s3"], "admin");
    await page.goto(c.base + "/app/first-run?step=s3/aws-connect");
    await expect(page.getByRole("button", { name: "The link on AWS didn’t bring me back" })).toBeVisible();
    const s3 = await post(request, "/control/back?base=" + encodeURIComponent(c.base)) as { key: string; value: string };   // once the page is open: opening it makes a new key
    const aws = await context.newPage();
    const at = await back(aws, context, `${c.base}/setup/aws?key=${encodeURIComponent(s3.key)}&from=${encodeURIComponent(s3.value)}`, where);
    await expect(page.getByText("That link doesn’t match your newest setup file,")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "The link on AWS didn’t bring me back" })).toHaveCount(0);   // on from the steps
    await expect(page.getByText("4444 5555 6666").first()).toBeVisible();
    await closedOrDone(at);
  });
}

test("Amazon S3, from the page with the paste box: a link of an older file keeps what is typed, the right one goes on", async ({ page, context, request, browserName }) => {
  const { c } = await fresh(page, request);
  await signIn(page, c.base, c, "/first-run");
  await title(page, "What do you want to set up?");
  await choose(page, ["s3"], "admin");
  const link = (key: string, value: string) => `${c.base}/setup/aws?key=${encodeURIComponent(key)}&from=${encodeURIComponent(value)}`;
  await page.goto(c.base + "/app/first-run?step=s3/aws-connect");
  await expect(page.getByRole("button", { name: "The link on AWS didn’t bring me back" })).toBeVisible();
  const s3 = await post(request, "/control/back?base=" + encodeURIComponent(c.base)) as { key: string; value: string };   // once the page is open: opening it makes a new key
  await press(page, "The link on AWS didn’t bring me back");
  await title(page, "Paste the value from AWS");
  const box = page.getByLabel("TidewaterConnection");
  await box.fill("tidewater-connect:1:half");
  const waits = () => page.waitForResponse((r) => r.url().endsWith("/api/v1/setup/windows"));   // nobody is back from AWS sooner than that
  await waits();
  const old = await back(page, context, link("an-older-key", s3.value), "a new tab");
  await expect(page.getByText("That link doesn’t match your newest setup file,")).toBeVisible();
  await expect(box).toHaveValue("tidewater-connect:1:half");
  await closedOrDone(old);
  await shot(page, "paste", browserName);
  await waits();
  const at = await back(page, context, link(s3.key, s3.value), "a new tab");
  await expect(box).toHaveCount(0);
  await expect(page.getByText("4444 5555 6666").first()).toBeVisible();
  await closedOrDone(at);
});

test("the sign-in test opens beside this window, which goes on", async ({ page, request, browserName }) => {
  const c = await post(request, "/control/console?kind=owner") as Console;
  await signIn(page, c.base, c, "/");
  await title(page, "How do you want to sign in from now on?");
  await choose(page, [], "aws");
  await page.evaluate(async (file) => { await fetch("/api/v1/identity-center/file", { method: "POST", headers: { "Content-Type": "application/xml" }, body: file }); }, await (await request.get(STAND_IN + "/metadata.xml")).text());
  await page.goto(c.base + "/app/sign-in/test");
  await title(page, "Test the sign-in");
  const aws = await toAws(page, () => press(page, "Test the sign-in"));
  await title(aws, "Stand-in for AWS");
  await press(aws, "Sign in as Robin");
  await expect(page.getByText(/AWS signed you in as Robin Hale/)).toBeVisible();
  await expect.poll(() => aws.isClosed()).toBe(true);
  await shot(page, "sign-in", browserName);
});

test("two addresses, with nobody signed in where AWS comes back", async ({ page, context, request, browserName }) => {
  const c = await budget(page, request, "number");
  const aws = await goBudget(page);
  const at = await back(aws, context, c.link, "a new tab");
  await expect(page).toHaveURL(/127\.0\.0\.1.*\/setup\/budget\/confirm$/, { timeout: 8000 });
  await closedOrDone(at);
  if (!at.isClosed()) { await shot(at, "two-addresses", browserName); await press(at, "Go on here instead"); await expect(at).toHaveURL(/\/signin\//); }
});

for (const signedOut of [false, true]) {
  test("a new account: the first window goes on with its number filled in" + (signedOut ? ", with nobody signed in where AWS comes back" : ""), async ({ page, context, request, browserName }) => {
    const { c } = await fresh(page, request);
    await signIn(page, signedOut ? numbered(c.base) : c.base, c, "/first-run#account");
    await page.getByText("A new account, only for Tidewater", { exact: true }).click();
    await press(page, "Make a new account");
    await page.getByLabel("Account name").fill("Lab");
    await press(page, "Next: the new account’s email address");
    await page.getByLabel("Email address for Lab").fill("aws-lab@example.com");
    await press(page, "Next: create the account on AWS");
    await title(page, "Create the account on AWS");
    const waits = page.waitForResponse((r) => r.url().endsWith("/api/v1/setup/windows"));   // nobody is back from AWS sooner than that
    const [file] = await Promise.all([page.waitForEvent("download"), press(page, "Download the account file")]);
    await waits;
    const link = /"https:[^"]*(\/setup\/new-account\?key=[^"]+)"/.exec(readFileSync((await file.path())!, "utf8"))![1];
    const at = await back(page, context, c.base + link + "7777" + "88889999", "a new tab");
    await expect(page).toHaveURL(/\/app\/first-run#account$/);
    await expect(page.locator("#acc-number")).toHaveValue("7777 8888 9999");
    await closedOrDone(at);
    if (!signedOut) await shot(page, "new-account", browserName);
  });
}

test("no window waits: AWS's window goes on, as before", async ({ page, context, request }) => {
  const c = await budget(page, request);
  await page.goto(c.base + "/app/");
  const at = await context.newPage();
  await at.goto(c.link);
  await expect(at).toHaveURL(/\/setup\/budget\/confirm$/);
});

test("the first window was closed without a word: AWS's window goes on after a moment; and Go on here instead", async ({ page, context, request }) => {
  const c = await budget(page, request);
  await page.route("**/api/**", (r) => r.abort());   // it no longer answers
  const at = await context.newPage();
  await at.goto(c.link).catch(() => undefined);
  await expect(at).toHaveURL(/\/setup\/budget\/confirm$/, { timeout: 9000 });
  await page.unroute("**/api/**");
  await title(page, "Done");   // late: it says so
  await press(page, "Go on here instead");
  await expect(page).toHaveURL(/\/setup\/budget\/confirm$/);
  await expect(page.getByText("The budget is on")).toBeVisible();
  await title(at, "Done");
});

test("two first windows: the one used last goes on, the other says so", async ({ page, context, request }) => {
  const c = await budget(page, request);
  const two = await context.newPage();
  await two.goto(c.base + "/app/setup/budget/aws");
  await title(two, "Create the budget on AWS");
  const at = await context.newPage();
  await at.goto(c.link).catch(() => undefined);
  await expect.poll(async () => [page, two].filter((p) => /\/confirm$/.test(p.url())).length, { timeout: 9000 }).toBe(1);
  const other = /\/confirm$/.test(page.url()) ? two : page;
  await title(other, "Done");
});
