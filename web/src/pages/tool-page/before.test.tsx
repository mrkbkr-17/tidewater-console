import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { StandIn } from "@/pages/setup/install/stand-in";
import { readBefore } from "./before";

// The page of a tool that describes itself, before it is installed: made-up words and answers, a stand-in for the helper, nothing installed.
const AT = "/api/v1/setup/tool-install", OWN = "/api/v1/tool-pages/ec2";
const shot = (n: number) => ({ label: `Shot ${n}`, alt: `Kites ${n}`, src: `${OWN}/${String(n).repeat(64)}.png`, width: 8, height: 6 });
const PAGE = { v: 1, name: "Tidewater for Amazon EC2", title: "Fly every kite", lead: "All of them.", color: "#12305e", shots: [shot(1), shot(2)],
  groups: [{ title: "Stay safe", features: [{ title: "Look up", text: "In every sky.", level: "View" }, { title: "Cut the line", text: "With a button.", level: "Manage", off: true }] }],
  levels: [{ title: "View", text: "It only looks." }, { title: "Manage", text: "It also cuts." }], which: "Only your kites." };
const PLUGIN = { id: "ec2", name: "EC2", version: "1.0.0", answering: true, section: { label: "EC2" }, request_types: [], setup_page: true, tabs: [{ key: "home", label: "Overview", kind: "summary", source: "/v1/pages/home" }] };
const INSTALL = "Install Tidewater for Amazon EC2";
let server: StandIn;
const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const buttons = (name: string) => screen.queryAllByRole("button", { name });
const press = async (name: string) => { await act(async () => { buttons(name)[0].click(); }); await pass(50); };
const title = () => screen.getByRole("heading", { level: 1 }).textContent;

async function open(own: unknown = { state: "ready", page: PAGE }, more: Record<string, unknown> = {}, state: object = {}, listed = "available") {
  const calls = mockApi({ "/api/v1/plugins": { plugins: [], registered: [], folder: "/plugins.d" }, [OWN]: own,
    "/api/v1/catalog": { source: "off", tools: [{ id: "ec2", ids: ["ec2"], name: "Tidewater for Amazon EC2", what: "", state: listed, steps: [], apt: "tidewater-ec2", place: 0, page: { name: "Amazon EC2", line: "Servers" } }] }, ...more });
  const fixed = globalThis.fetch;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    if (url !== AT) return fixed(url, init);
    const r = await server.answer(AT, init);
    return new Response(JSON.stringify(await r.json()), { status: r.status, headers: { "Content-Type": "application/json" } });
  });
  openAt("/tools/ec2", false, state);
  await pass(500);
  await screen.findByRole("heading", { level: 1 });
  return calls;
}
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.useFakeTimers({ shouldAdvanceTime: true }); server = new StandIn(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("new: the tool's own words, each feature with its level, and Install at the top and at the end", async () => {
  await open();
  expect(title()).toBe("Fly every kite");
  expect(screen.getByText("Not installed", { selector: "section span" })).toBeInTheDocument();
  expect(within(screen.getByText("Cut the line").closest("li")!).getByText("Off at first")).toBeInTheDocument();
  for (const words of ["Everything you can do with it", "You decide what it may do", "Only your kites."]) expect(screen.getByText(words)).toBeInTheDocument();
  expect(document.body).toHaveTextContent("The label shows the level it needs. “Off at first” means you turn it on in Settings.");
  expect(buttons(INSTALL)).toHaveLength(2);
  expect(server.starts).toEqual([]);
});

it("a tool with parts in place of levels: its own two lines, and a feature with a tick of its own needs no level", async () => {
  const how = { title: "It has two parts", text: "You choose one or both." }, intro: string = "The label shows which part you need.";
  const groups = [{ title: "Fly", features: [{ title: "Make a kite", text: "If you have none.", tick: true }, { title: "Look up", text: "In every sky.", level: "View" }] }];
  await open({ state: "ready", page: { ...PAGE, groups, intro, how } });
  const made = within(screen.getByText("Make a kite").closest("li")!);
  expect(made.getByText("Only if you tick it in the setup")).toBeInTheDocument();
  expect(made.queryByText("View")).toBeNull();
  for (const words of [intro, how.title, how.text]) expect(screen.getByText(words)).toBeInTheDocument();
  for (const words of ["The label shows the level it needs.", "You decide what it may do", "Off at first"]) expect(document.body).not.toHaveTextContent(words);
});

it("a tool with one level: its features have no level label", async () => {
  const groups = [{ title: "Fly", features: [{ title: "Look up", text: "In every sky." }] }];
  await open({ state: "ready", page: { ...PAGE, groups, levels: PAGE.levels.slice(0, 1) } });
  expect(screen.getByText("Look up").closest("li")).toHaveTextContent(/^Look upIn every sky\.$/);
});

it("a feature's own label stands beside its level", async () => {
  const groups = [{ title: "Fly", features: [{ title: "Look up", text: "In every sky.", level: "View", label: "Large kites only" }] }];
  await open({ state: "ready", page: { ...PAGE, groups } });
  const look = within(screen.getByText("Look up").closest("li")!);
  expect(look.getByText("Large kites only").previousElementSibling).toBe(look.getByText("View"));
});

it("the pictures come from the console, one at a time; one that is missing goes, and without any the text stays", async () => {
  await open();
  expect(screen.getByAltText("Kites 1")).toHaveAttribute("src", shot(1).src);
  expect(screen.getByAltText("Kites 2")).not.toBeVisible();
  await press("Shot 2");
  expect(screen.getByAltText("Kites 2")).toBeVisible();
  fireEvent.error(screen.getByAltText("Kites 2"));
  expect(screen.queryByAltText("Kites 2")).toBeNull();
  expect(screen.getByAltText("Kites 1")).toBeVisible();
  expect(buttons("Shot 1")).toHaveLength(0);
  fireEvent.error(screen.getByAltText("Kites 1"));
  expect(screen.queryByRole("img", { name: /Kites/ })).toBeNull();
  expect(title()).toBe("Fly every kite");
});

it("one press installs it on the same page; a failure says why and tries again", async () => {
  await open();
  await press(INSTALL);
  expect(server.starts).toEqual([["ec2"]]);
  expect(title()).toBe("Fly every kite");
  expect(document.body).toHaveTextContent("It takes about a minute. You can leave this page.");
  expect(buttons(INSTALL)).toHaveLength(0);
  server.set({ ec2: { state: "failed", reason: "no_connection", detail: "E: made-up" } }, false);
  await pass(2_100);
  expect(screen.getByRole("alert")).toHaveTextContent("Tidewater for Amazon EC2 wasn’t installed");
  await press("Try again");
  expect(server.starts).toHaveLength(2);
});

it("installed and nothing begun: Connect it to AWS starts the setup", async () => {
  const levels = [{ value: "look", title: "View", text: "", allows: "", suggested: true }];
  const calls = await open(undefined, { "/api/v1/plugins": { plugins: [PLUGIN], registered: [], folder: "/plugins.d" },
    "/api/v1/setup/tools/ec2": { tool: "ec2", runs: true, page: { on: false, name: "Amazon EC2", things: "servers", shows: "", levels, stack: "s", file: "f.json", does: { can: [], cannot: [], made: [], monthly: "", undo: "", rules: "" }, region: { question: "", lead: "" } }, state: { begun: false, step: 1 } } });
  await pass(200);
  expect(title()).toBe("Fly every kite");
  expect(document.body).toHaveTextContent("It’s installed on this computer. Next, connect it to AWS. There you choose what it can do.");
  await press("Connect it to AWS");
  expect(calls.some((c) => c.method === "POST" && c.url === "/api/v1/setup/tools/ec2")).toBe(true);
});

it("removed just now: said above the same page, and Install it again installs it", async () => {
  await open(undefined, {}, { usr: { leaving: { id: "ec2", full: "Amazon EC2", kept: false, at: Date.now() } } });
  expect(document.body).toHaveTextContent("Tidewater for Amazon EC2 is removed from this computer. Its settings are still here.");
  expect(title()).toBe("Fly every kite");
  await press("Install it again");
  expect(server.starts).toEqual([["ec2"]]);
  expect(document.body).toHaveTextContent("You can leave this page.");
});

it("the list was never read: said, and Try again asks once more", async () => {
  let own: unknown = { state: "unread" };
  await open(() => ({ body: own }));
  expect(screen.getByText("Tidewater can’t show this tool yet")).toBeInTheDocument();
  own = { state: "ready", page: PAGE };
  await press("Try again");
  await pass(200);
  expect(title()).toBe("Fly every kite");
});

it("a tool that is coming: its own page with Coming, no Install button and no command", async () => {
  await open(undefined, {}, {}, "coming");
  expect(title()).toBe("Fly every kite");
  expect(screen.getByText("Coming", { selector: "section span" })).toBeInTheDocument();
  expect(document.body).toHaveTextContent("Not ready yet in this version.");
  expect(document.title).toMatch(/^Coming · /);
  expect(document.body).not.toHaveTextContent("Not installed");
  expect(screen.queryByRole("button", { name: /install/i })).toBeNull();
  for (const words of ["Not installed", "apt install"]) expect(screen.getByRole("main")).not.toHaveTextContent(words);
  expect(server.starts).toEqual([]);
});

it("a tool without its own page keeps the page there was", async () => {
  await open({ state: "none" });
  expect(title()).toBe("Amazon EC2");
  expect(screen.queryByText("What it does")).toBeNull();
  expect(buttons(INSTALL)).toHaveLength(1);
});

it("takes no colour that is not one, and no picture from elsewhere", () => {
  expect(readBefore({ state: "ready", page: { ...PAGE, color: "red;background:url(x)" } })).toEqual({ state: "none" });
  const got = readBefore({ state: "ready", page: { ...PAGE, shots: [{ ...shot(1), src: "https://example.com/x.png" }, shot(2)] } });
  expect(got.state === "ready" && got.page.shots).toEqual([shot(2)]);
});
