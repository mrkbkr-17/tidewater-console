import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { LISTS } from "./costs-lists-answer";

// Sample mode's Project and owner and What changed (tidewater_console/sample_costs_lists.py) send the numbers of costs-lists-answer.ts, from a file beside
// it. This test keeps the two the same; "npx vitest run src/test/sample-costs-lists.test.ts -u" writes the file again.
const FOLDER = "../tidewater_console";

it.skipIf(!existsSync(FOLDER))("sample mode's two long lists of Costs are the ones of these tests", async () => {
  await expect(`${JSON.stringify(LISTS, null, 1)}\n`).toMatchFileSnapshot(`../../${FOLDER}/sample_costs_lists.json`);
});
