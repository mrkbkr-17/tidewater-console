import type { ServerResponse } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { card, menu, open, plugIn, TECHNICAL } from "./kit";

// A tool that answers slowly, runs out of time, or sends broken or far too much JSON: its
// page and its card on Home name it, say why and what to try; other tools open at once meanwhile; nothing goes on
// loading. The stand-in "Forges (test)" is plugged in for this file only. scripts/web-e2e.sh gives up on a page after 8 seconds.

type State = "ok" | "slow" | "out of time" | "a byte at a time" | "half an answer" | "a web page" | "over the limit" | "without end";
let state: State = "ok";
/** Sent in place of the page while the tool is well. */
let instead: object | null = null;
const timers = new Set<ReturnType<typeof setInterval>>();
const PAGE = "/v1/pages/forges";
/** Another tool's page, opened while this one is stuck, in ms. An idle machine takes about a tenth of it. */
const BUDGET = 3_000;

const well = { contract: "v1", kind: "summary", title: "Forges", cards: [{ label: "Forges lit", value: 7 }],
  actions: [{ key: "bank", label: "Bank the fires", plan: { action: "bank" } }] };
const answers: Record<string, unknown> = {
  "/v1/plugin.json": { contract: "v1", id: "forges", name: "Forges (test)", version: "0.0.1", section: { label: "Forges" },
    tabs: [{ key: "forges", label: "Forges", who: ["everyone"], page: { kind: "summary", source: PAGE } }] },
  "/v1/status": { tone: "ok", line: "All forges lit.", numbers: [] }, "/v1/needs": { items: [] },
  "/v1/plan": { status: "planned", summary: ["1. Bank the fires"], plan: { action: "bank" } }, "/v1/apply": { status: "done" },
};

function goWrong(res: ServerResponse, doc: unknown) {
  const json = { "Content-Type": "application/json" };
  const every = (ms: number, what: string) => {
    const t = setInterval(() => res.write(what), ms);
    timers.add(t);
    res.on("close", () => { clearInterval(t); timers.delete(t); });
  };
  if (state === "out of time") return;
  if (state === "slow") { setTimeout(() => { res.writeHead(200, json); res.end(JSON.stringify(doc)); }, 6_500); return; }
  res.writeHead(200, state === "a web page" ? { "Content-Type": "text/html" } : json);
  if (state === "a byte at a time") { res.write("{"); every(200, " "); }
  else if (state === "without end") { res.write('{"kind": "summary", "line": "'); every(5, "x".repeat(200_000)); }
  else if (state === "half an answer") res.end(JSON.stringify(doc).slice(0, -4));
  else if (state === "a web page") res.end("<html><h1>Sign in to the proxy</h1></html>");
  else res.end(JSON.stringify({ ...(doc as object), line: "x".repeat(3_000_000) }));
}

const server = plugIn("forges", (req, res) => {
  req.resume();
  const path = (req.url || "").split("?")[0];
  const doc = path === PAGE ? instead || well : answers[path];
  if (state !== "ok" && [PAGE, "/v1/plan", "/v1/apply"].includes(path)) { goWrong(res, doc); return; }
  res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
  res.end(JSON.stringify(doc || { message: "no such page" }));
});
test.beforeEach(() => { test.setTimeout(90_000); });
test.afterEach(() => { state = "ok"; instead = null; timers.forEach(clearInterval); timers.clear(); server.closeAllConnections(); });

const main = (page: Page) => page.getByRole("main");
const homeCard = (page: Page) => page.getByRole("region", { name: "Forges", exact: true });
/** The Lamps page opens within the budget, by a press, whatever Forges is doing. */
async function lampsOpen(page: Page) {
  const t = Date.now();
  await menu(page).getByRole("link", { name: /^Lamps/ }).first().click();
  await expect(main(page).getByRole("button", { name: /^Hall/ })).toBeVisible();
  expect(Date.now() - t).toBeLessThan(BUDGET);
}

const SLOW = "it took too long to answer", BROKEN = "it sent an answer the console cannot read", BIG = "it answered with too much";
const SOON = /^Try again in a minute\. If it stays slow, look at the tool under Operate in the menu\.$/;
const FAULT = /^Try again\. If it says the same, the tool has a fault: look for a newer version under Settings > Updates\.$/;
const LESS = /^Trying again may not help: the tool sends too much\. Look for a newer version under Settings > Updates\.$/;
const WAYS: [State, string, RegExp][] = [
  ["out of time", SLOW, SOON], ["a byte at a time", SLOW, SOON], ["half an answer", BROKEN, FAULT], ["a web page", BROKEN, FAULT],
  ["over the limit", BIG, LESS], ["without end", BIG, LESS],
];

test("a slow tool: the page says it is slow, other tools open meanwhile, and the answer is still taken", async ({ page }) => {
  await open(page, "/settings/appearance");
  state = "slow";
  await menu(page).getByRole("link", { name: "Forges" }).click();
  await lampsOpen(page);
  await menu(page).getByRole("link", { name: "Forges" }).click();
  await expect(main(page).getByTestId("tool-slow")).toContainText("Forges (test) is slow to answer.");
  await expect(main(page).getByText("Forges lit")).toBeVisible();
  await expect(main(page).getByTestId("tool-slow")).toHaveCount(0);
  await expect(main(page).getByRole("alert")).toHaveCount(0);
});

for (const [how, words, step] of WAYS) {
  test(`${how}: the page and the card on Home name the tool, say why and what to try; the rest works`, async ({ page }) => {
    const crashes: string[] = [];
    page.on("pageerror", (e) => crashes.push(e.message));
    await open(page, "/settings/appearance");
    state = how;
    await menu(page).getByRole("link", { name: "Forges" }).click();
    await lampsOpen(page);
    await menu(page).getByRole("link", { name: "Forges" }).click();
    const failed = main(page).getByTestId("tool-failed");
    await expect(failed.getByRole("alert")).toHaveText(`Forges (test): ${words}`, { timeout: 20_000 });
    await expect(failed.getByTestId("problem-next")).toHaveText(step);
    await expect(main(page).getByText(/^Loading/)).toHaveCount(0);
    await menu(page).getByRole("link", { name: /^Home/ }).click();
    await expect(main(page).getByText("The hall lamp is off")).toBeVisible();
    const said = homeCard(page).getByTestId("numbers-failed");
    await expect(said).toContainText(`Forges (test): ${words}.`, { timeout: 20_000 });
    await expect(said).toContainText("under");
    await expect(main(page)).not.toContainText(TECHNICAL);
    await expect(main(page)).not.toContainText("JSON");
    // Well again: the card's own button brings its numbers, with nothing else to press.
    state = "ok";
    await homeCard(page).getByRole("button", { name: "Try again" }).click();
    await expect(homeCard(page).getByText("Forges lit")).toBeVisible();
    await expect(said).toHaveCount(0);
    expect(crashes).toEqual([]);
  });
}

test("a change answered with half an answer: says to look again, never to try again", async ({ page }) => {
  await open(page, "/p/forges/forges");
  await main(page).getByRole("button", { name: "Bank the fires" }).click();
  const confirm = card(page).getByRole("button", { name: "Make these changes" });
  await expect(confirm).toBeEnabled();
  state = "half an answer";
  await confirm.click();
  await expect(card(page).getByRole("alert")).toHaveText(`Forges (test): ${BROKEN}. The change may still go through: look again before you redo it.`);
  await expect(card(page).getByTestId("problem-next")).toHaveCount(0);
});

test("a plan that cannot be read says what to try", async ({ page }) => {
  await open(page, "/p/forges/forges");
  await expect(main(page).getByRole("button", { name: "Bank the fires" })).toBeVisible();
  state = "a web page";
  await main(page).getByRole("button", { name: "Bank the fires" }).click();
  await expect(card(page).getByRole("alert")).toHaveText(`Forges (test): ${BROKEN}`);
  await expect(card(page).getByTestId("problem-next")).toHaveText(FAULT);
});

// Each page is under the 2 MB the console takes.
const WORDS = "molten iron ".repeat(75_000), ONE = "x".repeat(600_000);
for (const [what, doc] of [
  ["a line of many words", { hero: { label: "Forges lit", value: 7, line: WORDS }, line: WORDS }],
  ["a label of one endless word", { cards: [{ label: ONE, value: 7 }, { label: ONE, value: ONE }] }],
  ["a number that is one endless word", { cards: [{ label: "Forges lit", value: ONE }], checks: [{ label: ONE, line: ONE, tone: "attention" }] }],
  ["an activity line of many words", { cards: well.cards, activity: [{ what: WORDS, at: "2026-12-22T01:00:00Z" }] }],
] as [string, object][]) {
  test(`just under the limit, ${what}: cut, said so, and Home stays within reach`, async ({ page }) => {
    instead = { contract: "v1", kind: "summary", title: "Forges", ...doc };
    await open(page, "/p/forges/forges");
    await expect(main(page).getByText("This page is too long to show whole.")).toBeVisible();
    // The whole page as laid out: it was up to 700,000 px tall, and Home 13 million wide.
    const size = () => page.evaluate(() => {
      const all = document.querySelector("main")!;
      return { tall: Math.max(document.documentElement.scrollHeight, all.scrollHeight), over: Math.max(document.documentElement.scrollWidth - innerWidth, all.scrollWidth - all.clientWidth) };
    });
    expect((await size()).tall).toBeLessThan(12_000);
    expect((await size()).over).toBeLessThanOrEqual(0);
    await lampsOpen(page);
    await menu(page).getByRole("link", { name: /^Home/ }).click();
    await expect(main(page).getByText("The hall lamp is off")).toBeVisible();
    await expect(homeCard(page).getByText(/^Loading/)).toHaveCount(0);
    expect((await size()).tall).toBeLessThan(20_000);
    expect((await size()).over).toBeLessThanOrEqual(0);
  });
}
