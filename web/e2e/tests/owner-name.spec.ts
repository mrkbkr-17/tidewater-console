import { expect, test } from "@playwright/test";
import { card } from "./kit";

// A label whose value comes from another field: on a phone the name is whole, with "from Owner" under it, and a
// long name wraps; on a computer both stay on one line. The form is a stand-in with made-up people. Pictures go to E2E_SHOTS when it is set.

const NAMES = { short: "Sam Rivers", long: "Alexandrina Montgomery-Featherstonehaugh of the night team", unbroken: "alexandrina.montgomery.featherstonehaugh" };
const form = (owner: string) => ({ contract: "v1", kind: "form", title: "New lamp", submit: { label: "Continue", plan: { action: "create" } }, fields: [
  { key: "owner", label: "Owner", kind: "text", group: "Basics", more: false, default: owner },
  { key: "labels", label: "Labels", kind: "list", pairs: true, group: "Labels", more: false, default: "", add_label: "Add label", key_label: "Label", value_label: "Value",
    rows: [{ key: "Owner", value: "", locked: true, from: "owner" }, { key: "Keep for days", value: "" }] }] });

for (const width of [320, 390, 1280]) {
  for (const [what, name] of Object.entries(NAMES)) {
    test(`the owner's name in a form's labels, ${what} (${width})`, async ({ page }) => {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await page.route(/\/api\/v1\/plugins\/lamps\/forms\//, (r) => r.fulfill({ json: form(name) }));
      await page.goto("/app/p/lamps/lamps");
      await page.getByRole("button", { name: "New lamp" }).click();
      const row = card(page).locator('[data-row="Owner"]');
      const input = row.getByRole("textbox", { name: "Value 1 (Owner), set by the Owner field" });
      const drawn = row.getByTestId("from-value");
      const from = row.getByText("from Owner", { exact: true });
      await from.scrollIntoViewIfNeeded();
      await expect(input).toHaveValue(name);
      await expect(from).toBeVisible();
      if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/owner-${what}-${width}.png` });
      const at = (await from.boundingBox())!;
      const box = (await input.boundingBox())!;
      if (width < 640) {
        await expect(drawn).toHaveText(name);
        const seen = (await drawn.boundingBox())!;
        // Nothing of the name runs out of its box, and the small words start under it.
        expect(await drawn.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
        expect(seen.x).toBeGreaterThanOrEqual(box.x);
        expect(seen.x + seen.width).toBeLessThanOrEqual(box.x + box.width);
        expect(at.y).toBeGreaterThanOrEqual(seen.y + seen.height - 1);
        expect(at.y + at.height).toBeLessThanOrEqual(box.y + box.height);
        if (what !== "short") expect(seen.height).toBeGreaterThan(30);   // more than one line
        // The keyboard's ring is on the box that is drawn.
        await input.focus();
        await expect(drawn.locator("..")).not.toHaveCSS("box-shadow", "none");
      } else {
        await expect(drawn).toBeHidden();
        await expect(input).toHaveCSS("opacity", "1");
        await expect(input).toHaveCSS("padding-right", "96px");
        expect(box.height).toBeLessThanOrEqual(44);
        expect(Math.abs(at.y + at.height / 2 - (box.y + box.height / 2))).toBeLessThan(2);
        expect(Math.abs(box.x + box.width - 12 - (at.x + at.width))).toBeLessThan(2);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    });
  }
}
