import { expect, test, type Page } from "@playwright/test";
import { card, open } from "./kit";

// A pull-down that takes a new answer (contract section 4): the last entry
// "Add a new project…" opens a text box with Add, and the name card follows the pick. Only where the tool sends `other`
// beside `allow_other`; `allow_other` alone keeps "Other…". A stand-in New bucket form with
// made-up names is put in place of the sample tool's New lamp form; nothing but the console's own pages is asked.

const shots = process.env.E2E_SHOTS || "";
const MOCKUP_WORDS = { label: "New project's short name", placeholder: "like crm", help: "Lower-case letters, digits and dashes. It starts the bucket's name.",
  wrong: "Use lower-case letters, digits and dashes, starting with a letter. For example: crm" };
/** `other`: the tool's words for Project ({} for the console's own; null for none, so only `allow_other`). */
const form = (other: object | null = {}) => ({ contract: "v1", kind: "form", title: "New bucket", chips: ["Private", "Encrypted", "Versioned"],
  fields: [
    { key: "owner", label: "Owner", kind: "choice", required: true, default: "alex-rivera", group: "Basics", help: "The person or group responsible for the data.",
      choices: [{ value: "alex-rivera", label: "alex-rivera (you)" }, { value: "data-team", label: "data-team (group)" }, { value: "sam-lee", label: "sam-lee" },
        { value: "finance-ops", label: "finance-ops (group)" }, { value: "web-team", label: "web-team (group)" }] },
    { key: "project", label: "Project", kind: "choice", required: true, default: "alex-rivera", group: "Basics", allow_other: true, pattern: "^[a-z][a-z0-9-]*$",
      help: "Starts the bucket's name. The list is the projects your buckets already use.", ...(other ? { other } : {}),
      choices: [{ value: "alex-rivera", label: "Personal: just for you (alex-rivera)", short: "alex-rivera" }, { value: "crm", label: "crm" },
        { value: "finance", label: "finance" }, { value: "web-shop", label: "web-shop" }] },
    { key: "env", label: "Environment", kind: "choice", required: true, default: "dev", group: "Basics", help: "A label: it goes in the name and a tag, nothing else changes.",
      choices: ["dev", "qa", "prod"].map((v) => ({ value: v, label: v })) },
    { key: "name", label: "Bucket name", kind: "text", required: true, suggest: "{project}-{env}-use1-files" },
    // `allow_other` alone, as Tidewater S3 sends these today: they keep "Other…".
    { key: "retention", label: "Delete files after", kind: "choice", required: true, default: "90 days", allow_other: true, group: "Storage", help: "Leave empty to keep files until someone deletes them.",
      choices: ["30 days", "90 days", "1 year", "3 years", "7 years"].map((v) => ({ value: v, label: v })) },
    { key: "storage", label: "Storage class", kind: "choice", required: true, allow_other: true, default: "standard", group: "Storage",
      choices: ["standard", "infrequent", "archive", "deep-archive", "smart"].map((v) => ({ value: v, label: v })) },
  ],
  submit: { label: "Continue", plan: { action: "create" } } });

async function newBucket(page: Page, other: object | null = {}, look: object = {}) {
  await page.emulateMedia({ colorScheme: "light" });
  await page.route((u) => u.pathname === "/api/v1/plugins/lamps/forms/lamp", (r) => r.fulfill({ json: { ...form(other), ...look } }));
  await open(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).click();
  const c = card(page);
  await expect(c.getByLabel("Project")).toBeVisible();
  return c;
}
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png", animations: "disabled", caret: "hide" }); };

test("Add a new project… opens a text box with Add; the name card follows; Escape keeps the card open", async ({ page }) => {
  const c = await newBucket(page);
  const list = c.getByLabel("Project");
  const name = c.getByTestId("name-preview");
  await expect(list.locator("option").last()).toHaveText("＋ Add a new project…");
  await expect(name).toContainText("alex-rivera-dev-use1-files");
  await shot(page, "project-pulldown-closed-1280");
  await list.selectOption("__other");
  const box = c.getByLabel("New project", { exact: true });
  await expect(box).toBeFocused();
  await box.fill("Has Spaces");
  await c.getByRole("button", { name: "Add", exact: true }).click();
  await expect(c.getByText("That cannot be used as a project.")).toBeVisible();
  await expect(name).toContainText("alex-rivera-dev-use1-files");
  await box.fill("billing");
  await shot(page, "project-pulldown-open-1280");
  await box.press("Enter");
  await expect(box).toHaveCount(0);
  await expect(list).toHaveValue("billing");
  await expect(name).toContainText("billing-dev-use1-files");
  await shot(page, "project-pulldown-added-1280");
  // Escape in the box goes back to the pick before it and leaves the card open.
  await list.selectOption("__other");
  await c.getByLabel("New project", { exact: true }).press("Escape");
  await expect(c.getByLabel("Project")).toHaveValue("billing");
  await expect(c.getByLabel("Owner")).toBeVisible();
  // Leaving the box with a name in it adds it: the plan is never asked for the pick before it.
  await list.selectOption("__other");
  await c.getByLabel("New project", { exact: true }).fill("hr");
  await c.getByLabel("Owner").focus();
  await expect(list).toHaveValue("hr");
  await expect(name).toContainText("hr-dev-use1-files");
});

// Pressed by hand, not with click(): the button is held a moment, as a person does. The box that shuts moves the page up, so a box
// that shuts too early takes Environment from under the mouse; only a browser, with its layout, shows that.
for (const [name, look] of [["a plain form", {}], ["a calm form", { look: "calm" }]] as const) {
  test(`one click on an Environment is enough after typing a new project's name: ${name}`, async ({ page }) => {
    const c = await newBucket(page, {}, look);
    await c.getByLabel("Project").selectOption("__other");
    const box = c.getByLabel("New project", { exact: true });
    await box.pressSequentially("billing");
    const prod = c.getByRole("radio", { name: "prod", exact: true }), choice = c.locator("label").filter({ has: page.getByRole("radio", { name: "prod", exact: true }) });
    await choice.scrollIntoViewIfNeeded();
    const at = (await choice.boundingBox())!;
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(100);
    expect((await choice.boundingBox())!.y, "Environment stays under the mouse").toBe(at.y);
    await page.mouse.up();
    await expect(prod).toBeChecked();
    await expect(box).toHaveCount(0);
    await expect(c.getByLabel("Project")).toHaveValue("billing");
  });
}

test("with the tool's own words the box reads as the mockup does, at desk and phone width", async ({ page }) => {
  const c = await newBucket(page, MOCKUP_WORDS);
  await c.getByLabel("Project").selectOption("__other");
  const box = c.getByLabel("New project's short name");
  await expect(box).toHaveAttribute("placeholder", "like crm");
  await expect(c.getByText("Lower-case letters, digits and dashes. It starts the bucket's name.")).toBeVisible();
  await expect(c.getByText(/The list is the projects your buckets already use/)).toHaveCount(0);
  await shot(page, "project-pulldown-mockup-words-1280");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(box).toBeVisible();
  const [b, add] = [await box.boundingBox(), await c.getByRole("button", { name: "Add", exact: true }).boundingBox()];
  expect(b!.x).toBeGreaterThanOrEqual(0);
  expect(add!.x + add!.width).toBeLessThanOrEqual(390);
  await shot(page, "project-pulldown-mockup-words-390");
  await box.fill("9x");
  await box.press("Enter");
  await expect(c.getByText("Use lower-case letters, digits and dashes, starting with a letter. For example: crm.")).toBeVisible();
});

test("a pull-down with allow_other alone keeps Other…, with its plain text box and no Add", async ({ page }) => {
  // No `other` on any field: Project too is drawn as before this branch.
  const c = await newBucket(page, null);
  await c.getByRole("button", { name: /More options/ }).click();
  for (const key of ["project", "retention", "storage"]) await expect(c.locator(`#pf-${key} option`).last()).toHaveText("Other…");
  await expect(c.getByText(/Add a new/)).toHaveCount(0);
  await shot(page, "other-stays-closed-1280");
  const storage = c.locator("#pf-storage");
  await storage.selectOption("__other");
  const own = c.getByLabel("Storage class: your own value");
  await expect(own).toBeVisible();
  await expect(c.getByRole("button", { name: "Add", exact: true })).toHaveCount(0);
  await own.fill("glacier-ir");
  await c.locator("#pf-project").selectOption("__other");
  await c.getByLabel("Project: your own value").fill("billing");
  // What is typed is the value at once: the name card follows without an Add.
  await expect(c.getByTestId("name-preview")).toContainText("billing-dev-use1-files");
  await own.blur();
  await page.mouse.move(0, 0);
  await shot(page, "other-stays-open-1280");
});

test("with the hint on one field only, that field alone shows Add a new…", async ({ page }) => {
  const c = await newBucket(page);
  await c.getByRole("button", { name: /More options/ }).click();
  await expect(c.locator("#pf-project option").last()).toHaveText("＋ Add a new project…");
  await expect(c.locator("#pf-retention option").last()).toHaveText("Other…");
  await expect(c.locator("#pf-storage option").last()).toHaveText("Other…");
});
