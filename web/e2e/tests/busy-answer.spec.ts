import type { ServerResponse } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { card, menu, open, plugIn, TECHNICAL } from "./kit";

// A console that really is busy (tidewater_console/held.py): nothing is faked in the browser. The test takes all of its places with
// reads of a page the stand-in "Mills (test)" keeps waiting, so whatever the browser asks next is answered 429 with Retry-After by
// the console itself. A read waits and asks again by itself, at most three times (web/src/lib/api.ts); a change is never sent twice.

/** held.MAX_HELD and held.RETRY_SECONDS; BUSY_ASKS and BUSY_SPREAD_MS (as seconds) in web/src/lib/api.ts. */
const PLACES = 100, WAIT = 5, ASKS = 3, SPREAD = 1;
const SAYS = "The console is busy";

const tab = (key: string, label: string, kind: string) => ({ key, label, who: ["everyone"], page: { kind, source: "/v1/pages/" + key } });
const answers: Record<string, unknown> = {
  "/v1/plugin.json": { contract: "v1", id: "mills", name: "Mills (test)", version: "0.0.1", section: { label: "Mills" },
    tabs: [tab("mills", "Mills", "summary"), tab("wheel", "Wheel", "detail"), tab("kept", "Kept", "summary")] },
  "/v1/status": { tone: "ok", line: "Both mills turn.", numbers: [] },
  "/v1/needs": { items: [] },
  "/v1/pages/mills": { contract: "v1", kind: "summary", title: "Mills", cards: [{ label: "Sacks milled", value: 412 }] },
  "/v1/pages/kept": { contract: "v1", kind: "summary", title: "Kept", cards: [] },
  "/v1/pages/wheel": { contract: "v1", kind: "detail", title: "Wheel", status: "Turning", tone: "ok", facts: [{ label: "Width", value: "2 m" }],
    actions: [{ key: "stop", label: "Stop it", plan: { action: "stop" } }] },
  "/v1/plan": { status: "planned", plan: { action: "stop" }, summary: "stop the wheel" },
  "/v1/apply": { status: "done" },
};

let keep = false, applied = 0;
const kept = new Set<ServerResponse>();
const answer = (res: ServerResponse, path: string) => {
  const doc = answers[path];
  res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
  res.end(JSON.stringify(doc || { message: "no such page" }));
};
plugIn("mills", (req, res) => {
  req.resume();
  const path = (req.url || "").split("?")[0];
  if (path === "/v1/apply") applied++;
  if (keep && path === "/v1/pages/kept") { kept.add(res); res.on("close", () => kept.delete(res)); return; }
  answer(res, path);
});

let taken: Promise<number>[] = [];
/** One read of the kept page, as the page's own person. */
const take = (page: Page) => {
  const read = page.context().request.get("/api/v1/plugins/mills/pages/kept").then((r) => r.status(), () => 0);
  taken.push(read);
  return read;
};
/** Takes every place, one by one at the end, until the console itself has said busy twice running. */
async function makeBusy(page: Page) {
  keep = true;
  for (let n = 1; n < PLACES; n++) void take(page);
  for (let busy = 0, sent = 0; busy < 2; sent++) {
    expect(sent, "the console never said busy").toBeLessThan(PLACES);
    const status = await Promise.race([take(page), page.waitForTimeout(250).then(() => -1)]);   // -1: it waits, so it took a place
    expect([429, -1]).toContain(status);
    busy = status === 429 ? busy + 1 : 0;
  }
}
/** The tool answers what it kept, and the places are free again. */
async function makeRoom() {
  keep = false;
  for (const res of kept) answer(res, "/v1/pages/kept");
  kept.clear();
  await Promise.all(taken);
  taken = [];
}

test.beforeEach(() => { test.setTimeout(90_000); applied = 0; });
test.afterEach(makeRoom);

/** The answers the browser got to its reads of one address: the code, the wait it names, and when. */
function answersTo(page: Page, path: string) {
  const got: { status: number; after?: string; at: number }[] = [];
  page.on("response", (r) => { if (new URL(r.url()).pathname === path) got.push({ status: r.status(), after: r.headers()["retry-after"], at: Date.now() }); });
  return got;
}
const main = (page: Page) => page.getByRole("main");
/** On another tool's page first, so that the browser has the code every tool's page is drawn with; then to the mills. */
async function toMills(page: Page) {
  await open(page, "/p/lamps/lamps-overview");
  await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(/Lamp/);
  const got = answersTo(page, "/api/v1/plugins/mills/pages/mills");
  await makeBusy(page);
  await menu(page).getByRole("link", { name: "Mills" }).click();
  await expect.poll(() => got.length).toBe(1);
  expect(got[0]).toMatchObject({ status: 429, after: String(WAIT) });
  return got;
}
const NOT_BEFORE = WAIT * 1000 - 100;   // the clocks of the browser and the test differ a little

test("busy once: the page waits as long as the console says, asks again by itself and opens, with nothing said", async ({ page }) => {
  const got = await toMills(page);
  await makeRoom();
  await expect(main(page)).not.toContainText(SAYS);
  await expect(main(page).getByText("Sacks milled")).toBeVisible({ timeout: (WAIT + SPREAD + 4) * 1000 });
  expect(got.map((g) => g.status)).toEqual([429, 200]);
  expect(got[1].at - got[0].at).toBeGreaterThanOrEqual(NOT_BEFORE);
});

test("busy for good: the page asks three more times, then says so, and Try again opens it once there is room", async ({ page }) => {
  const got = await toMills(page);
  for (let n = 1; n <= ASKS; n++) {
    await expect(main(page)).not.toContainText(SAYS);
    // Given back and taken anew well before the next try: the console gives up on a page after 8 seconds here, and its place is free.
    await makeRoom();
    await makeBusy(page);
    await expect.poll(() => got.length, { timeout: (WAIT + SPREAD + 4) * 1000, intervals: [50] }).toBe(n + 1);
    expect(got[n].status).toBe(429);
    expect(got[n].at - got[n - 1].at).toBeGreaterThanOrEqual(NOT_BEFORE);
  }
  await expect(main(page).getByRole("alert").first()).toContainText(SAYS);
  await expect(page.locator("body")).not.toContainText(TECHNICAL, { useInnerText: true });   // the code stands under Details, folded
  // No fourth try after the wait of one more.
  await page.waitForTimeout((WAIT + SPREAD + 1) * 1000);
  expect(got).toHaveLength(1 + ASKS);
  await makeRoom();
  await main(page).getByRole("button", { name: "Try again" }).first().click();
  await expect(main(page).getByText("Sacks milled")).toBeVisible();
});

test("a change the busy console refuses is sent once, says so, and is made once when pressed again", async ({ page }) => {
  const sent: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET" && r.url().endsWith("/apply")) sent.push(r.url()); });
  await open(page, "/p/mills/wheel");
  await page.getByRole("button", { name: "Stop it" }).click();
  const confirm = card(page).getByRole("button", { name: "Make these changes" });
  await expect(confirm).toBeEnabled();
  await makeBusy(page);
  await confirm.click();
  await expect(card(page).getByRole("alert")).toContainText(SAYS);
  await makeRoom();
  // There is room again, and longer than a read would wait: the change still does not go by itself.
  await page.waitForTimeout((WAIT + SPREAD + 1) * 1000);
  expect(sent).toHaveLength(1);
  expect(applied, "the tool never saw it").toBe(0);
  await confirm.click();
  await expect(card(page).getByText(/^Done\./)).toBeVisible();
  expect(sent).toHaveLength(2);
  expect(applied).toBe(1);
});
