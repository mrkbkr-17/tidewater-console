import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

// Every tab of a tool that is off has the button that turns it on, at the top and in the box. The pages are in the
// shapes that EC2, Redshift and S3 send while they are off; the words and numbers are made up.

const LINKS = [{ key: "how", label: "How it works", open: "/v1/pages/how" }];
const NOTE = [{ panels: [{ kind: "note", key: "turn-on", title: "Not set up yet", line: "Your warehouse shows here." }] }];
const PAGES: Record<string, Record<string, unknown>> = {
  list: { kind: "list", title: "Servers", line: "Amazon EC2 is not turned on yet. To turn it on, press Turn on Amazon EC2.", rows: [], actions: [], empty: "Your servers show here.", links: LINKS, setup_step: "turn-on" },
  summary: { kind: "summary", title: "Amazon EC2", line: "Not turned on.", cards: [], empty: "Your servers show here.", links: LINKS },
  note: { kind: "summary", title: "Costs", line: "Not turned on.", cards: [], board: NOTE, links: LINKS },
  detail: { kind: "detail", title: "Security", status: "Not set up", tone: "idle", facts: [{ label: "Amazon EC2", value: "Not turned on yet" }] },
  zeros: { kind: "summary", title: "Regions", line: "No check has run yet.", cards: [{ label: "Buckets", value: 0 }], actions: [{ key: "new", label: "New bucket", form: "/v1/forms/new", primary: true }] },
};
const TOOL = { id: "ec2", name: "Servers (Amazon EC2)", version: "1", answering: true, section: { label: "Amazon EC2", group: "AWS" }, request_types: [], agents: [],
  now_checks: [], setup_steps: [{ id: "turn-on", title: "Turn on Amazon EC2" }], tabs: Object.keys(PAGES).map((k) => ({ key: k, label: k, kind: PAGES[k].kind, source: `/v1/pages/${k}` })) };
const ME = { person: { id: "o", name: "O" }, roles: ["tidewater_admin"], team_role: "tidewater_admin", product: { name: "Tidewater" }, environment: null, signed_in: true, sample: false, identity: "owner", about: {} };
const world = (mark: Record<string, unknown>, more: Record<string, unknown> = {}) => mockApi({
  "/api/v1/plugins": { plugins: [TOOL], registered: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/setup/steps": { phase: "done", steps: [], waiting: [], current: null, pending: 0 },
  "/api/v1/me": ME, ...Object.fromEntries(Object.entries(PAGES).map(([k, p]) => [`/api/v1/plugins/ec2/pages/${k}`, { ...p, ...mark }])), ...more });
const AT = "/api/v1/settings/aws/tools";
const PAUSED = { tool: "ec2", name: "Servers (Amazon EC2)", step: "turn-on", state: "paused", account: "111122223333", region: "us-east-1", stack: "tidewater-ec2", link: "" };
const main = () => within(screen.getByRole("main"));

beforeEach(() => sessionStorage.setItem("tw_first_run_shown", "1"));
afterEach(() => { vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

describe("a tool that is off", () => {
  it.each(Object.keys(PAGES))("has the button at the top and in the box (%s)", async (tab) => {
    world({ not_set_up: true });
    openAt(`/p/ec2/${tab}`);
    const box = await screen.findByTestId("tool-off");
    expect(box).toHaveTextContent("This page fills in once Amazon EC2 is turned on.");
    expect(within(box).getByRole("link", { name: "Turn on Amazon EC2" })).toHaveAttribute("href", "/app/first-run?step=ec2/turn-on");
    expect(main().getAllByRole("link", { name: "Turn on Amazon EC2" })).toHaveLength(2);
    expect(main().getByText("Amazon EC2 is not turned on yet.")).toBeVisible();
    expect(screen.queryByText(/Operate in the menu|from Servers|From Servers/)).toBeNull();
    expect(screen.queryByRole("button", { name: "New bucket" })).toBeNull();
  });

  it("off for now, with a setup page of its own: the tab stays, with Connect again", async () => {
    world({ off_for_now: true, setup_step: undefined }, { "/api/v1/plugins": { plugins: [{ ...TOOL, setup_steps: undefined, setup_page: true }], registered: [] },
      "/api/v1/setup/tools": { runs: true, tools: { ec2: { on: true, name: "Amazon EC2" } } }, "/api/v1/me": { ...ME, roles: ["reader"], team_role: "" } });
    openAt("/p/ec2/list");
    expect(await screen.findByTestId("tool-off")).toHaveTextContent("Connect it again in Settings, AWS connection.");
  });

  it.each([["on the team, not the owner", { ...ME, runs_setup: false }], ["not on the team", { ...ME, roles: ["reader"], team_role: "" }]])("says who can to someone who may not (%s)", async (_, me) => {
    world({ not_set_up: true }, { "/api/v1/me": me });
    openAt("/p/ec2/list");
    expect(await screen.findByTestId("tool-off")).toHaveTextContent("Sign in with the admin account to turn it on.");
    expect(main().queryByRole("link", { name: "Turn on Amazon EC2" })).toBeNull();
  });
});

describe("a tool that is off for now", () => {
  it("is connected again from its tab", async () => {
    const calls = world({ setup_step: undefined }, { "/api/v1/me": { ...ME, aws_disconnect_page: true }, [AT]: { tools: [PAUSED] },
      [`POST ${AT}/ec2/resume`]: { ...PAUSED, state: "connected", can_pause: true, result: "connected" } });
    openAt("/p/ec2/list");
    const box = await screen.findByTestId("tool-off");
    expect(box).toHaveTextContent("This page fills in once Amazon EC2 is connected again.");
    expect(main().getByText("Amazon EC2 is off for now.")).toBeVisible();
    expect(main().getAllByRole("button", { name: "Connect again" })).toHaveLength(2);
    await userEvent.click(within(box).getByRole("button", { name: "Connect again" }));
    await waitFor(() => expect(JSON.stringify(calls)).toContain("/ec2/resume"));
  });

  it("keeps what was read before, with the button at the top", async () => {
    world({}, { "/api/v1/me": { ...ME, aws_disconnect_page: true }, [AT]: { tools: [PAUSED] } });
    openAt("/p/ec2/zeros");
    expect(await main().findByRole("button", { name: "Connect again" })).toBeVisible();
    expect(await screen.findByText("Buckets")).toBeVisible();   // the button may be there before the page is read
    expect(screen.queryByTestId("tool-off")).toBeNull();
    expect(screen.queryByRole("button", { name: "New bucket" })).toBeNull();
  });

  it("says who can to someone who may not", async () => {
    world({ off_for_now: true, setup_step: undefined }, { "/api/v1/me": { ...ME, roles: ["reader"], team_role: "" } });
    openAt("/p/ec2/list");
    expect(await screen.findByTestId("tool-off")).toHaveTextContent("Connect it again in Settings, AWS connection.");
    expect(screen.queryByRole("button", { name: "Connect again" })).toBeNull();
  });
});
