import { expect, test } from "@playwright/test";
import { writeFileSync } from "node:fs";
import { brokenWords, type Broken } from "../tests/whole-words";

// One real tool with its sample data (scripts/tool-look.sh): on Home, on every tab, in the first card a tab opens
// and in the tool's settings, no word, number or date is broken in the middle, at four widths.

const TOOL = process.env.TOOL_ID || "";
const SHOTS = process.env.TOOL_SHOTS || "tool-shots";
interface Tool { id: string; settings?: boolean; tabs: { key: string; label: string }[] }

for (const width of [320, 390, 768, 1280]) {
  test(`${TOOL || "(TOOL_ID not set)"}: words and numbers stay whole at ${width}`, async ({ browser }) => {
    test.skip(!TOOL, "scripts/tool-look.sh sets TOOL_ID");
    const context = await browser.newContext({ viewport: { width, height: 900 } });
    const page = await context.newPage();
    const broken: (Broken & { where: string })[] = [];
    const look = async (where: string) => {
      await page.waitForLoadState("networkidle");
      await expect(page.getByText(/^Loading.*…$/)).toHaveCount(0);
      await page.evaluate(() => document.fonts.ready);
      broken.push(...(await brokenWords(page)).map((b) => ({ where, ...b })));
    };
    await page.goto("/app/");
    await look("Home");
    const list = await (await page.request.get("/api/v1/plugins")).json();
    const tool: Tool | undefined = list.plugins.find((p: Tool) => p.id === TOOL);
    expect(tool, "not plugged in").toBeTruthy();
    expect(tool!.tabs.length).toBeGreaterThan(0);
    for (const tab of tool!.tabs) {
      await page.goto(`/app/p/${TOOL}/${tab.key}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await look(tab.label);
      const row = page.getByRole("main").locator("li > button, td button.font-semibold").first();
      if (await row.count()) {
        await row.click();
        const card = page.getByRole("dialog");
        if (await card.waitFor({ timeout: 3000 }).then(() => true, () => false)) await look(`${tab.label}, a card`);
      }
    }
    if (tool!.settings) {
      await page.goto(`/app/settings/tools/${TOOL}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await look("Settings");
    }
    await context.close();
    // Which part of the console drew each one, for who mends it.
    if (broken.length) writeFileSync(`${SHOTS}/${TOOL}-broken-${width}.json`, JSON.stringify(broken, null, 1));
    expect(broken.map((b) => `${b.where}: "${b.word}" in "${b.at}"`), "broken in the middle").toEqual([]);
  });
}
