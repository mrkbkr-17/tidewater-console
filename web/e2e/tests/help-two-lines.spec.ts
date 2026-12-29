import { expect, test, type Locator, type Page } from "@playwright/test";
import { crowded, faults, ready } from "./canals";
import { card } from "./kit";

// Help under a tool's field has two lines: help that
// fits on two lines is shown whole, with no "more"; longer help shows two whole lines, dots and "more", which opens the
// whole text. For every field of every tool, with nothing asked of the tool. Held here, at a desk and a phone width:
// 1. A made-up form (in place of the sample tool's New lamp form) with every kind of field and help of one, two and many
//    lines, short beside long: each help is measured line by line, "more" is pressed, and no field lies over another.
// 2. Help that fills two lines to the last word is whole too: "more" beside it would take the room it needs.
// 3. The sample tool as it is (New lamp and its settings cards): every help line, measured and printed (a line starting
//    "MEASURED"), so a run's note can say which fit.
// Screenshots go to E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const ONE = "Who is responsible for the lock.";
const TWO = "The keeper's own name for the lock, as the water board prints it on the gate.";
const MANY = "The lock keeper's readings for the northern canal, kept for seven years and read once a month by the water board, then sent to the harbour office with the names of the boats that waited longest and the hours each gate stood open.";
const WIDE_MANY = MANY + " " + MANY + " " + MANY;
const five = ["north", "south", "east", "west", "harbour"].map((v) => ({ value: v, label: v }));
type Field = Record<string, unknown> & { key: string; help?: string };
const FIELDS: Field[] = [
  // Short beside long, so the two halves of a row are of unequal height.
  { key: "keeper", label: "Keeper", kind: "text", required: true, group: "Lock", help: ONE },
  { key: "gates", label: "Gates", kind: "number", default: 2, min: 0, group: "Lock", help: MANY },
  { key: "name", label: "Name on the gate", kind: "text", group: "Lock", help: TWO },
  { key: "canal", label: "Canal", kind: "choice", default: "north", choices: five, group: "Lock", help: MANY },
  { key: "side", label: "Side", kind: "choice", default: "left", choices: [{ value: "left", label: "Left bank" }, { value: "right", label: "Right bank" }], group: "Lock", help: TWO },
  { key: "board", label: "Water board", kind: "choice", search: true, choices: five, placeholder: "Search boards", group: "Lock", help: MANY },
  { key: "boats", label: "Boats", kind: "list", group: "Boats", group_line: MANY, help: WIDE_MANY },
  { key: "days", label: "Open on", kind: "choices", choices: ["mon", "tue", "wed"].map((v) => ({ value: v, label: v })), group: "Boats", help: TWO },
  { key: "tags", label: "Tags", kind: "list", pairs: true, default: "owner=", rows: [{ key: "Owner", value: "" }], add_label: "Add tag", group: "Tags", hint: WIDE_MANY },
  { key: "notes", label: "Notes", kind: "text", help: TWO },
];
const form = (fields: Field[] = FIELDS) => ({ contract: "v1", kind: "form", title: "New lock", fields, submit: { label: "Show the plan", plan: { action: "create" } } });
const WAYS = [{ name: "desk", width: 1280, height: 800 }, { name: "phone", width: 390, height: 844 }];

async function newLock(page: Page, doc: object, way: { width: number; height: number }) {
  await page.setViewportSize(way);
  await page.emulateMedia({ colorScheme: "light" });
  await page.unroute("**/api/v1/plugins/lamps/forms/lamp");
  await page.route("**/api/v1/plugins/lamps/forms/lamp", (r) => r.fulfill({ json: doc }));
  await ready(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).first().click();
  const c = card(page);
  await expect(c.locator("form")).toBeVisible();
  await page.waitForTimeout(150);   // the console measures a help after it is drawn
  return c;
}

/** The help under a field: its words, the lines laid out and the ones shown whole, and the button beside it. */
const measure = (help: Locator) => help.evaluate((row) => {
  const text = row.firstElementChild as HTMLElement, s = getComputedStyle(text), box = text.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(text);
  const lines: { top: number; bottom: number; left: number; right: number }[] = [];
  for (const c of range.getClientRects()) {
    if (c.width < 1) continue;
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.top - c.top) < c.height / 2) { last.left = Math.min(last.left, c.left); last.right = Math.max(last.right, c.right); last.bottom = Math.max(last.bottom, c.bottom); }
    else lines.push({ top: c.top, bottom: c.bottom, left: c.left, right: c.right });
  }
  const b = row.querySelector<HTMLElement>(":scope > button"), br = b?.getBoundingClientRect();
  const whole = lines.filter((l) => l.top >= box.top - 0.6 && l.bottom <= box.bottom + 0.6 && l.left >= box.left - 0.6 && l.right <= box.right + 0.6);
  return {
    id: row.id, words: (text.textContent || "").replace(/\s+/g, " ").trim(), clamp: s.webkitLineClamp, laid: lines.length, whole: whole.length,
    hiddenPx: text.scrollHeight - text.clientHeight, linePx: parseFloat(s.lineHeight), boxHeight: box.height, width: Math.round(row.getBoundingClientRect().width),
    button: b ? (b.textContent || "").trim() : null, open: b ? b.getAttribute("aria-expanded") : null,
    // "more" lies over none of the shown words.
    under: !!br && whole.some((l) => Math.min(l.right, br.right) - Math.max(l.left, br.left) > 1 && Math.min(l.bottom, br.bottom) - Math.max(l.top, br.top) > 1),
    onScreen: !br || (br.left >= 0 && br.right <= document.documentElement.clientWidth),
  };
});

/** What a form may never do, whatever its help: two fields over each other, anything of a field outside its own cell,
 *  two sections over each other, a row or the page scrolling sideways. */
const broken = (c: Locator) => c.evaluate((el) => {
  const out: string[] = [], formEl = el.querySelector("form");
  if (!formEl) return ["no form"];
  const hit = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const name = (e: Element) => (e.querySelector("label, span")?.textContent || e.tagName).slice(0, 40);
  let cellsSeen = 0;
  for (const grid of formEl.querySelectorAll("div.grid")) {
    const cells = [...grid.children].filter((x) => x.checkVisibility()), g = grid.getBoundingClientRect();
    cellsSeen += cells.length;
    cells.forEach((cell, i) => {
      const a = cell.getBoundingClientRect();
      if (a.left < g.left - 1 || a.right > g.right + 1) out.push("a field sticks out of its row: " + name(cell));
      for (const other of cells.slice(i + 1)) if (hit(a, other.getBoundingClientRect())) out.push("two fields overlap: " + name(cell) + " / " + name(other));
      for (const e of cell.querySelectorAll("[id$='-help'], [id$='-help'] > *, input:not(.sr-only), select, textarea")) {
        const r = e.getBoundingClientRect();
        if (!e.checkVisibility() || r.width < 1 || e.closest(".sr-only")) continue;
        if (r.left < a.left - 1 || r.right > a.right + 1 || r.top < a.top - 1 || r.bottom > a.bottom + 1) out.push("outside its field: " + e.tagName.toLowerCase() + "#" + e.id + " of " + name(cell));
      }
    });
  }
  if (!cellsSeen) out.push("no field found to check");
  const secs = [...formEl.querySelectorAll("section")].filter((x) => x.checkVisibility());
  secs.forEach((a, i) => { for (const b of secs.slice(i + 1)) if (!a.contains(b) && !b.contains(a) && hit(a.getBoundingClientRect(), b.getBoundingClientRect())) out.push("two sections overlap: " + a.getAttribute("aria-label") + " / " + b.getAttribute("aria-label")); });
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) out.push("the page scrolls sideways");
  for (let e: Element | null = formEl; e && e !== document.body; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflowX !== "visible") out.push("a box scrolls sideways: " + e.tagName.toLowerCase());
  return [...new Set(out)];
});

/** The rule, for one help as the page shows it. Returns "whole" or "cut". */
async function holds(help: Locator, where: string): Promise<"whole" | "cut"> {
  const shut = await measure(help);
  expect(shut.clamp, where + ": two lines asked for").toBe("2");
  expect(shut.onScreen, where).toBe(true);
  if (!shut.button) {
    // Whole: at most two lines, each in the box, nothing hidden under it.
    expect(shut.laid, where + ": no \"more\", so it fits on two lines").toBeLessThanOrEqual(2);
    expect(shut.whole, where + ": every line is whole").toBe(shut.laid);
    expect(shut.hiddenPx, where).toBeLessThanOrEqual(1);
    return "whole";
  }
  // Cut: two whole lines, the rest under the box, "more" beside the words and not on them.
  expect({ button: shut.button, open: shut.open }, where).toEqual({ button: "more", open: "false" });
  expect(shut.whole, where + ": two whole lines shown").toBe(2);
  expect(shut.hiddenPx, where + ": there is more than two lines").toBeGreaterThan(1);
  expect(shut.boxHeight, where).toBeGreaterThanOrEqual(2 * shut.linePx - 0.6);
  expect(shut.under, where + ": \"more\" lies over the words").toBe(false);
  await help.getByRole("button", { name: "more", exact: true }).click();
  await expect(help.getByRole("button", { name: "less", exact: true })).toHaveAttribute("aria-expanded", "true");
  const opened = await measure(help);
  expect(opened.words, where + ": the same text").toBe(shut.words);
  expect(opened.clamp, where).toBe("none");
  // It was right to cut it: at the full width, with no button beside it, it has more than two lines.
  expect(opened.laid, where + ": cut only because it has more than two lines").toBeGreaterThan(2);
  expect(opened.whole, where + ": opened, every line is whole").toBe(opened.laid);
  expect(opened.hiddenPx, where).toBeLessThanOrEqual(1);
  await help.getByRole("button", { name: "less", exact: true }).click();
  await expect(help.getByRole("button", { name: "more", exact: true })).toHaveAttribute("aria-expanded", "false");
  return "cut";
}

for (const way of WAYS) {
  test("help of two lines is whole, longer help is cut with \"more\", under every kind of field, nothing overlapping: " + way.name, async ({ page }) => {
    test.setTimeout(90_000);
    const c = await newLock(page, form(), way);
    if (shots) await page.screenshot({ path: shots + "/help-two-lines-form-" + way.width + ".png", animations: "disabled", caret: "hide" });
    expect(await broken(c), "as it opens").toEqual([]);
    // The console folds what need not be answered under More options: opened, so every field is on the card.
    await c.getByRole("button", { name: /^More options/ }).click();
    await page.waitForTimeout(150);
    expect(await broken(c), "More options open").toEqual([]);
    if (shots) await c.locator("form").screenshot({ path: shots + "/help-two-lines-form-all-" + way.width + ".png", animations: "disabled", caret: "hide" });
    const got: Record<string, string> = {};
    for (const f of FIELDS) {
      const help = c.locator("#pf-" + f.key + "-help");
      await expect(help, f.key + " has help").toBeVisible();
      const words = String(f.hint ?? f.help);
      expect((await measure(help)).words, f.key).toBe(words);
      got[f.key] = await holds(help, way.name + ", " + f.key);
      const m = await measure(help);
      // The made-up texts are what their names say, at this width.
      if (words === ONE) expect({ laid: m.laid, button: m.button }, f.key).toEqual({ laid: 1, button: null });
      // Two lines under a field half the card wide and on a phone; under a field the whole card wide it is one line.
      if (words === TWO) expect({ laid: m.laid, button: m.button }, f.key + ": a two-line help is shown whole").toEqual({ laid: m.width > 500 ? 1 : 2, button: null });
      if (words === MANY || words === WIDE_MANY) expect(got[f.key], f.key + ": a help of three lines or more is cut with \"more\"").toBe("cut");
    }
    // Every "more" open at once (the tallest the form gets), then shut again: still nothing over anything.
    const mores = c.locator("[id$='-help']").getByRole("button", { name: "more", exact: true });
    const cut = await mores.count();
    expect(cut).toBe(FIELDS.filter((f) => [MANY, WIDE_MANY].includes(String(f.hint ?? f.help))).length);
    for (let n = 0; n < cut; n++) await mores.first().click();
    await expect(mores).toHaveCount(0);
    expect(await broken(c), "every help open").toEqual([]);
    for (let n = 0; n < cut; n++) await c.locator("[id$='-help']").getByRole("button", { name: "less", exact: true }).first().click();
    await expect(mores).toHaveCount(cut);
    expect(await broken(c), "shut again").toEqual([]);
    // The console's own checks of a page: nothing cut without "more", nothing off the screen.
    expect([...await faults(page), ...await crowded(page)], way.name).toEqual([]);
    // The line under a group's heading is not a field's help: it keeps its one line.
    const line = c.locator("section[aria-label='Boats'] p > span").first();
    await expect(line.locator(":scope > span").first()).toHaveClass(/truncate/);
    await expect(line.getByRole("button", { name: "more", exact: true })).toBeVisible();
    console.log("MEASURED " + JSON.stringify({ way: way.name, form: "made-up", got }));
  });

  test("help that fills two lines to the last word is whole, and one word more is cut: " + way.name, async ({ page }) => {
    test.setTimeout(90_000);
    const fields = (wide: string, half: string): Field[] => [
      { key: "boats", label: "Boats", kind: "list", help: wide }, { key: "keeper", label: "Keeper", kind: "text", help: half }, { key: "gates", label: "Gates", kind: "number", help: ONE }];
    let c = await newLock(page, form(fields(ONE, ONE)), way);
    // The longest run of these words that still fits on two lines under each field, found in the page itself: a copy of
    // the help with no cut, as wide as the help may be, given one word after another.
    const fill = (key: string) => c.locator("#pf-" + key + "-help").evaluate((row) => {
      const text = row.firstElementChild as HTMLElement, probe = document.createElement("span");
      probe.className = row.className;
      probe.style.cssText = "display:block;position:absolute;visibility:hidden;width:" + row.getBoundingClientRect().width + "px";
      row.parentElement!.appendChild(probe);
      const two = 2 * parseFloat(getComputedStyle(text).lineHeight) + 1;
      const pool = "the lock keeper reads every gate of the northern canal once a month and writes the level down for the water board in a book kept by the harbour office".split(" ");
      const words: string[] = [];
      for (let n = 0; n < 400; n++) {
        probe.textContent = [...words, pool[n % pool.length]].join(" ");
        if (probe.getBoundingClientRect().height > two) break;
        words.push(pool[n % pool.length]);
      }
      probe.remove();
      return words.join(" ");
    });
    const [wide, half] = [await fill("boats"), await fill("keeper")];
    expect(half.length).toBeGreaterThan(40);
    if (way.width >= 1000) expect(wide.length, "longer than the length the console takes for two lines before it has measured").toBeGreaterThan(140);
    await c.getByRole("button", { name: "Cancel" }).click();
    c = await newLock(page, form(fields(wide, half)), way);
    for (const [key, words] of [["boats", wide], ["keeper", half]]) {
      const m = await measure(c.locator("#pf-" + key + "-help"));
      expect({ words: m.words, laid: m.laid, whole: m.whole, button: m.button, hiddenPx: m.hiddenPx }, way.name + ", " + key + ": two full lines, whole, no \"more\"")
        .toEqual({ words, laid: 2, whole: 2, button: null, hiddenPx: 0 });
      console.log("MEASURED " + JSON.stringify({ way: way.name, form: "two full lines", key, letters: words.length, width: m.width }));
    }
    expect(await broken(c)).toEqual([]);
    if (shots) await page.screenshot({ path: shots + "/help-two-lines-full-" + way.width + ".png", animations: "disabled", caret: "hide" });
    // A few words more no longer fit: cut, with "more".
    await c.getByRole("button", { name: "Cancel" }).click();
    c = await newLock(page, form(fields(wide + " and then some more words", half + " and then some more words")), way);
    for (const key of ["boats", "keeper"]) expect(await holds(c.locator("#pf-" + key + "-help"), way.name + ", " + key + " with more words")).toBe("cut");
    expect(await broken(c)).toEqual([]);
  });

  test("the sample tool's own help, form and settings cards, by the same rule: " + way.name, async ({ page }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(way);
    await page.emulateMedia({ colorScheme: "light" });
    const lines: object[] = [];
    const read = async (c: Locator, where: string) => {
      const helps = c.locator("[id$='-help']");
      for (const help of await helps.all()) {
        if (!await help.isVisible()) continue;
        const kind = await holds(help, way.name + ", " + where);
        const m = await measure(help);
        lines.push({ where, field: m.id.replace(/^pf-/, "").replace(/-help$/, ""), words: m.words, fits: kind === "whole", lines: m.laid, width: m.width });
      }
    };
    await ready(page, "/p/lamps/lamps");
    await page.getByRole("button", { name: "New lamp" }).first().click();
    let c = card(page);
    await expect(c.locator("form")).toBeVisible();
    await page.waitForTimeout(150);
    await read(c, "New lamp");
    const more = c.getByRole("button", { name: /^More options/ });
    if (await more.count()) { await more.click(); await read(c, "New lamp, More options"); }
    const edit = c.getByRole("button", { name: "Edit", exact: true });
    if (await edit.count()) { await edit.first().click(); await page.waitForTimeout(150); await read(c, "New lamp, the name being edited"); }
    expect(await broken(c)).toEqual([]);
    if (shots) await page.screenshot({ path: shots + "/help-two-lines-new-lamp-" + way.width + ".png", animations: "disabled", caret: "hide" });
    await page.keyboard.press("Escape");
    for (const section of ["House", "Bulbs", "Backups"]) {
      await ready(page, "/settings/tools/lamps");
      await page.getByRole("button", { name: new RegExp("^Edit " + section + "$") }).first().click();
      c = card(page);
      await expect(c.getByRole("button", { name: "Save" })).toBeVisible();
      await page.waitForTimeout(150);
      await read(c, "Settings, " + section);
      await page.keyboard.press("Escape");
    }
    // Every help the sample tool has under a field was read (New lamp: room, timer, tags, name; settings: five boxes; a switch's help is a plain line).
    expect(lines.length, JSON.stringify(lines)).toBeGreaterThanOrEqual(9);
    for (const l of lines) console.log("MEASURED " + JSON.stringify({ way: way.name, ...l }));
  });
}
