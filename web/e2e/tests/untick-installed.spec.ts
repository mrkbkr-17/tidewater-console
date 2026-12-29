import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { SETUP_TOOLS, toSetupTools } from "./kit";

// A tool that was installed in the first setup is unticked again before AWS has it: Back, Change, another tool or none, and the setup goes on to its end
// without it. A live console with stand-in tools (page_tool.py); AWS is a stand-in page. Pictures go to E2E_SHOTS.

test.use({ ignoreHTTPSErrors: true, colorScheme: "light" });
const STAND_IN = process.env.E2E_SIGNIN || "", shots = process.env.E2E_SHOTS || "";
const NAMES = { s3: "Amazon S3", ec2: "Amazon EC2" } as const;
type Id = keyof typeof NAMES;

for (const width of [1280, 390]) for (const other of [true, false]) test(`S3 unticked, ${other ? "EC2 instead" : "no tool"} ${width}`, async ({ page, request, context }) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width, height: 844 });
  const c = await (await request.post(STAND_IN + "/control/console?kind=tools")).json() as { base: string; password: string; code: string };
  const states: Record<string, string> = {}, errors: string[] = [], asked: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await context.route("**/api/v1/setup/tool-install", async (r) => {
    if (r.request().method() === "POST") for (const id of (r.request().postDataJSON() as { tools: string[] }).tools) { asked.push(id); states[id] ??= "waiting"; }
    await r.fulfill({ status: r.request().method() === "POST" ? 202 : 200, json: { here: true, running: Object.values(states).some((s) => s !== "installed"), tools: Object.entries(NAMES).map(([id, name]) => ({ id, name, package: "tidewater-" + id, line: "", state: states[id] ?? "available" })) } });
  });
  await context.route(/^https:\/\/[^/]*amazon\.com\//, (r) => r.fulfill({ contentType: "text/html", body: "<h1>Stand-in for AWS</h1>" }));
  const main = page.locator("main").first(), h1 = page.getByRole("heading", { level: 1 }).first();
  const press = (name: string | RegExp) => page.getByRole("button", { name, exact: typeof name === "string" }).first().click({ timeout: 15_000 });
  const title = (name: string | RegExp) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 45_000 });
  let n = 0;
  const shot = async (name: string) => {
    if (shots) await page.screenshot({ path: `${shots}/${other ? "other" : "none"}-${width}-${++n}-${name}.png`, fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name + " fits").toBeLessThanOrEqual(0);
    console.log(`--- ${other ? "other" : "none"} ${width} ${name}\n${(await page.locator("body").innerText()).slice(0, 2500)}`);
  };
  const plug = async (id: Id) => { const r = await request.post(`${STAND_IN}/control/plug?tool=${id}&base=${encodeURIComponent(c.base)}`); expect(r.ok()).toBe(true); states[id] = "installed"; };
  const toCheck = async () => { for (let i = 0; i < 12 && (await h1.innerText()) !== "Check your choices"; i++) { const was = await h1.innerText(); await press(/^Next/); await expect(h1).not.toHaveText(was); } };
  const kept = async () => (await (await page.request.get(c.base + "/api/v1/setup/choices")).json()) as { tools: string[]; confirmed: string | null };

  await toSetupTools(page, c);
  await page.getByRole("checkbox", { name: "Amazon S3" }).check();
  await toCheck();
  await shot("before");
  await press("Confirm and set up");
  await title("Let Tidewater manage Amazon S3");
  await plug("s3");
  await expect(main).not.toContainText("Installing", { timeout: 30_000 });
  await page.waitForTimeout(3000);
  if (/needs your OK again/.test(await h1.innerText())) await press(/^Confirm for/);
  await title("Let Tidewater manage Amazon S3");
  await shot("installed");

  await press("Back");
  await title("Check your choices");
  expect((await kept()).confirmed).toBeTruthy();
  await expect.soft(main).not.toContainText("This installs", { timeout: 5000 });   // it is there already
  await expect(page.getByRole("button", { name: "Change: Tools" })).toBeVisible();
  await shot("back");
  asked.length = 0;
  await press("Change: Tools");
  await title(SETUP_TOOLS);
  await page.getByRole("checkbox", { name: "Amazon S3" }).uncheck();
  if (other) { await page.getByRole("checkbox", { name: "Amazon EC2" }).check(); await shot("tools"); } else await page.getByRole("checkbox", { name: "Just the Tidewater console" }).check();
  await press(/^Next/);
  await title("Check your choices");
  expect(await kept()).toMatchObject({ tools: other ? ["ec2"] : [], confirmed: null });
  await shot("changed");
  await press("Confirm and set up");
  if (other) {
    await title("Let Tidewater manage Amazon EC2");
    await plug("ec2");
    await title(/needs your OK again$|^Check your choices$/);   // the stand-in's own list differs from the console's
    await press(/^Confirm (for Amazon EC2|and set up)$/);
    await title("Let Tidewater manage Amazon EC2");
    const button = page.getByRole("button", { name: "Download the setup file", exact: true });
    await expect(button).toBeEnabled({ timeout: 45_000 });
    await shot("aws");
    const [file] = await Promise.all([page.waitForEvent("download"), button.click()]);
    const doc = JSON.parse(readFileSync((await file.path())!, "utf8")) as { back: string };   // page_tool.py's made-up file: the link AWS shows at the end
    expect(doc.back).toContain("from=tidewater-ec2:");   // EC2's own, not S3's
    const aws = await context.newPage();
    await aws.goto(doc.back).catch(() => undefined);
    const refused = page.getByRole("button", { name: "Test again" });   // the stand-in refuses once; the account was given before, so nobody is asked about it
    await expect(refused.or(page.getByRole("heading", { level: 1, name: "Tidewater is ready" })).first()).toBeVisible({ timeout: 45_000 });
    if (await refused.count()) await press("Test again");
  }
  await title("Tidewater is ready");
  await shot("ready");
  expect([...new Set(asked)]).toEqual(other ? ["ec2"] : []);   // S3 is not asked for again
  await press(/^Open Tidewater/);
  await expect(h1).not.toHaveText("Tidewater is ready");
  await page.waitForTimeout(2500);
  await shot("home");
  await page.goto(c.base + "/app/settings/aws");
  await page.waitForTimeout(2500);
  await shot("settings-aws");
  await page.goto(c.base + "/app/settings/tools/s3");
  await page.waitForTimeout(2500);
  await shot("settings-s3");
  await page.goto(c.base + "/app/first-run");
  await page.waitForTimeout(2500);
  await shot("setup-again");
  expect(await kept()).toMatchObject({ tools: other ? ["ec2"] : [] });
  expect(errors).toEqual([]);
});
