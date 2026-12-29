import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";
import { giveAccount } from "./kit";

// The AWS group for admins on a live console against a stand-in for AWS (signin_consoles.py): the setup's pages, a Group ID that is missing
// or wrong, and who gets in after it.

test.use({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 }, colorScheme: "light" });
test.setTimeout(120_000);
const STAND_IN = process.env.E2E_SIGNIN || "", shots = process.env.E2E_SHOTS || "";
const ADMINS = "0a1b2c3d-1111-2222-3333-abcdefabcdef";
interface Console { base: string; name: string; password: string }

const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true }).click();
const title = (page: Page, name: string | RegExp) => expect(page.getByRole("heading", { name, level: 1 })).toBeVisible({ timeout: 15_000 });
/** The page wide and as on a phone, where nothing may run past the edge. */
async function shot(page: Page, name: string) {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), name + " " + width).toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

/** A console whose admin account is signed in, with AWS's file saved, at "Name and email settings in AWS". */
async function begun(page: Page, request: APIRequestContext): Promise<Console> {
  const c = await (await request.post(STAND_IN + "/control/console?kind=owner")).json() as Console;
  await page.goto(c.base + "/signin/local");
  await page.getByLabel("Name").fill(c.name);
  await page.getByLabel("Password", { exact: true }).fill(c.password);
  await page.getByRole("button", { name: /^Sign in/ }).last().click();
  await page.waitForURL(/\/app/);
  const file = await (await request.get(STAND_IN + "/metadata.xml")).text();
  expect(await page.evaluate(async (body) => (await fetch("/api/v1/identity-center/file", { method: "POST", body })).status, file)).toBe(200);
  await page.evaluate(async () => {   // the choices before these pages have their own walks
    const send = (method: string, url: string, body: unknown) => fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const at = "/api/v1/setup/choices";
    await send("PATCH", at, { tools: [], signin: "aws" });
    await send("POST", at + "/confirm", { mark: (await (await fetch(at)).json()).mark });
  });
  await giveAccount(page);
  await page.goto(c.base + "/app/sign-in/maps");
  await title(page, "Name and email settings in AWS");
  return c;
}
/** The test sign-in, in AWS's own window; the first one goes on by itself. */
async function tested(page: Page, who: string) {
  const [aws] = await Promise.all([page.waitForEvent("popup"), press(page, "Test the sign-in")]);
  await press(aws, who);
  await title(page, "Turn on AWS sign-in?");
}
/** Somebody else's browser, at an address of the console, signed in at AWS as this one. */
async function comes(browser: Browser, base: string, who: string, at = "/app/") {
  const page = await (await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 }, colorScheme: "light" })).newPage();
  await page.goto(base + "/signin/external?next=" + encodeURIComponent(at));
  await press(page, who);
  return page;
}

/** The group for admins given and assigned, on to the test. */
async function adminsGroup(page: Page, id = ADMINS) {
  await press(page, "Next: make the group for admins");
  await title(page, "Make the group for admins");
  await page.getByLabel("Group ID of Tidewater admins").fill(id);
  await shot(page, "4-admins");
  await press(page, "Next: add admin users");
  await title(page, "Add admin users");
  await shot(page, "6-choose-who");
  await press(page, "Next: test the sign-in");
  await title(page, "Test the sign-in");
}

test("the pages for the group for admins, and who gets in after them", async ({ page, request, browser }) => {
  const c = await begun(page, request);
  await expect(page.getByText("${user:preferredUsername}")).toBeVisible();
  await shot(page, "3-what-to-send");
  await adminsGroup(page);
  await page.getByText("What if AWS shows an error?").click();
  await shot(page, "7-test");
  await tested(page, "Sign in as an admin");
  await expect(page.getByText("You’re in it. Admins open this console, with all its tools and settings.")).toBeVisible();
  await shot(page, "8-turn-on");
  await press(page, "Turn on AWS sign-in");
  await expect(page.getByRole("heading", { name: "Turn on AWS sign-in?" })).toHaveCount(0);
  await page.goto(c.base + "/app/settings/sign-in");
  await expect(page.getByText("People in the AWS group Tidewater admins")).toBeVisible();
  await shot(page, "settings-sign-in");

  const admin = await comes(browser, c.base, "Sign in as an admin and user", "/app/settings/sign-in");
  await title(admin, "Sign-in");
  const user = await comes(browser, c.base, "Sign in as a user");
  await title(user, "You can’t use Tidewater yet");
  await expect(user.getByText(/only for admins/)).toBeVisible();
  const nobody = await comes(browser, c.base, "Sign in, in neither group");
  await title(nobody, "You can’t use Tidewater yet");
  await expect(nobody.getByText("erin.walsh")).toBeVisible();
  await shot(nobody, "after-neither");
  // End user services isn't in this release: its address is one that isn't there.
  expect((await page.request.get(c.base + "/end-user-services")).status()).toBe(404);
});

test("a Group ID that is missing, or that AWS didn't send, is said", async ({ page, request }) => {
  await begun(page, request);
  await press(page, "Next: make the group for admins");
  await press(page, "Next: add admin users");
  await expect(page.getByText("Paste the Group ID from AWS’s page of the group.")).toBeVisible();
  await page.goto(page.url().replace(/sign-in\/.*/, "sign-in/maps"));
  await adminsGroup(page, "1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809");
  await tested(page, "Sign in as an admin");
  await expect(page.getByRole("alert")).toContainText("Tidewater admins isn’t in the list AWS sent.");
  await expect(page.getByRole("button", { name: "Change the Group ID" })).toBeVisible();
  await shot(page, "8-not-in-the-list");
});
