import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { sayPlace, withAsk } from "@/lib/long-list";
import { cleanPage } from "@/lib/page-shape";

// Long lists, answers in the page's place, ways to another tab and old tab keys (contract section 4). A made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const tab = (key: string, kind: string, more = {}) => ({ key, label: key, kind, source: `/v1/pages/${key}`, ...more });
const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [],
  tabs: [tab("home", "summary"), tab("wheels", "list", { was: ["cogs", "Not A Key"] }), tab("plain", "list")] };
const AT = "/api/v1/plugins/mill/pages/";
const NAMES = Array.from({ length: 25 }, (_, n) => `wheel-${n + 1}`);

/** The made-up tool's own search, pick and pages. */
function wheels(url: string) {
  const ask = new URL(url, "http://x").searchParams, q = ask.get("q") || "", yard = ask.get("yard") || "";
  const all = NAMES.filter((n, i) => n.includes(q) && (!yard || (i < 12 ? "north" : "south") === yard));
  const pages = Math.max(1, Math.ceil(all.length / 10)), page = Math.min(pages, Number(ask.get("page")) || 1), from = (page - 1) * 10;
  const rows = all.slice(from, from + 10);
  return { body: { contract: "v1", kind: "list", title: "Wheels", empty: "Nothing fits.", columns: [{ key: "title", label: "Wheel" }, { key: "size", label: "Size" }],
    rows: rows.map((n) => ({ key: n, title: n, cells: { size: "4 m" }, open: `/v1/pages/wheels/${n}` })),
    links: [{ key: "long-next", label: "Older next", open: "/v1/pages/wheels?page=2" }, { key: "about", label: "About wheels", open: "/v1/pages/about" }],
    board: [{ panels: [{ kind: "figures", title: "Yards", rows: [
      { key: "s", label: "south", button: { label: "Show south", open: "/v1/pages/wheels?yard=south", in_place: true } },
      { key: "f", label: "again", button: { label: "Read again", open: "/v1/pages/wheels?fresh=1", in_place: true } }] }] }],
    long: { source: "/v1/pages/wheels", title: yard ? `Wheels in ${yard}` : "All wheels", q, matched: all.length, total: 25,
      pager: { page, pages, from: from + 1, to: from + rows.length, previous: page > 1, next: page < pages, previous_label: "Previous", next_label: "Next", ask: "page" },
      pick: { key: "yard", label: "Yard", all: "All yards", value: yard, choices: [{ value: "north", label: "North" }, { value: "south", label: "South" }] } } } };
}
const PLAIN = { contract: "v1", kind: "list", title: "Plain", rows: [{ key: "a", title: "Alpha" }, { key: "b", title: "Beta" }], search: { placeholder: "Search plain" } };

function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [AT + "wheels"]: wheels, [AT + "wheels/"]: { contract: "v1", kind: "detail", title: "One wheel", facts: [] }, [AT + "plain"]: PLAIN, ...extra });
}
const asked = (calls: Call[]) => calls.filter((c) => c.url.startsWith(AT)).map((c) => c.url.slice(AT.length));
const here = () => window.location.search;

describe("a long list", () => {
  it("shows one page, its count, and asks the tool for the next", async () => {
    const calls = api(); openAt("/p/mill/wheels");
    expect(await screen.findByText("wheel-1")).toBeInTheDocument();
    expect(screen.getByTestId("pager")).toHaveTextContent("Showing 1 to 10 of 25");
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    expect(screen.queryByText("Older next")).toBeNull();
    expect(screen.getByText("About wheels")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Size/ })).toBeNull(); // the headers do not sort one page of many
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("wheel-11")).toBeInTheDocument();
    expect(here()).toBe("?page=2");
    expect(asked(calls)).toContain("wheels?page=2");
  });

  it("a search and a pick go to the tool and start at the first page", async () => {
    const calls = api(); openAt("/p/mill/wheels?page=2");
    expect(await screen.findByText("wheel-11")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Yard"), "south");
    expect(await screen.findByText("Wheels in south")).toBeInTheDocument();
    expect(here()).toBe("?yard=south");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "wheel-2" } });
    await waitFor(() => expect(screen.getByTestId("pager")).toHaveTextContent("Showing 1 to 6 of 6"));
    expect(asked(calls)).toContain("wheels?q=wheel-2&yard=south");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zebra" } });
    expect(await screen.findByText("Nothing fits.")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("zebra");
  });

  it("a page that cannot be read leaves the one before, with the reason", async () => {
    api({ [AT + "wheels"]: (url: string) => (url.includes("page=2") ? { status: 502, body: { detail: "Mill did not answer." } } : wheels(url)) });
    openAt("/p/mill/wheels");
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/not answering/);
    expect(screen.getByText("wheel-1")).toBeInTheDocument();
  });

  it("any other list is asked for as before, whatever its address says", async () => {
    const calls = api(); openAt("/p/mill/plain?q=alp&page=2");
    expect(await screen.findByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByText("Beta")).toBeNull();
    expect(new Set(asked(calls))).toEqual(new Set(["plain"]));
  });
});

describe("a button drawn in the page's place", () => {
  it("draws the answer with no card, and the address says where it is", async () => {
    api(); openAt("/p/mill/wheels");
    await userEvent.click(await screen.findByRole("button", { name: "Show south" }));
    expect(await screen.findByText("Wheels in south")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(here()).toBe("?yard=south");
  });

  it("reading again keeps the search and the page; a failure is one line over the page", async () => {
    let fail = false;
    const calls = api({ [AT + "wheels"]: (url: string) => (fail && url.includes("fresh") ? { status: 502, body: { detail: "Mill did not answer." } } : wheels(url)) });
    openAt("/p/mill/wheels?page=2");
    await screen.findByText("wheel-11");
    await userEvent.click(screen.getByRole("button", { name: "Read again" }));
    await waitFor(() => expect(asked(calls)).toContain("wheels?fresh=1&page=2"));
    expect(here()).toBe("?page=2");
    fail = true;
    await userEvent.click(screen.getByRole("button", { name: "Read again" }));
    expect(await screen.findByText(/^That did not work\. This is still the page from before\./)).toBeInTheDocument();
    expect(screen.getByText("wheel-11")).toBeInTheDocument();
  });
});

describe("ways to another tab", () => {
  const home = (panels: unknown[]) => ({ [AT + "home"]: { contract: "v1", kind: "summary", title: "Mill", board: [{ panels }] } });

  it("a small card is the link; with a label the link is at the foot; a tab that is not theirs is no link", async () => {
    api(home([{ kind: "stat", label: "Stopped", value: 3, go: { tab: "plain", ask: { "f.last": "Stopped" } } },
      { kind: "stat", label: "Hidden", value: 1, go: { tab: "secret" } },
      { kind: "figures", title: "Costs", rows: [{ label: "x", figure: "1" }], go: { tab: "wheels", label: "See all wheels" } }]));
    openAt("/p/mill/home");
    const card = await screen.findByTestId("go-card");
    expect(card).toHaveAttribute("href", "/app/p/mill/plain?f.last=Stopped");
    expect(within(card).getByText("Stopped")).toBeInTheDocument();
    expect(screen.getByText("Hidden").closest("a")).toBeNull();
    expect(screen.getByRole("link", { name: "See all wheels" })).toHaveAttribute("href", "/app/p/mill/wheels");
  });

  it("an old tab's address leads to the one that took its place, with what it asked for", async () => {
    api(); openAt("/p/mill/cogs?page=2");
    expect(await screen.findByText("wheel-11")).toBeInTheDocument();
    expect(window.location.pathname + here()).toBe("/app/p/mill/wheels?page=2");
  });

  it("a note with a button is a box; one without is as it was; a row with a tone and no figure has a dot", async () => {
    api(home([{ kind: "note", title: "Cannot read", tone: "broken", details: "Technical name: Odd", button: { label: "Try again", open: "/v1/pages/home?fresh=1", in_place: true } },
      { kind: "note", title: "Only words" }, { kind: "figures", title: "Needs", rows: [{ label: "one", tone: "broken" }, { label: "two", figure: "2", tone: "ok" }] }]));
    openAt("/p/mill/home");
    const box = await screen.findByTestId("note-box");
    expect(box).toHaveAttribute("role", "alert");
    expect(box).toHaveTextContent("Technical name: Odd");
    expect(within(box).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByText("Only words").closest("[data-testid=note-box]")).toBeNull();
    expect(screen.getAllByTestId("row-dot")).toHaveLength(1);
  });
});

describe("a note over or under a list", () => {
  const sees = { label: "See the check", open: "/v1/pages/plain", in_place: true };
  const draw = (...panels: object[]) => { api({ [AT + "home"]: { contract: "v1", kind: "summary", title: "Home", board: panels.map((p) => ({ panels: [p] })) } }); openAt("/p/mill/home"); };

  it("a small one is a sentence with a link, not a box", async () => {
    draw({ kind: "note", title: "Nothing was changed.", line: "Checked today.", tone: "idle", small: true, button: sees });
    const said = await screen.findByTestId("note-small");
    expect(said).toHaveTextContent(/Nothing was changed\..*Checked today\./);
    expect(within(said).getByRole("link", { name: "See the check" })).toHaveAttribute("href", "/app/p/mill/home?part=plain");
    expect(screen.queryByTestId("note-box")).toBeNull();
  });

  it("news has the bar of a note, a warning the amber one, and what is broken stays red", async () => {
    draw({ kind: "note", title: "a", tone: "attention", news: true, button: sees }, { kind: "note", title: "b", tone: "attention", button: sees }, { kind: "note", title: "c", tone: "broken", news: true, button: sees });
    const [a, b, c] = await screen.findAllByTestId("note-box");
    expect(a).toHaveClass("bg-info-soft"); expect(b).toHaveClass("bg-warn-soft"); expect(c).toHaveClass("bg-crit-soft");
  });
});

describe("what a tool sends is cleaned", () => {
  const page = (more: object) => cleanPage({ contract: "v1", kind: "list", title: "T", rows: [], ...more })!;
  it("an odd long list is a plain list, and a word the console uses is never a tool's", () => {
    for (const long of [7, {}, { source: "/v1/x" }, { source: "/v1/x", pager: { page: 1, pages: 2, ask: "q" } }, { source: "/v1/x", pager: { page: 0, pages: 2, ask: "page" } }])
      expect(page({ long }).long).toBeUndefined();
    const long = page({ long: { source: "/v1/x", pager: { page: 1, pages: 2, ask: "page" }, pick: { key: "open", choices: [] } } }).long!;
    expect(long.pick).toBeUndefined();
    // Not said by the tool: its count of pages says it.
    expect(long.pager).toMatchObject({ previous: false, next: true, next_label: "Next" });
  });
  it("addresses", () => {
    expect(withAsk("/v1/x?a=1", ["q", "page"], new URLSearchParams("q=b&other=2"))).toBe("/v1/x?a=1&q=b");
    expect(withAsk("/v1/x", ["q"], new URLSearchParams("page=2"))).toBe("/v1/x");
    const p = new URLSearchParams("open=k&f.a=b&page=9");
    sayPlace(p, page({ long: { source: "/v1/x", pager: { page: 3, pages: 4, ask: "page" } } }));
    expect(p.toString()).toBe("f.a=b&page=3");
  });
});
