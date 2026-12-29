import { expect, test, type Page } from "@playwright/test";
import { TECHNICAL } from "../tests/kit";

// One real tool's look in a throwaway sample console (scripts/tool-look.sh): the tool is plugged in, every tab it lists draws with no technical words
// and no browser errors, its settings page and its request forms open; light, dark and a phone in each. Screenshots
// of each page go to TOOL_SHOTS for a person to look at.

const TOOL = process.env.TOOL_ID || "";
const SHOTS = process.env.TOOL_SHOTS || "tool-shots";
const LOOKS = [
  { name: "light", scheme: "light", width: 1280, height: 800 },
  { name: "dark", scheme: "dark", width: 1280, height: 800 },
  { name: "phone-light", scheme: "light", width: 390, height: 844 },
  { name: "phone-dark", scheme: "dark", width: 390, height: 844 },
] as const;

interface Tool { id: string; name: string; answering: boolean; settings?: boolean;
  tabs: { key: string; label: string; kind: string }[]; request_types: { key: string; label: string; form: string }[] }

async function settled(page: Page) {
  await page.waitForLoadState("networkidle");
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
}

async function plain(page: Page, where: string) {
  const words = await page.getByRole("main").innerText();
  expect(words, `${where} shows technical words`).not.toMatch(TECHNICAL);
  expect(words, `${where} could not draw`).not.toMatch(/could not (draw|be shown|read)|can’t be shown|not plugged in|not answering/i);
}

for (const look of LOOKS) {
  test(`${TOOL || "(TOOL_ID not set)"}: ${look.name}`, async ({ browser }) => {
    test.skip(!TOOL, "scripts/tool-look.sh sets TOOL_ID");
    const context = await browser.newContext({ colorScheme: look.scheme, viewport: { width: look.width, height: look.height } });
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    // Failed loads are judged by their answer below, not by the browser's own line (the first /api/v1/me before the
    // sample sign-in is a 401 on purpose).
    page.on("console", (m) => { if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(m.text()); });
    page.on("response", (r) => {
      const path = new URL(r.url()).pathname;
      // "Not this shape" is an answer: the console asks for a tool's settings in each shape until one fits (contract section 5).
      const quiet = (r.status() === 401 && path === "/api/v1/me") || (r.status() === 404 && /^\/api\/v1\/plugins\/[^/]+\/(settings|settings-page|settings-rows\/page|settings\/page|setup\/screen)$/.test(path));
      if (r.status() >= 400 && !quiet) errors.push(`${r.status()} ${new URL(r.url()).pathname}`);
    });
    const shot = (name: string) => page.screenshot({ path: `${SHOTS}/${TOOL}-${name}-${look.name}.png`, fullPage: true });

    await page.goto("/app/");
    await settled(page);
    const list = await (await page.request.get("/api/v1/plugins")).json();
    const tool: Tool | undefined = list.plugins.find((p: Tool) => p.id === TOOL);
    const refused = (list.registered || []).find((r: { id: string }) => r.id === TOOL);
    expect(tool, `not plugged in: ${JSON.stringify(refused)}`).toBeTruthy();
    expect(tool!.answering).toBe(true);
    await shot("home");
    await plain(page, "Home");

    for (const tab of tool!.tabs) {
      await page.goto(`/app/p/${TOOL}/${tab.key}`);
      await settled(page);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await plain(page, tab.label);
      await shot(tab.key);
    }
    if (tool!.settings) {
      await page.goto(`/app/settings/tools/${TOOL}`);
      await settled(page);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await plain(page, "Settings");
      await shot("settings");
    }
    for (const r of tool!.request_types) {
      const form = await page.request.get(`/api/v1/plugins/${TOOL}/forms/${r.form.slice("/v1/forms/".length)}`);
      expect(form.status(), `${r.label} form`).toBe(200);
    }
    expect(errors, "browser errors").toEqual([]);
    await context.close();
  });
}
