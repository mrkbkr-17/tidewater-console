import type { ServerResponse } from "node:http";
import { expect, test, type Page } from "@playwright/test";
import { card, menu, open, plugIn, TECHNICAL } from "./kit";

// A tool that crashes, hangs, answers garbage or sends far too much never breaks Home, the menu, the search box or
// another tool's pages, and its own page says why in plain words. The stand-in
// "Kilns (test)" is plugged in for this file only. scripts/web-e2e.sh gives up on a page after 8 seconds.

type State = "ok" | "crashes" | "hangs" | "garbage" | "huge" | "over the limit";
let state: State = "ok";

const manifest = {
  contract: "v1", id: "kilns", name: "Kilns (test)", version: "0.0.1", section: { label: "Kilns" },
  tabs: [{ key: "kilns", label: "Kilns", who: ["everyone"], page: { kind: "summary", source: "/v1/pages/kilns" } }],
  agents: [{ key: "firing", label: "Firing", page: "/v1/pages/agents/firing" }],
  request_types: [{ key: "fire", label: "Fire a kiln", form: "/v1/forms/fire" }],
};
const good: Record<string, unknown> = {
  "/v1/plugin.json": manifest, "/v1/health": { ok: true }, "/v1/status": { tone: "ok", line: "All kilns warm.", numbers: [] },
  "/v1/needs": { items: [] }, "/v1/agents": { agents: [{ key: "firing", tone: "ok", line: "Fired." }] },
  "/v1/pages/kilns": { contract: "v1", kind: "summary", title: "Kilns", cards: [{ label: "Kilns warm", value: 4 }] },
  "/v1/forms/fire": { contract: "v1", kind: "form", title: "Fire a kiln", fields: [{ key: "name", label: "Kiln name", kind: "text" }], submit: { label: "Show the plan", plan: { action: "fire" } } },
};
const odd = { a: { b: [1] } };
const garbage: Record<string, unknown> = {
  "/v1/plugin.json": manifest, "/v1/status": { tone: odd, line: odd, numbers: [null, { label: odd }] },
  "/v1/needs": { items: [null, 5, { id: odd, title: [1] }] }, "/v1/agents": { agents: [{ key: ["firing"] }, { key: odd }, null] },
  "/v1/pages/kilns": ["not", "a", "page"],
  "/v1/forms/fire": { kind: "form", title: odd, chips: [odd], submit: { label: odd }, fields: [null, { key: "name", label: "Kiln name", kind: "list", pairs: true, quick_keys: 5, add_label: odd, rows: [null, { key: odd }] }] },
};
const huge = JSON.stringify({ contract: "v1", kind: "summary", title: "Kilns", checks: Array.from({ length: 90_000 }, (_, i) => ({ label: "c" + i })) });

const server = plugIn("kilns", (req, res: ServerResponse) => {
  req.resume();
  const path = (req.url || "").split("?")[0];
  if (state === "hangs") return;
  if (state === "crashes") { res.writeHead(500, { "Content-Type": "text/plain" }); res.end("Traceback (most recent call last):\n  KeyError: 'kiln'"); return; }
  const page = path === "/v1/pages/kilns";
  const doc = (state === "garbage" ? garbage : good)[path];
  res.writeHead(doc ? 200 : 404, { "Content-Type": "application/json" });
  if (page && state === "huge") res.end(huge);
  else if (page && state === "over the limit") res.end(JSON.stringify({ ...(doc as object), line: "x".repeat(3_000_000) }));
  else res.end(JSON.stringify(doc || { message: "no such page" }));
});

test.beforeEach(() => { state = "ok"; test.setTimeout(90_000); });
test.afterEach(() => { state = "ok"; server.closeAllConnections(); });

/** From the page that is open: search, another tool's page, Home. All by pressing, never by loading afresh. */
async function restWorks(page: Page) {
  const main = page.getByRole("main");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("lamps");
  await expect(page.getByRole("option", { name: /Lamps/ }).first()).toBeVisible({ timeout: 5_000 });
  await page.keyboard.press("Escape");
  await menu(page).getByRole("link", { name: /^Lamps/ }).first().click();
  await expect(main.getByRole("button", { name: /^Hall/ })).toBeVisible({ timeout: 5_000 });
  await menu(page).getByRole("link", { name: /^Home/ }).click();
  await expect(main.getByText("The hall lamp is off")).toBeVisible({ timeout: 15_000 });
  await expect(main).not.toContainText(TECHNICAL);
  await expect(page.getByText("This page didn’t open")).toHaveCount(0);
  await expect(menu(page).getByRole("link", { name: /^Kilns/ }).first()).toBeVisible();
}

const SAID: [State, RegExp][] = [
  ["crashes", /^Kilns \(test\).*went wrong on its side/],
  ["hangs", /^Kilns \(test\): it took too long to answer$/],
  ["garbage", /cannot read|could not be read/],
  ["over the limit", /^Kilns \(test\)/],
];
for (const [how, words] of SAID) {
  test(`a tool that ${how === "garbage" ? "answers garbage" : how === "over the limit" ? "answers past the size limit" : how}: its page says why, everything else works, and it comes back`, async ({ page }) => {
    state = how;
    await open(page, "/p/kilns/kilns");
    const main = page.getByRole("main");
    await expect(main.getByTestId("tool-failed").getByRole("alert")).toHaveText(words, { timeout: 30_000 });
    // The tool's own words and the HTTP code stay folded under Details.
    await expect(main.getByTestId("tool-failed").getByRole("alert")).not.toContainText(TECHNICAL);
    await restWorks(page);
    state = "ok";
    await menu(page).getByRole("link", { name: /^Kilns/ }).first().click();
    const again = main.getByRole("button", { name: "Try again", exact: true }); // the page's own, not a card's on Home
    await expect(again.or(main.getByText("Kilns warm")).first()).toBeVisible({ timeout: 15_000 });
    if (await again.isVisible()) await again.click();
    await expect(main.getByText("Kilns warm")).toBeVisible({ timeout: 15_000 });
  });
}

test("a tool that sends 90,000 parts: the page says it is cut, and the menu still answers", async ({ page }) => {
  state = "huge";
  await open(page, "/p/kilns/kilns");
  await expect(page.getByRole("main").getByText("This page is too long to show whole.")).toBeVisible({ timeout: 30_000 });
  await restWorks(page);
});

test("a garbage form opened from the search box: the card stays readable and the page behind it stays", async ({ page }) => {
  state = "garbage";
  await open(page, "/settings/appearance");
  await page.keyboard.press("Control+k");
  await page.getByRole("combobox").fill("fire a kiln");
  await page.getByRole("option", { name: /Fire a kiln/ }).first().click();
  await expect(card(page).getByText(/^Kiln name/).first()).toBeVisible();
  await expect(card(page)).not.toContainText(TECHNICAL);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await restWorks(page);
});
