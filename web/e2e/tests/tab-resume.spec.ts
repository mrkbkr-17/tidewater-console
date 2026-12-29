import net from "node:net";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { card, open, TECHNICAL } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// A tab left asleep, a laptop that slept, a network that went and came back. The sleep: the
// computer's clock is hours on, no timer has run meanwhile, and the browser says nothing about it, as when a laptop wakes with the tab in view.

const shots = process.env.E2E_SHOTS || "";
const HOURS = 9 * 3_600_000;
const TAGS = /api\/v1\/settings\/tags$/;
const pill = (page: Page) => page.getByTestId("live-pill");
const prompt = (page: Page) => page.getByTestId("sign-in-prompt");
const rules = (page: Page) => page.getByRole("table", { name: "Your tags" });
const lamps = (page: Page) => page.getByRole("main").getByRole("button", { name: /^(Hall|Kitchen|Study|Attic)/ });

/** Open a page whose clock can be moved. */
async function start(page: Page, path: string) {
  await page.clock.install();
  await open(page, path);
  await expect(pill(page)).toContainText("Live");
}
const sleep = async (page: Page) => page.clock.setSystemTime(await page.evaluate(() => Date.now()) + HOURS);

/** Someone else, in a browser of their own (no word reaches this tab by itself). */
async function elsewhere(browser: Browser, what: (page: Page) => Promise<void>) {
  const context = await browser.newContext();
  try { await what(await context.newPage()); } finally { await context.close(); }
}
async function addRule(page: Page, key: string) {
  await open(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill(key);
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect(rules(page)).toContainText(key);
}
async function removeRule(page: Page, key: string) {
  await open(page, "/settings/tags");
  await page.getByRole("button", { name: `Edit ${key}` }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await expect(rules(page)).not.toContainText(key);
}
async function planAttic(page: Page) {
  await page.getByRole("button", { name: "New lamp" }).click();
  const c = card(page);
  await c.getByRole("combobox", { name: "Room" }).fill("attic");
  await c.getByRole("option", { name: "Attic" }).click();
  await c.getByRole("button", { name: "Show the plan" }).click();
  await expect(c.getByLabel("The plan")).toContainText("Add a lamp in the attic");
  return c;
}
async function removeAttic(page: Page) {
  await open(page, "/p/lamps/lamps");
  await lamps(page).filter({ hasText: "Attic" }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await card(page).getByLabel("Type attic to confirm").fill("attic");
  await card(page).getByRole("button", { name: "Make these changes" }).click();
  await expect(card(page).getByText(/^Done\./)).toBeVisible();
  await card(page).getByText("Close", { exact: true }).click();
  await expect(lamps(page)).toHaveCount(3);
}

test("a laptop that slept with the tab in view: the page says from when it is, then shows what is there now", async ({ page, browser }) => {
  await start(page, "/settings/tags");
  await elsewhere(browser, (other) => addRule(other, "asleep-e2e"));
  await expect(rules(page)).not.toContainText("asleep-e2e");
  let go = () => {};
  const held = new Promise<void>((r) => { go = r; });
  await page.route("**/api/v1/**", async (r) => { await held; await r.continue(); });
  await sleep(page);
  await expect(pill(page)).toContainText(/^As of /, { timeout: 8_000 });
  await expect(rules(page)).toBeVisible();
  await expect(page.getByRole("main").getByText(/^Loading/)).toHaveCount(0);
  if (shots) {
    for (const look of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: look });
      await page.screenshot({ path: `${shots}/tab-resume-${look}.png` });
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: `${shots}/tab-resume-phone.png` });
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  go();
  await expect(rules(page)).toContainText("asleep-e2e");
  await expect(pill(page)).toContainText("Live");
  await elsewhere(browser, (other) => removeRule(other, "asleep-e2e"));
});

test("a page still loading when the laptop slept is asked for again, not waited for", async ({ page }) => {
  await start(page, "/");
  let asked = 0;
  await page.route(TAGS, async (r) => { if (++asked > 1) await r.continue(); }); // the first never gets an answer
  await page.goto("/app/settings/tags");
  await expect(page.getByRole("main").getByText(/^Loading/)).toBeVisible();
  await expect.poll(() => asked).toBe(1);
  await sleep(page);
  await expect(rules(page)).toBeVisible({ timeout: 8_000 });
  await expect(page.getByRole("main").getByText(/^Loading|^Still loading/)).toHaveCount(0);
  expect(asked).toBe(2);
});

test("a save on its way when the laptop slept: sent once, no Saving for ever, and the page finds it", async ({ page }) => {
  await start(page, "/settings/tags");
  let sent = 0;
  await page.route(TAGS, async (r) => {
    if (r.request().method() === "GET") return r.continue();
    sent++;
    await r.fetch(); // it arrived; its answer never does
  });
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("saving-e2e");
  await card(page).getByRole("button", { name: "Save" }).click();
  await expect.poll(() => sent).toBe(1);
  await sleep(page);
  await page.waitForTimeout(6_000); // the page has seen that it slept
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await page.clock.runFor(31_000);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(rules(page)).toContainText("saving-e2e");
  expect(sent).toBe(1);
  await page.unroute(TAGS);
  await removeRule(page, "saving-e2e");
});

test("a change on its way when the laptop slept: the card stops working, says it is not known, and nothing is sent again", async ({ page }) => {
  await start(page, "/p/lamps/lamps");
  let sent = 0;
  await page.route(/plugins\/lamps\/apply$/, async (r) => { sent++; await r.fetch(); });
  const c = await planAttic(page);
  await c.getByRole("button", { name: "Make these changes" }).click();
  await expect(c.getByRole("button", { name: "Making the changes…" })).toBeVisible();
  await sleep(page);
  await page.waitForTimeout(6_000);
  await page.clock.runFor(31_000);
  await expect(c.getByText(/The change may still go through: look again before you redo it/)).toBeVisible();
  await expect(page.getByText("Making the changes…")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText(TECHNICAL);
  // The page behind it was read again and shows that it did go through.
  await expect(page.getByRole("main", { includeHidden: true })).toContainText("Attic");
  await page.waitForTimeout(2_000);
  expect(sent).toBe(1);
  await page.unroute(/plugins\/lamps\/apply$/);
  await removeAttic(page);
});

test("the network is still away when the laptop wakes, then back: no failure is shown, the page is brought up to date", async ({ page, context, browser }) => {
  await start(page, "/settings/tags");
  await elsewhere(browser, (other) => addRule(other, "wifi-e2e"));
  const said: string[] = [];
  await page.exposeFunction("tellTest", (t: string) => { said.push(t); });
  await page.evaluate(() => new MutationObserver(() => {
    const t = document.body.innerText;
    if (/Could not reach|could not reach|Offline/.test(t)) (window as unknown as { tellTest: (t: string) => void }).tellTest(t);
  }).observe(document.body, { subtree: true, childList: true, characterData: true }));
  // Gone before the sleep, the page would have said so then, rightly: here the browser finds out as it wakes.
  await sleep(page);
  await context.setOffline(true);
  await expect(pill(page)).toContainText(/^As of /, { timeout: 8_000 });
  await page.waitForTimeout(4_000);
  await context.setOffline(false);
  await expect(rules(page)).toContainText("wifi-e2e");
  await expect(pill(page)).toContainText("Live");
  expect(said).toEqual([]);
  await elsewhere(browser, (other) => removeRule(other, "wifi-e2e"));
});

test("the network stays away after the wake: the page says so, keeps what it shows, and comes back by itself", async ({ page, context }) => {
  test.setTimeout(60_000);
  await start(page, "/settings/tags");
  await context.setOffline(true);
  await sleep(page);
  await expect(pill(page)).toHaveText("Offline", { timeout: 30_000 });
  await expect(rules(page)).toContainText("Owner");
  await context.setOffline(false);
  await expect(pill(page)).toContainText("Live", { timeout: 20_000 });
  await expect(page.getByTestId("console-away")).toBeEmpty();
});

test("the sign-in ended while the laptop slept: said once, and after signing in the page goes on with nothing left waiting", async ({ page, context }) => {
  await start(page, "/");
  await expect(page.getByText("The hall lamp is off")).toBeVisible();
  await context.clearCookies({ name: "tw_console" });
  await sleep(page);
  await expect(prompt(page)).toBeVisible({ timeout: 8_000 });
  await page.waitForTimeout(3_000);
  await expect(prompt(page)).toHaveCount(1);
  await expect(page.getByText("Your sign-in has ended")).toHaveCount(1);
  await expect(page.getByRole("alert")).toHaveCount(0);
  const tab = context.waitForEvent("page");
  await prompt(page).getByRole("link", { name: "Sign in again" }).click();
  await tab;
  await expect(prompt(page)).toHaveCount(0, { timeout: 15_000 });
  await expect(pill(page)).toContainText("Live");
  await expect(page.getByRole("main").getByText(/^Loading/)).toHaveCount(0);
  // A late answer from before the sign-in does not ask a second time.
  await page.waitForTimeout(3_000);
  await expect(prompt(page)).toHaveCount(0);
});

/** The console behind a line that is cut each time a change's answer is on its way, `cuts` times. */
async function badLine(baseURL: string, change: RegExp, cuts: number) {
  const to = new URL(baseURL);
  let sent = 0;
  const line = net.createServer((near) => {
    const far = net.connect(Number(to.port), to.hostname);
    let cut = false;
    near.on("data", (d) => {
      if (change.test(d.toString("latin1").split("\r\n", 1)[0])) cut = ++sent <= cuts;
      far.write(d);
    });
    far.on("data", (d) => { if (cut) { near.resetAndDestroy(); far.destroy(); } else near.write(d); });
    for (const [a, b] of [[near, far], [far, near]]) { a.on("error", () => b.destroy()); a.on("close", () => b.destroy()); }
  });
  await new Promise<void>((go) => line.listen(0, "127.0.0.1", go));
  return { at: `http://127.0.0.1:${(line.address() as net.AddressInfo).port}`, sent: () => sent, end: () => line.close() };
}

test("the browser sends a change again by itself when the line is cut: it is made once, and the page says Done", async ({ page, baseURL }) => {
  const line = await badLine(baseURL!, /^POST \S*\/plugins\/lamps\/apply /, 2);
  try {
    await page.goto(line.at + "/app/p/lamps/lamps");
    const c = await planAttic(page);
    // The browser sends again only over a line it had open already, so there are enough of them for every cut.
    await page.evaluate(() => Promise.all(Array.from({ length: 6 }, () => fetch("/healthz", { cache: "no-store" }).then((r) => r.text()))));
    await c.getByRole("button", { name: "Make these changes" }).click();
    // Made twice, the tool would have answered that the room has a lamp already.
    await expect(c.getByText("Done. Read back after the change: as planned.")).toBeVisible();
    expect(line.sent()).toBe(3);
    await c.getByText("Close", { exact: true }).click();
    await expect(lamps(page)).toHaveCount(4);
  } finally { line.end(); }
  await removeAttic(page);
});
