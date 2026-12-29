// The browser safety headers in a real browser: every page of the menu opens
// with nothing held back by the console's own rules, the start page's "Try again" works without a script in the
// button, a script written into a page does not run, and a page on another site cannot show the console in a frame.
// Styles too: a style written into a page does not apply, the small plain
// pages get their look from a file, and a pop-up still holds the page behind it still.
import { expect, test, type Page } from "@playwright/test";
import { menu, open } from "./kit";

type Held = { what: string; where: string };

/** Everything the browser held back on this page because of the console's rules. */
async function watch(page: Page): Promise<Held[]> {
  const held: Held[] = [];
  await page.exposeFunction("heldBack", (h: Held) => { held.push(h); });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) => {
      (window as unknown as { heldBack: (h: Held) => void }).heldBack({ what: e.violatedDirective + " " + e.blockedURI, where: location.pathname });
    });
  });
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) held.push({ what: m.text(), where: page.url() }); });
  return held;
}

test("every page of the menu opens with nothing held back", async ({ page }) => {
  const held = await watch(page);
  await open(page);
  await expect(menu(page).locator('a[href^="/app/p/"]').first()).toBeVisible();   // the tools' pages come in after the console's
  const pages = await menu(page).getByRole("link").evaluateAll((links) => links.map((a) => a.getAttribute("href") || ""));
  const own = [...new Set(pages.filter((p) => p.startsWith("/app/")))];
  expect(own.length).toBeGreaterThan(3);
  for (const path of own) {
    await page.goto(path);
    await expect(menu(page)).toBeVisible();
    await expect(page.getByRole("main")).not.toBeEmpty();
    await page.waitForLoadState("networkidle");
  }
  for (const path of ["/signin/signed-out", "/nowhere", "/app/nowhere"]) {
    await page.goto(path);
    await expect(page.locator("body")).not.toBeEmpty();
  }
  expect(held).toEqual([]);
});

test("every answer the pages ask for says how to keep it safe", async ({ page }) => {
  const missing: string[] = [];
  page.on("response", (r) => {
    if (!r.url().startsWith(new URL(page.url() === "about:blank" ? r.url() : page.url()).origin)) return;
    const h = r.headers();
    const path = new URL(r.url()).pathname;
    const file = /^\/app\/(assets|brand)\//.test(path) && r.status() === 200;
    if (h["x-frame-options"] !== "DENY" || h["x-content-type-options"] !== "nosniff" || !h["referrer-policy"]
      || !/frame-ancestors 'none'/.test(h["content-security-policy"] || "")
      || (file ? !/max-age/.test(h["cache-control"] || "") : h["cache-control"] !== "no-store")) missing.push(`${r.status()} ${path}`);
  });
  await open(page);
  await page.waitForLoadState("networkidle");
  await page.goto("/signin/signed-out");
  expect(missing).toEqual([]);
});

test("the start page's Try again works with no script in the button", async ({ page }) => {
  const held = await watch(page);
  let dropped = 0;
  await page.route(/\/app\/assets\/index-[^/]+\.js$/, (r) => (dropped++ === 0 ? r.abort() : r.continue()));
  await page.goto("/app/");
  const again = page.locator("#starting").getByRole("button", { name: "Try again" });
  await expect(again).toBeVisible();
  expect(await again.getAttribute("onclick")).toBeNull();
  await again.click();
  await expect(menu(page)).toBeVisible();
  expect(held).toEqual([]);
});

test("a script written into a page does not run", async ({ page }) => {
  const held = await watch(page);
  await open(page);
  const ran = await page.evaluate(() => {
    const s = document.createElement("script");
    s.textContent = "window.madeUp = 1";
    document.body.append(s);
    const b = document.createElement("button");
    b.setAttribute("onclick", "window.madeUp = 2");
    document.body.append(b);
    b.click();
    b.remove();
    return (window as unknown as { madeUp?: number }).madeUp;
  });
  expect(ran).toBeUndefined();
  await expect.poll(() => held.length).toBeGreaterThanOrEqual(2);
  expect(held.every((h) => /script-src/.test(h.what))).toBe(true);
});

test("a style written into a page does not apply, and one the app sets itself does", async ({ page }) => {
  const held = await watch(page);
  await open(page);
  const got = await page.evaluate(() => {
    const s = document.createElement("style");
    s.textContent = "#made-up { position: fixed }";
    document.head.append(s);
    const holder = document.createElement("div");
    holder.innerHTML = '<p id="made-up" style="text-decoration: underline">x</p>';
    document.body.append(holder);
    const p = holder.firstElementChild as HTMLElement;
    const written = [getComputedStyle(p).position, getComputedStyle(p).textDecorationLine];
    p.style.textDecorationLine = "overline";  // what the charts and parts do: set from the app's own script
    const set = getComputedStyle(p).textDecorationLine;
    holder.remove();
    s.remove();
    return { written, set };
  });
  expect(got).toEqual({ written: ["static", "none"], set: "overline" });
  await expect.poll(() => held.length).toBeGreaterThanOrEqual(2);
  expect(held.every((h) => /style-src/.test(h.what))).toBe(true);
});

test("the small plain pages get their look from a file", async ({ page }) => {
  const held = await watch(page);
  for (const path of ["/signin/signed-out", "/nowhere"]) {
    await page.goto(path);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.locator("style").count()).toBe(0);
    const look = await page.evaluate(() => { const b = getComputedStyle(document.body); return [b.fontFamily, b.maxWidth, b.lineHeight !== "normal"]; });
    expect(look).toEqual(["system-ui, sans-serif", "512px", true]);
  }
  expect(held).toEqual([]);
});

test("a pop-up holds the page behind it still, with nothing held back", async ({ page }) => {
  const held = await watch(page);
  await open(page);
  const before = await page.locator("style").count();  // the start page's own
  await page.keyboard.press("?");
  await expect(page.getByRole("dialog")).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).overflowY)).toBe("hidden");
  expect(await page.locator("style").count()).toBe(before);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).overflowY)).not.toBe("hidden");
  expect(held).toEqual([]);
});

test("a page on another site cannot show the console in a frame", async ({ page, baseURL }) => {
  await open(page);
  await page.route("http://127.0.0.1:9/", (r) => r.fulfill({ contentType: "text/html",
    body: `<h1>Win a prize</h1><iframe title="inside" src="${baseURL}/app/" width="800" height="600"></iframe>` }));
  await page.goto("http://127.0.0.1:9/");
  await expect(page.getByRole("heading", { name: "Win a prize" })).toBeVisible();
  await page.waitForLoadState("networkidle");
  const inside = page.frameLocator("iframe");
  await expect(inside.getByText("Signed in as", { exact: true })).toHaveCount(0);
  await expect(inside.getByRole("navigation", { name: "Main" })).toHaveCount(0);
  expect(page.frames().filter((f) => f.url().startsWith(baseURL || "-"))).toEqual([]);
});
