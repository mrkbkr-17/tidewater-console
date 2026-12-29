import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { check } from "./a11y";
import { menu, setupAccount } from "./kit";

// The first setup from the setup code to the tools, on a live console against a stand-in for AWS (signin_consoles.py), wide and on a phone:
// an own AWS account, AWS's sign-in in place, and put off. Then this build over a folder an earlier one left: only when
// E2E_OLD_BUILD names a copy of that build's source. Screenshots go to E2E_SHOTS when it is set.

test.use({ ignoreHTTPSErrors: true });
const STAND_IN = process.env.E2E_SIGNIN || "";
const shots = process.env.E2E_SHOTS || "";
const LONG = "1234567890-0b5c3a52-7f3e-4c1d-8a55-1d2f3a4b5c6d";   // as signin_consoles.py has it
interface Console { base: string; name: string; password: string; code: string }

const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const aws = async (request: APIRequestContext, account = "") => ({ name: "aws.xml", mimeType: "text/xml", buffer: await (await request.get(STAND_IN + "/metadata.xml?account=" + account)).body() });

function walker(page: Page, width: number, way: string) {
  let n = 0;
  /** A page of the path: its title, its place among the others, no menu, nothing past the edge, names and order in place. */
  return async (title: string, place: string | null = null) => {
    await expect(page.getByRole("heading", { name: title, level: 1 })).toBeVisible();
    await expect(page.getByText(place ? new RegExp("^" + place + " · ") : /^Step \d+ of \d+ · /)).toBeVisible();
    await expect(page.getByRole("banner")).toHaveCount(1);
    await expect(menu(page)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), title).toBeLessThanOrEqual(0);
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)));   // a button's colours change over
    expect(await check(page), title).toEqual([]);
    if (shots) await page.screenshot({ path: `${shots}/walk-${width}-${way}-${String(++n).padStart(2, "0")}.png`, fullPage: true });
  };
}

type At = ReturnType<typeof walker>;
/** "With AWS", the account Tidewater manages, and on to the first page of the sign-in. */
async function withAws(page: Page, at: At) {
  await page.getByRole("radio", { name: "With AWS" }).check();   // not picked by itself
  await press(page, "Next: the account Tidewater manages");
  await at("Which AWS account should Tidewater manage?", "Step 5 of 17");
  await setupAccount(page);
  await at("Choose your AWS sign-in method", "Step 6 of 17");
}
/** From AWS's file to AWS sign-in turned on; n: the step of "Add Tidewater in AWS". */
async function theRest(page: Page, request: APIRequestContext, at: At, n: number, of: number) {
  const step = (more: number) => `Step ${n + more} of ${of}`;
  await page.getByLabel("AWS’s file").setInputFiles(await aws(request));
  await press(page, "Next: name and email settings in AWS");
  await at("Name and email settings in AWS", step(1));
  await press(page, "Next: make the group for admins");
  await at("Make the group for admins", step(2));
  await page.getByLabel("Group ID of Tidewater admins").fill(LONG);
  await press(page, "Next: add admin users");
  await at("Add admin users", step(3));
  await press(page, "Next: test the sign-in");
  await at("Test the sign-in", step(4));
  const [robin] = await Promise.all([page.waitForEvent("popup"), press(page, "Test the sign-in")]);
  await press(robin, "Sign in as Robin");
  await at("Turn on AWS sign-in?", step(5));
  await expect(page.getByText(/AWS signed you in as Robin Hale/)).toBeVisible();
  await press(page, "Turn on AWS sign-in");
  await at("What do you want to set up?", step(6));
}

async function admin(page: Page, request: APIRequestContext): Promise<Console> {
  const c = await (await request.post(STAND_IN + "/control/console?kind=setup")).json() as Console;
  await page.goto(c.base + "/start#" + c.code);
  await expect(page.getByText("It came with your link.")).toBeVisible();
  await expect(page.getByLabel("Admin name")).toHaveValue("admin");
  await page.getByLabel("Password", { exact: true }).fill(c.password);
  await page.getByLabel("Password again").fill(c.password);
  await press(page, "Next: choose how to sign in");
  return { ...c, name: "admin" };
}

async function signIn(page: Page, c: Console) {
  await page.goto(c.base + "/signin/local?owner=1");
  await page.getByLabel("Admin name").or(page.getByLabel("Name")).first().fill(c.name);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: /^Sign in( as admin)?$/ }).click();
  await page.waitForURL(/\/app/);
}

for (const width of [1100, 375]) {
  test.describe("the first setup (" + width + ")", () => {
    test.use({ viewport: { width, height: 844 } });
    test.setTimeout(120_000);

    test("an own AWS account: every page in its place, the help, the test, and on", async ({ page, request }) => {
      const at = walker(page, width, "own");
      await admin(page, request);
      await at("How do you want to sign in from now on?", "Step 4 of 9");
      await withAws(page, at);
      await page.getByRole("radio", { name: "It asks for an email address" }).check();
      await press(page, "Next: your main AWS account");
      await at("Which AWS account has your AWS sign-in?", "Step 7 of 19");
      await page.getByRole("button", { name: /^It’s the same account: / }).click();
      await press(page, "Next: turn on IAM Identity Center");
      await at("Turn on IAM Identity Center", "Step 8 of 19");
      await expect(page.getByText("4444 5555 6666").first()).toBeVisible();
      await press(page, "Show me how");
      await expect(page.getByRole("dialog").getByText("What you should see")).toBeVisible();
      if (shots) await page.screenshot({ path: `${shots}/walk-${width}-help.png` });
      await page.keyboard.press("Escape");
      await press(page, "Ask an AI assistant");
      await expect(page.getByRole("dialog").getByRole("button", { name: "Copy prompt" })).toBeVisible();
      expect(await page.getByRole("dialog").innerText()).not.toContain("4444");   // nothing of the person's in the prompt
      if (shots) await page.screenshot({ path: `${shots}/walk-${width}-star.png` });
      await page.keyboard.press("Escape");
      await page.reload();
      await at("Turn on IAM Identity Center", "Step 8 of 19");
      await press(page, "Next: add yourself as a user");
      await at("Add yourself as a user", "Step 9 of 19");
      await press(page, "Next: add Tidewater in AWS");
      await at("Add Tidewater in AWS", "Step 10 of 19");
      await Promise.all([page.waitForEvent("download"), press(page, "Download Tidewater’s file")]);
      await theRest(page, request, at, 10, 19);
      if (shots) await page.screenshot({ path: `${shots}/walk-${width}-on.png` });
    });

    test("AWS's sign-in in place: two pages fewer, and no other page opens before the end", async ({ page, request }) => {
      const at = walker(page, width, "have");
      const c = await admin(page, request);
      await withAws(page, at);
      await page.getByRole("radio", { name: "It asks for a username" }).check();
      await press(page, "Next: your main AWS account");
      await at("Which AWS account has your AWS sign-in?", "Step 7 of 17");
      await page.getByLabel("Number of the main AWS account").fill("111122223333");
      await press(page, "Next: add Tidewater in AWS");
      await at("Add Tidewater in AWS", "Step 8 of 17");
      for (const other of ["/app/", "/app/settings/people", "/app/first-run"]) {
        await page.goto(c.base + other);
        await at("Add Tidewater in AWS", "Step 8 of 17");
      }
      await theRest(page, request, at, 8, 17);
    });

    test("put off: the admin account goes on to the tools, and nobody is led back", async ({ page, request }) => {
      const at = walker(page, width, "skip");
      const c = await admin(page, request);
      await withAws(page, at);
      await press(page, "Do this later. The admin account keeps working.");
      await at("What do you want to set up?");
      await page.getByRole("checkbox", { name: "Just the Tidewater console" }).check();
      await press(page, "Next: check your choices");
      await at("Check your choices");
      await press(page, "Confirm and set up");
      await at("Tidewater is ready");
      await press(page, "Open Tidewater");
      await expect(page.getByRole("heading", { name: /^Welcome/, level: 1 })).toBeVisible();
      await page.goto(c.base + "/app/settings/tags");
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      expect(new URL(page.url()).pathname).toBe("/app/settings/tags");
    });

    for (const was of ["new", "password", "half", "on"]) {
      test("this build over an earlier one's folder: " + was, async ({ page, request }) => {
        test.skip(!process.env.E2E_OLD_BUILD, "no earlier build given (E2E_OLD_BUILD)");
        const at = walker(page, width, "update-" + was);
        const c = await (await request.post(STAND_IN + "/control/updated?was=" + was)).json() as Console;
        // Where that build's pages kept the place: the fourth of its five steps in AWS.
        if (was === "half") await page.addInitScript(() => { if (!localStorage.getItem("tw_sign_in_place")) localStorage.setItem("tw_sign_in_place", JSON.stringify({ fits: "have", page: "app", step: 4 })); });
        await signIn(page, c);
        await page.goto(c.base + "/app/");
        if (was === "new") await at("How do you want to sign in from now on?", "Step 4 of 9");
        else {
          // The account has no answer in that folder, so the first setup goes on there; what was chosen or set up for the sign-in is kept.
          await expect(page.getByRole("heading", { name: "Which AWS account should Tidewater manage?", level: 1 })).toBeVisible();
          await setupAccount(page);
        }
        if (was === "half") {
          await page.goto(c.base + "/app/sign-in/maps");
          await expect(page.getByRole("heading", { name: "Name and email settings in AWS", level: 1 })).toBeVisible();
        } else if (was !== "new") {
          await page.goto(c.base + "/app/settings/sign-in");
          await expect(page.getByRole("heading", { name: "Sign-in", level: 1 })).toBeVisible();
          if (was === "on") {
            await expect(page.getByText("On, comes first")).toBeVisible();
            await page.context().clearCookies();
            await page.goto(c.base + "/signin/start");
            await press(page, "Sign in with AWS");
            await press(page, "Sign in as Robin");
            await expect(page).toHaveURL(/\/app\/?$/);
            await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
          } else await expect(page.getByText("Only the admin account can sign in.")).toBeVisible();
        }
        if (shots) await page.screenshot({ path: `${shots}/walk-${width}-update-${was}.png` });
      });
    }
  });
}
