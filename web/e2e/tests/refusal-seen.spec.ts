import { expect, test, type Locator, type Page } from "@playwright/test";
import { card } from "./kit";

// A refused form shows its refusal where the person is looking: on a form longer than its
// card the first refused field, or the message at the top when no field is named, is scrolled into sight and has the keyboard, and
// a line beside the button says so. The long form is a stand-in with made-up fields, answered here in place of the sample
// tool's own. The confirm step does the same when the change itself is refused after a long plan.
// Pictures go to E2E_SHOTS when it is set (light theme).

const shots = process.env.E2E_SHOTS || "";
const LOOK = "Something above needs a look.";
const text = (n: number, group: string) => ({ key: "extra" + n, label: "Extra " + n, kind: "text", group, more: false, help: "Made-up help for this box." });
const FORM = { contract: "v1", kind: "form", title: "New lamp",
  fields: [
    { key: "room", label: "Room", kind: "text", required: true, group: "Basics", default: "study" },
    { key: "wiring", label: "Wiring", kind: "choice", required: true, group: "Basics", more: false, default: "own",
      choices: [{ value: "standard", label: "Standard" }, { value: "own", label: "Your own" }] },
    { key: "bulb", label: "Bulb", kind: "text", group: "Basics", more: false },
    ...[1, 2, 3, 4, 5, 6].map((n) => text(n, "Light")), ...[7, 8, 9, 10, 11, 12].map((n) => text(n, "Hanging")),
    ...[13, 14, 15, 16, 17, 18].map((n) => text(n, "Upkeep")),
    { key: "notes", label: "Notes", kind: "list", group: "Notes", more: false },
  ],
  submit: { label: "Continue", plan: { action: "create" } } };

async function longForm(page: Page, width: number) {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("edw-theme", "light"));
  await page.setViewportSize({ width, height: width < 600 ? 844 : 1000 });
  await page.route(/\/api\/v1\/plugins\/lamps\/forms\//, (r) => r.fulfill({ json: FORM }));
  await page.goto("/app/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  await expect(card(page).getByRole("form", { name: "New lamp" })).toBeVisible();
}
/** The next answer to Continue, as the console passes a tool's refusal on: the message, and the reasons by field. */
async function refuse(page: Page, message: string, fields: Record<string, string>) {
  await page.unroute(/plugins\/lamps\/plan$/);
  await page.route(/plugins\/lamps\/plan$/, (r) => r.fulfill({ status: 422, json: { error: message, fields } }));
}
/** Presses Continue from the foot of the form, where the person is after filling it in. */
async function send(page: Page) {
  const c = card(page);
  await c.getByRole("textbox", { name: /^Notes/ }).scrollIntoViewIfNeeded();
  await expect(c.getByLabel(/^Room/)).not.toBeInViewport();
  await c.getByRole("button", { name: "Continue" }).click();
}
/** Whole on the screen, and nothing (the footer, a bar) lies over it. */
const seen = async (what: Locator) => {
  await expect(what).toBeInViewport({ ratio: 1 });
  expect(await what.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return [r.top + 2, r.bottom - 2].every((y) => { const at = document.elementFromPoint(r.left + r.width / 2, y); return !!at && (el.contains(at) || at.contains(el)); });
  })).toBe(true);
};
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/refusal-${name}.png` }); };

for (const width of [1280, 390]) {
  test(`a refused field far up a long form is brought into sight, with the keyboard on it (${width})`, async ({ page }) => {
    await longForm(page, width);
    const c = card(page);
    // A row of buttons (the fault as found): its real radio button is out of sight, so the browser did not scroll to it.
    await refuse(page, "wiring: needs an electrician", { wiring: "needs an electrician" });
    await send(page);
    await expect(c.getByRole("radio", { name: "Your own" })).toBeFocused();
    await seen(c.getByRole("radiogroup", { name: "Wiring" }));
    await seen(c.locator("#pf-wiring-err"));
    const line = c.getByRole("status").filter({ hasText: LOOK });
    await seen(line);
    await shot(page, `field-${width}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    // Another answer: the reason and the line go.
    await page.keyboard.press("ArrowLeft");
    await expect(c.locator("#pf-wiring-err")).toHaveCount(0);
    await expect(line).toHaveCount(0);

    // Two fields refused: the first as drawn, whatever order the tool names them in.
    await refuse(page, "two things to change", { bulb: "too bright", room: "has a lamp already" });
    await send(page);
    await expect(c.getByLabel(/^Room/)).toBeFocused();
    await seen(c.locator("#pf-room-err"));
    await seen(line);

    // Left empty, the console itself says so, the same way.
    await c.getByLabel(/^Room/).fill("");
    await send(page);
    await expect(c.getByLabel(/^Room/)).toBeFocused();
    await seen(c.locator("#pf-room-err"));
    await seen(line);
  });

  test(`a refusal that names no field shows the message at the top of the form (${width})`, async ({ page }) => {
    await longForm(page, width);
    const c = card(page);
    await refuse(page, "The made-up house has no more sockets.", {});
    await send(page);
    const top = c.getByRole("alert").filter({ hasText: "no more sockets" });
    await seen(top);
    await expect(c.locator("#form-refusal")).toBeFocused();
    await seen(c.getByRole("status").filter({ hasText: LOOK }));
    await shot(page, `top-${width}`);
    // The next Tab goes on into the form.
    await page.keyboard.press("Tab");
    expect(await c.evaluate((el) => el.contains(document.activeElement))).toBe(true);
  });

  test(`a change refused after a long plan shows the reason at the top of the card (${width})`, async ({ page }) => {
    await longForm(page, width);
    const c = card(page);
    const steps = Array.from({ length: 60 }, (_, n) => `Made-up step ${n + 1} of 60`);
    await page.route(/plugins\/lamps\/plan$/, (r) => r.fulfill({ json: { status: "planned", plan: { action: "create" }, steps, summary: steps } }));
    await page.route(/plugins\/lamps\/apply$/, (r) => r.fulfill({ status: 422, json: { error: "The made-up house has no more sockets.", fields: {} } }));
    await c.getByRole("button", { name: "Continue" }).click();
    const last = c.getByText("Made-up step 60 of 60");
    await last.scrollIntoViewIfNeeded();
    await expect(c.getByText("Made-up step 1 of 60")).not.toBeInViewport();
    await c.getByRole("button", { name: "Make these changes" }).click();
    await expect(c.locator("#form-refusal")).toBeFocused();
    await seen(c.getByRole("alert").filter({ hasText: "no more sockets" }));
    await expect(last).not.toBeInViewport();
    await seen(c.getByRole("status").filter({ hasText: LOOK }));
    await seen(c.getByRole("button", { name: "Make these changes" }));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await shot(page, `plan-${width}`);
  });
}
