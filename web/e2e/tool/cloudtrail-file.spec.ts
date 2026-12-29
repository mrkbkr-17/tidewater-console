import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

// CloudTrail's two long lists, cut into pages by the tool, and their files (scripts/tool-look.sh ADDRESS cloudtrail SHOTS cloudtrail-file):
// the words under the button and the rows in the file are those of the whole list, or of what is picked, not of the ten on the screen.
test.skip(process.env.TOOL_ID !== "cloudtrail", "only for the CloudTrail tool");
for (const [tab, pick] of [["changes", /^AWS said no$/], ["risky", /^Expected/]] as const) {
  test(`the file of ${tab} holds what the list does`, async ({ page }) => {
    await page.goto(`/app/p/cloudtrail/${tab}`);
    const box = page.getByTestId("list-download");
    const total = async () => (await (await page.request.get(`/api/v1/plugins/cloudtrail/pages/${tab}${new URL(page.url()).search.replace(/([?&])p\./g, "$1")}`)).json()).paged.total as number;
    const save = async () => {
      const [file] = await Promise.all([page.waitForEvent("download"), box.getByRole("button", { name: "Download as CSV" }).click()]);
      return readFileSync(await file.path(), "utf8").trim().split("\n").length - 1;
    };
    const all = await total();
    await expect(box).toContainText(all === 1 ? "The one here" : `All ${all} `);
    expect(await save()).toBe(all);
    await page.getByRole("button", { name: pick }).click();
    await expect(page).toHaveURL(/p\.show=/);
    const some = await total();
    if (!some) return void await expect(box).toContainText("Nothing to download");
    await expect(box).toContainText(`Only the ${some} `);
    expect(await save()).toBe(some);
  });
}
