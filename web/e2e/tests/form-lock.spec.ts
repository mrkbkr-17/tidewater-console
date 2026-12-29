import { expect, test, type Page } from "@playwright/test";
import { card } from "./kit";

// A form group with the `locked` hint (contract section 4, "Locked groups") in a real browser, at desk width and 320 px,
// with the keyboard alone: one greyed line until the box is ticked, the fields after Unlock, locked again by "Back to the
// safe defaults", and what the form sends. The form is a stand-in with made-up fields, answered here in place of the
// sample tool's own; the same form without the hint is drawn as ever. Pictures go to E2E_SHOTS when it is set (light theme).

const shots = process.env.E2E_SHOTS || "";
const LOCK = { line: "Set to the safe defaults. Most lamps never need to change these.", button: "Change protection",
  confirm: "I know where this lamp will hang and want to set its protection myself.",
  warning: "A child lock can never be taken off again once the lamp is made.", key: "protection_locked" };
const form = (locked: boolean) => ({ contract: "v1", kind: "form", title: "New lamp", chips: ["Timer", "Dimmer"],
  fields: [
    { key: "room", label: "Room", kind: "text", required: true, group: "Basics", default: "study" },
    { key: "floor", label: "Floor", kind: "choice", group: "Basics", default: "ground", required: true, choices: ["ground", "first", "top"] },
    { key: "name", label: "Lamp name", kind: "text", suggest: "{room}-{floor}-lamp" },
    { key: "bulb", label: "Bulb", kind: "choice", group: "Light", required: true, more: false, default: "led",
      choices: [{ value: "led", label: "LED" }, { value: "filament", label: "Filament" }] },
    { key: "child_lock", label: "Child lock", kind: "choice", group: "Data protection", required: true, default: "off",
      help: "A locked lamp can't be switched by hand until its lock runs out.", ...(locked ? { locked: LOCK } : {}),
      choices: [{ value: "off", label: "Off" }, { value: "soft", label: "Governance mode" }, { value: "hard", label: "Compliance mode" }] },
    { key: "lock_days", label: "Lock for (days)", kind: "number", group: "Data protection", placeholder: "as long as the lamp is kept" },
    { key: "notes", label: "Notes", kind: "text", more: true },
  ],
  submit: { label: "Continue", plan: { action: "create" } } });

async function newLamp(page: Page, width: number, locked = true) {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await page.addInitScript(() => localStorage.setItem("edw-theme", "light"));
  await page.setViewportSize({ width, height: width < 600 ? 720 : 900 });
  await page.route(/\/api\/v1\/plugins\/lamps\/forms\//, (r) => r.fulfill({ json: form(locked) }));
  // At 320 px the menu is behind its button, so the page is waited for by its own button.
  await page.goto("/app/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  await expect(card(page).getByRole("form", { name: "New lamp" })).toBeVisible();
}
const fits = async (page: Page, what: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), what + ": the page fits").toBeLessThanOrEqual(0);
  expect(await card(page).evaluate((el) => [...el.querySelectorAll<HTMLElement>("[data-testid=group-lock], [data-testid=group-lock] *")]
    .filter((x) => x.getBoundingClientRect().right > el.getBoundingClientRect().right + 0.5 || x.getBoundingClientRect().left < el.getBoundingClientRect().left - 0.5).length),
    what + ": the box stays inside the card").toBe(0);
};
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/group-lock-${name}.png` }); };

for (const width of [1280, 320]) {
  test(`a locked group: greyed line, tick box, Unlock, back to the defaults, by keyboard (${width})`, async ({ page }) => {
    await newLamp(page, width);
    const box = card(page).getByTestId("group-lock");
    await box.scrollIntoViewIfNeeded();
    await expect(box.getByTestId("lock-summary")).toHaveText("Child lock Off");
    await expect(box.getByText(LOCK.line)).toBeVisible();
    await expect(card(page).getByRole("radiogroup", { name: "Child lock" })).toHaveCount(0);
    await fits(page, "locked");
    await shot(page, `locked-${width}`);

    const change = box.getByRole("button", { name: "Change protection" });
    await change.focus();
    await page.keyboard.press("Enter");
    const tick = box.getByRole("checkbox", { name: LOCK.confirm });
    await expect(tick).toBeFocused();
    await expect(box.getByRole("button", { name: "Unlock" })).toBeDisabled();
    await expect(box.getByText(LOCK.warning)).toBeVisible();
    await page.keyboard.press("Space");
    await fits(page, "asking");
    await shot(page, `asking-${width}`);
    await page.keyboard.press("Tab");
    await expect(box.getByRole("button", { name: "Unlock" })).toBeFocused();
    await page.keyboard.press("Enter");

    await expect(card(page).getByRole("radio", { name: "Off" })).toBeFocused();
    await page.keyboard.press("ArrowRight");
    await expect(card(page).getByRole("radio", { name: "Governance mode" })).toBeChecked();
    await fits(page, "open");
    await shot(page, `open-${width}`);
    const back = card(page).getByRole("button", { name: "Back to the safe defaults" });
    await back.focus();
    await page.keyboard.press("Enter");
    await expect(card(page).getByRole("button", { name: "Change protection" })).toBeFocused();
    await expect(card(page).getByTestId("lock-summary")).toHaveText("Child lock Off");
    await expect(card(page).getByRole("radiogroup", { name: "Child lock" })).toHaveCount(0);
  });
}

test("locked, the form says so with the starting values; unlocked, it says that and sends what was picked", async ({ page }) => {
  await newLamp(page, 1280);
  const sent = async () => {
    const [req] = await Promise.all([
      page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/v1/plugins/lamps/plan"),
      card(page).getByRole("button", { name: "Continue" }).click(),
    ]);
    return (req.postDataJSON() as { fields: Record<string, unknown> }).fields;
  };
  await page.route((u) => u.pathname === "/api/v1/plugins/lamps/plan", (r) => r.fulfill({ status: 422, json: { status: "refused", message: "the stand-in makes nothing", problems: {} } }));
  expect(await sent()).toMatchObject({ child_lock: "off", protection_locked: true });
  const box = card(page).getByTestId("group-lock");
  await box.getByRole("button", { name: "Change protection" }).click();
  await box.getByRole("checkbox").check();
  await box.getByRole("button", { name: "Unlock" }).click();
  await card(page).getByRole("radio", { name: "Compliance mode" }).check({ force: true });
  expect(await sent()).toMatchObject({ child_lock: "hard", protection_locked: false });
});

test("the same form without the hint is drawn as ever, and sends nothing about a lock", async ({ page }) => {
  await newLamp(page, 1280, false);
  await expect(card(page).getByTestId("group-lock")).toHaveCount(0);
  await expect(card(page).getByRole("button", { name: /Change protection|Unlock|safe defaults/ })).toHaveCount(0);
  // Already answered, so it folds under More options as it always did.
  await card(page).getByRole("button", { name: /More options/ }).click();
  await expect(card(page).getByRole("radiogroup", { name: "Child lock" })).toBeVisible();
  await page.route((u) => u.pathname === "/api/v1/plugins/lamps/plan", (r) => r.fulfill({ status: 422, json: { status: "refused", message: "the stand-in makes nothing", problems: {} } }));
  const [req] = await Promise.all([
    page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === "/api/v1/plugins/lamps/plan"),
    card(page).getByRole("button", { name: "Continue" }).click(),
  ]);
  expect(Object.keys((req.postDataJSON() as { fields: object }).fields).filter((k) => /lock/.test(k))).toEqual(["child_lock"]);
});
