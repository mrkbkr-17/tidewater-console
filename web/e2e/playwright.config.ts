import { defineConfig } from "@playwright/test";
import { launchOptions } from "./browser";

// Browser tests of the console's pages in sample mode. scripts/web-e2e.sh starts the consoles (sample mode, each with its own
// folders, a free port) and runs these in the pinned Playwright image.
// Every test runs in Chromium. The keyboard's focus mark is also walked in Firefox and in Safari's engine (WebKit), which draw
// outlines and clip boxes in their own way; the image holds all three browsers.

// One console for each worker, never shared: a test changes the made-up house, plugs tools in and stops the console. The script gives
// each address and folder as a list with commas, one for each worker. A worker reads this file before any test, and from here on sees
// only its own: E2E_BASE is then the address of its console, for the tests as well.
const OWN = ["E2E_BASE", "E2E_STUB_PORT", "E2E_PLUGINS_DIR", "E2E_SIGNIN", "E2E_CONSOLE_ASK"];
const list = (name: string) => (process.env[name] || "").split(",");
const worker = process.env.TEST_PARALLEL_INDEX;   // not set in the process that starts the workers
if (worker !== undefined) for (const name of OWN) { const all = list(name); if (all.length > 1) process.env[name] = all[Number(worker)]; }

const ports = list("E2E_STUB_PORT").map((p) => p || "21196"), folders = list("E2E_PLUGINS_DIR");

const OTHER_ENGINES = /(focus-ring|first-window)\.spec\.ts$/;   // and which window goes on after AWS: each browser has its own rules for that
const ON_IPHONE = /\/(long-touch|touch|card-back|back-button|card-stays)\.spec\.ts$/;   // trimmed words by touch, and what Back brings back
// 390 by 844, less what Safari's own bars take.
const IPHONE = { viewport: { width: 390, height: 664 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
// The speed tests are left out here: the script runs them after the others, alone.
const LATER = process.env.E2E_LATER === "speed" ? [/\/speed\.spec\.ts$/] : [];

export default defineConfig({
  testDir: "tests",
  testIgnore: LATER,
  // The tests of one file run one after another in one worker, each leaving the house as it found it. A file whose tests share
  // nothing says so itself (mode: "parallel"), and is then dealt out over the workers.
  workers: ports.length,
  fullyParallel: false,
  retries: 0,
  timeout: 30_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: process.env.E2E_OUT || "test-results",
  use: {
    baseURL: process.env.E2E_BASE || "http://127.0.0.1:21190",
    viewport: { width: 1280, height: 800 },
    // A button that is not there fails its test after 15 seconds, not at the test's own end: that is five minutes for a walk over every page.
    actionTimeout: 15_000,
    screenshot: "only-on-failure",
    // Off: a trace is written down for every test, also for one that passes. For one that fails: scripts/web-e2e.sh tests/x.spec.ts --trace on
    trace: "off",
  },
  projects: [
    { name: "chromium", use: { browserName: "chromium", launchOptions } },
    { name: "firefox", use: { browserName: "firefox" }, testMatch: OTHER_ENGINES },
    { name: "webkit", use: { browserName: "webkit" }, testMatch: OTHER_ENGINES },
    // The nearest thing to an iPhone here: Safari's engine with a finger, on a page of its size.
    { name: "iphone", use: { browserName: "webkit", ...IPHONE }, testMatch: ON_IPHONE },
  ],
  webServer: ports.map((port, i) => ({
    command: "node stub-tool.mjs",
    url: `http://127.0.0.1:${port}/control/health`,
    env: { E2E_STUB_PORT: port, E2E_PLUGINS_DIR: folders[i] || "" },
    reuseExistingServer: false,
    stdout: "pipe" as const,
  })),
});
