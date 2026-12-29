import { expect, test, type Page } from "@playwright/test";
import { CARDS, LINE, PAGES, WORD, cardLoaded, countRequests, faults, ready, unreadable, withCanals } from "./canals";
import { card } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Very long names, ids and messages wrap or are trimmed with dots, and trimmed words can be read whole on hover, on every
// page, card, table and pop-up, on a phone and a computer. The stand-in
// "Canals (test)" sends far longer words than in narrow-screens.spec.ts: a 200-letter id with no spaces, a 600-letter
// message, a long tool, section, tab and agent name. Screenshots go to E2E_SHOTS when it is set (look checks).

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png", fullPage: true }); };

// Hyphens let a browser break a line; the digest at its end (128 letters) gives it nowhere to break.
export const LONG_ID = "arn:aws:s3:::" + "northern-canal-water-levels-archive-".repeat(2) + "eu-west-2/"
  + "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const LONG_LINE = Array.from({ length: 5 }, () => LINE).join(" ");
// The tool's own names at the console's limit of 40 letters; ids and messages far longer, in its pages.
withCanals({ [WORD]: LONG_ID, [LINE]: LONG_LINE }, {
  "Canals (test)": "Canals of the northern water board, test", "Canals and waterways": "Canals, waterways, locks and weirs north",
  "Lock keeper": "Lock keeper for every weir and both dams", "Order a new lock": "Order a new lock for the northern canal",
});

const WIDTHS = [["phone", 390, 844], ["computer", 1280, 800]] as const;

for (const [size, width, height] of WIDTHS) {
  test("every page with very long words fits and can be read whole (" + size + ")", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height });
    const bad: Record<string, string[]> = {};
    for (const path of PAGES) {
      await ready(page, path);
      const f = [...await faults(page), ...await unreadable(page)];
      if (f.length) bad[path] = f;
      await shot(page, "long-" + width + path.replace(/\//g, "_"));
    }
    expect(bad).toEqual({});
  });

  test("every pop-up card with very long words fits and can be read whole (" + size + ")", async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height });
    const bad: Record<string, string[]> = {};
    await countRequests(page);
    for (const [i, [path, press]] of CARDS.entries()) {
      await ready(page, path);
      // "You:" (the person) is a button on a phone only; on a computer it sits in the menu.
      if (!await page.getByRole("button", { name: press[0] }).count()) { expect(width, path + " " + press[0]).toBeGreaterThan(1000); continue; }
      for (const name of press) await page.getByRole("button", { name }).first().click({ timeout: 5_000 });
      await expect(card(page)).toBeVisible();
      await cardLoaded(page);
      const f = [...await faults(page), ...await unreadable(page)];
      if (f.length) bad[path + " " + press.join(" ")] = f;
      await shot(page, "long-" + width + "-card-" + i);
    }
    expect(bad).toEqual({});
  });
}

const LONG_KEY = "cost-centre-of-the-northern-water-board-" + "and-every-lock-keeper-".repeat(4).slice(0, -1);
const LONG_MESSAGE = "The water board refused it: " + LONG_ID + " is kept by another keeper. " + LONG_LINE;

/** Adds a row of very long words to a settings table's answer, as the console sent it. */
async function longRow(page: Page, path: string, add: (doc: Record<string, unknown[]>) => void) {
  await page.route((u) => u.pathname === path, async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const res = await r.fetch();
    const doc = await res.json();
    add(doc);
    await r.fulfill({ response: res, json: doc });
  });
}

for (const [size, width, height] of WIDTHS) {
  test("tables with very long keys, values and help wrap or trim, and their edit cards too (" + size + ")", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    await longRow(page, "/api/v1/settings/tags", (doc) => doc.rules.push({ key: LONG_KEY, rule: "suggested", values: [LONG_ID, "north"], help: LONG_LINE }));
    await longRow(page, "/api/v1/settings/naming", (doc) => {
      const s = doc.services[0] as Record<string, unknown>;
      doc.services.push({ ...s, service: "long", label: "Northern canal archive bucket for the water board", pattern: "{project}-" + LONG_KEY + "-{name}",
        help: LONG_LINE, examples: { project: "canals-" + LONG_KEY + "-levels", personal: "lena-" + LONG_KEY } });
    });
    const bad: Record<string, string[]> = {};
    for (const [path, edit] of [["/settings/tags", "Edit " + LONG_KEY], ["/settings/naming", "Edit Northern canal archive bucket for the water board"]]) {
      await ready(page, path);
      await expect(page.getByRole("main")).toContainText(LONG_KEY);
      let f = [...await faults(page), ...await unreadable(page)];
      if (f.length) bad[path] = f;
      await shot(page, "long-" + width + "-table" + path.replace(/\//g, "_"));
      await page.getByRole("button", { name: edit }).click();
      await expect(card(page)).toBeVisible();
      f = [...await faults(page), ...await unreadable(page)];
      if (f.length) bad[path + " " + edit] = f;
      await shot(page, "long-" + width + "-table-card" + path.replace(/\//g, "_"));
      await card(page).getByRole("button", { name: "Cancel" }).click();
    }
    expect(bad).toEqual({});
  });

  test("a very long refusal, a long held message and its toast are shown whole (" + size + ")", async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize({ width, height });
    await page.route(/\/api\/v1\/plugins\/canals\/plan$/, (r) => r.fulfill({ status: 422, json: { error: LONG_MESSAGE } }));
    await ready(page, "/p/canals/canals");
    await page.getByRole("button", { name: /^Plan inspection$/ }).first().click();
    await expect(card(page)).toContainText(LONG_ID);
    await expect(card(page)).toContainText(LONG_LINE);
    expect([...await faults(page), ...await unreadable(page)], "refused").toEqual([]);
    await shot(page, "long-" + width + "-refused");
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.unroute(/\/api\/v1\/plugins\/canals\/plan$/);
    await page.route(/\/api\/v1\/plugins\/canals\/plan$/, (r) => r.fulfill({ json: { status: "planned", plan: { action: "inspect" }, summary: "Inspect " + LONG_ID } }));
    await page.route(/\/api\/v1\/plugins\/canals\/apply$/, (r) => r.fulfill({ json: { status: "held", message: LONG_MESSAGE } }));
    await page.getByRole("button", { name: /^Plan inspection$/ }).first().click();
    await card(page).getByRole("button", { name: "Make these changes" }).click();
    await expect(card(page)).toContainText(LONG_LINE);
    const toast = page.getByTestId("toast");
    await expect(toast).toContainText(LONG_ID);
    expect([...await faults(page), ...await unreadable(page)], "held").toEqual([]);
    const box = (await toast.boundingBox())!;
    expect(box.x, "the toast starts on the screen").toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, "the toast ends on the screen").toBeLessThanOrEqual(width);
    expect(await toast.evaluate((t) => t.scrollWidth <= t.clientWidth + 1), "the toast's words wrap inside it").toBe(true);
    await shot(page, "long-" + width + "-held");
  });
}

test("a trimmed name shows its whole text when the mouse is over it, and the tip goes once it fits", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page, "/p/canals/canals");
  await page.getByRole("button", { name: /^arn:aws/ }).first().click();
  const title = card(page).getByRole("heading").first().locator("span").last();
  await expect(title).toHaveText(LONG_ID);
  expect(await title.evaluate((e) => e.scrollWidth > e.clientWidth), "trimmed").toBe(true);
  await title.hover();
  await expect(title).toHaveAttribute("title", LONG_ID);
  // Wide enough for it all: the tip is taken away, as nothing is hidden.
  await title.evaluate((e) => { e.style.maxWidth = "none"; e.style.overflow = "visible"; });
  await page.mouse.move(0, 0);
  await title.hover();
  await expect(title).not.toHaveAttribute("title", /./);
});
