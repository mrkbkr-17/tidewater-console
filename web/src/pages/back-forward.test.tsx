import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { LAYOUT_KEY } from "@/components/blocks/home-layout";

// Back, forward, reload and two open tabs, with two made-up tools: Beds and Kettle.

const reload = vi.fn();
beforeEach(() => { reload.mockClear(); vi.spyOn(window.location, "reload").mockImplementation(reload); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

const tool = (id: string, name: string) => ({ id, name, version: "1.0.0", answering: true, section: { label: name },
  tabs: [{ key: "list", label: `${name} list`, kind: "list", source: "/v1/pages/list" }, { key: "form", label: `${name} form`, kind: "form", source: "/v1/pages/form" }],
  request_types: [], agents: [], now_checks: [] });
const rows = ["North", "South", "Northeast"].map((t) => ({ key: t.toLowerCase(), title: t, status: "Planted", tone: "ok", facets: { soil: t === "South" ? "Clay" : "Loam" },
  open: `/v1/pages/rows/${t.toLowerCase()}` }));
const LIST = { contract: "v1", kind: "list", title: "Things", empty: "None.", search: true, filters: [{ key: "soil", label: "Soil" }],
  actions: [{ key: "new", label: "New thing", form: "/v1/forms/new", primary: true }], rows };
const FIELDS = [{ key: "name", label: "Name", kind: "text", required: true }, { key: "size", label: "Size", kind: "number", default: 3 }];
const FORM = (fields: unknown[] = FIELDS) => ({ contract: "v1", kind: "form", title: "New thing", fields, submit: { label: "Show the plan", plan: { action: "create" } } });
const PLAN = { status: "planned", plan: { action: "create", seal: "s" }, summary: ["1. Make it"] };

function world(extra: Record<string, Answer> = {}) {
  const pages = Object.fromEntries(["beds", "kettle"].flatMap((id) => [
    [`/api/v1/plugins/${id}/pages/list`, LIST], [`/api/v1/plugins/${id}/pages/form`, FORM()], [`/api/v1/plugins/${id}/forms/new`, FORM()],
    [`/api/v1/plugins/${id}/pages/rows/`, { contract: "v1", kind: "detail", title: "A row", facts: [{ label: "Crop", value: "Leeks" }] }],
    [`POST /api/v1/plugins/${id}/plan`, PLAN], [`POST /api/v1/plugins/${id}/apply`, { status: "done" }]]));
  return mockApi({ "/api/v1/plugins": { plugins: [tool("beds", "Beds"), tool("kettle", "Kettle")], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, ...pages, ...extra });
}
const go = (by: number) => act(async () => { window.history.go(by); await new Promise((r) => setTimeout(r, 30)); });
const posts = (calls: Call[], end: string) => calls.filter((c) => c.method !== "GET" && c.url.endsWith(end));
const link = (name: string) => userEvent.click(screen.getAllByRole("link", { name })[0]);
const focusTab = () => act(async () => { window.dispatchEvent(new Event("visibilitychange")); document.dispatchEvent(new Event("visibilitychange")); await new Promise((r) => setTimeout(r, 30)); });

describe("Back and forward", () => {
  it("an open form goes with its page: it never stays over another tool's page", async () => {
    world();
    openAt("/p/kettle/list");
    await screen.findByRole("button", { name: "New thing" });
    await link("Beds");
    await screen.findByText("From Beds", { exact: false });
    await userEvent.click(await screen.findByRole("button", { name: "New thing" }));
    await screen.findByTestId("sheet");
    await go(-1);
    expect(window.location.pathname).toBe("/app/p/kettle/list");
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
  });

  it("what was typed in a form card is back when it is opened again, until it is cancelled", async () => {
    world();
    openAt("/p/kettle/list");
    await screen.findByRole("button", { name: "New thing" });
    await link("Beds");
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/beds/list"));
    await userEvent.click(await screen.findByRole("button", { name: "New thing" }));
    await userEvent.type(await screen.findByLabelText("Name"), "west");
    await go(-1);
    await userEvent.click(await screen.findByRole("button", { name: "New thing" }));   // the other tool's own form is empty
    expect(await screen.findByLabelText("Name")).toHaveValue("");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await go(1);
    await userEvent.click(await screen.findByRole("button", { name: "New thing" }));
    expect(await screen.findByLabelText("Name")).toHaveValue("west");
    expect(screen.getByTestId("draft-back")).toHaveTextContent("What you typed before you left is back.");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "New thing" }));
    expect(await screen.findByLabelText("Name")).toHaveValue("");
    expect(screen.queryByTestId("draft-back")).toBeNull();
  });

  it("a form on a page keeps what was typed, and Start afresh empties it", async () => {
    world();
    openAt("/p/beds/form");
    await userEvent.type(await screen.findByLabelText("Name"), "west");
    await link("Kettle");
    await screen.findByRole("button", { name: "New thing" });
    await go(-1);
    expect(await screen.findByLabelText("Name")).toHaveValue("west");
    await userEvent.click(screen.getByRole("button", { name: "Start afresh" }));
    expect(screen.getByLabelText("Name")).toHaveValue("");
    expect(screen.getByLabelText("Size (optional)")).toHaveValue("3");
  });

  it("left while a change is on its way: it is sent once, how it went is said, and the form is not offered again", async () => {
    let answer = (_: Response) => {};
    const calls = world();
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (url.endsWith("/apply") ? (void inner(url, init), new Promise<Response>((r) => { answer = r; })) : inner(url, init)));
    openAt("/p/beds/list");
    await userEvent.click(await screen.findByRole("button", { name: "New thing" }));
    await userEvent.type(await screen.findByLabelText("Name"), "west");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    await userEvent.click(await screen.findByRole("button", { name: "Make these changes" }));
    act(() => { window.history.pushState({}, "", "/app/services"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    await act(async () => { answer(new Response(JSON.stringify({ error: "Beds: the soil is frozen." }), { status: 422 })); });
    expect(await screen.findByText(/the soil is frozen/)).toBeInTheDocument();
    await go(-1);
    await userEvent.click(await screen.findByRole("button", { name: "New thing" }));
    expect(await screen.findByLabelText("Name")).toHaveValue("");
    expect(posts(calls, "/apply")).toHaveLength(1);
  });

  it("a row opened by its address closes on Back and opens again on Forward", async () => {
    world();
    openAt("/p/beds/list");
    await screen.findByText("North");
    act(() => { window.history.pushState({}, "", "/app/p/beds/list?open=north"); window.dispatchEvent(new PopStateEvent("popstate")); });
    expect(await screen.findByText("Leeks")).toBeInTheDocument();
    await go(-1);
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    await go(1);
    expect(await screen.findByText("Leeks")).toBeInTheDocument();
  });
});

describe("filters", () => {
  it("Clear all clears the words and the filters, and the address agrees", async () => {
    world();
    openAt("/p/beds/list?q=north&f.soil=Loam&keep=1");
    const box = await screen.findByRole("searchbox");
    expect(box).toHaveValue("north");
    await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(box).toHaveValue("");
    await waitFor(() => expect(window.location.search).toBe("?keep=1"));
    expect(await screen.findByText("South")).toBeInTheDocument();
  });

  it("Back brings the words back, in the box too", async () => {
    world();
    openAt("/p/beds/list");
    await userEvent.type(await screen.findByRole("searchbox"), "south");
    await waitFor(() => expect(window.location.search).toBe("?q=south"));
    await link("Kettle");
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveValue(""));
    await go(-1);
    await waitFor(() => expect(screen.getByRole("searchbox")).toHaveValue("south"));
    expect(screen.queryByText("Northeast")).toBeNull();
  });
});

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const TAGS = "/api/v1/settings/tags";
const owner = { key: "Owner", rule: "required", values: [], help: "Who" }, team = { key: "Team", rule: "suggested", values: ["red"], help: "" };
// The three every form has are always on the list; here two of them, beside the owner.
const BASE = [{ key: "Project", rule: "required", values: [], help: "What it is for" }, { key: "Environment", rule: "required", values: ["dev"], help: "" }];
const tagDoc = (rules: unknown[], base: string) => ({ file: "/x/tags.toml", exists: true, base, problem: null, rules });

/** The tag rules as two tabs see them: `set` is the other tab's save; a save with an old base is refused, as by the server. */
function sharedTags() {
  let doc = tagDoc([owner, ...BASE, team], "b1");
  let n = 1;
  const calls = mockApi({ ...EMPTY, [TAGS]: () => ({ body: doc }), ["PUT " + TAGS]: (_u: string, b: unknown) => {
    const body = b as { rules: unknown[]; base: string };
    if (body.base !== doc.base) return { status: 409, body: { error: "Someone saved the tag rules after you opened this page." } };
    doc = tagDoc(body.rules, `b${++n}`);
    return { body: doc };
  } });
  return { calls, set: (rules: unknown[]) => { doc = tagDoc(rules, `b${++n}`); }, now: () => doc };
}
async function editTeam() {
  openAt("/settings/tags");
  await userEvent.click(await screen.findByRole("button", { name: "Edit Team" }));
  const card = within(await screen.findByTestId("sheet"));
  await userEvent.type(card.getByLabelText(/^What it is for/), "Which team");
  return card;
}

describe("two tabs on Settings > Tags", () => {
  it("a rule removed above it in another tab: Save changes the rule that was opened, not the one now in its place", async () => {
    const s = sharedTags();
    const card = await editTeam();
    s.set([owner, team, ...BASE, { ...owner, key: "Stage" }]);
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    expect(await card.findByTestId("draft-moved")).toHaveTextContent("press Save again");
    expect(card.getByLabelText(/^What it is for/)).toHaveValue("Which team");
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(s.now().rules).toEqual([owner, { ...team, help: "Which team" }, ...BASE, { ...owner, key: "Stage" }]);
  });

  it("the same rule changed in another tab: theirs shows, what was typed here stays, and only a second Save saves", async () => {
    const s = sharedTags();
    const card = await editTeam();
    s.set([owner, ...BASE, { ...team, values: ["red", "blue"] }]);
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await card.findByTestId("draft-moved");
    expect(card.getByRole("list", { name: "Values" })).toHaveTextContent("redblue");
    expect(s.now().rules[3]).toEqual({ ...team, values: ["red", "blue"] });
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(s.now().rules[3]).toEqual({ ...team, values: ["red", "blue"], help: "Which team" }));
  });

  it("the rule removed in another tab: said so, and Save adds it again", async () => {
    const s = sharedTags();
    const card = await editTeam();
    s.set([owner, ...BASE]);
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    expect(await card.findByTestId("draft-moved")).toHaveTextContent("was taken off the list");
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(s.now().rules).toEqual([owner, ...BASE, { ...team, help: "Which team" }]));
  });

  it("left half-way and come back: the card opens with what was typed; Cancel drops it", async () => {
    sharedTags();
    await editTeam();
    act(() => { window.history.pushState({}, "", "/app/settings/appearance"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await screen.findByRole("heading", { name: "Appearance", level: 1 });
    await go(-1);
    await userEvent.click(await screen.findByRole("button", { name: "Edit Team" }));
    const card = within(await screen.findByTestId("sheet"));
    expect(card.getByLabelText(/^What it is for/)).toHaveValue("Which team");
    expect(card.getByTestId("draft-back")).toBeInTheDocument();
    await userEvent.click(card.getByRole("button", { name: "Cancel" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit Team" }));
    expect(within(await screen.findByTestId("sheet")).getByLabelText(/^What it is for/)).toHaveValue("");
  });

  it("a save refused after the page was left is still said", async () => {
    let answer = (_: Response) => {};
    sharedTags();
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => (init?.method === "PUT" ? new Promise<Response>((r) => { answer = r; }) : inner(url, init)));
    const card = await editTeam();
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    act(() => { window.history.pushState({}, "", "/app/settings/appearance"); window.dispatchEvent(new PopStateEvent("popstate")); });
    await screen.findByRole("heading", { name: "Appearance", level: 1 });
    await act(async () => { answer(new Response(JSON.stringify({ error: "Some rules need a change.", fields: { "rules.3.help": "Too long." } }), { status: 422 })); });
    expect(await screen.findByText(/Some rules need a change. Too long/)).toBeInTheDocument();
  });
});

describe("two tabs on Naming and a tool's settings", () => {
  it("a pattern saved in another tab is never overwritten unseen", async () => {
    const svc = (pattern: string) => ({ service: "s3", label: "S3 bucket", pattern, default: "{scope}-{code}", source: "file", fields: ["scope", "code"],
      chars: "letters", max: 63, help: "", examples: { project: "crm-a7f3", personal: "ana-a7f3" } });
    let doc = { file: "/x", exists: true, base: "n1", problem: null, services: [svc("{scope}-{code}")] };
    const calls = mockApi({ ...EMPTY, "/api/v1/settings/naming": () => ({ body: doc }), "PUT /api/v1/settings/naming": (_u: string, b: unknown) =>
      ((b as { base: string }).base === doc.base ? { body: doc } : { status: 409, body: { error: "Someone saved the naming rule." } }) });
    openAt("/settings/naming");
    await userEvent.click(await screen.findByRole("button", { name: "Edit S3 bucket" }));
    const card = within(await screen.findByTestId("sheet"));
    await userEvent.type(card.getByLabelText("Pattern"), "-x");
    doc = { ...doc, base: "n2", services: [svc("{code}-{scope}")] };
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await card.findByTestId("draft-moved");
    expect(card.getByLabelText("Pattern")).toHaveValue("{scope}-{code}-x");
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts(calls, "/naming").at(-1)!.body).toEqual({ base: "n2", patterns: { s3: "{scope}-{code}-x" } }));
  });

  it("a tool's section saved in another tab keeps both changes, also when the tool sends no base", async () => {
    const API = "/api/v1/plugins/beds/settings";
    const sections = [{ key: "a", label: "Water", fields: [{ key: "litres", label: "Litres", kind: "number" }, { key: "rain", label: "Rain only", kind: "toggle" }] }];
    let values = { litres: 5, rain: false };
    const calls = world({ [API]: () => ({ body: { plugin: { id: "beds", name: "Beds", label: "Beds" }, sections, values, base: null, waiting: {}, status: [], problem: null, answering: true } }),
      ["PUT " + API]: (_u: string, b: unknown) => ({ body: { plugin: { id: "beds", name: "Beds", label: "Beds" }, sections, values: (b as { values: unknown }).values, base: null, waiting: {}, status: [], problem: null, answering: true } }) });
    openAt("/settings/tools/beds");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Water" }));
    const card = within(await screen.findByTestId("sheet"));
    await userEvent.clear(card.getByLabelText("Litres"));
    await userEvent.type(card.getByLabelText("Litres"), "8");
    values = { litres: 5, rain: true };
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);   // long enough in the other tab for this one to read again
    await focusTab();
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await card.findByTestId("draft-moved");
    expect(posts(calls, "/settings")).toHaveLength(0);
    await userEvent.click(card.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(posts(calls, "/settings")[0]?.body).toEqual({ section: "a", values: { litres: 8, rain: true } }));
  });
});

describe("two tabs, the rest", () => {
  it("a Change form takes over what another tab changed, and keeps what was typed", async () => {
    let size = 3;
    world({ "/api/v1/plugins/beds/pages/form": () => ({ body: FORM([FIELDS[0], { ...FIELDS[1], default: size }]) }) });
    openAt("/p/beds/form");
    await userEvent.type(await screen.findByLabelText("Name"), "west");
    size = 9;
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 60_000);
    await focusTab();
    await waitFor(() => expect(screen.getByLabelText("Size (optional)")).toHaveValue("9"));
    expect(screen.getByLabelText("Name")).toHaveValue("west");
  });

  it("someone else signed in, in another tab: this page is loaded afresh, with nothing typed left", async () => {
    let me: unknown = ADMIN_ME;
    world({ "/api/v1/me": () => ({ body: me }) });
    openAt("/p/beds/form");
    await userEvent.type(await screen.findByLabelText("Name"), "west");
    me = { ...ADMIN_ME, person: { id: "ana", name: "Ana" } };
    expect(reload).not.toHaveBeenCalled();
    await focusTab();
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    const leaving = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(false);
  });

  it("the same in two windows side by side, where coming back is only a focus", async () => {
    let me: unknown = ADMIN_ME;
    world({ "/api/v1/me": () => ({ body: me }) });
    openAt("/p/beds/list");
    await screen.findByText("North");
    me = { ...ADMIN_ME, person: { id: "ana", name: "Ana" } };
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 5_000);
    act(() => { window.dispatchEvent(new Event("focus")); });
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  it("a page the browser brings back as it was left is read again", async () => {
    const calls = world();
    openAt("/p/beds/list");
    await screen.findByText("North");
    const reads = () => calls.filter((c) => c.url.endsWith("/beds/pages/list")).length;
    const before = reads();
    act(() => { window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true })); });
    await waitFor(() => expect(reads()).toBe(before + 1));
  });

  it("Home follows a layout changed in another tab", async () => {
    world();
    openAt("/");
    expect((await screen.findAllByText("Needs you")).length).toBeGreaterThan(0);
    const main = screen.getByRole("main");
    await waitFor(() => expect(within(main).getByRole("heading", { name: "Needs you" })).toBeInTheDocument());
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ order: [], hidden: ["needs"], size: {} }));
    fireEvent(window, Object.assign(new Event("storage"), { key: LAYOUT_KEY }));
    await waitFor(() => expect(within(main).queryByRole("heading", { name: "Needs you" })).toBeNull());
  });
});
