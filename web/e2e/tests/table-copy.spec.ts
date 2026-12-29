import { expect, test, type Page } from "@playwright/test";

// An answer still on its way through a test's own route as the test ends would be held against the next test.
test.afterEach(({ page }) => page.unrouteAll({ behavior: "ignoreErrors" }));

// A table selected and copied goes into a spreadsheet as it reads: every table of
// the console, odd text in its cells, on a computer and folded on a phone. Made-up data only.

test.use({ permissions: ["clipboard-read", "clipboard-write"] });

const ODD = ["=HYPERLINK(\"http://example.test\",\"press\")", "+1+cmd|' /C calc'!A0", "-2+3", "@SUM(A1:A9)", "a, \"b\"; c", "\"all quoted\"",
  "one\ntwo", "tab\there", "Zoë 東京 🚰 שלום", "<b>bold</b> & co", "0012", "-5"];
const safe = (t: string) => (/^[=+@]|^-2|^-5,/.test(t) ? "'" + t : t);

async function answer(page: Page, path: string, change: (doc: any) => void) { // eslint-disable-line @typescript-eslint/no-explicit-any
  await page.route((u) => u.pathname === path, async (r) => {
    if (r.request().method() !== "GET") return r.fallback();
    const res = await r.fetch();
    const doc = await res.json();
    change(doc);
    await r.fulfill({ response: res, json: doc });
  });
}

/** The page itself: on a phone the menu is folded away, so it is not waited for. */
const open = (page: Page, path: string) => page.goto("/app" + path);

/** Tab-separated text read as a spreadsheet reads it: a cell that starts with a quote runs to its closing quote. */
function readTsv(text: string): string[][] {
  const rows: string[][] = [[]];
  for (let i = 0; ;) {
    let cell = "";
    if (text[i] === "\"") {
      for (i++; i < text.length; i++) {
        if (text[i] !== "\"") cell += text[i];
        else if (text[i + 1] === "\"") { cell += "\""; i++; } else { i++; break; }
      }
    } else while (i < text.length && text[i] !== "\t" && text[i] !== "\n") cell += text[i++];
    rows[rows.length - 1].push(cell);
    if (i >= text.length) return rows;
    if (text[i++] === "\n") rows.push([]);
  }
}

/** Selects the whole named table, presses Ctrl+C and reads both kinds the clipboard holds, as rows of cells. */
async function copyTable(page: Page, name: string) {
  const table = page.getByRole("table", { name, exact: true });
  await expect(table).toBeVisible();
  await table.evaluate((t) => getSelection()!.selectAllChildren(t));
  await page.keyboard.press("Control+C");
  const { text, html } = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    const doc = new DOMParser().parseFromString(await (await item.getType("text/html")).text(), "text/html");
    doc.querySelectorAll("br").forEach((b) => b.replaceWith("\n"));
    return { text: await navigator.clipboard.readText(), html: [...doc.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent || "")) };
  });
  const rows = readTsv(text.replace(/\r\n/g, "\n"));
  expect.soft(html, "the two kinds say the same").toEqual(rows);
  return rows;
}

for (const [size, width, height] of [["computer", 1280, 900], ["phone", 390, 844]] as const) {
  test("every table copies safe and readable for a spreadsheet (" + size + ")", async ({ page }) => {
    await page.setViewportSize({ width, height });
    await answer(page, "/api/v1/settings/tags", (doc) => {
      doc.rules = ODD.map((t, i) => ({ key: t, rule: i % 2 ? "suggested" : "required", values: i % 2 ? [t, "north"] : [], help: "" }));
    });
    await open(page, "/settings/tags");
    const tags = await copyTable(page, "Your tags");   // Owner, Project and Environment come first, always, and the required ones before the others
    expect.soft(tags[0].slice(0, 4)).toEqual(["Tag", "On the form", "Values", "In AWS now"]);
    expect.soft(tags.slice(4).map((r) => r.slice(0, 3))).toEqual([...ODD.keys()].sort((a, b) => a % 2 - b % 2).map((i) => [ODD[i], i] as const).map(([t, i]) => [safe(t), i % 2 ? "Optional" : "Required", i % 2 ? safe(t + ", north") : "Any value"]));

    await answer(page, "/api/v1/settings/naming", (doc) => {
      const s = doc.services[0];
      doc.services = ODD.map((t, i) => ({ ...s, service: "s" + i, label: t, pattern: t, examples: { project: t, personal: t } }));
    });
    await open(page, "/settings/naming");
    const naming = await copyTable(page, "Naming patterns");
    expect.soft(naming[0].slice(0, 2)).toEqual(["Service", "Pattern"]);
    expect.soft(naming.slice(1).map((r) => r.slice(1, 4))).toEqual(expect.arrayContaining(ODD.map((t) => [safe(t), safe(t), safe(t)])));   // in the order of the services' names
    expect.soft(naming.length).toBe(ODD.length + 2);   // the head, and the pattern of everything else

    await answer(page, "/api/v1/plugins/lamps/settings", (doc) => {
      doc.sections = [{ key: "odd", label: "Odd", fields: ODD.map((_, i) => ({ key: "f" + i, label: "Field " + i, kind: "text" })) }];
      doc.values = Object.fromEntries(ODD.map((t, i) => ["f" + i, t]));
    });
    await open(page, "/settings/tools/lamps");
    expect.soft(await copyTable(page, "Odd")).toEqual([["Setting", "Value"], ...ODD.map((t, i) => ["Field " + i, safe(t)])]);
  });
}

test("one cell copies exactly as it is, and the whole page keeps its words and a safe table", async ({ page }) => {
  await answer(page, "/api/v1/settings/tags", (doc) => { Object.assign(doc.rules.find((r: { key: string }) => r.key === "cost-center"), { key: "=1+1", help: "" }); });
  await open(page, "/settings/tags");
  const cell = page.getByRole("cell", { name: "=1+1", exact: true });
  await cell.evaluate((t) => getSelection()!.selectAllChildren(t));
  await page.keyboard.press("Control+C");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("=1+1");

  await page.keyboard.press("Control+A");
  await page.keyboard.press("Control+C");
  const lines = (await page.evaluate(() => navigator.clipboard.readText())).split(/\r?\n/);
  expect(lines).toContain("Your tags");
  expect(lines.filter((l) => l.startsWith("Tag\tOn the form\tValues\tIn AWS now"))).toHaveLength(1);
  expect(lines.filter((l) => l.startsWith("'=1+1\tRequired"))).toHaveLength(1);
  expect(lines.filter((l) => l.startsWith("="))).toEqual([]);
});
