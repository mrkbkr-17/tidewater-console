import { test } from "@playwright/test";
import { everyCard } from "../every-card";
import { startConsole, stopConsole } from "./kit";

// These tests share nothing (each worker has its own console), so they are dealt out over the workers.
test.describe.configure({ mode: "parallel" });

// Every button is pressed, "Got it" on the month's budget too, and the console remembers that: started again, its made-up things are as new
// for the tests after these.
test.afterEach(async () => { await stopConsole(); await startConsole(); });

// Every tab and every card of the sample's own tools, once, wide and on a phone.
for (const [width, height] of [[1280, 900], [390, 844]]) {
  test(`every tab and card of the sample opens at ${width}`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.setViewportSize({ width, height });
    await everyCard(page, ["lamps", "ledger", "ec2", "redshift", "glue"], ["/app/", "/app/settings"]);
  });
}
