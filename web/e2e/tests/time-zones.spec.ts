import { expect, test, type Page } from "@playwright/test";
import { PAGES, ready, withCanals } from "./canals";
import { card } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Every time on every page is in the viewer's own zone, in one format ("Dec 17 09:05"), with the viewer's zone name
// and UTC on hover (components/ui/time.tsx).
// Read in zones west and east of Greenwich, half- and three-quarter-hour zones, a zone whose clock changes by half an
// hour, and on the days the clocks change.

withCanals();

// The made-up tools' fixed times are in December 2026; the year shows once they are half a year away.
const NOW = "2026-12-19T12:00:00Z";

/** The console's hover title for a moment in a zone, worked out again here. */
function titleIn(zone: string, ms: number, seconds = false): string {
  const parts = (tz: string) => Object.fromEntries(new Intl.DateTimeFormat("en-US",
    { timeZone: tz, hourCycle: "h23", year: "numeric", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(ms)).map((p) => [p.type, p.value])) as Record<string, string>;
  const z = new Intl.DateTimeFormat("en-US", { timeZone: zone, timeZoneName: "short" }).formatToParts(new Date(ms))
    .find((p) => p.type === "timeZoneName")?.value || "";
  const hm = (p: Record<string, string>) => `${p.hour}:${p.minute}${seconds ? `:${p.second}` : ""}`;
  const u = parts("UTC"), utc = `${u.month} ${u.day} ${u.year} ${hm(u)} UTC`;
  if (z === "UTC") return utc;
  const l = parts(zone);
  return `${l.month} ${l.day} ${l.year} ${hm(l)} ${z} (your time) · ${utc}`;
}

/** What is wrong with the times on the page: each one worked out again here with the browser's own calendar. */
const wrong = (page: Page) => page.evaluate(() => {
  const out: string[] = [];
  const MON = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  const write = (t: number, timeZone?: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(t).map((x) => [x.type, x.value]));
    return { day: MON[+p.month - 1] + " " + p.day, year: p.year, hm: p.hour + ":" + p.minute, s: ":" + p.second };
  };
  const zoneOf = (t: number) => new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(t).find((p) => p.type === "timeZoneName")?.value || "";
  const times = [...document.querySelectorAll("time")].filter((e) => e.checkVisibility());
  for (const e of times) {
    const iso = e.getAttribute("datetime") || "", text = e.textContent || "", hover = e.getAttribute("title") || "";
    if (/^\d{4}-\d\d-\d\d$/.test(iso)) {
      if (text.split(" ")[1] !== String(+iso.slice(8))) out.push("a day that moved: " + iso + " reads " + text);
      continue;
    }
    const here = write(Date.parse(iso)), there = write(Date.parse(iso), "UTC"), zone = zoneOf(Date.parse(iso));
    if (![here.day + " " + here.hm, here.hm, here.hm + here.s, here.day].includes(text) && !/^(just now|\d+[mhd] ago|in \d+[mhd])$/.test(text)) out.push("not the viewer's time: " + iso + " reads " + text);
    if (zone !== "UTC") {
      if (!hover.includes(zone)) out.push("hover does not say its zone: " + text + " has \"" + hover + "\"");
      if (!hover.includes(here.day + " " + here.year + " " + here.hm)) out.push("hover does not say the viewer's time: " + text + " has \"" + hover + "\"");
    }
    if (!hover.includes(there.day + " " + there.year + " " + there.hm) || !hover.endsWith(" UTC")) out.push("no UTC on hover: " + text + " has \"" + hover + "\"");
  }
  const words = (document.querySelector("[role=dialog]") || document.querySelector("main"))!.textContent || "";
  for (const m of words.match(/\d{4}-\d\d-\d\dT[\d:]+\S*|\d{1,2}:\d\d\s?[AP]M|Invalid Date/g) || []) out.push("another format: " + m);
  return { out, count: times.length };
});

for (const zone of [
  { id: "America/New_York", switched: "Dec 14 16:10", checked: "Dec 14 22:00", log: "22:00:00", switchedAt: "2026-12-14T21:10:00Z", checkedAt: "2026-12-15T03:00:00Z" },
  { id: "Asia/Kolkata", switched: "Dec 15 02:40", checked: "Dec 15 08:30", log: "08:30:00", switchedAt: "2026-12-14T21:10:00Z", checkedAt: "2026-12-15T03:00:00Z" },
  { id: "Asia/Kathmandu", switched: "Dec 15 02:55", checked: "Dec 15 08:45", log: "08:45:00", switchedAt: "2026-12-14T21:10:00Z", checkedAt: "2026-12-15T03:00:00Z" },
  { id: "Australia/Lord_Howe", switched: "Dec 15 08:10", checked: "Dec 15 14:00", log: "14:00:00", switchedAt: "2026-12-14T21:10:00Z", checkedAt: "2026-12-15T03:00:00Z" },
  { id: "Pacific/Chatham", switched: "Dec 15 10:55", checked: "Dec 15 16:45", log: "16:45:00", switchedAt: "2026-12-14T21:10:00Z", checkedAt: "2026-12-15T03:00:00Z" },
  { id: "America/St_Johns", switched: "Dec 14 17:40", checked: "Dec 14 23:30", log: "23:30:00", switchedAt: "2026-12-14T21:10:00Z", checkedAt: "2026-12-15T03:00:00Z" },
]) {
  test.describe(zone.id, () => {
    // A 12-hour locale: the format is the console's, not the browser's.
    test.use({ timezoneId: zone.id, locale: "en-US" });

    test("every page shows times in the viewer's zone, one format, its zone and UTC on hover", async ({ page }) => {
      test.setTimeout(120_000);
      await page.clock.setFixedTime(NOW);
      const bad: Record<string, string[]> = {}, seen: Record<string, number> = {};
      for (const path of PAGES) {
        await ready(page, path);
        const { out, count } = await wrong(page);
        if (out.length) bad[path] = out;
        seen[path] = count;
      }
      expect(bad).toEqual({});
      for (const path of ["/", "/services", "/agents/lamps/lamp-check", "/p/lamps/lamps-overview", "/p/lamps/energy", "/p/canals/one"]) {
        expect(seen[path], path).toBeGreaterThan(0);
      }
    });

    test("an event, a check and a run's log are in the viewer's zone; a chart's days stay put", async ({ page }) => {
      await page.clock.setFixedTime(NOW);
      await ready(page, "/p/lamps/lamps-overview");
      const main = page.getByRole("main");
      const switched = main.getByRole("listitem").filter({ hasText: "Hall lamp switched off" }).locator("time");
      await expect(switched).toHaveText(zone.switched);
      await expect(switched).toHaveAttribute("title", titleIn(zone.id, Date.parse(zone.switchedAt)));
      const checked = main.getByRole("listitem").filter({ hasText: "Bulbs answer" }).locator("time");
      await expect(checked).toHaveText(zone.checked);
      await expect(checked).toHaveAttribute("title", titleIn(zone.id, Date.parse(zone.checkedAt)));
      // Days with no hour: December 1 to 14, never November 30.
      await expect(main.getByLabel("Power used", { exact: true }).locator("time")).toHaveText(["Dec 1", "Dec 14"]);

      await ready(page, "/agents/lamps/lamp-check");
      await page.getByRole("tab", { name: "Activity" }).or(page.getByRole("link", { name: "Activity" })).or(page.getByRole("button", { name: "Activity" })).first().click();
      await page.getByRole("button", { name: "Peek at Nightly check" }).click();
      const line = card(page).getByRole("listitem").first().locator("time");
      await expect(line).toHaveText(zone.log);
      await expect(line).toHaveAttribute("title", titleIn(zone.id, Date.parse(zone.checkedAt), true));
      expect((await wrong(page)).out).toEqual([]);
    });

    test("charts over time and Home's last 24 hours keep to the viewer's clock", async ({ page }) => {
      await ready(page, "/p/lamps/energy");
      await page.getByRole("button", { name: "Charts over time ›" }).click();
      const view = card(page).getByTestId("charts-view");
      await expect(view.getByTestId("metric-chart")).toHaveCount(8);
      await expect(view.getByTestId("charts-event").first().locator("time")).toBeVisible();
      expect((await wrong(page)).out).toEqual([]);
      const tickTitle = await view.getByTestId("metric-tick").first().locator("title").textContent();
      expect(tickTitle).toMatch(/UTC$/);
      if (zone.id !== "UTC") expect(tickTitle).toMatch(/ \(your time\) · [A-Z][a-z]{2} \d+ \d{4} \d\d:\d\d UTC$/);
      const svg = view.getByTestId("metric-svg").first();
      const box = (await svg.boundingBox())!;
      await svg.hover({ position: { x: box.width / 2, y: box.height / 2 } });
      await expect(view.getByTestId("metric-cursor-utc").first()).toHaveText(/ UTC$/);
      await expect(view).toContainText(/Times in your time zone \(/);

      await ready(page, "/");
      const day = page.getByRole("group", { name: /last 24 hours/i });
      // Whole hours on the viewer's clock, also where the zone is half or three quarters of an hour off, and where
      // the clocks change by half an hour.
      const marks = await day.locator("[aria-hidden] time").allTextContents();
      expect(marks.length).toBeGreaterThan(2);
      for (const m of marks) expect(["00:00", "06:00", "12:00", "18:00"]).toContain(m);
      const span = day.getByTestId("tl-span").first();
      await expect(span).toHaveAttribute("title", /UTC to .+ UTC$/);
      await span.focus();
      await page.keyboard.press("Enter");
      await expect(day.getByRole("status").locator("time")).toHaveCount(2);
      expect((await wrong(page)).out).toEqual([]);
    });

    test("a tablet's big clock says its zone", async ({ page }) => {
      await page.clock.setFixedTime(NOW);
      await page.goto("/app/p/canals/queue?display=1");
      await expect(page.getByTestId("display-page")).toBeVisible();
      const clock = page.getByTestId("display-clock");
      const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone.id, hourCycle: "h23", hour: "2-digit", minute: "2-digit" })
        .formatToParts(new Date(NOW)).map((x) => [x.type, x.value]));
      await expect(clock.locator(".display-time")).toHaveText(`${p.hour}:${p.minute}`);
      const z = new Intl.DateTimeFormat("en-US", { timeZone: zone.id, timeZoneName: "short" }).formatToParts(new Date(NOW))
        .find((x) => x.type === "timeZoneName")?.value || "";
      await expect(clock).toContainText(z);
    });
  });
}

/** A stand-in page with times on a day the clocks change, for the zone the test runs in. */
async function openClockChange(page: Page, when: string, events: { at: string; what: string }[], span: [string, string]) {
  await page.route((u) => u.pathname === "/api/v1/plugins/lamps/pages/overview", (r) => r.fulfill({ json: {
    contract: "v1", kind: "summary", title: "Clock change",
    timeline: { title: "Last 24 hours", lanes: [{ key: "a", label: "Hall", spans: [{ from: span[0], to: span[1], what: "Busy" }] }] },
    activity: events.map((e, i) => ({ ...e, tone: i ? "ok" : "attention" })),
    charts: [{ key: "days", title: "Days", series: [{ label: "S", points: [["2026-03-07", 1], ["2026-03-08", 2], ["2026-03-09", 3]] }] }],
  } }));
  await page.clock.setFixedTime(when);
  await ready(page, "/p/lamps/lamps-overview");
}

const hourMarks = (page: Page) => page.getByRole("group", { name: /last 24 hours/i }).locator("[aria-hidden] time").allTextContents();

test.describe("America/New_York on the days the clocks change", () => {
  test.use({ timezoneId: "America/New_York", locale: "en-US" });

  test("the skipped hour reads 01:30 then 03:30, and the timeline stays on whole hours", async ({ page }) => {
    await openClockChange(page, "2026-03-08T12:00:00Z", [
      { at: "2026-03-08T06:30:00Z", what: "Before the spring change" },
      { at: "2026-03-08T07:30:00Z", what: "After the spring change" },
    ], ["2026-03-08T06:30:00Z", "2026-03-08T07:30:00Z"]);
    const main = page.getByRole("main");
    const before = main.getByRole("listitem").filter({ hasText: "Before the spring change" }).locator("time");
    const after = main.getByRole("listitem").filter({ hasText: "After the spring change" }).locator("time");
    await expect(before).toHaveText("Mar 8 01:30");
    await expect(before).toHaveAttribute("title", "Mar 8 2026 01:30 EST (your time) · Mar 8 2026 06:30 UTC");
    await expect(after).toHaveText("Mar 8 03:30");
    await expect(after).toHaveAttribute("title", "Mar 8 2026 03:30 EDT (your time) · Mar 8 2026 07:30 UTC");
    const marks = await hourMarks(page);
    expect(marks.length).toBeGreaterThan(2);
    for (const m of marks) expect(["00:00", "06:00", "12:00", "18:00"]).toContain(m);
    expect((await wrong(page)).out).toEqual([]);
  });

  test("the repeated hour reads 01:30 twice, each with its own zone and UTC", async ({ page }) => {
    await openClockChange(page, "2026-11-01T12:00:00Z", [
      { at: "2026-11-01T05:30:00Z", what: "First half past one" },
      { at: "2026-11-01T06:30:00Z", what: "Second half past one" },
    ], ["2026-11-01T05:30:00Z", "2026-11-01T06:30:00Z"]);
    const main = page.getByRole("main");
    const first = main.getByRole("listitem").filter({ hasText: "First half past one" }).locator("time");
    const second = main.getByRole("listitem").filter({ hasText: "Second half past one" }).locator("time");
    await expect(first).toHaveText("Nov 1 01:30");
    await expect(second).toHaveText("Nov 1 01:30");
    await expect(first).toHaveAttribute("title", "Nov 1 2026 01:30 EDT (your time) · Nov 1 2026 05:30 UTC");
    await expect(second).toHaveAttribute("title", "Nov 1 2026 01:30 EST (your time) · Nov 1 2026 06:30 UTC");
    expect((await wrong(page)).out).toEqual([]);
  });
});

test.describe("Australia/Lord_Howe on the day the clocks change by half an hour", () => {
  test.use({ timezoneId: "Australia/Lord_Howe", locale: "en-US" });

  test("the half-hour change reads right and the timeline stays on whole hours", async ({ page }) => {
    await openClockChange(page, "2026-10-04T12:00:00Z", [
      { at: "2026-10-03T15:00:00Z", what: "Before the change" },
      { at: "2026-10-03T15:30:00Z", what: "After the change" },
    ], ["2026-10-03T15:00:00Z", "2026-10-03T15:45:00Z"]);
    const main = page.getByRole("main");
    const before = main.getByRole("listitem").filter({ hasText: "Before the change" }).locator("time");
    const after = main.getByRole("listitem").filter({ hasText: "After the change" }).locator("time");
    await expect(before).toHaveText("Oct 4 01:30");
    await expect(before).toHaveAttribute("title", "Oct 4 2026 01:30 GMT+10:30 (your time) · Oct 3 2026 15:00 UTC");
    await expect(after).toHaveText("Oct 4 02:30");
    await expect(after).toHaveAttribute("title", "Oct 4 2026 02:30 GMT+11 (your time) · Oct 3 2026 15:30 UTC");
    const marks = await hourMarks(page);
    expect(marks.length).toBeGreaterThan(2);
    for (const m of marks) expect(["00:00", "06:00", "12:00", "18:00"]).toContain(m);
    expect((await wrong(page)).out).toEqual([]);
  });
});

test.describe("a relative time", () => {
  test.use({ timezoneId: "America/New_York", locale: "en-US" });

  test("moves on while the page stays open, and its hover says its zone and UTC", async ({ page }) => {
    await page.clock.install();
    const at = Math.floor(Date.now() / 1000) - 2 * 3600 - 60;
    await page.route("**/api/v1/updates", async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...(await answer.json()), checked_at: at } });
    });
    await page.goto("/app/settings/updates");
    const checked = page.getByRole("main").locator("time").filter({ hasText: "ago" });
    await expect(checked).toHaveText("2h ago");
    await expect(checked).toHaveAttribute("title", titleIn("America/New_York", at * 1000));
    await page.clock.fastForward("01:00:00");
    await expect(checked).toHaveText("3h ago");
  });
});
