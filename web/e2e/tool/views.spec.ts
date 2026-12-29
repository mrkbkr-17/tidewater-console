import { expect, test } from "@playwright/test";
import { TECHNICAL } from "../tests/kit";

// The lists a tool has beside its tabs (contract section 4, "Views under a tab"): each is opened by its button or link on the tab, stands in the tab's
// place, and its first row opens. A tool without one is left out. Screenshots go to TOOL_SHOTS.

const TOOL = process.env.TOOL_ID || "", SHOTS = process.env.TOOL_SHOTS || "tool-shots";
interface Way { key: string; label: string; open?: string; on?: boolean }

for (const [size, width, height] of [["1280", 1280, 800], ["390", 390, 844]] as const) {
  test(`${TOOL}: the lists beside its tabs, ${size} wide`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto("/app/");
    await page.waitForLoadState("networkidle");
    const list = await (await page.request.get("/api/v1/plugins")).json();
    const tool = list.plugins.find((p: { id: string }) => p.id === TOOL);
    const get = async (open: string) => { const r = await page.request.get(`/api/v1/plugins/${TOOL}/pages/${open.replace("/v1/pages/", "")}`); return r.ok() ? r.json() : null; };
    let seen = 0;
    for (const tab of tool.tabs.filter((t: { kind: string }) => t.kind === "list")) {
      const own = await get(tab.source);
      for (const way of ([...(own?.views || []), ...(own?.links || [])] as Way[]).filter((w) => w.open && !w.on && !w.key.startsWith("long-"))) {
        const doc = await get(way.open!);
        if (doc?.kind !== "list" || !(doc.long || doc.paged || doc.views)) continue;
        seen++;
        await page.goto(`/app/p/${TOOL}/${tab.key}`);
        await page.getByRole("main").locator("a, button").filter({ hasText: new RegExp(`^${way.label}$`) }).first().click();
        await expect(page.getByRole("heading", { level: 1, name: doc.title })).toBeVisible();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        await page.waitForLoadState("networkidle");
        expect(await page.getByRole("main").innerText()).not.toMatch(TECHNICAL);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        await page.screenshot({ path: `${SHOTS}/${way.key}-${size}.png`, fullPage: true });
        const row = doc.rows?.[0];
        if (!row?.open) continue;
        await page.getByRole("button", { name: new RegExp(`: ${row.title}`) }).first().click();
        await expect(page.getByRole("dialog").getByRole("heading").first()).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.screenshot({ path: `${SHOTS}/${way.key}-card-${size}.png` });
      }
    }
    test.skip(!seen, "no list beside its tabs");
    expect(errors).toEqual([]);
  });
}
