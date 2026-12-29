import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// The end of the first setup with AWS sign-in on: the admin account goes on as the AWS person, on a live console against a stand-in for AWS
// (signin_consoles.py). The choices are given to the server directly; the pages of the setup have their own walks.

test.use({ ignoreHTTPSErrors: true, viewport: { width: 1100, height: 900 } });
test.setTimeout(90_000);
const STAND_IN = process.env.E2E_SIGNIN || "";
const shots = process.env.E2E_SHOTS || "";
const CHOICES = "/api/v1/setup/choices";
interface Console { base: string; password: string; code: string }

const press = (page: Page, name: string | RegExp) => page.getByRole("button", { name, exact: true }).click();
const title = (page: Page, name: string | RegExp) => expect(page.getByRole("heading", { name, level: 1 })).toBeVisible({ timeout: 15_000 });
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/end-${name}.png`, fullPage: true }); };
const call = <T,>(page: Page, method: string, url: string, body?: unknown) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u as string, { method: m as string, headers: typeof b === "string" ? {} : { "Content-Type": "application/json" }, body: b === undefined ? undefined : typeof b === "string" ? b : JSON.stringify(b) });
  if (!r.ok) throw new Error(u + " " + r.status + " " + await r.text());
  return r.json();
}, [method, url, body] as const) as Promise<T>;
const me = (page: Page) => call<{ identity: string; person: { name: string }; roles: string[] }>(page, "GET", "/api/v1/me");

/** Everything chosen and confirmed, AWS sign-in turned on after its test, by the admin account. */
async function ready(page: Page, request: APIRequestContext, tool?: string): Promise<Console> {
  const c = await (await request.post(STAND_IN + "/control/console?kind=tools")).json() as Console;
  if (tool) await request.post(`${STAND_IN}/control/plug?base=${encodeURIComponent(c.base)}&tool=${tool}`);
  await page.goto(c.base + "/signin/setup");
  await page.getByLabel("Setup code").fill(c.code);
  await page.getByLabel("Password", { exact: true }).fill(c.password);
  await page.getByLabel("Password again").fill(c.password);
  await press(page, /^Next: /);
  await page.waitForURL(/\/app/);
  await call(page, "PATCH", CHOICES, { tools: tool ? [tool] : [], signin: "aws" });
  if (tool) await call(page, "PATCH", CHOICES, { each: { [tool]: { level: "basic", region: "us-east-1" } } });
  await call(page, "POST", CHOICES + "/confirm", { mark: (await call<{ mark: string }>(page, "GET", CHOICES)).mark });
  await call(page, "POST", "/api/v1/identity-center/file", await (await request.get(STAND_IN + "/metadata.xml")).text());
  await page.goto((await call<{ go: string }>(page, "POST", "/api/v1/identity-center/test", {})).go);
  await press(page, "Sign in as Robin");
  await page.waitForURL(/\/app/);
  await call(page, "POST", "/api/v1/identity-center/activate", { admins: "Tidewater users" });
  expect((await me(page)).identity).toBe("owner");
  return c;
}

async function asRobin(page: Page) {
  await press(page, "Sign in as Robin");
  await title(page, /, Robin$/);   // people are greeted by name, the admin account is only welcomed
  const now = await me(page);
  expect([now.identity, now.person.name]).toEqual(["identity-center", "Robin Hale"]);
  expect(new URL(page.url()).pathname).toMatch(/^\/app\/?$/);
  await expect(page.getByText("Robin Hale").first()).toBeVisible();
}

test("without a tool: Open Tidewater goes on as the AWS person; the console's name does too", async ({ page, request }) => {
  const c = await ready(page, request);
  await page.goto(c.base + "/app/first-run");
  await title(page, "Tidewater is ready");
  await shot(page, "1-ready");
  await page.getByRole("banner").getByRole("link").first().click();
  await title(page, "Stand-in for AWS");
  await page.goto(c.base + "/app/first-run");
  await press(page, "Open Tidewater as Robin Hale");
  await title(page, "Stand-in for AWS");
  await asRobin(page);
  await shot(page, "2-home");
  // Opened again by an admin by AWS: nothing to switch.
  await page.goto(c.base + "/app/first-run");
  await press(page, "Open Tidewater");
  await title(page, /, Robin$/);
});

for (const [what, button, words] of [["refused", "Sign in, wrong application", "Sign in"], ["not in the group", "Sign in, no groups sent", "You can’t use Tidewater yet"]] as const) {
  test(what + ": the admin account still works, and the setup stays finished", async ({ page, request }) => {
    const c = await ready(page, request);
    await page.goto(c.base + "/app/first-run");
    await press(page, "Open Tidewater as Robin Hale");
    await press(page, button);
    await title(page, new RegExp(words));
    await shot(page, "3-" + what.replace(/ /g, "-"));
    await page.goto(c.base + "/app/");
    await title(page, /^Welcome/);
    expect((await me(page)).identity).toBe("owner");
    await expect(page.getByText("Admin account").first()).toBeVisible();
    await shot(page, "4-admin-" + what.replace(/ /g, "-"));
  });
}

test("stopped at AWS: the sign-in page says so, and the admin account still works", async ({ page, request }) => {
  const c = await ready(page, request);
  await page.goto(c.base + "/app/first-run");
  await press(page, "Open Tidewater as Robin Hale");
  await title(page, "Stand-in for AWS");
  await page.goto(c.base + "/signin/local");
  await shot(page, "5-stopped");
  await expect(page.getByRole("alert")).toBeVisible();
  await page.goto(c.base + "/app/");
  await title(page, /^Welcome/);
  expect((await me(page)).identity).toBe("owner");
});

// The budget's page after the last tool is gone: its amount and addresses are chosen with Ledger. What is left is the end itself.
test("one tool: only the end switches", async ({ page, request }) => {
  const c = await ready(page, request, "ec2");
  // The made-up tool has no step in the setup: that it was turned on is a made-up answer. The sign-in is real.
  const also = (url: string, more: (d: any) => void) => page.route(url, async (r) => {
    if (r.request().method() !== "GET") return r.continue();
    const d = await (await r.fetch()).json();
    more(d);
    await r.fulfill({ json: d });
  });
  await also("**/api/v1/plugins", (d) => { for (const p of d.plugins) p.setup_steps = [{ id: "turn-on", title: "Turn on" }]; });
  await also("**/api/v1/setup/tools", (d) => { d.tools.ec2.on = true; d.next = null; });
  await also("**/api/v1/setup/choices", (d) => { d.each.ec2.on = true; });
  await page.goto(c.base + "/app/first-run#on");
  await title(page, "Tidewater is ready");
  await expect(page.getByText("Amazon EC2 is on")).toBeVisible();
  expect((await me(page)).identity).toBe("owner");
  await shot(page, "7-end");
  await press(page, "Open Tidewater as Robin Hale");
  await asRobin(page);
  await shot(page, "8-home-with-tool");
  await page.unrouteAll({ behavior: "ignoreErrors" });   // Home still asks for its list when the test ends
});
