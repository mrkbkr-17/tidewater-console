import { act, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { StandIn } from "@/pages/setup/install/stand-in";

// The page of a tool that isn't installed, with its Install button: made-up answers, a stand-in for the helper, nothing installed.
const AT = "/api/v1/setup/tool-install";
const COMMAND = "sudo apt install tidewater-ec2";
let server: StandIn;
const starts = () => server.starts;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const press = async (name: string) => { await act(async () => { screen.getByRole("button", { name }).click(); }); await pass(50); };
const button = () => screen.queryByRole("button", { name: "Install Tidewater for Amazon EC2" });
const title = () => screen.getByRole("heading", { level: 1 }).textContent;

async function open(more: Record<string, unknown> = {}, state = "available") {
  const reply = async (init?: RequestInit) => { const r = await server.answer(AT, init); return { status: r.status, body: await r.json() }; };
  mockApi({ "/api/v1/plugins": { plugins: [], registered: [], folder: "/plugins.d" },
    "/api/v1/catalog": { source: "off", tools: [{ id: "ec2", ids: ["ec2"], name: "Tidewater for Amazon EC2", what: "", state, steps: [], apt: "tidewater-ec2", place: 0,
      page: { name: "Amazon EC2", line: "Servers", does: [{ title: "See every server", text: "In one list." }] } }] }, ...more });
  const fixed = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url !== AT || more[AT]) return fixed(url, init);
    const r = await reply(init);
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "Content-Type": "application/json" } });
  });
  const page = openAt("/tools/ec2");
  await pass(500);
  await screen.findByText("See every server");
  return page;
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.useFakeTimers({ shouldAdvanceTime: true }); server = new StandIn(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("opening the page installs nothing; one press does, and the page shows how it goes to the end", async () => {
  await open();
  expect(button()).toBeInTheDocument();
  expect(screen.getByText(COMMAND).closest("details")).not.toHaveAttribute("open");
  await pass(10_000);
  expect(starts()).toEqual([]);
  await press("Install Tidewater for Amazon EC2");
  expect(starts()).toEqual([["ec2"]]);
  expect(title()).toBe("Installing Tidewater for Amazon EC2");
  expect(screen.queryByText(COMMAND)).toBeNull();
  server.set({ ec2: { state: "installed" } }, false);
  await pass(2_100);
  // Installed is not enough: the page goes on when the tool answers (tool-page.test.tsx).
  expect(title()).toBe("Installing Tidewater for Amazon EC2");
  expect(screen.queryByRole("button", { name: "Continue" })).toBeNull();
  await pass(30_000);
  expect(screen.getByText(/has not answered yet/)).toBeInTheDocument();
  // Taken away again elsewhere: the button is back, and nothing starts by itself.
  server.set({ ec2: { state: "available" } }, false);
  await pass(4_100);
  expect(button()).toBeInTheDocument();
  expect(starts()).toHaveLength(1);
});

it("a reload or a second window shows what is under way, and starts nothing", async () => {
  server.set({ ec2: { state: "installing" } }, true);
  const one = await open();
  expect(title()).toBe("Installing Tidewater for Amazon EC2");
  one.unmount();
  await open();
  expect(title()).toBe("Installing Tidewater for Amazon EC2");
  expect(starts()).toEqual([]);
});

it("failed: the reason and Try again, no way to go on without it", async () => {
  server.set({ ec2: { state: "failed", reason: "no_connection", detail: "E: made-up" } });
  await open();
  expect(title()).toBe("Tidewater for Amazon EC2 wasn’t installed");
  expect(screen.getAllByText(/couldn’t reach apt\.tidewater\.tools/).length).toBeGreaterThan(0);
  expect(screen.queryByRole("button", { name: /Continue without/ })).toBeNull();
  await press("Try again");
  expect(starts()).toEqual([["ec2"]]);
});

it("another tool is being installed: said, and this one follows it", async () => {
  server.set({ s3: { state: "installing" } }, true);
  await open();
  expect(screen.getByText("Another tool is being installed.")).toBeInTheDocument();
  await press("Install Tidewater for Amazon EC2");
  expect(document.body).toHaveTextContent("Another tool is being installed. Tidewater for Amazon EC2 is next.");
  expect(document.body).toHaveTextContent("Waiting");
  expect(starts()).toEqual([]);
  server.set({ s3: { state: "installed" } }, false);
  await pass(2_200);
  expect(starts()).toEqual([["ec2"]]);
});

it("in the first setup, not confirmed there: the setup opens", async () => {
  server.refuse = { status: 409, body: { error: "No.", why: "not_confirmed" } };
  await open();
  await press("Install Tidewater for Amazon EC2");
  await pass(500);
  expect(window.location.pathname).toBe("/app/first-run");
});

it("without the helper: the command, open, and no button", async () => {
  server = new StandIn({}, { here: false });
  await open();
  expect(button()).toBeNull();
  expect(screen.getByText(COMMAND).closest("details")).toBeNull();
  expect(document.body).toHaveTextContent("Tidewater can’t install tools on this computer by itself.");
});

it("not in this computer's package list: not ready yet, no button and no command", async () => {
  await open({}, "coming");
  expect(screen.getByText("Not ready yet in this version.")).toBeInTheDocument();
  expect(button()).toBeNull();
  expect(screen.queryByText(COMMAND)).toBeNull();
});
