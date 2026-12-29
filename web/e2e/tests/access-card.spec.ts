import { expect, test, type Page } from "@playwright/test";
import { cardLoaded, countRequests, faults, outside, ready, unreadable, withCanals } from "./canals";

// The Who has access card (contract section 4) as a person meets it: in a pop-up card, at a computer's and a phone's
// width. The answers are made up here, no AWS. Screenshots go to E2E_SHOTS when it is set (look checks), never to Git.

withCanals();
const shots = process.env.E2E_SHOTS || "";
test.use({ deviceScaleFactor: 2, trace: "off" });

const plan = (label: string, action: string) => ({ key: action, label, plan: { action } });
const LEVELS = [["read", "Read"], ["write", "Write"], ["read-write", "Read/write"], ["admin", "Admin"]];
const row = (name: string, about: string, level: string) => ({ key: name + about, name, about, level,
  details: ["arn:aws:iam::111122223333:role/" + name.toLowerCase().replace(/ /g, "-")],
  levels: LEVELS.map(([value, label]) => ({ value, label, action: plan("Change access", "level") })), remove: plan("Remove access", "remove") });
const THREE = [row("ReportsReader", "Sign-in role · whole bucket", "read"), row("Data team", "Group · whole bucket", "read-write"),
  row("Lena Fischer", "Person · folder reports/", "admin")];
const TWELVE = [...THREE, ...["Ana Lind", "Ben Okoro", "Chloe Martin", "Dev Patel", "Emil Berg", "Farah Aziz", "Gita Rao", "Hugo Silva", "Ines Costa"]
  .map((n, i) => row(n, "Person · whole bucket", LEVELS[i % 4][0]))];
const CLOSED = { state: "closed", line: "Not public. This bucket's own settings don't share it with anyone outside your AWS account." };
const OPEN = { state: "open", line: "Public. Anyone on the internet can read the files in this bucket.", details: ["The bucket's policy lets everyone read."] };
const MORE = { title: "What this list doesn't show", items: [
  { title: "People with wider AWS permissions", text: "Some people and roles may open this bucket through their own AWS permissions, for example administrators. Look them up in IAM." },
  { title: "Access from other AWS accounts", text: "This bucket's settings don't share it with another account. AWS's free check, Access Analyzer, is not on in eu-west-2. Turn it on in IAM, under Access Analyzer." }] };

async function show(page: Page, rows: object[], pub: object) {
  await page.route("**/api/v1/plugins/canals/pages/one", (r) => r.fulfill({ json: { contract: "v1", kind: "detail", title: "Access", access: {
    title: "Who has access", sub: "garden-reports-dev-euw2-7qk2", add: plan("Add access", "add"), public: pub, rows, more: MORE } } }));
  await countRequests(page);
  await ready(page, "/p/canals/canals");
  await page.getByRole("button", { name: /^northern-canal-1/ }).first().click();
  await cardLoaded(page);
  const card = page.getByRole("dialog").last();
  await expect(card.getByTestId("access-card")).toBeVisible();
  return card;
}

for (const width of [1280, 390]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 900 } });
    for (const [name, rows, pub] of [["three", THREE, CLOSED], ["twelve", TWELVE, CLOSED], ["nobody", [], CLOSED], ["public", THREE, OPEN], ["folded-open", THREE, CLOSED]] as [string, object[], object][]) {
      test(name, async ({ page }) => {
        const card = await show(page, rows, pub);
        await expect(card.getByRole("searchbox")).toHaveCount(name === "twelve" ? 1 : 0);
        if (name === "folded-open") {
          await page.setViewportSize({ width, height: 1200 });
          await card.getByRole("button", { name: "Details for ReportsReader" }).click();
          for (const m of MORE.items) await card.getByRole("button", { name: m.title }).click();
          await expect(card.getByText(/^Some people and roles/)).toBeVisible();
        }
        expect([...await faults(page), ...await outside(page), ...await unreadable(page)]).toEqual([]);
        if (shots) await page.screenshot({ path: `${shots}/access-${name}-${width}.png`, animations: "disabled" });
      });
    }

    test("a level picked by keyboard opens the plan; after Cancel the level is as it was", async ({ page }) => {
      let card = await show(page, THREE, CLOSED);
      const level = () => card.getByRole("button", { name: "Level for ReportsReader: Read", exact: true });
      await level().focus();
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitemradio", { name: "Read", exact: true })).toHaveAttribute("aria-checked", "true");
      if (shots) await page.screenshot({ path: `${shots}/access-list-open-${width}.png` });
      // Escape closes the list only.
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menu")).toHaveCount(0);
      await expect(level()).toBeVisible();
      await level().click();
      await page.getByRole("menuitemradio", { name: "Admin" }).click();
      const planCard = page.getByRole("dialog", { name: "Change access" });
      await expect(planCard.getByText("These are the exact changes. Nothing changes until you confirm.")).toBeVisible();
      await planCard.getByRole("button", { name: "Cancel" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await page.getByRole("button", { name: /^northern-canal-1/ }).first().click();
      card = page.getByRole("dialog").last();
      await expect(level()).toBeVisible();
    });
  });
}
