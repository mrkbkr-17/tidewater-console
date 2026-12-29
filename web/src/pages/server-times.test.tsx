import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// On and off times (contract section 4): the page drawn on the tab, the form, its plan and the save. The answers are shaped as the
// EC2 tool's sample sends them, with made-up servers.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TOOL = { id: "ec2", name: "Servers", version: "1.0.0", answering: true, section: { label: "Servers" },
  tabs: [{ key: "schedules", label: "Schedules", kind: "list", source: "/v1/pages/tab/schedules" }], request_types: [], agents: [], now_checks: [] };
const TAB = { contract: "v1", kind: "list", title: "Schedules", line: "The named times.", empty: "None.",
  rows: [{ key: "schedules:office-hours", title: "office-hours", status: "Mon-fri; 2 servers", tone: "ok" }],
  links: [{ key: "how", label: "How it works", open: "/v1/pages/how" }, { key: "times", label: "Set on and off times", open: "/v1/pages/times" }] };
const FORM = "/v1/forms/ec2_times?region=us-east-1&instance=i-1";
const row = (key: string, title: string, times: string, status: string, actions: object[]) => ({ key, title, status, tone: "ok", cells: { times, region: "us-east-1" },
  facets: { times: times === "None" ? "No times" : "With times" }, actions });
const TIMES = { contract: "v1", kind: "list", title: "On and off times", line: "Its disk and everything on it stay.", empty: "No servers.",
  head: { check: { text: "1 waits for a yes", tone: "attention" } },
  board: [{ panels: [{ kind: "stat", key: "w", label: "With times", value: "1", line: "of 2 servers. 1 without times." }] }],
  search: { placeholder: "Search by name or region" }, noun: { one: "server", many: "servers" },
  columns: [{ key: "title", label: "Server" }, { key: "times", label: "On and off times" }, { key: "status", label: "Next" }],
  filters: [{ key: "times", label: "Times", values: ["With times", "No times"], as: "chips" }],
  rows: [row("a", "orders-api", "None", "Runs until somebody stops it", [{ key: "set-times", label: "Set times", form: FORM }]),
    row("b", "export-worker", "Mon, on 09:00, off 17:00 (UTC)", "Waits for an admin's yes", [
      { key: "say-yes", label: "Say yes", plan: { type: "ec2", action: "times-on", instance: "i-2" } }, { key: "set-times", label: "Change", form: FORM }])] };
const clock = Array.from({ length: 24 }, (_, h) => ({ value: `${String(h).padStart(2, "0")}:00`, label: `${String(h).padStart(2, "0")}:00` }));
const own = { group: "My own times", more: false };
const TIMES_FORM = { contract: "v1", kind: "form", title: "On and off times for orders-api", line: "The disk is still paid for while the server is off.", fields: [
  { key: "times", label: "When it is on", kind: "choice", required: true, default: "nights", more: false, choices: [
    { value: "nights", label: "Off every night and weekend: on Monday to Friday from 08:00 to 18:00 (suggested)" },
    { value: "own", label: "My own times: pick the days and the hours" }, { value: "never", label: "Never: it runs until somebody stops it" }] },
  { key: "days", label: "On these days", kind: "choices", default: ["mon", "tue", "wed", "thu", "fri"], ...own, group_line: "These three count only with \"My own times\".",
    choices: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => ({ value: d.toLowerCase(), label: d })) },
  { key: "on", label: "Start at", kind: "choice", default: "08:00", choices: [{ value: "none", label: "I start it myself" }, ...clock], ...own },
  { key: "off", label: "Stop at", kind: "choice", default: "18:00", choices: clock, ...own },
  { key: "time_zone", label: "Time zone", kind: "choice", default: "UTC", search: true, group: "Time zone", more: false, choices: ["UTC", "Europe/Berlin"].map((z) => ({ value: z, label: z })) }],
  submit: { label: "Continue", plan: { type: "ec2", action: "set-times", instance: "i-1", region: "us-east-1" } } };
const SEALED = { action: "set-times", checksum: "sha256:0f" };
const PLAN = { status: "planned", plan: SEALED, title: "On and off times for orders-api", summary: ["What will happen", "- Monday to Friday."], confirm_label: "Set these times",
  will: ["Monday to Friday, on 08:00, off 18:00 (UTC).", "An admin has to say yes first."], wont: ["Nothing happens to the server right now."], undo: "Open this again and pick Never.",
  technical: ["Kept in Tidewater on this computer, not in AWS."], notes: ["Its tag stays."], confirm_name: null, week: [], apply: "/v1/apply" };

function world(more: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "ec2", name: "Servers", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/ec2/pages/tab/schedules": TAB, "/api/v1/plugins/ec2/pages/times": TIMES, "/api/v1/plugins/ec2/forms/ec2_times": TIMES_FORM,
    "POST /api/v1/plugins/ec2/plan": PLAN, "POST /api/v1/plugins/ec2/apply": { status: "done", message: "Saved, read back. It stops tonight at 18:00 (UTC)." }, ...more });
}
const open = () => openAt("/p/ec2/schedules");
const sheet = () => within(screen.getByTestId("sheet"));
async function form() {
  await userEvent.click(await screen.findByRole("button", { name: /^Set times/ }));
  return within(await screen.findByRole("radiogroup", { name: "When it is on" }));
}

describe("the tab with a page of on and off times", () => {
  it("draws that page first and the tab's own list under it, without the link to it", async () => {
    world(); open();
    expect(await screen.findByRole("heading", { level: 1, name: "On and off times" })).toBeInTheDocument();
    expect(screen.getByTestId("check-pill")).toHaveTextContent("1 waits for a yes");
    expect(screen.getByRole("button", { name: /^Say yes/ })).toBeInTheDocument();
    expect(screen.getByRole("searchbox", { name: /name or region/ })).toBeInTheDocument();
    const rest = within(screen.getByTestId("tab-rest"));
    expect(rest.getByText("office-hours")).toBeInTheDocument();
    expect(rest.getByRole("button", { name: "How it works" })).toBeInTheDocument();
    expect(rest.queryByRole("button", { name: "Set on and off times" })).toBeNull();
  });

  it("keeps the tab's own part when the page cannot be read", async () => {
    world({ "/api/v1/plugins/ec2/pages/times": () => ({ status: 502, body: { error: { message: "Servers did not answer." } } }) }); open();
    expect(await screen.findByText("office-hours")).toBeInTheDocument();
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("is as before with an older tool, which sends no such link", async () => {
    const calls = world({ "/api/v1/plugins/ec2/pages/tab/schedules": { ...TAB, links: [TAB.links[0]] } }); open();
    expect(await screen.findByRole("heading", { level: 1, name: "Schedules" })).toBeInTheDocument();
    expect(screen.queryByTestId("tab-rest")).toBeNull();
    expect(calls.some((c) => c.url.includes("pages/times"))).toBe(false);
  });

  it("opens a row of the tab's own list that the address names", async () => {
    world(); openAt("/p/ec2/schedules?open=schedules:office-hours");
    expect(await screen.findByRole("heading", { level: 1, name: "Schedules" })).toBeInTheDocument();
    expect(screen.queryByText("Not in this list")).toBeNull();
  });
});

describe("the form of on and off times", () => {
  it("shows days and hours only with one's own times, and the week follows", async () => {
    world(); open();
    const kinds = await form();
    expect(kinds.getByRole("radio", { name: /^Off every night and weekend/ })).toBeChecked();
    expect(kinds.getByText("Suggested")).toBeInTheDocument();
    expect(screen.queryByTestId("own-times")).toBeNull();
    expect(screen.getByTestId("week")).toHaveAccessibleName("When it is on: Mon 08:00 to 18:00, Tue 08:00 to 18:00, Wed 08:00 to 18:00, Thu 08:00 to 18:00, Fri 08:00 to 18:00, Sat off, Sun off");
    await userEvent.click(kinds.getByRole("radio", { name: /^My own times/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Sat" }));
    await userEvent.selectOptions(screen.getByLabelText("Start at"), "09:00");
    expect(screen.getByTestId("week").getAttribute("aria-label")).toMatch(/Sat 09:00 to 18:00, Sun off/);
    await userEvent.selectOptions(screen.getByLabelText("Start at"), "none");
    expect(screen.queryByTestId("week")).toBeNull();
    expect(screen.getByText(/It stops at 18:00 and stays off until you press Start/)).toBeInTheDocument();
    await userEvent.click(kinds.getByRole("radio", { name: /^Never/ }));
    expect(screen.queryByTestId("own-times")).toBeNull();
    expect(screen.queryByRole("combobox", { name: /Time zone/ })).toBeNull();
  });

  it("says what is wrong and does not go on", async () => {
    world(); open();
    const kinds = await form();
    await userEvent.click(kinds.getByRole("radio", { name: /^My own times/ }));
    await userEvent.selectOptions(screen.getByLabelText("Start at"), "18:00");
    expect(screen.getByText("The on and off time are the same. Change one of them.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
    for (const d of ["Mon", "Tue", "Wed", "Thu", "Fri"]) await userEvent.click(screen.getByRole("checkbox", { name: d }));
    expect(screen.getByText("Pick at least one day.")).toBeInTheDocument();
    await userEvent.click(kinds.getByRole("radio", { name: /^Never/ }));
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("shows the plan in three parts, goes back with the answers, and saves the plan as it came", async () => {
    const calls = world(); open();
    const kinds = await form();
    await userEvent.click(kinds.getByRole("radio", { name: /^My own times/ }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Fri" }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await sheet().findByRole("region", { name: "What will happen" })).toHaveTextContent("An admin has to say yes first.");
    expect(calls.find((c) => c.url.endsWith("/plan"))!.body).toEqual({ ...TIMES_FORM.submit.plan,
      fields: { times: "own", days: ["mon", "tue", "wed", "thu"], on: "08:00", off: "18:00", time_zone: "UTC" } });
    expect(sheet().getByRole("region", { name: "What will not change" })).toHaveTextContent("Nothing happens to the server right now.");
    expect(sheet().getByRole("region", { name: "To undo" })).toHaveTextContent("pick Never");
    expect(sheet().getByText("Its tag stays.")).toBeInTheDocument();
    expect(sheet().queryByLabelText("The plan")).toBeNull();
    await userEvent.click(sheet().getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("radio", { name: /^My own times/ })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Fri" })).not.toBeChecked();
    expect(calls.some((c) => c.url.endsWith("/apply"))).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await userEvent.click(await sheet().findByRole("button", { name: "Set these times" }));
    expect(await sheet().findByText(/It stops tonight at 18:00/)).toBeInTheDocument();
    await waitFor(() => expect(calls.filter((c) => c.url.endsWith("/apply")).map((c) => c.body)).toEqual([{ plan: SEALED }]));
  });

  it("puts a tool's reason beside its field, and drops it with the field", async () => {
    world({ "POST /api/v1/plugins/ec2/plan": () => ({ status: 422, body: { error: "Check the times.", fields: { off: "Pick a time to stop." } } }) }); open();
    const kinds = await form();
    await userEvent.click(kinds.getByRole("radio", { name: /^My own times/ }));
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(screen.getByLabelText("Stop at")).toHaveAccessibleDescription("Pick a time to stop."));
    await userEvent.click(kinds.getByRole("radio", { name: /^Never/ }));
    expect(screen.queryByText("Pick a time to stop.")).toBeNull();
  });

  it("draws a form with one more field as every form", async () => {
    world({ "/api/v1/plugins/ec2/forms/ec2_times": { ...TIMES_FORM, fields: [...TIMES_FORM.fields, { key: "why", label: "Why", kind: "text" }] } }); open();
    await form();
    expect(screen.queryByTestId("week")).toBeNull();
    expect(screen.queryByText("Step 1 of 2")).toBeNull();
    expect(screen.getByText("These three count only with \"My own times\".")).toBeInTheDocument();
  });
});
