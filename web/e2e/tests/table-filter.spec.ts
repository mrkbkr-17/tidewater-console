import { expect, test, type Page } from "@playwright/test";
import { open } from "./kit";

// A list's search and filters in a real browser: thousands of rows, no match,
// odd characters and very long words, on a computer and a phone. The sample's Lamps page answers with made-up rows here.

const LONG = "w".repeat(180);
const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

async function lamps(page: Page, n: number, query = "") {
  const rows = Array.from({ length: n }, (_, i) => ({ key: "k" + i, title: `lamp-${String(i).padStart(5, "0")}`, status: i % 3 ? "On" : "Off", tone: "ok",
    line: i === 4321 ? "O\u{2019}Brien\u{2019}s lamp in Łódź 🐟 50% & #1" : "A lamp in a room with a long description, as tools send",
    facets: { room: "Room " + (i % 400), kind: i % 2 ? "LED" : LONG } }));
  await page.route("**/api/v1/plugins/lamps/pages/lamps", (r) => r.fulfill({ json: { contract: "v1", kind: "list", title: "Lamps",
    noun: { one: "lamp", many: "lamps" }, search: true, rows,
    filters: [{ key: "status", label: "Status" }, { key: "room", label: "Room" }, { key: "kind", label: "Kind" }] } }));
  await open(page, "/p/lamps/lamps" + query);
}
const box = (page: Page) => page.getByRole("searchbox");

test("8,000 rows: typing never waits long, and the count says what is left", async ({ page }) => {
  await lamps(page, 8000);
  await expect(page.getByText("8000 lamps", { exact: true })).toBeVisible();
  // As on a phone or an old computer: six times slower than this one.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  await page.evaluate(() => {
    const w = window as unknown as { longest: number };
    w.longest = 0;
    let last = performance.now();
    const frame = () => { const now = performance.now(); w.longest = Math.max(w.longest, now - last); last = now; requestAnimationFrame(frame); };
    requestAnimationFrame(frame);
  });
  await box(page).pressSequentially("lamp-0432", { delay: 40 });
  await expect(page.getByText("10 of 8000 lamps")).toBeVisible();
  await expect(box(page)).toHaveValue("lamp-0432");
  // Held down until the box is empty.
  for (let i = 0; i < 9; i++) await page.keyboard.press("Backspace");
  await expect(page.getByText("8000 lamps", { exact: true })).toBeVisible();
  const longest = await page.evaluate(() => (window as unknown as { longest: number }).longest);
  console.log("longest wait while typing over 8,000 rows: " + Math.round(longest) + " ms");
  // The longest time between two frames; more than 0, or nothing was measured.
  expect(longest).toBeGreaterThan(0);
  expect(longest).toBeLessThan(2000);
});

test("odd characters find their row, and a reload keeps them", async ({ page }) => {
  await lamps(page, 5000);
  for (const words of ["o'brien's", "lodz", "🐟", "50% & #1", "\u{202e}Łódź"]) {
    await box(page).fill(words);
    await expect(page.getByText("1 of 5000 lamps")).toBeVisible();
    await expect(page.getByText("lamp-04321")).toBeVisible();
  }
  await box(page).fill("50% & #1 +");
  await expect(page.getByText("No lamps match “50% & #1 +”.")).toBeVisible();
  await page.reload();
  await expect(box(page)).toHaveValue("50% & #1 +");
  await expect(page.getByText("No lamps match “50% & #1 +”.")).toBeVisible();
});

for (const [size, width, height] of [["phone", 390, 844], ["computer", 1280, 800]] as const) {
  test(`very long words and many picks fit, and are named when nothing matches (${size})`, async ({ page }) => {
    await lamps(page, 1200);
    await page.setViewportSize({ width, height });
    await page.getByRole("button", { name: "Filter by Kind" }).click();
    const menu = page.getByRole("menu", { name: "Kind" });
    await expect(menu).toBeVisible();
    const at = (await menu.boundingBox())!;
    expect(at.x).toBeGreaterThanOrEqual(0);
    expect(at.x + at.width).toBeLessThanOrEqual(width);
    await menu.getByRole("menuitemcheckbox", { name: /^w+/ }).click();
    await page.keyboard.press("Escape");
    await expect(page.getByText("600 of 1200 lamps")).toBeVisible();
    await page.getByRole("button", { name: "Filter by Room" }).click();
    const rooms = page.getByRole("menu", { name: "Room" });
    await expect(rooms.getByRole("menuitemcheckbox")).toHaveCount(100);
    await expect(rooms.getByText("300 more. Search finds them by name.")).toBeAttached();
    for (const i of [0, 1, 2, 3, 4]) await rooms.getByRole("menuitemcheckbox").nth(i).click();
    await shot(page, "table-filter-menu-" + size);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: /^Room: 5 picked \(Room \d+, Room \d+, Room \d+ or 2 more\)/ })).toBeVisible();
    await box(page).fill("z".repeat(200));
    await expect(page.getByText(/^No lamps match “z{80}…”, Room: .* or 2 more, Kind: w{60}…\.$/)).toBeVisible();
    expect(await sideways(page)).toBeLessThanOrEqual(0);
    await shot(page, "table-filter-none-" + size);
    await page.getByRole("button", { name: "Clear the search" }).click();
    await expect(page.getByText("1200 lamps", { exact: true })).toBeVisible();
    await expect(box(page)).toHaveValue("");
  });
}

test("a short list opened with words in its address shows them and can be cleared", async ({ page }) => {
  await page.route("**/api/v1/plugins/lamps/pages/lamps", (r) => r.fulfill({ json: { contract: "v1", kind: "list", title: "Lamps",
    rows: [{ key: "a", title: "Hall", status: "On", tone: "ok" }, { key: "b", title: "Attic", status: "On", tone: "ok" }] } }));
  await open(page, "/p/lamps/lamps?q=hall");
  await expect(page.getByText("1 of 2 rows")).toBeVisible();
  await page.getByRole("button", { name: "Clear the words" }).click();
  await expect(page.getByText("2 rows", { exact: true })).toBeVisible();
});
