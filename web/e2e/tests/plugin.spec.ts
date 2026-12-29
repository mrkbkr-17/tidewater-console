import { expect, test, type Page } from "@playwright/test";
import { card, menu, open } from "./kit";

// A plug-in's own section, drawn from the made-up Lamps tool: list, search, detail card, links, a form, plan,
// confirm, apply, a refusal beside its field, Needs you, Chat. Each test leaves the house as it found it.

const rows = (page: Page) => page.getByRole("main").getByRole("button", { name: /^(Hall|Kitchen|Study|Attic)/ });

test("the list shows every lamp, and the search box narrows it", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await expect(page.getByRole("heading", { name: "Lamps", level: 1 })).toBeVisible();
  await expect(page.getByText("Every lamp in the made-up house.")).toBeVisible();
  await expect(rows(page)).toHaveCount(3);
  await page.getByPlaceholder("Search lamps by room, bulb or tag").fill("kitchen");
  await expect(rows(page)).toHaveCount(1);
  await expect(page.getByText(/1 of 3 lamps/)).toBeVisible();
  // The search is kept in the address, so a reload or a shared link shows the same rows.
  await expect(page).toHaveURL(/q=kitchen/);
  await page.reload();
  await expect(rows(page)).toHaveCount(1);
});

test("a row opens its card; a link in it opens the next card with Back", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await rows(page).filter({ hasText: "Study" }).click();
  await expect(card(page)).toContainText("lamp-study-01");
  await expect(card(page).getByRole("button", { name: "Switch off" })).toBeVisible();
  await card(page).getByText("How to reach it").click();
  await expect(card(page)).toContainText("lamp://house/study");
  await card(page).getByRole("button", { name: /Back/ }).click();
  await expect(card(page)).toContainText("lamp-study-01");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("New lamp: form, plan, confirm, apply; then remove it with its name typed", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  const c = card(page);
  await c.getByRole("combobox", { name: "Room" }).fill("attic");
  await c.getByRole("option", { name: "Attic" }).click();
  await c.getByRole("button", { name: "Show the plan" }).click();
  await expect(c.getByLabel("The plan")).toContainText("Add a lamp in the attic");
  await expect(c.getByText("Nothing changes until you confirm.")).toBeVisible();
  await c.getByRole("button", { name: "Make these changes" }).click();
  await expect(c.getByText("Done. Read back after the change: as planned.")).toBeVisible();
  await c.getByText("Close", { exact: true }).click();
  await expect(rows(page)).toHaveCount(4);

  await rows(page).filter({ hasText: "Attic" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  const confirm = card(page).getByRole("button", { name: "Make these changes" });
  await expect(confirm).toBeDisabled();
  await card(page).getByLabel("Type attic to confirm").fill("attic");
  await expect(confirm).toBeEnabled();
  await confirm.click();
  await expect(card(page).getByText(/^Done\./)).toBeVisible();
  await card(page).getByText("Close", { exact: true }).click();
  await expect(rows(page)).toHaveCount(3);
});

test("a refused plan says why beside the field, in plain words", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  const c = card(page);
  await c.getByRole("combobox", { name: "Room" }).fill("kitchen");
  await c.getByRole("option", { name: /kitchen/i }).first().click();
  await c.getByRole("button", { name: "Show the plan" }).click();
  await expect(c.getByText("that room has a lamp already")).toBeVisible();
  await expect(c.getByRole("button", { name: "Make these changes" })).toHaveCount(0);
});

test("Needs you on Home: answer, plan, apply, and the question goes away", async ({ page }) => {
  await open(page);
  await expect(page.getByText("The hall lamp is off")).toBeVisible();
  const waiting = async () => Number.parseInt((await menu(page).getByLabel(/waiting/).getAttribute("aria-label"))!, 10);
  await expect(page.getByText("This month will likely go over budget")).toBeVisible();   // another tool's line comes a moment later, and counts too
  const before = await waiting();
  await page.getByRole("button", { name: "See the options: The hall lamp is off" }).click();
  await page.getByRole("button", { name: "Answer" }).click();
  const c = card(page).last();
  await expect(c.getByLabel("The plan")).toContainText("Switch the hall lamp on");
  await c.getByRole("button", { name: "Make these changes" }).click();
  await expect(c.getByText(/^Done\./)).toBeVisible();
  await c.getByText("Close", { exact: true }).click();
  await expect(page.getByText("The hall lamp is off")).toHaveCount(0);
  await expect.poll(waiting).toBe(before - 1);   // what the console adds itself still stands there

  // Put the house back: switch the hall lamp off from its card.
  await open(page, "/p/lamps/lamps");
  await rows(page).filter({ hasText: "Hall" }).click();
  await card(page).getByRole("button", { name: "Switch off" }).click();
  await card(page).getByRole("button", { name: "Make these changes" }).click();
  await expect(card(page).getByText(/^Done\./)).toBeVisible();
  await card(page).getByText("Close", { exact: true }).click();
  await open(page);
  await expect(page.getByText("The hall lamp is off")).toBeVisible();
});

test("Chat: a message gets the helper's answer", async ({ page }) => {
  await open(page, "/p/lamps/chat");
  await expect(page.getByText("Which bulbs should the next order be?")).toBeVisible();
  const words = `Hello lamps ${Date.now()}`;
  const talk = page.getByRole("list", { name: "Conversation" });
  await page.getByRole("textbox", { name: /^Message to/ }).fill(words);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(talk.getByText(words)).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^Message to/ })).toHaveValue("");
  await expect(talk.getByText("This is the sample house. Try answering the bulbs question.").last()).toBeVisible();
});
