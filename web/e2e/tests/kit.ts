import { existsSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { expect, test, type APIRequestContext, type Locator, type Page, type Request } from "@playwright/test";

// Helpers that find things the way a person does: by the words on the screen and the landmarks' names.

/** Open a console page (an address under /app/) and wait until the menu is drawn. */
export async function open(page: Page, path = "/") {
  await page.goto("/app" + (path === "/" ? "/" : path));
  await expect(anyMenu(page)).toBeVisible();
}

/** The menu at any width: beside the page, or on a phone the tab bar at its foot. */
export const anyMenu = (page: Page) => page.getByRole("navigation", { name: /^(Main|Sections)$/ });
/** The test runs as the phone of playwright.config.ts (Safari's engine), which has no mouse wheel and no wide window. */
export const onIphone = () => test.info().project.name === "iphone";

/** To another page by the menu; on a phone what is not in the tab bar is behind its More. */
export async function goTo(page: Page, name: string) {
  const link = anyMenu(page).getByRole("link", { name, exact: true });
  if (!onIphone() || await link.count()) return link.click();
  await anyMenu(page).getByRole("button", { name: "More" }).tap();
  await page.getByRole("navigation", { name: "More sections" }).getByRole("link", { name, exact: true }).tap();
}

/** Scrolls as a person does, over the middle of `part` (the window when not given): by the wheel, on a phone by a finger. The test browser
 *  cannot drag a finger in Safari's engine: the touch is told to the page as an event, and what lies under it is moved. */
export async function scrollAt(page: Page, by: number, part?: Locator) {
  const view = page.viewportSize()!, box = part ? (await part.boundingBox())! : { x: 0, y: 0, ...view };
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  if (!onIphone()) { await page.mouse.move(at.x, at.y); await page.mouse.wheel(0, by); return; }
  await page.evaluate(async ({ x, y, by }) => {
    const under = document.elementFromPoint(x, y)!;
    under.dispatchEvent(new Event("touchstart", { bubbles: true }));
    let e: Element | null = under;
    while (e && !(e.scrollHeight > e.clientHeight && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement;
    (e || document.scrollingElement!).scrollBy({ top: by, behavior: "instant" });
    for (let n = 0; n < 2; n++) await new Promise(requestAnimationFrame);   // the page hears of a scroll a frame later: no person reloads within it
  }, { ...at, by });
}

/** The browser has nothing left to draw, and whatever fades or slides in has done so (what turns for ever is not waited for). */
export const drawn = (page: Page) => page.evaluate(async () => {
  await new Promise<void>((done) => requestAnimationFrame(() => ("requestIdleCallback" in window ? requestIdleCallback(() => done()) : setTimeout(done))));   // Safari's engine has none
  const moving = document.getAnimations().filter((a) => a.playState === "running" && a.effect?.getComputedTiming().endTime !== Infinity);
  await Promise.race([Promise.allSettled(moving.map((a) => a.finished)), new Promise((go) => setTimeout(go, 500))]);
});

/** Goes to an address and waits until the page is whole: every request it made has ended, for 100 ms no new one came, and it is drawn.
 *  `networkidle` alone says so after a fixed half second, several times what a page takes; it still ends the wait when a request never
 *  tells its end (one the sign-in's way through other pages dropped). `there` waits for what shows that the page has begun. */
export async function goWhole(page: Page, address: string, there = async () => {}) {
  const open = new Set<Request>();
  let last = Date.now(), over = false;
  const asked = (r: Request) => { if (r.isNavigationRequest() && r.frame() === page.mainFrame()) open.clear(); open.add(r); last = Date.now(); };
  const ended = (r: Request) => { open.delete(r); last = Date.now(); };
  const whole = async () => {
    for (let seen = 0; !over && seen !== last;) {
      while (!over && (open.size || Date.now() - last < 100)) await new Promise((go) => setTimeout(go, 20));
      seen = last;
      if (!over) await drawn(page);
    }
  };
  page.on("request", asked).on("requestfinished", ended).on("requestfailed", ended);
  try {
    await page.goto(address);
    await there();
    const mine = whole();
    mine.catch(() => {});   // it may lose the race, and the page be gone before it knows
    await Promise.race([mine, page.waitForLoadState("networkidle")]);
  } finally { over = true; page.off("request", asked).off("requestfinished", ended).off("requestfailed", ended); }
}

export const menu = (page: Page) => page.getByRole("navigation", { name: "Main" });

/** The open pop-up card. */
export const card = (page: Page) => page.getByRole("dialog").last();

/** Words no page may show a person: tracebacks, HTTP codes, internal error names. */
export const TECHNICAL = /Traceback|HTTP \d{3}|KeyError|Exception|undefined|\[object Object\]|NaN/;

/** The console's plug-ins folder (shared with the test container). */
export const pluginsDir = process.env.E2E_PLUGINS_DIR || "";

async function plugged(request: APIRequestContext, id: string): Promise<boolean> {
  let r = await request.get("/api/v1/plugins");
  // Sample mode signs the first made-up person in.
  if (r.status() === 401) { await request.get("/signin/start?next=/app/"); r = await request.get("/api/v1/plugins"); }
  expect(r.status()).toBe(200);
  return (await r.json()).plugins.some((p: { id: string }) => p.id === id);
}

/** A made-up tool of the test file that calls this: plugged in before its tests, and gone again after them. */
export function plugIn(id: string, answer: RequestListener): Server {
  const server = createServer(answer), entry = join(pluginsDir, id + ".json");
  test.beforeAll(async ({ request }) => {
    test.setTimeout(60_000);
    await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
    writeFileSync(entry, JSON.stringify({ id, base_url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, manifest: "/v1/plugin.json" }));
    await expect.poll(() => plugged(request, id), { timeout: 45_000 }).toBe(true);
  });
  test.afterAll(async ({ request }) => {
    rmSync(entry, { force: true });
    await expect.poll(() => plugged(request, id), { timeout: 45_000 }).toBe(false);
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });
  return server;
}

/** The answers of a made-up tool that only has fixed pages: by address, and 404 for any other. */
export const pagesOf = (answers: Record<string, unknown>): RequestListener => (req, res) => {
  req.resume();
  const page = answers[(req.url || "").split("?")[0]], doc = typeof page === "function" ? page() : page;
  res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
  res.end(JSON.stringify(doc || { message: "no such page" }));
};

/** The made-up tool that fails on purpose (stub-tool.mjs). */
export const stub = `http://127.0.0.1:${process.env.E2E_STUB_PORT || "21196"}`;

/** The console's server itself, really stopped and started again (scripts/web-e2e.sh does it when asked by this file). Its made-up
 *  things are as new after a start; the sign-in holds, as its key is kept. A test that stops it starts it again, also when it fails. */
const ask = process.env.E2E_CONSOLE_ASK || "";
const health = (process.env.E2E_BASE || "http://127.0.0.1:21190") + "/healthz";
// A line of its own each time: one kept open may be dead already, and would read as a console that is away.
const up = () => fetch(health, { headers: { Connection: "close" }, signal: AbortSignal.timeout(2_000) }).then((r) => r.ok, () => false);
async function tell(word: "stop" | "start") {
  writeFileSync(ask + ".new", word);
  renameSync(ask + ".new", ask);
  await expect.poll(() => existsSync(ask), { timeout: 40_000, intervals: [100] }).toBe(false); // gone once it is done
  expect(await up()).toBe(word === "start");
}
export const stopConsole = () => tell("stop");
export async function startConsole() { if (!await up()) await tell("start"); }

/** Every look in the picker, in its order (web/src/lib/theme.ts), and the dark ones. Light is the default. */
export const LOOKS = ["light", "cool", "tide", "slate", "dark", "dim", "midnight", "contrast-dark", "color-safe"] as const;
export const DARK_LOOKS = ["slate", "dark", "dim", "midnight", "contrast-dark"] as const;

/** The first page of the setup where a tool is ticked. */
export const SETUP_TOOLS = "What do you want to set up?";
/** The first setup from the install's link to that page, as somebody who signs in with the admin account and has an AWS account. */
export async function toSetupTools(page: Page, c: { base: string; code: string; password: string }) {
  const title = (name: string) => expect(page.getByRole("heading", { level: 1, name })).toBeVisible({ timeout: 15_000 });
  const next = () => page.getByRole("button", { name: /^Next: / }).click();
  await page.goto(c.base + "/start#" + c.code);
  await title("Create the admin account");
  await page.getByLabel("Password", { exact: true }).fill(c.password);
  await page.getByLabel("Password again").fill(c.password);
  await next();
  await title("How do you want to sign in from now on?");
  await page.getByRole("radio", { name: /admin account/ }).check();
  await next();
  await setupAccount(page);
  await title(SETUP_TOOLS);
}
/** The account Tidewater manages, given to the server directly, for a spec whose way starts after that page. */
export const giveAccount = async (page: Page, number = "444455556666") => expect(await page.evaluate(async (n) => (await fetch("/api/v1/setup/aws-account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ number: n }) })).status, number)).toBe(200);
/** The first setup's choices given and confirmed at the server, with no tool: its pages lead nobody any more. signin null: as it is. */
export const setupOver = (page: Page, signin: "admin" | null = "admin") => page.evaluate(async (how) => {
  const send = (method: string, url: string, body: unknown) => fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), at = "/api/v1/setup/choices";
  await send("POST", "/api/v1/setup/aws-account", { number: "444455556666" });
  await send("PATCH", at, { tools: [], ...(how ? { signin: how } : {}) });
  await send("POST", at + "/confirm", { mark: (await (await fetch(at)).json()).mark });
  if (how) await send("POST", "/api/v1/signin-choice", { choice: "password" });
}, signin);
/** The list of tools with one that is installed and answers; whether it is connected is for the test's own answers to say. */
export const listWith = (id: string, name: string, label: string) => ({ folder: null,
  plugins: [{ id, name, version: "0.8.0", answering: true, section: { label }, request_types: [], agents: [], now_checks: [], tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }] }],
  registered: [{ id, name, state: "ok", reasons: [], version: "0.8.0", address: null, tabs: 1, checked_at: null }] });
export const S3_LIST = listWith("buckets", "S3 buckets", "Amazon S3");
export const withS3 = (page: Page, list: object = S3_LIST) => page.route("**/api/v1/plugins", (r) => r.fulfill({ json: list }));
/** A live console whose first setup was over before the tool in `list` came, with its admin signed in: the tool's step then has the pages that
 *  Settings and Home lead to ("Connect again", "Finish setup"), not those of the first setup. */
export async function pastSetup(page: Page, request: APIRequestContext, list: object = S3_LIST) {
  const c = await (await request.post((process.env.E2E_SIGNIN || "") + "/control/console?kind=chosen")).json() as { base: string; name: string; password: string };
  await withS3(page, list);
  await page.goto(c.base + "/signin/local");
  await page.getByLabel("Name").fill(c.name);
  await page.getByLabel("Password").fill(c.password);
  await page.getByRole("button", { name: "Sign in as admin" }).click();
  await page.waitForURL(/\/app/);
  return c;
}
/** "Which AWS account should Tidewater manage?", answered with a number the person has, and on. */
export async function setupAccount(page: Page, number = "444455556666") {
  await expect(page.getByRole("heading", { level: 1, name: "Which AWS account should Tidewater manage?" })).toBeVisible({ timeout: 15_000 });
  await page.getByRole("radio", { name: "An account I already have" }).check();
  await page.getByLabel("Number of the Tidewater AWS account").fill(number);
  await page.getByRole("button", { name: /^Next: / }).click();
}

/** The form for a new lamp, open, with the room picked and its made-up name open to edit. */
export async function lampForm(page: Page) {
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  const form = card(page);
  await form.getByRole("combobox", { name: "Room" }).fill("attic");
  await form.getByRole("option", { name: "Attic" }).click();
  await form.getByTestId("name-preview").getByRole("button", { name: "Edit" }).click();
  return form;
}
