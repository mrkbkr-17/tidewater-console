import { expect, test } from "@playwright/test";
import { pastSetup } from "./kit";

// S3's pages before AWS, in a browser, on a console whose first setup is over: what Tidewater may do, another account, the region. A live
// console on this computer (signin_consoles.py); the step's answers are made up here, and nothing reaches AWS. Pictures go to E2E_SHOTS.
// "Which tools do you want?" is gone from here: the first setup asks "What do you want to set up?" (setup-walk.spec.ts).

test.use({ ignoreHTTPSErrors: true, colorScheme: "light" });
const shots = process.env.E2E_SHOTS || "";
const STEP = { tool: "buckets", tool_name: "S3 buckets", menu: "Amazon S3", id: "aws-connect", title: "Connect AWS", description: "", skippable: false,
  fields: [], state: "pending", made: [] };
const RUN = { phase: "steps", console_steps: [{ id: "setup-code", state: "done" }, { id: "owner", state: "done" }], steps: [STEP], waiting: [],
  current: { tool: "buckets", id: "aws-connect" }, pending: 1 };

for (const width of [1280, 390]) {
  test("what Tidewater may do, another account, the region (" + width + ")", async ({ page, request }) => {
    await page.setViewportSize({ width, height: 844 });
    const s = { page: "intro", path: "have", region: "us-east-1", other: false,
      upload: "https://example.com/upload", returned: null, pasted: false, dropped: false, checks: null, pages: ["intro", "which", "details", "aws", "confirm", "done"] };
    let number: string | null = "444455556666";
    const c = await pastSetup(page, request);
    await page.route("**/api/v1/setup/steps", (r) => r.fulfill({ json: RUN }));
    await page.route("**/api/v1/setup/steps/buckets/aws-connect", (r) => {
      const sent = r.request().method() === "POST" ? r.request().postDataJSON() as { action: string; input?: { page?: string } } : null;
      if (sent?.action === "go") s.page = sent.input!.page!;
      if (sent?.action === "choose") s.page = "details";
      return r.fulfill({ json: { step: { tool: "buckets", id: "aws-connect", state: "pending", made: [] }, state: s, budgets: true } });
    });
    await page.route("**/api/v1/setup/aws-account", (r) => {
      if (r.request().method() === "POST") number = (r.request().postDataJSON() as { number: string | null }).number;
      return r.fulfill({ json: { number } });
    });
    await page.route("**/api/v1/identity-center", (r) => r.fulfill({ json: { on: true, other_account: number === "111122223333" ? null : "111122223333" } }));
    const at = async (name: string, shot: string) => {
      await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), shot + " fits").toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: shots + "/" + shot + "-" + width + ".png", fullPage: true, animations: "disabled" });
    };
    await page.goto(c.base + "/app/first-run?step=buckets/aws-connect");
    await at("What Tidewater may do with Amazon S3", "s3");
    await page.getByText("All the details").click();
    await expect(page.getByText("Everything it can’t do")).toBeVisible();
    await at("What Tidewater may do with Amazon S3", "s3-details");
    await page.getByRole("button", { name: "Use another account" }).click();
    await page.getByRole("radio", { name: "The account with your AWS sign-in" }).waitFor();
    await at("Which AWS account is for your buckets?", "s3acct");
    await page.getByRole("radio", { name: "The account with your AWS sign-in" }).check();
    await page.getByRole("button", { name: "Next: what Tidewater may do" }).click();
    await expect(page.getByText("In AWS account 1111 2222 3333.")).toBeVisible();
    await page.getByRole("button", { name: "Next: choose a region" }).click();
    await at("Where should new buckets be?", "region");
    await page.reload();   // a page of the step stays, reloaded
    await expect(page.getByRole("heading", { level: 1, name: "Where should new buckets be?" })).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("link", { name: "Skip for now" }).click();
    await page.getByTestId("setup-left").getByRole("link", { name: "Finish setup" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "What Tidewater may do with Amazon S3" })).toBeVisible();   // on where it was
  });
}
