import { expect, test, type Page } from "@playwright/test";
import { faults } from "./canals";
import { menu, open } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Long names in the side menu wrap to a second line, at most two, with the full name as the title; short names keep the row
// they had. The names are put into the console's own answers here. Screenshots go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const TOOL = "Harbour water levels and tide warnings N", SCREEN = "Harbour timetable and visitor berths";
const AGENTS = ["Amazon EC2 guardrails", "Amazon Redshift night watch", "Bucket watch",
  "Every weir, lock and dam in the whole of the northern water board", "NightWatchForEveryWeirAndBothDams"];

async function longNames(page: Page) {
  const change = (path: string, edit: (doc: any) => void) => page.route((u) => u.pathname === path, async (route) => {
    const answer = await route.fetch(), doc = await answer.json();
    edit(doc);
    await route.fulfill({ response: answer, json: doc });
  });
  await change("/api/v1/plugins", (d) => { for (const p of d.plugins) if (p.id === "pumps") p.section = { ...p.section, label: TOOL }; });
  await change("/api/v1/plugins/agents", (d) => { d.rows = AGENTS.map((label, i) => ({ plugin: "lamps", key: "a" + i, label, tone: "ok", line: "Went round." })); });
  await change("/api/v1/me", (d) => { d.other_screens = [{ label: SCREEN, url: "https://harbour.example.com/" }, { label: "Tides", url: "https://tides.example.com/" }]; });
}

/** How a name is drawn: its row's height, its lines, whether all of it is in sight. */
const drawn = (page: Page, name: string) => page.locator(".side-menu").getByText(name, { exact: true }).evaluate((e) => {
  const words = document.createRange();
  words.selectNodeContents(e);
  const box = e.getBoundingClientRect(), tops = new Set([...words.getClientRects()].filter((r) => r.top < box.bottom - 2).map((r) => Math.round(r.top)));
  return { row: e.closest("a")!.getBoundingClientRect().height, lines: tops.size, whole: e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1 };
});

for (const [size, width, height] of [["computer", 1280, 900], ["tablet", 768, 1024]] as const) {
  test("long names in the side menu wrap to two lines, short ones stay as they were (" + size + ")", async ({ page }) => {
    await longNames(page);
    await page.setViewportSize({ width, height });
    await open(page);
    await expect(page.locator(".side-menu").getByText(AGENTS[0], { exact: true })).toBeVisible();
    if (shots) await page.locator(".side-menu").screenshot({ path: shots + "/menu-names-" + size + ".png" });
    for (const name of [AGENTS[0], AGENTS[1], SCREEN]) expect(await drawn(page, name), name).toMatchObject({ lines: 2, whole: true });
    // Longer than two lines: cut there, and the title has the rest.
    for (const name of [TOOL, AGENTS[3]]) {
      expect((await drawn(page, name)).lines, name).toBe(2);
      await expect(page.locator(".side-menu [title^=\"" + name + "\"]")).toHaveCount(1);
    }
    await expect(page.locator(".side-menu [title=\"" + SCREEN + "\"]")).toHaveCount(1);
    for (const [name, row] of [["Home", 34], ["Lamps", 34], ["Settings", 34], [AGENTS[2], 30], ["Tides", 30]] as const)
      expect(await drawn(page, name), name).toEqual({ row, lines: 1, whole: true });
    expect(await faults(page)).toEqual([]);
  });
}

test("on a phone the bar at the foot keeps its height with a long name", async ({ page }) => {
  await longNames(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/app/");
  const bar = page.getByRole("navigation", { name: "Sections" });
  await expect(bar.getByText(TOOL)).toBeVisible();
  if (shots) await bar.screenshot({ path: shots + "/menu-names-phone.png" });
  for (const entry of await bar.getByRole("link").all()) expect((await entry.boundingBox())!.height).toBe(60);
  await expect(menu(page)).toBeHidden();
  expect(await faults(page)).toEqual([]);
});
