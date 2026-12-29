import { expect, test } from "@playwright/test";
import { CARDS, DESK_CARDS, LINE, PAGES, WORD, cardLoaded, countRequests, crowded, faults, ready, unreadable, withCanals } from "./canals";
import { card } from "./kit";

// Very long names, ids and paths in every place a tool can send words, in each look, from a small phone to a computer.
// long-text.spec.ts has long ids and messages; here also names of 40 letters with nowhere to
// break, a path, and 60-letter words in buttons, statuses, tags, legends, filters, options and the word at a row's end.

const PATH = "/srv/water-board/" + "northern_canal_archive/".repeat(6) + "readings_".repeat(14) + "2026.parquet";
const TOOL = "Canals_waterways_locks_and_weirs_north_1", TAB = "OrderANewLockForTheNorthernCanalAndDams1";
const SMALL = ["Open to boats", "Lena Fischer", "Not inspected this year", "$1,234.56 a month", "since 10:05 UTC, 35 min", "Bring in a canal", "Repair plan",
  "Plan it", "Set water levels", "Set event notifications", "Wait for the keeper", "cost-centre-of-the-board", "Watertight", "Locks in use", "Inspected every year",
  "Estimated bill", "Biggest change", "Water board", "Wide enough for a", "Night limit", "How to reach it", "Boats bars", "Keeper's own notes about this lock",
  "Last opened", "Questions from the keeper", "Water used this month", "Limit set by the water board"];
const long = (i: number) => "Ab" + i + "_northern_canal_water_board_archive_of_readings_kept_2026";

withCanals({ [WORD]: PATH, [LINE]: Array.from({ length: 5 }, () => LINE).join(" ") }, {
  ...Object.fromEntries(SMALL.map((w, i) => [w, long(i)])),
  "Canals (test)": "CanalsOfTheNorthernWaterBoardAndItsLocks", "Canals and waterways": TOOL,
  "Lock keeper": "LockKeeperForEveryWeirAndBothDamsNorth12", "Order a new lock": TAB,
});

for (const [theme, width] of [["light", 320], ["dark", 320], ["light", 1280], ["dark", 1280]] as const)
  test(`long names, ids and paths wrap or are cut cleanly on every page and pop-up (${theme}, ${width} wide)`, async ({ page }) => {
    test.setTimeout(300_000);
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
    await page.setViewportSize({ width, height: 844 });
    const bad: Record<string, string[]> = {};
    const look = async (where: string) => {
      const f = [...await faults(page), ...await crowded(page), ...await unreadable(page)];
      if (f.length) bad[where] = f;
    };
    for (const path of PAGES) { await ready(page, path); await look(path); }
    const cards: [string, RegExp[]][] = width < 700 ? CARDS : DESK_CARDS.map(([path, press]) => [path, [press]]);
    await countRequests(page);
    for (const [path, press] of cards) {
      await ready(page, path);
      for (const name of press) await page.getByRole("button", { name: name.source.startsWith("^arn") ? /^\/srv\/water/ : name }).first().click();
      await expect(page.locator("[role=dialog], [role=menu]").last()).toBeVisible();
      await cardLoaded(page);
      await look(path + " " + press.map((r) => r.source).join(" "));
    }
    expect(bad).toEqual({});
  });

test("search shows each page's own name beside a tool's very long one, on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await ready(page, "/");
  await page.getByRole("button", { name: /^Search or jump to/ }).first().click();
  // Before anything is typed the box shows one page of each tool; the tool's name finds its pages, five at most.
  await card(page).getByRole("combobox").fill(TOOL);
  const results = card(page).getByRole("group", { name: /^Pages/ }).getByRole("option").filter({ hasText: TOOL });
  await expect(results.first()).toBeVisible();
  // The name is the first words of a result, the tool's the last.
  const widths = await results.evaluateAll((all) => all.map((e) => e.querySelector("span")!.getBoundingClientRect().width));
  expect(widths.length).toBeGreaterThan(4);
  expect(Math.min(...widths), "every name is in sight").toBeGreaterThan(40);
});
