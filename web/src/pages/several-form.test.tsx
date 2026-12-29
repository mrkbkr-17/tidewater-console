import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { cleanPage } from "@/lib/page-shape";
import type { PlanAnswer } from "@/lib/plugins";
import { forTicked, readDone, readMany, severalForms } from "@/lib/several-form";
import { BACKUP_EMPTY, BACKUP_FORM, BACKUP_PAGE, BACKUP_PLAN, MANY_FORM, MANY_PLAN, NOTHING, TIMES_PAGE } from "@/test/ec2-many-answer";

// The ticks go to a form first, then to one plan (contract section 4, "Several at once, with a form"), with what the EC2 tool's sample answers.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TOOL = { id: "ec2", name: "Servers", version: "1.0.0", answering: true, section: { label: "Servers" }, tabs: [
  { key: "schedules", label: "Schedules", kind: "list", source: "/v1/pages/tab/schedules" }, { key: "backups", label: "Backups", kind: "list", source: "/v1/pages/tab/backups" }],
  request_types: [], agents: [], now_checks: [] };
const tab = (title: string, key: string) => ({ contract: "v1", kind: "list", title, empty: "None.", rows: [{ key: "x", title: "office-hours", status: "2 servers", tone: "ok" }],
  links: [{ key, label: "Set them", open: `/v1/pages/${key}` }] });
const API = "/api/v1/plugins/ec2";
const APPLIED = { status: "differs", message: "1 done, 1 not. web-2: was removed in AWS while you looked. The others are saved.",
  not_done: [{ id: "i-2", name: "web-2", region: "us-east-1", why: "was removed in AWS while you looked" }], result: { found: {}, calls: [] },
  undo_plan: { action: "set-times-several", undo: true, checksum: "sha256:1f" },
  undo_card: { title: "Undo this for 1 server?", will: ["Each server gets back the times it had before, or none."], wont: ["No server is started or stopped now."], confirm_label: "Undo it", notes: [] } };
const TWO = { ...MANY_PLAN, servers: [...MANY_PLAN.servers, { id: "i-2", name: "web-2", region: "us-east-1" }], go_title: "2 servers get these times", confirm_label: "Set times for 2" };

function world(more: Record<string, Answer> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/pages/tab/schedules`]: tab("Schedules", "times"), [`${API}/pages/tab/backups`]: tab("Backups", "backup-times"),
    [`${API}/pages/times`]: TIMES_PAGE, [`${API}/pages/backup-times`]: BACKUP_PAGE,
    [`${API}/forms/ec2_many_times`]: MANY_FORM, [`${API}/forms/ec2_times`]: { ...MANY_FORM, title: "On and off times for orders-api", fields: MANY_FORM.fields.slice(0, 5) },
    [`${API}/forms/ec2_backup_times`]: BACKUP_FORM, [`POST ${API}/plan`]: MANY_PLAN, [`POST ${API}/apply`]: APPLIED, ...more });
}
const sheet = () => within(screen.getByTestId("sheet"));
const bar = () => within(screen.getByRole("group", { name: "What you picked" }));
const press = async (name: string | RegExp) => userEvent.click(await sheet().findByRole("button", { name }));
const all = () => screen.findByRole("checkbox", { name: "Pick every server shown" });
const sent = (calls: { url: string; body: unknown }[], end: string) => calls.filter((c) => c.url.endsWith(end)).map((c) => c.body as Record<string, unknown>);
async function toForm() {
  openAt("/p/ec2/schedules");
  await userEvent.click(await all());
  await userEvent.click(bar().getByRole("button", { name: "Set times" }));
  await sheet().findByText(/Also change the 4 servers/);
}

describe("on and off times for several", () => {
  it("ticks lead to one form, which is told how many, and the keys go with its plan", async () => {
    const calls = world();
    openAt("/p/ec2/schedules");
    expect(await screen.findByText("Tick servers to change several at once.")).toBeInTheDocument();
    await userEvent.click(await all());
    expect(bar().getByText("5 picked")).toBeInTheDocument();
    await userEvent.click(bar().getByRole("button", { name: "Set times" }));
    expect(await sheet().findByText("Not ticked: they keep what they have. One set to Never counts too.")).toBeInTheDocument();
    expect(sheet().getByText("Step 1 of 2")).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith("/forms/ec2_many_times?servers=5&with=4"))).toBe(true);
    await userEvent.click(sheet().getByRole("checkbox", { name: /Also change the 4 servers/ }));
    await press("Continue");
    await sheet().findByText("Step 2 of 2: check it");
    const [body] = sent(calls, "/plan");
    expect(body).toMatchObject({ type: "ec2", action: "set-times-several", several: { keys: TIMES_PAGE.rows.map((r: { key: string }) => r.key) } });
    expect(body.fields).toMatchObject({ times: "nights", replace: true });
    expect(sent(calls, "/apply")).toEqual([]);
  });

  it("the tick goes with Never, as every one of them is then changed", async () => {
    world(); await toForm();
    await userEvent.click(sheet().getByRole("radio", { name: /^Never/ }));
    expect(sheet().queryByText(/Also change the 4 servers/)).toBeNull();
  });

  it("the plan says who gets them and who is left out, each reason once; Back keeps the answers", async () => {
    world(); await toForm();
    await userEvent.click(sheet().getByRole("radio", { name: /^My own times/ }));
    await press("Continue");
    expect(await sheet().findByRole("region", { name: "1 server gets these times" })).toHaveTextContent("orders-api");
    const left = within(sheet().getByRole("region", { name: "4 servers are left out, and nothing changes there" }));
    expect(left.getByText("set to these times already").closest("summary")).toHaveTextContent("2 set to these times already");
    await press("Back");
    expect(await sheet().findByRole("radio", { name: /^My own times/ })).toBeChecked();
  });

  it("a plan for several that needs a name has the box for it", async () => {
    const calls = world({ [`POST ${API}/plan`]: { ...TWO, confirm_name: "north" } }); await toForm();
    await press("Continue");
    await userEvent.type(await sheet().findByLabelText("Type north to confirm"), "north");
    await press("Set times for 2");
    await waitFor(() => expect(sent(calls, "/apply")[0]).toMatchObject({ confirm: "north" }));
  });

  it("nobody left to change: the tool's words and why, with Back", async () => {
    world({ [`POST ${API}/plan`]: NOTHING }); await toForm();
    await press("Continue");
    expect(await sheet().findByText("None of these servers would change.")).toBeInTheDocument();
    expect(sheet().getByText("set to these times already")).toBeInTheDocument();
    await press("Back");
    expect(await sheet().findByText("Step 1 of 2")).toBeInTheDocument();
  });

  it("one that failed is named, and Undo asks first and sends its own plan", async () => {
    let n = 0;
    const calls = world({ [`POST ${API}/plan`]: TWO, [`POST ${API}/apply`]: () => ({ status: 200, body: n++ ? { status: "done", message: "Undone for 1 server. Read back: all as before." } : APPLIED }) });
    await toForm();
    await press("Continue");
    await press("Set times for 2");
    expect(await sheet().findByText("1 done, 1 not.")).toBeInTheDocument();
    expect(sheet().getByRole("region", { name: "1 not done" })).toHaveTextContent("Was removed in AWS while you looked");
    expect(sheet().getByRole("region", { name: "1 done" })).not.toHaveTextContent("web-2");
    expect(screen.queryByRole("group", { name: "What you picked", hidden: true })).toBeNull();
    await press("Undo");
    expect(await sheet().findByText("Each server gets back the times it had before, or none.")).toBeInTheDocument();
    expect(sent(calls, "/apply")).toHaveLength(1);
    await press("Back");
    await press("Undo");
    await press("Undo it");
    expect(await sheet().findByText("Undone for 1 server. Read back: all as before.")).toBeInTheDocument();
    expect(sent(calls, "/apply")[1]).toEqual({ plan: APPLIED.undo_plan });
    expect(sheet().queryByRole("button", { name: "Undo" })).toBeNull();
  });

  it("a refused save keeps the ticks", async () => {
    world({ [`POST ${API}/apply`]: { status: "refused", message: "Nothing was saved. web-2: was removed." } }); await toForm();
    await press("Continue");
    await press("Set times for 1");
    expect(await sheet().findByRole("alert")).toHaveTextContent("Nothing was saved");
    await userEvent.click((await sheet().findAllByRole("button", { name: "Close" })).at(-1)!);
    expect(await screen.findByText("5 picked")).toBeInTheDocument();
  });

  it("a change on the way gets none of the ticked rows, and only the plan for them takes the ticks away", async () => {
    const way = { key: "wake", label: "Wake it", form: "/v1/forms/ec2_wake", then: { type: "ec2", action: "set-times-several", several: { keys: ["kept"] } } };
    const applied: unknown[] = [];
    const calls = world({
      [`${API}/forms/ec2_wake`]: { contract: "v1", kind: "form", title: "Wake it first", fields: [{ key: "why", label: "Why", kind: "text" }], submit: { label: "Go on", plan: { type: "ec2", action: "wake" } } },
      [`POST ${API}/plan`]: (_url: string, body: unknown) => {
        const b = body as { action: string; several?: { keys: string[] } };
        if (b.action === "wake") return { status: 200, body: { status: "planned", plan: { action: "wake" }, summary: ["It wakes up."], confirm_label: "Wake it now" } };
        return b.several?.keys[0] === "kept" ? { status: 200, body: TWO } : { status: 422, body: { error: "One is asleep.", fields: {}, ways: [way] } };
      },
      [`POST ${API}/apply`]: (_url: string, body: unknown) => { applied.push(body); return { status: 200, body: { status: "done", message: "Done." } }; } });
    await toForm();
    await press("Continue");
    await press("Wake it");
    await sheet().findByLabelText(/Why/);
    await press("Go on");
    await press("Wake it now");
    await sheet().findByRole("button", { name: "Set times for 2" });
    expect(sent(calls, "/plan").find((b) => b.action === "wake")).not.toHaveProperty("several");
    expect(applied).toHaveLength(1);
    expect(screen.getByText("5 picked")).toBeInTheDocument();
    await press("Set times for 2");
    await waitFor(() => expect(screen.queryByText("5 picked")).toBeNull());
  });

  it("with one ticked its own form opens, and its row's button does not take the ticks along", async () => {
    const calls = world();
    openAt("/p/ec2/schedules");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Pick orders-api" }));
    await userEvent.click(bar().getByRole("button", { name: "Set times" }));
    await sheet().findByText("Step 1 of 2");
    expect(calls.some((c) => c.url.includes("/forms/ec2_times?region=us-east-1&instance=i-00000000000000001"))).toBe(true);
    await press("Continue");
    await waitFor(() => expect(sent(calls, "/plan")).toHaveLength(1));
    expect(sent(calls, "/plan")[0]).not.toHaveProperty("several");
  });

  it("an older tool sends neither: no ticks and no line", async () => {
    world({ [`${API}/pages/times`]: { ...TIMES_PAGE, several_form: undefined } });
    openAt("/p/ec2/schedules");
    await screen.findByText("orders-api");
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("thousands of rows", () => {
  const rows = Array.from({ length: 1240 }, (_, n) => ({ ...TIMES_PAGE.rows[3], key: `us-east-1:i-${n}`, title: `s-${String(n).padStart(4, "0")}`, pick: { id: `i-${n}`, name: `s-${n}` } }));
  it("the first 200 are picked with one press, and no more than fit", async () => {
    world({ [`${API}/pages/times`]: { ...TIMES_PAGE, rows } });
    openAt("/p/ec2/schedules");
    await userEvent.click(await screen.findByRole("checkbox", { name: "Pick s-0003" }));
    await userEvent.click(bar().getByRole("button", { name: "Pick the first 200" }));
    expect(bar().getByText("200 picked")).toBeInTheDocument();
    expect(bar().queryByRole("button", { name: /^Pick/ })).toBeNull();
    // The 200 rows drawn end with one that is not picked, as s-0003 was there first.
    expect(bar().getByRole("button", { name: "Set times" })).toBeEnabled();
  });
  it("200 long keys fit into one address", () => {
    const long = rows.slice(0, 200).map((r, n) => ({ ...r, key: `ap-southeast-2:i-0${String(n).padStart(16, "0")}` }));
    const [f] = severalForms(cleanPage(BACKUP_PAGE)!);
    expect(`${API}/forms${forTicked(f, long as never).form}`.length).toBeLessThan(8000);
  });
});

describe("backup times, which cannot be saved yet", () => {
  const plan = { [`POST ${API}/plan`]: BACKUP_PLAN };
  it("the list is on the Backups tab; the form gets the keys, and its plan is only shown", async () => {
    const calls = world(plan);
    openAt("/p/ec2/backups");
    expect(await screen.findByRole("heading", { level: 1, name: "Backup times" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /See the permission/ })).toBeInTheDocument();
    await userEvent.click(await all());
    await userEvent.click(bar().getByRole("button", { name: "Set backup times" }));
    await press("Continue");
    expect(calls.some((c) => c.url.endsWith(`/forms/ec2_backup_times?servers=${BACKUP_PAGE.rows.map((r: { key: string }) => r.key).join(",")}`))).toBe(true);
    expect(await sheet().findByRole("alert")).toHaveTextContent("Backup times cannot be saved yet");
    expect(sheet().getAllByText(/cannot be saved yet/)).toHaveLength(1);
    expect(sheet().getByRole("region", { name: "1 changes to Nightly" })).toHaveTextContent("batch-worker");
    expect(sheet().getByRole("region", { name: "4 are left out, and nothing changes there" })).toBeInTheDocument();
    expect(sheet().getByText(/Backups it has now stay, and cost money/)).toBeInTheDocument();
    expect(sheet().queryByRole("button", { name: /Set backups for/ })).toBeNull();
    expect(sent(calls, "/plan")[0]).toMatchObject({ action: "set-backups", servers: BACKUP_FORM.submit.plan.servers });
  });
  it("the permission opens from the plan and leads back to it", async () => {
    world({ ...plan, [`${API}/pages/backup-times/permission`]: { contract: "v1", kind: "detail", title: "The permission this needs", status: "Not added", facts: [{ label: "What it allows", value: "Set or take off one tag." }] } });
    openAt("/p/ec2/backups");
    await userEvent.click(await all());
    await userEvent.click(bar().getByRole("button", { name: "Set backup times" }));
    await press("Continue");
    await press("See the permission");
    expect(await sheet().findByText("Set or take off one tag.")).toBeInTheDocument();
    await press("Back");
    expect(await sheet().findByText("What will happen")).toBeInTheDocument();
  });
  it("without backup times the tab says what to do first", async () => {
    world({ [`${API}/pages/backup-times`]: BACKUP_EMPTY });
    openAt("/p/ec2/backups");
    expect(await screen.findByText("There are no backup times yet.")).toBeInTheDocument();
    expect(screen.getByText("office-hours")).toBeInTheDocument();
    expect(screen.getAllByText(/^AWS takes these backups by itself/)).toHaveLength(1);
    expect(screen.getByRole("button", { name: /How to add them/ })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });
});

describe("answers of another shape", () => {
  const as = (v: object) => v as PlanAnswer;
  it("are read as far as they are sound", () => {
    expect(readMany(as({ status: "planned", plan: {} }))).toBeNull();
    expect(readMany(as({ status: "planned", plan: {}, servers: [null, 3, {}], left_out: "x" }))).toBeNull();
    expect(readDone(as(MANY_PLAN), { status: "accepted" })).toBeUndefined();
    expect(readDone(as(MANY_PLAN), { status: "done", undo_plan: 3 })?.undo).toBeUndefined();
    expect(readDone(as(MANY_PLAN), { status: "done", undo_plan: { a: 1 } })?.undo).toMatchObject({ title: "Undo this?", plan: { a: 1 } });
    expect(cleanPage({ ...TIMES_PAGE, several_form: { key: "x" } })?.several_form).toBeUndefined();
    expect(cleanPage({ ...BACKUP_PAGE, several: { actions: [{ key: "a", label: "A" }] } })?.several?.actions).toEqual([]);
  });
});
