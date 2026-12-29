import { expect, test, type Browser, type Page } from "@playwright/test";
import { CARDS, PAGES, WORD, countRequests, crowded, faults, settled, outside, ready, withCanals } from "./canals";
import { card } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Small screens in both themes: 320 and 375 px wide, and a 1280 window at 200%
// zoom. Every page outside the first run, sign-in and Home (the 0.3.0 release has those), every pop-up card, and what
// narrow-screens.spec.ts and zoom-text-size.spec.ts do not open: folds, menus, lists, an agent's tabs, plans, confirms,
// refusals and pages that are not there. Nothing scrolls sideways but a table or code inside its own box, and nothing is
// cut off: no words (faults, crowded) and no control, picture or box either (outside).
// Screenshots go to E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png", fullPage: true }); };

// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });
withCanals();
test.use({ trace: "off" });

const SIZES = [["320 px", 320, 640, 1], ["375 px", 375, 667, 1], ["200% zoom", 640, 400, 2]] as const;
const THEMES = ["light", "midnight"] as const;
const WALK = PAGES.filter((p) => p !== "/");

/** Words broken in the middle with no hyphen ("c" on one line, "ubic" on the next), and a field's hint cut off with no dots. */
const broken = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const say = (e: Element) => e.tagName.toLowerCase() + " ." + String(e.getAttribute("class")).slice(0, 90);
  const open = document.querySelectorAll("[role=dialog]");
  const root = open.length ? open[open.length - 1] : document.body;
  const r = document.createRange();
  for (const e of root.querySelectorAll<HTMLElement>("*")) {
    if (e.closest(".sr-only, svg, textarea, select, title") || !e.checkVisibility() || e.closest("thead")?.clientWidth === 1) continue;
    for (const n of e.childNodes) {
      if (n.nodeType !== Node.TEXT_NODE) continue;
      // Plain words only: an id or address (with signs or digits around it) has to break somewhere.
      for (const m of (n.textContent || "").matchAll(/(?<=^|\s)[\p{L}']{2,14}(?=[.,:;!?]?(?:\s|$))/gu)) {
        r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const tops = [...r.getClientRects()].filter((c) => c.width > 0).map((c) => Math.round(c.top));
        if (Math.max(...tops) - Math.min(...tops) > 4) out.push("word broken in two: \"" + m[0] + "\" " + say(e));
      }
    }
  }
  const pen = document.createElement("canvas").getContext("2d")!;
  for (const e of root.querySelectorAll<HTMLInputElement>("input[placeholder]")) {
    if (e.value || !e.checkVisibility()) continue;
    const s = getComputedStyle(e);
    pen.font = s.font;
    const room = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight);
    if (pen.measureText(e.placeholder).width > room + 1 && s.textOverflow !== "ellipsis") out.push("hint cut with no dots: \"" + e.placeholder + "\" " + say(e));
  }
  return [...new Set(out)];
});
const all = async (page: Page) => [...await faults(page), ...await crowded(page), ...await outside(page), ...await broken(page)];

async function seen(browser: Browser, baseURL: string | undefined, theme: string, width: number, height: number, dots: number) {
  const page = await (await browser.newContext({ baseURL, viewport: { width, height }, deviceScaleFactor: dots })).newPage();
  await page.addInitScript((t) => localStorage.setItem("edw-theme", t), theme);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/signin/start?next=/app/services");   // sample mode signs the first made-up person in
  return page;
}

type Step = (page: Page) => Promise<unknown>;
const press = (name: string | RegExp): Step => (page) => page.getByRole("button", { name }).first().click({ timeout: 5_000 });
const inCard = (name: string | RegExp): Step => (page) => card(page).getByRole("button", { name }).first().click({ timeout: 5_000 });

/** What the other walks leave shut: its name, the page, and what to do there. */
const STATES: [string, string, ...Step[]][] = [
  ["how an agent works", "/agents/canals/keeper?tab=how"],
  ["an agent's activity", "/agents/canals/keeper?tab=activity"],
  ["how the lamp agent works", "/agents/lamps/lamp-check?tab=how"],
  ["the lamp agent's activity", "/agents/lamps/lamp-check?tab=activity"],
  ["no such page", "/no/such/page"],
  ["no such tab", "/p/lamps/no-such-tab"],
  ["a record that is not there", "/p/canals/canals?open=" + "x".repeat(200)],
  ["a search with nothing found", "/p/canals/canals", (p) => p.getByRole("searchbox").fill(WORD + "-not-there")],
  ["a filter's menu", "/p/canals/canals", press("Filter by Water board"), (p) => expect(p.getByRole("menu")).toBeVisible()],
  ["a filter picked", "/p/canals/canals", press("Filter by Keeper"), (p) => p.getByRole("menuitemcheckbox").first().click(), (p) => p.keyboard.press("Escape")],
  ["a form's list of choices", "/p/canals/order", (p) => p.getByRole("combobox", { name: "Where it goes" }).click(), (p) => expect(p.getByRole("listbox")).toBeVisible()],
  ["a plan to confirm", "/p/canals/one", press("Remove"), (p) => expect(card(p)).toContainText(WORD)],
  ["a record from a board", "/p/canals/board", press("Review")],
  ["a tool's questions", "/p/canals/queue", press(/^3 Questions from the keeper: open$/)],
  ["a waiting boat", "/p/canals/queue", press(/^Boat 1/)],
  ["a link's own card", "/p/canals/one", press("How to reach it")],
  ["a lamp", "/p/lamps/lamps", press(/^Study/)],
  ["a pump", "/p/pumps/pumps", press(/^North pump/)],
  ["search results", "/services", press(/^Search or jump to/), (p) => card(p).getByRole("combobox").fill("lamp"), (p) => expect(card(p).getByRole("option").first()).toBeVisible()],
  ["keyboard shortcuts", "/services", (p) => p.keyboard.press("?"), (p) => expect(card(p)).toHaveAccessibleName("Keyboard shortcuts")],
  ["removing a tag", "/settings/tags", press("Edit cost-center"), inCard("Remove from the list"), (p) => expect(card(p)).toHaveAccessibleName("Remove cost-center from the list?")],
  // Last: its answer stays swapped for the pages after it.
  ["a damaged settings file", "/services", (p) => p.route("**/api/v1/me", async (r) => {
    const res = await r.fetch();
    await r.fulfill({ response: res, json: { ...await res.json(), settings_problem: "Settings file /etc/example/a-rather-long-folder-name/that-goes-on/settings.toml: port must be a number." } });
  }), (p) => p.reload(), (p) => expect(p.getByTestId("settings-problem")).toBeVisible()],
];

/** Opens every fold on the page, those inside an opened one too. */
async function unfold(page: Page) {
  await page.evaluate(() => { for (const d of document.querySelectorAll("details")) d.open = true; });
  const shut = page.getByRole("main").locator("button[aria-expanded=false]:not([aria-haspopup])");
  for (let i = 0; i < 40 && await shut.count(); i++) await shut.first().click();
}

for (const [size, width, height, dots] of SIZES) for (const theme of THEMES) {
  const tag = "small-" + width + "-" + theme;
  test("every page and what opens on it fits (" + size + ", " + theme + ")", async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const page = await seen(browser, baseURL, theme, width, height, dots);
    const bad: Record<string, string[]> = {};
    const look = async (what: string) => {
      const f = await all(page);
      if (f.length) bad[what] = f;
      await shot(page, tag + "-" + what.replace(/\W+/g, "_"));
    };
    for (const path of WALK) {
      await ready(page, path);
      expect(await page.evaluate(() => document.documentElement.dataset.theme), "the theme is on").toBe(theme);
      await look(path);
      const before = await page.getByRole("main").innerHTML();
      await unfold(page);
      if (await page.getByRole("main").innerHTML() !== before) await look(path + " unfolded");
    }
    await page.goto("/app/signed-in");
    await expect(page.getByRole("heading", { name: "You are signed in" })).toBeVisible();
    await look("/signed-in");
    await page.context().close();
    expect(bad).toEqual({});
  });

  test("every pop-up card, menu and answer fits (" + size + ", " + theme + ")", async ({ browser, baseURL }) => {
    test.setTimeout(300_000);
    const page = await seen(browser, baseURL, theme, width, height, dots);
    const bad: Record<string, string[]> = {};
    await countRequests(page);
    const look = async (what: string) => {
      await settled(page);
      await expect(page.getByText(/^Loading/)).toHaveCount(0);
      // An open list of choices lies over the form on purpose: what is under it is not looked at.
      const list = await page.getByRole("main").getByRole("listbox").count();
      const f = (await all(page)).filter((x) => !list || !x.startsWith("lies over other words"));
      if (f.length) bad[what] = f;
      await shot(page, tag + "-" + what.replace(/\W+/g, "_").slice(0, 80));
    };
    for (const [path, names] of CARDS.filter(([p]) => p !== "/")) {
      await ready(page, path);
      for (const name of names) await press(name)(page);
      await expect(card(page)).toBeVisible();
      await look(path + " " + names.join(" "));
    }
    for (const [what, path, ...steps] of STATES) {
      await ready(page, path);
      for (const step of steps) await step(page);
      await look(what);
    }
    await page.context().close();
    expect(bad).toEqual({});
  });
}

test("a table or code wider than the screen scrolls inside its own box, to its very end, and the page stays still", async ({ browser, baseURL }) => {
  test.setTimeout(120_000);
  for (const [size, width, height, dots] of SIZES) for (const theme of THEMES) {
    const page = await seen(browser, baseURL, theme, width, height, dots);
    const still = async (what: string) => {
      await page.mouse.wheel(300, 0);
      expect(await page.evaluate(() => [document.documentElement.scrollWidth - document.documentElement.clientWidth, window.scrollX]), what).toEqual([0, 0]);
    };
    // The console's own tables fold to cards at these sizes; one that does not fold is made here from the same parts.
    await ready(page, "/settings/tags");
    const table = page.getByRole("table", { name: "Your tags" });
    await table.evaluate((t) => { t.classList.remove("fold-table"); for (const c of t.querySelectorAll<HTMLElement>("td, th")) { c.style.whiteSpace = "nowrap"; c.style.minWidth = "12rem"; } });
    const box = table.locator("..");
    expect(await box.evaluate((e) => e.scrollWidth - e.clientWidth), size + " " + theme + ": wider than its box").toBeGreaterThan(100);
    const edge = (await box.boundingBox())!;
    expect(edge.x >= 0 && edge.x + edge.width <= width, size + " " + theme + ": the box is on the screen").toBe(true);
    await still(size + " " + theme + ", table");
    await box.evaluate((e) => { e.scrollLeft = e.scrollWidth; });
    const last = (await table.getByRole("button", { name: "Edit cost-center" }).boundingBox())!;
    expect(last.x >= edge.x && last.x + last.width <= edge.x + edge.width + 1, size + " " + theme + ": the last column can be reached").toBe(true);
    await shot(page, "small-" + width + "-" + theme + "-table-box");
    // A command and an address to copy.
    await ready(page, "/p/canals/one");
    // Commands wrap now: every copy box holds its whole text inside the box and inside the screen, with no part clipped or
    // hidden and nothing in it that scrolls sideways.
    const boxes = page.getByRole("main").getByTestId("copy-box");
    expect(await boxes.filter({ hasText: WORD }).count(), size + " " + theme + ": copy boxes with the long word").toBeGreaterThan(1);
    const copied = await boxes.evaluateAll((all) => {
      const out: string[] = [];
      const screen = document.documentElement.clientWidth;
      let letters = 0;
      for (const box of all) {
        const words = box.querySelector("pre, code");
        const say = "\"" + (words?.textContent || "").slice(0, 40) + "\"";
        if (!words || !words.textContent?.trim()) { out.push("a copy box with no words: " + say); continue; }
        const edge = box.getBoundingClientRect();
        if (edge.left < 0 || edge.right > screen + 0.5) out.push("the box runs off the screen: " + say);
        for (const e of [box, ...box.querySelectorAll<HTMLElement>("*")]) {
          if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth > 0) out.push("wider than its box (" + e.scrollWidth + " of " + e.clientWidth + "): " + e.tagName.toLowerCase() + " in " + say);
          if (e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0 && getComputedStyle(e).overflowY !== "visible") out.push("part hidden below: " + e.tagName.toLowerCase() + " in " + say);
        }
        // Every letter's own place: in the box, on the screen, and in every box above it that hides what sticks out.
        const walk = document.createTreeWalker(words, NodeFilter.SHOW_TEXT);
        const r = document.createRange();
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          r.selectNodeContents(n);
          for (const c of r.getClientRects()) {
            if (c.width < 0.5) continue;
            letters += c.width;
            if (c.left < edge.left - 0.5 || c.right > edge.right + 0.5 || c.top < edge.top - 0.5 || c.bottom > edge.bottom + 0.5) out.push("words outside the box: " + say);
            if (c.left < -0.5 || c.right > screen + 0.5) out.push("words off the screen: " + say);
            for (let p = words as HTMLElement | null; p && p !== document.body; p = p.parentElement) {
              const s = getComputedStyle(p), b = p.getBoundingClientRect();
              if (s.overflowX !== "visible" && (c.left < b.left - 0.5 || c.right > b.right + 0.5)) out.push("words clipped at the side: " + say);
              if (s.overflowY !== "visible" && !/auto|scroll/.test(s.overflowY) && (c.top < b.top - 0.5 || c.bottom > b.bottom + 0.5)) out.push("words clipped above or below: " + say);
            }
          }
        }
        if (!words.checkVisibility({ opacityProperty: true, visibilityProperty: true })) out.push("hidden: " + say);
      }
      if (!letters) out.push("no letters drawn in any copy box");
      return [...new Set(out)];
    });
    expect(copied, size + " " + theme + ": every copy box's whole command is in the box and on the screen").toEqual([]);
    await still(size + " " + theme + ", commands");
    await page.context().close();
  }
});
