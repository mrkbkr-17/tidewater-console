import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { changeLayout, LAYOUT_KEY, loadLayout, saveLayout } from "@/components/blocks/home-layout";
import { signedOutInOtherTab } from "@/lib/api";
import { TAB_KEY } from "@/lib/tabs";
import { HIDDEN_KEY, hiddenAgents, saveHiddenAgents } from "@/shell/nav";

// Two tabs open at once: sign-out, theme, settings and the browser's own
// choices stay in step; a stale edit is refused plainly and nothing typed or changed elsewhere is lost. Made-up data.

const reload = vi.fn();
beforeEach(() => { reload.mockClear(); vi.spyOn(window.location, "reload").mockImplementation(reload); });
afterEach(() => {
  vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear();
  document.cookie = "tw_signed_out=; max-age=0; path=/";
});

let n = 0;
/** As if another tab sent this message: stored under the tab key and heard through the storage event. */
function otherTab(ev: Record<string, unknown>) {
  const msg = JSON.stringify({ id: `test-${++n}`, from: "another-tab", ...ev });
  localStorage.setItem(TAB_KEY, msg);
  fireEvent(window, Object.assign(new Event("storage"), { key: TAB_KEY, newValue: msg }));
}

const tool = (id: string, name: string) => ({ id, name, version: "1.0.0", answering: true, section: { label: name },
  tabs: [{ key: "list", label: `${name} list`, kind: "list", source: "/v1/pages/list" }, { key: "form", label: `${name} form`, kind: "form", source: "/v1/pages/form" }],
  request_types: [], agents: [], now_checks: [] });
const LIST = { contract: "v1", kind: "list", title: "Things", empty: "None.", search: true,
  actions: [{ key: "new", label: "New thing", form: "/v1/forms/new", primary: true }], rows: [
  { key: "north", title: "North", status: "Planted", tone: "ok" }] };
const FIELDS = [{ key: "name", label: "Name", kind: "text", required: true }, { key: "size", label: "Size", kind: "number", default: 3 }];
const FORM = { contract: "v1", kind: "form", title: "New thing", fields: FIELDS, submit: { label: "Show the plan", plan: { action: "create" } } };
const EMPTY = { "/api/v1/plugins": { plugins: [], registered: [], folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] } };
function world(extra: Record<string, Answer> = {}) {
  const pages = Object.fromEntries(["beds", "kettle"].flatMap((id) => [
    [`/api/v1/plugins/${id}/pages/list`, LIST], [`/api/v1/plugins/${id}/pages/form`, FORM], [`/api/v1/plugins/${id}/forms/new`, FORM]]));
  return mockApi({ ...EMPTY, "/api/v1/plugins": { plugins: [tool("beds", "Beds"), tool("kettle", "Kettle")], registered: [], folder: null },
    ...pages, ...extra });
}

describe("sign-out in two tabs", () => {
  it("Sign out in this tab tells the other tabs at once", async () => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    mockApi({ ...EMPTY, "POST /signin/sign-out": () => ({ body: { signed_out: true, next: "https://idp.example.com/logout" } }) });
    openAt("/");
    await userEvent.click((await screen.findAllByRole("button", { name: "Sign out" }))[0]);
    await waitFor(() => expect(go).toHaveBeenCalledWith("https://idp.example.com/logout"));
    expect(JSON.parse(localStorage.getItem(TAB_KEY)!)).toMatchObject({ kind: "signout" });
  });

  it("Sign out in another tab sends this tab to the signed-out page at once, with nothing typed left to ask about", async () => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    world();
    openAt("/p/beds/list");
    await userEvent.click(await screen.findByRole("button", { name: "New thing" }));
    await userEvent.type(await screen.findByLabelText("Name"), "west");
    const before = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(true);
    otherTab({ kind: "signout" });
    await waitFor(() => expect(go).toHaveBeenCalledWith("/signin/signed-out"));
    const after = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("a tab already on a sign-in page is not sent anywhere", () => {
    const go = vi.spyOn(window.location, "assign").mockImplementation(() => {});
    const back = window.location.pathname;
    window.history.pushState({}, "", "/signin/signed-out");
    signedOutInOtherTab();
    expect(go).not.toHaveBeenCalled();
    window.history.pushState({}, "", back);
  });

  it("a made-up person picked in another tab makes this tab ask who is signed in and load afresh as them", async () => {
    let me: unknown = ADMIN_ME;
    world({ "/api/v1/me": () => ({ body: me }) });
    openAt("/p/beds/list");
    await screen.findByText("North");
    expect(reload).not.toHaveBeenCalled();
    me = { ...ADMIN_ME, person: { id: "ana", name: "Ana" } };
    otherTab({ kind: "session" });
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });
});

describe("settings in two tabs", () => {
  const TAGS = "/api/v1/settings/tags";
  const owner = { key: "Owner", rule: "required", values: [], help: "Who" }, team = { key: "Team", rule: "suggested", values: ["red"], help: "" };
  const BASE = [{ key: "Project", rule: "required", values: [], help: "What it is for" }, { key: "Environment", rule: "required", values: ["dev"], help: "" }];
  const tagDoc = (rules: unknown[], base: string) => ({ file: "/x/tags.toml", exists: true, base, problem: null, rules });
  function sharedTags() {
    let doc = tagDoc([owner, team], "b1");
    let k = 1;
    const calls = mockApi({ ...EMPTY, [TAGS]: () => ({ body: doc }), ["PUT " + TAGS]: (_u: string, b: unknown) => {
      const body = b as { rules: unknown[]; base: string };
      if (body.base !== doc.base) return { status: 409, body: { error: "Someone saved the tag rules after you opened this page." } };
      doc = tagDoc(body.rules, `b${++k}`);
      return { body: doc };
    } });
    return { calls, set: (rules: unknown[]) => { doc = tagDoc(rules, `b${++k}`); }, now: () => doc };
  }

  it("Tags saved in another tab show here by itself; a stale card keeps what was typed and asks for a second Save", async () => {
    const s = sharedTags();
    openAt("/settings/tags");
    const table = () => screen.getByRole("table", { name: "Your tags" });
    await screen.findByRole("button", { name: "Edit Team" });
    expect(table()).toHaveTextContent("Owner");
    expect(table()).toHaveTextContent("Team");
    const reads = () => s.calls.filter((c) => c.method === "GET" && c.url === TAGS).length;

    // Another tab saves: this list is read again without coming back to the tab.
    const before = reads();
    s.set([owner, ...BASE, { ...team, help: "From the other tab" }]);
    otherTab({ kind: "settings", area: "tags" });
    await waitFor(() => expect(reads()).toBe(before + 1));
    await waitFor(() => expect(table()).toHaveTextContent("From the other tab"));

    // This tab opens Team and types; another tab saves again before Save is pressed.
    await userEvent.click(screen.getByRole("button", { name: "Edit Team" }));
    const card = within(await screen.findByTestId("sheet"));
    await userEvent.clear(card.getByLabelText(/^What it is for/));
    await userEvent.type(card.getByLabelText(/^What it is for/), "Which team");
    const beforeSecond = reads();
    s.set([owner, ...BASE, { ...team, values: ["red", "blue"] }]);
    otherTab({ kind: "settings", area: "tags" });
    await waitFor(() => expect(reads()).toBe(beforeSecond + 1));
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    expect(await card.findByTestId("draft-moved")).toHaveTextContent("press Save again");
    expect(card.getByLabelText(/^What it is for/)).toHaveValue("Which team");
    expect(s.calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(s.now().rules).toEqual([owner, ...BASE, { ...team, values: ["red", "blue"], help: "Which team" }]));
  });

  it("a tool's settings saved in another tab show here; a card with no base is refused plainly, not saved over", async () => {
    const API = "/api/v1/plugins/beds/settings";
    const sections = [{ key: "a", label: "Water", fields: [{ key: "litres", label: "Litres", kind: "number" }, { key: "rain", label: "Rain only", kind: "toggle" }] }];
    let values = { litres: 5, rain: false };
    const doc = () => ({ plugin: { id: "beds", name: "Beds", label: "Beds" }, sections, values, base: null, waiting: {},
      status: [], problem: null, answering: true });
    const calls = world({ [API]: () => ({ body: doc() }),
      ["PUT " + API]: (_u: string, b: unknown) => { values = (b as { values: typeof values }).values; return { body: doc() }; } });
    openAt("/settings/tools/beds");
    await screen.findByRole("button", { name: "Edit Water" });
    const water = () => screen.getByRole("table", { name: "Water" });
    expect(within(water()).getByText("5")).toBeInTheDocument();
    const reads = () => calls.filter((c) => c.method === "GET" && c.url === API).length;

    values = { litres: 9, rain: false };
    const before = reads();
    otherTab({ kind: "settings", area: "plugin", plugin: "beds" });
    await waitFor(() => expect(reads()).toBe(before + 1));
    await waitFor(() => expect(within(water()).getByText("9")).toBeInTheDocument());

    await userEvent.click(screen.getByRole("button", { name: "Edit Water" }));
    const card = within(await screen.findByTestId("sheet"));
    await userEvent.clear(card.getByLabelText("Litres"));
    await userEvent.type(card.getByLabelText("Litres"), "8");
    values = { litres: 9, rain: true };
    otherTab({ kind: "settings", area: "plugin", plugin: "beds" });
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    expect(await card.findByTestId("draft-moved")).toHaveTextContent("press Save again");
    expect(card.getByLabelText("Litres")).toHaveValue("8");
    expect(calls.filter((c) => c.method === "PUT")).toHaveLength(0);
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(values).toEqual({ litres: 8, rain: true }));
  });

  it("Naming saved in another tab reads the naming page again", async () => {
    const NAMING = "/api/v1/settings/naming";
    const svc = (pattern: string) => ({ service: "s3", label: "S3 bucket", pattern, default: "{scope}-{code}", source: "file",
      fields: ["scope", "code"], chars: "letters", max: 63, help: "", examples: { project: "crm-a7f3", personal: "ana-a7f3" } });
    let doc = { file: "/x", exists: true, base: "n1", problem: null, services: [svc("{scope}-{code}")] };
    const calls = mockApi({ ...EMPTY, [NAMING]: () => ({ body: doc }) });
    openAt("/settings/naming");
    expect(await screen.findByText("{scope}-{code}")).toBeInTheDocument();
    const reads = () => calls.filter((c) => c.method === "GET" && c.url === NAMING).length;
    const before = reads();
    doc = { ...doc, base: "n2", services: [svc("{code}-{scope}")] };
    otherTab({ kind: "settings", area: "naming" });
    await waitFor(() => expect(reads()).toBe(before + 1));
    expect(await screen.findByText("{code}-{scope}")).toBeInTheDocument();
  });

  it("Updates changed in another tab reads the updates page again", async () => {
    const U = "/api/v1/updates";
    const view = (channel: string) => ({ check: "daily", channel, sample: true, running: null, console: "1.0", problem: null,
      checked_at: null, reached: null, why: "", offer: null, command: "", by_apt: false });
    let doc = view("stable");
    const calls = mockApi({ ...EMPTY, [U]: () => ({ body: doc }) });
    openAt("/settings/updates");
    expect(await screen.findByText("Not checked yet.")).toBeInTheDocument();
    const reads = () => calls.filter((c) => c.method === "GET" && c.url === U).length;
    const before = reads();
    doc = view("edge");
    otherTab({ kind: "settings", area: "updates" });
    await waitFor(() => expect(reads()).toBe(before + 1));
    await waitFor(() => expect(screen.getByRole("radio", { name: /^Edge/ })).toHaveAttribute("aria-checked", "true"));
  });
});

describe("browser choices in two tabs", () => {
  const AGENTS = { rows: [
    { plugin: "buoys", key: "wind", label: "Wind check", tone: "broken" },
    { plugin: "buoys", key: "tide", label: "Tide check", tone: "attention" },
    { plugin: "charts", key: "plot", label: "Plotter", tone: "ok" },
  ] };

  it("hidden agents stay in step, and a hide here keeps what another tab hid meanwhile; Undo removes only this one", async () => {
    mockApi({ ...EMPTY, "/api/v1/plugins/agents": AGENTS });
    openAt("/");
    const agents = () => screen.getByRole("navigation", { name: "Agents" });
    await within(await screen.findByRole("navigation", { name: "Agents" })).findByRole("link", { name: /Wind check/ });
    // Another tab hid Wind check: this menu follows through the storage event.
    saveHiddenAgents(["plugin:buoys:wind"]);
    fireEvent(window, Object.assign(new Event("storage"), { key: HIDDEN_KEY }));
    await waitFor(() => expect(within(agents()).queryByRole("link", { name: /Wind check/ })).toBeNull());
    // Another tab hid Tide check too, but this tab has not heard yet: hiding Plotter here keeps all three.
    localStorage.setItem(HIDDEN_KEY, JSON.stringify(["plugin:buoys:wind", "plugin:buoys:tide"]));
    await userEvent.click(within(agents()).getByRole("button", { name: "Hide Plotter from menu" }));
    expect(hiddenAgents().sort()).toEqual(["plugin:buoys:tide", "plugin:buoys:wind", "plugin:charts:plot"]);
    await userEvent.click(await screen.findByRole("button", { name: "Undo" }));
    expect(hiddenAgents().sort()).toEqual(["plugin:buoys:tide", "plugin:buoys:wind"]);
  });

  it("Customize Home follows another tab, and a change here hides on top of what it saved, keeping both", async () => {
    mockApi({ ...EMPTY });
    openAt("/");
    await userEvent.click(await screen.findByRole("button", { name: "Customize" }));
    const sheet = within(await screen.findByTestId("sheet"));
    expect(sheet.getByRole("checkbox", { name: "Show Needs you" })).toBeChecked();
    saveLayout({ order: [], hidden: ["needs"], size: {} });
    fireEvent(window, Object.assign(new Event("storage"), { key: LAYOUT_KEY }));
    await waitFor(() => expect(sheet.getByRole("checkbox", { name: "Show Needs you" })).not.toBeChecked());
    // Another tab hid Now too, but this tab has not heard yet: hiding Tools here keeps all three.
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ order: [], hidden: ["needs", "now"], size: {} }));
    await userEvent.click(sheet.getByRole("checkbox", { name: "Show Tools you can add" }));
    expect(loadLayout().hidden.sort()).toEqual(["needs", "now", "tools"]);
  });

  it("changeLayout changes only what it names, keeps another tab's change, and Reset clears it", () => {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ order: ["a", "b"], hidden: ["b"], size: { a: "wide" }, lead: "t1" }));
    const next = changeLayout((latest) => ({ ...latest, hidden: [...latest.hidden, "c"], size: { ...latest.size, c: "half" } }));
    expect(next).toMatchObject({ order: ["a", "b"], hidden: ["b", "c"], size: { a: "wide", c: "half" } });   // the large first card is gone: a saved choice of it is left out
    expect(loadLayout()).toEqual(next);
    expect(changeLayout(() => null)).toEqual({ order: [], hidden: [], size: {} });
    expect(localStorage.getItem(LAYOUT_KEY)).toBeNull();
  });

  it("a browser that will not store keeps Home's layout and hidden agents in this tab", async () => {
    const fallback = { order: ["a"], hidden: ["x"], size: {} };
    const get = vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("no storage"); });
    const set = vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("no storage"); });
    expect(changeLayout((latest) => ({ ...latest, hidden: [...latest.hidden, "y"] }), fallback).hidden).toEqual(["x", "y"]);
    get.mockRestore(); set.mockRestore();

    mockApi({ ...EMPTY, "/api/v1/plugins/agents": AGENTS });
    openAt("/");
    const agents = () => screen.getByRole("navigation", { name: "Agents" });
    await within(await screen.findByRole("navigation", { name: "Agents" })).findByRole("link", { name: /Wind check/ });
    vi.spyOn(localStorage, "getItem").mockImplementation(() => { throw new Error("no storage"); });
    vi.spyOn(localStorage, "setItem").mockImplementation(() => { throw new Error("no storage"); });
    await userEvent.click(within(agents()).getByRole("button", { name: "Hide Wind check from menu" }));
    await userEvent.click(within(agents()).getByRole("button", { name: "Hide Tide check from menu" }));
    expect(within(agents()).queryByRole("link", { name: /Wind check/ })).toBeNull();
    expect(within(agents()).queryByRole("link", { name: /Tide check/ })).toBeNull();
  });
});
