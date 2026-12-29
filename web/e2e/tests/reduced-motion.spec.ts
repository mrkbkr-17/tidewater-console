import { expect, test, type Page } from "@playwright/test";
import { CARDS, PAGES, ready, withCanals } from "./canals";
import { open } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Reduced motion: with "reduce motion" asked for in the system, nothing on any
// page, pop-up, chart or toast moves, and nothing needs motion to be understood: a busy wheel is a still hourglass with
// its words, the Live dot is still beside the word Live, a tile does not lift under the pointer, a toast is there in
// full at once and stays long enough to read. Without the ask the same probe sees the Live dot pulse, so it is a real check.

withCanals();

/** Everything that moves or would move on the page now: running animations, transitions, SMIL, smooth scrolling. */
const moving = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const say = (e: Element) => e.tagName.toLowerCase() + (e.id ? "#" + e.id : "") + (typeof e.className === "string" && e.className ? "." + e.className.trim().split(/\s+/).slice(0, 3).join(".") : "");
  for (const a of document.getAnimations()) {
    const t = (a.effect as KeyframeEffect | null)?.target;
    out.push("animation " + ((a as CSSAnimation).animationName || (a as CSSTransition).transitionProperty || a.constructor.name) + " on " + (t ? say(t) : "?"));
  }
  const secs = (v: string) => Math.max(0, ...v.split(",").map((s) => parseFloat(s) * (s.trim().endsWith("ms") ? 0.001 : 1)));
  for (const e of document.querySelectorAll("*")) {
    for (const pseudo of [null, "::before", "::after"]) {
      const s = getComputedStyle(e, pseudo);
      if (s.animationName !== "none" && secs(s.animationDuration) > 0) out.push("keeps animation " + s.animationName + " on " + say(e) + (pseudo || ""));
      if (secs(s.transitionDuration) > 0.2) out.push("transition of " + s.transitionDuration + " on " + say(e) + (pseudo || ""));
    }
  }
  if (document.querySelector("animate, animateTransform, animateMotion, set, marquee")) out.push("SVG or marquee animation");
  for (const e of [document.documentElement, document.body]) if (getComputedStyle(e).scrollBehavior === "smooth") out.push("smooth scrolling");
  return [...new Set(out)];
});

/** Moves the pointer over what can be pressed, so a hover effect would start (the first few of each kind). */
async function hoverAround(page: Page, sels = [".kpi-card", "main button", "main a", "nav a"]) {
  for (const sel of sels) {
    const all = page.locator(sel);
    const n = Math.min(await all.count(), 4);
    for (let i = 0; i < n; i++) await all.nth(i).hover({ timeout: 500 }).catch(() => {});
  }
}

test("without the ask the probe sees motion: the Live dot pulses", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await open(page);
  await expect(page.getByTestId("live-pill")).toBeVisible();
  await expect.poll(() => moving(page)).toEqual(expect.arrayContaining([expect.stringMatching(/live-pulse/)]));
});

for (const theme of ["light", "dark"]) {
  test(`with reduced motion every page is still, pointer over it too (${theme})`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
    const bad: Record<string, string[]> = {};
    for (const path of PAGES) {
      await ready(page, path);
      await hoverAround(page);
      const f = await moving(page);
      if (f.length) bad[path] = f;
    }
    expect(bad).toEqual({});
  });
}

test("with reduced motion every pop-up card, menu, chart card and the tablet view are still", async ({ page }) => {
  test.setTimeout(240_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const bad: Record<string, string[]> = {};
  // The person card (You:) is pressed on a phone only; dialogs.spec.ts opens it there.
  for (const [path, presses] of CARDS.filter(([, p]) => !p.some((r) => r.source.startsWith("^You")))) {
    await ready(page, path);
    for (const press of presses) await page.getByRole("button", { name: press }).first().click();
    await expect(page.locator("[role=dialog], [role=menu], [role=listbox]").last()).toBeVisible();
    await hoverAround(page, ["[role=dialog] button", "[role=dialog] a", "[role=menu] [role^=menuitem]"]);
    const f = await moving(page);
    if (f.length) bad[path + " " + presses.map(String).join(" ")] = f;
  }
  // The tablet view: its big clock changes its digits, which is words, not motion.
  await page.goto("/app/p/canals/queue?display=1");
  await expect(page.getByTestId("display-clock")).toBeVisible();
  await page.waitForLoadState("networkidle");
  const f = await moving(page);
  if (f.length) bad["tablet view"] = f;
  expect(bad).toEqual({});
});

test("with reduced motion the Live dot is still and the word Live says it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const pill = page.getByTestId("live-pill");
  await expect(pill).toContainText(/^Live/);
  expect(await pill.locator(".live-dot").evaluate((e) => getComputedStyle(e).animationName)).toBe("none");
});

test("with reduced motion a tile does not lift under the pointer; without the ask it does", async ({ page }) => {
  const lift = async () => {
    await ready(page, "/services");
    const tile = page.locator(".kpi-card").first();
    await page.mouse.move(0, 0);
    const before = (await tile.boundingBox())!.y;
    await tile.hover();
    await page.waitForTimeout(400);
    return before - (await tile.boundingBox())!.y;
  };
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(await lift()).toBe(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  expect(await lift()).toBeGreaterThan(0);
});

test("with reduced motion a toast is there in full at once, says it in words and stays to be read", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  const agents = page.getByRole("navigation", { name: "Agents" });
  await agents.getByRole("button", { name: "Hide Lamp check from menu" }).click();
  const toast = page.getByTestId("toast");
  await expect(toast).toBeVisible();
  // Read at once: fully drawn, nothing sliding or fading in.
  const look = await toast.evaluate((e) => ({ opacity: getComputedStyle(e).opacity, transform: getComputedStyle(e).transform, moving: e.getAnimations({ subtree: true }).length }));
  expect(look).toEqual({ opacity: "1", transform: "none", moving: 0 });
  await expect(toast).toContainText("Lamp check is hidden from the menu");
  await expect(page.getByRole("status").filter({ has: toast })).toBeVisible();
  // Long enough to read and to press Undo: still there after 3 seconds.
  await page.waitForTimeout(3000);
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: /Undo/ }).click();
  await expect(agents.getByRole("link", { name: /Lamp check/ })).toBeVisible();
});

test("with reduced motion a busy page shows a still hourglass beside its words, never a frozen wheel", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.route(/\/api\/v1\/plugins\/canals\/pages\/one(\?|$)/, async (route) => {
    const r = await route.fetch();
    const doc = await r.json();
    await route.fulfill({ response: r, json: { ...doc, busy: "Opening the gate, ready in a minute" } });
  });
  await ready(page, "/p/canals/one");
  const main = page.getByRole("main");
  await expect(main.getByText("Opening the gate, ready in a minute").first()).toBeVisible();
  const spin = main.getByTestId("spinner").first();
  await expect(spin.locator("[data-motion=still]")).toBeVisible();
  await expect(spin.locator("[data-motion=turning]")).toBeHidden();
  expect(await moving(page)).toEqual([]);
  // Without the ask it is the turning wheel.
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(spin.locator("[data-motion=turning]")).toBeVisible();
  await expect(spin.locator("[data-motion=still]")).toBeHidden();
});
