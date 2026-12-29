import { expect, test, type Locator, type Page } from "@playwright/test";
import { card, lampForm, open } from "./kit";

// Pasted text with odd ends, line breaks, tabs and unseen characters in a real browser, with a real clipboard.

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

async function paste(page: Page, box: Locator, text: string) {
  await box.focus();
  await page.evaluate((t) => navigator.clipboard.writeText(t), text);
  await page.keyboard.press("Control+V");
}
test("a tool's form: a name with odd ends, breaks and unseen characters arrives clean, and undo takes it back", async ({ page }) => {
  const form = await lampForm(page);
  const name = form.getByRole("textbox", { name: "Lamp name" });
  await name.fill("");
  await paste(page, name, " \u{FEFF}reading\u{200B}-lamp\u{A0}\r\n");
  await expect(name).toHaveValue("reading-lamp");
  await expect(page.getByTestId("toast")).toContainText("Pasted without 2 characters that cannot be seen.");
  if (process.env.E2E_SHOTS) await page.screenshot({ path: `${process.env.E2E_SHOTS}/paste-edges.png` });
  await page.keyboard.press("Control+Z");
  await expect(name).toHaveValue("");
  await paste(page, name, "reading-lamp\t");
  let sent = "";
  page.on("request", (r) => { if (r.url().endsWith("/plan")) sent = r.postData() || ""; });
  await form.getByRole("button", { name: "Show the plan" }).click();
  await expect(form.getByLabel("The plan")).toContainText("attic");
  expect(Object.values(JSON.parse(sent).fields)).toContain("reading-lamp");
});

test("the middle of a sentence keeps its spaces; several lines become one, in words", async ({ page }) => {
  const form = await lampForm(page);
  const name = form.getByRole("textbox", { name: "Lamp name" });
  await name.fill("thelamp");
  await name.focus();
  await name.evaluate((el: HTMLInputElement) => el.setSelectionRange(3, 3));
  await paste(page, name, " big\nred ");
  await expect(name).toHaveValue("the big red lamp");
  await expect(page.getByTestId("toast")).toContainText("Pasted as one line");
  await page.keyboard.type("x"); // the cursor is after what was pasted
  await expect(name).toHaveValue("the big red xlamp");
});

test("Settings > Tags: a pasted list is added value by value; an odd dash in the name is refused", async ({ page }) => {
  await open(page, "/settings/tags");
  await page.getByRole("button", { name: "Add a tag" }).first().click();
  const form = card(page);
  await paste(page, form.getByRole("textbox", { name: /^Values/ }), "dev, test, prod\r\n");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(form.getByRole("list", { name: "Values" }).getByRole("listitem")).toHaveText(["dev", "test", "prod"]);
  await paste(page, form.getByLabel(/^Name/), "  cost\u{2013}center\n");
  await expect(form.getByLabel(/^Name/)).toHaveValue("cost\u{2013}center");
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form.getByText("Use letters, digits, spaces and + - = . _ : / @ for the name.")).toBeVisible();
});

test("a search: spaces alone are not pasted, a limit counts what is left, a drop is tidied", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  const box = page.getByRole("searchbox");
  await paste(page, box, " \n\u{200B}");
  await expect(page.getByTestId("toast")).toContainText("Nothing was pasted");
  await expect(box).toHaveValue("");
  await paste(page, box, "  " + "x".repeat(200) + "\n");
  await expect(box).toHaveValue("x".repeat(200));
  await box.fill("");
  await paste(page, box, "\n" + "y".repeat(199) + "\u{1F4A1}\u{1F4A1}");
  await expect(box).toHaveValue("y".repeat(199));
  await expect(page.getByTestId("toast").last()).toContainText("Only 200 characters fit here");
  await box.fill("");
  await page.evaluate(() => {
    const p = document.createElement("p");
    p.id = "drag-me"; p.textContent = "hall\u{200B}"; p.style.cssText = "position:fixed;top:4px;left:50%;z-index:99;font-size:20px";
    document.body.append(p);
    getSelection()!.selectAllChildren(p);
  });
  await page.locator("#drag-me").dragTo(box);
  await expect(box).toHaveValue("hall");
});

test("removing: the name pasted with a space and a line break confirms; another name does not", async ({ page }) => {
  await open(page, "/p/lamps/lamps?open=hall");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  const box = page.getByLabel("Type hall to confirm");
  const go = card(page).getByRole("button", { name: /Remove|Make these changes/ }).last();
  await paste(page, box, "halls");
  await expect(go).toBeDisabled();
  await box.fill("");
  await paste(page, box, " hall\r\n");
  await expect(go).toBeEnabled();
});
