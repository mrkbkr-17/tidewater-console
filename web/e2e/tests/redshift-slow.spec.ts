import { expect, test, type Page } from "@playwright/test";
import { card, open } from "./kit";

// Redshift > Queries > Why is it slow today, and the queries that took longest, on the sample's made-up tool, wide and on a phone, in every state.
// E2E_SHOTS=<folder> keeps a picture of each.
const shots = process.env.E2E_SHOTS || "";
const fits = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "nothing is wider than the screen").toBeLessThanOrEqual(0);
  if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
};
const P = "/p/redshift/redshift-activity", S = P + "/slow", L = S + "/queries";

for (const width of [1280, 390]) {
  test(`both screens and their states at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const says: [string, string, RegExp][] = [
      ["tab", P, /Queries are waiting in line/], ["wait", S, /Queries are waiting in line/], ["heavy", S + "?example=heavy", /One heavy query slows down/],
      ["tidy", S + "?example=tidy", /Three tables need tidying/], ["calm", S + "?example=calm", /It is not slow now/], ["empty", S + "?example=empty", /No one has used it today/],
      ["wrong", S + "?example=wrong", /can’t see everyone’s queries/], ["paused", S + "?example=paused", /reporting is paused/],
      ["list", L, /Showing 1 to 8 of 1,316/], ["list-empty", L + "?example=empty", /Nothing took long today/], ["list-wrong", L + "?example=wrong", /can’t see everyone’s queries/],
    ];
    for (const [name, path, words] of says) {
      await page.goto("/app" + path);
      await expect(page.getByText(words).first()).toBeVisible();
      await fits(page, `${name}-${width}`);
    }
  });
}

for (const width of [1280, 390]) {
  test(`the line on the Overview leads there at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const [day, words] of [["heavy", "One heavy query slows down the others"], ["tidy", "Three tables need tidying"], ["", "Queries are waiting in line"]]) {
      await page.goto(`/app/p/redshift/redshift-overview${day && `?example=${day}`}`);
      await expect(page.getByTestId("note-box")).toContainText(words);
      await fits(page, `overview-${day || "wait"}-${width}`);
    }
    const box = (await page.getByTestId("note-box").boundingBox())!, link = page.getByRole("link", { name: "Why is it slow today?" }), at = (await link.boundingBox())!;
    expect(at.x > box.x + box.width / 2).toBe(width > 1000);   // at the right, and under the words on a phone
    await link.click();
    await expect(page.getByRole("heading", { level: 1, name: "Why is it slow today?" })).toBeVisible();
    await page.goto("/app/p/redshift/redshift-overview?example=calm");
    await expect(page.getByText("$73.06")).toBeVisible();
    await expect(page.getByTestId("note-box")).toHaveCount(0);
  });
}

test("extra capacity is turned on after its plan, and undone", async ({ page }) => {
  await open(page, P);
  await page.getByRole("link", { name: "Why is it slow" }).click();
  await page.getByRole("button", { name: "See the plan: Let extra capacity help at busy times" }).click();
  await expect(card(page).getByText("What will not change")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/plan-1280.png` });
  await card(page).getByRole("button", { name: "Turn on extra capacity" }).click();
  await expect(card(page).getByText(/Extra capacity is on/)).toBeVisible();
  await card(page).getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: "Undo: Let extra capacity help at busy times" }).click();
  await card(page).getByRole("button", { name: "Undo it" }).click();
  await card(page).getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(page.getByRole("button", { name: "See the plan: Let extra capacity help at busy times" })).toBeVisible();
});

test("what is on keeps its Undo in every state, grey while AWS cannot be read", async ({ page }) => {
  await open(page, S);
  await page.getByRole("button", { name: /^See the plan: Let extra capacity/ }).click();
  await card(page).getByRole("button", { name: "Turn on extra capacity" }).click();
  await card(page).getByRole("button", { name: "Close", exact: true }).last().click();
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const day of ["calm", "empty", "wrong", "paused", "unread"]) {
      await page.goto(`/app${S}?example=${day}`);
      const undo = page.getByRole("button", { name: /^Undo: Extra capacity/ });
      await expect(undo).toBeEnabled({ enabled: day !== "unread" });
      if (day === "unread") await expect(page.getByText(/You can’t undo it now/)).toBeVisible();
      await fits(page, `on-${day}-${width}`);
    }
  }
  await page.goto("/app" + S + "?example=calm");
  await page.getByRole("button", { name: /^Undo: Extra capacity/ }).click();
  await card(page).getByRole("button", { name: "Undo it" }).click();
  await card(page).getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(page.getByRole("button", { name: /^Undo/ })).toHaveCount(0);
});

test("the message is written, and a query is found and opened", async ({ page }) => {
  await open(page, S + "?example=heavy");
  await page.getByRole("button", { name: /^Write the message/ }).click();
  await expect(card(page).getByLabel("You can change it before you copy it")).toHaveValue(/41 minutes/);
  if (shots) await page.screenshot({ path: `${shots}/message-1280.png` });
  await card(page).getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("link", { name: "See all" }).click();
  await page.getByRole("searchbox").fill("planner-03");
  await expect(page).toHaveURL(/example=heavy&search=planner-03/);
  await page.getByRole("button", { name: "Details: planner-03, 48299120" }).click();
  await expect(card(page).getByText("Has run for")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/query-1280.png` });
  await card(page).getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("searchbox").fill("");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByText(/Showing 9 to 16 of/)).toBeVisible();
});
