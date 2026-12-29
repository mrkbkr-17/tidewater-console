import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { setupOver } from "./kit";

// A tool's own page from "not installed" to "on", added after the first setup, on a live console with no owner yet (signin_consoles.py) and a made-up EC2 tool
// (page_tool.py). AWS's own page is never opened: its address is answered here. Screenshots go to E2E_SHOTS when it is set.

test.use({ ignoreHTTPSErrors: true });
const STAND_IN = process.env.E2E_SIGNIN || "";
const shots = process.env.E2E_SHOTS || "";
const wide = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

for (const [width, scheme] of [[1280, "light"], [390, "dark"]] as const) {
  test("a tool from not installed to on (" + width + ")", async ({ page, request, context }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: scheme });
    const held: string[] = [];
    page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) held.push(m.text()); });
    const shot = async (n: number, name: string) => {
      expect(await wide(page), name + " fits").toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: shots + "/tool-" + String(n).padStart(2, "0") + "-" + name + "-" + width + ".png", fullPage: true });
    };
    const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
    const title = (name: string) => expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    const c = await (await request.post(STAND_IN + "/control/console?kind=tools")).json() as { base: string; name: string; password: string; code: string };

    await page.goto(c.base + "/signin/setup");
    await title("Create the admin account");
    await shot(1, "code");
    await page.getByLabel("Setup code").fill(c.code);
    await expect(page.getByLabel("Admin name")).toHaveValue("admin");
    await shot(2, "sign-in");
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByLabel("Password again").fill(c.password);
    await press("Next: choose how to sign in");
    await title("How do you want to sign in from now on?");
    await setupOver(page);   // only the console, no tool: the first setup's own pages have their walk in setup-walk.spec.ts
    await page.goto(c.base + "/app/");

    await expect(page.getByRole("heading", { name: /^Welcome/, level: 1 })).toBeVisible();
    await shot(3, "home");
    await page.getByRole("link", { name: "Open the page of Amazon EC2" }).click();
    await expect(page.getByText("sudo apt install tidewater-ec2")).toBeVisible();
    await shot(4, "not-installed");

    await request.post(STAND_IN + "/control/plug?base=" + encodeURIComponent(c.base));
    await expect(page.getByRole("button", { name: "Set up Amazon EC2" })).toBeVisible({ timeout: 40_000 });   // by itself
    if (width === 1280) expect(await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^(S3|EC2|Redshift|Ledger)/ }).allInnerTexts().then((a) => a.map((x) => x.split(/\s/)[0]))).toEqual(["EC2"]);   // only what is installed
    await shot(5, "off");
    await press("Set up Amazon EC2");
    await title("What may Tidewater do with Amazon EC2?");
    await shot(6, "level");
    await press("Next: check your choice");
    await title("Check your choice");
    await shot(7, "check");
    await press("Confirm and set up");
    await title("Let Tidewater manage Amazon EC2");
    await shot(8, "at-aws");
    const [download] = await Promise.all([page.waitForEvent("download"), press("Download the setup file")]);
    expect(download.suggestedFilename()).toBe("tidewater-ec2-setup.json");
    const back = (JSON.parse(readFileSync((await download.path())!, "utf8")) as { back: string }).back;
    await shot(9, "downloaded");
    await context.route(/^https:\/\/[^/]*amazon\.com\//, (r) => r.fulfill({ contentType: "text/html", body: "<title>AWS, not opened</title>" }));
    const [aws] = await Promise.all([context.waitForEvent("page"), page.getByRole("main").getByText("Open CloudFormation in AWS", { exact: true }).first().click()]);
    await aws.waitForURL(/^https:\/\/us-east-1\.console\.aws\.amazon\.com\//);
    await aws.close();

    await page.getByRole("button", { name: "Finish later" }).click();
    await page.goto(c.base + "/app/tools/ec2");
    await expect(page.getByText(/^Not set up yet\. You stopped at/)).toBeVisible();
    await shot(10, "half-way");

    await page.goto(back);   // the link on AWS still works
    await expect(page.getByText("AWS did not let Tidewater in yet.")).toBeVisible();
    await shot(11, "aws-said-no");
    await press("Test again");
    await title("Amazon EC2 is on");
    await shot(12, "is-on");
    await page.goto(c.base + "/app/settings/tools/ec2");
    await expect(page.getByText("What Tidewater may do here")).toBeVisible();
    await shot(15, "on");
    await press("Change what it may do");
    await expect(page.getByText("Change what Tidewater may do")).toBeVisible();
    await shot(16, "change");
    await press("Leave it as it is");
    await expect(page.getByText("What Tidewater may do here")).toBeVisible();
    await page.goto(c.base + "/app/");
    await expect(page.getByRole("link", { name: "Open the page of Amazon S3" })).toBeVisible();
    await shot(17, "home-later");
    expect(held).toEqual([]);
  });
}

for (const [width, scheme] of [[1280, "light"], [390, "dark"]] as const) {
  test("Ledger, a tool with one level, from not installed to on (" + width + ")", async ({ page, request }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 844 });
    await page.emulateMedia({ colorScheme: scheme });
    const shot = async (name: string) => {
      expect(await wide(page), name + " fits").toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: shots + "/costs-" + name + "-" + width + ".png", fullPage: true });
    };
    const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
    const title = (name: string) => expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    const c = await (await request.post(STAND_IN + "/control/console?kind=tools")).json() as { base: string; name: string; password: string; code: string };
    await page.goto(c.base + "/signin/setup");
    await page.getByLabel("Setup code").fill(c.code);
    await page.getByLabel("Password", { exact: true }).fill(c.password);
    await page.getByLabel("Password again").fill(c.password);
    await press("Next: choose how to sign in");
    await title("How do you want to sign in from now on?");
    await setupOver(page);   // only the console, no tool: the first setup's own pages have their walk in setup-walk.spec.ts
    await page.goto(c.base + "/app/");
    await expect(page.getByRole("heading", { name: /^Welcome/, level: 1 })).toBeVisible();
    await shot("1-home");
    await page.getByRole("link", { name: "Open the page of Ledger" }).click();
    await expect(page.getByText("sudo apt install tidewater-ledger")).toBeVisible();
    await shot("2-not-installed");
    await request.post(STAND_IN + "/control/plug?tool=ledger&base=" + encodeURIComponent(c.base));
    await expect(page.getByRole("button", { name: "Set up Ledger" })).toBeVisible({ timeout: 40_000 });
    await shot("3-off");
    await press("Set up Ledger");
    await title("What may Tidewater do with Ledger?");
    await expect(page.getByRole("radio")).toHaveCount(1);   // one level, picked already
    await expect(page.getByRole("radio", { name: "Read only" })).toBeChecked();
    await page.getByText("What does AWS itself allow?").first().click();   // the exact rules, in the tool's own words
    await expect(page.getByText(/compute-optimizer:GetIdleRecommendations/).first()).toBeVisible();
    await shot("4-level");
    await press("Next: check your choice");
    await title("Check your choice");
    await press("Confirm and set up");
    await title("Let Tidewater manage Ledger");
    const [download] = await Promise.all([page.waitForEvent("download"), press("Download the setup file")]);
    expect(download.suggestedFilename()).toBe("tidewater-ledger-setup.json");
    await page.goto((JSON.parse(readFileSync((await download.path())!, "utf8")) as { back: string }).back);
    await title("Ledger is on");
    await shot("6-on");
    await page.goto(c.base + "/app/settings/tools/ledger");
    await expect(page.getByText("What Tidewater may do here")).toBeVisible();
    await expect(page.getByRole("button", { name: "Change what it may do" })).toHaveCount(0);
    await shot("7-on");
  });
}
