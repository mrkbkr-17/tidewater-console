import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { toSetupTools } from "./kit";

// One setup file and one stack in AWS for each tool, on a live console: S3, EC2 and Redshift one after the other in the first
// setup, with a reload in the middle and a test that AWS refuses once; then Ledger, added later; then EC2 disconnected, while the others stay connected.
// The tools, the install helper and AWS are stand-ins (signin_consoles.py, page_tool.py). Pictures go to E2E_SHOTS.

test.use({ ignoreHTTPSErrors: true, colorScheme: "light" });
const STAND_IN = process.env.E2E_SIGNIN || "", shots = process.env.E2E_SHOTS || "";
const NAMES = { s3: "Amazon S3", ec2: "Amazon EC2", redshift: "Amazon Redshift", ledger: "Ledger" } as const;
type Id = keyof typeof NAMES;
const MADE_UP = "a1111111-2222-3333-4444-55555555555a", S3_VALUE = `tidewater-connect:2:444455556666:us-east-1:${MADE_UP}:${MADE_UP}:tidewater-s3`;

for (const width of [1280, 390]) test("one stack for each tool " + width, async ({ page, request, context }) => {
  test.setTimeout(280_000);
  await page.setViewportSize({ width, height: 844 });
  const c = await (await request.post(STAND_IN + "/control/console?kind=tools")).json() as { base: string; password: string; code: string };
  const states: Record<string, string> = {}, errors: string[] = [], away: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/api/v1/setup/tool-install", async (r) => {
    if (r.request().method() === "POST") for (const id of (r.request().postDataJSON() as { tools: string[] }).tools) states[id] ??= "waiting";
    await r.fulfill({ status: r.request().method() === "POST" ? 202 : 200, json: { here: true, running: Object.values(states).some((s) => s !== "installed"),
      tools: Object.entries(NAMES).map(([id, name]) => ({ id, name, package: "tidewater-" + id, line: "", state: states[id] ?? "available" })) } });
  });
  await context.route(/^https:\/\/[^/]*(amazon\.com|awsapps\.com)\//, (r) => { away.push(r.request().url()); return r.fulfill({ contentType: "text/html", body: "<h1>Stand-in for AWS</h1>" }); });
  const main = page.locator("main").first();
  const press = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).first().click({ timeout: 15_000 });
  const title = (name: string | RegExp) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 20_000 });
  let n = 0;
  const look = async (name: string) => {
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name + " fits").toBeLessThanOrEqual(0);
    if (shots) await page.screenshot({ path: `${shots}/${width}-${String(++n).padStart(2, "0")}-${name}.png`, fullPage: true });
  };
  const plug = async (id: Id) => { await request.post(`${STAND_IN}/control/plug?tool=${id}&base=${encodeURIComponent(c.base)}`); states[id] = "installed"; };
  /** The made-up tool's own words differ from the console's, so its OK may be asked for once more when it arrives. */
  const atAws = async (id: Id) => {
    const at = `Let Tidewater manage ${NAMES[id]}`, file = page.getByRole("button", { name: /^Download the setup file/ });
    const other = page.getByRole("heading", { level: 1, name: new RegExp(`^${NAMES[id]} needs your OK again$|^Check your choices$`) });
    await expect(file.or(other).first()).toBeVisible({ timeout: 45_000 });
    if (await other.count()) await press(/^Confirm (for|and set up)/);
    await title(at);
    await expect(file).toBeEnabled({ timeout: 45_000 });
  };
  /** Downloads this tool's file; the link AWS makes of it. */
  const get = async (id: Id) => {
    const [file] = await Promise.all([page.waitForEvent("download"), press(/^Download the setup file/)]);
    const text = readFileSync((await file.path())!, "utf8");
    if (id !== "s3") { expect(file.suggestedFilename()).toBe(`tidewater-${id}-setup.json`); return (JSON.parse(text) as { back: string }).back; }
    const is = (what: string) => JSON.parse(new RegExp(what + ":\\n    Type: String\\n    Default: (.*)").exec(text)![1]) as string;
    return `${is("TidewaterAddress")}/setup/aws?key=${is("ReturnKey")}&from=${encodeURIComponent(S3_VALUE)}`;
  };
  const back = async (link: string) => { const aws = await context.newPage(); await aws.goto(link).catch(() => undefined); return aws; };

  await toSetupTools(page, c);
  for (const id of ["s3", "ec2", "redshift"] as const) await page.getByRole("checkbox", { name: NAMES[id] }).check();
  await press("Next: check your choices");
  await title("Check your choices");
  await expect(main).toContainText("On AWS, you let Tidewater manage each tool, one after the other. That is 3 short visits with the same steps each time, about 3 minutes each.");
  await look("check-your-choices");
  await press("Confirm and set up");
  await title("Let Tidewater manage Amazon S3");
  await look("s3-installing");

  // Amazon S3, the first.
  await plug("s3");
  await atAws("s3");
  await expect(main).toContainText("tidewater-s3");
  await look("s3-confirm");
  let link = await get("s3"), aws = await back(link);
  await title("Let Tidewater manage Amazon EC2");   // the number was given before, so nobody is asked about the account
  await expect(main).toContainText("Amazon S3 is on");
  await look("s3-on");
  await aws.close();

  // Amazon EC2: the account is carried over; a reload in the middle; AWS says no once.
  await plug("ec2");
  await atAws("ec2");
  await expect(main).toContainText("tidewater-ec2");
  await expect(main).toContainText(/4444\s*5555\s*6666/);
  await look("ec2-confirm");
  link = await get("ec2");
  await page.reload();
  await title("Let Tidewater manage Amazon EC2");
  await look("ec2-reloaded");
  aws = await back(link);
  await expect(page.getByRole("button", { name: "Test again" })).toBeVisible({ timeout: 45_000 });   // nobody is asked about the account again
  await look("ec2-refused");
  expect((await (await page.request.get(c.base + "/api/v1/settings/aws/tools")).json()).tools.find((t: { tool: string }) => t.tool === "s3").state).toBe("connected");
  await press("Test again");
  await title("Let Tidewater manage Amazon Redshift");
  await expect(main).toContainText("Amazon EC2 is on");
  await look("ec2-on");
  if (!aws.isClosed()) await aws.close();

  await plug("redshift");
  await atAws("redshift");
  await expect(main).toContainText("tidewater-redshift");
  await look("redshift-confirm");
  aws = await back(await get("redshift"));
  await expect(page.getByRole("button", { name: "Test again" })).toBeVisible({ timeout: 45_000 });
  await press("Test again");
  await title("Tidewater is ready");
  await look("ready");
  if (!aws.isClosed()) await aws.close();
  await press("Open Tidewater");
  await expect(page).toHaveURL(/\/app\/?$/);
  await page.waitForTimeout(1500);
  await look("home");

  // Ledger, added later: its own file and stack in the same account.
  await plug("ledger");
  await page.waitForTimeout(3000);
  await page.goto(c.base + "/app/tools/ledger/setup");
  const file = page.getByRole("button", { name: /^Download the setup file/ });
  for (let i = 0; i < 8 && !(await file.count()); i++) { await press(/^(Set up|I understand|Next|Confirm)/); await page.waitForTimeout(1200); }
  await title("Let Tidewater manage Ledger");
  await expect(main).toContainText("tidewater-ledger");
  await expect(main).toContainText(/4444\s*5555\s*6666/);
  await look("ledger-confirm");
  aws = await back(await get("ledger"));
  await title("Ledger is on");
  await look("ledger-on");
  if (!aws.isClosed()) await aws.close();

  // EC2 disconnected: its own stack is the one to delete, and the others stay connected.
  await page.goto(c.base + "/app/settings/aws");
  await expect(main).toContainText("Redshift", { timeout: 20_000 });
  await look("aws-connection");
  await page.goto(c.base + "/app/settings/tools/ec2");
  await expect(main).toContainText("tidewater-ec2", { timeout: 20_000 });
  await look("ec2-settings");
  await press(/^Disconnect/);
  await page.waitForTimeout(600);
  if (shots) await page.screenshot({ path: `${shots}/${width}-${String(++n).padStart(2, "0")}-ec2-disconnect-question.png` });
  await page.getByRole("dialog").getByRole("button", { name: /^(Yes|Disconnect)/ }).click();
  await expect(main).toContainText("I’ve deleted the stack", { timeout: 20_000 });
  await expect(main).toContainText("tidewater-ec2");
  await look("ec2-disconnected");
  const rows = (await (await page.request.get(c.base + "/api/v1/settings/aws/tools")).json()).tools as { tool: string; state: string; stack?: string; left?: { stack: string } }[];
  expect(Object.fromEntries(rows.map((t) => [t.tool, t.state]))).toEqual({ s3: "connected", ec2: "not-connected", redshift: "connected", ledger: "connected" });
  expect(rows.find((t) => t.tool === "ec2")!.left!.stack).toBe("tidewater-ec2");
  await page.goto(c.base + "/app/settings/aws");
  await expect(main).toContainText("Redshift", { timeout: 20_000 });
  await look("aws-connection-after");
  console.log("AWS pages opened (stand-in):", away.length);
  expect(errors).toEqual([]);
});
