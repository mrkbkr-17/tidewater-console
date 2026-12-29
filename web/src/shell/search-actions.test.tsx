import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// A tool's actions in Ctrl K, over made-up tools: which are offered, under
// which words, and what picking one opens. The whole way by keyboard is in web/e2e/tests/search-everywhere.spec.ts.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });
beforeEach(() => localStorage.clear());

const tool = (id: string, label: string, tabs: object[], request_types: unknown) =>
  ({ id, name: label, version: "1", answering: true, section: { label }, tabs, request_types });
const listTab = (key: string, find = true) => ({ key, label: key[0].toUpperCase() + key.slice(1), kind: "list", source: "/v1/pages/" + key, find });
const PLUGINS = { plugins: [
  tool("kiln", "Kiln", [listTab("pots"), listTab("shards", false)], [
    { key: "pot", label: "New pot", form: "/v1/forms/pot" },
    { key: "again", label: "Another pot", form: "/v1/forms/pot" },
    { key: "glaze", label: "Order glaze", form: "/v1/forms/glaze" },
    { key: "odd", label: "Odd address", form: "/v1/pages/pots" }, { key: "blank", label: " ", form: "/v1/forms/x" }, null]),
  tool("loom", "Loom", [], "not a list"),
] };
const PAGES = {
  "/api/v1/plugins/kiln/pages/pots": { kind: "list", title: "Pots", status: "Resuming", rows: [{ key: "p1", title: "jug" }], actions: [
    { key: "new", label: "Throw a pot", form: "/v1/forms/pot", primary: true },
    { key: "fire", label: "Fire the kiln", plan: { action: "fire" } },
    { key: "bad", label: "Bad form", form: "https://example.com/" }] },
  "/api/v1/plugins/kiln/pages/shards": { kind: "list", title: "Shards", rows: [], actions: [{ key: "bin", label: "Bin the shards", plan: {} }] },
  "/api/v1/plugins/kiln/forms/glaze": { kind: "form", title: "Order glaze", fields: [{ key: "colour", label: "Colour", kind: "text" }], submit: { label: "Show the plan", plan: {} } },
  "POST /api/v1/plugins/kiln/plan": { status: "planned", plan: { action: "fire" }, summary: "Light the fire" },
};
const BASE = { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, ...PAGES };

async function ctrlK() {
  mockApi({ ...BASE, "/api/v1/plugins": PLUGINS });
  openAt("/");
  await within(screen.getByRole("navigation", { name: "Main" })).findByRole("link", { name: "Kiln" });
  await userEvent.keyboard("{Control>}k{/Control}");
  const box = await screen.findByRole("combobox", { name: /^Search tasks/ });
  await userEvent.type(box, "fire");
  await waitFor(() => expect(screen.getByRole("option", { name: /Fire the kiln/ })).toBeInTheDocument());
  await userEvent.clear(box);
  return box;
}
const actions = () => { const g = screen.queryByRole("group", { name: /^Tasks/ }); return g ? within(g).getAllByRole("option").map((o) => o.textContent) : []; };

describe("a tool's actions in Ctrl K", () => {
  it("a tool that names no tasks is searched as before: one line per form, odd ones and lists not marked find left out", async () => {
    const box = await ctrlK();
    // Before typing it adds nothing of its own under Common tasks.
    expect(screen.queryByRole("group", { name: "Common tasks" })).toBeNull();
    await userEvent.type(box, "kiln");
    await waitFor(() => expect(actions()).toEqual(["Fire the kilnKiln", "New potKiln", "Order glazeKiln"]));
    expect(box).toHaveAttribute("placeholder", "Search tasks, settings, pages and names");
  });

  it("an action is found by the request's words, its button's words and its tool's name", async () => {
    const box = await ctrlK();
    for (const [words, label] of [["new pot", "New pot"], ["throw", "New pot"], ["kiln glaze", "Order glaze"]]) {
      await userEvent.clear(box);
      await userEvent.type(box, words);
      await waitFor(() => expect(actions()).toEqual([label + "Kiln"]));
    }
  });

  it("a form opens over the page the person is on", async () => {
    const box = await ctrlK();
    await userEvent.type(box, "glaze{Enter}");
    const card = await screen.findByRole("dialog", { name: "Order glaze" });
    expect(await within(card).findByLabelText(/Colour/)).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/");
  });

  it("a plan from a busy page waits with its confirm, as its button would", async () => {
    const box = await ctrlK();
    await userEvent.type(box, "fire the{Enter}");
    const card = await screen.findByRole("dialog", { name: "Fire the kiln" });
    expect(await within(card).findByText("Light the fire")).toBeInTheDocument();
    await waitFor(() => expect(within(card).getByRole("button", { name: "Make these changes" })).toBeDisabled());
  });
});
