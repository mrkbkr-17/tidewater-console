import { expect, test, type Page } from "@playwright/test";
import { faintMarks, weak } from "./contrast";
import { card, open, pagesOf, plugIn, TECHNICAL } from "./kit";

// Every page and card with no data says why in plain words and what to do next, never a blank box.
// The stand-in "Basins (test)" answers every page with nothing in it; it is plugged in
// for this file only. The console's own pages are read with empty answers put in their place. Screenshots go to
// E2E_SHOTS when it is set (look checks), never to Git.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };

const tab = (key: string, label: string, kind: string) => ({ key, label, who: ["everyone"], page: { kind, source: `/v1/pages/${key}` } });
const manifest = {
  contract: "v1", id: "basins", name: "Basins (test)", version: "0.0.1", section: { label: "Basins" },
  tabs: [tab("overview", "Overview", "summary"), tab("basins", "Basins", "list"), tab("plain", "Plain list", "list"), tab("board", "Board", "summary"),
    tab("newer", "Newer", "summary"), tab("unknown", "Unknown", "summary"), tab("parts", "Parts", "summary"), tab("one", "One basin", "detail"), tab("order", "Order", "form"),
    tab("pick", "Pick", "form"), tab("talk", "Talk", "chat")],
  agents: [{ key: "filler", label: "Filler", page: "/v1/pages/agents/filler" }],
};
const page1 = (kind: string, title: string, rest: object = {}) => ({ contract: "v1", kind, title, ...rest });
/** One of every board panel, each with nothing in it, and the words it must show. */
const PANELS: [object, string][] = [
  [{ kind: "hero", key: "hero", label: "Water held", ranges: [{ key: "7d", label: "7d", series: [] }] }, "No value yet."],
  [{ kind: "stat", key: "stat", label: "Basins full" }, "No value yet."],
  [{ kind: "split", key: "split", title: "By room", segments: [] }, "Nothing to split up yet."],
  [{ kind: "figures", key: "figures", title: "Figures", rows: [] }, "No figures here yet."],
  [{ kind: "ranked", key: "ranked", title: "Biggest", switch: [] }, "Nothing to rank yet."],
  [{ kind: "trend", key: "trend", title: "Trend", items: [] }, "No trend to show yet."],
  [{ kind: "timeline", key: "timeline", title: "Filling times", lanes: [] }, "Nothing to time in the last 24 hours."],
  [{ kind: "tile", key: "tile", label: "Leaks", pop: { title: "More about leaks", rows: [] } }, "No value yet."],
  [{ kind: "stacked", key: "stacked", title: "Cost by room", series: [] }, "Not enough days measured yet."],
  [{ kind: "lanes", key: "lanes", title: "Days since filled", max: 30, rows: [] }, "Nothing to compare yet."],
  [{ kind: "bars", key: "bars", title: "Traffic", views: [] }, "Nothing measured yet."],
  [{ kind: "bars", key: "bars2", title: "History", views: [{ columns: [] }] }, "Nothing measured yet."],
  [{ kind: "segbars", key: "segbars", title: "Checks", items: [] }, "Nothing checked yet."],
  [{ kind: "cards", key: "cards", title: "Forgotten", items: [], empty: "No basin is forgotten." }, "No basin is forgotten."],
  [{ kind: "events", key: "events", title: "Recent", items: [] }, "Nothing happened yet."],
  [{ kind: "kpis", key: "kpis", title: "Health", charts: "/v1/pages/charts", items: [] }, "No health figures yet."],
];
const answers: Record<string, unknown> = {
  "/v1/plugin.json": manifest,
  "/v1/health": { ok: true },
  "/v1/status": {},
  "/v1/needs": { items: [] },
  "/v1/agents": { agents: [{ key: "filler", tone: "idle", line: "" }] },
  "/v1/pages/overview": page1("summary", "Overview"),
  "/v1/pages/basins": page1("list", "Basins", { rows: [], empty: "No basins yet.", noun: { one: "basin" },
    actions: [{ key: "new", label: "New basin", form: "/v1/forms/new", primary: true }] }),
  "/v1/pages/plain": page1("list", "Plain list"),
  "/v1/pages/board": page1("summary", "Board", { board: PANELS.map(([p]) => ({ panels: [p] })) }),
  "/v1/pages/newer": page1("summary", "Newer", { board: [{ panels: [{ kind: "hologram", title: "From a newer tool" }] }] }),
  "/v1/pages/unknown": page1("summary", "Unknown", { cards: [{ label: "Litres held", value: null, of: 4 }],
    timeline: { title: "Filling times", lanes: [{ key: "n", label: "North basin", spans: [] }] } }),
  "/v1/pages/parts": page1("summary", "Parts", { cards: [{ label: "Litres", value: "" }],
    lists: [{ key: "now", title: "Filling now", rows: [] }, { key: "next", title: "Up next", rows: [], empty: "Nothing planned. Plan one on Basins." }],
    charts: [{ key: "level", title: "Level", series: [] }] }),
  "/v1/pages/one": page1("detail", "One basin"),
  "/v1/pages/order": page1("form", "Order", { fields: [], submit: { label: "Show the plan", plan: { action: "order" } } }),
  "/v1/pages/pick": page1("form", "Pick", { fields: [{ key: "room", label: "Room", kind: "choice", choices: [] }], submit: { plan: { action: "pick" } } }),
  "/v1/pages/talk": page1("chat", "Talk"),
  "/v1/pages/charts": { contract: "v1", kind: "charts", title: "Health", range: "24h", metrics: [], events: [] },
  "/v1/pages/agents/filler": page1("summary", "Filler", { runs: [] }),
};

plugIn("basins", pagesOf(answers));

/** No card in the page is blank or only its own title: each holds at least two lines of words. */
async function noBlankBox(page: Page) {
  const main = page.getByRole("main");
  await expect(main.getByText(/^Loading/)).toHaveCount(0);
  const blank = await main.evaluate((el) => [...el.querySelectorAll<HTMLElement>(".rounded-card")]
    .filter((c) => c.offsetParent !== null && c.innerText.split("\n").filter((l) => l.trim()).length < 2)
    .map((c) => c.outerHTML.slice(0, 200)));
  expect(blank).toEqual([]);
  await expect(main).not.toContainText(TECHNICAL);
}

const PAGES: [string, string, string][] = [
  ["overview", "Basins (test) has nothing to show on this page yet.", "look at the tool under Operate in the menu"],
  ["basins", "No basins yet.", "Press “New basin” at the top of the page to start."],
  ["plain", "The tool has no rows to list yet.", "look at the tool under Operate in the menu"],
  ["newer", "This page can’t be shown.", "Settings > Updates"],
  ["one", "The tool has no details to show here yet.", "look at the tool under Operate in the menu"],
  ["order", "There is nothing to fill in.", "Press “Show the plan” to see what would change."],
  ["pick", "The tool sent nothing to pick from.", "open it again later"],
];
for (const [key, why, next] of PAGES) {
  test(`the ${key} page with no data says why and what to do next`, async ({ page }) => {
    await open(page, `/p/basins/${key}`);
    const said = page.getByRole("main").getByTestId("no-data");
    await expect(said).toContainText(why);
    await expect(said).toContainText(next);
    await noBlankBox(page);
    await shot(page, `empty-${key}`);
  });
}

for (const [size, width] of [["desktop", 1280], ["phone", 390]] as const) {
  test(`every board panel with nothing in it says why (${size})`, async ({ page }) => {
    await open(page, "/p/basins/board");
    await page.setViewportSize({ width, height: 800 });   // a phone has no menu at the side for open() to wait for
    const rows = page.getByTestId("board").locator(":scope > div");
    await expect(rows).toHaveCount(PANELS.length);
    for (const [i, [panel, words]] of PANELS.entries()) {
      await expect(rows.nth(i), JSON.stringify(panel)).toContainText(words);
      await expect(rows.nth(i), JSON.stringify(panel)).toContainText(/Nothing to do|shows here/);
    }
    await noBlankBox(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await shot(page, `empty-board-${size}`);
  });
}

test("pop-up cards with nothing in them: a tile's, and the charts over time", async ({ page }) => {
  await open(page, "/p/basins/board");
  await page.getByRole("button", { name: /^Leaks/ }).click();
  await expect(card(page)).toContainText("The tool has nothing more to show about this yet.");
  await page.keyboard.press("Escape");
  await page.getByTestId("kpis-open").click();
  await expect(card(page)).toContainText("Nothing measured yet.");
  await expect(card(page)).toContainText("Pick a longer range above to look further back.");
  await shot(page, "empty-charts");
});

test("cards, short lists and charts on a summary page; a tool that says what to do is not talked over", async ({ page }) => {
  await open(page, "/p/basins/parts");
  const main = page.getByRole("main");
  await expect(main.getByTestId("no-value")).toHaveText("No value yet. It shows here once the tool has one.");
  await expect(main.getByRole("region", { name: "Filling now" })).toContainText("Nothing here just now.Nothing to do");
  await expect(main.getByRole("region", { name: "Up next" }).getByTestId("no-data")).toHaveText("Nothing planned. Plan one on Basins.");
  await expect(main.getByText("No readings yet.")).toBeVisible();
  await noBlankBox(page);
});

test("a chat with nothing said, and an agent that never ran", async ({ page }) => {
  await open(page, "/p/basins/talk");
  const main = page.getByRole("main");
  await expect(main.getByText("Nothing said yet. Ask Basins (test) something below.")).toBeVisible();
  await open(page, "/agents/basins/filler");
  // The tool sends no steps for it: no How it works tab and no button, and Summary does not point at one.
  await expect(main.getByTestId("no-data")).toContainText("Its runs are under Activity.");
  await expect(main.getByRole("tab")).toHaveText(["Summary", "Activity"]);
  await expect(main.getByRole("button", { name: /How it works/ })).toHaveCount(0);
  await expect(main).not.toContainText("How it works");
  await main.getByRole("tab", { name: "Activity" }).click();
  await expect(main.getByTestId("no-data")).toContainText("No runs reported.Nothing to do: a run shows here once it starts.");
});

test("Home's card for a tool with no numbers", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("region", { name: "Basins", exact: true }).or(page.locator("[aria-label=Basins]")).first())
    .toContainText("Basins has no numbers to show yet.They show here by themselves");
  await noBlankBox(page);
});

test("Home when no check had anything to look at: nothing to check yet, not failing and not healthy", async ({ page }) => {
  // From the third tool on, Home reads the pages in one request. Without it each is asked for on its own, where the made-up answer is given.
  await page.route((u) => u.pathname === "/api/v1/plugins/pages", (r) => r.fulfill({ status: 404, json: {} }));
  await page.route(/\/api\/v1\/plugins\/[a-z-]+\/pages\/[a-z-]+$/, (r) => r.fulfill({ json: page1("summary", "Buckets", {
    checks: ["Encryption", "Public access", "Versioning"].map((label) => ({ label, tone: "idle", line: "No managed buckets to check" })) }) }));
  await open(page);
  const tile = page.locator(".kpi-card").filter({ hasText: "Health checks passing" });
  const list = page.locator("section").filter({ has: page.getByRole("heading", { name: "Health checks" }) });
  for (const box of [tile, list]) {
    await expect(box).toContainText("Nothing to check yet");
    await expect(box).not.toContainText(/needs? a look|healthy/i);
  }
  await expect(tile).toContainText("—");
  await noBlankBox(page);
  await shot(page, "home-nothing-to-check");
});

const put = (page: Page, path: string, body: object) => page.route((u) => u.pathname === path, (r) => r.fulfill({ json: body }));

/** The console with nothing plugged in and no rules. */
async function bare(page: Page) {
  await put(page, "/api/v1/plugins", { plugins: [], registered: [], folder: "/plugins" });
  await put(page, "/api/v1/plugins/needs", { items: [], total: 0, not_answering: [] });
  await put(page, "/api/v1/plugins/now", { lines: [] });
  await put(page, "/api/v1/plugins/agents", { rows: [] });
  await put(page, "/api/v1/catalog", { tools: [] });
  await put(page, "/api/v1/updates", NO_UPDATE);   // the sample's security update would stand in Needs you
  await put(page, "/api/v1/settings/tags", { file: "tags.toml", exists: false, rules: [], base: "", problem: null });
  await put(page, "/api/v1/settings/naming", { file: "naming.toml", exists: false, services: [], base: "", problem: null });
}

test("the console's own pages with nothing plugged in and no rules", async ({ page }) => {
  await bare(page);
  const main = page.getByRole("main");
  await open(page);
  await expect(main.getByText("No tool is plugged in yet. Add one from the list below; its questions then show here.")).toBeVisible();
  await expect(main.getByText("Each tool you add brings its own line.")).toBeVisible();
  await expect(main.getByText("The list of tools is empty just now.")).toBeVisible();
  await noBlankBox(page);
  await shot(page, "empty-home");
  await open(page, "/services");
  await expect(main.getByText("Add one from Tools you can add, below; its installer registers it here.")).toBeVisible();
  await expect(main.getByText("Plug in a tool first; its agents then show here.")).toBeVisible();
  await noBlankBox(page);
  await open(page, "/settings/tags");
  await expect(main.getByText("No list is saved yet, so each tool uses its own settings. Your first change here starts the list. It never changes anything in AWS.")).toBeVisible();
  await open(page, "/settings/naming");
  await expect(main.getByText("No service has a naming pattern to show.")).toBeVisible();
});

test("a search that finds nothing says what to try", async ({ page }) => {
  await open(page);
  await page.keyboard.press("Control+k");
  await page.keyboard.type("no such page");
  await expect(card(page)).toContainText("Nothing found for “no such page”.Try another word");
});

// ---- what the first round left

test("a value the tool sends as not known keeps its card, and a day with nothing busy says so", async ({ page }) => {
  await open(page, "/p/basins/unknown");
  const main = page.getByRole("main");
  await expect(main.getByTestId("no-value")).toHaveText("No value yet. It shows here once the tool has one.");
  await expect(main.getByRole("meter")).toHaveCount(0);
  await expect(main.getByText("Nothing was busy in the last 24 hours.")).toBeVisible();
  await expect(main).not.toContainText(/can’t be shown/i);
  await noBlankBox(page);
});

test("Home's card for a tool whose number is not known", async ({ page }) => {
  await put(page, "/api/v1/plugins/basins/pages/overview", page1("summary", "Overview", { cards: [{ label: "Litres held", value: null }, { label: "Leaks", value: null }] }));
  await open(page);
  await expect(page.getByRole("main").getByTestId("no-value")).toHaveCount(2);
  await noBlankBox(page);
});

const LAMP_SETTINGS = { plugin: { id: "lamps", name: "Lamps", label: "Lamps" }, sections: [{ key: "a", label: "Bulbs", fields: [] }], values: {}, base: null,
  waiting: {}, status: [], problem: null, answering: true };
const NO_UPDATE = { check: "daily", channel: "stable", sample: false, running: null, console: "0.1.0", problem: null, checked_at: null, reached: null, why: "",
  offer: null, command: "", by_apt: false };

test("Settings: a tool's part with nothing to set, and Updates before its first look", async ({ page }) => {
  await put(page, "/api/v1/plugins/lamps/settings", LAMP_SETTINGS);
  await put(page, "/api/v1/updates", NO_UPDATE);
  const main = page.getByRole("main");
  await open(page, "/settings/tools/lamps");
  await expect(main.getByTestId("no-data")).toHaveText("Nothing to set here.Nothing to do: the tool has no settings in this part.");
  await expect(main.getByRole("table")).toHaveCount(0);
  await open(page, "/settings/updates");
  await expect(main.getByText("Not checked yet.")).toBeVisible();
  await expect(main.getByText("Press Check now to look straight away.")).toBeVisible();
});

test("an agent that never ran says on each card what will show there", async ({ page }) => {
  await open(page, "/agents/basins/filler");
  const main = page.getByRole("main");
  for (const words of ["Its first run shows here by itself.", "Nothing to do: a planned run shows here.", "A run shows here while it goes on."])
    await expect(main.getByText(words)).toBeVisible();
  await noBlankBox(page);
});

for (const theme of ["light", "dark"]) {
  test(`every empty page and card can be read (${theme})`, async ({ page }) => {
    test.setTimeout(180_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
    await page.setViewportSize({ width: 1280, height: 3000 });   // the whole page in the window, so what lies under each word is read
    const bad: Record<string, string[]> = {};
    const look = async (where: string) => {
      await expect(page.getByRole("main").getByText(/^Loading/)).toHaveCount(0);
      const found = [...await weak(page), ...await faintMarks(page)];
      if (found.length) bad[where] = found;
      await shot(page, `empty-${theme}-${where.replace(/\W+/g, "-")}`);
    };
    for (const t of manifest.tabs) {
      await open(page, `/p/basins/${t.key}`);
      await page.waitForLoadState("networkidle");
      await look(t.key);
    }
    for (const t of ["", "?tab=how", "?tab=activity"]) {
      await open(page, `/agents/basins/filler${t}`);
      await page.waitForLoadState("networkidle");
      await look(`agent${t}`);
    }
    await open(page, "/p/basins/board");
    await page.getByRole("button", { name: /^Leaks/ }).click();
    await expect(card(page)).toContainText("nothing more to show");
    await look("a tile's card");
    await bare(page);
    await put(page, "/api/v1/plugins/lamps/settings", LAMP_SETTINGS);
    await put(page, "/api/v1/updates", NO_UPDATE);
    for (const path of ["/", "/services", "/settings/tags", "/settings/naming", "/settings/updates"]) {
      await open(page, path);
      await page.waitForLoadState("networkidle");
      await look(`console ${path}`);
    }
    await page.keyboard.press("Control+k");
    await page.keyboard.type("no such page");
    await expect(card(page)).toContainText("Nothing found for");
    await look("search");
    expect(bad).toEqual({});
  });
}
