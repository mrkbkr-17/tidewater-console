import { expect, test, type Locator, type Page } from "@playwright/test";
import { withCanals } from "./canals";
import { card, open } from "./kit";

// Every copy box in a real browser: the clipboard holds exactly the text shown, with
// clipboard rights, with none (a plain http address) and when refused; with no way to copy, the text is selected.

const shots = process.env.E2E_SHOTS || "";   // look checks
type Rights = "given" | "none" | "refused" | "nothing works";

test.use({ permissions: ["clipboard-read", "clipboard-write"] });
withCanals();

/** The console as a browser with these rights sees it; the test itself can still read the clipboard. */
async function rights(page: Page, kind: Rights) {
  await page.addInitScript((how) => {
    const real = navigator.clipboard;
    Object.assign(window, { readClip: () => real.readText(), clearClip: () => real.writeText("something else") });
    if (how === "given") return;
    const refuse = { writeText: () => Promise.reject(new DOMException("Write permission denied.", "NotAllowedError")) };
    Object.defineProperty(navigator, "clipboard", { value: how === "refused" ? refuse : undefined });
    if (how === "nothing works") document.execCommand = () => false;
  }, kind);
}
const clip = (page: Page) => page.evaluate(() => (window as unknown as { readClip(): Promise<string> }).readClip());
const clear = (page: Page) => page.evaluate(() => (window as unknown as { clearClip(): Promise<void> }).clearClip());

/** Press every Copy button there; each must copy exactly what its box shows. Returns the texts. */
async function copyAll(page: Page, where: Locator) {
  const boxes = where.getByTestId("copy-box");
  await expect(boxes.first()).toBeVisible();
  const texts: string[] = [];
  for (const box of await boxes.all()) {
    const text = (await box.locator("code").textContent())!;
    await clear(page);
    await box.getByRole("button").click();
    await expect(box.getByRole("button")).toHaveText("Copied");
    expect(await clip(page)).toBe(text);
    texts.push(text);
  }
  return texts;
}
async function reach(page: Page) {
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: /Hall/ }).first().click();
  await card(page).getByRole("button", { name: /How to reach it/ }).click();
  await expect(card(page).getByTestId("copy-box")).toHaveCount(2);
}

for (const kind of ["given", "none", "refused"] as const) {
  test(`every copy box copies its exact text (clipboard rights: ${kind})`, async ({ page }) => {
    await rights(page, kind);
    await reach(page);
    expect(await copyAll(page, card(page))).toEqual(["lamp://house/hall", "lamps status hall\nlamps switch hall --on\nlamps switch hall --off"]);
    // The card is still open and the keyboard still on the button.
    await expect(card(page).getByRole("button", { name: "Copy Commands" })).toBeFocused();

    await open(page, "/services");
    const steps = page.getByRole("button", { name: "How to add" });
    await expect(steps.first()).toBeVisible();
    while (await steps.count()) await steps.first().click();
    expect((await copyAll(page, page.locator("main"))).length).toBeGreaterThan(1);

    await open(page, "/p/canals/canals");
    await page.getByRole("button", { name: /northern-canal-1/ }).first().click();
    expect(await copyAll(page, card(page))).toHaveLength(2);
  });
}

test("with no way to copy, the text is selected, a line says what to press, and that copies it", async ({ page }) => {
  await rights(page, "nothing works");
  await reach(page);
  await clear(page);
  const button = card(page).getByRole("button", { name: "Copy Commands" });
  await button.click();
  await expect(card(page).getByText(/The text is selected: press Ctrl\+C/)).toBeVisible();
  await expect(button).toHaveText("Copy");
  if (shots) {
    for (const look of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: look });
      await page.screenshot({ path: `${shots}/copy-by-hand-${look}.png` });
    }
  }
  await page.keyboard.press("Control+C");
  expect(await clip(page)).toBe("lamps status hall\nlamps switch hall --on\nlamps switch hall --off");
});

test("on a phone the line about copying by hand fits", async ({ page }) => {
  await rights(page, "nothing works");
  await reach(page);   // the side menu open() waits for is a bottom bar on a phone
  await page.setViewportSize({ width: 390, height: 844 });
  await card(page).getByRole("button", { name: "Copy Commands" }).click();
  await expect(page.getByText(/The text is selected/)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
