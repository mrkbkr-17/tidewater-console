import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { cleanList, cleanOne, cleanSlow } from "@/lib/why-slow";

afterEach(() => vi.unstubAllGlobals());

const API = "/api/v1/plugins/moon";
const TABS = [{ key: "activity", label: "Queries", kind: "summary", source: "/v1/pages/queries" }, { key: "costs", label: "Costs", kind: "summary", source: "/v1/pages/costs" }];
const at = (more: Record<string, Answer>) => mockApi({
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] },
  "/api/v1/plugins": { plugins: [{ id: "moon", name: "Moon", version: "1.0.0", answering: true, section: { label: "Moon" }, tabs: TABS, request_types: [] }] },
  [`${API}/pages/`]: { kind: "summary", title: "Queries", cards: [{ label: "Today", value: 7 }] },
  [`${API}/`]: () => ({ status: 404, body: { error: "Moon has no such page." } }), ...more });

const row = (id: string, who: string) => ({ id, who, when: "Today at 13:24 UTC", why: "It waited 10 min in line, then ran for 7 s.", took: "10 min 7 s", live: false, pill: null,
  wait_seconds: 600, run_seconds: 7, said: "Waited 10 min, ran 7 s", button: { label: "Details", opens: `/v1/slow/queries/${id}` } });
const plan = { type: "moon", action: "slow-help", fields: { help: "extra" } };
const LEGEND = { wait: "Waiting in line", run: "Running" };
const PAGE = {
  kind: "slow", state: "answer", title: "Why is it slow today?", pill: { label: "Slow since 13:10", tone: "attention" }, warehouse: { value: "w", name: "sample-market", line: "2 nodes" }, note: null,
  answer: { cause: "wait", tone: "attention", title: "Queries are waiting in line.", line: "A typical query now takes 48 seconds." },
  checks: [{ key: "waiting", title: "Is it waiting?", status: "yes", pill: { label: "Yes", tone: "attention" }, value: "11", unit: "wait now", line: "5 run." }],
  helps: { title: "What helps", line: "Nothing changes until you have said yes.", rows: [
    { key: "extra", title: "Extra capacity", line: "At busy times.", price: "Free for 1 hour", suggested: true, pill: null, button: { label: "See the plan", plan, primary: true } },
    { key: "bigger", title: "Make it bigger", line: "From 2 to 4.", price: "$2 more", pill: null, button: { label: "Open it in AWS", url: "https://us-east-1.console.aws.amazon.com/redshiftv2/home" } },
    { key: "tell", title: "Tell the person", line: "To copy.", price: "Free", pill: null, button: { label: "Write the message", card: { title: "A message for planner-03", intro: "Change it first", text: "Hello", edit: true,
      note: "Nothing is sent.", buttons: [{ label: "Cancel" }, { label: "Copy", copy: "Hello", primary: true }], copied: { title: "Copied.", line: "Nothing was sent." } } } },
    { key: "first", title: "Dashboards first", line: "Short ones.", price: "Free", pill: { label: "An admin can do this", tone: "idle" }, button: null },
    { key: "odd", title: "Something new", line: "", price: "", button: { label: "Go there", opens: "/v1/somewhere/new" } }] },
  missing: ["Changing the size from here is not there yet."],
  longest: { title: "Took longest today", rows: [row("48", "nightly-load")], closed: "", total: 1332, line: "1,332 queries took long.", button: { label: "See all", opens: "/v1/slow/queries" } },
  hours: { title: "Hour by hour", rows: [{ hour: "13", run: 8, wait: 34 }, { hour: "14", run: 8, wait: 0 }], legend: LEGEND, line: "Seconds, today." }, buttons: [{ label: "Look again", opens: "/v1/slow?fresh=1" }],
};
const list = (more = {}) => ({ kind: "slow-queries", state: "list", title: "Queries that took longest", pill: null, warehouse: PAGE.warehouse, note: null, summary: "1,153 queries took long.", heading: "Today, longest first",
  rows: [row("48", "nightly-load"), row("49", "analyst-01")], filters: [{ key: "all", label: "All", count: 1153 }, { key: "wait", label: "Waited in line", count: 295 }], show: "all", empty: null, legend: LEGEND,
  pager: { page: 1, pages: 24, previous: false, next: true, previous_label: "Previous", next_label: "Next", line: "Showing 1 to 8 of 191" }, placeholder: "Search by person", buttons: [{ label: "Why is it slow", opens: "/v1/slow", primary: true }], ...more });
const ONE = { state: "query", title: "Query 48", note: null, facts: [{ label: "Who", value: "nightly-load" }], why: { title: "Why it took long", line: "It waited." }, tip: { title: "What helps", line: "Less waiting." },
  text: { title: "The query itself", text: "select 1", line: "" }, buttons: [{ label: "Tidy the tables", plan }, { label: "Close" }] };
const planned = { status: "planned", title: "Turn it on?", will: ["It helps."], wont: ["Your data stays."], undo: "Press Undo.", confirm_label: "Turn on", summary: ["x"], notes: [], plan: { sealed: 1 } };

describe("Why is it slow today", () => {
  it("one answer, the checks, what helps, the longest and the hours", async () => {
    at({ [`${API}/slow`]: PAGE });
    openAt("/p/moon/activity/slow");
    expect(await screen.findByText("Queries are waiting in line.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Why is it slow today?" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Is it waiting?" })).toHaveTextContent("Yes11wait now5 run.");
    expect(screen.getByRole("link", { name: "Open it in AWS: Make it bigger" })).toHaveAttribute("target", "_blank");
    expect(screen.getByText("An admin can do this")).toBeInTheDocument();
    expect(screen.queryByText("Go there")).toBeNull();   // an address this console does not know
    expect(screen.getByText("Changing the size from here is not there yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See all" })).toHaveAttribute("href", "/app/p/moon/activity/slow/queries");
    expect(screen.getByText("13: 42 seconds. Waiting in line 34, running 8")).toBeInTheDocument();
    expect(screen.getAllByRole("link", { name: "Queries" }).some((l) => l.getAttribute("aria-current") === "page")).toBe(true);   // still the Queries tab
  });

  it("what helps shows its plan first, and the page is read again after the yes", async () => {
    const calls = at({ [`${API}/slow`]: PAGE, [`POST ${API}/plan`]: planned, [`POST ${API}/apply`]: { status: "done", message: "It is on." } });
    openAt("/p/moon/activity/slow");
    await userEvent.click(await screen.findByRole("button", { name: "See the plan: Extra capacity" }));
    const card = await screen.findByRole("dialog", { name: "Turn it on?" });
    expect(card).toHaveTextContent("It helps.");
    expect(calls.find((c) => c.url.endsWith("/plan"))!.body).toEqual(plan);
    expect(calls.some((c) => c.url.endsWith("/apply"))).toBe(false);
    const reads = calls.filter((c) => c.url.includes("/slow")).length;
    await userEvent.click(within(card).getByRole("button", { name: "Turn on" }));
    await waitFor(() => expect(calls.filter((c) => c.url.includes("/slow")).length).toBeGreaterThan(reads));
    expect(calls.find((c) => c.url.endsWith("/apply"))!.body).toEqual({ plan: { sealed: 1 } });
  });

  it("what is on shows with Undo in every state, not only when it is slow", async () => {
    const undo = { type: "moon", action: "slow-help", fields: { help: "extra", undo: true } };
    const on = { title: "What helps", line: "", rows: [{ key: "extra", title: "Extra capacity is on since 25 December", line: "Lends more.", price: "Free", suggested: false, state: "on", pill: { label: "On", tone: "ok" },
      button: { label: "Undo", plan: undo } }] };
    const quiet = { ...PAGE, checks: [], missing: [], longest: null, hours: null, helps: on };
    const note = { tone: "idle", title: "It is paused.", line: "", buttons: [] };
    for (const doc of [{ ...quiet, state: "answer", answer: { cause: "calm", tone: "ok", title: "It is not slow now.", line: "" } }, { ...quiet, state: "empty", answer: { tone: "idle", title: "No one has used it today.", line: "" } },
      { ...quiet, state: "paused", answer: null, note }, { ...quiet, state: "blind", answer: null, note }, { ...quiet, state: "unread", answer: null, note }]) {
      const calls = at({ [`${API}/slow`]: doc, [`POST ${API}/plan`]: planned });
      const page = openAt("/p/moon/activity/slow");
      const row = (await screen.findByText("Extra capacity is on since 25 December")).closest("li")!;
      expect(within(row).getByText("On")).toBeInTheDocument();
      await userEvent.click(within(row).getByRole("button", { name: /^Undo/ }));
      expect(await screen.findByRole("dialog", { name: "Turn it on?" })).toBeInTheDocument();
      expect(calls.find((c) => c.url.endsWith("/plan"))!.body).toEqual(undo);
      page.unmount();
    }
  });

  it("an Undo that cannot be pressed now is grey, its row says why, and it asks for nothing", async () => {
    const calls = at({ [`${API}/slow`]: { ...PAGE, state: "unread", answer: null, checks: [], missing: [], longest: null, hours: null, note: { tone: "attention", title: "This is not known now.", line: "", buttons: [] },
      helps: { title: "What helps", line: "", rows: [{ key: "extra", title: "Extra capacity was on when AWS was last read", line: "You can’t undo it now. Reading took too long.", price: "Free", state: "unread",
        pill: { label: "Not known", tone: "idle" }, button: { label: "Undo", disabled: true } }] } } });
    openAt("/p/moon/activity/slow");
    const row = (await screen.findByText("Extra capacity was on when AWS was last read")).closest("li")!;
    expect(row).toHaveTextContent("Not knownYou can’t undo it now. Reading took too long.");
    const undo = within(row).getByRole("button", { name: /^Undo/ });
    expect(undo).toBeDisabled();
    await userEvent.click(undo, { pointerEventsCheck: 0 });
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("the message is changed and copied, and nothing is sent", async () => {
    const calls = at({ [`${API}/slow`]: PAGE });
    openAt("/p/moon/activity/slow");
    const user = userEvent.setup();   // with a clipboard
    await user.click(await screen.findByRole("button", { name: "Write the message: Tell the person" }));
    const card = await screen.findByRole("dialog", { name: "A message for planner-03" });
    await user.type(within(card).getByLabelText("Change it first"), " there");
    await user.click(within(card).getByRole("button", { name: "Copy" }));
    expect(await within(card).findByText("Nothing was sent.")).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toBe("Hello there");
    await user.click(within(card).getByRole("button", { name: "Back" }));
    expect(within(card).getByLabelText("Change it first")).toHaveValue("Hello there");
    expect(calls.every((c) => c.method === "GET")).toBe(true);
  });

  it("Look again asks the tool to read anew", async () => {
    const calls = at({ [`${API}/slow`]: (url: string) => ({ body: url.includes("fresh=1") ? { ...PAGE, answer: { tone: "ok", title: "It is not slow now.", line: "" } } : PAGE }) });
    openAt("/p/moon/activity/slow?example=wait");
    await userEvent.click(await screen.findByRole("button", { name: "Look again" }));
    expect(await screen.findByText("It is not slow now.")).toBeInTheDocument();
    expect(calls.some((c) => c.url === `${API}/slow?example=wait&fresh=1`)).toBe(true);
  });

  it("not known: why, and the way to the line", async () => {
    at({ [`${API}/slow`]: { ...PAGE, state: "blind", answer: null, helps: null, missing: [], longest: null, hours: null, note: { tone: "broken", title: "Tidewater can’t see everyone’s queries", line: "So it can’t tell.",
      buttons: [{ label: "Show me the line", opens: "/v1/setup/queries", primary: true }, { label: "Check again", opens: "/v1/slow?fresh=1" }] } } });
    openAt("/p/moon/activity/slow");
    expect(await screen.findByRole("alert")).toHaveTextContent("Tidewater can’t see everyone’s queries");
    expect(screen.getByRole("link", { name: "Show me the line" })).toHaveAttribute("href", "/app/settings/tools/moon/queries");
    expect(screen.getByRole("button", { name: "Check again" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Look again" })).toBeNull();
  });
});

describe("The line on the Overview", () => {
  const OVER = { key: "over", label: "Overview", kind: "summary", source: "/v1/pages/overview" };
  const tool = (tabs: unknown[]) => ({ plugins: [{ id: "moon", name: "Moon", version: "1.0.0", answering: true, section: { label: "Moon" }, tabs, request_types: [] }] });
  const NOTE = { kind: "note", key: "slow", tone: "attention", title: "Queries are waiting in line", line: "Slow since 13:10 UTC.", button: { label: "Why is it slow today?", open: "/v1/slow", primary: true } };
  const over = { [`${API}/pages/overview`]: { kind: "summary", title: "Moon", board: [{ panels: [NOTE] }] }, [`${API}/slow`]: PAGE };

  it("its button leads to the page, on the same day, and the tool is not asked for the answer before", async () => {
    const calls = at({ ...over, "/api/v1/plugins": tool([OVER, ...TABS]) });
    openAt("/p/moon/over?example=heavy");
    const link = await screen.findByRole("link", { name: "Why is it slow today?" });
    expect(link).toHaveAttribute("href", "/app/p/moon/activity/slow?example=heavy");
    expect(calls.some((c) => c.url === `${API}/pages/overview?example=heavy`)).toBe(true);
    expect(calls.some((c) => c.url.startsWith(`${API}/slow`))).toBe(false);
    await userEvent.click(link);
    expect(await screen.findByRole("heading", { level: 1, name: "Why is it slow today?" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("somebody without the Queries tab reads the line and gets no button", async () => {
    at({ ...over, "/api/v1/plugins": tool([OVER, TABS[1]]) });
    openAt("/p/moon/over");
    expect(await screen.findByText("Queries are waiting in line")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Why is it slow today?" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Why is it slow today?" })).toBeNull();
  });
});

describe("The queries that took longest", () => {
  it("searched, narrowed and paged by the tool; the address keeps it", async () => {
    const calls = at({ [`${API}/slow/queries`]: list() });
    openAt("/p/moon/activity/slow/queries?example=heavy");
    expect(await screen.findByText("Showing 1 to 8 of 191")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe(`${API}/slow/queries?example=heavy&page=2`));
    await userEvent.click(screen.getByRole("button", { name: "Waited in line 295" }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe(`${API}/slow/queries?example=heavy&show=wait`));
    await userEvent.type(screen.getByRole("searchbox"), "analyst");
    await waitFor(() => expect(calls.at(-1)!.url).toBe(`${API}/slow/queries?example=heavy&search=analyst&show=wait`));
    expect(window.location.search).toBe("?example=heavy&show=wait&search=analyst");
    expect(screen.getByRole("link", { name: "Why is it slow" })).toHaveAttribute("href", "/app/p/moon/activity/slow?example=heavy");
  });

  it("a button pressed right after typing keeps its choice when the typed words follow", async () => {
    const calls = at({ [`${API}/slow/queries`]: list() });
    openAt("/p/moon/activity/slow/queries");
    await userEvent.type(await screen.findByRole("searchbox"), "an");
    await userEvent.click(screen.getByRole("button", { name: /^Waited in line/ }));   // before the typing has rested
    await waitFor(() => expect(calls.at(-1)!.url).toContain("search=an"));
    expect(window.location.search).toBe("?show=wait&search=an");
  });

  it("Details opens one, and its button shows a plan", async () => {
    at({ [`${API}/slow/queries`]: list(), [`${API}/slow/queries/48`]: ONE, [`POST ${API}/plan`]: planned });
    openAt("/p/moon/activity/slow/queries");
    await userEvent.click(await screen.findByRole("button", { name: "Details: nightly-load, 48" }));
    const card = await screen.findByRole("dialog", { name: "Query 48" });
    expect(card).toHaveTextContent("It waited.");
    expect(within(card).getByText("select 1")).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Tidy the tables" }));
    expect(await screen.findByRole("dialog", { name: "Turn it on?" })).toBeInTheDocument();
  });

  it("nothing took long; and a person who sees none is told why", async () => {
    let doc = list({ state: "empty", rows: [], filters: [], pager: null, empty: { title: "Nothing took long today", line: "No query took longer than 10 seconds." } });
    at({ [`${API}/slow/queries`]: () => ({ body: doc }) });
    const first = openAt("/p/moon/activity/slow/queries");
    expect(await screen.findByText("Nothing took long today")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
    first.unmount();
    doc = list({ state: "closed", rows: [], filters: [], pager: null, note: { tone: "idle", title: "", line: "Only an admin sees the queries here.", buttons: [] } });
    openAt("/p/moon/activity/slow/queries");
    expect(await screen.findByText("Only an admin sees the queries here.")).toBeInTheDocument();
  });
});

describe("The way there, and an older tool", () => {
  it("the Queries tab leads to it with the answer; another tab does not ask", async () => {
    const calls = at({ [`${API}/slow`]: PAGE });
    const first = openAt("/p/moon/activity");
    expect(await screen.findByRole("link", { name: "Why is it slow" })).toHaveAttribute("href", "/app/p/moon/activity/slow");
    expect(screen.getByText("Queries are waiting in line.")).toBeInTheDocument();
    first.unmount();
    calls.length = 0;
    openAt("/p/moon/costs");
    expect(await screen.findByText("Today")).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes("/slow"))).toBe(false);
  });

  it("an older tool's tab is as before, and the address says so without an error", async () => {
    const calls = at({});
    const first = openAt("/p/moon/activity");
    expect(await screen.findByText("Today")).toBeInTheDocument();
    await waitFor(() => expect(calls.some((c) => c.url === `${API}/slow`)).toBe(true));
    expect(screen.queryByRole("link", { name: "Why is it slow" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    first.unmount();
    openAt("/p/moon/activity/slow");
    expect(await screen.findByText(/does not have this screen yet/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

it("odd answers are read part by part, and an address that is not AWS's console is no button", () => {
  for (const odd of [null, 7, [], { checks: "x", rows: [null, {}], helps: 3, hours: { rows: [{}] } }]) {
    expect(cleanSlow(odd)).toMatchObject({ checks: [], helps: null, longest: null, hours: null, note: null });
    expect(cleanList(odd)).toMatchObject({ rows: [], filters: [], pager: null });
    expect(cleanOne(odd)).toMatchObject({ facts: [], parts: [], text: null });
  }
  expect(cleanSlow({ buttons: [{ label: "a", url: "https://evil.test/" }, { label: "b" }] }).buttons).toEqual([]);
  expect(cleanSlow({ buttons: [{ label: "c", disabled: true, plan }, { disabled: true }] }).buttons).toEqual([expect.objectContaining({ label: "c", disabled: true, plan: null })]);
});
