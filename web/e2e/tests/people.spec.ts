import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { check } from "./a11y";
import { card } from "./kit";

// Settings > People on a live console with AWS sign-in on, against a made-up S3 tool and made-up people (signin_consoles.py),
// at a computer's and a phone's width. Screenshots go to E2E_SHOTS when it is set.

test.use({ ignoreHTTPSErrors: true, colorScheme: "light" });
const STAND_IN = process.env.E2E_SIGNIN || "";
const shots = process.env.E2E_SHOTS || "";
interface Made { base: string; owner: string; next: string }

async function enter(page: Page, request: APIRequestContext, how = "") {
  const c = await (await request.post(STAND_IN + "/control/people?" + how)).json() as Made;
  await page.context().addCookies([{ name: "tw_console", value: c.owner, url: c.base }]);
  await page.addInitScript(() => sessionStorage.setItem("tw_first_run_shown", "1"));
  return c;
}

for (const width of [1280, 390]) {
  test.describe(`${width} wide`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 900 } });
    /** Nothing sideways, nothing in the way of a screen reader, and a picture. */
    const look = async (page: Page, name: string) => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
      await check(page);
      if (shots) await page.screenshot({ path: `${shots}/${name}-${width}.png`, fullPage: !(await page.getByRole("dialog").count()) });
    };

    test("the group, a person, AWS, and another group for admins after a check", async ({ page, request }) => {
      test.setTimeout(60_000);
      const { base, next } = await enter(page, request);
      await page.goto(base + "/app/settings/people");
      const people = page.getByRole("list", { name: "Everyone", exact: true });
      await expect(people.getByRole("listitem")).toHaveCount(5);
      await expect(people.getByRole("button", { name: /Ana Ruiz/ })).toContainText("Admins");
      await expect(people.getByRole("button", { name: /Dev Patel/ })).toContainText("No longer in the AWS group");
      await expect(page.getByText(/1234567890/)).toHaveCount(0);
      await look(page, "people");
      await people.getByRole("button", { name: /Ben Okafor/ }).click();
      await expect(card(page).getByRole("button", { name: "Sign out now" })).toBeVisible();
      await look(page, "person");
      await card(page).getByRole("button", { name: "Add or remove in AWS" }).click();
      await expect(page.getByRole("heading", { name: "Add or remove someone" })).toBeVisible();
      await look(page, "inaws");
      await page.getByRole("button", { name: "Back to People" }).click();

      await page.getByRole("button", { name: "Use another group" }).click();
      await card(page).getByLabel("Group ID").fill(next);
      await card(page).getByLabel("Group name").fill("Finance");
      await look(page, "change");
      await card(page).getByRole("button", { name: "Next: check that you’re in the group" }).click();
      await expect(page.getByRole("heading", { name: "Check that you’re in the new group" })).toBeVisible();
      await look(page, "check");
      await page.getByRole("button", { name: "Sign in and check" }).click();
      await page.getByRole("button", { name: "Sign in as Robin" }).click();
      await expect(page.getByText("AWS signed you in as Robin Hale (robin@example.com).")).toBeVisible();
      await look(page, "checked");
      await page.getByRole("button", { name: "Use this group" }).click();
      await expect(page.getByText("Finance is the group for admins now.")).toBeVisible();
      await expect(page.getByRole("definition").filter({ hasText: /^Finance$/ })).toBeVisible();
    });

    test("AWS doesn't give the list", async ({ page, request }) => {
      const { base } = await enter(page, request, "read=no");
      await page.goto(base + "/app/settings/people");
      await expect(page.getByText("AWS doesn’t let Tidewater read the groups.")).toBeVisible();
      await expect(page.getByText("4 people")).toBeVisible();
      await expect(page.getByText(/1234567890/)).toHaveCount(0);
      await look(page, "noread");
    });
  });
}
