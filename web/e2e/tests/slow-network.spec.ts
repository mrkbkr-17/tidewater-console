import { expect, test, type Page, type Route } from "@playwright/test";
import { card, menu, open, TECHNICAL } from "./kit";

// A slow or flaky network between the browser and the console: files and answers that are late,
// dropped or never come. At every moment the page says something: loading, slow, or a plain reason with a way on.
// The faults are made in the browser, so the console and the other tests are untouched.

const shots = process.env.E2E_SHOTS || "";
const main = (page: Page) => page.getByRole("main");
const start = (page: Page) => page.locator("#starting");
const API = /\/api\/v1\//;
const PAGES: [string, string][] = [["/", "Home"], ["/services", "Services"], ["/p/lamps/lamps", "a tool's list"], ["/p/lamps/lamps-overview", "a tool's overview"],
  ["/p/lamps/chat", "a chat"], ["/settings/tags", "Tags"], ["/settings/naming", "Naming"], ["/settings/updates", "Updates"], ["/settings/tools/lamps", "a tool's settings"]];

/** Hold every matching request until let go. */
async function hold(page: Page, what: RegExp) {
  const waiting: Route[] = [];
  let held = true;
  await page.route(what, (r) => { if (held) waiting.push(r); else void r.continue(); });
  return async () => { held = false; await Promise.all(waiting.splice(0).map((r) => r.continue().catch(() => {}))); };
}
async function throttle(page: Page, latency: number, kbits: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.emulateNetworkConditions", { offline: false, latency, downloadThroughput: kbits * 128, uploadThroughput: kbits * 128 });
}
/** To another page inside the app, as a press in the menu does (no new load of the app). */
const toPage = (page: Page, to: string) => page.evaluate((path) => { history.pushState({}, "", path); dispatchEvent(new PopStateEvent("popstate")); }, to);
/** Nothing technical, and never an empty page. */
async function sound(page: Page) {
  await expect(page.locator("body")).not.toContainText(TECHNICAL);
  // innerText: only what can be seen.
  await expect.poll(async () => (await page.locator("body").innerText()).trim()).not.toBe("");
}

test("a slow line (400 ms, 400 kbit/s): words on the screen long before the console is there, then it opens", async ({ page }) => {
  test.setTimeout(90_000);
  await throttle(page, 400, 400);
  await page.goto("/app/", { waitUntil: "commit" });
  await expect(start(page)).toBeVisible({ timeout: 5_000 });
  await expect(start(page)).toContainText("Loading the console…");
  await expect(start(page)).toContainText("Still loading the console. The connection is slow", { timeout: 15_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText(/^Good /, { timeout: 60_000 });
  await expect(start(page)).toHaveCount(0);
});

/** Every code file a page fetches when it is opened, but its own (`own`): the ones it shares with other pages. The start page's are
 *  there already. `drops`: which of the fetches fail, counted from 1. */
async function dropShared(page: Page, own: RegExp, drops: (n: number) => boolean) {
  const seen = { dropped: [] as string[], loads: 0 };
  let n = 0;
  await page.route(/assets\/[^/]*\.js/, (r) => {
    const url = r.request().url(), start = /assets\/index-/.test(url);
    if (start || own.test(url) || !drops(++n)) return r.continue();
    seen.dropped.push(url);
    return r.abort("connectionreset");
  });
  page.on("load", () => { seen.loads++; });
  return seen;
}
const TRIES = "tw_page_code_tries";

test("a file that pages share, dropped once: the window reloads once by itself and the page opens at its address", async ({ page }) => {
  await open(page);
  const seen = await dropShared(page, /assets\/Plugin-/, (n) => n === 1);
  await toPage(page, "/app/p/lamps/lamps?q=desk");
  await expect.poll(() => seen.loads).toBe(1);
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await expect(main(page)).not.toContainText("could not be loaded");
  expect(seen.dropped).toHaveLength(1);
  expect(page.url()).toContain("/app/p/lamps/lamps?q=desk");
  await expect(menu(page)).toBeVisible();
  await page.waitForTimeout(1_000);
  expect(seen.loads).toBe(1);
});

test("a file that pages share, dropped always: one reload, then the words with Reload, also going back and forth", async ({ page }) => {
  await open(page);
  const seen = await dropShared(page, /assets\/(Plugin|Tags)-/, () => true);
  for (const to of ["/app/p/lamps/lamps", "/app/settings/tags", "/app/p/lamps/lamps", "/app/settings/tags"]) {
    await toPage(page, to);
    await expect(main(page).getByRole("alert")).toContainText("This page could not be loaded", { timeout: 15_000 });
    await expect(main(page).getByRole("button", { name: "Reload" })).toBeVisible();
    expect(seen.loads).toBe(1);
  }
  expect(await page.evaluate((k) => sessionStorage.getItem(k), TRIES)).toContain("Plugin");
});

test("a file dropped while something typed on another page waits there: no reload, and what was typed is kept", async ({ page }) => {
  await open(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await card(page).getByLabel(/^Name/).fill("kept-e2e");
  let loads = 0;
  page.on("load", () => { loads++; });
  await page.route(/assets\/Naming-[^/]*\.js/, (r) => r.abort("connectionreset"));
  await toPage(page, "/app/settings/naming");
  await expect(main(page).getByRole("alert")).toContainText("This page could not be loaded");
  await toPage(page, "/app/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).click();
  await expect(card(page).getByLabel(/^Name/)).toHaveValue("kept-e2e");
  expect(loads).toBe(0);
});

for (const [name, what] of [["the app's style sheet", /assets\/index-[^/]*\.css/], ["a buyer's theme", /theme\.css/], ["the app's code", /assets\/index-[^/]*\.js/]] as const) {
  test(`${name} held back: the page says so instead of staying blank, and opens once it comes`, async ({ page }) => {
    const go = await hold(page, what);
    await page.goto("/app/", { waitUntil: "commit" });
    await expect(start(page)).toContainText("Still loading the console", { timeout: 9_000 });
    await expect(start(page).getByRole("button", { name: "Try again" })).toBeVisible();
    // Really painted, not only in the document: a slow sheet in the head keeps the screen white.
    expect(await page.evaluate(() => performance.getEntriesByType("paint").length)).toBeGreaterThan(0);
    if (shots && name === "the app's code") {
      for (const look of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: look });
        await page.screenshot({ path: `${shots}/slow-network-start-${look}.png` });
      }
    }
    await go();
    await expect(menu(page)).toBeVisible();
  });
}

test("the app's code dropped: a plain sentence and Try again, which opens the console", async ({ page }) => {
  await page.route(/assets\/index-[^/]*\.js/, (r) => r.abort("connectionreset"));
  await page.goto("/app/settings/tags");
  await expect(start(page)).toContainText("The console could not be loaded. Check the connection and try again.");
  await sound(page);
  await page.unroute(/assets\/index-[^/]*\.js/);
  await start(page).getByRole("button", { name: "Try again" }).click();
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
});

test("the style sheet dropped once is fetched again by itself", async ({ page }) => {
  let n = 0;
  await page.route(/assets\/index-[^/]*\.css/, (r) => (++n === 1 ? r.abort("connectionreset") : r.continue()));
  await open(page);
  await expect.poll(() => n).toBe(2);
  await expect.poll(() => page.evaluate(() => [...document.styleSheets].some((s) => /assets\/index-/.test(s.href || "")))).toBe(true);
});

test("one page's code: late, it says loading then slow; dropped, it says so with Reload; the menu works", async ({ page }) => {
  await open(page);
  const code = /assets\/Tags-[^/]*\.js/;
  const go = await hold(page, code);
  await toPage(page, "/app/settings/tags");
  await expect(main(page)).toContainText("Loading the page…");
  await expect(main(page)).toContainText("Still loading the page", { timeout: 9_000 });
  await go();
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await page.unroute(code);
  await page.route(/assets\/Naming-[^/]*\.js/, (r) => r.abort("connectionreset"));
  await toPage(page, "/app/settings/naming");
  await expect(main(page).getByRole("alert")).toContainText("This page could not be loaded");
  await page.unroute(/assets\/Naming-[^/]*\.js/);
  await main(page).getByRole("button", { name: "Reload" }).click();
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
});

for (const [path, name] of PAGES) {
  test(`${name}: answers 1.5 s late, the first of each dropped: loading, then the page`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    const seen = new Set<string>();
    await page.route(API, async (r) => {
      const key = r.request().url();
      if (!seen.has(key)) { seen.add(key); await r.abort("connectionreset"); return; }
      await new Promise((go) => setTimeout(go, 1_500));
      await r.continue().catch(() => {});
    });
    await page.goto("/app" + path);
    await expect(main(page)).toContainText(/Loading/);
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible({ timeout: 20_000 });
    await expect(main(page).getByText(/^(Still l|L)oading/)).toHaveCount(0, { timeout: 15_000 });
    await expect(main(page).getByText(/Could not reach/)).toHaveCount(0);
    await sound(page);
    expect(errors).toEqual([]);
  });

  test(`${name}: no answer gets through: a plain reason, and the page comes back`, async ({ page }) => {
    test.setTimeout(60_000);
    await page.route(API, (r) => r.abort("connectionreset"));
    await page.goto("/app" + path);
    await expect(page.getByTestId("me-problem")).toContainText("The console could not reach its server");
    const again = page.getByTestId("me-problem").getByRole("button", { name: "Try again" });
    await expect(again).toBeVisible();
    await sound(page);
    await page.unroute(API);
    // By itself within 5 seconds; waited for on two pages only, to keep the run short (the frame does it for all).
    if (path !== "/" && path !== "/p/lamps/lamps") await again.click();
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible({ timeout: 25_000 });
    await expect(page.getByTestId("me-problem")).toHaveCount(0);
  });
}

for (const [path, api] of [["/settings/tags", /v1\/settings\/tags$/], ["/settings/naming", /v1\/settings\/naming$/], ["/settings/updates", /v1\/updates$/],
  ["/settings/tools/lamps", /v1\/plugins\/lamps\/settings$/], ["/p/lamps/lamps", /v1\/plugins$/], ["/services", /v1\/plugins$/]] as const) {
  test(`${path}: its own read dropped: the reason stays with Try again, and Try again opens it`, async ({ page }) => {
    await page.route(api, (r) => r.abort("connectionreset"));
    await page.goto("/app" + path);
    await expect(main(page).getByRole("alert")).toContainText("Could not reach the console. Check the connection and try again.");
    const again = main(page).getByRole("button", { name: "Try again" });
    if (shots && path === "/settings/tags") await page.screenshot({ path: `${shots}/slow-network-page-light.png` });
    await page.unroute(api);
    await again.click();
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await expect(main(page).getByRole("alert")).toHaveCount(0);
  });
}

async function lampForm(page: Page) {
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  const c = card(page);
  await c.getByRole("combobox", { name: "Room" }).fill("attic");
  await c.getByRole("option", { name: "Attic" }).click();
  return c;
}

test("the network goes while a form is open: the plan fails at once, the form is kept, nothing is sent later by itself", async ({ page, context }) => {
  const form = await lampForm(page);
  const name = await form.getByTestId("name-preview").innerText();
  const sent: string[] = [];
  await context.setOffline(true);
  page.on("request", (r) => { if (r.method() !== "GET") sent.push(r.url()); });
  await form.getByRole("button", { name: "Show the plan" }).click();
  await expect(form.getByRole("alert")).toContainText("Could not reach the console. Check the connection and try again.");
  expect(sent).toHaveLength(1);
  await context.setOffline(false);
  await page.waitForTimeout(2_500);
  expect(sent).toHaveLength(1);
  expect(await form.getByTestId("name-preview").innerText()).toBe(name);
  await form.getByRole("button", { name: "Show the plan" }).click();
  await expect(form.getByLabel("The plan")).toContainText("Add a lamp in the attic");
  await form.getByRole("button", { name: "Cancel" }).click();
});

test("a change whose answer is dropped says it may have gone through, and is sent once", async ({ page }) => {
  const form = await lampForm(page);
  await form.getByRole("button", { name: "Show the plan" }).click();
  await expect(form.getByLabel("The plan")).toBeVisible();
  let applies = 0;
  await page.route(/\/apply$/, (r) => { applies++; return r.abort("connectionreset"); });
  await form.getByRole("button", { name: "Make these changes" }).click();
  await expect(form.getByRole("alert")).toContainText("The change may still have gone through: look again before you redo it.");
  await expect(form.getByRole("button", { name: "Make these changes" })).toBeEnabled();
  await page.waitForTimeout(2_000);
  expect(applies).toBe(1);
  await form.getByRole("button", { name: "Cancel" }).click();
});

test("a page in use when the network goes stays, says Offline, and is live again by itself", async ({ page, context }) => {
  test.setTimeout(60_000);
  await page.clock.install();
  await open(page);
  await expect(page.getByTestId("live-pill")).toContainText("Live");
  await context.setOffline(true);
  await page.clock.runFor(62_000);
  await expect(page.getByTestId("console-away")).toContainText("This page and what you typed stay as they are", { timeout: 15_000 });
  await page.clock.runFor(2_000);
  await expect(page.getByTestId("live-pill")).toHaveText("Offline");
  await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
  await context.setOffline(false);
  await page.clock.runFor(20_000);
  await expect(page.getByTestId("live-pill")).toContainText("Live");
  await expect(page.getByTestId("console-away")).toBeEmpty();
});

// The cards inside a page: each with its own read held back, then dropped, while the rest of the
// page is there.
for (const [path, api, name, read] of [
  ["/", /v1\/plugins\/now$/, "Now", /every 30 s/], ["/", /v1\/plugins\/needs$/, "Needs you", /The hall lamp is off/],
  ["/", /v1\/catalog$/, "Tools you can add", /plugged in\. Each one|None plugged in yet/], ["/services", /v1\/plugins\/agents$/, "Agents", /last |not run yet/],
] as const) {
  test(`${path}, the ${name} card: loading, then slow, then why with Try again, which brings it back`, async ({ page }) => {
    const go = await hold(page, api);
    await page.goto("/app" + path);
    await expect(main(page).getByRole("heading", { level: 1 })).toBeVisible();
    await expect(main(page).getByText(/^Loading/).first()).toBeVisible();
    await expect(main(page).getByText(/^Still waiting for/)).toBeVisible({ timeout: 9_000 });
    await sound(page);
    await page.unroute(api);
    await page.route(api, (r) => r.abort("connectionreset"));
    await page.reload();
    await go();
    const again = main(page).getByRole("button", { name: `Try again (${name})` });
    await expect(again).toBeVisible({ timeout: 10_000 });
    const failed = main(page).getByTestId("card-failed").filter({ has: page.getByRole("button", { name: `Try again (${name})` }) });
    await expect(failed).toContainText("Could not reach the console.");
    await sound(page);
    if (shots && name === "Now") {
      for (const look of ["light", "dark"] as const) {
        await page.emulateMedia({ colorScheme: look });
        await failed.scrollIntoViewIfNeeded();
        await page.screenshot({ path: `${shots}/card-failed-${look}.png` });
      }
    }
    await page.unroute(api);
    await again.click();
    await expect(again).toHaveCount(0, { timeout: 10_000 });
    await expect(main(page).getByText(read).first()).toBeVisible();
  });
}
