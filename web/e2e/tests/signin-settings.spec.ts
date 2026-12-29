import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { check } from "./a11y";
import { faults } from "./canals";
import { giveAccount, menu, setupAccount, setupOver } from "./kit";

// How people sign in, on a live console, end to end against a stand-in for AWS (signin_consoles.py): the question, AWS sign-in one page at a
// time, the sign-in page with AWS first and the one for when AWS did not work, Settings > Sign-in, the authenticator app, and a console set by
// its settings file. Each test has a console of its own. Screenshots go to E2E_SHOTS when it is set; none is taken while a key is on the screen.

test.use({ ignoreHTTPSErrors: true });
const STAND_IN = process.env.E2E_SIGNIN || "";
const shots = process.env.E2E_SHOTS || "";
const GROUP = "1234567890-0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d";   // of Robin's two, the one signin_consoles.py gives as an ID
const shot = async (page: Page, name: string) => { if (!shots) return; await page.evaluate(() => scrollTo(0, 0)); await page.screenshot({ path: shots + "/signin-" + name + ".png", fullPage: true }); };
interface Console { base: string; name: string; password: string }
/** A browser that opens no second window: the test at AWS then goes on in this one. The second window has its walks in setup-walk, first-window and two-groups. */
const oneWindow = (page: Page) => page.addInitScript(() => { window.open = () => null; });
test.beforeEach(({ page }) => oneWindow(page));

const fresh = async (request: APIRequestContext, kind = "owner") => await (await request.post(STAND_IN + "/control/console?kind=" + kind)).json() as Console;
async function password(page: Page, c: Console) {
  await page.getByLabel(/^(Admin name|Name)$/).fill(c.name);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: /^Sign in( as admin)?$/ }).click();
}
async function openPage(page: Page, c: Console) {
  await page.goto(c.base + "/app/settings/sign-in");
  await password(page, c);
  await title(page, "How do you want to sign in from now on?");   // a new console asks first
  await setupOver(page);
  await page.goto(c.base + "/app/settings/sign-in");
  await expect(page.getByRole("heading", { name: "Sign-in", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Sign in with AWS" })).toBeVisible();
}
/** AWS's file; account: as from an IAM Identity Center in that AWS account. */
const aws = async (request: APIRequestContext, account = "") => ({ name: "aws.xml", mimeType: "text/xml", buffer: await (await request.get(STAND_IN + "/metadata.xml?account=" + account)).body() });
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const title = (page: Page, name: string) => expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
/** The admin account's form on a sign-in page that has AWS first. */
async function ownerPassword(page: Page, c: Console) {
  await page.getByLabel("Admin name").fill(c.name);
  await page.getByLabel("Password").fill(c.password);
  await press(page, "Sign in as admin");
}
/** The app's six digits now (RFC 6238), `later` steps of 30 seconds from now. */
function digits(key: string, later = 0) {
  const bits = [...key.replace(/\s/g, "")].map((ch) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch).toString(2).padStart(5, "0")).join("");
  const count = Buffer.alloc(8);
  count.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + later));
  const h = createHmac("sha1", Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))).update(count).digest();
  return String((h.readUInt32BE(h[19] & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

test("from the question to AWS as the normal sign-in, and back to the password", async ({ page, request }) => {
  test.setTimeout(120_000);
  const c = await fresh(request);
  await page.goto(c.base + "/app/");
  await password(page, c);
  await title(page, "How do you want to sign in from now on?");   // nobody chose yet: Home asks first
  await expect(page.getByRole("radio")).toHaveCount(2);
  await page.getByRole("radio", { name: "With AWS" }).check();   // not picked by itself
  await press(page, "Next: the account Tidewater manages");
  await setupAccount(page);
  await title(page, "Choose your AWS sign-in method");
  await page.getByRole("radio", { name: "It asks for a username" }).check();
  await press(page, "Next: your main AWS account");
  await title(page, "Which AWS account has your AWS sign-in?");
  await page.getByRole("button", { name: /^It’s the same account: / }).click();
  await press(page, "Next: add Tidewater in AWS");
  await title(page, "Add Tidewater in AWS");
  await expect(page.getByText(c.base, { exact: true })).toBeVisible();
  const [saved] = await Promise.all([page.waitForEvent("download"), press(page, "Download Tidewater’s file")]);
  expect(saved.suggestedFilename()).toBe("tidewater-sign-in.xml");
  const own = readFileSync(await saved.path(), "utf8");
  expect(own).toContain(c.base + "/signin/saml/acs");
  await page.goBack();   // the browser's own Back is the page's
  await title(page, "Which AWS account has your AWS sign-in?");
  await page.goForward();
  await title(page, "Add Tidewater in AWS");

  // The wrong files: the console's own, and one that is no XML at all. Each is said as soon as it is chosen.
  for (const [text, words] of [[own, /not an identity provider's metadata file/], ["hello", /could not be read/]] as const) {
    await page.getByLabel("AWS’s file").setInputFiles({ name: "wrong.xml", mimeType: "text/xml", buffer: Buffer.from(text) });
    await expect(page.getByText(words)).toBeVisible();
    await expect(page.getByRole("button", { name: "Next: name and email settings in AWS" })).toBeDisabled();
  }
  await page.getByLabel("AWS’s file").setInputFiles(await aws(request));
  await press(page, "Next: name and email settings in AWS");
  await title(page, "Name and email settings in AWS");
  await press(page, "Next: make the group for admins");
  await title(page, "Make the group for admins");
  await page.getByLabel("Group ID of Tidewater admins").fill(GROUP);
  await press(page, "Next: add admin users");
  await title(page, "Add admin users");
  await press(page, "Next: test the sign-in");
  await title(page, "Test the sign-in");

  // A test the console refuses has a page that says why and leads back; nothing is switched on.
  await press(page, "Test the sign-in");
  await press(page, "Sign in, wrong application");
  await title(page, "The test didn’t work");
  await press(page, "Back");
  await title(page, "Test the sign-in");
  await press(page, "Test the sign-in");
  await press(page, "Sign in, no groups sent");
  await expect(page.getByRole("alert")).toContainText("AWS didn’t send your groups");
  await press(page, "Try again");
  await press(page, "Sign in as Robin");

  await title(page, "Turn on AWS sign-in?");
  await expect(page.getByText(/AWS signed you in as Robin Hale/)).toBeVisible();
  expect(await page.evaluate(async () => (await (await fetch("/api/v1/me")).json()).person.id)).toBe("owner");   // the test signed no one in
  await press(page, "Turn on AWS sign-in");
  await expect(page).not.toHaveURL(/sign-in\/admins/);
  await setupOver(page, null);

  // The sign-in page: AWS first. Gone to AWS and back with no answer: the password is there at once.
  await page.context().clearCookies();
  await page.goto(c.base + "/signin/start?next=/app/settings/sign-in");
  await title(page, "Sign in to Tidewater");
  await expect(page.getByLabel("Password")).toHaveCount(0);
  await press(page, "Sign in with AWS");
  await expect(page.getByRole("heading", { name: "Stand-in for AWS" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("alert")).toContainText("AWS didn’t answer.");
  await expect(page.getByLabel("Password")).toBeVisible();
  await press(page, "Try AWS again");
  await press(page, "Sign in as Robin");
  await title(page, "Sign-in");
  await expect(page.getByRole("complementary").getByText("Robin Hale").first()).toBeVisible();
  await expect(page.getByText("Only the admin account can turn this on.")).toBeVisible();   // an admin, not the admin account
  // Tested again from Settings: it comes back here.
  await press(page, "Test it again");
  await press(page, "Sign in as Robin");
  await expect(page.getByText("Worked, just now")).toBeVisible();

  // The admin account still works, and goes back to itself only.
  await page.context().clearCookies();
  await page.goto(c.base + "/signin/start?next=/app/settings/sign-in");
  await page.getByRole("link", { name: "Use the admin account instead" }).click();
  await ownerPassword(page, c);
  await press(page, "Go back to the admin account only");
  await page.getByRole("dialog").getByRole("button", { name: "Go back to the admin account only" }).click();
  await expect(page.getByText("Only the admin account can sign in.")).toBeVisible();
  await press(page, "Turn it on again");
  await expect(page.getByText("On, comes first")).toBeVisible();
});

test("the admin account only goes on to the tools; AWS sign-in begun later goes on where it was left", async ({ page, request }) => {
  const c = await fresh(request);
  await page.goto(c.base + "/app/");
  await password(page, c);
  await page.getByText("With the admin account only").click();
  await press(page, "Next: the account Tidewater manages");
  await setupAccount(page);
  await title(page, "What do you want to set up?");
  await setupOver(page);
  await page.goto(c.base + "/app/settings/sign-in");
  await press(page, "See the choices");
  await page.getByRole("radio", { name: "With AWS" }).check();
  await page.getByRole("button", { name: /^Next: / }).click();
  await title(page, "Choose your AWS sign-in method");
  await page.getByRole("radio", { name: "It asks for a username" }).check();
  await press(page, "Next: your main AWS account");
  await page.getByRole("button", { name: /^It’s the same account: / }).click();
  await press(page, "Next: add Tidewater in AWS");
  await title(page, "Add Tidewater in AWS");
  await page.getByLabel("AWS’s file").setInputFiles(await aws(request));
  await press(page, "Next: name and email settings in AWS");
  await title(page, "Name and email settings in AWS");
  await page.goto(c.base + "/app/");
  await expect(menu(page).getByRole("link", { name: /^Home/ })).toBeVisible();   // the first setup is over: nobody is led back
  await page.goto(c.base + "/app/settings/sign-in");
  await press(page, "Carry on");
  await title(page, "Name and email settings in AWS");
});

test("a console set by its settings file is read only", async ({ page, request }) => {
  const c = await fresh(request, "settings");
  await page.goto(c.base + "/signin/local?next=/app/settings/sign-in&owner=1");
  await ownerPassword(page, c);
  await page.waitForURL(/\/app/);
  await setupOver(page, null);
  await page.goto(c.base + "/app/settings/sign-in");
  await expect(page.getByText("so it’s read-only here")).toBeVisible();
  await expect(page.getByText("Tidewater users")).toBeVisible();
  await expect(page.getByRole("button", { name: "See the choices" })).toHaveCount(0);
  await page.goto(c.base + "/app/sign-in/choose");
  await title(page, "Sign-in");
});

test("the authenticator app is turned on later, and the next sign-in asks for its digits", async ({ page, request }) => {
  const c = await fresh(request);
  await openPage(page, c);
  await page.getByRole("button", { name: "Turn it on" }).click();
  await page.getByText("Can’t scan it?").click();
  const key = await page.getByTestId("copy-box").locator("code").first().innerText();
  await page.getByLabel("The 6 digits your app shows").fill("000000");
  await page.getByRole("button", { name: "Turn it on" }).click();
  await expect(page.getByText("Those digits didn’t match.")).toBeVisible();
  await page.getByLabel("The 6 digits your app shows").fill(digits(key));
  await page.getByRole("button", { name: "Turn it on" }).click();
  await expect(page.getByText("Lost the phone?")).toBeVisible();
  await expect(page.getByText(key)).toHaveCount(0);
  await shot(page, "9-authenticator-on");
  await page.context().clearCookies();
  await page.goto(c.base + "/signin/start");
  await password(page, c);
  await page.getByLabel("The 6 digits your authenticator app shows").fill(digits(key, 1));   // each code works once
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(menu(page)).toBeVisible();
});

for (const [theme, width, locale] of [["light", 1280, "en-US"], ["dark", 1280, "en-US"], ["light", 390, "en-US"], ["light", 320, "en-US"], ["light", 390, "ar"]] as const) {
  test("every page has names, order and readable words, and fits (" + [theme, width, locale].join(", ") + ")", async ({ browser, request }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({ ignoreHTTPSErrors: true, locale, viewport: { width, height: 844 }, reducedMotion: "reduce" });
    const page = await context.newPage();
    await oneWindow(page);
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
    const c = await fresh(request);
    const bad: Record<string, string[]> = {};
    const look = async (name: string) => {
      const f = [...await check(page), ...await faults(page)];
      if (f.length) bad[name] = f;
      if (theme === "light" && locale === "en-US" && width !== 320) await shot(page, width + "-" + name);
    };
    const open = async (name: string, heading: string) => { await page.goto(c.base + "/app/sign-in/" + name); await title(page, heading); await look(name.replace("/", "")); };
    await page.goto(c.base + "/app/sign-in/choose");
    await password(page, c);
    await title(page, "How do you want to sign in from now on?");
    await expect(page.getByRole("radio").first()).toBeVisible();
    await look("choose");
    await page.getByRole("radio", { name: "With AWS" }).check();
    await press(page, "Next: the account Tidewater manages");
    await title(page, "Which AWS account should Tidewater manage?");
    await page.getByRole("radio", { name: "An account I already have" }).check();
    await page.getByLabel("Number of the Tidewater AWS account").fill("44445555666");
    await press(page, "Next: set up sign-in with AWS");
    await expect(page.getByText(/^An AWS account number has 12 digits\./)).toBeVisible();
    await look("account-refused");
    await setupAccount(page, "4444 5555 6666");
    await title(page, "Choose your AWS sign-in method");
    await open("new", "Create your AWS account");
    await open("how", "Choose your AWS sign-in method");
    await open("main", "Which AWS account has your AWS sign-in?");
    await open("turn-on", "Turn on IAM Identity Center");
    await open("user", "Add yourself as a user");
    await open("add", "Add Tidewater in AWS");
    await expect(page.getByRole("button", { name: "Next: name and email settings in AWS" })).toBeDisabled();
    await page.getByLabel("AWS’s file").setInputFiles(await aws(request));
    await press(page, "Next: name and email settings in AWS");
    await title(page, "Name and email settings in AWS");
    await expect(page.getByRole("button", { name: "Do this later. The admin account keeps working." })).toBeVisible();
    await look("maps");
    await open("group", "Make the group for admins");
    await page.getByLabel("Group ID of Tidewater admins").fill(GROUP);
    await press(page, "Next: add admin users");
    await title(page, "Add admin users");
    await look("assign");
    await open("test", "Test the sign-in");
    for (const [name, heading, shotName] of [["Sign in, no groups sent", "The test didn’t work", "test-no-groups"], ["Sign in as Robin", "Turn on AWS sign-in?", "admins"]] as const) {
      await page.getByRole("button", { name: /^(Test the sign-in|Try again)$/ }).click();
      await press(page, name);
      await title(page, heading);
      await look(shotName);
    }
    await press(page, "Turn on AWS sign-in");
    await expect(page).not.toHaveURL(/sign-in\/admins/);
    await setupOver(page, null);
    await page.goto(c.base + "/app/settings/sign-in");
    await expect(page.getByText("On, comes first")).toBeVisible();
    await look("settings");
    await press(page, "Go back to the admin account only");
    await expect(page.getByRole("dialog")).toBeVisible();
    await look("settings-ask");
    await page.getByRole("dialog").getByRole("button", { name: "Go back to the admin account only" }).click();
    await expect(page.getByText("Only the admin account can sign in.")).toBeVisible();
    await expect(page.getByText("AWS sign-in is off. The admin account works.")).toHaveCount(0, { timeout: 10_000 });
    await look("settings-off");
    await press(page, "Turn it on again");
    await expect(page.getByText("On, comes first")).toBeVisible();
    await page.context().clearCookies();
    await page.goto(c.base + "/signin/local");
    await look("signin");
    await page.getByRole("link", { name: "Use the admin account instead" }).click();
    await look("signin-password");
    await press(page, "Sign in with AWS");
    await page.waitForURL(/\/start\?/);   // Back while the page is still on its way there fails now and then
    await page.goBack();
    await page.goto(c.base + "/signin/local");
    await expect(page.getByRole("alert")).toBeVisible();
    await look("down");
    await ownerPassword(page, c);
    await page.goto(c.base + "/app/settings/sign-in");
    await press(page, "Turn it on");
    await expect(page.getByLabel("The 6 digits your app shows")).toBeVisible();
    const f = [...await check(page), ...await faults(page)];   // no picture: the key is on the screen
    if (f.length) bad["key"] = f;
    await context.close();
    expect(bad).toEqual({});
  });
}

for (const width of [1280, 390]) test(`a test that failed says why, in six ways, at ${width}`, async ({ page, request, browser }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width, height: 844 });
  const c = await fresh(request);
  await page.goto(c.base + "/app/");
  await password(page, c);
  await title(page, "How do you want to sign in from now on?");
  await page.getByRole("radio", { name: "With AWS" }).check();
  await press(page, "Next: the account Tidewater manages");
  await title(page, "Which AWS account should Tidewater manage?");
  await giveAccount(page);
  await page.goto(c.base + "/app/sign-in/add");
  await page.getByLabel("AWS’s file").setInputFiles(await aws(request));
  await press(page, "Next: name and email settings in AWS");
  await page.goto(c.base + "/app/sign-in/test");
  await press(page, "Test the sign-in");
  for (const [name, box, shotName] of [["Sign in, wrong application", "AWS has the wrong address for Tidewater", "address"],
    ["Sign in, email as the user ID", "AWS didn’t send your user ID", "subject"], ["Sign in, no groups sent", "AWS didn’t send your groups", "groups"],
    ["Sign in, too late", "The test wasn’t finished in time, or not in this browser", "time"], ["Sign in, no success", "Tidewater couldn’t read AWS’s answer", "other"],
    ["Sign in, another application’s file", "AWS’s answer doesn’t match the file you gave Tidewater", "file"]] as const) {
    await press(page, name);
    await title(page, "The test didn’t work");
    await expect(page.getByRole("alert")).toContainText(box);
    expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe("/app/sign-in/test-failed");
    if (shotName === "address") await expect(page.getByText(c.base + "/signin/saml/acs", { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await check(page), shotName).toEqual([]);
    await shot(page, `failed-${shotName}-${width}`);
    if (shotName !== "file") await press(page, "Try again");
  }
  await press(page, "Next: give Tidewater AWS’s file");
  await title(page, "Add Tidewater in AWS");

  // The answer ends in a browser that did not ask: the console's own page, and the way back in.
  await page.goto(c.base + "/app/sign-in/test");
  await press(page, "Test the sign-in");
  await expect(page.getByRole("heading", { name: "Stand-in for AWS" })).toBeVisible();
  const other = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 844 } });
  const there = await other.newPage();
  await there.goto(page.url());
  await press(there, "Sign in as Robin");
  await title(there, "The test didn’t work");
  await expect(there.getByRole("alert")).toContainText("The test wasn’t finished in time, or not in this browser");
  expect(await there.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await shot(there, `failed-other-browser-${width}`);
  await there.goto(c.base + "/app/sign-in/test-failed");
  await expect(there.getByLabel("Password")).toBeVisible();   // signed out: the sign-in page, and not a word of the test
  await expect(there.getByText("The test didn’t work")).toHaveCount(0);
  await other.close();
});

test("tested again from Settings, no groups and another group both fail, and lead back to Settings", async ({ page, request }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 844 });
  const c = await (await request.post(STAND_IN + "/control/people")).json() as { base: string; owner: string };   // AWS sign-in is on; Robin is not in its group
  await page.context().addCookies([{ name: "tw_console", value: c.owner, url: c.base }]);
  await page.goto(c.base + "/app/settings/sign-in");
  await setupOver(page, null);
  await page.goto(c.base + "/app/settings/sign-in");
  await press(page, "Test it again");
  await press(page, "Sign in, no groups sent");
  await title(page, "The test didn’t work");
  await expect(page.getByRole("alert")).toContainText("AWS didn’t send your groups");
  await expect(page.getByText(/^Step \d+ of/)).toHaveCount(0);
  await shot(page, "again-groups-1280");
  await press(page, "Try again");
  await press(page, "Sign in, no success");
  await title(page, "The test didn’t work");
  await page.setViewportSize({ width: 1280, height: 844 });
  await press(page, "Back to Settings");
  await expect(page.getByText("Didn’t work, just now")).toBeVisible();
  await press(page, "Test it again");
  await press(page, "Sign in as Robin");
  await title(page, "The test didn’t work");
  await expect(page.getByRole("alert")).toContainText("You’re not in the group for admins");
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect(await check(page)).toEqual([]);
    await shot(page, `again-other-group-${width}`);
  }
  await press(page, "Back to Settings");
  await expect(page.getByText("Didn’t work, just now")).toBeVisible();
});

test("an answer that comes after the console was restarted has a page, not raw text", async ({ page, request }) => {
  await page.setViewportSize({ width: 1280, height: 844 });
  const c = await fresh(request);
  await page.goto(c.base + "/app/");
  await password(page, c);
  await title(page, "How do you want to sign in from now on?");
  await page.getByRole("radio", { name: "With AWS" }).check();
  await press(page, "Next: the account Tidewater manages");
  await title(page, "Which AWS account should Tidewater manage?");
  await giveAccount(page);
  await page.goto(c.base + "/app/sign-in/add");
  await page.getByLabel("AWS’s file").setInputFiles(await aws(request));
  await press(page, "Next: name and email settings in AWS");
  await title(page, "Name and email settings in AWS");
  await page.goto(c.base + "/app/sign-in/test");
  await press(page, "Test the sign-in");
  await expect(page.getByRole("heading", { name: "Stand-in for AWS" })).toBeVisible();
  await request.post(STAND_IN + "/control/restarted?base=" + encodeURIComponent(c.base));
  await press(page, "Sign in as Robin");
  await title(page, "The test didn’t work");
  await expect(page.getByRole("alert")).toContainText("The test wasn’t finished in time, or not in this browser");
  await shot(page, "restarted-1280");
});
