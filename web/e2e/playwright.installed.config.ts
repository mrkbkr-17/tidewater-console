import { defineConfig } from "@playwright/test";
import { launchOptions } from "./browser";

// The console as its package installs it, in a throwaway container (scripts/installed-disconnect.sh): https with the
// certificate the package made, one worker, one story from first run to disconnected.
export default defineConfig({
  testDir: "installed",
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  outputDir: "/out/results",
  use: { launchOptions, baseURL: "https://localhost:21090", ignoreHTTPSErrors: true, viewport: { width: 1280, height: 900 }, screenshot: "only-on-failure", trace: "retain-on-failure" },
});
