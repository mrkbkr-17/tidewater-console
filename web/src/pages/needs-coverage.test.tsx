import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, openNeed } from "@/components/blocks/ops-testkit";

// Home's Needs you feed and its answers with made-up tools: questions that
// are open, answered (they leave the feed), expired or answered elsewhere (410: a note, and they leave), and refused
// (amber with the reason; red when something broke). The feed is read from a stand-in that changes as answers land.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const tool = (id: string, label: string) => ({
  id, name: label, version: "1.0.0", answering: true, section: { label },
  tabs: [{ key: "overview", label: label + " overview", kind: "summary", source: "/v1/pages/overview" }],
  request_types: [], agents: [], now_checks: [],
});
const reg = (id: string) => ({ id, name: id, state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 1, checked_at: null });
const YES_NO = [{ key: "yes", label: "Yes", what: "It goes ahead.", suggested: true }, { key: "no", label: "No", what: "Nothing happens." }];
const Q = (plugin: string, id: string, extra: Record<string, unknown> = {}) => ({
  id, title: "Question " + id + "?", why: "Because " + id + ".", plugin, plugin_name: plugin === "desk" ? "Desk" : "Shelf",
  choices: YES_NO, ...extra });

/** The two tools, their overview pages, and a feed that holds what is still open. */
function world(open: ReturnType<typeof Q>[], answers: Record<string, (body: unknown) => { status?: number; body: unknown }>) {
  const items = [...open];
  const base = {
    "/api/v1/plugins": { plugins: [tool("desk", "Desk"), tool("shelf", "Shelf")], registered: [reg("desk"), reg("shelf")], folder: null },
    "/api/v1/plugins/desk/pages/overview": { contract: "v1", kind: "summary", title: "Desk overview" },
    "/api/v1/plugins/shelf/pages/overview": { contract: "v1", kind: "summary", title: "Shelf overview" },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/needs": () => ({ body: { items, total: items.length, not_answering: [] } }),
  };
  const posts = Object.fromEntries(Object.entries(answers).map(([key, fn]) => [
    "POST /api/v1/plugins/" + key + "/answer", (_url: string, body: unknown) => {
      const r = fn(body);
      const [plugin, , id] = key.split("/");
      // An answer taken, or a question that is gone: it is no longer in the feed.
      if (!r.status || r.status === 410) {
        const at = items.findIndex((i) => i.plugin === plugin && i.id === decodeURIComponent(id));
        if (at >= 0) items.splice(at, 1);
      }
      return r;
    }]));
  return { calls: mockApi({ ...base, ...posts }), items };
}
/** The card a row opens: everything the item has. */
const card = () => screen.getByTestId("sheet");
const shut = async () => { await userEvent.keyboard("{Escape}"); await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull()); };
const feedReads = (calls: { url: string; method: string }[]) => calls.filter((c) => c.method === "GET" && c.url === "/api/v1/plugins/needs").length;

describe("open questions", () => {
  it("lists every tool's questions in one feed, the same id from two tools as two questions", async () => {
    world([Q("desk", "a"), Q("shelf", "a"), Q("shelf", "b", { own_words: true, choices: undefined })], {});
    openAt("/");
    expect(await screen.findByText("3 things need you.")).toBeInTheDocument();
    expect(screen.getAllByText("Question a?")).toHaveLength(2);
    expect(await openNeed("Question a?")).toHaveTextContent("Because a. · from Desk");
    await shut();
    expect(await openNeed("Question a?", 1)).toHaveTextContent("Because a. · from Shelf");
    await shut();
    // A question answered only in words: Answer waits for the words.
    const b = await openNeed("Question b?");
    expect(within(b).getByRole("button", { name: "Answer" })).toBeDisabled();
    await userEvent.type(within(b).getByLabelText("Or in your own words"), "later");
    expect(within(b).getByRole("button", { name: "Answer" })).toBeEnabled();
  });
});

describe("a question whose title says it all", () => {
  it.each([["empty", ""], ["left out", undefined], ["null", null]])("why %s: the card reads only where it is from, and the row has no second line", async (_, why) => {
    world([Q("desk", "a", { why }), Q("shelf", "b")], {});
    openAt("/");
    const c = await openNeed("Question a?");
    expect(within(c).getByText(/from Desk/).textContent).toBe("from Desk");
    expect(c.textContent).not.toMatch(/·|undefined|null/);
    await shut();
    const row = (title: string) => screen.getAllByTestId("need-row").find((r) => r.textContent!.includes(title))!;
    expect([row("Question a?"), row("Question b?")].map((r) => r.querySelectorAll("p").length)).toEqual([1, 2]);
    expect(within(await openNeed("Question b?")).getByText(/from Shelf/).textContent).toBe("Because b. · from Shelf");
  });
});

describe("answered", () => {
  it("an answer sends the pick, says the tool's own words, and the question leaves the feed", async () => {
    const { calls } = world([Q("desk", "a"), Q("desk", "b")], {
      "desk/needs/a": () => ({ body: { status: "done", message: "Lamp switched on" } }) });
    openAt("/");
    expect(await screen.findByText("2 things need you.")).toBeInTheDocument();
    await openNeed("Question a?");
    await userEvent.click(within(card()).getByRole("radio", { name: "Yes" }));
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    expect(await screen.findByText("Lamp switched on.")).toBeInTheDocument();
    expect(calls).toContainEqual({ url: "/api/v1/plugins/desk/needs/a/answer", method: "POST", body: { choice: "yes" } });
    expect(await screen.findByText("One thing needs you.")).toBeInTheDocument();
    expect(screen.queryByText("Question a?")).toBeNull();
  });

  it("an id with odd characters is sent as one part of the address", async () => {
    const { calls } = world([Q("desk", "off:hall lamp?")], { "desk/needs/off%3Ahall%20lamp%3F": () => ({ body: { status: "done" } }) });
    openAt("/");
    await userEvent.click(within(await openNeed("Question off:hall lamp??")).getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/v1/plugins/desk/needs/off%3Ahall%20lamp%3F/answer")).toBe(true));
    expect(await screen.findByText("Nothing needs you right now.")).toBeInTheDocument();
  });
});

describe("expired or answered elsewhere", () => {
  it("a question that is gone says so in a note and leaves the feed, with no alert left behind", async () => {
    const { calls } = world([Q("desk", "old"), Q("shelf", "c")], {
      "desk/needs/old": () => ({ status: 410, body: { error: "Desk: this question is no longer open (it was answered already, or it expired)" } }) });
    openAt("/");
    expect(await screen.findByText("2 things need you.")).toBeInTheDocument();
    const before = feedReads(calls);
    await openNeed("Question old?");
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    expect(await screen.findByText(/Desk: this question is no longer open/)).toBeInTheDocument();
    await waitFor(() => expect(feedReads(calls)).toBeGreaterThan(before));
    expect(await screen.findByText("One thing needs you.")).toBeInTheDocument();
    expect(screen.queryByText("Question old?")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("refused", () => {
  it("a refusal stays on the question in amber; a failure in red; nothing leaves the feed", async () => {
    world([Q("desk", "no"), Q("desk", "boom")], {
      "desk/needs/no": () => ({ status: 403, body: { error: "Desk: Only the console team may answer this." } }),
      "desk/needs/boom": () => ({ status: 502, body: { error: "Desk: something went wrong on its side; try again in a minute" } }) });
    openAt("/");
    expect(await screen.findByText("2 things need you.")).toBeInTheDocument();
    await openNeed("Question no?");
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    const refused = await within(card()).findByRole("alert");
    expect(refused).toHaveTextContent("Only the console team may answer this.");
    expect(refused).toHaveAttribute("data-tone", "warn");
    await shut();
    await openNeed("Question boom?");
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    const broken = await within(card()).findByRole("alert");
    expect(broken).toHaveAttribute("data-tone", "crit");
    expect(screen.getByText("2 things need you.")).toBeInTheDocument();
  });

  it("a question that changed meanwhile is read again, its reason in amber", async () => {
    const { calls, items } = world([Q("desk", "moved")], {
      "desk/needs/moved": () => ({ status: 409, body: { error: "Desk: Someone changed the lamp." } }) });
    openAt("/");
    await screen.findByText("One thing needs you.");
    await openNeed("Question moved?");
    const before = feedReads(calls);
    items[0] = Q("desk", "moved", { why: "The lamp was moved." });
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    expect(await within(card()).findByRole("alert")).toHaveAttribute("data-tone", "warn");
    await waitFor(() => expect(feedReads(calls)).toBeGreaterThan(before));
    await waitFor(() => expect(card()).toHaveTextContent("The lamp was moved."));
  });

  // The same id, asking something else.
  it("an answer carries the mark of the question as it was shown; after a 409 the new question is drawn, the suggested choice marked again, and its answer carries the new mark", async () => {
    const sent: unknown[] = [];
    const { items } = world([Q("desk", "move", { title: "Move the backups to Dublin?", seen: "mark-1" })], {
      "desk/needs/move": (body) => {
        sent.push(body);
        return (body as { seen?: string }).seen === "mark-2" ? { body: { status: "done", message: "Moved." } }
          : { status: 409, body: { error: "Desk: this question changed while you had it open, so your answer was not sent. Read it again, then answer." } };
      } });
    openAt("/");
    await screen.findByText("One thing needs you.");
    await openNeed("Move the backups to Dublin?");
    await userEvent.click(within(card()).getByRole("radio", { name: "No" }));
    items[0] = Q("desk", "move", { title: "Move the backups to Oregon?", seen: "mark-2" });
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    expect(sent).toEqual([{ choice: "no", seen: "mark-1" }]);
    await waitFor(() => expect(card()).toHaveTextContent("Move the backups to Oregon?"));
    const alert = within(card()).getByRole("alert");
    expect(alert).toHaveTextContent("this question changed while you had it open");
    expect(alert).toHaveAttribute("data-tone", "warn");
    expect(screen.queryByText("Move the backups to Dublin?")).toBeNull();
    // The "No" was for Dublin: it is not kept for Oregon.
    await waitFor(() => expect(within(card()).getByRole("radio", { name: "Yes" })).toBeChecked());
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(sent).toEqual([{ choice: "no", seen: "mark-1" }, { choice: "yes", seen: "mark-2" }]));
    expect(await screen.findByText("Nothing needs you right now.")).toBeInTheDocument();
  });

  it("a question that changes while it is only being read drops the old pick; one read again unchanged keeps it", async () => {
    const { items } = world([Q("desk", "move", { title: "Move the backups to Dublin?", seen: "mark-1", own_words: true })], {});
    openAt("/");
    const again = () => window.dispatchEvent(new Event("visibilitychange"));  // back on the page: the feed is read again
    await screen.findByText("One thing needs you.");
    await openNeed("Move the backups to Dublin?");
    await userEvent.click(within(card()).getByRole("radio", { name: "No" }));
    await userEvent.type(within(card()).getByLabelText("Or in your own words"), "ask me");
    items[0] = Q("desk", "move", { title: "Move the backups to Dublin?", why: "Waiting for 12 minutes.", seen: "mark-1", own_words: true });
    again();
    await waitFor(() => expect(card()).toHaveTextContent("Waiting for 12 minutes."));
    expect(within(card()).getByRole("radio", { name: "No" })).toBeChecked();
    items[0] = Q("desk", "move", { title: "Move the backups to Oregon?", seen: "mark-2", own_words: true });
    again();
    await waitFor(() => expect(card()).toHaveTextContent("Move the backups to Oregon?"));
    expect(within(card()).getByRole("radio", { name: "Yes" })).toBeChecked();
    expect(within(card()).getByLabelText("Or in your own words")).toHaveValue("ask me");
  });

  it("a question with no mark (an older console) is answered as before", async () => {
    const sent: unknown[] = [];
    world([Q("desk", "a")], { "desk/needs/a": (body) => { sent.push(body); return { body: { status: "done" } }; } });
    openAt("/");
    await screen.findByText("One thing needs you.");
    await openNeed("Question a?");
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    await waitFor(() => expect(sent).toEqual([{ choice: "yes" }]));
  });

  it("no answer from the console at all is red, in one plain sentence", async () => {
    world([Q("desk", "a")], {});
    openAt("/");
    await screen.findByText("One thing needs you.");
    await openNeed("Question a?");
    const fetchNow = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) =>
      init?.method === "POST" ? Promise.reject(new TypeError("Failed to fetch")) : fetchNow(url, init)));
    await userEvent.click(within(card()).getByRole("button", { name: "Answer" }));
    const alert = await within(card()).findByRole("alert");
    expect(alert).toHaveTextContent("Could not reach the console.");
    expect(alert).toHaveAttribute("data-tone", "crit");
  });
});
