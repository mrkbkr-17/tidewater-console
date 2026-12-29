import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { forgetDrafts, wouldLose } from "@/lib/drafts";

afterEach(() => { vi.unstubAllGlobals(); forgetDrafts(); });

const start = async () => {
  const { calls } = { calls: mockApi({ "/api/v1/me": { ...ADMIN_ME, about: { console: "0.4.0" } }, "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] } }) };
  openAt("/settings/appearance");
  const menu = await screen.findByRole("navigation", { name: "Main" });
  await within(menu).findByRole("link", { name: "Settings" });
  return { calls, menu };
};
const card = () => screen.findByRole("dialog");
const press = (name: string | RegExp) => userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name }));

it("a secret typed into the report itself is taken out in the box, the notice, the email, the copy and GitHub's form", async () => {
  const { menu } = await start();
  await userEvent.click(within(menu).getByRole("button", { name: "Report a bug" }));
  await userEvent.type(within(await card()).getByLabelText("What went wrong?"), "It stops");
  await press("Check the report");
  const report = screen.getByLabelText<HTMLTextAreaElement>("Report"), secret = "Summer2026";
  await userEvent.type(report, `{enter}password: ${secret}`);
  // Still in the box: what would leave now is clean already.
  expect(screen.getByRole("link", { name: "Open my email" }).getAttribute("href")).not.toContain(secret);
  expect(screen.getByRole("dialog").textContent!.replace(report.value, "")).toContain("password: [password or token]");
  await userEvent.tab();
  expect(report.value).toMatch(/password: \[password or token\]$/);
  expect(screen.getByText("Tidewater took this out of your text: password or token.")).toBeInTheDocument();
  // The press counts, but the link is not followed: this browser would leave the page, and the next test needs it.
  document.addEventListener("click", (e) => e.preventDefault(), { once: true, capture: true });
  await userEvent.click(screen.getByRole("link", { name: "Open my email" }));
  expect((await screen.findByRole("link", { name: "report it on GitHub" })).getAttribute("href")).not.toContain(secret);
  expect(screen.getByRole("dialog")).not.toHaveTextContent(secret);
  await press("Done");
});

it("stands right under Settings; the report is written, checked, changed and sent from the person's own email", async () => {
  const { menu } = await start();
  expect([...menu.querySelectorAll("a, button")].slice(-2).map((e) => e.textContent)).toEqual(["Settings", "Report a bug"]);
  await userEvent.click(within(menu).getByRole("button", { name: "Report a bug" }));
  const what = within(await card()).getByLabelText("What went wrong?");
  await press("Check the report");
  expect(what).toHaveAccessibleDescription("Write what went wrong first.");
  await userEvent.type(what, "The colours went back. Mail me at ann@example.com");
  expect(wouldLose()).toBe(true);
  await press("Check the report");
  expect(screen.getByLabelText("Title")).toHaveValue("The colours went back");
  expect(screen.getByText("Tidewater took this out of your text: email address.")).toBeInTheDocument();
  const report = screen.getByLabelText<HTMLTextAreaElement>("Report");
  expect(report.value).toContain("Page: Settings, Appearance\nTidewater console 0.4.0\nBrowser: ");
  for (const never of ["ann@", ADMIN_ME.person!.name, "localhost", "/settings"]) expect(report.value).not.toContain(never);
  await userEvent.clear(report);
  await userEvent.type(report, "Mine");
  // Back and on again keeps the person's own words; closing keeps them too.
  await press("Back");
  await press("Check the report");
  expect(screen.getByLabelText("Report")).toHaveValue("Mine");
  await press("Close");
  await userEvent.click(within(menu).getByRole("button", { name: "Report a bug" }));
  await press("Check the report");
  const email = screen.getByRole("link", { name: "Open my email" });
  expect(email).toHaveAttribute("href", "mailto:bugs@tidewater.tools?subject=The%20colours%20went%20back&body=Mine");
  await userEvent.click(email);
  expect(await screen.findByRole("link", { name: "report it on GitHub" })).toHaveAttribute("href", expect.stringMatching(/issues\/new\?title=The%20colours%20went%20back&body=Mine$/));
  const leaving = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(leaving);
  expect(leaving.defaultPrevented).toBe(false);
  await press("Done");
  expect(wouldLose()).toBe(false);
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await userEvent.click(within(menu).getByRole("button", { name: "Report a bug" }));
  expect(within(await card()).getByLabelText("What went wrong?")).toHaveValue("");
});
