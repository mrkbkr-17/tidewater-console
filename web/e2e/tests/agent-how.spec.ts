import { expect, test } from "@playwright/test";
import { open } from "./kit";

// How it works on an agent's page: the agent the console itself ships, the
// sample tool's Lamp check, sends its steps, so it has the tab and the button. An agent whose tool sends none has
// neither: empty-states.spec.ts ("a chat with nothing said, and an agent that never ran").

test("the sample tool's own agent has How it works, as a tab and as a button, with its steps", async ({ page }) => {
  await open(page, "/agents/lamps/lamp-check");
  const main = page.getByRole("main");
  await expect(main.getByRole("tab")).toHaveText(["Summary", "How it works", "Activity"]);
  await main.getByRole("button", { name: "How it works: Lamp check" }).click();
  await expect(page).toHaveURL(/tab=how$/);
  await expect(main.getByRole("tab", { name: "How it works" })).toHaveAttribute("aria-selected", "true");
  await expect(main.getByRole("list", { name: "How it works" }).getByRole("listitem")).toHaveCount(4);
  await expect(main.getByRole("list", { name: "What it never does" }).getByRole("listitem")).toHaveCount(3);
});
