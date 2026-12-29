import { expect, test, type Page } from "@playwright/test";

// Settings > AWS connection on an installed package, not in sample mode: the .deb, its own user and folders, https, the owner's own
// sign-in, and a tool behind its real HTTP service (tool.py, a stand-in: nothing here reaches AWS).

const VALUE = "tidewater-connect:1:444455556666:us-east-1:3f9c2a71-5b0e-4c1d-9a62-e0d4b7a81c55:b81d04ce-7a23-4f6e-8c90-2d5f1e63a9b7";
const STEP = "/api/v1/setup/steps/buckets/aws-connect";
const CHOICES = "/api/v1/setup/choices";
const settings = (page: Page) => page.getByRole("navigation", { name: "Settings" });
const shot = (page: Page, name: string) => page.screenshot({ path: `/out/${name}.png`, fullPage: true });

/** Sent from the console's page, as its own buttons send it. */
const send = (page: Page, method: string, url: string, body?: unknown) => page.evaluate(async ([m, u, b]) => {
  const r = await fetch(u, { method: m, headers: b ? { "Content-Type": "application/json" } : {}, body: b || undefined });
  if (!r.ok) throw new Error(`${u} ${r.status} ${await r.text()}`);
  return await r.json();
}, [method, url, body ? JSON.stringify(body) : ""] as const);
/** One of the setup step's own actions. */
const act = (page: Page, action: string, input: Record<string, string> = {}) => send(page, "POST", STEP, { action, input });

test("connected on a real install: Settings has the entry, the button disconnects, the stack stays named until it is deleted", async ({ page }) => {
  // The first run, as the person who installed it does it.
  await page.goto("/");
  await page.getByLabel("Setup code").fill(process.env.SETUP_CODE || "");
  await page.getByLabel("Admin name").fill("Sam Rivera");
  await page.getByLabel("Password", { exact: true }).fill("harbour lantern quiet gravel");
  await page.getByLabel("Password again").fill("harbour lantern quiet gravel");
  await page.getByRole("button", { name: "Next: choose how to sign in" }).click();
  await expect(page.getByRole("heading", { name: "How do you want to sign in from now on?", level: 1 })).toBeVisible();
  // The choices are given to the server directly, the admin account only and no other tool: their pages have their own walks (web/e2e/tests).
  await send(page, "PATCH", CHOICES, { tools: [], signin: "admin" });
  await send(page, "POST", CHOICES + "/confirm", { mark: (await send(page, "GET", CHOICES)).mark });

  // Before it is connected the page says so.
  await page.goto("/app/settings/aws");
  await expect(page.getByRole("link", { name: "Connect S3" })).toBeVisible();

  // Connect AWS, through the console's own step and the tool's service.
  await act(page, "go", { page: "which" });
  await act(page, "choose", { path: "have" });
  await act(page, "details", { region: "us-east-1" });
  await act(page, "returned", { value: VALUE, account: "444455556666" });
  await act(page, "test", { account: "444455556666" });
  expect((await act(page, "finish")).step.state).toBe("done");

  // Settings, AWS connection: found in the menu, not typed.
  await page.goto("/app/");
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Settings/ }).click();
  await shot(page, "settings-menu");
  await settings(page).getByRole("link", { name: "AWS connection" }).click();
  await expect(page.getByText("4444 5555 6666")).toBeVisible();
  await shot(page, "connected");

  await page.getByRole("row", { name: /Amazon S3/ }).getByRole("link").click();
  await page.getByRole("button", { name: "Disconnect S3" }).click();
  await shot(page, "ask");
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect S3" }).click();
  // The tool's own settings page opens, with the next step.
  await expect(page.getByText("S3 is disconnected from AWS.")).toBeVisible();
  await expect(page).toHaveURL(/\/app\/settings\/tools\/buckets/);
  await expect(page.getByRole("button", { name: "Disconnect S3" })).toHaveCount(0);
  const stack = page.getByRole("link", { name: "Open the stack in AWS" });
  await expect(stack).toHaveAttribute("href", /^https:\/\/us-east-1\.console\.aws\.amazon\.com\/cloudformation\/home\?region=us-east-1#\/stacks\?filteringText=tidewater/);

  // Opened again: the connection is gone, the stack and its link are still there.
  await page.reload();
  await expect(page.getByText("S3 is disconnected from AWS.")).toBeVisible();
  await expect(stack).toHaveAttribute("href", /filteringText=tidewater/);
  await expect(page.getByText(/^Connecting made a stack named/)).toContainText(/4444\s*5555\s*6666/);
  await shot(page, "disconnected");
  await page.setViewportSize({ width: 390, height: 800 });
  await expect(page.getByRole("button", { name: "I’ve deleted the stack" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await shot(page, "disconnected-phone");
  await page.setViewportSize({ width: 1280, height: 900 });

  // Setup starts at Connect AWS again.
  await page.getByRole("link", { name: "Connect S3" }).click();
  await expect(page).toHaveURL(/step=buckets\/aws-connect/);
  await expect(page.getByText("What Tidewater may do with Amazon S3")).toBeVisible();

  // The person says the stack is deleted: then, and only then, the page lets it go.
  await page.goto("/app/settings/tools/buckets");
  await page.getByRole("button", { name: "I’ve deleted the stack" }).click();
  await expect(page.getByText("S3 isn’t connected to AWS.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("S3 isn’t connected to AWS.")).toBeVisible();
  await expect(stack).toHaveCount(0);
  await shot(page, "stack-deleted");
});
