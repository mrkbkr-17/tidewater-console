import { defineConfig } from "@playwright/test";
import { launchOptions } from "./browser";

// One real tool's look in a throwaway sample console (scripts/tool-look.sh): no stub tool, one worker.
export default defineConfig({
  testDir: "tool",
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  outputDir: process.env.E2E_OUT || "test-results",
  use: { launchOptions, baseURL: process.env.E2E_BASE, screenshot: "only-on-failure", trace: "retain-on-failure" },
});
