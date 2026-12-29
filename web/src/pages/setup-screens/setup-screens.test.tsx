import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { W } from "@/pages/aws-connection";

// A tool's own setup screens, with a made-up tool ("Barges"): its settings as cards, and which one to look after.

afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/plugins/redshift";
const PLUGINS = { plugins: [{ id: "redshift", name: "Barges (stub)", version: "1", answering: true, section: { label: "Barges" }, request_types: [], settings: true,
  tabs: [{ key: "barges", label: "Barges", kind: "summary", source: "/v1/pages/barges" }] }] };
const DOC = { plugin: { id: "redshift", name: "Barges (stub)", label: "Barges" }, sections: [{ key: "m", label: "Money", fields: [{ key: "x", label: "Limit", kind: "number" }] }],
  values: { x: 3 }, base: null, waiting: {}, status: [], problem: null, answering: true };
const STACK = { account: "444455556666", region: "us-east-1", stack: "tidewater-redshift", link: "" };
const ON = { tool: "redshift", name: "Barges", state: "connected", can_pause: true, step: "turn-on", ...STACK };
const CARD = { title: "Use another AWS account", intro: "It works in one account at a time.", choices: [{ label: "Start again", line: "Sign in to the right one.", will: ["This computer forgets it"],
  wont: ["Your barges stay"], undo: "Set it up again.", button: "Start setup again", done: "Disconnected.", after: "", call: { method: "POST", path: "/v1/setup/connect/disconnect", body: {} }, then: "setup" }] };
const only = (on: boolean) => ({ key: "only", label: "Only this account", on, line: on ? "On. Others are refused." : "Off. Any account.", can_change: true, why: "",
  button: { label: on ? "Turn off" : "Turn on", call: { method: "POST", path: "/v1/setup/only-account", body: { on: !on } } } });
const screenDoc = (more: object = {}, on = true) => ({ screen: { title: "Amazon Barges", state: "connected", pill: { label: "Connected", tone: "ok" }, note: null, cards: [
  { key: "account", title: "AWS account", rows: [{ key: "account", label: "Account", ends_in: "4821", line: "Ends in 4821", button: { label: "Use another", card: CARD } }, only(on),
    { key: "region", label: "Region", line: "us-east-1", button: { label: "Change", goes: "which-warehouse" } }] },
  { key: "here", title: "Set up here", rows: [{ key: "groups", label: "Groups", tone: "idle", line: "4 of 7.", button: { label: "Open it", goes: "a-screen-of-tomorrow" } }] },
  { key: "off", title: "Turn it off", rows: [{ key: "off", label: "Turn Amazon Barges off", line: "For now, or for good.", button: { label: "Turn off", goes: "turn-off" } }] }], ...more } });
const list = (more: object = {}) => ({ state: "list", title: "Which barge?", line: "You have 2,004.", region: { label: "Region", value: "us-east-1", choices: ["us-east-1", "us-west-2"] },
  account: { ends_in: "4821", line: "Connected to the AWS account ending 4821.", other: null }, notes: [], search: { placeholder: "Search 2,004 barges", words: "" },
  states: [{ value: "all", label: "All" }, { value: "paused", label: "Paused" }], rows: [{ value: "p:ada", name: "ada", status: "Running", tone: "ok", line: "1 node" }, { value: "p:bee", name: "bee", status: "Paused", tone: "idle", line: "2 nodes" }],
  picked: { value: "p:ada", name: "ada" }, total: 2004, matching: 2004, nothing: null,
  pager: { page: 1, pages: 251, from: 1, to: 8, previous: false, next: true, previous_label: "Previous", next_label: "Next" }, use: { label: "Use {name}", note: "Picking changes nothing in AWS." }, ...more });

function at(path: string, answers: Record<string, Answer>): Call[] {
  const me = { person: { id: "robin", name: "Robin" }, roles: ["tidewater_admin"], team_role: "tidewater_admin", environment: { name: "Lab", is_prod: false }, identity: "owner",
    signed_in: true, sample: false, product: { name: "Tidewater" }, aws_disconnect_page: true };
  const calls = mockApi({ "/api/v1/me": me, "/api/v1/plugins": PLUGINS, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, [`${API}/settings`]: DOC, "/api/v1/settings/aws/tools": { tools: [ON] }, ...answers });
  openAt(path);
  return calls;
}
const SETTINGS = "/settings/tools/redshift", PICK = SETTINGS + "/pick";
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));

it("draws the tool's settings as its cards, asks AWS behind the page, and leaves out a button to a screen this console does not have", async () => {
  const calls = at(SETTINGS, { [`${API}/setup/screen`]: screenDoc() });
  expect(await screen.findByRole("heading", { name: /Amazon Barges/ })).toBeInTheDocument();
  expect(screen.getByText("4821").tagName).toBe("B");
  expect(screen.getByText("4 of 7.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Open it/ })).toBeNull();
  expect(screen.getByRole("table", { name: "Money" })).toBeInTheDocument();   // the tool's other settings stay
  await waitFor(() => expect(calls.some((c) => c.url.endsWith("/setup/screen?check=1"))).toBe(true));
});

it("a tool that sends no cards has its settings page as before", async () => {
  at(SETTINGS, { [`${API}/setup/screen`]: { screen: null } });
  expect(await screen.findByRole("heading", { name: /Barges settings/ })).toBeInTheDocument();
  expect(screen.queryByText("AWS account")).toBeNull();
});

it("turns the switch, and shows it as the tool then says it is", async () => {
  let on = true;
  const calls = at(SETTINGS, { [`${API}/setup/screen`]: () => ({ body: screenDoc({}, on) }), [`POST ${API}/setup/only-account`]: (_: string, b: unknown) => { on = (b as { on: boolean }).on; return { body: { status: "done", on, message: "Any account can be used now." } }; } });
  await press("Turn off: Only this account");
  expect(await screen.findByText("Off. Any account.")).toBeInTheDocument();
  expect(calls.find((c) => c.method === "POST")?.body).toEqual({ on: false });
});

it("turning off says what happens first, sends nothing before the last button, and says why it did not work", async () => {
  let state = "connected";
  const calls = at(SETTINGS, { [`${API}/setup/screen`]: screenDoc(), "POST /api/v1/settings/aws/tools/redshift/pause": () => (state === "connected" && calls.filter((c) => c.method === "POST").length < 2
    ? { status: 200, body: { ...ON, result: "failed", error: "This computer could not save it." } } : { body: { ...ON, state: (state = "paused") } }) });
  await press("Turn off: Turn Amazon Barges off");
  const box = await screen.findByTestId("sheet");
  expect(within(box).getByRole("radio", { name: /Turn off for now/ })).toBeChecked();
  await userEvent.click(within(box).getByRole("button", { name: "Continue" }));
  expect(within(box).getByText("Nothing changes until you press the button.")).toBeInTheDocument();
  expect(calls.some((c) => c.method === "POST")).toBe(false);
  await userEvent.click(within(box).getByRole("button", { name: "Turn off for now" }));
  expect(await within(box).findByRole("alert")).toHaveTextContent("This computer could not save it.");
  await userEvent.click(within(box).getByRole("button", { name: "Turn off for now" }));
  expect(await within(box).findByText("Redshift is off for now.")).toBeInTheDocument();
});

it("turning off with no answer: not known whether it went through, and where the tools stand is read again", async () => {
  const calls = at(SETTINGS, { [`${API}/setup/screen`]: screenDoc(), "POST /api/v1/settings/aws/tools/redshift/pause": () => ({ status: 502, body: { error: "no" } }) });
  await press("Turn off: Turn Amazon Barges off");
  const box = await screen.findByTestId("sheet"), read = () => calls.filter((c) => c.method === "GET" && c.url === "/api/v1/settings/aws/tools").length;
  await userEvent.click(within(box).getByRole("button", { name: "Continue" }));
  const before = read();
  await userEvent.click(within(box).getByRole("button", { name: "Turn off for now" }));
  expect(await within(box).findByRole("alert")).toHaveTextContent(W.unsure("Redshift", "pause"));
  await waitFor(() => expect(read()).toBeGreaterThan(before));
  expect(calls.filter((c) => c.method === "POST").map((c) => [c.url, c.body])).toEqual([["/api/v1/settings/aws/tools/redshift/pause", {}]]);
});

it("says that AWS did not accept this computer, with the tool's own way on", async () => {
  const calls = at(SETTINGS, { "POST /api/v1/settings/aws/tools/redshift/disconnect": { tool: "redshift", name: "Barges", state: "not-connected", step: "turn-on", left: STACK, result: "disconnected" },
    [`${API}/setup/screen`]: screenDoc({ state: "refused", note: { tone: "broken", title: "AWS did not accept this computer.", line: "The stack may be gone.",
    buttons: [{ label: "Set it up again", goes: "setup", primary: true }, { label: "Try again", call: { method: "GET", path: "/v1/settings/page?check=1" } }] } }) });
  const alert = await screen.findByRole("alert");
  expect(within(alert).getByRole("button", { name: "Set it up again" })).toBeInTheDocument();
  expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  // Setup cannot start while this computer holds a key: the card disconnects first, after a yes.
  await userEvent.click(within(alert).getByRole("button", { name: "Set it up again" }));
  const box = await screen.findByTestId("sheet");
  await userEvent.click(within(box).getByRole("button", { name: "Continue" }));
  expect(calls.some((c) => c.method === "POST")).toBe(false);
  await userEvent.click(within(box).getByRole("button", { name: "Start setup again" }));
  expect(await within(box).findByText("Redshift is disconnected.")).toBeInTheDocument();
  expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual(["/api/v1/settings/aws/tools/redshift/disconnect"]);
});

it("picks one of very many: search, filter and pages are asked of the tool", async () => {
  const calls = at(PICK, { [`${API}/setup/warehouse`]: (url: string) => ({ body: list(url.includes("page=2") ? { rows: [{ value: "p:cod", name: "cod", status: "Running", tone: "ok", line: "3 nodes" }],
    pager: { page: 2, pages: 2, from: 9, to: 9, previous: true, next: false, previous_label: "Previous", next_label: "Next" } } : {}) }),
    [`POST ${API}/setup/warehouse`]: { status: "done", title: "Setup is done", message: "Tidewater manages cod.", after: "Soon.", warehouse: { name: "cod" }, left: "One step is left." } });
  expect(await screen.findByRole("button", { name: "Use ada" })).toBeInTheDocument();
  await userEvent.type(screen.getByRole("searchbox", { name: "Search 2,004 barges" }), "co");
  await waitFor(() => expect(calls.some((c) => c.url.endsWith("?search=co"))).toBe(true));
  await press("Paused");
  await waitFor(() => expect(calls.some((c) => c.url.endsWith("?search=co&state=paused"))).toBe(true));
  await waitFor(() => expect(screen.getByRole("button", { name: "Next" })).toBeEnabled());
  await press("Next");
  await userEvent.click(await screen.findByRole("radio", { name: /cod/ }));
  await press("Use cod");
  expect(await screen.findByText("Tidewater manages cod.")).toBeInTheDocument();
  expect(calls.find((c) => c.method === "POST")?.body).toEqual({ region: "us-east-1", warehouse: "p:cod" });
});

it.each([["empty", "No barge in us-east-1", "Look again"], ["wrong", "AWS did not give the list.", "Try again"]])("the list is %s: why, and the ways on", async (state, heading, again) => {
  const calls = at(PICK, { [`${API}/setup/warehouse`]: list({ state, heading, line: "Nothing is lost.", rows: [], buttons: [{ key: "again", label: again, primary: true, call: { method: "GET", path: "/v1/setup/warehouse" } },
    { key: "make", label: "Bad link", url: "https://example.test/" }, { key: "without", label: "Finish without one", call: { method: "POST", path: "/v1/setup/warehouse" } }] }),
    [`POST ${API}/setup/warehouse`]: { status: "done", title: "Setup is done", message: "Setup is done. The pages ask again.", warehouse: null } });
  expect(await screen.findByText(heading)).toBeInTheDocument();
  expect(screen.queryByText("Bad link")).toBeNull();
  await press(again);
  await waitFor(() => expect(calls.some((c) => c.url.endsWith("fresh=1"))).toBe(true));
  await press("Finish without one");
  expect(await screen.findByText("Setup is done. The pages ask again.")).toBeInTheDocument();
  expect(calls.find((c) => c.method === "POST")?.body).toEqual({ region: "us-east-1", warehouse: null });
});
