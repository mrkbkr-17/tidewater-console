import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { card, open, stub } from "./kit";

// Refusals: no refusal ever shows a green tick, and a tool's own sentence is what the person
// reads when AWS refuses. The made-up Pumps tool gives each answer (stub-tool.mjs, /control/answers), through the real console.
// Screenshots go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: join(shots, `${name}.png`), animations: "disabled" });
};
const ANSWER = "The tank's rule changed after the plan was made. Nothing was changed; make the plan again and review it.";
const AWS = "AWS refused this: the tool's role is missing the permission pumps:Restart; nothing denies it. Run the tool's setup again, or ask whoever manages the AWS account.";
const LOOK = "The change may still go through: look again before you redo it.";
const NEED = { id: "n1", title: "Move the backups to the north tank?", why: "The south tank is nearly full.",
  choices: [{ key: "yes", label: "Move them", what: "They move tonight.", suggested: true }, { key: "no", label: "Leave them", what: "Nothing changes." }] };

test.use({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
const tell = (page: Page, answers: Record<string, unknown>) => page.request.post(`${stub}/control/answers`, { data: answers });
test.afterEach(async ({ page }) => { await tell(page, {}); });

/** No success mark in the open card or in any short message. Looked at once, as things are now: a check that waits would pass
 *  as soon as the short message has gone by itself. */
async function noTick(page: Page) {
  expect(await page.locator("[role=dialog] .text-ok, [data-testid=toast] .text-ok, [role=dialog] .lucide-circle-check, [data-testid=toast] .lucide-circle-check").count()).toBe(0);
}
async function restart(page: Page) {
  await open(page, "/p/pumps/pumps");
  await page.getByRole("main").getByRole("button", { name: /^North pump/ }).click();
  await card(page).getByRole("button", { name: "Restart", exact: true }).click();
}
const confirm = (page: Page) => card(page).getByRole("button", { name: "Make these changes" }).click();

test("an apply the tool refused: amber, its sentence, no tick", async ({ page }) => {
  await tell(page, { "POST /v1/apply": [200, { status: "refused", message: ANSWER }] });
  await restart(page);
  await confirm(page);
  await expect(card(page).getByRole("alert")).toHaveText(ANSWER);
  await expect(page.getByTestId("toast")).toHaveText(ANSWER);
  await shot(page, "apply-refused");
  await expect(page.getByTestId("toast")).toHaveAttribute("data-tone", "warn");
  await noTick(page);
});

test("a change that is held: no tick, nothing is done yet", async ({ page }) => {
  await tell(page, { "POST /v1/apply": [200, { status: "held", message: "Held: the tank is being cleaned." }] });
  await restart(page);
  await confirm(page);
  await expect(page.getByTestId("toast")).toHaveText("Held: the tank is being cleaned.");
  await shot(page, "apply-held");
  await noTick(page);
});

test("AWS refuses while the plan is made (502): the tool's own sentence", async ({ page }) => {
  await tell(page, { "POST /v1/plan": [502, { message: AWS }] });
  await restart(page);
  await expect(card(page).getByRole("alert")).toBeVisible();
  await shot(page, "plan-aws-refused");
  await expect(card(page).getByRole("alert")).toHaveText(`Pumps (test): ${AWS}`);
  await noTick(page);
});

test("AWS refuses while the change is made (502): the tool's own sentence, then look again", async ({ page }) => {
  await tell(page, { "POST /v1/apply": [502, { message: AWS }] });
  await restart(page);
  await confirm(page);
  await expect(card(page).getByRole("alert")).toBeVisible();
  await shot(page, "apply-aws-refused");
  await expect(card(page).getByRole("alert")).toHaveText(`Pumps (test): ${AWS} ${LOOK}`);
  await noTick(page);
});

test("a failed change with the tool's own sentence shows that sentence", async ({ page }) => {
  await tell(page, { "POST /v1/apply": [200, { status: "failed", message: AWS, result: { calls: [{ operation: "RestartPump", ok: false, error: "AccessDenied" }] } }] });
  await restart(page);
  await confirm(page);
  await expect(card(page).getByText("Failed", { exact: true })).toBeVisible();
  await shot(page, "apply-failed");
  await expect(card(page).getByText(AWS)).toBeVisible();
  await noTick(page);
});

test("a page AWS refuses says the tool's sentence, as plain words and never markup", async ({ page }) => {
  await tell(page, { "GET /v1/pages/health": [502, { message: "AWS refused <b>this</b> page: the tool's role may not read it." }] });
  await open(page, "/p/pumps/pump-health");
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toBeVisible();
  await shot(page, "page-aws-refused");
  await expect(alert).toContainText("Pumps (test): AWS refused <b>this</b> page: the tool's role may not read it.");
  await expect(alert.locator("b")).toHaveCount(0);
});

for (const [name, status, body, words] of [
  ["need-refused", 200, { status: "refused", message: "The north tank is locked." }, "The north tank is locked."],
  ["need-gone", 410, { message: "This was answered already." }, "This was answered already."],
] as const) {
  test(`an answer to a question the tool does not take: no tick (${name})`, async ({ page }) => {
    await tell(page, { "GET /v1/needs": [200, { items: [NEED] }], "POST /v1/needs/n1/answer": [status, body] });
    await open(page);
    const main = page.getByRole("main");
    await main.getByRole("button", { name: `Open: ${NEED.title}` }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Answer", exact: true }).click();
    await expect(page.getByText(words).first()).toBeVisible();
    await shot(page, name);
    await noTick(page);
  });
}
