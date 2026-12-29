import { expect, test } from "@playwright/test";
import { check } from "./a11y";
import { open, TECHNICAL } from "./kit";

// Update available (made-up sets in sample mode): the row in Home's Needs you, Settings > Updates, the channel and the check.
const shots = process.env.E2E_SHOTS || "";   // look checks, never Git

test("Home's Needs you says a security update is ready and opens Settings > Updates", async ({ page }) => {
  await open(page);
  const row = page.getByRole("list", { name: "Needs you" }).getByRole("listitem").filter({ hasText: "A security update for Tidewater is ready" });
  await expect(row).toContainText("Version 2026.12.3 fixes a security problem.");
  await row.getByRole("link", { name: "See the update" }).click();
  await expect(page.getByRole("heading", { name: "Tidewater 2026.12.3 is available" })).toBeVisible();
  await expect(page.getByText("Security fix", { exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(TECHNICAL);
  if (shots) await page.screenshot({ path: `${shots}/updates.png`, fullPage: true });
});

test("the channel and the check are saved, on a phone too", async ({ page }) => {
  await open(page, "/settings/updates");   // the side menu open() waits for is a bottom bar on a phone
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("radio", { name: /^Edge/ }).click();
  await expect(page.getByRole("heading", { name: "Tidewater 2026.12.4 is available" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  if (shots) await page.screenshot({ path: `${shots}/updates-phone.png`, fullPage: true });
  await page.getByRole("radio", { name: /^Off/ }).click();
  await expect(page.getByText("The update check is off.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("The update check is off.")).toBeVisible();
  await page.getByRole("radio", { name: /^Once a day/ }).click();
  await page.getByRole("radio", { name: /^Stable/ }).click();
  await expect(page.getByRole("heading", { name: "Tidewater 2026.12.3 is available" })).toBeVisible();
});

// Where apt installed Tidewater: the page reads the computer's own package list and
// makes no check. The sample console is not such an install, so its answer is made up here, state by state.
const LINE = "sudo apt update && sudo apt install --only-upgrade 'tidewater*'";
const NOON = Date.parse("2026-12-23T12:00:00Z");
const at = (iso: string) => Date.parse(iso) / 1000;
const part = (name: string, installed: string, candidate: string | null, newer = false) => ({ package: name, name, installed, candidate, newer });
const parts = (console: string | null, s3: string | null, newer = false) =>
  [part("Tidewater console", "0.3.0", console, newer), part("Tidewater for Amazon S3", "0.8.0", s3, newer)];
const APT = { refreshed_at: at("2026-12-23T06:25:00Z"), days: 0, channel: "stable", source: "apt.example.test", command: LINE };
const STATES = {
  "up-to-date": { ...APT, state: "current", parts: parts("0.3.0", "0.8.0") },
  "update-ready": { ...APT, state: "newer", parts: parts("0.3.1", "0.8.1", true) },
  "list-is-old": { ...APT, state: "stale", refreshed_at: at("2026-12-14T06:25:00Z"), days: 9, parts: parts(null, null) },
  "never-looked": { ...APT, state: "never", refreshed_at: null, days: null, parts: parts(null, null) },
} as const;
const HEADLINE = { "up-to-date": "Everything is up to date.", "update-ready": "Newer versions of 2 parts are out.",
  "list-is-old": "There may be something newer.", "never-looked": "Tidewater cannot tell on this computer." } as const;

/** The console answers as one installed by apt would; every other call for updates is counted. */
async function onApt(page: import("@playwright/test").Page, state: keyof typeof STATES, theme = "light", channel: string | null = "stable") {
  const asked: string[] = [];
  await page.clock.setFixedTime(NOON);
  await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
  await page.route("**/api/v1/updates", (route) => route.fulfill({ json: { check: "daily", channel: "stable", sample: false, running: null, console: "0.3.0",
    problem: null, checked_at: null, reached: null, why: "", offer: null, command: LINE, by_apt: true, apt: { ...STATES[state], channel } } }));
  await page.route(/\/api\/v1\/(updates\/|settings\/updates)/, (route) => { asked.push(route.request().url()); return route.abort(); });
  return asked;
}

for (const state of Object.keys(STATES) as (keyof typeof STATES)[]) {
  test("an apt install, " + state + ": the page as the mockup draws it, with no check and nothing to choose", async ({ page }) => {
    const asked = await onApt(page, state);
    await open(page, "/settings/updates");
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { name: HEADLINE[state] })).toBeVisible();
    await expect(main.getByText("What is installed on this computer, and whether something newer is out.")).toBeVisible();
    await expect(main.getByRole("table", { name: "Parts" }).getByRole("row")).toHaveCount(3);
    await expect(main.getByRole("heading", { name: "How Tidewater knows" })).toBeVisible();
    await expect(main.getByText("This computer gets Tidewater from apt.example.test")).toBeVisible();
    await expect(main.getByRole("button", { name: /Check now|Update…/ })).toHaveCount(0);
    await expect(main.getByRole("radio")).toHaveCount(0);
    await expect(main.getByText(/Channel|Look for updates|What's new|did not finish|GitHub/)).toHaveCount(0);
    await expect(main.getByRole("heading", { name: "Stable or Edge" })).toBeVisible();
    await expect(main.getByText(/tidewater-console channel/)).toHaveCount(0);   // no line until a tile is picked
    if (state === "up-to-date") {
      await expect(main.getByTestId("copy-box")).toHaveCount(0);
      await expect(main.getByText("This computer last looked for new versions today at 06:25.")).toBeVisible();
    } else {
      await expect(main.getByRole("heading", { name: state === "update-ready" ? "How to update" : "Look now, and update" })).toBeVisible();
      await expect(main.getByTestId("copy-box")).toHaveCount(1);
      await expect(main.getByTestId("copy-box")).toContainText(LINE);
    }
    await expect(main).not.toContainText(TECHNICAL);
    expect(await check(page)).toEqual([]);
    if (shots) await page.screenshot({ path: shots + "/updates-apt-" + state + ".png", fullPage: true });
    expect(asked).toEqual([]);
  });
}

test("an apt install: the update line is copied by keyboard, and Home says a newer version is out", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await onApt(page, "update-ready");
  await open(page);
  await page.getByRole("region", { name: "Now" }).getByRole("link", { name: /A newer version of Tidewater is out/ }).click();
  await expect(page.getByRole("heading", { name: "How to update" })).toBeVisible();
  const copy = page.getByRole("main").getByRole("button", { name: "Copy the update line" });
  await copy.focus();
  await page.keyboard.press("Enter");
  await expect(copy).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(LINE);
});

for (const theme of ["light", "dark"]) {
  test("an apt install on a narrow phone (" + theme + "): nothing runs off the side, and every word can be read", async ({ page }) => {
    await onApt(page, "update-ready", theme);
    await open(page, "/settings/updates");   // the side menu open() waits for is a bottom bar on a phone
    await page.setViewportSize({ width: 320, height: 720 });
    await expect(page.getByRole("heading", { name: "How to update" })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expect(page.getByRole("main").getByRole("table", { name: "Parts" })).toContainText("Tidewater for Amazon S3");
    expect(await check(page)).toEqual([]);
    if (shots) await page.screenshot({ path: shots + "/updates-apt-phone-" + theme + ".png", fullPage: true });
  });
}

// Stable or Edge: the card shows which one the computer follows and how to switch. The
// page switches nothing: every call but the reading of the page is counted, and there is none.
/** A picture for a look check: from the top of the page, with nothing still fading. */
async function shot(page: import("@playwright/test").Page, name: string) {
  if (!shots) return;
  await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); document.querySelectorAll("*").forEach((el) => { if (el.scrollTop) el.scrollTop = 0; }); });
  await page.mouse.move(0, 0);
  await page.screenshot({ path: shots + "/" + name + ".png", fullPage: true, animations: "disabled" });
}
const SWITCH = { edge: "sudo tidewater-console channel edge", stable: "sudo tidewater-console channel stable" };

test("an apt install, Stable or Edge: picking Edge by keyboard only shows how to switch, and the line is copied", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const asked = await onApt(page, "update-ready");
  await open(page, "/settings/updates");
  const main = page.getByRole("main");
  await expect(main.getByText("This computer gets Stable versions now. Picking a tile only shows you how to switch. Nothing changes until you run the line yourself.")).toBeVisible();
  const stable = main.getByRole("button", { name: /^Stable/ });
  const edge = main.getByRole("button", { name: /^Edge/ });
  await expect(stable).toHaveAttribute("aria-pressed", "true");
  await shot(page, "channel-on-stable");
  await edge.focus();
  await page.keyboard.press("Enter");
  await expect(edge).toHaveAttribute("aria-pressed", "true");
  const how = main.getByRole("region", { name: "How to switch to Edge" });
  await expect(how.getByText("What Edge means:")).toBeVisible();
  await expect(how.getByTestId("copy-box")).toContainText(SWITCH.edge);
  await expect(how.getByText(/the update line above brings the Edge versions/)).toBeVisible();
  await expect(how.getByText(/You keep the version you have until Stable catches up with it\./)).toBeVisible();
  expect(await check(page)).toEqual([]);
  await expect(main).not.toContainText(TECHNICAL);
  await shot(page, "channel-how-to-edge");
  const copy = how.getByRole("button", { name: "Copy the line that switches to Edge" });
  await copy.focus();
  await page.keyboard.press("Enter");
  await expect(copy).toHaveText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(SWITCH.edge);
  await stable.click();
  await expect(main.getByRole("region", { name: /How to switch/ })).toHaveCount(0);
  expect(asked).toEqual([]);
});

test("an apt install that follows Edge: the card says Edge, and picking Stable shows the line back", async ({ page }) => {
  const asked = await onApt(page, "up-to-date", "light", "edge");
  await open(page, "/settings/updates");
  const main = page.getByRole("main");
  await expect(main.getByText(/This computer gets Edge versions now\./)).toBeVisible();
  await expect(main.getByRole("button", { name: /^Edge/ })).toHaveAttribute("aria-pressed", "true");
  await main.getByRole("button", { name: /^Stable/ }).click();
  const how = main.getByRole("region", { name: "How to switch to Stable" });
  await expect(how.getByTestId("copy-box")).toContainText(SWITCH.stable);
  await expect(how.getByText(/You keep the version you have until Stable catches up with it\./)).toBeVisible();
  expect(await check(page)).toEqual([]);
  await shot(page, "channel-how-to-stable");
  expect(asked).toEqual([]);
});

test("an apt install whose channel cannot be read: the card says so, with no tile and no line", async ({ page }) => {
  await onApt(page, "update-ready", "light", null);
  await open(page, "/settings/updates");
  const main = page.getByRole("main");
  await expect(main.getByText(/Tidewater could not read which one this computer follows, so it shows no line to switch\./)).toBeVisible();
  await expect(main.getByRole("button", { name: /^(Stable|Edge)/ })).toHaveCount(0);
  await expect(main.getByText(/tidewater-console channel/)).toHaveCount(0);
  expect(await check(page)).toEqual([]);
  await shot(page, "channel-not-read");
});

for (const theme of ["light", "dark"]) {
  test("Stable or Edge on a narrow phone (" + theme + "): the tiles stack, the line scrolls in its box, nothing runs off the side", async ({ page }) => {
    await onApt(page, "update-ready", theme);
    await open(page, "/settings/updates");
    await page.setViewportSize({ width: 320, height: 720 });
    const main = page.getByRole("main");
    await main.getByRole("button", { name: /^Edge/ }).click();
    await expect(main.getByRole("region", { name: "How to switch to Edge" }).getByTestId("copy-box")).toContainText(SWITCH.edge);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const a = await main.getByRole("button", { name: /^Stable/ }).boundingBox();
    const b = await main.getByRole("button", { name: /^Edge/ }).boundingBox();
    expect(b!.y).toBeGreaterThan(a!.y + a!.height - 1);
    expect(await check(page)).toEqual([]);
    await shot(page, "channel-phone-" + theme);
  });
}
