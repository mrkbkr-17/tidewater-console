import { expect, test, type Page } from "@playwright/test";
import { CARDS, PAGES, countRequests, faults, ready, settled, withCanals } from "./canals";
import { card } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Every page reads on a phone and a tablet: nothing is wider than the screen,
// nothing but a command to copy scrolls sideways, no words are cut off without dots, tables fold to cards and every
// menu entry can be reached. The stand-in "Canals (test)" sends long words and large numbers on every kind of page; it
// is plugged in for this file only. Screenshots go to E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png", fullPage: true }); };

withCanals();

const SIZES = [["small phone", 320, 640], ["phone", 390, 844], ["large phone", 600, 900], ["tablet", 768, 1024], ["wide tablet", 1024, 768]] as const;
for (const [size, width, height] of SIZES) {
  test("every page fits the screen (" + size + ", " + width + ")", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    const bad: Record<string, string[]> = {};
    for (const path of PAGES) {
      await ready(page, path);
      const f = await faults(page);
      if (f.length) bad[path] = f;
      await shot(page, "narrow-" + width + path.replace(/\//g, "_"));
    }
    expect(bad).toEqual({});
  });
}

for (const [size, width, height] of SIZES.slice(0, 2)) {
  test("every pop-up card fits the screen (" + size + ", " + width + ")", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setViewportSize({ width, height });
    await countRequests(page);
    const bad: Record<string, string[]> = {};
    for (const [i, [path, press]] of CARDS.entries()) {
      await ready(page, path);
      for (const name of press) await page.getByRole("button", { name }).first().click({ timeout: 5_000 });
      await expect(card(page)).toBeVisible();
      // The card has loaded before it is measured: every question it asked is answered (`networkidle` ends at once
      // after a click, so a card was measured while it still said "Loading") and it says so no more.
      await settled(page);
      await expect(card(page).getByText(/^Loading/)).toHaveCount(0);
      const f = await faults(page);
      if (f.length) bad[path + " " + press.join(" ")] = f;
      await shot(page, "narrow-" + width + "-card-" + i);
    }
    expect(bad).toEqual({});
  });
}

test("a table's rows are cards on a phone and a tablet, and a table on a computer", async ({ page }) => {
  for (const [path, name, edit, labels] of [["/settings/tags", "Your tags", "Edit Environment", ["On the form", "Values", "In AWS now"]],
    ["/settings/naming", "Naming patterns", "Edit S3 bucket", ["Pattern", "Project", "Personal", "From"]]] as const) {
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await ready(page, path);
      const row = page.getByRole("table", { name }).getByRole("row").filter({ has: page.getByRole("button", { name: edit }) });
      const boxes = await row.getByRole("cell").evaluateAll((cells) => cells.map((c) => ({ y: c.getBoundingClientRect().y,
        label: getComputedStyle(c, "::before").content.replace(/"/g, "") })));
      if (width < 1024) {
        expect(boxes.map((b) => b.label).filter((l) => l !== "none"), path + " " + width).toEqual([...labels]);
        expect(new Set(boxes.slice(0, -1).map((b) => Math.round(b.y))).size, "a line for each value").toBe(boxes.length - 1);
      } else expect(boxes.every((b) => b.label === "none"), "one row, the labels in the head").toBe(true);
      // Down to the row, never sideways: the button must not lie past the side.
      await page.getByRole("button", { name: edit }).evaluate((b) => window.scrollTo(0, b.getBoundingClientRect().y + window.scrollY - 400));
      await expect(page.getByRole("button", { name: edit })).toBeInViewport();
    }
  }
});

test("every menu entry opens from the foot of a phone, and every page tab is in sight", async ({ page }) => {
  // Without the sample's own Costs, Glue and Redshift: more than six entries do not fit, and the next test has that case.
  await page.route((u) => u.pathname === "/api/v1/plugins", async (r) => {
    const res = await r.fetch(), doc = await res.json();
    await r.fulfill({ response: res, json: { ...doc, plugins: doc.plugins.filter((p: { id: string }) => !["ledger", "glue", "redshift"].includes(p.id)) } });
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await ready(page, "/");
  const foot = page.getByRole("navigation", { name: "Sections" });
  await expect(foot.getByRole("button", { name: "More" })).toHaveCount(0);   // six entries fit
  for (const name of ["Canals and waterways", "Lamps", "Pumps", "Operate", "Settings"]) {
    await foot.getByRole("link", { name }).click();
    await expect(foot.getByRole("link", { name })).toHaveAttribute("aria-current", "page");
  }
  for (const tab of await page.getByRole("navigation", { name: "Settings" }).getByRole("link").all()) await expect(tab).toBeInViewport({ ratio: 1 });
});

test("with many tools the foot of a phone keeps five entries and More opens the rest", async ({ page }) => {
  await page.route((u) => u.pathname === "/api/v1/plugins", async (r) => {
    const res = await r.fetch();
    const doc = await res.json();
    const like = doc.plugins.find((p: { id: string }) => p.id === "lamps");
    for (let i = 1; i <= 9; i++) doc.plugins.push({ ...like, id: "extra-" + i, name: "Extra tool " + i, section: { label: "Extra tool " + i }, home: undefined });
    await r.fulfill({ response: res, json: doc });
  });
  await page.setViewportSize({ width: 320, height: 640 });
  await ready(page, "/settings/tags");
  const foot = page.getByRole("navigation", { name: "Sections" });
  await expect(foot.getByRole("link")).toHaveCount(5);
  for (const e of [...await foot.getByRole("link").all(), foot.getByRole("button", { name: "More" })])
    expect((await e.boundingBox())!.width, "wide enough to tap").toBeGreaterThanOrEqual(44);
  await foot.getByRole("button", { name: "More" }).click();
  const rest = card(page).getByRole("navigation", { name: "More sections" });
  await expect(rest.getByRole("link", { name: "Settings" })).toHaveAttribute("aria-current", "page");
  expect(await faults(page)).toEqual([]);
  await shot(page, "narrow-320-more");
  await rest.getByRole("link", { name: "Operate" }).click();
  await expect(page).toHaveURL(/\/app\/services$/);
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
