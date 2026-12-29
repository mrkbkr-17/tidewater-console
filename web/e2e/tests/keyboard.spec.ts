import { expect, test, type Page } from "@playwright/test";
import { PAGES, withCanals } from "./canals";
import { card, open } from "./kit";

// The console by keyboard alone: on every page the Tab key reaches each control
// in turn, shows where it is and is never under a bar; every pop-up closes with Escape and gives focus back.

/** The focused control: its name, whether a mark shows on it (or its label), and whether something lies over it. */
const here = (page: Page) => page.evaluate(() => {
  const e = document.activeElement as HTMLElement | null;
  if (!e || e === document.body) return null;
  const w = window as unknown as { __seen?: Map<Element, number> };
  const seen = (w.__seen ||= new Map());
  const again = seen.has(e);
  if (!again) seen.set(e, seen.size);
  const label = e.closest("label");
  const drawn = [e, ...(label ? [label] : [])].some((n) => {
    const s = getComputedStyle(n);
    const clear = /rgba\([^)]*, 0\)|transparent/;
    const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 1 && !clear.test(s.outlineColor);
    // A ring is a shadow with no blur, at least a pixel wide, in a solid colour.
    const ring = s.boxShadow.split(/,(?![^(]*\))/).some((x) => !clear.test(x) && / 0px 0px 0px [1-9]/.test(x));
    return outline || ring;
  });
  const box = (e.matches("input.sr-only") && label ? label : e).getBoundingClientRect();
  const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
  const clear = !!top && (e.contains(top) || top.contains(e) || !!label?.contains(top));
  return { name: (e.getAttribute("aria-label") || e.textContent || e.tagName).trim().slice(0, 50), again, drawn, clear, main: !!e.closest("main") };
});

// PAGES (canals.ts) is every page; the stand-in there shows each kind of panel.
test.describe("every page", () => {
withCanals();
for (const phone of [false, true]) {
  test(`Tab goes through every page with focus in sight (${phone ? "phone" : "desktop"})`, async ({ page }) => {
    test.setTimeout(180_000);
    if (phone) await page.setViewportSize({ width: 390, height: 844 });
    for (const path of PAGES) {
      await page.goto("/app" + path);
      await expect(page.locator("main h1").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      const faults: string[] = [];
      let stops = 0, inMain = 0;
      for (; stops < 200; stops++) {
        await page.keyboard.press("Tab");
        const at = await here(page);
        if (!at) break;
        // The page ends at the browser's own bar: the same control twice is a control the keyboard cannot leave.
        if (at.again) { faults.push(`stuck on "${at.name}"`); break; }
        if (stops === 0) expect(at.name, path).toBe("Skip to the page");
        if (at.main) inMain++;
        if (!at.drawn) faults.push(`no mark on "${at.name}"`);
        if (!at.clear) faults.push(`"${at.name}" is covered`);
      }
      expect(faults, path).toEqual([]);
      expect(stops, `${path} never came round`).toBeLessThan(200);
      if (path !== "/p/pumps/pump-health") expect(inMain, `${path} has controls in the page`).toBeGreaterThan(0);
    }
  });
}
});

test("the skip link goes past the menu: the next Tab is in the page", async ({ page }) => {
  await open(page, "/settings/tags");
  await expect(page.getByRole("button", { name: "Add a tag" })).toBeVisible();
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to the page" });
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("main").locator(":focus")).toHaveCount(1);
});

const CARDS: [string, RegExp][] = [
  ["/", /^Customize$/], ["/", /^See the options:/], ["/services", /^Now:/], ["/settings/tags", /^Edit cost-center$/], ["/settings/naming", /^Edit S3 bucket$/],
  ["/settings/tools/lamps", /^Edit House$/], ["/agents/lamps/lamp-check", /^Peek at/], ["/p/lamps/lamps", /^New lamp$/],
  ["/p/lamps/lamps", /^Plan switch$/], ["/p/lamps/energy", /^Month forecast/], ["/p/lamps/energy", /^Charts over time/],
  ["/p/pumps/pumps", /^North pump/],
];
for (const [path, name] of CARDS) {
  test(`${path} ${name.source}: Enter opens the card, Escape closes it and gives focus back`, async ({ page }) => {
    await open(page, path);
    const opener = page.getByRole("button", { name }).first();
    await opener.press("Enter");
    await expect(card(page)).toBeVisible();
    await expect(card(page).locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
}

test("a list filter: arrows move, Space picks, Escape closes it and gives focus back", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  const chip = page.getByRole("button", { name: "Filter by Status" });
  await chip.press("Enter");
  const items = page.getByRole("menuitemcheckbox");
  await expect(items.first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("Space");
  await expect(items.nth(1)).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: /^Status: .*Change$/ })).toBeFocused();
});

test("a plan opened from a row's card: Escape goes back to the row", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  const row = page.getByRole("main").getByRole("button", { name: /^Study/ });
  await row.press("Enter");
  await card(page).getByRole("button", { name: "Switch off" }).press("Enter");
  await expect(card(page).getByRole("button", { name: "Cancel" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(row).toBeFocused();
});

test("a link in the page starts the keyboard at the new page", async ({ page }) => {
  // A page of the console's own, and a tool's.
  for (const to of ["/app/", "/app/p/"]) {
    await open(page);
    const link = page.getByRole("main").getByRole("link", { name: /^Open/ }).and(page.locator(`[href^="${to}"]`)).first();
    const href = (await link.getAttribute("href"))!;
    await link.press("Enter");
    await expect(page).toHaveURL((u) => u.pathname + u.search === href);
    await expect(page.getByRole("main")).toBeFocused();
  }
});

test("Updates: arrows move between the choices, and a saved pick keeps the keyboard", async ({ page }) => {
  await open(page, "/settings/updates");
  const channel = page.getByRole("radiogroup", { name: "Channel" });
  const stable = channel.getByRole("radio", { name: /^Stable/ }), edge = channel.getByRole("radio", { name: /^Edge/ });
  await stable.focus();
  await page.keyboard.press("ArrowRight");
  await expect(edge).toBeFocused();
  await expect(edge).not.toBeChecked();
  for (const pick of [edge, stable]) {
    await pick.press("Enter");
    await expect(pick).toBeChecked();
    await expect(pick).toBeEnabled();
    await expect(pick).toBeFocused();
  }
});

test("Customize: a card moved to the top leaves the keyboard on its other arrow", async ({ page }) => {
  await open(page);
  await page.getByRole("button", { name: "Customize" }).press("Enter");
  const rows = card(page).getByRole("list", { name: "Home cards" }).getByRole("listitem");
  // The 24-hour card joins above the tools' cards only once a tool's overview is read; until then the rows still shift.
  await expect(rows.getByRole("checkbox", { name: "Show Last 24 hours", exact: true })).toBeVisible();
  const name = await rows.nth(2).getByRole("checkbox").getAttribute("aria-label");
  const title = name!.replace(/^Show /, "");
  const up = card(page).getByRole("button", { name: `Move ${title} up`, exact: true });
  await up.press("Enter");
  await expect(rows.nth(1).getByRole("checkbox")).toHaveAccessibleName(name!);
  await expect(up).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(rows.nth(0).getByRole("checkbox")).toHaveAccessibleName(name!);
  await expect(card(page).getByRole("button", { name: `Move ${title} down`, exact: true })).toBeFocused();
});

test("charts: arrows read a chart, Enter zooms in on the charts over time", async ({ page }) => {
  await open(page, "/p/lamps/lamps-overview");
  const chart = page.getByRole("region", { name: "Power used" });
  await expect(chart).toContainText("latest");
  await chart.getByRole("img", { name: /^Power used/ }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(chart).not.toContainText("latest");
  await page.keyboard.press("Tab");
  await expect(chart).toContainText("latest");

  await open(page, "/p/lamps/energy");
  await page.getByRole("button", { name: /^Charts over time/ }).first().press("Enter");
  await card(page).getByTestId("metric-svg").first().focus();
  await page.keyboard.press("ArrowLeft");
  await expect(card(page).getByTestId("metric-cursor").first()).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(card(page).getByRole("button", { name: "Reset zoom" })).toBeVisible();
});

test("Chat: after Send the keyboard is back in the message box", async ({ page }) => {
  await open(page, "/p/lamps/chat");
  const box = page.getByRole("textbox", { name: /^Message to/ });
  await box.fill("Which lamps are on?");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("");
  await expect(box).toBeFocused();
});
