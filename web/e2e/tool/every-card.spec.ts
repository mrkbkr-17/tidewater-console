import { test } from "@playwright/test";
import { everyCard } from "../every-card";

// Every tab and every card of one real tool on its own made-up data, once (scripts/tool-look.sh). The Catalog's own tabs stand in the address.
const TOOL = process.env.TOOL_ID || "", LIST = "/app/p/catalog/catalog-list";
test(`every tab and card of ${TOOL || "(TOOL_ID not set)"} opens`, async ({ page }) => {
  test.skip(!TOOL, "scripts/tool-look.sh sets TOOL_ID");
  test.setTimeout(900_000);
  await everyCard(page, [TOOL], TOOL === "catalog" ? [`${LIST}?tab=words`, `${LIST}?tab=missing`] : []);
});
