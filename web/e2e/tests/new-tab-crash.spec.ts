import { spawnSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { launchOptions } from "../browser";

// The test browser itself, on a bare page: a link opened in a new tab crashes no page process (browser.ts says why it did). Run in a
// program of its own, as what the browser prints is only in Playwright's log. No console here: a crash in this test is never the console's.
const OPEN_TABS = `
  import { createServer } from "node:http";
  import { chromium } from "@playwright/test";
  const server = createServer((_, r) => { r.setHeader("content-type", "text/html"); r.end('<!doctype html><title>bare</title><a href="/two">two</a>'); });
  await new Promise((up) => server.listen(0, "127.0.0.1", up));
  const browser = await chromium.launch(JSON.parse(process.env.LAUNCH));
  for (let n = 0; n < 10; n++) {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("http://127.0.0.1:" + server.address().port + "/one");
    const opens = context.waitForEvent("page");
    await page.getByRole("link").click({ modifiers: ["ControlOrMeta"] });
    await (await opens).getByRole("link").waitFor();
    await context.close();
  }
  await browser.close();
  server.close();
  console.log("10 tabs opened");`;

test("a link opened in a new tab crashes nothing in the test browser", () => {
  const { DEBUG_FILE: _, ...env } = process.env;   // its log comes here, not into the run's own count
  const ran = spawnSync(process.execPath, ["--input-type=module", "-e", OPEN_TABS],
    { env: { ...env, DEBUG: "pw:browser", LAUNCH: JSON.stringify(launchOptions) }, encoding: "utf8", timeout: 25_000 });
  expect(ran.stdout, ran.stderr.slice(-2000)).toContain("10 tabs opened");
  expect(ran.stderr).toContain("<launched>");   // the log is there to read
  expect(ran.stderr.match(/Received signal \d+/g) ?? []).toEqual([]);
});
