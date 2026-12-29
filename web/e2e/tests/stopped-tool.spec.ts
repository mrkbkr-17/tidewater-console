import type { ServerResponse } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { card, menu, open, plugIn, TECHNICAL } from "./kit";

// A slow or stopped tool shows a plain card on every page, never a blank page or "Loading" for good.
// The stand-in "Valves (test)" has every kind of page. Its three states: ok,
// hangs (takes every call and never answers, as a frozen program does) and stopped (hangs up at once). It is plugged
// in for this file only. scripts/web-e2e.sh makes the console give up on a page after 8 seconds.

let state: "ok" | "hangs" | "stopped" = "ok";

const tab = (key: string, label: string, kind: string) => ({ key, label, who: ["everyone"], page: { kind, source: `/v1/pages/${key}` } });
const manifest = {
  contract: "v1", id: "valves", name: "Valves (test)", version: "0.0.1", section: { label: "Valves" },
  tabs: [tab("valves", "Valves", "list"), tab("flow", "Flow", "summary"), tab("talk", "Talk", "chat"), tab("main-valve", "Main valve", "detail"),
    tab("order", "Order", "form"), tab("questions", "Questions", "summary")],
  agents: [{ key: "round", label: "Valve round", page: "/v1/pages/agents/round" }],
  settings: { sections: [{ key: "basics", label: "Basics", fields: [{ key: "note", label: "Note", kind: "text", default: "none" }] }] },
};
const form = { contract: "v1", kind: "form", title: "Order a valve", fields: [{ key: "name", label: "Valve name", kind: "text" }],
  submit: { label: "Show the plan", plan: { action: "order" } } };
const detail = { contract: "v1", kind: "detail", title: "Main valve", status: "Open", tone: "ok", facts: [{ label: "Size", value: "40 mm" }],
  actions: [{ key: "close", label: "Close it", plan: { action: "close" } }] };
const answers: Record<string, unknown> = {
  "/v1/plugin.json": manifest,
  "/v1/health": { ok: true },
  "/v1/status": { tone: "ok", line: "All valves answer.", numbers: [] },
  "/v1/needs": { items: [] },
  "/v1/agents": { agents: [{ key: "round", tone: "ok", line: "Walked the valves." }] },
  "/v1/settings": { values: { note: "none" } },
  "/v1/forms/order": form,
  "/v1/plan": { status: "planned", plan: { action: "close" }, summary: "close the main valve" },
  "/v1/pages/valves": { contract: "v1", kind: "list", title: "Valves", rows: [{ key: "main", title: "Main valve", open: "/v1/pages/main-valve" }],
    actions: [{ key: "order", label: "Order a valve", form: "/v1/forms/order" }] },
  "/v1/pages/flow": { contract: "v1", kind: "summary", title: "Flow", cards: [{ label: "Litres today", value: 412 }],    board: [{ panels: [{ kind: "kpis", key: "k", title: "Health", charts: "/v1/pages/flow/charts", items: [{ key: "flow", label: "Flow rate", value: 7 }] }] }] },
  "/v1/pages/questions": { contract: "v1", kind: "summary", title: "Questions", asks: { count: 1, title: "question for you", tone: "attention" } },
  "/v1/pages/talk": { contract: "v1", kind: "chat", title: "Talk", send: "/v1/pages/talk/send", lines: [], cards: [], updates: [] },
  "/v1/pages/main-valve": detail,
  "/v1/pages/order": form,
  "/v1/pages/agents/round": { contract: "v1", kind: "summary", title: "Valve round", cards: [{ label: "Valves walked", value: 9 }],
    how: { steps: [{ title: "Walk the valves" }] },
    runs: [{ key: "r1", title: "Morning round", status: "Running", tone: "ok", running: true, peek: "/v1/pages/agents/round/runs/r1" }] },
};

const held = new Set<ServerResponse>();
plugIn("valves", (req, res) => {
  req.resume();
  if (state === "stopped") { req.socket.destroy(); return; }
  if (state === "hangs") { held.add(res); res.on("close", () => held.delete(res)); return; }
  const doc = answers[(req.url || "").split("?")[0]];
  res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
  res.end(JSON.stringify(doc || { message: "no such page" }));
});

test.beforeEach(() => { state = "ok"; test.setTimeout(60_000); });
test.afterEach(() => { state = "ok"; });

const failed = (where: ReturnType<Page["getByRole"]>) => where.getByTestId("tool-failed");
const SLOW = "Valves (test): it took too long to answer";
const TABS: [string, string][] = [["valves", "Main valve"], ["flow", "Flow rate"], ["talk", "Nothing said yet"], ["main-valve", "40 mm"], ["order", "Valve name"]];

for (const [key, words] of TABS) {
  test(`the ${key} tab of a tool that hangs: slow after 5 seconds, then why, then Try again brings it back`, async ({ page }) => {
    state = "hangs";
    await open(page, `/p/valves/${key}`);
    const main = page.getByRole("main");
    await expect(main.getByTestId("tool-slow")).toContainText("Valves (test) is slow to answer.", { timeout: 20_000 });
    await expect(failed(main).getByRole("alert")).toHaveText(SLOW, { timeout: 15_000 });
    await expect(main.getByText(/^Loading/)).toHaveCount(0);
    await expect(main).not.toContainText(TECHNICAL);
    // Asked again while it still hangs: the reason stays on the page, it does not go back to loading.
    await main.getByRole("button", { name: "Try again" }).click();
    await expect(main.getByRole("button", { name: "Asking again…" })).toBeDisabled();
    await expect(failed(main).getByRole("alert")).toHaveText(SLOW);
    await expect(main.getByText(/^Loading/)).toHaveCount(0);
    await expect(main.getByRole("button", { name: "Try again" })).toBeEnabled({ timeout: 15_000 });
    state = "ok";
    await main.getByRole("button", { name: "Try again" }).click();
    await expect(main.getByText(words).first()).toBeVisible();
    await expect(failed(main)).toHaveCount(0);
  });
}

test("the agent page of a tool that hangs says why on each of its tabs and claims nothing it has not read", async ({ page }) => {
  state = "hangs";
  await open(page, "/agents/valves/round");
  const main = page.getByRole("main");
  await expect(failed(main).getByRole("alert")).toHaveText(SLOW, { timeout: 30_000 });
  await expect(main.getByText("Running now").locator("..")).toContainText("Not known");
  // Its steps are not known, so How it works is not offered.
  await expect(main.getByRole("tab", { name: "How it works" })).toHaveCount(0);
  await expect(main.getByRole("button", { name: /How it works/ })).toHaveCount(0);
  await main.getByRole("tab", { name: "Activity" }).click();
  await expect(failed(main).getByRole("alert")).toHaveText(SLOW);
  await expect(main).not.toContainText(/has not described|No runs reported/);
});

test("Home, Services and Settings with a tool that hangs; the other tools work", async ({ page }) => {
  // Services learns that a tool stopped from the console's own look at it: up to 30 seconds until the next one, and 5 until that is given
  // up (RESCAN_SECONDS and the time-out in plugins/registry.py). With the 8 seconds Home and Settings each take first, a minute is too short.
  test.setTimeout(120_000);
  state = "hangs";
  await open(page);
  const tool = page.getByRole("region", { name: "Valves", exact: true });
  await expect(tool.getByTestId("numbers-failed")).toContainText(SLOW, { timeout: 30_000 });
  await expect(page.getByText("The hall lamp is off")).toBeVisible();
  await open(page, "/settings/tools/valves");
  const main = page.getByRole("main");
  await expect(main.getByRole("alert")).toContainText("Its settings cannot be read or changed now.", { timeout: 20_000 });
  await expect(main.getByRole("button", { name: "Edit Basics" })).toBeDisabled();
  state = "ok";
  await main.getByRole("button", { name: "Try again" }).click();
  await expect(main.getByRole("button", { name: "Edit Basics" })).toBeEnabled();
  await expect(main.getByRole("button", { name: "Try again" })).toHaveCount(0);
  state = "hangs";
  await expect(async () => {
    await open(page, "/services");
    await expect(main.getByText("1 not answering").first()).toBeVisible({ timeout: 8_000 });
  }).toPass({ timeout: 60_000 });
  await menu(page).getByRole("link", { name: /^Lamps/ }).first().click();
  await expect(main.getByRole("button", { name: /^Hall/ })).toBeVisible();
});

test.describe("pop-up cards opened after the tool froze", () => {
  for (const [name, path, press] of [
    ["a row", "/p/valves/valves", (p: Page) => p.getByRole("main").getByRole("button", { name: /^Main valve/ })],
    ["a form", "/p/valves/valves", (p: Page) => p.getByRole("main").getByRole("button", { name: "Order a valve" })],
    ["the charts", "/p/valves/flow", (p: Page) => p.getByTestId("kpis-open")],
    ["Peek", "/agents/valves/round", (p: Page) => p.getByRole("button", { name: "Peek at Valve round, running now" })],
  ] as [string, string, (p: Page) => ReturnType<Page["getByRole"]>][]) {
    test(name, async ({ page }) => {
      await open(page, path);
      await expect(press(page)).toBeVisible();
      state = "hangs";
      await press(page).click();
      await expect(card(page).getByTestId("tool-slow")).toContainText("The tool is slow to answer.", { timeout: 15_000 });
      await expect(failed(card(page)).getByRole("alert")).toHaveText(SLOW, { timeout: 15_000 });
    });
  }

  test("a plan", async ({ page }) => {
    await open(page, "/p/valves/main-valve");
    await expect(page.getByRole("button", { name: "Close it" })).toBeVisible();
    state = "hangs";
    await page.getByRole("button", { name: "Close it" }).click();
    await expect(card(page).getByText("Working out the exact changes")).toBeVisible();
    await expect(card(page).getByTestId("tool-slow")).toContainText("Still waiting for the exact changes.", { timeout: 15_000 });
    await expect(card(page).getByRole("alert")).toHaveText(SLOW, { timeout: 20_000 });
    await expect(card(page).getByText("Working out the exact changes")).toHaveCount(0);
    await card(page).getByText("Close", { exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("a change: says it may still go through", async ({ page }) => {
    await open(page, "/p/valves/main-valve");
    await page.getByRole("button", { name: "Close it" }).click();
    const confirm = card(page).getByRole("button", { name: "Make these changes" });
    await expect(confirm).toBeEnabled();
    state = "hangs";
    await confirm.click();
    await expect(card(page).getByRole("button", { name: "Making the changes…" })).toBeDisabled();
    await expect(card(page).getByRole("alert")).toHaveText(`${SLOW}. The change may still go through: look again before you redo it.`, { timeout: 20_000 });
  });

  test("the tool's questions: not answered is never shown as nothing to answer", async ({ page }) => {
    await open(page, "/p/valves/questions");
    const questions = page.getByRole("button", { name: "1 question for you: open" });
    await expect(questions).toBeVisible();
    state = "hangs";
    await questions.click();
    await expect(failed(card(page)).getByRole("alert")).toContainText("Valves (test) did not answer", { timeout: 20_000 });
    await expect(card(page).getByText(/lists nothing to answer/)).toHaveCount(0);
    state = "ok";
    await card(page).getByRole("button", { name: "Try again" }).click();
    await expect(card(page).getByText(/lists nothing to answer/)).toBeVisible();
    await expect(failed(card(page))).toHaveCount(0);
  });
});

test("a stopped tool says so at once on every page", async ({ page }) => {
  state = "stopped";
  for (const path of [...TABS.map(([key]) => `/p/valves/${key}`), "/agents/valves/round"]) {
    await open(page, path);
    await expect(failed(page.getByRole("main")).getByRole("alert"), path).toHaveText("Valves (test): it did not answer");
  }
  await open(page);
  await expect(page.getByRole("region", { name: "Valves", exact: true }).getByTestId("numbers-failed")).toContainText("did not answer");
});
