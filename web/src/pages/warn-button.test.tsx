import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// `warn: true` on an action and on a plan answer, with a made-up tool, Pumps: drawn red as a
// removal is, with nothing typed, and the plan and the yes unchanged. Without it everything is drawn as before.

afterEach(() => { vi.unstubAllGlobals(); });

const TOOL = {
  id: "pumps", name: "Pumps", version: "1.0.0", answering: true, section: { label: "Pumps" },
  tabs: [{ key: "all", label: "All pumps", kind: "list", source: "/v1/pages/all" }, { key: "board", label: "Board", kind: "summary", source: "/v1/pages/board" }],
  request_types: [], agents: [], now_checks: [],
};
const off = { key: "off", label: "Turn off", plan: { action: "off", pump: "east" } };
const PLAN = { status: "planned", plan: { action: "off", pump: "east", seal: "s1" }, summary: "Turn off the east pump" };

function world(warn: unknown, extra: Record<string, Answer> = {}) {
  const act = { ...off, warn };
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "pumps", name: "Pumps", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 2, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [{ id: "n", title: "Turn off the east pump?", why: "It runs dry.", plugin: "pumps", plugin_name: "Pumps", action: { ...act, label: "Turn it off" } }], total: 1, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/pumps/pages/all/east": { contract: "v1", kind: "detail", title: "East pump", facts: [],
      actions: [{ ...act, primary: true }, { key: "test", label: "Test", plan: { action: "test" } }] },
    "/api/v1/plugins/pumps/pages/all": { contract: "v1", kind: "list", title: "All pumps", empty: "None.",
      actions: [{ ...act, label: "Turn all off", primary: true }],
      rows: [{ key: "east", title: "East pump", status: "On", tone: "ok", open: "/v1/pages/all/east", action: { ...act, label: "Turn east off" } }] },
    "/api/v1/plugins/pumps/pages/board": { contract: "v1", kind: "summary", title: "Board",
      board: [{ panels: [{ kind: "stat", key: "a", label: "Running", value: 1, button: { label: "Stop it", action: act } }] }] },
    "POST /api/v1/plugins/pumps/plan": { ...PLAN, warn },
    "POST /api/v1/plugins/pumps/apply": { status: "done" },
    ...extra,
  });
}
const red = (b: HTMLElement) => b.className.split(" ").includes("text-crit");
const button = (name: string) => screen.findByRole("button", { name });

describe("a button marked as turning something off", () => {
  for (const [warn, is] of [[true, true], [undefined, false], ["yes", false]] as const) {
    it(`warn ${JSON.stringify(warn)}: ${is ? "red" : "as before"} on the page, a row, a card, a board and Needs you`, async () => {
      world(warn);
      const { unmount } = openAt("/p/pumps/all");
      expect(red(await button("Turn all off"))).toBe(is);
      expect(red(await button("Turn east off"))).toBe(is);
      await userEvent.click(screen.getByRole("button", { name: /East pump/ }));
      const sheet = within(await screen.findByTestId("sheet"));
      expect(red(await sheet.findByRole("button", { name: "Turn off" }))).toBe(is);
      expect(red(sheet.getByRole("button", { name: "Test" }))).toBe(false);
      unmount();
      const board = openAt("/p/pumps/board");
      expect(red(await button("Stop it"))).toBe(is);
      board.unmount();
      openAt("/");
      await userEvent.click(await button("Open: Turn off the east pump?"));
      expect(red(await button("Turn it off"))).toBe(is);
    });
  }
});

describe("a plan marked as turning something off", () => {
  it("has a red top line and a red confirm, asks for no name, and sends the plan back as it came", async () => {
    const calls = world(true);
    openAt("/p/pumps/all");
    await userEvent.click(await button("Turn east off"));
    const go = await button("Make these changes");
    expect(red(go)).toBe(true);
    expect(go).toBeEnabled();
    expect(screen.getByTestId("sheet").className).toContain("border-t-crit");
    expect(screen.queryByLabelText(/to confirm/)).toBeNull();
    await userEvent.click(go);
    await waitFor(() => expect(calls).toContainEqual({ url: "/api/v1/plugins/pumps/apply", method: "POST", body: { plan: PLAN.plan } }));
  });

  it("without it, or with anything but true, the confirm is the usual one, whatever the button was", async () => {
    world(true, { "POST /api/v1/plugins/pumps/plan": { ...PLAN, warn: "yes" } });
    openAt("/p/pumps/all");
    await userEvent.click(await button("Turn east off"));
    expect(red(await button("Make these changes"))).toBe(false);
    expect(screen.getByTestId("sheet").className).not.toContain("border-t-crit");
  });

  it("with a name to type as well, the name is still asked for", async () => {
    world(true, { "POST /api/v1/plugins/pumps/plan": { ...PLAN, warn: true, confirm_name: "east" } });
    openAt("/p/pumps/all");
    await userEvent.click(await button("Turn east off"));
    const go = await button("Make these changes");
    expect(go).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Type east to confirm"), "east");
    expect(go).toBeEnabled();
    expect(red(go)).toBe(true);
  });

  it("a plan that answers a Needs you question is red too", async () => {
    world(true, {
      "/api/v1/plugins/needs": { items: [{ id: "q", title: "Stop the east pump?", why: "It runs dry.", plugin: "pumps", plugin_name: "Pumps", choices: [{ key: "yes", label: "Yes", what: "It stops." }, { key: "no", label: "No", what: "It runs on." }] }], total: 1, not_answering: [] },
      "POST /api/v1/plugins/pumps/needs/q/answer": { ...PLAN, status: "plan", warn: true } });
    openAt("/");
    await userEvent.click(await button("Open: Stop the east pump?"));
    await userEvent.click(await button("Answer"));
    expect(red(await button("Make these changes"))).toBe(true);
  });
});
