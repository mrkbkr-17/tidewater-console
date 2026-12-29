import { expect, test, type Page } from "@playwright/test";
import { card, menu, open } from "./kit";

// Back, forward, reload and two open tabs: every page's filters and forms stay right, and a change is never sent
// twice. Each test leaves the house as it found it.

const shots = process.env.E2E_SHOTS || "";
const rows = (page: Page) => page.getByRole("main").getByRole("button", { name: /^(Hall|Kitchen|Study|Attic)/ });
const search = (page: Page) => page.getByPlaceholder("Search lamps by room, bulb or tag");
function sent(page: Page, end: string) {
  const seen: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET" && r.url().endsWith(end)) seen.push(r.url()); });
  return seen;
}
async function newLamp(page: Page) {
  await page.getByRole("button", { name: "New lamp" }).click();
  const c = card(page);
  await c.getByRole("combobox", { name: "Room" }).fill("attic");
  await c.getByRole("option", { name: "Attic" }).click();
  return c;
}
const name = (page: Page) => card(page).getByTestId("name-preview");

test("filters and words survive Back, Forward and a reload, and the box agrees with the list", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await search(page).fill("kitchen");
  await expect(rows(page)).toHaveCount(1);
  await menu(page).getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Tags", level: 1 })).toBeVisible();
  await page.goBack();
  await expect(search(page)).toHaveValue("kitchen");
  await expect(rows(page)).toHaveCount(1);
  await page.reload();
  await expect(search(page)).toHaveValue("kitchen");
  await page.getByRole("button", { name: "Clear all" }).click();
  await expect(search(page)).toHaveValue("");
  await expect(rows(page)).toHaveCount(3);
  await expect(page).not.toHaveURL(/q=/);
  await page.goForward();
  await expect(page.getByRole("heading", { name: "Tags", level: 1 })).toBeVisible();
  await page.goBack();
  await expect(search(page)).toHaveValue("");
});

test("typing fast, and in the middle of a word, loses no letter and keeps the caret", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await search(page).pressSequentially("kithen lamp");
  await expect(search(page)).toHaveValue("kithen lamp");
  for (let i = 0; i < 8; i++) await page.keyboard.press("ArrowLeft");
  await page.keyboard.type("cc");
  await page.keyboard.press("Backspace");
  await expect(search(page)).toHaveValue("kitchen lamp");
  await expect(page).toHaveURL(/q=kitchen\+lamp/);
});

test("two tabs keep their own filters", async ({ page, context }) => {
  await open(page, "/p/lamps/lamps?q=kitchen");
  const other = await context.newPage();
  await open(other, "/p/lamps/lamps?q=study");
  await page.bringToFront();
  await expect(rows(page)).toHaveCount(1);
  await expect(search(page)).toHaveValue("kitchen");
  await other.reload();
  await expect(search(other)).toHaveValue("study");
});

test("a half-filled form: Back closes it with its page, Forward and the same button bring back what was typed", async ({ page }) => {
  await open(page, "/p/lamps/lamps-overview");
  await page.getByRole("navigation", { name: "Lamps" }).getByRole("link", { name: "Lamps", exact: true }).click();
  await newLamp(page);
  await expect(name(page)).toContainText("attic");
  const before = (await name(page).textContent())!;
  await page.goBack();
  await expect(page).toHaveURL(/lamps-overview/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goForward();
  await page.getByRole("button", { name: "New lamp" }).click();
  await expect(card(page).getByTestId("draft-back")).toBeVisible();
  expect(await name(page).textContent()).toBe(before);
  if (shots) await card(page).screenshot({ path: `${shots}/draft-back-light.png`, animations: "disabled" });
  await card(page).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "New lamp" }).click();
  await expect(card(page).getByTestId("draft-back")).toHaveCount(0);
});

test("a reload asks first while something is typed, and not when nothing is", async ({ page }) => {
  const asked: string[] = [];
  page.on("dialog", (d) => { asked.push(d.type()); void (asked.length === 1 ? d.dismiss() : d.accept()); });
  await open(page, "/p/lamps/lamps");
  await page.reload();
  expect(asked).toEqual([]);
  await newLamp(page);
  await page.evaluate(() => setTimeout(() => window.location.reload(), 0));
  await expect.poll(() => asked).toEqual(["beforeunload"]);
  await expect(name(page)).toContainText("attic");            // stayed, with all of it
  await card(page).getByRole("button", { name: "Cancel" }).click();
  await page.reload();
  expect(asked).toHaveLength(1);
});

test("after a change: Back, Forward and a reload never send it again, nor offer the form again", async ({ page }) => {
  const applies = sent(page, "/apply"), plans = sent(page, "/plan");
  await open(page);
  await menu(page).getByRole("link", { name: "Lamps", exact: true }).click();
  const c = await newLamp(page);
  await c.getByRole("button", { name: "Show the plan" }).click();
  await c.getByRole("button", { name: "Make these changes" }).click();
  await expect(c.getByText(/^Done\./)).toBeVisible();
  await page.reload();
  await expect(rows(page)).toHaveCount(4);
  await page.goBack();
  await page.goForward();
  await expect(rows(page)).toHaveCount(4);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect([plans.length, applies.length]).toEqual([1, 1]);
  await rows(page).filter({ hasText: "Attic" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await card(page).getByLabel("Type attic to confirm").fill("attic");
  await card(page).getByRole("button", { name: "Make these changes" }).click();
  await expect(card(page).getByText(/^Done\./)).toBeVisible();
  await card(page).getByText("Close", { exact: true }).click();
  await expect(rows(page)).toHaveCount(3);
});

test("a chat message being written is there again after Back", async ({ page }) => {
  await open(page, "/p/lamps/chat");
  await page.getByLabel(/^Message to/).fill("Is the hall lamp on?");
  await menu(page).getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Tags", level: 1 })).toBeVisible();
  await page.goBack();
  await expect(page.getByLabel(/^Message to/)).toHaveValue("Is the hall lamp on?");
});

test("two tabs on Tags: a rule removed in one tab shows in the other, and this tab's edit keeps both", async ({ page, context }) => {
  const table = (p: Page) => p.getByRole("table", { name: "Your tags" });
  const add = async (p: Page, key: string) => {
    await p.getByRole("button", { name: "Add a tag" }).click();
    await card(p).getByLabel(/^Name/).fill(key);
    await card(p).getByRole("button", { name: "Save" }).click();
  };
  await open(page, "/settings/tags");
  await add(page, "first-e2e");
  await expect(table(page)).toContainText("first-e2e");
  await add(page, "second-e2e");
  await expect(table(page)).toContainText("second-e2e");
  await page.getByRole("button", { name: "Edit second-e2e" }).click();
  await card(page).getByLabel(/^What it is for/).fill("From the first tab");

  const other = await context.newPage();
  await open(other, "/settings/tags");
  await other.getByRole("button", { name: "Edit first-e2e" }).click();
  await card(other).getByRole("button", { name: "Remove" }).click();
  await card(other).getByRole("button", { name: "Remove" }).click();
  await expect(table(other)).not.toContainText("first-e2e");

  // The change in the other tab reached this tab's page by itself: one Save keeps the removal and this edit.
  await page.bringToFront();
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(table(page)).toContainText("From the first tab");
  await expect(table(page)).not.toContainText("first-e2e");
  await expect(table(other)).toContainText("From the first tab");
  await expect(table(other)).not.toContainText("first-e2e");
  await page.getByRole("button", { name: "Edit second-e2e" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await expect(table(page)).not.toContainText("second-e2e");
  await expect(table(other)).not.toContainText("second-e2e");
});
