import { expect, test } from "@playwright/test";
import { SETUP_TOOLS, toSetupTools } from "./kit";

// The first setup's suggested choices on a live console on this computer (signin_consoles.py), with its real server: S3, EC2 and Ledger from the
// admin account to "Check your choices", each choice changed under its tool. Only the list of tools to install is made up. Nothing reaches
// AWS. Pictures go to E2E_SHOTS.

test.use({ ignoreHTTPSErrors: true, colorScheme: "light" });
test.setTimeout(90_000);
const STAND_IN = process.env.E2E_SIGNIN || "", shots = process.env.E2E_SHOTS || "", CHOICES = "/api/v1/setup/choices";
const TOOLS = [["s3", "Amazon S3"], ["ec2", "Amazon EC2"], ["redshift", "Amazon Redshift"], ["ledger", "Ledger"]].map(([id, name]) => ({ id, name, package: "tidewater-" + id, line: id === "ledger" ? "See what AWS costs you, and get an email before it goes over your limit" : "", state: "available" }));

for (const width of [1280, 390]) {
  test("suggested choices, changed under each tool (" + width + ")", async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    const c = await (await request.post(STAND_IN + "/control/console?kind=tools")).json() as { base: string; password: string; code: string };
    await page.route("**/api/v1/setup/tool-install", (r) => r.fulfill({ json: { here: true, running: false, tools: TOOLS } }));
    const press = (name: string | RegExp) => page.getByRole("button", { name, exact: true }).click();
    const card = page.getByRole("dialog");
    const shot = async (name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), name + " fits").toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: `${shots}/suggested-${name}-${width}.png`, animations: "disabled", fullPage: !(await card.count()) });
    };
    const title = (name: string) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 15_000 });
    await toSetupTools(page, c);
    await expect(page.getByRole("checkbox", { checked: true })).toHaveCount(0);
    const next = page.getByRole("button", { name: "Next: check your choices" });
    await expect(next).toBeDisabled();
    for (const name of ["Amazon S3", "Amazon EC2", "Amazon Redshift"]) await page.getByRole("checkbox", { name, exact: true }).check();
    await expect(next).toBeEnabled();
    await page.getByRole("checkbox", { name: "Ledger", exact: true }).check();
    await expect(next).toBeDisabled();   // Ledger has no suggested choice: it needs an answer
    await shot("ledger-empty");
    const may = (tool: string) => page.getByRole("region", { name: "What may Tidewater do with " + tool + "?" });
    await page.getByRole("checkbox", { name: "See your costs" }).check();
    await page.getByRole("checkbox", { name: "Get budget warnings" }).check();
    await page.getByLabel("Your monthly budget, in US dollars").fill("50");
    await page.getByLabel("Who gets the warnings").fill("alex@example.com");
    await shot("tools");
    await expect(may("Amazon S3").getByRole("radio", { name: "Manage" })).toBeChecked();
    await may("Amazon EC2").getByRole("radio", { name: "View" }).check();
    await next.click();
    await title("Check your choices");
    await expect(page.getByText("Your costs, and budget warnings at $50 a month.")).toBeVisible();
    await shot("check");
    await press("Change: Region");
    await card.getByRole("combobox", { name: "Region" }).selectOption("eu-west-1");
    await shot("region");
    await card.getByRole("button", { name: "Done" }).click();
    await expect(page.getByText("Europe (Ireland)")).toBeVisible();
    await press("Change: Tools");
    await title(SETUP_TOOLS);
    await page.getByRole("checkbox", { name: "Amazon Redshift" }).uncheck();
    await press("Next: check your choices");
    await title("Check your choices");
    const now = await page.evaluate(async (u) => (await fetch(u)).json(), CHOICES) as { tools: string[]; each: Record<string, { level: string; region: string; budget?: unknown }> };
    expect(now.tools).toEqual(["s3", "ec2", "ledger"]);
    expect(Object.values(now.each).map((e) => [e.level, e.region])).toEqual([["full", "eu-west-1"], ["look", "eu-west-1"], ["both", "eu-west-1"]]);
    expect(now.each.ledger.budget).toEqual({ amount: "50", emails: ["alex@example.com"] });
    await press("Confirm and set up");
    await title("Let Tidewater manage Amazon S3");
  });
}
