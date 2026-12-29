import { expect, test } from "@playwright/test";
import { anyMenu, card, onIphone, open, scrollAt } from "./kit";

// An open pop-up card is there again after Back, Forward and a reload, and the charts over time in it keep their range
// and zoom, and the card is as far down as it was left,
// also the page before inside a list's card when "Back to" it is pressed.
// back-button.spec.ts has the place on the page and the picks on a board.

/** Safari's engine calls a read the page left behind an error of the page; it is none. */
const cutOff = (e: Error) => /^Fetch API cannot load .* due to access control checks\.$/.test(String(e));

test("the charts over time: a reload and Back open the card again with its range and its zoom; closed, it stays closed", async ({ page }) => {
  const errors: string[] = [], sent: string[] = [];
  page.on("pageerror", (e) => { if (!cutOff(e)) errors.push(String(e)); });
  page.on("request", (r) => { if (r.method() !== "GET") sent.push(r.url()); });
  const view = card(page).getByTestId("charts-view");
  const range = (name: string) => view.getByRole("button", { name, exact: true });
  await open(page, "/p/lamps/energy");
  await page.getByRole("button", { name: "Charts over time ›" }).first().click();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await range("7d").click();
  await expect(range("7d")).toHaveAttribute("aria-pressed", "true");
  await expect(view.getByRole("status")).toHaveCount(0);

  await page.reload();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await expect(range("7d")).toHaveAttribute("aria-pressed", "true");
  // The keyboard is in the card, as when it was opened by hand: Tab stays inside it.
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);

  const box = (await view.getByTestId("metric-svg").first().boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(view.getByRole("button", { name: "Reset zoom" })).toBeVisible();
  await expect(view.getByRole("status")).toHaveCount(0);
  const zoomed = await view.getByTestId("charts-window").innerText();
  expect(zoomed).not.toContain("→ now");

  const asked: string[] = [];
  page.on("request", (r) => { if (r.url().includes("/charts?")) asked.push(new URL(r.url()).search); });
  await page.reload();
  await expect(view.getByRole("button", { name: "Reset zoom" })).toBeVisible();
  await expect(view.getByTestId("charts-custom")).toHaveClass(/bg-accent/);
  await expect(view.getByTestId("charts-window")).toHaveText(zoomed);
  await expect(view.getByRole("status")).toHaveCount(0);
  expect(asked.length).toBe(1);                      // the zoomed window alone, not the range first
  expect(asked[0]).toMatch(/^\?from=.+&to=/);

  // Another page of the console, then Back and Forward.
  await page.goto("/app/services");
  await expect(anyMenu(page)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(view.getByTestId("charts-window")).toHaveText(zoomed);
  await page.goForward();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(view.getByRole("button", { name: "Reset zoom" })).toBeVisible();

  // Esc closes it; a reload leaves it closed, and opened by hand it starts afresh.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("kpis")).toHaveCount(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Charts over time ›" }).first().click();
  await expect(range("24h")).toHaveAttribute("aria-pressed", "true");
  await expect(view.getByRole("button", { name: "Reset zoom" })).toHaveCount(0);

  // Left open, then the same page from the menu's address: a new visit has no card.
  await page.goto("/app/p/lamps/energy");
  await expect(page.getByTestId("kpis")).toHaveCount(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
});

test("a card opened from a list's row is there again after a reload and Back", async ({ page }) => {
  await open(page, "/p/lamps/lamps");
  await page.getByRole("main").getByRole("listitem").getByRole("button").first().click();
  await expect(card(page)).toBeVisible();
  const title = await card(page).getByRole("heading").first().innerText();
  await page.reload();
  await expect(card(page).getByRole("heading").first()).toHaveText(title);
  await page.goto("/app/services");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(card(page).getByRole("heading").first()).toHaveText(title);
  // The card grows as its list comes in, and its Close moves with it: a press in that moment misses the button.
  await expect(card(page).getByRole("listitem").first()).toBeVisible();
  await card(page).getByRole("button", { name: "Close" }).click();
  await page.reload();
  await expect(anyMenu(page)).toBeVisible();
  await expect(page.getByRole("main").getByRole("listitem").first()).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

// An agent's Peek: open again while its run is still going, not for a run that has ended.
test("an agent's Peek card is there again after a reload and Back while its run is going; a finished run's is not", async ({ page }) => {
  const errors: string[] = [], sent: string[] = [];
  page.on("pageerror", (e) => { if (!cutOff(e)) errors.push(String(e)); });
  page.on("request", (r) => { if (r.method() !== "GET") sent.push(r.url()); });
  const peek = page.getByRole("dialog", { name: "Peek · Started by hand" });
  const lines = peek.getByRole("list", { name: "What it is doing" }).getByRole("listitem");
  await open(page, "/agents/lamps/lamp-check");
  await page.getByRole("button", { name: /^Peek at .*running now$/ }).click();
  await expect(lines.first()).toBeVisible();

  await page.reload();
  await expect(lines.first()).toBeVisible();
  await expect(peek.getByText(/read again every 2 seconds/)).toBeVisible();
  // The keyboard is in the card, as when it was opened by hand.
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);

  await page.goto("/app/services");
  await expect(anyMenu(page)).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(lines.first()).toBeVisible();
  await page.goForward();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect(lines.first()).toBeVisible();

  // Esc closes it; a reload leaves it closed.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Peek at .*running now$/ })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // A run that has ended, peeked at by hand, is not opened again; the running one, from its row, is.
  await page.getByRole("tab", { name: "Activity" }).click();
  await page.getByRole("button", { name: "Peek at Nightly check" }).click();
  await expect(page.getByRole("dialog", { name: "Peek · Nightly check" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "Peek at Nightly check" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Runs" })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Peek at Started by hand, running now" }).click();
  await expect(lines.first()).toBeVisible();
  await page.reload();
  await expect(lines.first()).toBeVisible();
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
});

test("a card is as far down as it was left after a reload and Back, also one opened at a chart; opened by hand it starts at its top", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => { if (!cutOff(e)) errors.push(String(e)); });
  const view = card(page).getByTestId("charts-view");
  const down = () => view.evaluate((v) => Math.round(v.parentElement!.scrollTop));
  const scrollBy = (y: number) => scrollAt(page, y, card(page));
  if (!onIphone()) await page.setViewportSize({ width: 1280, height: 640 });
  await open(page, "/p/lamps/energy");
  await page.getByRole("button", { name: "Charts over time ›" }).first().click();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  expect(await down()).toBe(0);
  await scrollBy(420);
  await expect.poll(down).toBe(420);

  await page.reload();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await expect.poll(down).toBe(420);
  // Held there, not passed through: nothing moves it once the card is whole.
  await page.waitForTimeout(800);
  expect(await down()).toBe(420);
  // The person's own scroll after it is theirs, and kept in turn.
  await scrollBy(-200);
  await expect.poll(down).toBe(220);
  await page.goto("/app/services");
  await expect(anyMenu(page)).toBeVisible();
  await page.goBack();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await expect.poll(down).toBe(220);
  await page.goForward();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goBack();
  await expect.poll(down).toBe(220);

  // Closed and opened by hand: at its top.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Charts over time ›" }).first().click();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await page.waitForTimeout(300);
  expect(await down()).toBe(0);
  await page.keyboard.press("Escape");

  // Opened at a chart (a health card pressed), the card goes to that chart; scrolled on from there, a reload returns to
  // where one was, not to the chart.
  const last = page.getByTestId("kpis").first().locator("button[aria-haspopup=dialog], button").filter({ hasNotText: "Charts over time" }).last();
  await last.click();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await expect.poll(down).toBeGreaterThan(0);
  const atChart = await down();
  await scrollBy(-150);
  await expect.poll(down).toBe(atChart - 150);
  await page.reload();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await expect.poll(down).toBe(atChart - 150);
  await page.waitForTimeout(800);
  expect(await down()).toBe(atChart - 150);

  // Scrolled back to its very top, a reload and Back leave it there: the chart is not gone to again. The chart it was opened at is still the one marked.
  await scrollBy(-atChart - 400);
  await expect.poll(down).toBe(0);
  await page.reload();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await page.waitForTimeout(800);
  expect(await down()).toBe(0);
  await expect(view.locator('[data-testid="metric-chart"].border-accent')).toHaveCount(1);
  await page.goto("/app/services");
  await expect(anyMenu(page)).toBeVisible();
  await page.goBack();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await page.waitForTimeout(800);
  expect(await down()).toBe(0);
  // Closed and the same health card pressed again: opened by hand, it goes to its chart.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await last.click();
  await expect(view.getByTestId("metric-chart")).toHaveCount(8);
  await expect.poll(down).toBe(atChart);
  expect(errors).toEqual([]);
});

test("inside a list's card, Back to the page before is where that page was left; a further page starts at its top", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => { if (!cutOff(e)) errors.push(String(e)); });
  // The card's scrolling part.
  const down = () => card(page).evaluate((c) => Math.round(Array.from(c.children).find((x) => getComputedStyle(x).overflowY === "auto")!.scrollTop));
  const scrollBy = (y: number) => scrollAt(page, y, card(page));
  const further = card(page).getByRole("button", { name: "How to reach it" });
  const back = card(page).getByRole("button", { name: /^Back to / });
  // A low window, so the row's short page is longer than its card.
  await page.setViewportSize({ width: onIphone() ? 390 : 1280, height: 300 });
  await open(page, "/p/lamps/lamps");
  await page.getByRole("main").getByRole("button", { name: /^Hall/ }).click();   // a lamp's own row, not the button above the list
  await expect(further).toBeVisible();
  expect(await down()).toBe(0);
  await scrollBy(60);
  await expect.poll(down).toBe(60);
  // On a phone the button is then partly under the card's foot, and the press itself would bring it into sight first.
  await further.scrollIntoViewIfNeeded();
  await page.waitForTimeout(100);
  const left = await down();
  expect(left).toBeGreaterThan(40);

  await further.click();
  await expect(back).toBeVisible();
  await expect(card(page).getByTestId("copy-box").first()).toBeVisible();
  expect(await down()).toBe(0);
  await scrollBy(40);
  await expect.poll(down).toBe(40);
  await back.click();
  await expect(further).toBeVisible();
  await expect.poll(down).toBe(left);
  // Held there, not passed through.
  await page.waitForTimeout(800);
  expect(await down()).toBe(left);

  // The further page opened again by hand is at its top; a reload on it, then Back to the row's page: still where it was.
  await further.click();
  await expect(card(page).getByTestId("copy-box").first()).toBeVisible();
  await page.waitForTimeout(300);
  expect(await down()).toBe(0);
  await page.reload();
  await expect(back).toBeVisible();
  await back.click();
  await expect(further).toBeVisible();
  await expect.poll(down).toBe(left);
  expect(errors).toEqual([]);
});

test("Back from a long list that a card made room for shows the page before, not that list again", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => { if (!cutOff(e)) errors.push(String(e)); });
  // The sample has no such list: the kitchen's card is answered with one, as a tool sends it that searches and cuts it itself.
  await page.route(/pages\/lamps\/kitchen(\?|$)/, (r) => r.fulfill({ json: { contract: "v1", kind: "list", title: "Kitchen's hours", empty: "None.",
    columns: [{ key: "title", label: "Hour" }], rows: Array.from({ length: 25 }, (_, n) => ({ key: `h${n}`, title: `Hour ${n + 1}` })),
    long: { source: "/v1/pages/lamps/kitchen", q: "", matched: 50, total: 50, pager: { page: 1, pages: 2, ask: "page", from: 1, to: 25 } } } }));
  const list = page.getByTestId("own-page"), lamps = page.getByRole("main").getByRole("listitem");
  const onLamps = async () => {
    await expect(page).toHaveURL(/\/p\/lamps\/lamps$/);
    await expect(lamps.first()).toBeVisible();
    await page.waitForTimeout(500);   // a card that opens again would lead on to the list within this
    await expect(page).toHaveURL(/\/p\/lamps\/lamps$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  const toList = async () => {
    await lamps.filter({ hasText: "Kitchen" }).getByRole("button").first().click();
    await expect(page).toHaveURL(/\/at\/lamps\/kitchen$/);
    await expect(list.getByText("Hour 1", { exact: true })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  };
  await open(page, "/p/lamps/lamps");
  await toList();
  await page.goBack();
  await onLamps();
  await page.goForward();
  await expect(list.getByText("Hour 1", { exact: true })).toBeVisible();
  // The page's own way back, and the browser's after a reload of the list.
  await list.getByRole("button", { name: "Back to Lamps" }).click();
  await onLamps();
  await toList();
  await page.reload();
  await expect(list.getByText("Hour 1", { exact: true })).toBeVisible();
  await page.goBack();
  await onLamps();
  expect(errors).toEqual([]);
});
