import { expect, test, type Page } from "@playwright/test";
import { ready } from "./canals";
import { card } from "./kit";

// The open list of a searchable field in a pop-up card (a short card once cut the
// list off, showed two scroll bars and hid its button). A made-up short form, and a long one, stand in for the sample tool's
// New lamp form. Screenshots go to E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const NAMES = ["canal-gates", "canal-levels", "dock-photos", "ferry-times", "harbour-log", "lock-keys", "pier-plans", "tide-tables", "weather-notes"];
const choices = NAMES.map((n) => (n === "canal-levels" || n === "ferry-times" ? { value: n, label: n + " · already on", disabled: true } : { value: n, label: n }));
const store = { key: "store", label: "Store", kind: "choice", search: true, required: true, placeholder: "Search stores", choices };
const text = (n: number) => ({ key: "t" + n, label: "Note " + n, kind: "text" });
const form = (fields: object[]) => ({ contract: "v1", kind: "form", title: "Turn on request numbers", fields,
  line: "See how many requests a store gets and how many fail. You see the plan and confirm before anything changes.",
  submit: { label: "Show the plan", plan: { action: "create" } } });

async function openForm(page: Page, fields: object[], size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.emulateMedia({ colorScheme: "light" });
  await page.route("**/api/v1/plugins/lamps/forms/lamp", (r) => r.fulfill({ json: form(fields) }));
  await ready(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).first().click();
  await expect(card(page).locator("form")).toBeVisible();
}
const box = (page: Page) => card(page).getByRole("combobox", { name: "Store" });
const list = (page: Page) => card(page).getByRole("listbox", { name: "Store" });

/** What a person sees: the names wholly in the list and really on top, the boxes that scroll, and where the list lies. */
const seen = (page: Page) => list(page).evaluate((ul) => {
  const l = ul.getBoundingClientRect(), input = document.querySelector('[role="combobox"][aria-expanded="true"]')!.getBoundingClientRect();
  const names = [...ul.querySelectorAll('[role="option"]')].filter((o) => {
    const r = o.getBoundingClientRect();
    return r.top >= l.top && r.bottom <= l.bottom && r.top >= 0 && r.bottom <= innerHeight
      && [r.top + 3, r.bottom - 3].every((y) => ul.contains(document.elementFromPoint(r.left + r.width / 2, y)));
  }).length;
  const bars = [...ul.closest('[role="dialog"]')!.querySelectorAll("*")].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1).length;
  return { names, bars, side: l.top >= input.bottom ? "under" : l.bottom <= input.top ? "over" : "across", inside: l.left >= 0 && l.right <= innerWidth };
});

/** Both buttons at the form's foot are really on top, corner to corner. */
const buttonsFree = (page: Page) => card(page).getByTestId("form-footer").evaluate((foot) => [...foot.querySelectorAll("button")].every((b) => {
  const r = b.getBoundingClientRect();
  return r.width > 0 && [[r.left + 4, r.top + 4], [r.right - 4, r.bottom - 4]].every(([x, y]) => b.contains(document.elementFromPoint(x, y)));
}));

for (const [name, width, height] of [["1280", 1280, 900], ["390", 390, 844]] as const) {
  test(`a short card, ${name} wide: six names or more, one scroll bar, Escape shuts the list and then the card`, async ({ page, browser }) => {
    await openForm(page, [store], { width, height });
    await box(page).click();
    const s = await seen(page);
    expect(s.names).toBeGreaterThanOrEqual(6);
    // The buttons lie close under the box in a short card, so the list goes over the box: Cancel and the main one stay free.
    expect(s).toMatchObject({ bars: 1, side: "over", inside: true });
    expect(await buttonsFree(page)).toBe(true);
    // The grey line: said, passed over by a press and the arrows.
    const grey = card(page).getByRole("option", { name: /^canal-levels/ });
    await expect(grey).toHaveAttribute("aria-disabled", "true");
    await grey.click({ force: true });
    await expect(list(page)).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(box(page)).toHaveValue("dock-photos");
    await box(page).click();
    await page.keyboard.press("Escape");
    await expect(list(page)).toHaveCount(0);
    await expect(card(page)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    if (shots) {
      const twice = await browser.newContext({ deviceScaleFactor: 2, baseURL: test.info().project.use.baseURL });
      const p = await twice.newPage();
      await openForm(p, [store], { width, height });
      await box(p).click();
      await p.screenshot({ path: `${shots}/search-list-card-light-${name}.png` });
      await twice.close();
    }
  });
}

test("near the bottom of the screen the list opens over its box, and follows it when the card scrolls", async ({ page }) => {
  await openForm(page, [...Array.from({ length: 14 }, (_, i) => text(i)), store, text(20)], { width: 390, height: 844 });
  await box(page).scrollIntoViewIfNeeded();
  await box(page).evaluate((e) => e.scrollIntoView({ block: "end" }));
  await box(page).click();
  const s = await seen(page);
  expect(s.names).toBeGreaterThanOrEqual(6);
  expect(s).toMatchObject({ side: "over", inside: true });
  // Scrolled a little, it stays beside its box; out of sight, it goes too.
  const body = box(page).locator("xpath=ancestor::*[contains(@class,'overflow-y-auto')][1]");
  await body.evaluate((e) => { e.scrollTop -= 60; });
  await expect.poll(async () => (await seen(page)).side).not.toBe("across");
  await body.evaluate((e) => { e.scrollTop = 0; });
  await expect(list(page)).toBeHidden();
});

test("a phone's keyboard makes the screen short: the list stays on it and beside its box", async ({ page }) => {
  await openForm(page, [store], { width: 390, height: 844 });
  await box(page).click();
  await page.setViewportSize({ width: 390, height: 480 });
  await expect.poll(() => list(page).evaluate((ul) => { const r = ul.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; })).toBe(true);
  const s = await seen(page);
  expect(s.side).not.toBe("across");
  expect(s.names).toBeGreaterThanOrEqual(1);
});

for (const [name, width, height] of [["1280", 1280, 900], ["390", 390, 844], ["a phone with its keyboard", 390, 480]] as const) {
  test(`with the list open, a press outside shuts only the list, and Cancel can be pressed at once, ${name}`, async ({ page }) => {
    await openForm(page, [store], { width, height });
    await box(page).click();
    await expect(list(page)).toBeVisible();
    expect(await buttonsFree(page)).toBe(true);
    await page.mouse.click(3, height - 3);   // the dimmed page
    await expect(list(page)).toHaveCount(0);
    await expect(card(page)).toBeVisible();
    await box(page).click();
    await expect(list(page)).toBeVisible();
    await card(page).getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
}
