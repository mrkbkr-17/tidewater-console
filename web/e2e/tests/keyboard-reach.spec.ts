import { expect, test, type Page } from "@playwright/test";
import { CARDS, DESK_CARDS, PAGES, countRequests, ready, settled, withCanals } from "./canals";
import { card, open } from "./kit";

// Nothing on a page or pop-up needs a mouse. keyboard.spec.ts looks at each stop the Tab key
// makes; this looks for what it never stops at: every control and everything a mouse can press is reached, in the order
// it is read, forwards and backwards, and Enter (and Space on a button) presses it. That the mark is strong
// and whole in every theme is contrast.spec.ts and focus-ring.spec.ts.

// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });
withCanals();

const STOPS = 250;

/** Watches presses without letting them do anything, so a whole page can be pressed through. */
const watch = (page: Page) => page.evaluate(() => {
  const w = window as any;
  w.kb = { fwd: [] as Element[], presses: 0 };
  // Boxes to tick and the options of a group are one stop, or none: what counts for them is the group.
  w.kb.key = (e: Element) => e.matches("input[type=radio]") ? "radio " + (e as HTMLInputElement).name : e;
  w.kb.say = (e: Element) => e.tagName.toLowerCase() + ' "' + (e.getAttribute("aria-label") || e.textContent || (e as HTMLInputElement).name || "").trim().slice(0, 50) + '" .' + String(e.getAttribute("class")).slice(0, 60);
  w.kb.stop = (e: Event) => { w.kb.presses++; e.preventDefault(); e.stopImmediatePropagation(); };
});

/** What has the keyboard: null for nothing (the browser's own bar), else whether it was met before and how it is pressed. */
const at = (page: Page, note: boolean) => page.evaluate((note) => {
  const w = window as any, e = document.activeElement as HTMLElement | null;
  if (!e || e === document.body) return null;
  const seen = w.kb.fwd.findIndex((x: Element) => w.kb.key(x) === w.kb.key(e));
  if (note && seen < 0) w.kb.fwd.push(e);
  return { seen, say: w.kb.say(e) as string, itself: e.matches("[role=dialog], [role=menu], #content"),
    press: e.matches("a[href]") ? ["Enter"] : e.matches("button, summary, [role=button]") ? ["Enter", "Space"] : e.matches("input[type=checkbox]") ? ["Space"] : [] };
}, note);

/** Everything to press or fill in that the walk did not reach, and stops that jump back up the page. */
const missed = (page: Page) => page.evaluate(() => {
  const w = window as any, out: string[] = [], hit: HTMLElement[] = w.kb.fwd;
  const cards = document.querySelectorAll<HTMLElement>("[role=dialog], [role=menu]"), root = cards.length ? cards[cards.length - 1] : document.body;
  const CONTROL = "a[href], button, input, select, textarea, summary, [role=button], [role=link], [role=tab], [role=radio], [role=checkbox], [role=switch], [role^=menuitem]";
  for (const e of root.querySelectorAll<HTMLElement>("*")) {
    if (!e.checkVisibility() || e.closest("[aria-hidden=true], [inert]") || e.matches(":disabled")) continue;
    const props = (e as any)[Object.keys(e).find((k) => k.startsWith("__reactProps$")) || ""] || {};
    const mouse = props.onClick || props.onMouseDown || props.onPointerDown || props.onDoubleClick;
    const hand = getComputedStyle(e).cursor === "pointer" && getComputedStyle(e.parentElement!).cursor !== "pointer";
    if (!e.matches(CONTROL) && !mouse && !hand) continue;
    if (hit.some((h) => w.kb.key(h) === w.kb.key(e) || (h.contains(e) && !h.matches("[role=dialog], [role=menu], main")))) continue;
    // One of a group the arrows move in, a list its box's arrows move in, or a label of a box that was reached.
    const group = e.closest("[role=radiogroup], [role=tablist], [role=menu]");
    if (group && hit.some((h) => group.contains(h))) continue;
    const list = e.closest("[role=listbox]");
    if (list && hit.some((h) => h.getAttribute("aria-controls") === list.id)) continue;
    if (e instanceof HTMLLabelElement && e.control && hit.some((h) => w.kb.key(h) === w.kb.key(e.control))) continue;
    // More room for a finger round controls that were reached (a timeline's lane), or an empty lane.
    if (e.matches(".tl-idle") && [...e.querySelectorAll("button")].every((b) => hit.includes(b))) continue;
    out.push("not reached: " + w.kb.say(e));
  }
  // Read down the page: a stop wholly above the last one, and not in a column further on, is out of order.
  const lies = (e: HTMLElement) => { for (let p: HTMLElement | null = e; p && p !== root; p = p.parentElement) if (/fixed|sticky/.test(getComputedStyle(p).position)) return true; return false; };
  // As it lies with every box scrolled to its top, not as the walk left it.
  for (const e of root.querySelectorAll("*")) e.scrollTop = 0;
  root.scrollTop = 0;
  const on = hit.filter((e) => root.contains(e) && e !== root && !lies(e)).map((e) => ({ e, b: (e.closest("label") || e).getBoundingClientRect() }));
  const box = (e: Element) => { let p = e.parentElement; while (p && p !== root && !/auto|scroll/.test(getComputedStyle(p).overflowY)) p = p.parentElement; return p; };
  const rtl = document.documentElement.dir === "rtl";
  for (let i = 1; i < on.length; i++) {
    const a = on[i - 1].b, b = on[i].b;
    // A pop-up starts at a field and goes round: from its last control to its first.
    // What scrolls and what stands still under it (a pop-up's foot) cannot be compared.
    if (cards.length && box(on[i].e) !== box(on[i - 1].e)) continue;
    if (cards.length && on[i].e.compareDocumentPosition(on[i - 1].e) & Node.DOCUMENT_POSITION_FOLLOWING) continue;
    if (b.bottom <= a.top - 2 && !(rtl ? b.right <= a.left + 2 : b.left >= a.right - 2)) out.push("out of order: " + w.kb.say(on[i - 1].e) + " then " + w.kb.say(on[i].e));
  }
  return out;
});

/** Tab from the start to the end (round once, in a pop-up), pressing each control on the way, then back again. */
async function walk(page: Page) {
  await watch(page);
  const inCard = await page.locator("[role=dialog], [role=menu]").count() > 0;
  const bad: string[] = [];
  let order: string[] = [];
  const press = async (p: { say: string; press: string[] }) => {
    for (const key of p.press) {
      await page.evaluate(() => { const w = window as any; w.kb.presses = 0; addEventListener("click", w.kb.stop, true); });
      await page.keyboard.press(key);
      const how = await page.evaluate(() => { const w = window as any; removeEventListener("click", w.kb.stop, true); return { n: w.kb.presses, menu: !!document.querySelector("[role=menu]") }; });
      // A menu opens on the key itself; Escape shuts it and gives the keyboard back.
      if (!inCard && how.menu) {
        await page.keyboard.press("Escape");
        await expect.poll(async () => (await at(page, false))?.say).toBe(p.say);
      }
      else if (how.n !== 1) bad.push(`${key} presses ${how.n} times: ${p.say}`);
    }
  };
  // A pop-up has the keyboard already, on a control or on itself.
  const first = inCard ? await at(page, false) : null;
  if (first && !first.itself) { await at(page, true); order.push(first.say); await press(first); }
  let n = 0;
  for (; n < STOPS; n++) {
    await page.keyboard.press("Tab");
    const now = await at(page, false);
    if (!now) break;
    if (now.itself) { bad.push("the keyboard stops on the " + (inCard ? "pop-up" : "page") + " itself"); break; }
    if (now.seen === 0 && inCard) break;
    if (now.seen >= 0) { bad.push("the keyboard cannot get past " + now.say); break; }
    await at(page, true);
    order.push(now.say);
    await press(now);
  }
  if (n === STOPS) bad.push("never came round");
  bad.push(...await missed(page));
  if (bad.length) return bad;
  // Back: the same stops the other way round. From the end of a page the browser's bar has the keyboard; from the first
  // control of a pop-up it goes to the last.
  const back: string[] = [];
  for (let i = 0; i < order.length; i++) {
    await page.keyboard.press("Shift+Tab");
    const now = await at(page, false);
    if (!now) break;
    back.push(now.seen < 0 ? "new: " + now.say : order[now.seen]);
  }
  if (back.join("\n") !== [...order].reverse().join("\n")) {
    const i = back.findIndex((x, k) => x !== order[order.length - 1 - k]);
    bad.push(`Shift+Tab goes another way: ${back[i < 0 ? back.length - 1 : i]} instead of ${order[order.length - 1 - (i < 0 ? back.length : i)]}`);
  }
  return bad;
}

const begin = async (page: Page, phone: boolean) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.addInitScript((v) => localStorage.setItem("edw-theme", v), phone ? "dark" : "light");
  if (phone) await page.setViewportSize({ width: 390, height: 844 });
  await countRequests(page);
};

// Beside the lists in canals.ts: cards behind a card, parts that open in place, the plan a form ends in.
const MORE: [string, RegExp[]][] = [["/p/lamps/lamps", [/^New lamp$/, /^More options/]], ["/p/lamps/lamps", [/^Study/, /^Switch off$/]],
  ["/p/canals/board", [/^Review$/]], ["/p/canals/queue", [/^3 Questions from the keeper: open$/]], ["/p/canals/queue", [/^Boat 1/]],
  ["/p/canals/one", [/^How to reach it$/]], ["/settings/tags", [/^Edit cost-center$/, /^Remove from the list$/]]];
const every = [...new Map([...CARDS, ...DESK_CARDS.map(([p, r]): [string, RegExp[]] => [p, [r]]), ...MORE].map((c) => [String(c), c])).values()];

for (const phone of [false, true]) {
  const how = phone ? "phone, dark" : "desktop, light";
  test(`every control on every page is reached by Tab, in order, and Enter presses it (${how})`, async ({ page }) => {
    test.setTimeout(400_000);
    await begin(page, phone);
    const bad: Record<string, string[]> = {};
    for (const path of [...PAGES, "/nowhere"]) {
      await ready(page, path);
      await settled(page);
      const f = await walk(page);
      if (f.length) bad[path] = f;
    }
    expect(bad).toEqual({});
  });

  test(`every control in every pop-up is reached by Tab, in order, and Enter presses it (${how})`, async ({ page }) => {
    test.setTimeout(400_000);
    await begin(page, phone);
    const bad: Record<string, string[]> = {};
    let looked = 0;
    for (const [path, presses] of every) {
      await ready(page, path);
      await settled(page);
      const start = page.getByRole("button", { name: presses[0] }).first();
      // The menu is behind More on a phone, and You is only there.
      if (!(await start.isVisible())) continue;
      await start.press("Enter");
      const pop = page.locator("[role=dialog], [role=menu]").last();
      await expect(pop).toBeVisible();
      for (const p of presses.slice(1)) { await settled(page); await pop.getByRole("button", { name: p }).first().press("Enter"); }
      await expect(pop).toBeVisible();
      await settled(page);
      if (await pop.getAttribute("role") === "menu") continue;   // the arrows move in a menu: keyboard.spec.ts
      const f = await walk(page);
      if (f.length) bad[path + " " + presses.map(String).join(" ")] = f;
      looked++;
      // The keys that shut it work from its last control too, an open choice list first.
      for (let i = 0; i < 2 && await page.getByRole("dialog").count(); i++) await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog"), path + " " + String(presses)).toHaveCount(0);
    }
    expect(bad).toEqual({});
    expect(looked).toBeGreaterThan(20);
  });
}

test("a choice box with a long list: Tab and Shift+Tab leave it, one press each, and shut its list", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).press("Enter");
  const room = card(page).getByRole("combobox", { name: "Room" }), list = card(page).getByRole("listbox", { name: "Room" });
  for (const key of ["Tab", "Shift+Tab"]) {
    await room.focus();
    await expect(list).toBeVisible();
    await page.keyboard.press(key);
    await expect(list).toHaveCount(0);
    await expect(room).not.toBeFocused();
    await expect(card(page).locator(":focus")).toHaveCount(1);
  }
  // Typing and Enter pick, Escape shuts the card.
  await room.focus();
  await page.keyboard.type("att");
  await page.keyboard.press("Enter");
  await expect(room).toHaveValue("Attic");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a chart in a pop-up: Tab goes on from a point the arrows read", async ({ page }) => {
  await open(page, "/p/lamps/energy");
  await page.getByRole("button", { name: /^Charts over time/ }).first().press("Enter");
  const charts = card(page).getByTestId("metric-svg");
  await charts.first().focus();
  await page.keyboard.press("ArrowLeft");
  await expect(card(page).getByTestId("metric-cursor").first()).toBeVisible();
  await page.keyboard.press("Tab");
  await expect(charts.nth(1)).toBeFocused();
  await expect(card(page).getByTestId("metric-cursor")).toHaveCount(0);
});

test("Undo stays while the keyboard is on it, and gives the keyboard back", async ({ page }) => {
  await page.clock.install();
  await open(page);
  const hide = page.getByRole("button", { name: /^Hide .* from menu$/ });
  await expect(hide.first()).toBeVisible();
  const name = await hide.first().getAttribute("aria-label");
  await hide.first().press("Enter");
  const undo = page.getByRole("button", { name: "Undo" });
  await expect(undo).toBeVisible();
  // It is the page's last control: Shift+Tab from the top.
  await page.getByRole("link", { name: "Skip to the page" }).focus();
  const from = page.getByRole("main").getByRole("button").first();
  await from.focus();
  await undo.focus();
  await page.clock.runFor(30_000);
  await expect(undo).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: name!, exact: true })).toBeVisible();
  await expect(from).toBeFocused();
  await page.clock.runFor(10_000);
  await expect(page.getByTestId("toast")).toHaveCount(0);
});
