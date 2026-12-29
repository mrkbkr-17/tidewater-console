import { expect, test, type Page, type Route } from "@playwright/test";
import { faults } from "./canals";
import { card, drawn, menu, open } from "./kit";

test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// "Report a bug" opens from its three places, and the person's own email opens filled in. No mail program runs here: the link is read,
// and the press must not make the browser ask whether to leave the page. Pictures go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const picture = async (page: Page, name: string) => { await drawn(page); if (shots) await page.screenshot({ path: `${shots}/${name}.png` }); };
const inCard = (page: Page, name: string) => card(page).getByRole("button", { name });

test("from the menu: written, checked, and handed to the email program", async ({ page }) => {
  const asked: string[] = [];
  page.on("dialog", (d) => { asked.push(d.type()); void d.accept(); });
  await open(page, "/settings/appearance");
  await menu(page).getByRole("button", { name: "Report a bug" }).click();
  await expect(card(page).getByLabel("What went wrong?")).toBeFocused();
  await picture(page, "bug-write");
  await card(page).getByLabel("What went wrong?").fill("The colours went back to Light after I signed in. It is account 1111 2222 3333.");
  await inCard(page, "Check the report").click();
  await expect(card(page).getByLabel("Report")).toHaveValue(/account \[account number\][^]*Page: Settings, Appearance[^]*Browser: /);
  expect(await faults(page)).toEqual([]);
  await picture(page, "bug-check");
  const email = card(page).getByRole("link", { name: "Open my email" });
  expect(new URL((await email.getAttribute("href"))!).searchParams.get("body")).toContain("The colours went back");
  await email.click();
  await expect(card(page).getByText("It isn’t sent until you press Send there.")).toBeVisible();
  await picture(page, "bug-send");
  expect(asked).toEqual([]);
  await inCard(page, "Done").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("from the top bar on a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/app/");
  await expect(page.getByRole("banner").getByRole("button", { name: "Report a bug" })).toBeVisible();
  await picture(page, "bug-phone-bar");
  await page.getByRole("banner").getByRole("button", { name: "Report a bug" }).click();
  await expect(inCard(page, "Check the report")).toBeInViewport();
  expect(await faults(page)).toEqual([]);
  await picture(page, "bug-phone");
});

// Its code did not come, and its code came and broke.
for (const [how, stop, said, again] of [
  ["not-loaded", (route: Route) => route.abort("connectionreset"), "This page could not be loaded", "Reload"],
  ["broken", (route: Route) => route.fulfill({ contentType: "text/javascript", body: 'throw new TypeError("example")' }), "This page didn’t open", "Try again"],
] as const) test(`from the card of a page that failed (${how}), which the report then names`, async ({ page }) => {
  await page.route(/assets\/Tags-[^/]*\.js/, stop);
  await open(page);
  await menu(page).getByRole("link", { name: "Settings" }).click();
  const content = page.locator("#content"), failed = content.getByRole("alert");
  await expect(failed).toContainText(said, { timeout: 20_000 });
  await expect(content.getByRole("heading", { level: 1 })).toHaveText("Tags");
  await expect(failed.getByRole("button", { name: again })).toBeVisible();
  expect(await faults(page)).toEqual([]);
  await picture(page, `bug-failed-${how}`);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await faults(page)).toEqual([]);
  await picture(page, `bug-failed-${how}-phone`);
  await page.setViewportSize({ width: 1280, height: 800 });
  await failed.getByRole("button", { name: "Report a bug" }).click();
  await card(page).getByLabel("What went wrong?").fill("It stays like this.");
  await inCard(page, "Check the report").click();
  await expect(card(page).getByLabel("Report")).toHaveValue(new RegExp(`Error: ${said} \\(\\w+ in Tags\\)`));
});
