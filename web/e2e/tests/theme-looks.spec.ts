import { expect, test, type Page } from "@playwright/test";
import { card, DARK_LOOKS, LOOKS } from "./kit";
import { ready } from "./canals";

// The nine looks on the real pages: each look puts its own colours on Home, a table, a
// form, the charts and Settings > Appearance, with nothing left in another look's colours. Pictures go to E2E_SHOTS when it is
// set (look checks), never to Git. The inks two by two: web/src/styles/words.test.ts; every page's words: a11y-pages and contrast.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true, animations: "disabled" }); };
const GROUND: Record<string, string> = { light: "rgb(246, 245, 242)", cool: "rgb(244, 246, 249)", tide: "rgb(244, 248, 247)",
  slate: "rgb(46, 52, 64)", dark: "rgb(11, 12, 15)", dim: "rgb(34, 38, 45)",
  midnight: "rgb(11, 16, 32)", "contrast-dark": "rgb(0, 0, 0)", "color-safe": "rgb(244, 246, 249)" };
const seen = (page: Page) => page.evaluate(() => {
  const css = (e: Element | null, p: string) => (e ? getComputedStyle(e).getPropertyValue(p) : "");
  return { page: css(document.body, "background-color"), words: css(document.querySelector("main h1"), "color"),
    menu: css(document.querySelector("aside"), "background-color"), scheme: css(document.documentElement, "color-scheme"),
    logo: [...document.querySelectorAll("img.brand-dark")].some((e) => (e as HTMLElement).checkVisibility()) };
});

for (const [at, look] of LOOKS.entries()) {
  test(`the look ${look} is on Home, a table, a form, the charts and Appearance`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript((v) => localStorage.setItem("edw-theme", v), look);
    const dark = (DARK_LOOKS as readonly string[]).includes(look);
    const tag = String(at + 1) + "-" + look;
    for (const [path, name] of [["/", "home"], ["/p/lamps/lamps", "table"], ["/p/lamps/energy", "charts"], ["/settings/appearance", "appearance"]]) {
      await ready(page, path);
      await expect(page.locator("html")).toHaveAttribute("data-theme", look);
      const s = await seen(page);
      expect(s.page, path).toBe(GROUND[look]);
      expect(s.scheme, path).toBe(dark ? "dark" : "light");
      expect(s.words, path).not.toBe(s.page);
      if (await page.locator("img.brand-dark").count()) expect(s.logo, path + ": the dark logo on a dark look only").toBe(dark);
      await shot(page, tag + "-" + name);
    }
    await ready(page, "/p/lamps/lamps");
    await page.getByRole("button", { name: /^New lamp$/ }).first().click();
    await expect(card(page)).toBeVisible();
    await page.waitForLoadState("networkidle");
    await shot(page, tag + "-form");
    await page.keyboard.press("Escape");
    await ready(page, "/p/lamps/energy");
    await page.getByRole("button", { name: /^Charts over time/ }).first().click();
    await expect(card(page).getByTestId("metric-svg").first()).toBeVisible();
    await shot(page, tag + "-charts-over-time");
  });
}

test("a buyer's theme file with the old colours alone colours the main buttons, bars and dots too", async ({ page }) => {
  await page.route("**/app/theme.css", (r) => r.fulfill({ contentType: "text/css", body: ":root:root { --accent: 120 20 90; --ok: 10 90 60; }" }));
  await ready(page, "/p/lamps/lamps");
  const ink = (name: string) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  expect(await ink("--accent-solid")).toBe("120 20 90");
  expect(await ink("--ok-solid")).toBe("10 90 60");
  expect(await ink("--warn-solid")).toBe("202 112 5");
});
