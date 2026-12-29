import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { cleanSettings } from "@/lib/tool-settings";

afterEach(() => vi.unstubAllGlobals());

const tool = (id: string, label: string) => ({ plugins: [{ id, name: label, version: "1.0.0", answering: true, section: { label }, tabs: [], request_types: [] }] });
const BASE = { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const plan = { type: "ec2", action: "set-switch", fields: { key: "cleanup", on: true } };
const PAGE = { state: "on", wrong: null, settings: [
  { key: "level", label: "What it may do", value: "look", line: "View. See servers.", why: "" },
  { key: "cleanup", label: "Remove loose disks", value: false, line: "It cannot change them yet.", why: "", button: { label: "Switch on", plan } }] };
const at = (id: string, more: Record<string, Answer>) => mockApi({ ...BASE, "/api/v1/plugins": tool(id, id === "ec2" ? "EC2" : "Moon"),
  [`/api/v1/plugins/${id}/`]: () => ({ status: 404, body: { error: `${id} has no settings.` } }), ...more });

describe("Settings > a tool that answers its own page", () => {
  it("shows the level, and a switch with its plan first", async () => {
    const calls = at("ec2", { "/api/v1/plugins/ec2/settings/page": PAGE,
      "POST /api/v1/plugins/ec2/plan": { status: "planned", title: "Let people remove them?", confirm_label: "Switch on", summary: ["They can then."], notes: [], plan: { a: 1 } } });
    openAt("/settings/tools/ec2");
    expect(await screen.findByText("View")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Switch on: Remove loose disks" }));
    expect(await screen.findByRole("dialog", { name: "Let people remove them?" })).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith("/plan"))!.body).toEqual(plan);
    expect(calls.some((c) => c.url.endsWith("/apply"))).toBe(false);
  });

  it("not turned on: one card and nothing else", async () => {
    at("ec2", { "/api/v1/plugins/ec2/settings/page": { ...PAGE, state: "off" } });
    openAt("/settings/tools/ec2");
    expect(await screen.findByRole("heading", { name: "Amazon EC2 is not turned on yet" })).toBeInTheDocument();
    expect(screen.queryByText("What it may do")).toBeNull();
  });

  it("something is wrong: said in a box, the switches grey, and looked at again on a press", async () => {
    const calls = at("ec2", { "/api/v1/plugins/ec2/settings/page": { ...PAGE, wrong: { title: "Wrong sign-in", line: "Sign in again.", button: "Check again" },
      settings: [{ ...PAGE.settings[1], button: { label: "Switch on", plan, not_now: "Wrong sign-in" } }] } });
    openAt("/settings/tools/ec2");
    expect(await screen.findByRole("alert")).toHaveTextContent("Wrong sign-in");
    expect(screen.getByRole("button", { name: /^Switch on/ })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("again=1"))).toBe(true));
  });

  it("an older tool, which has no such page, still opens without an error", async () => {
    at("ec2", {});
    openAt("/settings/tools/ec2");
    expect(await screen.findByText(/has no settings/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

it("odd answers are read part by part", () => {
  for (const odd of [null, 7, [], { settings: "x", groups: [], rows: {} }, { settings: [null, { key: "a", button: {} }], rows: [null, {}, { id: 3 }] }]) {
    expect(cleanSettings(odd)).toMatchObject({ switches: [] });
  }
});
