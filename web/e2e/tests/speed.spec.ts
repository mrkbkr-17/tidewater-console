import { expect, test, type Locator, type Page } from "@playwright/test";
import { ready } from "./canals";
import { TOOLS, hanging, late, withCrowd } from "./crowd";
import { menu, open } from "./kit";

// The speed test: twenty-two tools plugged in, each step inside its budget. Each time is
// the middle one of three, in ms, from the press to what the person came for. The budgets are several times what an idle
// machine takes (written beside them), so a busy one passes and a step that has become several times slower does not.
// TIDEWATER_CHECK_SPEED=off leaves this file out (scripts/web-e2e.sh).

const BUDGET = {
  home: 1_500,          // Home opened anew, every tool's numbers drawn: 205
  homeWork: 1_200,      // the browser's own work for that, drawing included: 190
  lateTools: 3_000,     // the same with every tool taking a second: 1,180
  hangingTools: 1_500,  // the same with eight tools that never answer: 180
  page: 700,            // from the menu to a tool's page: 70
  pageHanging: 1_500,   // the same from a Home that still waits for eight tools: 440
  search: 1_000,        // Ctrl K until a row of the last tool is found: 95
  letter: 400,          // one more letter until its results are drawn: 30
};

test.skip(process.env.E2E_SPEED === "off", "speed tests are switched off");
withCrowd();

const last = TOOLS[TOOLS.length - 1].id;
const numbers = (page: Page, ids = TOOLS.map((t) => t.id)) => page.waitForFunction((all) => all.every((id) => document.querySelector("[data-card='tool:" + id + "'] .hero-num")), ids, { polling: 20, timeout: 25_000 });

async function within(name: keyof typeof BUDGET, step: () => Promise<number>) {
  const took: number[] = [];
  for (let i = 0; i < 3; i++) took.push(Math.round(await step()));
  const middle = [...took].sort((a, b) => a - b)[1];
  console.log("speed: " + name + " " + middle + " ms of " + BUDGET[name] + " (" + took.join(", ") + ")");
  expect(middle, name + ": " + took.join(", ") + " ms").toBeLessThan(BUDGET[name]);
}
// Looked at every 20 ms. toBeVisible() looks after 100, 250, 500 and then every 1,000 ms, so a row that is there after 400 ms
// would be written down as about 900.
const shown = (what: Locator) => expect.poll(() => what.isVisible(), { intervals: [20] }).toBe(true);
const timed = async (act: () => Promise<unknown>) => { const from = Date.now(); await act(); return Date.now() - from; };
const home = (page: Page, ids?: string[]) => timed(async () => { await page.goto("/app/"); await numbers(page, ids); });

test("Home with every tool answering", async ({ page }) => {
  await ready(page, "/");
  await within("home", () => home(page));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  await within("homeWork", async () => {
    await home(page);
    // Counted from the start of the page being shown.
    return 1000 * (await cdp.send("Performance.getMetrics")).metrics.find((m) => m.name === "TaskDuration")!.value;
  });
});

test("Home with every tool taking a second", async ({ page }) => {
  await ready(page, "/");
  for (const t of TOOLS) late.set(t.id, 1_000);
  await within("lateTools", () => home(page));
});

test("Home, and the next page, with eight tools that never answer", async ({ page }) => {
  test.setTimeout(60_000);
  await ready(page, "/");
  for (const t of TOOLS.slice(0, 8)) hanging.add(t.id);
  await within("hangingTools", () => home(page, TOOLS.slice(8).map((t) => t.id)));
  await within("pageHanging", async () => {
    await open(page);
    return timed(async () => { await menu(page).getByRole("link", { name: "Yard 20" }).click(); await shown(page.getByRole("heading", { level: 1, name: "Yard 20" })); });
  });
});

test("from page to page, and search", async ({ page }) => {
  await ready(page, "/services");
  let to = 9;
  await within("page", () => timed(async () => {
    const name = TOOLS[to++].label;
    await menu(page).getByRole("link", { name }).click();
    await shown(page.getByRole("heading", { level: 1, name }));
  }));
  const row = "boat-" + last + "-199";
  await within("search", async () => {
    await open(page, "/services");
    return timed(async () => { await page.keyboard.press("Control+k"); await page.getByRole("combobox").fill(row); await shown(page.getByRole("option", { name: row })); });
  });
  const words = ["b", "bo", "boat-yard-1"];
  let said = "";
  await within("letter", () => timed(async () => {
    const q = words.shift()!;
    await page.getByRole("combobox").fill(q);
    // The boats' heading counts what was found, another number for each of these words, and every row under it holds them: the list is
    // the new one. Five of a kind are shown, and a task or a setting may be found by a word that is not on the screen.
    said = await (await page.waitForFunction(([w, was]) => {
      const rows = [...document.querySelectorAll("[role=group]")].find((g) => /boat-yard/.test(g.textContent!));
      const now = / of \d+$/.exec(rows?.firstElementChild?.textContent || "")?.[0], all = [...rows?.querySelectorAll("[role=option]") ?? []];
      return now && now !== was && all.length === 5 && all.every((o) => o.textContent!.toLowerCase().includes(w)) ? now : false;
    }, [q, said], { polling: 20 })).jsonValue() as string;
  }));
});
