import { expect, test, type Page, type Route } from "@playwright/test";
import { faults, outside, unreadable } from "./canals";
import { card, open } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// The confirm step, folded, at a desk's width and a small phone's: the
// cost, the plain steps, the notes and the box for the name in view; the exact calls under one closed row, "Technical
// details", with a Copy button; nothing in the card scrolls by itself or sideways; what is sent to apply is the tool's plan
// exactly. The made-up Lamps tool sends only its full text, so its plan answer is given the two lists here on its way to the
// page. Nothing is applied: the house stays as it was.

test.use({ trace: "off" });

const STEPS = ["Switch the study lamp off", "Delete the study lamp and its name, which becomes free for anyone in the house to take"];
const DETAILS = ["  1. SwitchLamp: switch it off before it goes", "     service lamps; parameters: {\"Lamp\": \"study\", \"On\": false, \"ExpectedOwner\": \"house-made-up-and-rather-long-eu-west-2\"}",
  "  2. DeleteLamp: delete the lamp", "     service lamps; parameters: {\"Lamp\": \"study\"}"];
const COST = "Nothing more to pay: the lamp's $0.40 a month stops.";
const NOTE = "Deleting cannot be undone. Type the full name to confirm.";

/** The tool's own plan answer, with `more` laid over it; `seen` gets the plan the tool sent. */
const planWith = (page: Page, more: object, seen: { plan?: unknown }) => page.route("**/api/v1/plugins/lamps/plan", async (route: Route) => {
  const answer = await route.fetch();
  const doc = await answer.json();
  seen.plan = doc.plan;
  await route.fulfill({ response: answer, json: { ...doc, ...more } });
});
async function remove(page: Page, width: number, height: number) {
  await open(page, "/p/lamps/lamps");
  await page.setViewportSize({ width, height });   // after the menu is drawn: on a phone it is behind its button
  await page.getByRole("main").getByRole("button", { name: /^Study/ }).click();
  await card(page).getByRole("button", { name: "Remove" }).click();
  await expect(card(page).getByLabel("The plan")).toBeVisible();
}
/** Parts of the card that scroll by themselves (the card's own body is the one that may). */
const inner = (page: Page) => card(page).evaluate((c) => [...c.querySelectorAll<HTMLElement>("pre, code, ol, ul")]
  .filter((e) => e.scrollHeight > e.clientHeight + 1 || e.scrollWidth > e.clientWidth + 1).map((e) => e.tagName + " " + (e.getAttribute("aria-label") || "")));

for (const [width, height] of [[1280, 800], [320, 640]]) {
  test(`plain steps in view and the exact calls under a closed row at ${width} px`, async ({ page }) => {
    const seen: { plan?: unknown } = {};
    await planWith(page, { steps: STEPS, details: DETAILS, cost: COST, notes: [NOTE] }, seen);
    let sent: unknown;
    await page.route("**/api/v1/plugins/lamps/apply", async (route) => {
      sent = route.request().postDataJSON();
      await route.fulfill({ json: { status: "done", result: { read_back: "as planned" } } });   // the tool is not asked
    });
    await remove(page, width, height);
    const c = card(page);
    const plan = c.getByLabel("The plan");
    await expect(plan.getByRole("listitem")).toHaveText(STEPS);
    await expect(c.getByTestId("plan-cost")).toHaveText(COST);
    await expect(c.getByRole("list", { name: "Notes" })).toContainText(NOTE);
    const row = c.getByRole("button", { name: /^Technical details/ });
    await expect(row).toHaveAttribute("aria-expanded", "false");
    await expect(c.getByText(/SwitchLamp/)).toHaveCount(0);
    const name = c.getByLabel("Type study to confirm");
    // On a desk all of it is in view at once, with the name box and the row; on a small phone the card itself scrolls to the rest.
    if (width > 320) for (const part of [c.getByTestId("plan-cost"), plan, c.getByText(NOTE), row, name]) await expect(part).toBeInViewport({ ratio: 1 });
    else for (const part of [c.getByTestId("plan-cost"), plan.getByRole("listitem").first()]) await expect(part).toBeInViewport({ ratio: 1 });
    expect(await inner(page)).toEqual([]);
    expect([...await faults(page), ...await outside(page), ...await unreadable(page)]).toEqual([]);
    await page.screenshot({ path: test.info().outputPath(`plan-fold-closed-${width}.png`) });

    // The keyboard opens the row: the calls whole, wrapped inside their box, with a Copy button.
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(row).toHaveAttribute("aria-expanded", "true");
    const opened = c.locator(`[id="${await row.getAttribute("aria-controls")}"]`);
    await expect(opened.locator("code")).toHaveText(DETAILS.map((l) => l.slice(2)).join("\n"), { useInnerText: true });   // without the indent every line shares
    await expect(opened.getByRole("button", { name: "Copy Technical details" })).toBeVisible();
    expect(await inner(page)).toEqual([]);
    expect([...await faults(page), ...await outside(page), ...await unreadable(page)]).toEqual([]);
    await page.screenshot({ path: test.info().outputPath(`plan-fold-open-${width}.png`) });

    // The same plan goes to apply, exactly as the tool sent it, with the name typed.
    const confirm = c.getByRole("button", { name: "Make these changes" });
    await expect(confirm).toBeDisabled();
    await name.fill("study");
    await confirm.click();
    await expect(c.getByText(/^Done\./)).toBeVisible();
    expect(sent).toEqual({ plan: seen.plan, confirm: "study" });
  });

  test(`a tool's full text alone is shown whole, with no box that scrolls inside, at ${width} px`, async ({ page }) => {
    const lines = Array.from({ length: 120 }, (_, n) => `${n + 1}. DeleteLamp study, part ${n + 1} of 120`);
    await planWith(page, { summary: lines }, {});
    await remove(page, width, height);
    const c = card(page);
    await expect(c.getByLabel("The plan")).toContainText("120. DeleteLamp study, part 120 of 120");
    await expect(c.getByRole("button", { name: /^Technical details/ })).toHaveCount(0);
    expect(await inner(page)).toEqual([]);
    expect([...await faults(page), ...await outside(page)]).toEqual([]);
    // The card scrolls to the name box and the last line.
    await c.getByLabel("Type study to confirm").scrollIntoViewIfNeeded();
    await expect(c.getByLabel("Type study to confirm")).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: test.info().outputPath(`plan-whole-${width}.png`) });
  });
}
