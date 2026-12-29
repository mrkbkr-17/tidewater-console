import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { BUSY_FAST } from "@/lib/busy";

// Resize on the Redshift warehouse page. The console draws the
// tool's own page, so the Resize button is an action the tool sends: a form (nodes, node type, classic), then the
// resize plan (tidewater-redshift 70a6b29: size now and after, hourly cost, downtime, connections, the monthly cap
// check), then confirm. Every reply here is made up in the shapes that tool sends; nothing reaches AWS.

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

const TOOL = {
  id: "redshift", name: "Redshift warehouse", version: "0.6.0", answering: true, section: { label: "Data" },
  tabs: [{ key: "redshift-warehouse", label: "Warehouse details", kind: "detail", source: "/v1/pages/warehouse" }],
  request_types: [], agents: [], now_checks: [],
};
const STOP = { key: "stop", label: "Stop (pause)", plan: { type: "tidewater-redshift", action: "stop" }, primary: true };
const RESIZE = { key: "resize", label: "Resize", form: "/v1/forms/resize",
  undo: "Resize back to 2 nodes the same way; your data stays in place." };
const warehouse = (status: string, extra: Record<string, unknown> = {}) => ({
  contract: "v1", kind: "detail", title: "Warehouse sample-wh", status, tone: "ok",
  facts: [{ label: "Size", value: "2 nodes of ra3.xlplus" }, { label: "Spend this month", value: "$41.20 of $100" }],
  actions: [STOP, RESIZE], ...extra,
});
const FORM = {
  contract: "v1", kind: "form", title: "Resize the warehouse",
  fields: [
    { key: "nodes", label: "Nodes", kind: "number", required: true, default: 2, help: "Now 2 nodes. Elastic: 1 to 4." },
    { key: "node_type", label: "Node type", kind: "choice", required: true, default: "ra3.xlplus",
      choices: [{ value: "ra3.xlplus", label: "ra3.xlplus" }, { value: "ra3.4xlarge", label: "ra3.4xlarge" }] },
    { key: "classic", label: "Classic resize (read-only for hours)", kind: "check" },
  ],
  submit: { label: "Show the plan", plan: { type: "tidewater-redshift", action: "resize" } },
};
// The sealed plan, as tw-redshift's plan_resize sends it (made-up numbers; the checksum is not a real one).
const sealed = (nodes: number, method: "elastic" | "classic") => ({
  kind: "tidewater-redshift/resize", version: 1, created_by: "tidewater-redshift", action: "resize", region: "us-east-1",
  account_id: "made-up-account", target: "sample-wh", method, warehouse_kind: "provisioned",
  calls: [{ service: "redshift", operation: "ResizeCluster", params: { ClusterIdentifier: "sample-wh", NumberOfNodes: nodes, Classic: method === "classic" } }],
  before: { cluster_status: "available", node_type: "ra3.xlplus", nodes: 2 },
  expected: { cluster_status: "available", node_type: "ra3.xlplus", nodes },
  cost: { currency: "USD", rate_per_hour_now: 2.17, rate_per_hour_after: 4.34, rate_change_per_hour: 2.17, hours_this_month: 19,
    pace_percent: 4.6, spent_this_month: 41.2, month_end_at_this_pace: 61.0, month_end_if_left_running: 2100.0, cap: 100, ok: true,
    reason: "Ends the month near $61 of the $100 cap at this pace." },
  impact: { downtime: "About 10 to 15 minutes.", connections: "Open connections are dropped; running queries are cancelled.",
    after: "Queries may be slower while data moves.", downtime_minutes: [10, 15] },
  notes: [], checksum: "sha256:" + "0".repeat(64),
});
const ELASTIC = {
  status: "planned", plan: sealed(4, "elastic"), action: "resize",
  summary: ["Resize sample-wh: 2 → 4 nodes of ra3.xlplus (elastic)", "Hourly cost: $2.17 → $4.34 (+$2.17)", "Spend so far: $41.20; month end at this pace: $61 of $100"],
  notes: ["Down about 10 to 15 minutes, then data moves in the background; queries may be slower for a while.",
    "Open connections are dropped and running queries are cancelled."],
  cost: "About $4.34 an hour after the resize, up $2.17. This month ends near $61 of the $100 cap at this pace.",
  confirm_label: "Resize to 4 nodes",
};
const CLASSIC = {
  ...ELASTIC, plan: sealed(4, "classic"),
  summary: ["Resize sample-wh: 2 → 4 nodes of ra3.xlplus (classic)"],
  notes: ["Read-only for hours (up to a day or more with a lot of data), then down a few minutes at the switch."],
  confirm_name: "sample-wh",
};
const OVER_CAP = { status: "refused", message: "A bigger size would end the month near $160, over the $100 cap. Nothing was planned or changed." };

const WAREHOUSE = "/api/v1/plugins/redshift/pages/warehouse";
const PLAN = "POST /api/v1/plugins/redshift/plan";
const APPLY = "POST /api/v1/plugins/redshift/apply";
function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "redshift", name: "Redshift warehouse", state: "ok", reasons: [], version: "0.6.0", address: null, tabs: 1, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [WAREHOUSE]: warehouse("Available"),
    "/api/v1/plugins/redshift/forms/resize": FORM,
    [PLAN]: ELASTIC,
    [APPLY]: { status: "done", result: { read_back: { nodes: 4, node_type: "ra3.xlplus" } } },
    ...extra,
  });
}
const inTurn = (...bodies: unknown[]) => { let n = 0; return () => ({ body: bodies[Math.min(n++, bodies.length - 1)] }); };
const posts = (calls: Call[], end: string) => calls.filter((c) => c.method === "POST" && c.url.endsWith(end));
const reads = (calls: Call[], path: string) => calls.filter((c) => c.method === "GET" && c.url === path).length;
const main = () => within(screen.getByRole("main"));
const sheet = () => within(screen.getByTestId("sheet"));
const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens the warehouse page, presses Resize, sets the size and asks for the plan. */
async function planResize(nodes = "4", classic = false) {
  openAt("/p/redshift/redshift-warehouse");
  await userEvent.click(await main().findByRole("button", { name: "Resize" }));
  const form = within(await screen.findByRole("form", { name: "Resize the warehouse" }));
  const box = form.getByLabelText("Nodes");
  await userEvent.clear(box);
  await userEvent.type(box, nodes);
  if (classic) await userEvent.click(form.getByLabelText("Classic resize (read-only for hours)"));
  await userEvent.click(form.getByRole("button", { name: "Show the plan" }));
}

describe("the Resize button on the warehouse page", () => {
  it("sits beside Stop and opens the tool's resize form with the size now", async () => {
    const calls = api();
    openAt("/p/redshift/redshift-warehouse");
    const resize = await main().findByRole("button", { name: "Resize" });
    expect(main().getByRole("button", { name: "Stop (pause)" })).toBeEnabled();
    expect(resize).toBeEnabled();
    await userEvent.click(resize);
    const form = within(await screen.findByRole("form", { name: "Resize the warehouse" }));
    expect(form.getByLabelText("Nodes")).toHaveValue("2");
    expect(form.getByText("Now 2 nodes. Elastic: 1 to 4.")).toBeInTheDocument();
    expect(form.getByLabelText("Classic resize (read-only for hours)")).not.toBeChecked();
    // Opening the form plans nothing.
    expect(posts(calls, "/plan")).toHaveLength(0);
  });

  it("the form's answers go to the tool's resize plan; the card shows cost first, the plan, its notes and undo", async () => {
    const calls = api();
    await planResize("4");
    expect(await sheet().findByLabelText("The plan")).toHaveTextContent("Resize sample-wh: 2 → 4 nodes of ra3.xlplus (elastic)");
    expect(posts(calls, "/plan")[0].body).toEqual({ type: "tidewater-redshift", action: "resize", fields: { nodes: 4, node_type: "ra3.xlplus", classic: false } });
    expect(sheet().getByTestId("plan-cost")).toHaveTextContent("About $4.34 an hour after the resize, up $2.17.");
    expect(sheet().getByLabelText("The plan")).toHaveTextContent("Hourly cost: $2.17 → $4.34 (+$2.17)");
    const notes = sheet().getByRole("list", { name: "Notes" });
    expect(notes).toHaveTextContent("Down about 10 to 15 minutes");
    expect(notes).toHaveTextContent("Open connections are dropped and running queries are cancelled.");
    // The action's undo line comes with it through the form (it was lost before this job).
    expect(sheet().getByText("Resize back to 2 nodes the same way; your data stays in place.")).toBeInTheDocument();
    expect(sheet().getByRole("button", { name: "Resize to 4 nodes" })).toBeEnabled();
    expect(posts(calls, "/apply")).toHaveLength(0);
  });

  it("confirm sends the sealed plan back exactly as it came, then says it is done and reads the page again", async () => {
    const calls = api();
    await planResize("4");
    const before = reads(calls, WAREHOUSE);
    await userEvent.click(await sheet().findByRole("button", { name: "Resize to 4 nodes" }));
    await sheet().findByText("Done. Read back after the change: as planned.");
    expect(posts(calls, "/apply")).toHaveLength(1);
    expect(posts(calls, "/apply")[0].body).toEqual({ plan: sealed(4, "elastic") });
    await waitFor(() => expect(reads(calls, WAREHOUSE)).toBeGreaterThan(before));
  });

  it("Cancel on the plan changes nothing", async () => {
    const calls = api();
    await planResize("4");
    await userEvent.click(await sheet().findByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(posts(calls, "/apply")).toHaveLength(0);
  });

  it("classic asks for the warehouse's name typed back before it can be confirmed", async () => {
    const calls = api({ [PLAN]: CLASSIC });
    await planResize("4", true);
    expect(posts(calls, "/plan")[0].body).toEqual({ type: "tidewater-redshift", action: "resize", fields: { nodes: 4, node_type: "ra3.xlplus", classic: true } });
    const confirm = await sheet().findByRole("button", { name: "Resize to 4 nodes" });
    expect(confirm).toBeDisabled();
    expect(sheet().getByRole("list", { name: "Notes" })).toHaveTextContent("Read-only for hours");
    await userEvent.type(sheet().getByLabelText("Type sample-wh to confirm"), "sample-wh");
    expect(confirm).toBeEnabled();
    await userEvent.click(confirm);
    await waitFor(() => expect(posts(calls, "/apply")).toHaveLength(1));
    expect(posts(calls, "/apply")[0].body).toEqual({ plan: sealed(4, "classic"), confirm: "sample-wh" });
  });
});

describe("when the tool says no", () => {
  it("a bigger size over the monthly cap is refused in amber, with nothing to confirm", async () => {
    const calls = api({ [PLAN]: OVER_CAP });
    await planResize("8");
    const alert = await sheet().findByRole("alert");
    expect(alert).toHaveTextContent(/over the \$100 cap/);
    expect(alert).toHaveAttribute("data-tone", "warn");
    expect(sheet().queryByRole("button", { name: /Resize to|Make these changes/ })).toBeNull();
    expect(posts(calls, "/apply")).toHaveLength(0);
  });

  it("a size the tool cannot plan is shown by the Nodes field, and nothing is planned", async () => {
    const calls = api({ [PLAN]: () => ({ status: 422, body: { error: "Redshift warehouse: check the size.", fields: { nodes: "a whole number from 1 to 128" } } }) });
    await planResize("0");
    const form = within(await screen.findByRole("form", { name: "Resize the warehouse" }));
    expect(await form.findByText(/a whole number from 1 to 128/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Resize to 4 nodes" })).toBeNull();
    expect(posts(calls, "/apply")).toHaveLength(0);
  });

  it("AWS refusing the elastic resize at confirm is amber and says to plan again as classic", async () => {
    api({ [APPLY]: { status: "refused", message: "AWS refused the elastic resize; nothing changed. Plan again with Classic resize." } });
    await planResize("4");
    await userEvent.click(await sheet().findByRole("button", { name: "Resize to 4 nodes" }));
    const alert = await sheet().findByRole("alert");
    expect(alert).toHaveTextContent(/Plan again with Classic resize/);
    expect(alert).toHaveAttribute("data-tone", "warn");
    expect(sheet().queryByText("Done. Read back after the change: as planned.")).toBeNull();
  });

  it("the cap checked again at confirm (a 4xx) is amber, not broken", async () => {
    api({ [APPLY]: () => ({ status: 422, body: { error: "Redshift warehouse: this month's spend has reached the cap since the plan was made; nothing changed." } }) });
    await planResize("4");
    await userEvent.click(await sheet().findByRole("button", { name: "Resize to 4 nodes" }));
    const alert = await sheet().findByRole("alert");
    expect(alert).toHaveTextContent(/reached the cap since the plan was made/);
    expect(alert).toHaveAttribute("data-tone", "warn");
  });

  it("a classic resize that outlasts the tool's wait says the read-back differs (it may still be changing)", async () => {
    api({ [PLAN]: { ...CLASSIC, confirm_name: undefined }, [APPLY]: { status: "differs", result: { next: "It may still be changing; the warehouse page shows it when it settles." } } });
    await planResize("4", true);
    await userEvent.click(await sheet().findByRole("button", { name: "Resize to 4 nodes" }));
    expect(await sheet().findByText("Made, but the read-back differs from the plan. Open it to see what.")).toBeInTheDocument();
  });
});

describe("while the warehouse is resizing", () => {
  it("the confirm waits if the warehouse turns busy while the plan card is open, and comes back when it settles", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // Read 1: the page; read 2: the plan card looks again when it opens (someone else resized meanwhile); read 3: settled.
    const calls = api({ [WAREHOUSE]: inTurn(warehouse("Available"), warehouse("Resizing", { tone: "attention" }), warehouse("Available")) });
    await planResize("4");
    const confirm = await sheet().findByRole("button", { name: "Resize to 4 nodes" });
    await waitFor(() => expect(confirm).toBeDisabled());
    expect(sheet().getByText(/Confirm waits until it settles/)).toHaveTextContent("Resizing. Confirm waits until it settles.");
    await tick(BUSY_FAST);
    await waitFor(() => expect(confirm).toBeEnabled());
    await userEvent.click(confirm);
    await waitFor(() => expect(posts(calls, "/apply")).toHaveLength(1));
  });

  it("after confirm the page says Resizing and holds Resize and Stop: no second resize", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let sent = false;
    const calls = api({
      [WAREHOUSE]: () => ({ body: sent ? warehouse("Resizing", { busy: "Resizing to 4 nodes, about 15 minutes", tone: "attention" }) : warehouse("Available") }),
      [APPLY]: () => { sent = true; return { body: { status: "done", result: {} } }; },
    });
    await planResize("4");
    await userEvent.click(await sheet().findByRole("button", { name: "Resize to 4 nodes" }));
    await sheet().findByText("Done. Read back after the change: as planned.");
    await userEvent.click(sheet().getAllByRole("button", { name: "Close" }).at(-1)!);
    await waitFor(() => expect(main().getByRole("button", { name: "Resize" })).toBeDisabled());
    expect(main().getByRole("button", { name: "Stop (pause)" })).toBeDisabled();
    expect(main().getByText(/These buttons come back when it settles/)).toHaveTextContent("Resizing to 4 nodes, about 15 minutes. These buttons come back when it settles.");
    await userEvent.click(main().getByRole("button", { name: "Resize" }), { pointerEventsCheck: 0 });
    expect(screen.queryByTestId("sheet")).toBeNull();
    expect(posts(calls, "/plan")).toHaveLength(1);
  });
});
