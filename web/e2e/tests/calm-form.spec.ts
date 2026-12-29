import { expect, test, type Page } from "@playwright/test";
import { card } from "./kit";

// A form with `look: "calm"` (contract section 4, "A calmer form") in a real browser: the sample tool's own (sample_calm.py), at desk width
// and on a phone with a touch screen. Nothing at the side, targets big enough, one main button, a press right after typing that
// lands, the "?" beside a field, and the way from a missing answer to the plan, back, and through a typed name. Pictures go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const form = (page: Page) => card(page).getByRole("form", { name: "New fan" });
const press = (page: Page, name: string) => card(page).getByRole("button", { name, exact: true }).click();
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/calm-${name}.png` }); };

/** The tag asked on top: its value is picked from the list in Settings, Tags. */
async function pickCostCenter(page: Page) {
  const box = card(page).getByRole("combobox", { name: /^cost-center/ });
  await box.fill("4200");
  await box.press("Enter");
}

async function newFan(page: Page, look = "light") {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" });
  await page.addInitScript((t) => localStorage.setItem("edw-theme", t), look);
  await page.goto("/app/p/lamps/fans");   // on a phone the menu is behind its button, so the page is waited for by its own button
  await page.getByRole("button", { name: "New fan, the calmer form" }).click();
  await expect(form(page)).toBeVisible();
}

/** Nothing sticks out at the side, every button is big enough, and one is the main one. */
async function sound(page: Page, what: string, least: number, part = form(page), main = "button[type=submit]") {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${what}: the page fits`).toBeLessThanOrEqual(0);
  const bad = await part.evaluate((el, min) => {
    const box = el.closest("[role=dialog]")!.getBoundingClientRect();
    return [...el.querySelectorAll<HTMLElement>("*")].flatMap((x) => {
      const at = x.getBoundingClientRect(), said = (x.getAttribute("aria-label") || x.textContent || x.id).slice(0, 40);
      if (!at.width || x.closest(".sr-only")) return [];
      return [...(at.right > box.right + 0.5 || at.left < box.left - 0.5 ? [`${said}: at the side`] : []),
        ...(x.matches("button, select, input[type=text], label:has(input)") && at.height < min - 0.5 ? [`${said}: ${at.height} high`] : [])];
    });
  }, least);
  expect(bad, what).toEqual([]);
  expect(await part.locator(main).count(), `${what}: one main button`).toBe(1);
}

for (const { name, width, touch, least } of [{ name: "desk", width: 1280, touch: false, least: 24 }, { name: "phone", width: 390, touch: true, least: 44 }]) {
  test.describe(name, () => {
    test.use({ viewport: { width, height: 844 }, hasTouch: touch, isMobile: touch });

    test("a lock without its days says so in the tool's own words", async ({ page }) => {
      await newFan(page);
      await pickCostCenter(page);
      await press(page, "Change protection");
      await card(page).getByLabel(/^I know which room/).check();
      await press(page, "Change protection");
      const row = card(page).getByTestId("settled-row").nth(1);
      await expect(row).toContainText("Lock the speed for (days) Optional");
      await row.getByText("Soft lock", { exact: true }).click();
      await expect(row).toContainText("Lock the speed for (days) Required then");
      await sound(page, "a lock", least);
      await press(page, "Continue");
      await expect(card(page).getByTestId("form-fix")).toContainText("Enter how many days the speed stays locked, like 30.");
      await expect(row).toContainText("Lock days are missing");
      await row.scrollIntoViewIfNeeded();
      await shot(page, `${name}-0-lock-days`);
    });

    test("from a missing tag to the plan", async ({ page }) => {
      await newFan(page);
      await sound(page, "opened", least);
      await expect(card(page).getByTestId("settled-row").last()).toHaveText("Advanced settingsFan kind and descriptionChange");
      await expect(card(page).getByRole("button", { name: "Add a tag", exact: true })).toBeVisible();
      await press(page, "Edit the fan name");
      await expect(card(page).getByLabel("Fan name", { exact: true })).toHaveValue("ana-dev-fan");
      await press(page, "Done with the fan name");
      await shot(page, `${name}-1-opened`);

      await press(page, "Continue");
      const top = card(page).getByTestId("form-fix");
      await expect(top).toBeFocused();
      await expect(top).toBeInViewport();
      await expect(top).toContainText("One answer to fix");
      await sound(page, "one to fix", least);
      await shot(page, `${name}-2-to-fix`);
      await press(page, "Pick a cost-center.");
      await expect(card(page).getByRole("combobox", { name: /^cost-center/ })).toBeFocused();
      await page.keyboard.type("4200");
      await page.keyboard.press("Enter");
      await expect(top).toHaveCount(0);
      await expect(card(page).getByTestId("ask-first")).toContainText("Your answer");

      for (const row of ["Change owner", "Change protection", "Change advanced settings"]) await press(page, row);
      await card(page).getByText("High-speed fan", { exact: true }).click();
      await expect(card(page).getByTestId("settled-row").nth(1)).toHaveText("ProtectionNot available on a high-speed fan");
      await card(page).getByLabel(/^Socket/).fill("left-wall");
      await press(page, "Continue");
      await expect(top).toContainText("Enter a socket ID, such as s4. A name like left-wall is not the ID.");
      await sound(page, "a wrong socket", least);
      await shot(page, `${name}-3-wrong-socket`);
      await card(page).getByTestId("settled-row").last().scrollIntoViewIfNeeded();
      await shot(page, `${name}-4-rows-open`);
      await card(page).getByLabel(/^Socket/).fill("s4");
      await expect(card(page).getByTestId("name-preview")).toContainText("ana-dev-fan--s4--x-fan");
      await card(page).getByText("Standard fan", { exact: true }).click();
      await card(page).getByLabel(/^Quiet hours/).selectOption("Your own steps…");
      await card(page).getByLabel("Your own steps").fill("LOW:30");
      await sound(page, "an own answer", least);
      await card(page).getByLabel("Your own steps").scrollIntoViewIfNeeded();
      await shot(page, `${name}-5-own-answer`);
      await press(page, "Continue");
      const plan = card(page).getByTestId("plan-calm");
      await expect(plan.getByTestId("plan-name")).toHaveText("ana-dev-fan");
      await expect(plan.getByText("This is a sample: the fan is not made.")).toBeVisible();
      await expect(plan.getByText("The project tag is added for you.")).toHaveCount(0);
      await sound(page, "the plan", least, card(page), "button:text-is('Make fan')");
      await shot(page, `${name}-6-plan`);
      await press(page, "Everything you chose");
      await press(page, "Technical details");
      await sound(page, "the plan, opened", least, card(page), "button:text-is('Make fan')");
      await shot(page, `${name}-7-plan-open`);

      await press(page, "Back");
      await expect(card(page).getByLabel("Your own steps")).toHaveValue("LOW:30");
      await card(page).getByText("I know which room this fan is for").click();
      await press(page, "Change protection");
      await card(page).getByText("Hard lock", { exact: true }).click();
      await card(page).getByLabel(/^Lock the speed for/).fill("30");
      await press(page, "Continue");
      const typed = card(page).getByLabel("Type the fan's name to confirm");
      await typed.fill("ana-dev");
      await press(page, "Make fan");
      await expect(card(page).getByText("The name doesn't match. Type ana-dev-fan exactly.")).toBeInViewport();
      await expect(typed).toBeFocused();
      await sound(page, "a wrong name", least, card(page), "button:text-is('Make fan')");
      await shot(page, `${name}-8-wrong-name`);
      await typed.fill("ana-dev-fan");
      await press(page, "Make fan");
      await expect(card(page).getByText("This is a sample: no fan was made.")).toBeVisible();
    });

    test("the ? beside a field", async ({ page }) => {
      await newFan(page);
      const ask = card(page).getByRole("button", { name: "Help: set up your own solar panel" });
      await ask.click();
      const help = page.getByRole("dialog", { name: "Set up your own solar panel" });
      await expect(help.getByText("fans setup --solar")).toBeVisible();
      await sound(page, "the help", least, help, "footer, button:text-is('Close')");
      await shot(page, `${name}-9-help`);
      await page.keyboard.press("Escape");
      await expect(help).toHaveCount(0);
      await expect(ask).toBeFocused();
      await expect(form(page)).toBeVisible();
    });

    test("a press right after typing lands, though the message then moves the page", async ({ page }) => {
      await newFan(page);
      await pickCostCenter(page);
      await card(page).getByLabel(/^Quiet hours/).selectOption("Your own steps…");
      await card(page).getByLabel("Your own steps").pressSequentially("soon");
      await press(page, "Change owner");
      await expect(card(page).getByRole("button", { name: "Done with owner" })).toBeVisible();
      await expect(card(page).getByText("Enter at least one step for quiet hours, like LOW:30.")).toBeVisible();
      await card(page).getByLabel(/^Project/).selectOption("__other");
      await card(page).getByLabel("New project's short name").pressSequentially("billing");
      await press(page, "Change advanced settings");
      await expect(card(page).getByRole("button", { name: "Done with advanced settings" })).toBeVisible();
      await expect(card(page).getByTestId("name-preview")).toContainText("billing-dev-fan");
      await expect(card(page).getByLabel("New project's short name")).toHaveCount(0);
    });
  });
}

test("Escape pressed the moment the help card is there closes the help and never the form behind it", async ({ page }) => {
  await newFan(page);
  // Pressed inside the page, as the card is put there: from outside a press comes some milliseconds later, and only now and then too early.
  await page.evaluate(() => new Promise<void>((done) => {
    new MutationObserver((_, watch) => {
      if (document.querySelectorAll("[role=dialog]").length < 2) return;
      watch.disconnect();
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      done();
    }).observe(document.body, { childList: true, subtree: true });
    document.querySelector<HTMLElement>("[aria-label='Help: set up your own solar panel']")!.click();
  }));
  await expect(page.getByRole("dialog", { name: "Set up your own solar panel" })).toHaveCount(0);
  await expect(form(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("in a dark look", async ({ page }) => {
  await newFan(page, "slate");
  await press(page, "Continue");
  await expect(card(page).getByTestId("form-fix")).toBeFocused();
  await shot(page, "dark-to-fix");
  await card(page).getByText("Already set for you").scrollIntoViewIfNeeded();
  await shot(page, "dark-rows");
  await card(page).getByRole("button", { name: "Help: set up your own solar panel" }).click();
  const help = page.getByRole("dialog", { name: "Set up your own solar panel" });
  await expect(help.getByText("fans setup --solar")).toBeVisible();
  await shot(page, "dark-help");
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
  await pickCostCenter(page);
  await press(page, "Continue");
  await expect(card(page).getByTestId("plan-calm")).toBeVisible();
  await shot(page, "dark-plan");
});
