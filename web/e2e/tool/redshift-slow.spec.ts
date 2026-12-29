import { expect, test } from "@playwright/test";

// The real Redshift's own sample beside this console (scripts/tool-look.sh): Why is it slow today, and the queries behind it, in every state.
const shots = process.env.E2E_SHOTS || process.env.TOOL_SHOTS || "";
const S = "/app/p/redshift/redshift-activity/slow";

for (const width of [1280, 390]) {
  test(`every state at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const says: [string, string, RegExp][] = [
      ["tab", S.replace("/slow", ""), /Queries are waiting in line/], ["wait", S, /Queries are waiting in line/], ["heavy", S + "?example=heavy", /One heavy query/], ["tidy", S + "?example=tidy", /need tidying\./],
      ["calm", S + "?example=calm", /It is not slow now/], ["empty", S + "?example=empty", /No one has used it today/], ["wrong", S + "?example=wrong", /can’t see everyone’s queries/],
      ["paused", S + "?example=paused", /is paused\./], ["list", S + "/queries", /Showing 1 to 8 of/], ["list-empty", S + "/queries?example=empty", /Nothing took long today/],
    ];
    for (const [name, path, words] of says) {
      await page.goto(path);
      await expect(page.getByText(words).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: `${shots}/real-${name}-${width}.png`, fullPage: true });
    }
  });
}

test("a plan, a yes and an undo; a query; the form that starts a paused one", async ({ page }) => {
  await page.goto(S);
  await page.getByRole("button", { name: /^See the plan: Let extra capacity/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn on extra capacity" }).click();
  await expect(page.getByRole("dialog").getByText(/Extra capacity is on/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("button", { name: /^Undo: Let extra/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Undo it" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();
  await page.getByRole("link", { name: "See all" }).click();
  await page.getByRole("button", { name: /^Details/ }).first().click();
  await expect(page.getByRole("dialog").getByText("Why it took long")).toBeVisible();
  await page.goto(S + "?example=paused");
  await page.getByRole("button", { name: "Start it" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  if (shots) await page.screenshot({ path: `${shots}/real-start-1280.png` });
});

test("what is on keeps its Undo in every state, grey while AWS cannot be read", async ({ page }) => {
  await page.goto(S);
  await page.getByRole("button", { name: /^See the plan: Let extra capacity/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Turn on extra capacity" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();
  const undo = page.getByRole("button", { name: /^Undo: Extra capacity/ });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const day of ["calm", "empty", "paused", "unread"]) {
      await page.goto(`${S}?example=${day}`);
      await expect(undo).toBeEnabled({ enabled: day !== "unread" });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      if (shots) await page.screenshot({ path: `${shots}/real-on-${day}-${width}.png`, fullPage: true });
    }
  }
  await page.goto(S + "?example=calm");
  await undo.click();
  await page.getByRole("dialog").getByRole("button", { name: "Undo it" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).last().click();
  await expect(undo).toHaveCount(0);
});
