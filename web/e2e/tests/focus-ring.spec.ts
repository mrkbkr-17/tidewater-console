import { expect, test } from "@playwright/test";
import { CARDS, DESK_CARDS, PAGES, cardLoaded, countRequests, ready, withCanals } from "./canals";
import { dimFocus, tabFocus } from "./contrast";

// The keyboard's focus mark, on every page and pop-up: strong enough and whole, never cut off by a box that scrolls or clips, the
// window's edge or a bar. This file runs in Chromium, in Firefox and in Safari's engine (WebKit;
// playwright.config.ts): Tab is pressed for real from control to control, since each engine shows the mark and brings a control into
// sight in its own way. In Chromium every control is also focused by code on a phone's
// width (dimFocus), and contrast.spec.ts does that at a computer's width in every look and contrast setting.

// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });
withCanals();

for (const [size, width] of [["a phone", 390], ["a computer", 1280]] as const)
  for (const theme of ["light", "dark"])
    test(`every focus mark is whole on ${size} (${theme})`, async ({ page, browserName }) => {
      test.setTimeout(300_000);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.addInitScript((v) => localStorage.setItem("edw-theme", v), theme);
      await page.setViewportSize({ width, height: 844 });
      const bad: Record<string, string[]> = {};
      const look = async (where: string) => {
        const f = await tabFocus(page);
        if (browserName === "chromium" && width < 768) f.push(...await dimFocus(page));
        if (f.length) bad[where] = [...new Set(f)];
      };
      for (const path of PAGES) { await ready(page, path); await look(path); }
      await countRequests(page);
      const cards: [string, RegExp[]][] = width < 768 ? CARDS : DESK_CARDS.map(([path, press]) => [path, [press]]);
      for (const [path, presses] of cards) {
        await ready(page, path);
        // The menu is behind More on a phone: what is only in the menu is checked at a computer's width.
        const first = page.getByRole("button", { name: presses[0] }).first();
        if (!(await first.isVisible())) continue;
        for (const press of presses) await page.getByRole("button", { name: press }).first().click();
        await expect(page.locator("[role=dialog], [role=menu]").last()).toBeVisible();
        await cardLoaded(page);
        await look(path + " " + presses.map(String).join(" "));
      }
      expect(bad).toEqual({});
    });
