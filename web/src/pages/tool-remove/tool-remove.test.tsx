import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { TOOLS } from "@/pages/setup/install/stand-in";
import type { InstallTool } from "@/pages/setup/install/state";

// Removing a tool from this computer: made-up answers, nothing is removed.
const INSTALL = "/api/v1/setup/tool-install", AWS = "/api/v1/settings/aws/tools";
const PLUGIN = { id: "ec2", name: "EC2", version: "1.0.0", answering: true, section: { label: "EC2" }, settings: true, tabs: [{ key: "home", label: "Overview", kind: "summary", source: "/v1/pages/home" }],
  request_types: [], agents: [], now_checks: [], setup_steps: [{ id: "turn-on", title: "Connect" }] };
const LISTED = { id: "ec2", ids: ["ec2"], name: "Tidewater for Amazon EC2", what: "", state: "available", steps: [], apt: "tidewater-ec2", place: 1,
  page: { name: "Amazon EC2", line: "Servers", does: [{ title: "See every server in one list", text: "State and size." }] } };
const ON = { tool: "ec2", name: "EC2 servers", step: "turn-on", state: "connected", account: "444455556666", region: "us-east-1", stack: "tidewater-ec2", link: "" };
type Ec2 = Partial<Omit<InstallTool, "notRemoved">> & { not_removed?: object };

/** ec2: how it stands for the server; change it to move the helper on. */
function world({ ec2 = { state: "installed" } as Ec2, here = true, status = 200, row = ON as object, no = null as null | { status: number; body: object }, plugin = PLUGIN as object } = {}) {
  const w = { ec2, running: false, no, calls: [] as ReturnType<typeof mockApi> };
  const now = () => ({ here, running: w.running, tools: TOOLS.map((t) => (t.id === "ec2" ? { ...t, ...w.ec2 } : t)) });
  w.calls = mockApi({ "/api/v1/me": { ...ADMIN_ME, aws_disconnect_page: true }, "/api/v1/plugins": () => ({ body: { plugins: w.ec2.state === "available" ? [] : [plugin] } }),
    "/api/v1/catalog": { source: "off", tools: [LISTED] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/plugins/ec2/settings": { plugin: { id: "ec2", name: "ec2", label: "ec2" }, line: "", base: "b", waiting: {}, status: [], problem: null, answering: true, sections: [], values: {} },
    [AWS]: { tools: [row] }, [INSTALL]: () => ({ status, body: status === 200 ? now() : { error: "Only an admin can set up tools." } }),
    [`POST ${INSTALL}/remove`]: () => { if (w.no) return w.no; w.ec2 = { state: "removing" }; w.running = true; return { status: 202, body: now() }; },
    [`POST ${INSTALL}`]: () => { w.ec2 = { state: "installing" }; w.running = true; return { status: 202, body: now() }; } });
  return w;
}
const posts = (w: { calls: { method: string; url: string; body: unknown }[] }) => w.calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body]);
const press = async (name: string) => userEvent.click(await screen.findByRole("button", { name }));
const ask = async () => { openAt("/settings/tools/ec2"); await press("Remove Tidewater for Amazon EC2"); return within(await screen.findByTestId("sheet")); };
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.useFakeTimers({ shouldAdvanceTime: true }); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe("remove a tool from this computer", () => {
  it("asks first, with what goes and what stays; Cancel sends nothing", async () => {
    const w = world();
    const card = await ask();
    for (const words of ["Remove Tidewater for Amazon EC2 from this computer?", "Only the program Tidewater for Amazon EC2. The console and your other tools stay.",
      "Tidewater can’t show, start or stop your servers. On and off times and idle stops run by this computer end.",
      "Its settings, its connection to AWS and the history of changes. When you install it again, it carries on with them.",
      "The stack tidewater-ec2 and its role. Your servers, running or stopped as they are now. AWS bills them as before. A schedule you set up in AWS keeps running.",
      "First disconnect EC2 from AWS. The page after it shows how to delete the stack. Then remove the tool."]) expect(card.getAllByText(words).length).toBeGreaterThan(0);
    await userEvent.click(card.getByRole("button", { name: "Cancel" }));
    expect(posts(w)).toEqual([]);
  });

  it("removes it, says so, and installs it again with what it had", async () => {
    const w = world();
    await userEvent.click((await ask()).getByRole("button", { name: "Remove Tidewater for Amazon EC2" }));
    expect(await screen.findByText("Removing")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/tools/ec2");
    expect(posts(w)).toEqual([[`${INSTALL}/remove`, { tool: "ec2" }]]);
    w.ec2 = { state: "available" }; w.running = false;
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await screen.findByText("Tidewater for Amazon EC2 is removed from this computer.")).toBeInTheDocument();
    expect(screen.getByText(/Its settings and its connection to AWS are still here, and its stack is still in AWS\./)).toBeInTheDocument();
    await press("Install Tidewater for Amazon EC2");
    await waitFor(() => expect(posts(w).at(-1)).toEqual([INSTALL, { tools: ["ec2"] }]));
    w.ec2 = { state: "installed" }; w.running = false;
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await screen.findByText("It uses the settings and the connection to AWS it had before.")).toBeInTheDocument();
    await press("Open Amazon EC2");
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/ec2/home"));
  });

  it("not removed: why, what this computer said, and Try again", async () => {
    const w = world();
    await userEvent.click((await ask()).getByRole("button", { name: "Remove Tidewater for Amazon EC2" }));
    await screen.findByText("Removing");
    w.ec2 = { state: "installed", not_removed: { reason: "busy", detail: "dpkg: made-up last line" } }; w.running = false;
    await vi.advanceTimersByTimeAsync(2_100);
    expect(await screen.findByRole("heading", { name: "Tidewater for Amazon EC2 wasn’t removed" })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Another program on this computer is installing something. Wait a few minutes, then try again.");
    expect(screen.getByText("dpkg: made-up last line")).toBeInTheDocument();
    await press("Try again");
    expect(await screen.findByText("Removing")).toBeInTheDocument();
    expect(posts(w)).toHaveLength(2);
  });

  it("the server's no is said at once; a tool that simply stays is said after a while", async () => {
    const w = world({ no: { status: 409, body: { error: "One at a time.", why: "busy" } } });
    await userEvent.click((await ask()).getByRole("button", { name: "Remove Tidewater for Amazon EC2" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Another program on this computer is installing something.");
    w.no = null;
    await press("Try again");
    await screen.findByText("Removing");
    w.ec2 = { state: "installed" }; w.running = false;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(screen.getByText("Removing")).toBeInTheDocument();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(await screen.findByRole("alert")).toHaveTextContent("This computer stopped the removal and gave no reason. Try again.");
  });

  it("an address opened again long after shows the tool as it is", async () => {
    world();
    openAt("/tools/ec2", false, { usr: { leaving: { id: "ec2", full: "Amazon EC2", kept: true, at: Date.now() - 60_000, no: "x" } } });
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/ec2/home"));
  });

  it("on a computer that can't: the command, and no button that removes", async () => {
    const w = world({ here: false });
    const card = await ask();
    expect(card.getByText("sudo apt remove tidewater-ec2")).toBeInTheDocument();
    expect(card.getByText("Tidewater can’t remove tools on this computer by itself. Run this command on the computer Tidewater is on.")).toBeInTheDocument();
    expect(card.queryByRole("button", { name: "Remove Tidewater for Amazon EC2" })).toBeNull();
    await userEvent.click(card.getByRole("button", { name: "Disconnect EC2 first" }));
    expect(await screen.findByRole("dialog", { name: "Disconnect EC2 from AWS?" })).toBeInTheDocument();
    expect(posts(w)).toEqual([]);
  });

  it("nobody but an admin sees it", async () => {
    const w = world({ status: 403 });
    openAt("/settings/tools/ec2");
    expect(await screen.findByRole("button", { name: "Disconnect EC2" })).toBeInTheDocument();
    await waitFor(() => expect(w.calls.some((c) => c.url === INSTALL)).toBe(true));
    expect(screen.queryByRole("button", { name: "Remove Tidewater for Amazon EC2" })).toBeNull();
  });
});
