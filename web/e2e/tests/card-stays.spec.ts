import { expect, test, type Page } from "@playwright/test";
import { card } from "./kit";

// A refused form leaves its pop-up card where it is: the title, Close and the buttons stay in the card, and only
// the part between them scrolls. The form is a stand-in with made-up fields: at its foot, label rows that cannot be removed or a row
// of buttons, both with words or controls kept out of sight. Pictures go to E2E_SHOTS when it is set.

const text = (n: number) => ({ key: "extra" + n, label: "Extra " + n, kind: "text", group: "Basics", more: false, help: "Made-up help for this box." });
const ROWS = { key: "labels", label: "Labels", kind: "list", pairs: true, group: "Labels", more: false, default: "", add_label: "Add label", key_label: "Label", value_label: "Value",
  rows: [{ key: "Owner", value: "Sam", locked: true }, { key: "Data sensitivity", value: "", locked: true, choices: ["open", "private"] }] };
const PICK = { key: "level", label: "Level", kind: "choice", group: "Level", more: false, default: "read", choices: [{ value: "read", label: "Read" }, { value: "write", label: "Read and write" }] };
const form = (last: object) => ({ contract: "v1", kind: "form", title: "New lamp", fields: [...Array.from({ length: 14 }, (_, n) => text(n + 1)), last],
  submit: { label: "Continue", plan: { action: "create" } } });

/** Wholly in sight. Safari's engine cuts a box to its own dots and calls a whole button 0.9998 of itself. */
const WHOLE = 0.999;

/** How far the card itself was scrolled (never), and whether anything in it could make it scroll. */
const moved = (page: Page) => card(page).evaluate((el) => ({ up: el.scrollTop, room: el.scrollHeight - el.clientHeight }));

for (const width of [1280, 390]) {
  for (const [what, last] of [["label rows", ROWS], ["a row of buttons", PICK]] as const) {
    test(`a refused form with ${what} at its foot leaves the card in place (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await page.route(/\/api\/v1\/plugins\/lamps\/forms\//, (r) => r.fulfill({ json: form(last) }));
      await page.route(/plugins\/lamps\/plan$/, (r) => r.fulfill({ status: 422, json: { error: "Correct it and try again.", fields: { [last.key]: "Please fill this in." } } }));
      await page.goto("/app/p/lamps/lamps");
      await page.getByRole("button", { name: "New lamp" }).click();
      const c = card(page);
      await expect(c.getByRole("form", { name: "New lamp" })).toBeVisible();
      await c.getByRole("button", { name: "Continue" }).click();
      const reason = c.locator(`#pf-${last.key}-err`);
      await expect(reason).toBeInViewport({ ratio: WHOLE });
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/card-${last.key}-${width}.png` });
      expect(await moved(page)).toEqual({ up: 0, room: 0 });
      await expect(c.getByRole("heading", { name: "New lamp" }).first()).toBeInViewport({ ratio: WHOLE });
      await expect(c.getByRole("button", { name: "Close" })).toBeInViewport({ ratio: WHOLE });
      await expect(c.getByRole("button", { name: "Continue" })).toBeInViewport({ ratio: WHOLE });
      // Nothing empty under the buttons: the card's foot is the footer's foot.
      expect(await c.evaluate((el) => Math.abs(el.getBoundingClientRect().bottom - el.lastElementChild!.getBoundingClientRect().bottom))).toBeLessThan(3);
      await c.getByRole("button", { name: "Close" }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    });
  }
}
