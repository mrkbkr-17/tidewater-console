import { expect, test, type Page } from "@playwright/test";
import { crowded, faults, ready } from "./canals";
import { IN_MENU, LONG_NAME, TOOLS, hanging, withCrowd } from "./crowd";
import { card, menu, open } from "./kit";

// Twenty tools plugged in at once, beside sample mode's own two: Home, the menu, search, Health and every card fit, keep
// their order, and one slow tool never holds the others. speed.spec.ts has the times.

withCrowd();

const yards = (names: string[]) => names.filter((n) => TOOLS.some((t) => t.label === n));
const inBox = (page: Page, box: string, entry: string) => page.evaluate(([b, e]) => {
  const outer = document.querySelector(b)!.getBoundingClientRect(), inner = document.querySelector(b + " " + e)!.getBoundingClientRect();
  return inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
}, [box, entry]);

for (const [size, width, height] of [["phone", 390, 844], ["tablet", 768, 1024], ["computer", 1280, 800]] as const) {
  test("every page and pop-up fits with twenty tools (" + size + ")", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height });
    const bad: Record<string, string[]> = {};
    const look = async (name: string) => { const f = [...await faults(page), ...await crowded(page)]; if (f.length) bad[name] = f; };
    for (const path of ["/", "/services", "/p/yard-20/overview", "/settings/tools/yard-07"]) { await ready(page, path); await look(path); }
    await ready(page, "/");
    for (const name of [/^Show all \d+ lanes$/, /^Show all \d+ checks$/]) await page.getByRole("button", { name }).click();
    await look("Home, unfolded");
    await page.getByRole("button", { name: "Customize" }).click();
    await look("Customize");
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+k");
    for (const words of ["", "harbour", "boat"]) { await page.getByRole("combobox").fill(words); await expect(page.getByRole("option").first()).toBeVisible(); await look("search: " + words); }
    // A tool's long name never squeezes out what the line is.
    await page.getByRole("combobox").fill("harbour order");
    const words = page.getByRole("option", { name: /Order a boat/ }).getByText("Order a boat");
    expect(await words.evaluate((e) => e.scrollWidth <= e.clientWidth + 1), "the action's name is whole").toBe(true);
    expect(bad).toEqual({});
  });
}

test.describe("in a right-to-left browser", () => {
  test.use({ locale: "ar-EG" });
  for (const [size, width, height] of [["phone", 390, 844], ["computer", 1280, 800]] as const) {
    test("twenty tools fit in the mirrored page too (" + size + ")", async ({ page }) => {
      await page.setViewportSize({ width, height });
      await ready(page, "/");
      await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
      const bad: Record<string, string[]> = {};
      const look = async (name: string) => { const f = [...await faults(page), ...await crowded(page)]; if (f.length) bad[name] = f; };
      for (const name of [/^Show all \d+ lanes$/, /^Show all \d+ checks$/]) await page.getByRole("button", { name }).click();
      await look("Home, unfolded");
      // A lane's name is one English text: the tool first, then the lane, at the right edge.
      const lane = page.getByTitle(LONG_NAME + " · Crane"), at = async (words: string) => (await lane.getByText(words, { exact: true }).boundingBox())!;
      expect((await at(LONG_NAME)).x).toBeLessThan((await at("Crane")).x);
      const [name, row] = await lane.evaluate((e) => [e, e.parentElement!].map((x) => x.getBoundingClientRect().right));
      expect(Math.abs(name - row)).toBeLessThan(2);
      await page.keyboard.press("Control+k");
      await page.getByRole("combobox").fill("harbour");
      await expect(page.getByRole("option").first()).toBeVisible();
      await look("search");
      expect(bad).toEqual({});
    });
  }
});

test("Home, the menu, Now, Services and the agents list the tools in the same order each time", async ({ page }) => {
  const byId = TOOLS.map((t) => t.label);
  for (let turn = 0; turn < 2; turn++) {
    await ready(page, "/");
    expect(yards(await menu(page).getByRole("link").allInnerTexts())).toEqual(IN_MENU.map((t) => t.label));
    expect(await page.locator("[data-card^='tool:yard-']").evaluateAll((cards) => cards.map((c) => c.getAttribute("data-card")!.slice(5)))).toEqual(TOOLS.map((t) => t.id));
    expect(yards(await page.getByRole("region", { name: "Now" }).getByRole("link").locator("span:first-child").allInnerTexts())).toEqual(byId);
    await ready(page, "/services");
    expect(yards(await page.getByRole("main").locator("span.font-medium").allInnerTexts())).toEqual(byId);
  }
});

test("the page's own entry is in sight in the menu, and a menu scrolled by hand stays put", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 700 });
  for (const path of ["/p/yard-18/overview", "/settings/tags", "/"]) {
    await ready(page, path);
    await expect.poll(() => inBox(page, ".side-menu-list", "[aria-current=page]"), path).toBe(true);
  }
  const list = page.locator(".side-menu-list");
  await list.evaluate((e) => { e.scrollTop = 300; });
  await page.getByRole("button", { name: /^Show all \d+ checks$/ }).click();
  expect(await list.evaluate((e) => e.scrollTop)).toBe(300);
});

test("More on a phone has the menu's headings and opens at the page's own entry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page, "/p/yard-18/overview");
  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "More" }).click();
  await expect(card(page).getByText("Harbour", { exact: true })).toBeAttached();
  await expect(card(page).getByText("Canal", { exact: true })).toBeAttached();
  await expect(card(page).getByRole("link", { name: "Yard 18" })).toBeInViewport({ ratio: 1 });
});

test("long cards on Home are folded, never a check that needs a look; Back and paper keep the whole", async ({ page }) => {
  await ready(page, "/");
  const checks = page.getByRole("list", { name: "Health checks" }).getByRole("listitem");
  await expect(checks).toHaveCount(12);
  await expect(checks.first()).toContainText("Yard 11 · Gate answers");
  await page.emulateMedia({ media: "print" });
  expect(await checks.count(), "all on paper").toBeGreaterThan(60);
  await page.emulateMedia({ media: "screen" });
  await page.getByRole("button", { name: /^Show all \d+ checks$/ }).click();
  expect(await checks.count()).toBeGreaterThan(60);
  await menu(page).getByRole("link", { name: "Yard 01" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Yard 01" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("button", { name: "Show the first 12 checks" })).toBeVisible();
  // Two lanes of one tool with a long name can be told apart.
  const lane = page.getByTitle(LONG_NAME + " · Crane");
  await page.getByRole("button", { name: /^Show all \d+ lanes$/ }).click();
  await expect(lane.getByText("Crane")).toBeInViewport({ ratio: 0 });
  expect(await lane.getByText("Crane").evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
});

test("Ctrl K finds rows of every tool: the five best, and how many there are", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  const box = page.getByRole("combobox"), options = page.getByRole("option");
  expect(((await box.getAttribute("placeholder")) || "").length, "the hint is short").toBeLessThan(90);
  await box.fill("boat-yard");
  await expect(page.getByRole("group", { name: `, 5 of ${200 * TOOLS.length}` })).toBeVisible();
  await box.fill("boat-yard-20-19");
  await expect(options).toHaveCount(5);   // of the ten
  await box.fill("boat-yard-20-199");
  await expect(options).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/p\/yard-20\/boats\?q=boat-yard-20-199/);
});

test("eight tools that never answer hold up nobody else, and say so on their own cards", async ({ page }) => {
  for (const t of TOOLS.slice(0, 8)) hanging.add(t.id);
  await open(page);
  for (const t of TOOLS.slice(8)) await expect(page.locator("[data-card='tool:" + t.id + "'] .hero-num")).toBeVisible({ timeout: 5_000 });
  await expect(page.getByText("Open the gate of Yard 01?")).toBeVisible();
  await expect(page.getByText("Loading its numbers…").or(page.getByText("It is slow to answer. Still waiting for its numbers."))).toHaveCount(8);
  await expect(page.locator("[data-card^='tool:yard-'] [data-testid=numbers-failed]")).toHaveCount(8, { timeout: 20_000 });
});
