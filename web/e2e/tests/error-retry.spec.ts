import { expect, test, type Locator, type Page, type Route } from "@playwright/test";
import { card, goWhole, menu, open, TECHNICAL } from "./kit";

// Try again on every page and card: pressed several times it asks once, the keyboard stays on
// it while it asks and goes on from the page or card once that is there, a press that fails again says so, all in plain words.
// The faults are made in the browser, so the console and the other tests are untouched.

const shots = process.env.E2E_SHOTS || "";
const WHY = "The lamp cupboard is locked.";
const AGAIN = "Asked again. That did not work either.";

/** One address that fails, is held, or goes through; counts what was asked. */
async function fault(page: Page, api: RegExp) {
  const at = { state: "fails" as "fails" | "held" | "ok", asked: 0, waiting: [] as Route[] };
  const fail = (r: Route) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: WHY }) }).catch(() => {});
  await page.route(api, async (r) => {
    if (r.request().method() !== "GET") { await r.continue(); return; }
    at.asked += 1;
    if (at.state === "fails") await fail(r);
    else if (at.state === "held") at.waiting.push(r);
    else await r.continue();
  });
  return { at,
    /** The held requests fail, and so does what is asked next. */
    fail: async () => { at.state = "fails"; await Promise.all(at.waiting.splice(0).map(fail)); },
    /** The held requests go through, and so does what is asked next. */
    go: async () => { at.state = "ok"; await Promise.all(at.waiting.splice(0).map((r) => r.continue().catch(() => {}))); } };
}

/** Focus is on something in `where` (or on it), not on the page body. */
const inside = (where: Locator) => expect.poll(() => where.evaluate((el) => el.contains(document.activeElement))).toBe(true);

/** The whole walk for one button: three quick presses, a second failure, a press that works. */
async function walk(page: Page, where: Locator, name: string, f: Awaited<ReturnType<typeof fault>>, shot = "") {
  const suffix = name ? ` (${name})` : "";
  const button = where.getByRole("button", { name: "Try again" + suffix, exact: true });
  const asking = where.getByRole("button", { name: "Asking again…" + suffix, exact: true });
  await expect(button).toBeVisible({ timeout: 15_000 });
  await expect(where).toContainText(WHY);

  f.at.state = "held";
  let before = f.at.asked;
  await button.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Space");
  await expect(asking).toBeFocused();
  await expect(asking).toBeDisabled();   // said to a screen reader as switched off, without losing its place
  await asking.click({ force: true });
  await expect(where).toContainText(WHY);
  await page.waitForTimeout(300);
  expect(f.at.asked - before, "requests for four presses").toBe(1);
  if (shot) await page.screenshot({ path: `${shots}/${shot}-asking.png` });

  await f.fail();
  await expect(where.getByText(AGAIN)).toBeVisible({ timeout: 10_000 });
  await expect(button).toBeFocused();
  await expect(where).not.toContainText(TECHNICAL);
  if (shot) for (const look of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: look });
    await page.screenshot({ path: `${shots}/${shot}-again-${look}.png` });
  }

  f.at.state = "held";
  before = f.at.asked;
  await page.keyboard.press("Enter");
  await expect(asking).toBeFocused();
  await expect(where.getByText(AGAIN)).toHaveCount(0);
  expect(f.at.asked - before).toBe(1);
  await f.go();
  await expect(button).toHaveCount(0, { timeout: 10_000 });
  await expect(asking).toHaveCount(0);
}

const PAGES: [string, string, RegExp][] = [
  ["Tags", "/settings/tags", /v1\/settings\/tags$/], ["Naming", "/settings/naming", /v1\/settings\/naming$/],
  ["Updates", "/settings/updates", /v1\/updates$/], ["a tool's settings", "/settings/tools/lamps", /v1\/plugins\/lamps\/settings$/],
  ["Services", "/services", /v1\/plugins$/], ["a tool's page, the tool list", "/p/lamps/lamps", /v1\/plugins$/],
  ["a tool's list", "/p/lamps/lamps", /lamps\/pages\/lamps$/], ["a tool's overview", "/p/lamps/lamps-overview", /lamps\/pages\/[^/]*overview[^/]*$/],
  ["an agent, the agent list", "/agents/lamps/lamp-check", /v1\/plugins\/agents$/], ["an agent", "/agents/lamps/lamp-check", /pages\/agents\/lamp-check$/],
];
for (const [name, path, api] of PAGES) {
  test(`${name}: Try again asks once, keeps the keyboard, says a second failure`, async ({ page }) => {
    const f = await fault(page, api);
    await page.goto("/app" + path);
    const main = page.getByRole("main");
    await walk(page, main, "", f, shots && name === "Tags" ? "error-retry-page" : "");
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(main.getByText(WHY)).toHaveCount(0);
    await inside(main);
  });
}

for (const [path, name, api] of [["/", "Now", /v1\/plugins\/now$/], ["/", "Needs you", /v1\/plugins\/needs$/], ["/", "Tools you can add", /v1\/catalog$/],
  ["/services", "Agents", /v1\/plugins\/agents$/]] as const) {
  test(`${path}, the ${name} card: Try again asks once and the keyboard stays with the card`, async ({ page }) => {
    const f = await fault(page, api);
    // Home asks once more by itself when a card that needs the same answer joins it; a press just then rightly does nothing.
    await goWhole(page, "/app" + path);
    const main = page.getByRole("main");
    await walk(page, main, name, f, shots && name === "Now" ? "error-retry-card" : "");
    await inside(main);
    expect(await page.evaluate(() => document.activeElement?.id), "the card, not the top of the page").not.toBe("content");
  });
}

test("a record's card: Try again keeps the keyboard in the card", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  const f = await fault(page, /pages\/lamps\/kitchen$/);
  await page.goto("/app/p/lamps/lamps?open=kitchen");
  await walk(page, card(page), "", f);
  await inside(card(page));
});

test("a form's card: Try again keeps the keyboard in the card", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  const f = await fault(page, /forms\/lamp$/);
  await page.getByRole("button", { name: "New lamp" }).click();
  await walk(page, card(page), "", f);
  await expect(card(page).getByRole("combobox", { name: "Room" })).toBeVisible();
  await inside(card(page));
});

test("the search box: Try again asks once, then typing goes on in the box", async ({ page }) => {
  const f = await fault(page, /lamps\/pages\/lamps$/);
  await open(page, "/services");
  await expect(menu(page).getByRole("link", { name: /Lamps/ }).first()).toBeVisible();
  await page.keyboard.press("Control+k");
  const box = card(page);
  const again = box.getByRole("button", { name: "Try again (the lists not read)" });
  await expect(again).toBeVisible({ timeout: 15_000 });
  f.at.state = "held";
  const before = f.at.asked;
  await again.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(box.getByRole("button", { name: "Asking again… (the lists not read)" })).toBeFocused();
  expect(f.at.asked - before).toBe(1);
  await f.go();
  await expect(box.getByRole("combobox")).toBeFocused();
});
