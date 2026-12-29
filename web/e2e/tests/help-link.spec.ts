import { expect, test, type Locator, type Page } from "@playwright/test";
import { cardLoaded, countRequests, crowded, faults, ready } from "./canals";
import { card } from "./kit";

// A link beside a field's help (contract section 4): one link to a page of
// AWS's own console, opened in a new window that cannot reach back; an address the console refuses leaves the label as
// plain words. A stand-in Add access form with made-up names is put in place of the sample tool's New lamp form. No
// address outside this machine is asked: AWS's page is answered here by a made-up one.

const shots = process.env.E2E_SHOTS || "";
const shot = async (page: Page, name: string) => { if (shots) await page.screenshot({ path: shots + "/" + name + ".png", animations: "disabled", caret: "hide" }); };
const USERS = "https://us-east-1.console.aws.amazon.com/iam/home#/users";
const LABEL = "Add a user or role in AWS";
const LONG = "Search by name for a group or person in the sign-in list, or a role or user in your AWS account, and then some more words to fill the line. ".repeat(3).trim();
type Link = { label: unknown; url?: unknown };
const form = (who: Link, more: Record<string, Link> = {}, help = "Search by name: a role or user in your account.") => ({ contract: "v1", kind: "form", title: "Add access",
  line: "Choose who can use the files in this bucket and what they can do.",
  fields: [
    { key: "who", label: "Who", kind: "choice", search: true, required: true, placeholder: "Search roles and users", help, help_link: who,
      choices: ["ana-diaz", "data-team", "report-reader"].map((v) => ({ value: v, label: v })) },
    { key: "access", label: "Access", kind: "choice", required: true, default: "read", choices: [{ value: "read", label: "Read" }, { value: "admin", label: "Admin" }] },
    { key: "folder", label: "Folder", kind: "text", help: "Leave empty for the whole bucket." },
    ...Object.entries(more).map(([key, help_link]) => ({ key, label: "Field " + key, kind: "text", help: "Made-up help.", help_link })),
  ],
  submit: { label: "Show the plan", plan: { action: "grant" } } });

async function addAccess(page: Page, doc: object) {
  await page.emulateMedia({ colorScheme: "light" });
  await countRequests(page);
  await page.route((u) => u.pathname === "/api/v1/plugins/lamps/forms/lamp", (r) => r.fulfill({ json: doc }));
  await ready(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).first().click();
  const c = card(page);
  await expect(c.getByLabel(/^Who/)).toBeVisible();
  await cardLoaded(page);
  return c;
}
/** Where a piece is on the screen, and whether all of it is inside the card and the window. */
const placed = (el: Locator) => el.evaluate((e) => {
  const r = e.getBoundingClientRect(), d = e.closest("[role=dialog]")!.getBoundingClientRect();
  return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, inside: r.left >= d.left - 0.5 && r.right <= d.right + 0.5 && r.left >= 0 && r.right <= document.documentElement.clientWidth + 0.5 };
});

for (const [size, width, height] of [["a computer", 1280, 800], ["a phone", 390, 844], ["a small phone", 320, 640]] as const) {
  test("the link is drawn after the help and fits, on " + size + " (" + width + ")", async ({ page }) => {
    await page.setViewportSize({ width, height });
    const c = await addAccess(page, form({ label: LABEL, url: USERS }));
    const link = c.getByRole("link", { name: LABEL });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", USERS);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await expect(c.getByRole("link")).toHaveCount(1);
    // The box is still described by the help alone; the link is in the same field, after the help: beside it or under it.
    await expect(c.getByLabel(/^Who/)).toHaveAttribute("aria-describedby", "pf-who-help");
    const help = await placed(c.locator("#pf-who-help")), at = await placed(link), box = await placed(c.getByLabel(/^Who/));
    expect(at.inside && help.inside, JSON.stringify({ help, at })).toBe(true);
    expect(at.top, "under the box").toBeGreaterThanOrEqual(box.bottom - 0.5);
    expect(at.left >= help.right - 0.5 || at.top >= help.bottom - 0.5, "beside the help or under it: " + JSON.stringify({ help, at })).toBe(true);
    // The help is whole where it fits on its two lines, cut with "more" where it does not (a small phone), as without a link;
    // nothing on the card is cut or crowded.
    const over = await c.locator("#pf-who-help").evaluate((e) => { const t = e.firstElementChild as HTMLElement; return t.scrollHeight - t.clientHeight; });
    await expect(c.locator("#pf-who-help").getByRole("button", { name: "more" }), "\"more\" only where the help does not fit on its two lines").toHaveCount(over > 1 ? 1 : 0);
    if (width >= 390) expect(over, "the help fits on its two lines here").toBeLessThanOrEqual(1);
    expect([...await faults(page), ...await crowded(page)]).toEqual([]);
    console.log("MEASURED " + JSON.stringify({ size, width, help, link: at, beside: at.top < help.bottom - 0.5 }));
    await shot(page, "help-link-" + width);
  });
}

test("pressed, AWS's page opens in a new window that cannot reach back into the console", async ({ page, context }) => {
  // Nothing leaves this machine: the page AWS would send is a made-up one, and every address asked outside is noted.
  const asked: string[] = [];
  await context.route((u) => !["127.0.0.1", "localhost"].includes(u.hostname), (r) => { asked.push(r.request().url()); return r.fulfill({ contentType: "text/html", body: "<title>made up</title><p>A made-up page." }); });
  const c = await addAccess(page, form({ label: LABEL, url: USERS }));
  const [other] = await Promise.all([context.waitForEvent("page"), c.getByRole("link", { name: LABEL }).click()]);
  await other.waitForLoadState();
  expect(other.url()).toBe(USERS);
  expect(asked).toEqual([USERS.split("#")[0]]);
  // Its opener is an empty frame of the console (lib/aws-window.ts): the page around it can be neither read nor sent away.
  expect(await other.evaluate(() => {
    const refused = (f: () => unknown) => { try { f(); return false; } catch { return true; } };
    const o = window.opener as Window;
    return { page: o === o.top, read: refused(() => o.top!.document), sent: refused(() => { o.top!.location.href = "https://example.com/"; }), from: document.referrer };
  })).toEqual({ page: false, read: true, sent: true, from: "" });
  // The console's own page is as it was: the card still open, what was typed still there.
  await expect(c.getByLabel(/^Who/)).toBeVisible();
  expect(page.url()).toContain("/app/p/lamps/lamps");
});

test("addresses the console refuses are plain words, never a link, and nothing is asked of them", async ({ page, context }) => {
  const asked: string[] = [];
  await context.route((u) => !["127.0.0.1", "localhost"].includes(u.hostname), (r) => { asked.push(r.request().url()); return r.abort(); });
  const dialogs: string[] = [];
  page.on("dialog", (d) => { dialogs.push(d.message()); void d.dismiss(); });
  const refused: Record<string, Link> = {
    site: { label: "Another site", url: "https://example.com/iam" },
    alike: { label: "A look-alike", url: "https://console.aws.amazon.com.example.com/iam" },
    script: { label: "A script", url: "javascript:alert(1)" },
    capitals: { label: "A script in capitals", url: " JaVaScRiPt:alert(1)" },
    data: { label: "A data address", url: "data:text/html,<script>alert(1)</script>" },
    http: { label: "Plain http", url: "http://console.aws.amazon.com/iam" },
    same: { label: "From the page's own address", url: "//console.aws.amazon.com/iam" },
    name: { label: "A name before the site", url: "https://console.aws.amazon.com@example.com/" },
    port: { label: "A port", url: "https://console.aws.amazon.com:8443/" },
    number: { label: "A number", url: 7 },
    none: { label: "No address" },
    markup: { label: "<img src=x onerror=alert(2)><a href=https://example.com>markup</a>", url: "https://example.com/" },
  };
  const c = await addAccess(page, form({ label: LABEL, url: USERS }, { ...refused, nolabel: { label: "", url: USERS }, nowords: { label: 7, url: USERS } }));
  // One link on the whole card: the good one. Each refused one shows its label as words.
  await expect(c.getByRole("link")).toHaveCount(1);
  expect(await c.locator("a").count()).toBe(1);
  for (const [key, l] of Object.entries(refused)) {
    const plain = c.locator("#pf-" + key).locator("xpath=..").getByTestId("help-link-plain");
    await expect(plain, key).toHaveText(String(l.label));
    await plain.click();   // pressing the words does nothing
  }
  for (const key of ["nolabel", "nowords"]) await expect(c.locator("#pf-" + key).locator("xpath=..").getByTestId("help-link-plain"), key).toHaveCount(0);
  expect(await c.locator("img").count()).toBe(0);
  expect(await c.evaluate((e) => /javascript:|data:text|example\.com"/i.test(e.innerHTML.replace(/&lt;.*?&gt;/g, "")))).toBe(false);
  expect(await context.pages()).toHaveLength(1);
  expect(dialogs).toEqual([]);
  expect(asked).toEqual([]);
  expect(await faults(page)).toEqual([]);
});

for (const [size, width, height] of [["a computer", 1280, 800], ["a small phone", 320, 640]] as const) {
  test("a long label wraps and long help keeps its \"more\", with nothing cut, on " + size + " (" + width + ")", async ({ page }) => {
    await page.setViewportSize({ width, height });
    const c = await addAccess(page, form({ label: "Add a user or role in AWS and then come back here ".repeat(40) + "Averyveryverylongwordwithnobreaksinitatallanywhere".repeat(6), url: USERS }, {}, LONG));
    const link = c.getByRole("link");
    // At most 80 letters of the label are shown, then dots; the link is inside the card, under the cut help with its "more".
    const words = (await link.locator("span").first().textContent())!;
    expect(words.length).toBe(81);
    expect(words.endsWith("…")).toBe(true);
    const help = c.locator("#pf-who-help");
    await expect(help.getByRole("button", { name: "more" })).toBeVisible();
    const at = await placed(link), h = await placed(help);
    expect(at.inside && h.inside, JSON.stringify({ at, h })).toBe(true);
    expect(at.top, "under the help").toBeGreaterThanOrEqual(h.bottom - 0.5);
    expect([...await faults(page), ...await crowded(page)]).toEqual([]);
    await help.getByRole("button", { name: "more" }).click();
    await expect(help).toContainText(LONG);
    expect((await placed(link)).inside).toBe(true);
    expect([...await faults(page), ...await crowded(page)]).toEqual([]);
    await shot(page, "help-link-long-" + width);
  });
}

test("the stand-in tool's New lamp form shows its link under Room", async ({ page }) => {
  await countRequests(page);
  await ready(page, "/p/lamps/lamps");
  await page.getByRole("button", { name: "New lamp" }).first().click();
  const c = card(page);
  await cardLoaded(page);
  const link = c.getByRole("link", { name: "Open the AWS console" });
  await expect(link).toBeVisible();
  await expect(link).toHaveAttribute("href", "https://console.aws.amazon.com/");
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  await expect(c.getByRole("link")).toHaveCount(1);
  expect([...await faults(page), ...await crowded(page)]).toEqual([]);
  await shot(page, "help-link-new-lamp");
});
