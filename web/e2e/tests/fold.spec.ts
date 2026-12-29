import { expect, test } from "@playwright/test";
import { cardLoaded, countRequests, faults, outside, ready, unreadable, withCanals, WORD } from "./canals";

// Folded rows on a tool's pop-up card (contract `fold: true`): every row closed when
// the card opens, one row with its name and what it is for; pressed (mouse or keyboard), the whole text and its Copy button
// open inside; pressed again, it closes. At a small phone's width nothing runs out of the card and nothing scrolls sideways.

withCanals();
test.use({ trace: "off" });

const ROWS = [/^Address for the water board's apps/, /^Commands for the keeper's terminal/, /^Who can open it/];

for (const width of [320, 1280]) {
  test(`folded rows open and close at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await countRequests(page);
    await ready(page, "/p/canals/one");
    await page.getByRole("button", { name: /^How to reach it$/ }).first().click();
    const card = page.getByRole("dialog").last();
    await expect(card).toBeVisible();
    await cardLoaded(page);
    // The page's own line comes first, above the card's buttons.
    const lead = card.getByText(/^The lock keeper's readings/).first();
    await expect(lead).toBeVisible();
    for (const name of ROWS) await expect(card.getByRole("button", { name })).toHaveAttribute("aria-expanded", "false");
    await expect(card.getByText(WORD + "/readings/report.csv")).toHaveCount(0);
    expect([...await faults(page), ...await outside(page), ...await unreadable(page)]).toEqual([]);

    // The keyboard opens one: its text and Copy button inside, the others stay closed.
    const address = card.getByRole("button", { name: ROWS[0] });
    await address.focus();
    await page.keyboard.press("Enter");
    await expect(address).toHaveAttribute("aria-expanded", "true");
    const opened = card.locator(`[id="${await address.getAttribute("aria-controls")}"]`);
    await expect(opened.getByText("https://canals.example.com/" + WORD + "/readings/report.csv")).toBeVisible();
    await expect(opened.getByRole("button", { name: /^Copy / })).toBeVisible();
    await expect(card.getByRole("button", { name: ROWS[1] })).toHaveAttribute("aria-expanded", "false");
    // The long command wraps inside its box: the box does not scroll sideways, and the Copy button sits beside the text.
    const box = opened.getByTestId("copy-box");
    expect(await box.evaluate((b) => [...b.querySelectorAll("code, pre")].every((c) => c.scrollWidth <= c.clientWidth + 1))).toBe(true);
    expect([...await faults(page), ...await outside(page), ...await unreadable(page)]).toEqual([]);
    await page.screenshot({ path: test.info().outputPath(`fold-open-${width}.png`) });

    // Space closes it again, and a mouse opens a row that is not a copy box.
    await page.keyboard.press("Space");
    await expect(address).toHaveAttribute("aria-expanded", "false");
    await card.getByRole("button", { name: ROWS[2] }).click();
    await expect(card.getByRole("button", { name: ROWS[2] })).toHaveAttribute("aria-expanded", "true");
  });
}
