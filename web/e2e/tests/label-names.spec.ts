import { expect, test } from "@playwright/test";
import { card } from "./kit";

// The labels of a form: on a phone each label's own name and its value stand whole, on more lines if they are
// long; on a computer each stays on one line. The form is a stand-in with made-up labels. Pictures go to E2E_SHOTS when it is set.

const LONG = "Who to ask about the night shift lamps";
const UNBROKEN = "retention-schedule-of-the-night-team";
const form = { contract: "v1", kind: "form", title: "New lamp", submit: { label: "Continue", plan: { action: "create" } }, fields: [
  { key: "owner", label: "Owner", kind: "text", group: "Basics", more: false, default: "Alexandrina Montgomery" },
  { key: "labels", label: "Labels", kind: "list", pairs: true, group: "Labels", more: false, default: "", add_label: "Add label", key_label: "Label", value_label: "Value",
    rows: [{ key: "Owner", value: "", locked: true, from: "owner" }, { key: LONG, value: "", locked: true }, { key: UNBROKEN, value: "x", locked: true },
      { key: "Keep for days", value: "Until the end of the next audit" }] }] };

for (const width of [320, 390, 1280]) {
  test(`the names in a form's labels are whole (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
    await page.route(/\/api\/v1\/plugins\/lamps\/forms\//, (r) => r.fulfill({ json: form }));
    const asked: unknown[] = [];
    page.on("request", (r) => { if (r.method() === "POST" && /plan/.test(r.url())) asked.push(r.postDataJSON()); });
    await page.goto("/app/p/lamps/lamps");
    await page.getByRole("button", { name: "New lamp" }).click();
    const labels = card(page).getByRole("group", { name: "Labels" });
    await labels.getByRole("button", { name: "Add label" }).scrollIntoViewIfNeeded();
    if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/labels-${width}.png` });
    const boxes = [labels.getByRole("textbox", { name: "Label 2" }), labels.getByRole("textbox", { name: "Label 3" }),
      labels.getByRole("textbox", { name: "Label 4" }), labels.getByRole("textbox", { name: /^Value 4 / })];
    const cut = () => Promise.all(boxes.map((b) => b.evaluate((el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight + 1)));
    const high = async (n: number) => (await boxes[n].boundingBox())!.height;
    if (width < 640) {
      expect(await cut()).toEqual([false, false, false, false]);
      expect(await high(0)).toBeGreaterThan(44);
    } else for (const n of [0, 1, 2, 3]) expect(await high(n)).toBeLessThanOrEqual(44);
    // A box grows while it is typed in; pasted lines become one name, and Enter is no new line in it.
    await boxes[2].fill("Keep for days\nafter the last audit");
    await expect(boxes[2]).toHaveValue("Keep for days after the last audit");
    if (width < 640) expect(await cut()).toEqual([false, false, false, false]);
    await boxes[2].press("End");
    await boxes[2].press("Enter");
    await expect.poll(() => JSON.stringify(asked)).toContain("Keep for days after the last audit");
    expect(JSON.stringify(asked)).not.toContain("\\n");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  });
}
