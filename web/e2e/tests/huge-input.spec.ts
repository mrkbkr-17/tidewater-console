import { expect, test, type Page } from "@playwright/test";
import { lampForm, open } from "./kit";

// Very large pastes, uploads and addresses in a real browser: a plain sentence, and the page
// and the console go on working.

const TOO_MUCH = /too much to send at once \(at most 1 MB\)/;

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

async function paste(page: Page, size: number) {
  await page.evaluate((n) => navigator.clipboard.writeText("x".repeat(n)), size);
  await page.keyboard.press("Control+V");
}
test("a paste of megabytes into a form is kept out, in words, and the form still works", async ({ page }) => {
  const form = await lampForm(page);
  const name = form.getByRole("textbox", { name: "Lamp name" });
  await name.fill("my-lamp");
  await name.focus();
  await paste(page, 5_000_000);
  await expect(page.getByTestId("toast")).toContainText("too much to paste at once");
  await expect(name).toHaveValue("my-lamp");
  if (process.env.E2E_SHOTS) {
    for (const look of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme: look });
      await page.screenshot({ path: `${process.env.E2E_SHOTS}/huge-paste-${look}.png` });
    }
  }
  await page.keyboard.type("-2");
  await expect(name).toHaveValue("my-lamp-2");
});

test("a form with more than 1 MB in it is not sent, says why and keeps what was typed", async ({ page }) => {
  const form = await lampForm(page);
  let plans = 0;
  page.on("request", (r) => { if (r.url().endsWith("/plan")) plans++; });
  const name = form.getByRole("textbox", { name: "Lamp name" });
  await name.evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(el, "x".repeat(1_100_000));
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await form.getByRole("button", { name: "Show the plan" }).click();
  await expect(form.getByText(TOO_MUCH)).toBeVisible();
  expect(plans).toBe(0);
  await name.fill("short");
  await form.getByRole("button", { name: "Show the plan" }).click();
  await expect(form.getByLabel("The plan")).toContainText("attic");
});

for (const where of ["list", "Ctrl K"]) {
  test(`a paste of megabytes into the ${where} search is cut, in words`, async ({ page }) => {
    await open(page, "/p/lamps/lamps");
    if (where === "Ctrl K") await page.keyboard.press("Control+K");
    const box = where === "list" ? page.getByRole("searchbox") : page.getByRole("combobox", { name: /^Search tasks/ });
    await box.focus();
    await paste(page, 5_000_000);
    await expect(page.getByTestId("toast")).toContainText("Only 200 characters fit here");
    await expect(box).toHaveValue("x".repeat(200));
    await box.fill("hall");
    await expect(page.getByText(/Hall/).first()).toBeVisible();
    if (where === "list") { await page.reload(); await expect(page.getByRole("searchbox")).toHaveValue("hall"); }
  });
}

test("a body of megabytes sent past the page's own check is answered, not cut off", async ({ page }) => {
  await open(page);
  for (const size of [1_500_000, 10_000_000]) {
    const got = await page.evaluate(async (n) => {
      const r = await fetch("/api/v1/plugins/lamps/plan", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: "x".repeat(n) }) });
      return { status: r.status, words: (await r.json()).error as string };
    }, size);
    expect(got.status).toBe(413);
    expect(got.words).toMatch(TOO_MUCH);
  }
});

test("an upload of megabytes lands on a plain page", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    document.body.innerHTML = '<form method="post" enctype="multipart/form-data" action="/signin/sign-out"><input type="file" name="f"><button>Send</button></form>';
  });
  await page.locator("input[type=file]").setInputFiles({ name: "big.bin", mimeType: "application/octet-stream", buffer: Buffer.alloc(5_000_000, 1) });
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: "Nothing was changed" })).toBeVisible();
  await expect(page.getByText(TOO_MUCH)).toBeVisible();
  await page.getByRole("link", { name: "Go to the console" }).click();
  await expect(page.getByText("Signed in as", { exact: true })).toBeVisible();
});

test("a very long address opens a page in plain words; a long page name is Not here", async ({ page }) => {
  await page.goto("/app/?q=" + "x".repeat(20_000));
  await expect(page.getByText(/That address is too long/)).toBeVisible();
  await page.goto("/app/?q=" + "x".repeat(60_000));
  await expect(page.getByText(/That address is too long/)).toBeVisible();
  await page.goto("/app/?q=" + "x".repeat(150_000));
  await expect(page.getByText(/address or headers may be too long/)).toBeVisible();
  await open(page, "/" + "x".repeat(5_000));
  await expect(page.getByRole("heading", { name: "Not here" })).toBeVisible();
});
