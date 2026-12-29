import { cleanup, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { waysOf } from "@/lib/plan-ways";

// The new choices in New server (contract section 4, "Who can reach it" and "Back and ways on from a plan"). The answers are shaped as the
// EC2 tool sends them, with made-up servers.

afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const TOOL = { id: "ec2", name: "Servers", version: "1.0.0", answering: true, section: { label: "Servers" },
  tabs: [{ key: "servers", label: "Servers", kind: "list", source: "/v1/pages/servers" }], request_types: [], agents: [], now_checks: [] };
const FORM = "/v1/forms/ec2_launch";
const PAGE = { contract: "v1", kind: "list", title: "Servers", empty: "No servers yet.", rows: [], actions: [{ key: "new", label: "New server", form: FORM, primary: true }] };
const pick = (...v: string[]) => v.map((x) => ({ value: x, label: x }));
const net = { group: "Network", more: false };
const own = { group: "My own times", more: false };
const REACH = { key: "reach", label: "Who inside your network can reach it", kind: "choice", required: true, default: "default", width: "full", ...net,
  help: "A group that lets in the internet is refused.",
  choices: [{ value: "default", label: "The network's default group (suggested)" }, { value: "group", label: "A group you already have" }] };
const WALL = { key: "wall", label: "Firewall group", kind: "choice", required: false, search: true, allow_other: true, width: "full", ...net,
  help: "It must be in the network above.", choices: [{ value: "sg-52", label: "inside-only · Default network" }, { value: "sg-51", label: "open-ssh · Default network · lets in the internet" }] };
const fields = (code: string) => [
  { key: "project", label: "Project", kind: "choice", choices: pick("crm", "garden", "shop", "web", "docs"), required: true, default: "crm", group: "Basics", more: false },
  { key: "name", label: "Name", kind: "text", required: true, suggest: "{project}-{code}", group: "Basics", more: false },
  { key: "code", label: "Code", kind: "hidden", default: code },
  { key: "disk_gb", label: "Disk (GB)", kind: "number", default: 8, group: "Size", more: false },
  { key: "subnet", label: "Network", kind: "choice", required: true, default: "suggested", ...net, choices: pick("suggested", "shared-net", "closed-net") },
  { key: "address", label: "Way out to the internet", kind: "choice", required: true, default: "yes", width: "full", ...net,
    choices: [{ value: "yes", label: "Its own public address" }, { value: "shared", label: "The network's shared way out" }, { value: "no", label: "None" }],
    vary: { field: "subnet", values: { suggested: { hide: ["shared"] }, "shared-net": { hide: ["no"], default: "shared", help: "This network has one already." },
      "closed-net": { hide: ["yes", "shared"], default: "no", help: "This network has none." } } } },
  REACH, WALL,
  { key: "times", label: "When it is on", kind: "choice", required: true, default: "never", more: false, group: "On and off times", choices: [
    { value: "nights", label: "Off every night and weekend: on Monday to Friday from 08:00 to 18:00" },
    { value: "own", label: "My own times: pick the days and the hours" }, { value: "never", label: "Never: it runs until somebody stops it" }] },
  { key: "days", label: "On these days", kind: "choices", default: ["mon"], ...own, choices: pick("mon", "tue", "wed", "thu", "fri", "sat", "sun") },
  { key: "on", label: "Start at", kind: "choice", default: "08:00", ...own, choices: pick("none", "08:00", "09:00", "10:00", "18:00") },
  { key: "off", label: "Stop at", kind: "choice", default: "18:00", ...own, choices: pick("08:00", "09:00", "10:00", "17:00", "18:00") },
  { key: "time_zone", label: "Time zone", kind: "choice", default: "UTC", search: true, group: "Time zone", more: false, choices: pick("UTC", "Europe/Berlin") },
  { key: "tags", label: "Tags", kind: "list", pairs: true, rows: [], group: "Tags", more: false }];
const DOC = { contract: "v1", kind: "form", title: "New server", line: "Safe settings.", fields: fields("k4t7"), submit: { label: "Continue", plan: { type: "ec2", action: "launch" } } };
type Sent = { plan?: object; fields: Record<string, unknown>; action?: string };
const back = (f: object) => ({ label: "Back", form: FORM, fields: f });
/** The tool's answer to a plan, as it makes it: from what was sent. */
const planned = (f: Record<string, unknown>) => ({ status: "planned", plan: { action: "launch", way: f.address, wall: f.wall ?? null }, title: `Make ${f.name}?`, confirm_name: null, apply: "/v1/apply",
  confirm_label: f.address === "no" ? "Make it anyway" : "Make this server", back: back(f),
  summary: [...(f.address === "no" ? ["You will not be able to reach this server.", ""] : []), "Server  $7.59", "Way out  " + f.address],
  ...(f.address === "no" ? { ways: [{ key: "way-out", label: "Give it a way out", line: "It gets its own public address.", plan: { type: "ec2", action: "launch", fields: { ...f, address: "yes" } } }] } : {}) });
const refused = (f: Record<string, unknown>, more: object = {}) => ({ status: 422, body: { error: "Servers: This cannot go ahead yet: one thing needs changing first.", fields: { wall: "The firewall group open-ssh lets anyone on the internet in." },
  ways: [{ key: "close", title: "Close the port, then make the server", label: "Close it", line: "Shows first which servers use this group.",
    form: "/v1/forms/ec2_close?group=sg-51", then: { type: "ec2", action: "launch", fields: f }, ...more },
  { key: "back", title: "Pick another network or group", label: "Back to the form", line: "Your other answers are kept.", back: back(f) }] } });
const CLOSE = { contract: "v1", kind: "form", title: "Close the open login port", fields: [{ key: "pick", label: "What to do", kind: "choice", choices: [{ value: "all", label: "Close it for everyone" }], required: true, default: "all" }],
  submit: { label: "Continue", plan: { type: "ec2", action: "close", group: "sg-51" } } };

function world(more: Record<string, Answer> = {}, off = {}) {
  let open = true;
  return mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "ec2", name: "Servers", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null }], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/ec2/pages/servers": PAGE, "/api/v1/plugins/ec2/forms/ec2_launch": DOC, "/api/v1/plugins/ec2/forms/ec2_close": CLOSE,
    "POST /api/v1/plugins/ec2/plan": (_url: string, body: unknown) => {
      const b = body as Sent;
      if (b.action === "close") return { status: 200, body: { status: "planned", plan: { action: "close" }, summary: ["Port 22 stops answering."], confirm_label: "Close port 22", confirm_name: null } };
      return open && b.fields.wall === "sg-51" ? refused(b.fields, off) : { status: 200, body: planned(b.fields) };
    },
    "POST /api/v1/plugins/ec2/apply": (_url: string, body: unknown) => {
      if ((body as { plan: { action: string } }).plan.action === "close") { open = false; return { status: 200, body: { status: "done", message: "Port 22 is closed. AWS confirmed it." } }; }
      return { status: 200, body: { status: "done", message: "AWS is starting it. It stops tonight at 18:00 (UTC)." } };
    }, ...more });
}
const sheet = () => within(screen.getByTestId("sheet"));
async function form() {
  openAt("/p/ec2/servers");
  await userEvent.click((await screen.findAllByRole("button", { name: "New server" }))[0]);
  return within(await screen.findByRole("radiogroup", { name: "Who inside your network can reach it" }));
}
const go = () => userEvent.click(screen.getByRole("button", { name: "Continue" }));
const way = () => within(screen.getByRole("radiogroup", { name: "Way out to the internet" }));
async function wall(label: RegExp) {
  await userEvent.click(screen.getByRole("radio", { name: /^A group you already have/ }));
  await userEvent.click(screen.getByLabelText("Firewall group"));
  await userEvent.click(await screen.findByRole("option", { name: label }));
}
const plans = (calls: { url: string; body?: unknown }[]) => calls.filter((c) => c.url.endsWith("/plan")).map((c) => c.body as Sent);

describe("the new choices in the form", () => {
  it("offers the ways out a network has, and asks for a group only with a group of one's own", async () => {
    const calls = world();
    const reach = await form();
    expect(reach.getByText("Suggested")).toBeInTheDocument();
    expect(way().getAllByRole("radio")).toHaveLength(2);
    expect(screen.queryByLabelText("Firewall group")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "shared-net" }));
    expect(way().getByRole("radio", { name: "The network's shared way out" })).toBeChecked();
    expect(screen.getByText("This network has one already.")).toBeInTheDocument();
    await go();
    await sheet().findByText(/Way out shared/);
    expect(plans(calls)[0].fields).toMatchObject({ address: "shared", reach: "default", times: "never", name: "crm-k4t7", disk_gb: 8 });
    expect(plans(calls)[0].fields).not.toHaveProperty("wall");
  });

  it("holds Continue until a group is picked", async () => {
    const calls = world();
    await form();
    await userEvent.click(screen.getByRole("radio", { name: /^A group you already have/ }));
    await go();
    expect(screen.getByLabelText("Firewall group")).toHaveAttribute("aria-invalid", "true");
    expect(plans(calls)).toHaveLength(0);
    await userEvent.click(screen.getByRole("radio", { name: /^The network's default group/ }));
    await go();
    await waitFor(() => expect(plans(calls)).toHaveLength(1));
  });

  it("draws the times in their section, starting at Never", async () => {
    world();
    await form();
    expect(screen.getByRole("radio", { name: /^Never/ })).toBeChecked();
    expect(screen.queryByTestId("week")).toBeNull();
    expect(screen.queryByText("On these days")).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: /^My own times/ }));
    expect(screen.getByTestId("week")).toHaveAccessibleName(/Mon 08:00 to 18:00, Tue off/);
    await userEvent.click(screen.getByRole("checkbox", { name: "mon" }));
    expect(screen.getByText("Pick at least one day.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("has one answer when there is no other group", async () => {
    world({ "/api/v1/plugins/ec2/forms/ec2_launch": { ...DOC, fields: DOC.fields.filter((f) => f.key !== "wall").map((f) => (f.key === "reach" ? { ...REACH, choices: REACH.choices.slice(0, 1) } : f)) } });
    const reach = await form();
    expect(reach.getAllByRole("radio")).toHaveLength(1);
    expect(reach.getByRole("radio")).toBeChecked();
  });
});

describe("Back and the ways on from a plan", () => {
  it("goes back with the answers, the suggested name's code too", async () => {
    let n = 0;
    const calls = world({ "/api/v1/plugins/ec2/forms/ec2_launch": () => ({ status: 200, body: { ...DOC, fields: fields(n++ ? "zzzz" : "k4t7") } }) });
    await form();
    await wall(/inside-only/);
    await go();
    await userEvent.click(await sheet().findByRole("button", { name: "Back" }));
    expect(await screen.findByRole("radio", { name: /^A group you already have/ })).toBeChecked();
    await go();
    await waitFor(() => expect(plans(calls)).toHaveLength(2));
    expect(plans(calls)[1]).toEqual(plans(calls)[0]);
    expect(calls.some((c) => c.url.endsWith("/apply"))).toBe(false);
  });

  it("gives it a way out, keeps that on Back, and says the tool's sentence when it is made", async () => {
    const calls = world();
    await form();
    await userEvent.click(way().getByRole("radio", { name: "None" }));
    await go();
    const before = within(await sheet().findByRole("region", { name: "Before you go on" }));
    expect(before.getByText("You will not be able to reach this server.")).toBeInTheDocument();
    expect(sheet().getByLabelText("The plan")).not.toHaveTextContent("You will not be able");
    expect(sheet().getByRole("button", { name: "Make it anyway" })).toBeInTheDocument();
    await userEvent.click(before.getByRole("button", { name: "Give it a way out" }));
    expect(await sheet().findByRole("button", { name: "Make this server" })).toBeInTheDocument();
    expect(sheet().queryByRole("region", { name: "Before you go on" })).toBeNull();
    await userEvent.click(sheet().getByRole("button", { name: "Back" }));
    await screen.findByRole("radiogroup", { name: "Way out to the internet" });
    expect(way().getByRole("radio", { name: "Its own public address" })).toBeChecked();
    await go();
    await userEvent.click(await sheet().findByRole("button", { name: "Make this server" }));
    expect(await sheet().findByText(/It stops tonight at 18:00/)).toBeInTheDocument();
    expect(calls.filter((c) => c.url.endsWith("/apply"))).toHaveLength(1);
  });

  it("closes the port on the way, then shows the plan for the same server", async () => {
    const calls = world();
    await form();
    await wall(/open-ssh/);
    await go();
    expect(await sheet().findByRole("alert")).toHaveTextContent("lets anyone on the internet in");
    expect(sheet().queryByRole("button", { name: /^Make/ })).toBeNull();
    await userEvent.click(sheet().getByRole("button", { name: "Close it" }));
    await userEvent.click(await sheet().findByRole("button", { name: "Back" }));   // left: the reason again
    await userEvent.click(await sheet().findByRole("button", { name: "Close it" }));
    await sheet().findByText("Close it for everyone");
    await go();
    await userEvent.click(await sheet().findByRole("button", { name: "Close port 22" }));
    expect(await sheet().findByText("Port 22 is closed. AWS confirmed it.")).toBeInTheDocument();
    expect(await sheet().findByRole("button", { name: "Make this server" })).toBeInTheDocument();
    const all = plans(calls).filter((p) => p.action === "launch");
    expect(all[all.length - 1]).toEqual(all[0]);
    await userEvent.click(sheet().getByRole("button", { name: "Back" }));
    expect(await screen.findByRole("radio", { name: /^A group you already have/ })).toBeChecked();
  });

  it("has the same buttons when the last step says no, and leads on to the same server", async () => {
    let shut = false;
    const calls = world({
      "POST /api/v1/plugins/ec2/plan": (_url: string, body: unknown) => ({ status: 200, body: (body as Sent).action === "close"
        ? { status: "planned", plan: { action: "close" }, summary: ["Port 22 stops answering."], confirm_label: "Close port 22", confirm_name: null } : planned((body as Sent).fields) }),
      "POST /api/v1/plugins/ec2/apply": (_url: string, body: unknown) => {
        const p = (body as { plan: { action: string } }).plan;
        if (p.action === "close") { shut = true; return { status: 200, body: { status: "done", message: "Port 22 is closed." } }; }
        const f = plans(calls)[0].fields;
        return { status: 200, body: shut ? { status: "done", message: "AWS is starting it." }
          : { status: "refused", message: "The firewall group open-ssh lets in the internet now. Nothing was launched.", result: {}, ways: refused(f).body.ways } };
      } });
    await form();
    await wall(/inside-only/);
    await go();
    await userEvent.click(await sheet().findByRole("button", { name: "Make this server" }));
    expect(await sheet().findByRole("alert")).toHaveTextContent("lets in the internet now. Nothing was launched.");
    expect(screen.getByRole("dialog", { name: "This cannot go ahead yet" })).toBeInTheDocument();
    expect(sheet().queryByRole("button", { name: "Make this server" })).toBeNull();
    await userEvent.click(sheet().getByRole("button", { name: "Back to the form" }));
    expect(await screen.findByRole("radio", { name: /^A group you already have/ })).toBeChecked();
    await go();
    await userEvent.click(await sheet().findByRole("button", { name: "Make this server" }));
    await userEvent.click(await sheet().findByRole("button", { name: "Close it" }));
    await sheet().findByText("Close it for everyone");
    await go();
    await userEvent.click(await sheet().findByRole("button", { name: "Close port 22" }));
    expect(await sheet().findByText("Port 22 is closed.")).toBeInTheDocument();
    await userEvent.click(await sheet().findByRole("button", { name: "Make this server" }));
    expect(await sheet().findByText("AWS is starting it.")).toBeInTheDocument();
    const all = plans(calls).filter((p) => p.action === "launch");
    expect(all[all.length - 1]).toEqual(all[0]);
  });

  it("goes back to the form from a refusal, and says why a button is not there", async () => {
    world({}, { not_now: "Close it is switched off.", form: undefined, then: undefined });
    await form();
    await wall(/open-ssh/);
    await go();
    expect(await sheet().findByText("Close it is switched off.")).toBeInTheDocument();
    expect(sheet().queryByRole("button", { name: "Close it" })).toBeNull();
    await userEvent.click(sheet().getByRole("button", { name: "Back to the form" }));
    expect(await screen.findByRole("radio", { name: /^A group you already have/ })).toBeChecked();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is as before with an older tool: no Back, and the reason beside its field", async () => {
    world({ "POST /api/v1/plugins/ec2/plan": (_url: string, body: unknown) => {
      const { ways: _w, back: _b, ...plan } = planned((body as Sent).fields) as Record<string, unknown>;
      return (body as Sent).fields.address === "no" ? { status: 422, body: { error: "No.", fields: { address: "Pick a way out." } } } : { status: 200, body: plan };
    } });
    await form();
    await userEvent.click(way().getByRole("radio", { name: "None" }));
    await go();
    expect(await screen.findByText(/Pick a way out/)).toBeInTheDocument();
    await userEvent.click(way().getByRole("radio", { name: "Its own public address" }));
    await go();
    await sheet().findByRole("button", { name: "Make this server" });
    expect(sheet().queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("leaves out buttons it cannot follow", () => {
    const then = { a: 1 };
    expect(waysOf("ec2", [null, { label: "" }, { label: "No way" }, { label: "Out", form: "https://example.com/x", then }, { label: "No then", form: FORM }, { label: "Odd", plan: [] }])).toEqual([]);
    expect(waysOf("ec2", "x")).toEqual([]);
  });
});
