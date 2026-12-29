import { expect, test, type Page } from "@playwright/test";
import { card, menu, open } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Settings > AWS connection and the same cards on a tool's own settings page, in sample mode: nothing in AWS. The sample's own three tools
// are left as they are; three are made up here, answered as the server answers (tests/test_aws_disconnect.py). Nothing is disconnected in the
// sample itself, so it stays connected for every other test (pressing it for real: tests/test_disconnect_installed.py, on an
// installed package). Screenshots of every state go to E2E_SHOTS when it is set (look checks).

const shots = process.env.E2E_SHOTS || "";
const PATH = "/api/v1/settings/aws/tools";
type Row = Record<string, unknown> & { tool: string };
const tool = (id: string, name: string, step: string, stack: string, region: string) => ({ tool: id, name, step, state: "connected", can_pause: true, account: "444455556666", region, stack,
  link: `https://${region}.console.aws.amazon.com/cloudformation/home?region=${region}#/stacks?filteringText=${stack}` });
const S3 = tool("buckets", "S3 buckets", "aws-connect", "tidewater", "us-east-1");
const EC2 = tool("ec2", "EC2 servers", "turn-on", "tidewater-ec2", "us-east-1");
const HOUSE = tool("redshift", "Redshift warehouse", "turn-on", "tidewater-redshift", "us-west-2");
const off = (t: typeof S3) => ({ tool: t.tool, name: t.name, step: t.step, state: "not-connected" });

const pausedRow = (t: typeof S3) => { const { can_pause: _, ...row } = t; return { ...row, state: "paused" }; };

/** Three tools; `stuck` can't be disconnected; `gone`: AWS refuses its kept key. Gives what was sent. */
async function three(page: Page, rows: Row[] = [S3, EC2, HOUSE], stuck = "", gone = "") {
  const sent: string[] = [];
  await page.route(`**${PATH}**`, async (r) => {
    const url = new URL(r.request().url()).pathname;
    if (r.request().method() === "GET") return r.fulfill({ json: { tools: rows } });
    sent.push(url);
    const [id, what] = url.slice(PATH.length + 1).split("/");
    const at = [S3, EC2, HOUSE].find((t) => t.tool === id)!;
    if (id === stuck) return r.fulfill({ json: { ...at, result: "failed" } });
    if (what === "pause" || what === "resume") {
      const next = what === "pause" || id === gone ? pausedRow(at) : at;
      rows = rows.map((t) => (t.tool === id ? next : t));
      return r.fulfill({ json: { ...next, result: id === gone && what === "resume" ? "gone" : next.state } });
    }
    const { account, region, stack, link } = at;
    const now = what === "disconnect" ? { ...off(at), left: { account, region, stack, link } } : off(at);
    rows = rows.map((t) => (t.tool === id ? now : t));
    return r.fulfill({ json: { ...now, ...(what === "disconnect" ? { result: "disconnected" } : {}) } });
  });
  return sent;
}
/** Each state once: desktop and phone, light and dark. Always: nothing runs off the page on a phone. */
async function look(page: Page, name: string) {
  for (const [size, width, height] of [["desktop", 1280, 860], ["phone", 390, 844]] as const) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (const theme of shots ? ["light", "midnight"] : []) {
      await page.evaluate((t) => { document.documentElement.dataset.theme = t; }, theme);
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${shots}/${name}-${size}-${theme === "light" ? "light" : "dark"}.png`, fullPage: await page.getByRole("dialog").count() === 0 });
    }
    if (shots) await page.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  }
  await page.setViewportSize({ width: 1280, height: 860 });
}

test("the list has a row for each tool; Disconnect asks, touches that tool alone and leads to the next step", async ({ page }) => {
  const sent = await three(page);
  await open(page);
  await menu(page).getByRole("link", { name: /^Settings/ }).click();
  await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: "AWS connection" }).click();
  await expect(page).toHaveURL(/\/app\/settings\/aws$/);
  await expect(page.getByText("3 tools connected")).toBeVisible();
  await expect(page.getByRole("row", { name: /Amazon Redshift/ })).toContainText("us-west-2");
  await look(page, "1-three-connected");

  await page.getByRole("row", { name: /Amazon S3/ }).getByRole("link").click();
  await expect(page.getByRole("heading", { name: "Disconnect S3 from AWS" })).toBeVisible();
  await look(page, "2-s3-settings");
  await page.getByRole("button", { name: "Disconnect S3" }).click();
  await expect(card(page).getByText("EC2 and Redshift stay connected. Nothing changes there.")).toBeVisible();
  await look(page, "7-disconnect");
  await card(page).getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent).toEqual([]);

  await page.getByRole("button", { name: "Disconnect S3" }).click();
  await card(page).getByRole("button", { name: "Disconnect S3" }).click();
  await expect(page.getByText("S3 is disconnected from AWS.")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/tools\/buckets#aws-connection$/);
  expect(sent).toEqual([`${PATH}/buckets/disconnect`]);
  const link = page.getByRole("link", { name: "Open the stack in AWS" });
  await expect(link).toHaveAttribute("href", /^https:\/\/us-east-1\.console\.aws\.amazon\.com\/cloudformation\/home\?region=us-east-1#\/stacks\?filteringText=tidewater$/);
  await expect(link).toHaveAttribute("target", "_blank");
  await look(page, "8-s3-disconnected");
  await page.getByRole("button", { name: "I’ve deleted the stack" }).click();
  await expect(page.getByText("S3 isn’t connected to AWS.")).toBeVisible();
  await expect(page.getByRole("link", { name: "Connect S3" })).toHaveAttribute("href", "/app/first-run?step=buckets/aws-connect");
  await look(page, "10-not-connected");
});

test("a disconnect that failed says the tool is still connected, there and in the list", async ({ page }) => {
  // Not Redshift: the sample has a Redshift of its own, whose settings are cards the tool sends, without these buttons.
  await three(page, [S3, EC2, HOUSE], "ec2");
  await open(page, "/settings/aws");
  await page.getByRole("row", { name: /Amazon EC2/ }).getByRole("link").click();
  await page.getByRole("button", { name: "Disconnect EC2" }).click();
  await card(page).getByRole("button", { name: "Disconnect EC2" }).click();
  await expect(page.getByRole("alert")).toContainText("EC2 is still connected to AWS.");
  await look(page, "9-one-failed");
  await page.goBack();
  await expect(page.getByText("The last disconnect did not finish.")).toBeVisible();
  await expect(page.getByText("Still connected")).toBeVisible();
});

test("one connected: the others say so and offer Connect", async ({ page }) => {
  await three(page, [S3, off(EC2), off(HOUSE)]);
  await open(page, "/settings/aws");
  await expect(page.getByRole("link", { name: "Connect EC2" })).toBeVisible();
  await expect(page.getByText("1 tool connected")).toBeVisible();
  await look(page, "11-one-connected");
});

test("turn S3 off for now, see it in the list, and connect it again with one button", async ({ page }) => {
  const sent = await three(page);
  await open(page, "/settings/tools/buckets");
  await page.getByRole("button", { name: "Turn off for now" }).click();
  await expect(card(page).getByText("Tidewater can’t show or change your buckets.")).toBeVisible();
  await look(page, "3-turn-off");
  await card(page).getByRole("button", { name: "Turn off for now" }).click();
  await expect(page.getByText("S3 is off for now")).toBeVisible();
  await look(page, "4-s3-off");
  await open(page, "/settings/aws");
  await expect(page.getByText("Nothing is sent to AWS. This computer keeps its key.")).toBeVisible();
  await look(page, "5-list-s3-off");
  await page.getByRole("button", { name: "Connect S3 again" }).click();
  await expect(page.getByText("S3 is connected again, with the same stack.")).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/aws$/);
  expect(sent).toEqual([`${PATH}/buckets/pause`, `${PATH}/buckets/resume`]);
});

test("the stack is gone: Connect again says so and gives three ways on", async ({ page }) => {
  await three(page, [pausedRow(S3), EC2, HOUSE], "", "buckets");
  await open(page, "/settings/aws");
  await page.getByRole("button", { name: "Connect S3 again" }).click();
  await expect(page.getByRole("alert")).toContainText("S3 could not connect again.");
  await expect(page.getByRole("link", { name: "Set up again" })).toBeVisible();
  await look(page, "6-stack-is-gone");
});

test("Disconnect offers to turn off for now instead, and the keyboard stays in the card", async ({ page }) => {
  await three(page);
  await open(page, "/settings/tools/buckets");
  await page.getByRole("button", { name: "Disconnect S3" }).click();
  await card(page).getByRole("button", { name: "Turn off for now instead" }).press("Enter");
  await expect(card(page).getByText("Turn off S3 for now?").first()).toBeVisible();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a tool that is off for now says so in the menu and on Home, on a phone too", async ({ page }) => {
  await three(page, [{ ...pausedRow(S3), tool: "lamps", name: "Lamps" }]);
  // The sample's own tool, as one that connects to AWS.
  await page.route("**/api/v1/plugins", async (r) => {
    const doc = await (await r.fetch()).json();
    await r.fulfill({ json: { ...doc, plugins: doc.plugins.map((p: Row & { id: string }) => (p.id === "lamps" ? { ...p, setup_steps: [{ id: "turn-on", title: "Turn on" }] } : p)) } });
  });
  await open(page);
  await expect(menu(page).getByRole("link", { name: /Lamps/ })).toContainText("Off for now");
  await expect(page.getByRole("region", { name: "Now" }).getByText("Off for now")).toBeVisible();
  await look(page, "12-home-off");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByRole("navigation", { name: "Sections" }).getByRole("link", { name: /Lamps\s*, Off for now/ })).toBeVisible();
  await expect(page.getByTestId("bar-off")).toBeVisible();
});
