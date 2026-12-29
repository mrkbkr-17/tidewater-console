import { expect, test, type Page } from "@playwright/test";
import { faults, outside, unreadable } from "./canals";
import { card, open } from "./kit";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// Who can open it (contract section 4), in a pop-up card at a desk's width and a small phone's:
// counts that filter, search, pages, a row that opens in place, folded parts. The made-up Lamps tool has no such card, so the
// study lamp's page is given one here on its way to the page.

test.use({ trace: "off" });

const LONG = "arn:made-up:house:111122223333:keeper/a-rather-long-name-without-any-space-in-it-for-a-small-phone";
const ROWS = Array.from({ length: 44 }, (_, n) => ({ key: `k${n}`, name: n === 7 ? "night-porter-with-a-rather-long-name-without-spaces" : `Keeper ${n + 1}`, kind: n % 3 ? "person" : "role",
  kind_label: n % 3 ? "(person)" : "(role)", status: n < 4 ? "not_sure" : "can", level: n < 4 ? "Not sure" : n % 5 ? "Read" : "Read/write", tone: n < 4 ? "attention" : "ok",
  partial: n % 5 ? "" : "can't delete", why: n % 2 ? "added_here" : "own_permissions", in: n < 4 ? ["not_sure"] : ["can_open"], reason: n < 4 ? "Might have access" : "Own permissions",
  lines: [{ head: "Read.", text: "Can switch the lamp on. Can't change anything." }], small: LONG, remove: [] }));
const WHO = { version: 1, state: "full", title: "Who can switch this lamp", line: "Press a row to see why.", page_size: 10, rows: ROWS, checked: "Checked today at 2:14 PM.",
  counts: [["can_open", "Can open it", 40], ["can_read", "Can read", 40], ["can_write", "Can write", 0], ["admin", "Admin", 0], ["not_sure", "Not sure", 4]].map(([key, label, value]) => ({ key, label, value })),
  check_again: { label: "Check again", open: "/v1/pages/lamps/study" },
  find: { label: "Find someone", placeholder: "Type a name", kinds: [["all", "Everyone"], ["person", "People"], ["role", "Roles"]].map(([key, label]) => ({ key, label })),
    reasons: [["added_here", "Added here"], ["own_permissions", "Own permissions"]].map(([key, label]) => ({ key, label })), nobody: "Nobody matches.", everyone: "Show everyone" },
  others: "The other 9 can't switch this lamp.", how: { title: "How this was worked out", steps: ["It read the lamp's rules."], end: "It only reads." },
  folded: { title: "Wires and fuses", facts: [{ label: "Fuse", value: "Whole.", details: LONG }] } };

const sound = async (page: Page) => expect([...await faults(page), ...await outside(page), ...await unreadable(page)]).toEqual([]);

for (const [width, height] of [[1280, 800], [320, 640]]) {
  test(`a list of who can open a thing filters, finds, pages and opens in place at ${width} px`, async ({ page }) => {
    await page.route("**/api/v1/plugins/lamps/pages/lamps/study*", async (route) => {
      const answer = await route.fetch();
      await route.fulfill({ response: answer, json: { ...await answer.json(), who: WHO } });
    });
    await open(page, "/p/lamps/lamps");
    await page.setViewportSize({ width, height });
    await page.getByRole("main").getByRole("button", { name: /^Study/ }).click();
    const who = card(page).getByTestId("who");
    await expect(who.getByRole("listitem")).toHaveCount(10);
    await sound(page);
    await who.getByRole("button", { name: "4 Not sure" }).click();
    await expect(who.getByRole("listitem")).toHaveCount(4);
    await who.getByRole("button", { name: "40 Can open it" }).click();
    await who.getByRole("button", { name: "Next" }).click();
    await expect(who.getByText("Showing 11 to 20 of 44: 4 not sure, 40 can open it")).toBeVisible();
    await who.getByLabel("Find someone").first().fill("porter");
    await expect(who.getByRole("listitem")).toHaveCount(1);
    const row = who.getByRole("button", { name: /^night-porter/ });
    await row.focus();
    await page.keyboard.press("Enter");
    await expect(row).toHaveAttribute("aria-expanded", "true");
    await expect(who.getByText(LONG)).toBeVisible();
    await who.getByRole("button", { name: "Wires and fuses" }).click();
    await expect(who.getByText("Whole.")).toBeVisible();
    await sound(page);
    // Escape empties the search box first; the card stays.
    await who.getByLabel("Find someone").first().press("Escape");
    await expect(who.getByRole("listitem")).toHaveCount(10);
  });
}
