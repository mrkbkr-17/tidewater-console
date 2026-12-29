import { expect, test, type Page } from "@playwright/test";
import { DESK_CARDS, PAGES, WORD, cardLoaded, countRequests, crowded, faults, outside, ready, unreadable, withCanals } from "./canals";
import { card } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Unbroken words at every width: a bucket name of the longest length S3 takes, its ARN with a
// long key, and a path, none with a space or a hyphen to break at. long-text.spec.ts and long-names.spec.ts walk everything at
// a few widths; here the window is drawn through all of them, from a small phone to a wide screen, with a stop on both sides of each
// place where the pages change their layout. Everything wraps or ends in dots, and nothing runs out of its box.

const BUCKET = "northerncanalwaterlevelsarchiveforthewaterboardandkeepers202612";   // 63 letters
const ARN = "arn:aws:s3:::" + BUCKET + "/" + "readings_".repeat(12) + "2026.parquet";
const PATH = "/srv/water_board/" + "northern_canal_archive/".repeat(5) + "readings.parquet";
const WIDTHS = [320, 360, 414, 480, 639, 640, 767, 768, 900, 1023, 1024, 1279, 1280, 1535, 1536, 1920];

// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });
withCanals({ [WORD]: ARN });
test.use({ trace: "off" });

/** Everything wrong at each width, with the page or pop-up left as it is. */
async function sweep(page: Page) {
  const bad: Record<number, string[]> = {};
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(150);   // charts are drawn again for their new width
    const f = [...await faults(page), ...await crowded(page), ...await outside(page), ...await unreadable(page)];
    if (f.length) bad[width] = f;
  }
  return bad;
}

test("a bucket name, an ARN and a path fit on every page at every width", async ({ page }) => {
  test.setTimeout(420_000);
  const bad: Record<string, object> = {};
  for (const path of PAGES) {
    await ready(page, path);
    const f = await sweep(page);
    if (Object.keys(f).length) bad[path] = f;
  }
  expect(bad).toEqual({});
});

test("they fit in every pop-up at every width", async ({ page }) => {
  test.setTimeout(420_000);
  const bad: Record<string, object> = {};
  await countRequests(page);
  for (const [path, press] of DESK_CARDS) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await ready(page, path);
    await page.getByRole("button", { name: press }).first().click();
    await expect(page.locator("[role=dialog], [role=menu]").last()).toBeVisible();
    await cardLoaded(page);
    const f = await sweep(page);
    if (Object.keys(f).length) bad[path + " " + press.source] = f;
  }
  expect(bad).toEqual({});
});

test("they fit in the Tags and Naming tables and their edit cards at every width", async ({ page }) => {
  test.setTimeout(180_000);
  await page.route((u) => u.pathname === "/api/v1/settings/tags", async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const res = await r.fetch(), doc = await res.json();
    doc.rules.push({ key: BUCKET, rule: "suggested", values: [ARN, PATH], help: "Kept in " + PATH });
    await r.fulfill({ response: res, json: doc });
  });
  await page.route((u) => u.pathname === "/api/v1/settings/naming", async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const res = await r.fetch(), doc = await res.json();
    doc.services.push({ ...doc.services[0], service: "long", label: BUCKET, pattern: "{project}" + BUCKET + "{name}", help: ARN,
      examples: { project: BUCKET, personal: BUCKET } });
    await r.fulfill({ response: res, json: doc });
  });
  const bad: Record<string, object> = {};
  for (const path of ["/settings/tags", "/settings/naming"]) {
    await page.setViewportSize({ width: 1280, height: 900 });
    await ready(page, path);
    await expect(page.getByRole("main")).toContainText(BUCKET);
    let f = await sweep(page);
    if (Object.keys(f).length) bad[path] = f;
    await page.getByRole("button", { name: "Edit " + BUCKET }).click();
    await expect(card(page)).toBeVisible();
    f = await sweep(page);
    if (Object.keys(f).length) bad[path + " edit"] = f;
  }
  expect(bad).toEqual({});
});
