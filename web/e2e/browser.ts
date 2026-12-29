// How every browser test starts Chromium (the playwright.*.config.ts files here).
//
// One process for all pages. Without this the pinned test browser (Playwright 1.63.0's small Chromium, 153.0.8010.12) crashes
// a page process nearly every time a link opens a new tab, on any page, a bare one too: the new tab begins in one process and moves to
// another, and the one left behind falls over (signal 11 at 0x568). The tab goes on and the test passes; only the count at the
// end of the run tells (scripts/count-crashes.sh). Held by tests/new-tab-crash.spec.ts.
export const launchOptions = { args: ["--renderer-process-limit=1"] };
