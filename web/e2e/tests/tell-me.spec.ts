import { expect, test, type Page } from "@playwright/test";
import { card } from "./kit";

// Settings > Tell me in the sample copy, as usual, empty and with something wrong. Screenshots go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const open = async (page: Page, path: string) => {
  await page.goto("/app" + path);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
};
const look = async (page: Page, name: string) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  if (!name.includes("card")) await page.evaluate(() => scrollTo(0, 0));
  if (shots) await page.screenshot({ path: `${shots}/tell-me-${name}.png`, fullPage: !name.includes("card"), animations: "disabled" });
};
const show = async (page: Page, what: string) => {
  await open(page, "/settings/tell-me");
  const button = page.getByRole("button", { name: what, exact: true });
  await button.click();
  await expect(button).toHaveAttribute("aria-pressed", "true");
};

test.describe.configure({ mode: "serial" });
for (const [size, width, height] of [["1280", 1280, 800], ["390", 390, 844]] as const) {
  test(`Tell me in the sample, ${size} wide`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme: "light" });
    await show(page, "As usual");
    await expect(page.getByText("Email to me@example.com, through mail.example.com")).toBeVisible();
    await expect(page.getByTestId("reads")).toContainText("Tidewater reads AWS even when no page is open: Amazon EC2 and AWS CloudTrail about once an hour, and Amazon Redshift about once a day.");
    await look(page, `normal-${size}`);
    await page.getByRole("link", { name: "Change what" }).click();
    await expect(page.getByTestId("kind")).toHaveCount(8);
    await look(page, `normal-kinds-${size}`);
    await page.getByRole("searchbox", { name: "Search by tool or by what happens" }).fill("disk");
    await expect(page.getByTestId("kind")).toHaveCount(1);
    await page.getByRole("button", { name: "Tell me: A disk is almost full" }).click();
    await expect(card(page).getByTestId("message")).toContainText("Amazon EC2: 1 disk almost full");
    await look(page, `normal-kind-card-${size}`);
    await card(page).getByRole("button", { name: "Yes, tell me" }).click();
    await page.getByRole("button", { name: "Stop: A disk is almost full" }).click();
    await expect(page.getByRole("button", { name: "Tell me: A disk is almost full" })).toBeVisible();
    await open(page, "/settings/tell-me/sent");
    await expect(page.getByRole("status").filter({ hasText: "Showing" })).toContainText("Showing 1 to 8 of 2,316");
    await page.getByRole("button", { name: "Next" }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect(page.getByRole("status").filter({ hasText: "Showing" })).toContainText("Showing 9 to 16");
    await page.goBack();
    await expect(page.getByRole("status").filter({ hasText: "Showing" })).toContainText("Showing 1 to 8");
    await look(page, `normal-sent-${size}`);

    await show(page, "Something is wrong");
    await expect(page.getByText("The last 2 messages could not be sent")).toBeVisible();
    await look(page, `wrong-${size}`);
    await open(page, "/settings/tell-me/kinds");
    await expect(page.getByText("Amazon EC2 does not answer")).toBeVisible();
    await look(page, `wrong-kinds-${size}`);
    await open(page, "/settings/tell-me/sent?show=bad");
    await expect(page.getByTestId("sent")).toHaveCount(2);
    await look(page, `wrong-sent-${size}`);
    await open(page, "/");
    await expect(page.getByTestId("not-told")).toBeVisible();
    await look(page, `wrong-home-${size}`);

    await show(page, "Nothing set up yet");
    await expect(page.getByText("Off: nothing leaves this computer")).toBeVisible();
    await look(page, `empty-${size}`);
    await open(page, "/settings/tell-me/sent");
    await expect(page.getByText("No message has left this computer")).toBeVisible();
    await open(page, "/settings/tell-me/kinds");
    await page.getByRole("button", { name: "Set it up" }).click();
    await look(page, `setup-card-1-${size}`);
    await card(page).getByLabel("Slack").check();
    await card(page).getByLabel("The channel’s address").fill("https://example.com/made-up");
    for (const n of [2, 3, 4]) {
      await card(page).getByRole("button", { name: "Continue" }).click();
      await expect(card(page).getByRole("heading", { name: `step ${n} of 4` })).toBeVisible();
      await look(page, `setup-card-${n}-${size}`);
    }
    await card(page).getByRole("button", { name: "Yes, send this test" }).click();
    await look(page, `setup-card-5-${size}`);
    await card(page).getByRole("button", { name: "It arrived, turn it on" }).click();
    await expect(page.getByTestId("kind")).toHaveCount(8);
    await show(page, "As usual");
  });
}
