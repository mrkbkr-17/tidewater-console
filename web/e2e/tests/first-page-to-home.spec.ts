import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// The whole first setup on a live console, from the link the install shows to Home, two ways: with the admin account only, and with AWS
// sign-in. Each page is looked at by its title and pressed on.
// The install helper, the tool, AWS and its sign-in are stand-ins (signin_consoles.py, page_tool.py). It writes down every page. WALK_TOOLS: the tools, "ec2"
// unless said. Pictures go to E2E_SHOTS.

test.use({ ignoreHTTPSErrors: true, colorScheme: "light" });
const STAND_IN = process.env.E2E_SIGNIN || "", shots = process.env.E2E_SHOTS || "";
const IDS = (process.env.WALK_TOOLS || "ec2").split(" ");
const ALL = [["s3", "Amazon S3"], ["ec2", "Amazon EC2"], ["redshift", "Amazon Redshift"], ["ledger", "Ledger"]] as const;

const ACCOUNT = "444455556666", ADMINS = "0a1b2c3d-1111-2222-3333-abcdefabcdef", ADMIN = "Sign in as an admin";
const WAYS = { admin: "the admin account only", aws: "with AWS" } as const;

for (const way of Object.keys(WAYS) as (keyof typeof WAYS)[]) for (const width of [1280, 390]) test("first page to Home, " + WAYS[way] + ", " + width, async ({ page, request, context }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width, height: 844 });
  const c = await (await request.post(STAND_IN + "/control/console?kind=tools")).json() as { base: string; password: string; code: string };
  const states: Record<string, string> = {};
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/api/v1/setup/tool-install", async (r) => {
    if (r.request().method() === "POST") for (const id of (r.request().postDataJSON() as { tools: string[] }).tools) states[id] ??= "waiting";
    await r.fulfill({ status: r.request().method() === "POST" ? 202 : 200, json: { here: true, running: Object.values(states).some((s) => s !== "installed"), tools: ALL.map(([id, name]) => ({ id, name, package: "tidewater-" + id, line: id === "ledger" ? "See what AWS costs you, and get an email before it goes over your limit" : "", state: states[id] ?? "available" })) } });
  });
  await context.route(/^https:\/\/[^/]*(amazon\.com|awsapps\.com)\//, (r) => r.fulfill({ contentType: "text/html", body: "<title>AWS</title><h1>Stand-in for AWS</h1>" }));
  const press = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).first().click({ timeout: 10_000 });
  const h1 = async () => { const one = page.getByRole("heading", { level: 1 }); return (await one.count()) ? one.first().innerText() : "(" + (await page.locator("main").first().innerText()).replace(/\n+/g, " · ").slice(-300) + ")"; };
  await page.goto(c.base + "/start#" + c.code);
  let last = "", same = 0;
  const aws = way !== "admin", seen: string[] = [];
  for (let n = 1; n < 45; n++) {
    await page.waitForTimeout(1200);
    const t = await h1(), main = await page.locator("main").first().innerText();
    const at = new URL(page.url());
    if (t === last) same++; else same = 0;
    if (t !== last) seen.push(t);
    last = t;
    console.log(String(n).padStart(2, "0"), at.pathname + at.search + at.hash.replace(c.code, "CODE"), "|", t, "|", (await page.getByRole("button").allInnerTexts()).join(" / ").slice(0, 260));
    const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    if (over > 0) console.log("   WIDER THAN THE PAGE by", over);
    if (shots) await page.screenshot({ path: `${shots}/${way}-${width}-${String(n).padStart(2, "0")}.png`, fullPage: true });
    if (same > 4) throw new Error("stuck at " + t + "\n" + main);
    if (at.pathname.replace(/\/$/, "") === "/app" && n > 3) {
      console.log("HOME\n" + main.slice(0, 1800));
      expect(errors).toEqual([]);
      expect(seen.includes("Turn on AWS sign-in?")).toBe(aws);
      return;
    }
    if (t !== "Turn on AWS sign-in?" && await page.getByRole("button", { name: "Test again" }).count()) { await press("Test again"); continue; }
    if (t.startsWith("(")) continue;
    if (t === "Create the admin account") { await page.getByLabel("Password", { exact: true }).fill(c.password); await page.getByLabel("Password again").fill(c.password); await press(/^Next/); }
    else if (t === "Which AWS account should Tidewater manage?") { await page.getByRole("radio", { name: /^An account I already have/ }).check(); await page.getByLabel("Number of the Tidewater AWS account").fill(ACCOUNT); await press(/^Next/); }
    else if (t === "What do you want to set up?") {
      if (n < 4) console.log(main.slice(0, 1200));
      for (const id of IDS) {
        await page.getByRole("checkbox", { name: ALL.find((a) => a[0] === id)![1] }).check();
        if (id === "ledger") await page.getByRole("checkbox", { name: /^See your costs/ }).check();
      }
      if (shots) await page.screenshot({ path: `${shots}/${way}-${width}-${String(n).padStart(2, "0")}b.png`, fullPage: true });
      await press(/^Next/);
    }
    else if (t === "How do you want to sign in from now on?") { await page.getByRole("radio", { name: aws ? "With AWS" : /admin account/ }).check(); await press(/^Next/); }
    else if (t === "Check your choices") { console.log(main.slice(0, 1800)); await press("Confirm and set up"); }
    else if (/needs your OK again$/.test(t)) await press(/^Confirm for/);
    else if (/^Let Tidewater manage /.test(t)) {
      const wait = Object.keys(states).filter((id) => states[id] !== "installed");
      const dl = page.locator("button:enabled").filter({ hasText: /^Download the setup file/ });   // with one setup file it shows before it can be pressed
      if (!(await dl.count())) {
        console.log("   card:", main.slice(0, 500).replace(/\n+/g, " · "));
        const id = wait[0];
        if (id) { await request.post(STAND_IN + "/control/plug?tool=" + id + "&base=" + encodeURIComponent(c.base)); states[id] = "installed"; await expect(dl.or(page.getByRole("heading", { name: /again$|^Check your choices$/ })).first()).toBeVisible({ timeout: 45_000 }); }
        continue;
      }
      console.log("   steps:", main.slice(0, 700).replace(/\n+/g, " · "));
      const [file] = await Promise.all([page.waitForEvent("download"), dl.first().click()]);
      const link = (JSON.parse(readFileSync((await file.path())!, "utf8")) as { back: string }).back;
      const aws = await context.newPage();
      await aws.goto(link).catch(() => undefined);
      await expect.poll(h1, { timeout: 20_000 }).not.toBe(t);
      if (!aws.isClosed()) await aws.close();
    }
    else if (t === "Is this the AWS account you want to use?") { const again = page.getByRole("button", { name: "Test again" }); if (await again.count()) await again.click(); else await press("Yes, test the connection"); }
    else if (/^Next tool/.test(t)) {
      for (const id of Object.keys(states).filter((x) => states[x] !== "installed").slice(0, 1)) { await request.post(STAND_IN + "/control/plug?tool=" + id + "&base=" + encodeURIComponent(c.base)); states[id] = "installed"; }
      await press(/^Next/);
    }
    else if (t === "Choose your AWS sign-in method") { await page.getByRole("radio", { name: /^It asks for a username/ }).check(); await press(/^Next/); }
    else if (t === "Which AWS account has your AWS sign-in?") { await page.getByLabel("Number of the main AWS account").fill(ACCOUNT); await press(/^Next/); }
    else if (t === "Add Tidewater in AWS" || await page.locator("input[type=file]").count()) {
      await page.locator("input[type=file]").setInputFiles({ name: "aws.xml", mimeType: "application/xml", buffer: Buffer.from(await (await request.get(STAND_IN + "/metadata.xml")).text()) });
      await expect(page.getByText("AWS’s file is in").first()).toBeVisible();
      await press(/^Next/);
    }
    else if (t === "Make the group for admins") { await page.getByLabel("Group ID of Tidewater admins").fill(ADMINS); await press(/^Next/); }
    else if (t === "Test the sign-in") {
      const [aws] = await Promise.all([context.waitForEvent("page"), press("Test the sign-in")]);
      await aws.getByRole("button", { name: ADMIN, exact: true }).click();
      await expect.poll(h1, { timeout: 20_000 }).not.toBe(t);
    }
    else if (t === "Turn on AWS sign-in?") { console.log(main.slice(0, 1500)); await press("Turn on AWS sign-in"); }
    else if (/ready$/.test(t)) { console.log("LAST PAGE\n" + main.slice(0, 1500)); await press(/^(Open Tidewater|Next)/); await page.waitForTimeout(1500); const robin = page.getByRole("button", { name: ADMIN, exact: true }); if (await robin.count()) { console.log("   AWS's sign-in page (stand-in)"); await robin.click(); await page.waitForURL(/\/app/); } }
    else await press(/^Next/);
  }
  throw new Error("never came Home");
});
