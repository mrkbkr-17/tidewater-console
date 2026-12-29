import { expect, test, type Page } from "@playwright/test";
import { card, menu, open, startConsole, stopConsole, TECHNICAL } from "./kit";

// The console's server stops, or the network drops, while a page is open. Here the server
// is really stopped and started again. The page says so wherever the person is on it, keeps what was typed, loads for ever nowhere,
// and goes on by itself. A console started anew has ended every sign-in on purpose, so after a stop the
// page asks for one press on Sign in again; after a dropped network it asks for nothing. Faults of single answers: slow-network.spec.ts and offline-edges.spec.ts.

const shots = process.env.E2E_SHOTS || "";
const main = (page: Page) => page.getByRole("main");
const away = (page: Page) => page.getByTestId("console-away");
const pill = (page: Page) => page.getByTestId("live-pill");
const rules = (page: Page) => page.getByRole("table", { name: "Your tags" });
const SAYS = "The console is not answering";
/** Longer than the page's own check (20 seconds) and its second try. */
const NOTICED = 28_000;
/** The page looks every 5 seconds while the console is away. */
const BACK = 12_000;

// Each worker stops its own console only, so the tests are dealt out over the workers.
test.describe.configure({ timeout: 120_000, mode: "parallel" });
test.afterEach(startConsole);

/** Marks this page, so a reload (which would lose what is typed) is seen. */
const mark = (page: Page) => page.evaluate(() => { (window as unknown as { same?: boolean }).same = true; });
const same = (page: Page) => page.evaluate(() => (window as unknown as { same?: boolean }).same === true);
async function sound(page: Page) {
  await expect(page.locator("body")).not.toContainText(TECHNICAL);
  await expect(main(page).getByText(/^(Still l|L)oading|^Still waiting/)).toHaveCount(0);
}
/** The console is there again: the line is gone, the page asks for the sign-in and says why, and goes on after it. */
async function backAgain(page: Page) {
  await startConsole();
  const prompt = page.getByTestId("sign-in-prompt");
  await expect(prompt).toContainText("The console answers again. When it restarts, everyone has to sign in again.", { timeout: BACK });
  await expect(away(page)).toBeEmpty();
  if (shots) await page.screenshot({ path: `${shots}/console-back.png` });
  const tab = page.context().waitForEvent("page");
  await prompt.getByRole("link", { name: "Sign in again" }).click();
  await tab;
  await expect(prompt).toHaveCount(0, { timeout: 15_000 });
  await expect(away(page)).toBeEmpty();
}
async function shoot(page: Page, name: string) {
  if (!shots) return;
  for (const look of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: look });
    await page.screenshot({ path: `${shots}/${name}-${look}.png` });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: `${shots}/${name}-phone.png` });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ colorScheme: null });
}

for (const [path, there] of [["/", "The hall lamp is off"], ["/services", "Lamps"], ["/p/lamps/lamps", "Hall"], ["/settings/tags", "Owner"]] as const) {
  test(`${path}: nobody touches it; the page says the console is away, keeps what it shows, and is live again after the sign-in`, async ({ page }) => {
    await open(page, path);
    await expect(main(page)).toContainText(there);
    await mark(page);
    await stopConsole();
    await expect(away(page)).toContainText(SAYS, { timeout: NOTICED });
    await expect(pill(page)).toHaveText("Offline");
    await expect(main(page)).toContainText(there);
    await sound(page);
    if (path === "/p/lamps/lamps") await shoot(page, "console-away");
    await backAgain(page);
    await expect(pill(page)).toContainText("Live");
    await expect(main(page)).toContainText(there);
    await expect(main(page).getByRole("alert")).toHaveCount(0, { timeout: BACK });
    await sound(page);
    expect(await same(page)).toBe(true);
  });
}

test("mid-form on Tags: said over the card, typing goes on, a Save says it did not get through, and Save works once it is back", async ({ page }) => {
  await open(page, "/settings/tags");
  await mark(page);
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("stopped-e2e");
  await stopConsole();
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(card(page).getByRole("alert")).toContainText("it is not known whether this was saved");
  await expect(away(page)).toContainText(SAYS, { timeout: 5_000 });
  // In sight over the open card and its dimmed page, and beside it, not on its title or buttons.
  const bar = (await away(page).boundingBox())!, box = (await card(page).boundingBox())!;
  expect(bar.y).toBeGreaterThanOrEqual(0);
  expect(bar.y + bar.height).toBeLessThanOrEqual(box.y);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => { const [b, c] = [(await away(page).boundingBox())!, (await card(page).boundingBox())!]; return b.y + b.height <= c.y; }).toBe(true);
  await page.setViewportSize({ width: 1280, height: 800 });
  await shoot(page, "console-away-form");
  await card(page).getByLabel(/^What it is for/).fill("Typed while it was away");
  await expect(card(page).getByText("Saving…")).toHaveCount(0);
  await backAgain(page);
  await expect(card(page).getByLabel(/^Name/)).toHaveValue("stopped-e2e");
  await expect(card(page).getByLabel(/^What it is for/)).toHaveValue("Typed while it was away");
  await expect(page.getByRole("table", { name: "Your tags", includeHidden: true })).not.toContainText("stopped-e2e");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(rules(page)).toContainText("stopped-e2e");
  expect(await same(page)).toBe(true);
  await page.getByRole("button", { name: "Edit stopped-e2e" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await expect(rules(page)).not.toContainText("stopped-e2e");
});

test("mid-form of a tool: the form outlives the stop and the start, and its plan then comes", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  const c = card(page);
  await c.getByRole("combobox", { name: "Room" }).fill("attic");
  await c.getByRole("option", { name: "Attic" }).click();
  await stopConsole();
  await c.getByRole("button", { name: "Show the plan" }).click();
  await expect(c.getByRole("alert")).toContainText("Could not reach the console.");
  await expect(away(page)).toContainText(SAYS, { timeout: 5_000 });
  await backAgain(page);
  await expect(c.getByRole("combobox", { name: "Room" })).toHaveValue(/attic/i);
  await c.getByRole("button", { name: "Show the plan" }).click();
  await expect(c.getByLabel("The plan")).toContainText("Add a lamp in the attic");
  await c.getByRole("button", { name: "Cancel" }).click();
});

test("a chat message half written is still there, and goes once the console is back", async ({ page }) => {
  await open(page, "/p/lamps/chat");
  const box = main(page).getByRole("textbox", { name: /^Message to/ });
  await box.fill("Are the lamps on?");
  await stopConsole();
  await main(page).getByRole("button", { name: "Send" }).click();
  await expect(main(page).getByRole("alert").first()).toContainText("Could not reach the console.");
  await expect(main(page).getByText(/^Waiting for a reply/)).toHaveCount(0);
  await expect(box).toHaveValue("Are the lamps on?");
  await backAgain(page);
  await expect(box).toHaveValue("Are the lamps on?");
  await main(page).getByRole("button", { name: "Send" }).click();
  await expect(box).toHaveValue("");
});

test("to a page never opened before while the console is away: it opens by itself, and what was typed on the first page is still there", async ({ page }) => {
  await open(page, "/settings/tags");
  await mark(page);
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("kept-e2e");
  await stopConsole();
  const go = (path: string) => page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, path);
  await go("/app/settings/naming");
  await expect(away(page)).toContainText(SAYS, { timeout: 5_000 });
  await expect(menu(page)).toBeVisible();
  await backAgain(page);
  await expect(main(page).getByRole("heading", { level: 1 })).toHaveText("Naming", { timeout: BACK });
  await go("/app/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await expect(card(page).getByLabel(/^Name/)).toHaveValue("kept-e2e");
  expect(await same(page)).toBe(true);
  await card(page).getByRole("button", { name: "Cancel" }).click();
});

for (const [path, title] of [["/services", /Services/], ["/settings/updates", "Updates"], ["/settings/tools/lamps", /Lamps/], ["/p/lamps/lamps-overview", /Lamp/]] as const) {
  test(`from Home to ${path}, with none of its code here yet, while the console is away: it opens once the console is back`, async ({ page }) => {
    await open(page);
    await mark(page);
    await stopConsole();
    await page.evaluate((to) => { history.pushState({}, "", to); dispatchEvent(new PopStateEvent("popstate")); }, "/app" + path);
    await expect(away(page)).toContainText(SAYS, { timeout: 5_000 });
    await page.waitForTimeout(6_000); // tried again meanwhile
    await expect(main(page)).not.toContainText("could not be loaded");
    await backAgain(page);
    await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(title, { timeout: BACK });
    await sound(page);
    expect(await same(page)).toBe(true);
  });
}

test("the network drops mid-form: said at once, not at the next check, and over by itself as soon as it is back", async ({ page, context }) => {
  await open(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("offline-e2e");
  await context.setOffline(true);
  await expect(away(page)).toContainText(SAYS, { timeout: 5_000 });
  await context.setOffline(false);
  await expect(away(page)).not.toContainText(SAYS, { timeout: BACK });
  await expect(page.getByTestId("sign-in-prompt")).toHaveCount(0);
  await expect(card(page).getByLabel(/^Name/)).toHaveValue("offline-e2e");
  await card(page).getByRole("button", { name: "Cancel" }).click();
});

test("the console stops before a page is there: Try again never lands on the browser's own error page, and the page opens by itself", async ({ page }) => {
  await page.route(/\/api\/v1\//, (r) => r.abort("connectionreset"));
  await page.goto("/app/settings/tags");
  const problem = page.getByTestId("me-problem");
  await expect(problem).toContainText("The console could not reach its server");
  await mark(page);
  await stopConsole();
  await page.unroute(/\/api\/v1\//);
  await problem.getByRole("button").click();
  await expect(problem).toContainText("That did not work either", { timeout: 10_000 });
  expect(await same(page)).toBe(true);
  await startConsole();
  await expect(rules(page)).toBeVisible({ timeout: BACK });
});
