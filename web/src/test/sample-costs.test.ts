import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { costsAnswer } from "./costs-answer";

// Sample mode's made-up Costs tool (tidewater_console/sample_costs.py) sends the numbers of costs-answer.ts, from a file beside it. This test keeps the
// two the same; after a change in costs-answer.ts, "npx vitest run src/test/sample-costs.test.ts -u" writes the file again.
const FOLDER = "../tidewater_console";

it.skipIf(!existsSync(FOLDER))("sample mode's Costs numbers are the ones of these tests", async () => {
  const data = (address: string) => (costsAnswer(address) as { data: Record<string, unknown> }).data;
  const screens: Record<string, unknown> = {};
  for (const s of ["overview", "idle", "settings", "again", "change", "untagged"]) screens[s] = data(s);
  for (const by of ["tool", "project", "owner"]) {
    screens[`where/${by}`] = data(`where?by=${by}`);
    for (const r of data(`where?by=${by}`).rows as { key: string | null; open: string }[]) screens[`one/${by}/${r.key ?? ""}`] = data(r.open.replace("/v1/pages/", ""));
  }
  // What differs by screen or person is said by the server.
  const { data: _data, screen: _screen, may_change: _may, may_set: _set, may_press: _press, ...head } = costsAnswer("overview")!;
  await expect(`${JSON.stringify({ head, screens }, null, 1)}\n`).toMatchFileSnapshot(`../../${FOLDER}/sample_costs.json`);
});
