import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { card, menu, open, pluginsDir, stub, TECHNICAL } from "./kit";

// Plain failure messages, from the made-up Pumps tool that fails on purpose (stub-tool.mjs): what a person reads is
// a plain sentence; the operation names and error codes stay folded under Details.

async function action(page: import("@playwright/test").Page, pump: string, label: string) {
  await open(page, "/p/pumps/pumps");
  await page.getByRole("main").getByRole("button", { name: new RegExp(`^${pump}`) }).click();
  await card(page).getByRole("button", { name: label, exact: true }).click();
}

test("a missing permission: plain sentence, nothing changed, the codes under Details", async ({ page }) => {
  await action(page, "North pump", "Restart");
  await card(page).getByRole("button", { name: "Make these changes" }).click();
  const c = card(page);
  await expect(c.getByText("The cloud refused this change: the tool is not allowed to do it yet (a missing permission). Nothing was changed.")).toBeVisible();
  const steps = c.getByLabel("Steps");
  await expect(steps).toBeHidden();
  await c.getByText("Details", { exact: true }).click();
  await expect(steps).toContainText("RestartPump (AccessDenied)");
});

test("a change that stopped half way says one step went through", async ({ page }) => {
  await action(page, "North pump", "Flush");
  await card(page).getByRole("button", { name: "Make these changes" }).click();
  await expect(card(page).getByText("The change did not go through. One step went through before it stopped; see Details.")).toBeVisible();
});

test("a tool's refusal is amber with its reason and a Close", async ({ page }) => {
  await action(page, "North pump", "Seal");
  const alert = card(page).getByRole("alert");
  await expect(alert).toHaveText("Pumps (test): The pump is running; stop it first.");
  await expect(alert).toHaveAttribute("data-tone", "warn");
  await expect(card(page).getByText("Working out the exact changes")).toHaveCount(0);
  await card(page).getByText("Close", { exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a tool that breaks while planning: red, plain, no traceback on the screen", async ({ page }) => {
  await action(page, "North pump", "Drain");
  const alert = card(page).getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toHaveAttribute("data-tone", "crit");
  await expect(alert).toHaveText("Pumps (test): something went wrong on its side; try again in a minute");
  await expect(alert).not.toContainText(TECHNICAL);
  // The tool's own words are one click away, for whoever looks after it.
  await card(page).getByText("Details", { exact: true }).click();
  await expect(card(page).getByTestId("problem-details")).toContainText("HTTP 500: Traceback");
});

test("a page the tool cannot draw: a plain problem, not the tool's raw error", async ({ page }) => {
  await open(page, "/p/pumps/pump-health");
  const alert = page.getByRole("main").getByRole("alert");
  await expect(alert).toBeVisible();
  await expect(alert).toContainText("Pumps (test)");
  await expect(alert).not.toContainText(/upstream connect error|disconnect\/reset/);
  await expect(alert).not.toContainText(TECHNICAL);
  // Home's card for the tool says the same, instead of "Loading its numbers…" for ever.
  await open(page);
  const tool = page.getByRole("region", { name: "Pumps" });
  await expect(tool.getByTestId("numbers-failed")).toHaveText(
    "Its numbers could not be read just now. Pumps (test): something went wrong on its side; try again in a minute.");
});

test.describe("a tool that stops answering", () => {
  test.afterEach(async ({ request }) => { await request.post(`${stub}/control/up`); });

  test("its page, Home and Services say so plainly, and the rest of the console works", async ({ page, request }) => {
    await request.post(`${stub}/control/down`);
    await open(page, "/p/pumps/pumps");
    const alert = page.getByRole("main").getByRole("alert");
    await expect(alert).toContainText("Pumps (test)");
    await expect(alert).toContainText(/did not answer/);
    await expect(alert).not.toContainText(TECHNICAL);
    await open(page);
    await expect(page.getByText("Not answering just now: Pumps (test).")).toBeVisible();
    await expect(page.getByRole("region", { name: "Pumps" }).getByTestId("numbers-failed")).toContainText("did not answer");
    await expect(page.getByText("The hall lamp is off")).toBeVisible();
    await open(page, "/p/lamps/lamps");
    await expect(page.getByRole("main").getByRole("button", { name: /^Hall/ })).toBeVisible();
  });
});

test("a registration file the console refuses shows on Services with its reason", async ({ page }) => {
  const file = join(pluginsDir, "kettle.json");
  writeFileSync(file, JSON.stringify({ id: "kettle", base_url: "ftp://127.0.0.1:1", manifest: "/v1/plugin.json" }));
  try {
    await expect(async () => {
      await open(page, "/services");
      await expect(page.getByText("1 refused")).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 45_000 });
    await expect(page.getByRole("main")).toContainText("base_url must be a plain http or https address");
    // The rest of the console carries on.
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: /^Lamps/ })).toBeVisible();
  } finally {
    rmSync(file, { force: true });
  }
});

test("the whole page never shows a technical word to a person on any tab", async ({ page }) => {
  for (const path of ["/", "/services", "/p/lamps/lamps", "/p/lamps/lamps-overview", "/p/lamps/chat", "/p/pumps/pumps",
    "/settings/tags", "/settings/naming", "/settings/tools/lamps", "/settings/appearance"]) {
    await open(page, path);
    await page.waitForLoadState("networkidle");
    await expect(page.getByRole("main"), path).not.toContainText(TECHNICAL);
  }
});

// Error pages: an address that is not the console's, an address that is not
// a page of the app, and a file of an older build.
test("an address that is not the console's is a plain page with a way home", async ({ page }) => {
  const r = await page.goto("/no-such-address");
  expect(r?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "Not here" })).toBeVisible();
  await expect(page.locator("body")).not.toContainText("detail");
  await page.getByRole("link", { name: "Go to the console" }).click();
  await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
});

test("an address under the app that is not a page says Not here inside the working console", async ({ page }) => {
  await open(page, "/no/such/page");
  await expect(page.getByRole("main").getByRole("heading", { name: "Not here" })).toBeVisible();
  await expect(menu(page).getByRole("link", { name: /^Lamps/ })).toBeVisible();
});

test("the API answers its own refusals in words the pages can read", async ({ request }) => {
  const missing = await request.get("/api/v1/no-such-thing");
  expect(missing.status()).toBe(404);
  expect(await missing.json()).toEqual({ error: "The console has no such address.", details: "HTTP 404" });
  const old = await request.get("/app/assets/index-older-build.js");
  expect(old.status()).toBe(404);
  expect((await old.json()).error).toContain("Reload the page");
});

test.describe("a broken tool page leaves the console usable", () => {
  test.afterEach(async ({ request }) => { await request.post(`${stub}/control/page/`); });

  for (const [fault, words] of [
    ["down", "it did not answer"],
    ["slow", "it took too long to answer"],
    ["json", "it sent an answer the console cannot read"],
    ["refused", "it did not accept the console's signed call"],
    ["huge", "it answered with too much"],
    ["links", "links the console cannot open"],
  ]) {
    test(fault, async ({ page, request }) => {
      test.setTimeout(55_000);
      const crashes: string[] = [];
      page.on("pageerror", error => crashes.push(error.message));
      await request.post(`${stub}/control/page/${fault}`);
      await open(page, "/p/pumps/pumps");
      const main = page.getByRole("main");
      await expect(main.getByRole("alert")).toContainText(words, { timeout: 42_000 });
      await expect(main).not.toContainText("This page didn’t open");
      await expect(main).not.toContainText("Outside");
      await menu(page).getByRole("link", { name: /^Lamps/ }).first().click();
      await expect(page).toHaveURL(/\/p\/lamps\//);
      expect(crashes).toEqual([]);
    });
  }
});
