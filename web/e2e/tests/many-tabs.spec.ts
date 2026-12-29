import { expect, test, type Browser, type Page } from "@playwright/test";
import { card, open, plugIn, TECHNICAL } from "./kit";

// Two people, each in a browser of their own, changing the same thing at once. No tab
// messages go between them, as between two computers: the console and the tool must catch it. The second one is told plainly, sees what
// is there now, and nothing is saved over unseen. Each test leaves the console as it found it.
// The stand-in "Kilns (test)" keeps settings and sends no `base`, so it would take any save.

let heat = 900;
const field = { key: "heat", label: "Heat", kind: "number", default: 900 };
const answers: Record<string, (() => unknown) | undefined> = {
  "/v1/plugin.json": () => ({ contract: "v1", id: "kilns", name: "Kilns (test)", version: "0.0.1", section: { label: "Kilns" },
    tabs: [{ key: "kilns", label: "Kilns", who: ["everyone"], page: { kind: "summary", source: "/v1/pages/kilns" } }],
    settings: { sections: [{ key: "fire", label: "Fire", fields: [field] }] } }),
  "/v1/status": () => ({ tone: "ok", line: "All kilns lit.", numbers: [] }), "/v1/needs": () => ({ items: [] }),
  "/v1/pages/kilns": () => ({ contract: "v1", kind: "summary", title: "Kilns", cards: [{ label: "Heat", value: heat }] }),
  "/v1/settings": () => ({ values: { heat } }),
};

plugIn("kilns", (req, res) => {
  let raw = "";
  req.on("data", (c) => { raw += c; });
  req.on("end", () => {
    const answer = answers[(req.url || "").split("?")[0]];
    if (req.method === "PUT") heat = JSON.parse(raw).values.heat;
    res.writeHead(answer ? 200 : 404, { "Content-Type": "application/json" });
    res.end(JSON.stringify(answer ? answer() : { message: "no such page" }));
  });
});

/** The same address in two browsers that share nothing. */
async function both(browser: Browser, path: string, run: (one: Page, two: Page) => Promise<void>) {
  const contexts = [await browser.newContext(), await browser.newContext()];
  try {
    const [one, two] = await Promise.all(contexts.map((c) => c.newPage()));
    await open(one, path);
    await open(two, path);
    await run(one, two);
    for (const p of [one, two]) await expect(p.locator("body")).not.toContainText(TECHNICAL);
  } finally { await Promise.all(contexts.map((c) => c.close())); }
}
const save = (p: Page) => card(p).getByRole("button", { name: "Save", exact: true }).click();
const hall = (p: Page) => p.getByRole("main").getByRole("listitem").filter({ hasText: "Hall" });
const closed = (p: Page) => expect(p.getByRole("dialog")).toHaveCount(0);

test("a tool that would take any save: the second person is told, sees the newer value, and saves on purpose", async ({ browser }) => {
  await both(browser, "/settings/tools/kilns", async (one, two) => {
    for (const [p, to] of [[one, "1000"], [two, "1100"]] as const) {
      await p.getByRole("button", { name: "Edit Fire" }).click();
      await card(p).getByLabel("Heat").fill(to);
    }
    await save(one);
    await closed(one);
    expect(heat).toBe(1000);
    await save(two);
    await expect(card(two).getByTestId("draft-moved")).toContainText("by someone else");
    await expect(card(two).getByLabel("Heat")).toHaveValue("1100");
    expect(heat).toBe(1000);
    await expect(two.getByRole("table", { name: "Fire", includeHidden: true })).toContainText("1000");
    await save(two);
    await closed(two);
    expect(heat).toBe(1100);
  });
  heat = 900;
});

test("Tags: two people edit one rule; the second is told and keeps what they typed", async ({ browser }) => {
  await both(browser, "/settings/tags", async (one, two) => {
    const help = (p: Page) => card(p).getByLabel(/^What it is for/);
    await one.getByRole("button", { name: "Edit cost-center" }).click();
    const before = await help(one).inputValue();
    await two.getByRole("button", { name: "Edit cost-center" }).click();
    await help(one).fill("From the first person");
    await help(two).fill("From the second person");
    await save(one);
    await closed(one);
    await save(two);
    await expect(card(two).getByTestId("draft-moved")).toContainText("by someone else");
    await expect(help(two)).toHaveValue("From the second person");
    await expect(two.getByRole("table", { name: "Your tags", includeHidden: true })).toContainText("From the first person");
    await help(two).fill(before);
    await save(two);
    await closed(two);
  });
});

test("a tool's page: two people open the same plan; the second sees the lamp as it is now and cannot confirm the old plan", async ({ browser }) => {
  await both(browser, "/p/lamps/lamps?open=hall", async (one, two) => {
    for (const p of [one, two]) {
      await card(p).getByRole("button", { name: "Switch on" }).click();
      await expect(card(p).getByLabel("The plan")).toContainText("Switch the hall lamp on");
    }
    const confirm = (p: Page) => card(p).getByRole("button", { name: "Make these changes" });
    await confirm(one).click();
    await expect(card(one)).toContainText("Read back after the change");
    await confirm(two).click();
    await expect(card(two).getByRole("alert")).toContainText("someone switched it after this plan was made");
    await expect(confirm(two)).toHaveCount(0);
    await card(two).getByRole("button", { name: "Make a new plan" }).click();
    await expect(card(two)).toContainText("it is already as asked");
    // The page behind the plan shows the lamp on, so it now offers to switch it off: that also puts the house back.
    await two.keyboard.press("Escape");
    await expect(hall(two)).toContainText("On");
    await hall(two).getByRole("button", { name: /^Hall/ }).click();
    await card(two).getByRole("button", { name: "Switch off" }).click();
    await confirm(two).click();
    await expect(card(two)).toContainText("Read back after the change");
  });
});

test("a form: two people make the same lamp; the second is told and the first one's lamp stays", async ({ browser }) => {
  await both(browser, "/p/lamps/lamps", async (one, two) => {
    for (const p of [one, two]) {
      await p.getByRole("button", { name: "New lamp" }).click();
      await card(p).getByRole("combobox", { name: "Room" }).fill("attic");
      await card(p).getByRole("combobox", { name: "Room" }).press("Enter");
      await card(p).getByRole("button", { name: "Show the plan" }).click();
      await expect(card(p).getByLabel("The plan")).toContainText("Add a lamp in the attic");
    }
    await card(one).getByRole("button", { name: "Make these changes" }).click();
    await expect(card(one)).toContainText("Read back after the change");
    await card(two).getByRole("button", { name: "Make these changes" }).click();
    await expect(card(two).getByRole("alert")).toContainText("has a lamp already");
    await card(two).getByRole("button", { name: "Close" }).last().click();
    await expect(two.getByRole("main")).toContainText("Attic");

    // Removed by the first person while the second has its page open.
    await open(two, "/p/lamps/lamps?open=attic");
    await card(two).getByRole("button", { name: "Switch off" }).click();
    await expect(card(two).getByLabel("The plan")).toBeVisible();
    await open(one, "/p/lamps/lamps?open=attic");
    await card(one).getByRole("button", { name: "Remove" }).click();
    await card(one).getByLabel("Type attic to confirm").fill("attic");
    await card(one).getByRole("button", { name: "Make these changes" }).click();
    await expect(card(one)).toContainText("Read back after the change");
    await card(two).getByRole("button", { name: "Make these changes" }).click();
    await expect(card(two).getByRole("alert")).toContainText("someone removed it");
  });
});

test("two tabs of one browser: a change to a lamp shows in the other tab at once", async ({ page, context }) => {
  await open(page, "/p/lamps/lamps");
  const other = await context.newPage();
  await open(other, "/p/lamps/lamps");
  const turn = async (word: "on" | "off") => {
    await open(page, "/p/lamps/lamps?open=hall");
    await card(page).getByRole("button", { name: `Switch ${word}` }).click();
    await card(page).getByRole("button", { name: "Make these changes" }).click();
    await expect(card(page)).toContainText("Read back after the change");
  };
  await expect(hall(other)).toContainText("Off");
  await turn("on");
  await expect(hall(other)).toContainText("On");
  await turn("off");
  await expect(hall(other)).toContainText("Off");
});
