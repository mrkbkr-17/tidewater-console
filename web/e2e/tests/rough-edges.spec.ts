import { expect, test, type Page } from "@playwright/test";
import { listWith, open, pagesOf, pastSetup, plugIn } from "./kit";

// Three rough edges seen with two tools that are not turned on. The stand-in "Kiln (test)"
// answers as such a tool does: the key of its setup step goes in its status for everyone, on a page only for the console team.
// Screenshots go to E2E_SHOTS when it is set.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true }); };
const STEP = { id: "turn-on", title: "Turn on the kiln", description: "Made up.", endpoint: "/v1/setup/turn-on", skippable: true, fields: [] };
const answers: Record<string, unknown> = {
  "/v1/plugin.json": { contract: "v1", id: "kiln", name: "Kiln (test)", version: "0.0.1", section: { label: "Kiln" }, setup_steps: [STEP],
    tabs: [{ key: "pots", label: "Pots", who: ["everyone"], page: { kind: "list", source: "/v1/pages/pots" } }] },
  "/v1/health": { ok: true },
  "/v1/status": { tone: "idle", line: "The kiln is not turned on yet.", setup_step: "turn-on" },
  "/v1/needs": { items: [] },
  "/v1/pages/pots": { contract: "v1", kind: "list", title: "Pots", rows: [], line: "The kiln is not turned on yet. The console's owner can turn it on.",
    empty: "Your pots show here once the kiln is turned on." },
};

plugIn("kiln", pagesOf(answers));

for (const width of [1280, 390]) {
  test(`a tab of a tool that is off has the button at the top and in the box (${width})`, async ({ page }) => {
    await open(page, "/p/kiln/pots");
    await page.setViewportSize({ width, height: 844 });   // on a phone the menu is folded, and open() looks for it
    const main = page.getByRole("main");
    await expect(main.getByText("Kiln is not turned on yet.", { exact: true })).toBeVisible();
    await expect(main.getByRole("link", { name: "Turn on the kiln" })).toHaveCount(2);
    await expect(main.getByTestId("tool-off").getByRole("link", { name: "Turn on the kiln" })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await shot(page, `tool-off-${width}`);
  });
}

test("Home with no health checks: the icon is grey", async ({ page }) => {
  // From the third tool on, Home reads the pages in one request. Without it each is asked for on its own, where the made-up answer is given.
  await page.route((u) => u.pathname === "/api/v1/plugins/pages", (r) => r.fulfill({ status: 404, json: {} }));
  await page.route(/\/api\/v1\/plugins\/[a-z-]+\/pages\/[a-z-]+$/, (r) => r.fulfill({ json: { contract: "v1", kind: "summary", title: "Buckets" } }));
  await open(page);
  const tile = page.locator(".kpi-card").filter({ hasText: "Health checks passing" });
  await expect(tile).toContainText("No checks reported yet");
  await expect(tile.locator(".kpi-icon > span")).toHaveClass(/text-muted/);
  await shot(page, "home-no-checks");
});

const LEVELS = [["look", "View", "See costs, pots, people, glazes and safety checks. It changes nothing."],
  ["basic", "Look, light and cool, back up (suggested)", "Also light, cool, resting by itself when idle, and keeping copies."],
  ["full", "Manage", "Also shelves and access, loading pots, tidying, queues, safety, restoring."]];
const S = { tool: "kiln", tool_name: "Kiln (test)", id: "turn-on", title: "Turn on the kiln", description: "Made up.", skippable: true, fields: [], state: "pending", made: [] };
const VIEW = { heading: "Turn on the kiln", lead: "Pick what Tidewater may do with it.", continue_label: "Continue", fields: [{ key: "level", label: "What it may do", kind: "choice",
  required: true, default: "basic", options: LEVELS.map(([value, label, hint]) => ({ value, label, hint })) }] };

// On a live console, as the sample has no setup.
test.describe("a setup step", () => {
  test.use({ ignoreHTTPSErrors: true });
  for (const width of [1280, 390]) {
    test(`long choices in a setup step show all their words (${width})`, async ({ page, request }) => {
      await page.setViewportSize({ width, height: 844 });
      const c = await pastSetup(page, request, listWith("kiln", "Kiln (test)", "Kiln"));
      await page.route("**/api/v1/setup/steps", (r) => r.fulfill({ json: { phase: "steps", console_steps: [{ id: "setup-code", state: "done" }, { id: "owner", state: "done" }],
        steps: [S], waiting: [], current: { tool: "kiln", id: "turn-on" }, pending: 1 } }));
      await page.route("**/api/v1/setup/steps/kiln/turn-on", (r) => r.fulfill({ json: { step: S, answer: { status: "waiting", made: [], view: VIEW } } }));
      await page.goto(c.base + "/app/first-run?step=kiln/turn-on");
      const group = page.getByRole("radiogroup", { name: "What it may do" });
      for (const [, label, hint] of LEVELS) for (const words of [label, hint]) {
        const at = group.getByText(words, { exact: true });
        await expect(at).toBeVisible();
        expect(await at.evaluate((e) => e.scrollWidth - e.clientWidth), words).toBeLessThanOrEqual(0);
      }
      await group.getByText("View").click();
      await expect(group.getByRole("radio", { name: /^View/ })).toBeChecked();
      await page.keyboard.press("ArrowDown");
      await expect(group.getByRole("radio", { name: /^Look, light/ })).toBeChecked();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
      await shot(page, `long-choices-${width}`);
    });
  }
});
