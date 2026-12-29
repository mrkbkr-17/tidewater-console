import { cleanup, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";

// Home says "Healthy" and "All fine" only when a tool or an agent said so. The tool and its words are made up.

const READER = { ...ADMIN_ME, person: { id: "jo", name: "Jo Reader" }, roles: ["reader"], team_role: "" };
const KILN = { id: "kiln", name: "Tidewater Kiln", version: "1.0.0", answering: true, section: { label: "Kiln" },
  tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }], request_types: [], agents: [], now_checks: [{ key: "kiln", label: "Kiln" }] };
const PAGE = { contract: "v1", kind: "summary", title: "Kiln", hero: { label: "Pots", value: 3 } };
const NOW = (more: object) => ({ "/api/v1/plugins/now": { lines: [{ plugin: "kiln", label: "Kiln", tone: "ok", line: "All pots fired.", numbers: [], ...more }] } });
const show = (more: Record<string, unknown> = {}, tool: object = KILN) => {
  mockApi({ "/api/v1/plugins": { plugins: [tool], registered: [{ id: "kiln", state: "ok" }], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/plugins/kiln/pages/overview": PAGE, ...more });
  openAt("/");
};
const card = async () => within(await screen.findByLabelText(/^(Lead: )?Kiln$/));
const LEAD = { ...KILN, home: { lead: "overview" } };

beforeEach(() => sessionStorage.setItem("tw_first_run_shown", "1"));
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

describe.each([["a tool's card", KILN], ["the lead card", LEAD]])("%s", (_n, tool) => {
  it.each([["the console team", ADMIN_ME], ["somebody who only looks", READER]])("a tool that never said how it is: Not known, for %s", async (_w, me) => {
    show({ "/api/v1/me": me }, tool);
    expect(await (await card()).findByText("Not known")).toBeVisible();
    expect(screen.queryByText("Healthy")).toBeNull();
  });

  it("Healthy when its Now line or its number says so, also for somebody who only looks", async () => {
    show(NOW({}), tool);
    expect(await (await card()).findByText("Healthy")).toBeVisible();
    cleanup();
    show({ "/api/v1/me": READER, "/api/v1/plugins/kiln/pages/overview": { ...PAGE, hero: { ...PAGE.hero, tone: "ok" } } }, tool);
    expect(await (await card()).findByText("Healthy")).toBeVisible();
  });

  it.each([["not_set_up", "Not set up"], ["off_for_now", "Off for now"]])("somebody who only looks, a page marked %s: %s", async (mark, word) => {
    show({ "/api/v1/me": READER, "/api/v1/plugins/kiln/pages/overview": { ...PAGE, hero: { ...PAGE.hero, tone: "ok" }, [mark]: true } }, tool);
    expect(await (await card()).findByText(word)).toBeVisible();
    expect(screen.queryByText("Healthy")).toBeNull();
  });

  it("Connect AWS still to do: Not set up, whatever the tool says; what is wrong is still said", async () => {
    const setup = { "/api/v1/setup/steps": { phase: "steps", waiting: [], current: null, pending: 1, steps: [{ tool: "kiln", tool_name: "Tidewater Kiln", menu: "Kiln", id: "aws-connect",
      title: "Connect AWS", description: "", skippable: false, fields: [], state: "pending", made: [] }] } };
    show({ ...NOW({}), ...setup }, tool);
    expect(await (await card()).findByText("Not set up")).toBeVisible();
    cleanup();
    show({ ...NOW({ tone: "broken" }), ...setup }, tool);
    expect(await (await card()).findByText("Broken")).toBeVisible();
  });

  it("its numbers could not be read, and nothing else is known", async () => {
    show({ "/api/v1/plugins/kiln/pages/overview": () => ({ status: 502, body: { error: "The tool did not answer." } }) }, tool);
    expect(await (await card()).findByText("Could not be read")).toBeVisible();
  });
});

it("a tool with neither an overview nor a Now line has no pill", async () => {
  show({}, { ...KILN, tabs: [{ key: "pots", label: "Pots", kind: "list", source: "/v1/pages/pots" }] });
  const c = await card();
  await waitFor(() => expect(c.queryByText("Loading…")).toBeNull());
  expect(c.queryByText(/Healthy|Not known/)).toBeNull();
});

describe("the Agents number", () => {
  const row = (key: string, last_run: string | null, tone = "ok") => ({ plugin: "kiln", key, label: key, tone, line: "", last_run, next_run: null });
  const RAN = "2026-12-15T03:00:00Z";
  it.each([
    ["never run", [row("a", null, "idle"), row("b", null)], "Not run yet"],
    ["one never run", [row("a", RAN), row("b", null, "idle")], "1 not run yet"],
    ["one never run, one needs a look", [row("a", RAN, "attention"), row("b", null)], "1 needs a look"],
    ["all ran", [row("a", RAN), row("b", RAN)], "All fine"],
  ])("%s", async (_n, rows, words) => {
    show({ "/api/v1/plugins/agents": { rows } });
    const tile = (await screen.findByText("Agents", { selector: ".kpi-label" })).closest(".kpi-card") as HTMLElement;
    await waitFor(() => expect(tile).toHaveTextContent(words));
    if (words !== "All fine") expect(tile).not.toHaveTextContent("All fine");
  });
});
