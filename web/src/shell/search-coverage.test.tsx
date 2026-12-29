import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Call } from "@/components/blocks/ops-testkit";
import type { PluginList } from "@/lib/plugins";

// Ctrl K, the console's search and jump-to, over made-up plug-ins: the pages
// a person sees, rows from the lists a tool marks find, and what it says when nothing matches or a list cannot be read.

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });
beforeEach(() => localStorage.clear());

const tab = (key: string, label: string, kind = "summary", find?: boolean) =>
  ({ key, label, kind, source: "/v1/pages/" + key, ...(find ? { find: true } : {}) });

const TEAM_LIST: PluginList = {
  plugins: [
    { id: "ledger", name: "Harbour ledger", version: "1", answering: true, section: { label: "Harbour" }, request_types: [],
      tabs: [tab("moorings", "Moorings", "list", true), tab("fees", "Fees")], settings: true },
    { id: "gauges", name: "Tide gauge", version: "1", answering: true, request_types: [],
      tabs: [tab("overview", "Overview"), tab("stations", "Stations", "list", true), tab("crew", "Crew", "list")] },
    { id: "lanterns", name: "Lanterns", version: "1", answering: true, request_types: [],
      tabs: [tab("lamps", "Lamps", "list")] },
  ] as never,
  registered: [],
};
// Eleven berths (more than the eight Ctrl K shows per list), every one with a card; one more without.
const berth = (n: number) => {
  const id = String(n).padStart(2, "0");
  return { key: "m" + id, title: "berth-" + id, status: n % 2 ? "Taken" : "Free", tone: "ok", open: "/v1/pages/moorings/m" + id,
    line: n === 3 ? "Long stay until spring" : undefined, facets: { pier: n < 6 ? "North pier" : "South pier" },
    tags: n === 7 ? { owner: "harbourmaster" } : undefined, words: n === 9 ? "visitor pontoon" : undefined };
};
const MOORINGS = { kind: "list", title: "Moorings", rows: [...Array.from({ length: 11 }, (_, i) => berth(i + 1)),
  { key: "slip", title: "slipway", status: "Open", tone: "ok", details: "no card for this one" }] };
const STATIONS = { kind: "list", title: "Stations", rows: [
  { key: "s1", title: "old-berth-gauge", status: "Reading", tone: "ok", line: "Tide 2.4 m", open: "/v1/pages/stations/s1" },
  { key: "s2", title: "berth-gauge", status: "Silent", tone: "attention", open: "/v1/pages/stations/s2" },
  { key: "s3", title: "east-gauge", status: "Reading", tone: "ok" }] };
const PAGES = {
  "/api/v1/plugins/ledger/pages/moorings/m03": { kind: "detail", title: "berth-03", status: "Taken", tone: "ok", facts: [] },
  "/api/v1/plugins/ledger/pages/moorings": MOORINGS,
  "/api/v1/plugins/ledger/pages/fees": { kind: "summary", title: "Fees", cards: [] },
  "/api/v1/plugins/gauges/pages/overview": { kind: "summary", title: "Overview", cards: [] },
  "/api/v1/plugins/gauges/pages/stations": STATIONS,
  "/api/v1/plugins/gauges/pages/crew": { kind: "list", title: "Crew", rows: [{ key: "c1", title: "berth-crew", status: "On", tone: "ok" }] },
  "/api/v1/plugins/lanterns/pages/lamps": { kind: "list", title: "Lamps", rows: [{ key: "l1", title: "berth-lamp", status: "On", tone: "ok" }] },
};
const BASE = { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] },
  "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/plugins/ledger/settings": { plugin: { id: "ledger", label: "Harbour", name: "Harbour ledger" }, answering: true, sections: [] }, ...PAGES };

const main = () => screen.getByRole("navigation", { name: "Main" });
const BOX = "Search tasks, settings, pages and names";
const found = () => screen.queryAllByRole("option").map((o) => o.textContent);
const reads = (calls: Call[], url: string) => calls.filter((c) => c.url === url).length;

/** The console at an address with the team's (or a reader's) tools, then Ctrl K. */
async function ctrlK(path = "/", answers: Record<string, unknown> = {}) {
  const calls = mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST, ...answers });
  openAt(path);
  await within(main()).findByRole("link", { name: "Harbour" });
  await userEvent.keyboard("{Control>}k{/Control}");
  const box = await screen.findByRole("combobox", { name: BOX });
  return { box, calls };
}
async function typeIn(box: HTMLElement, text: string) {
  await userEvent.clear(box);
  if (text) await userEvent.type(box, text);
}

describe("pages: jump to any page this person sees", () => {
  it("an empty box lists the first page of every entry in menu order", async () => {
    const { box } = await ctrlK();
    expect(box).toHaveValue("");
    expect(found()).toEqual(["HomeHome", "MooringsHarbour", "OverviewTide gauge", "LampsLanterns", "ServicesOperate", "TagsSettings"]);
    expect(screen.getByRole("group", { name: "Pages" })).toBeInTheDocument();
    // The first is picked; the box says what it finds.
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    expect(box).toHaveAttribute("placeholder", "Search tasks, settings, pages and names");
  });

  it("every word must match the page or its entry, in any order and case, part of a word enough", async () => {
    const { box } = await ctrlK();
    await typeIn(box, "STAT tide");
    expect(found()).toEqual(["StationsTide gauge"]);
    await typeIn(box, "gauge  over");
    expect(found()).toEqual(["OverviewTide gauge"]);
    await typeIn(box, "harb");
    // The tool's first page, then a page of that name, then its other pages; a row's tag (owner=harbourmaster) is found too, after them.
    expect(found()).toEqual(["MooringsHarbour", "HarbourSettings", "FeesHarbour", "berth-07TakenHarbour · Moorings"]);
    // Only spaces: as empty (never "Nothing matches" for blank words).
    await typeIn(box, "   ");
    expect(found()).toHaveLength(6);
  });

  it("Enter opens the picked page; the arrows move and stop at either end; a click opens too", async () => {
    const { box } = await ctrlK();
    await typeIn(box, "settings");
    expect(found()).toEqual(["TagsSettings", "NamingSettings", "Sign-inSettings", "PeopleSettings", "UpdatesSettings"]);
    expect(screen.getByRole("group", { name: "Pages, 5 of 9" })).toBeInTheDocument();
    await userEvent.keyboard("{ArrowUp}");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(screen.getAllByRole("option")[4]).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{ArrowUp}{Enter}");
    await waitFor(() => expect(window.location.pathname).toBe("/app/settings/people"));
    expect(screen.queryByRole("combobox", { name: BOX })).toBeNull();
    // A click: the mouse picks the option it is over.
    await userEvent.keyboard("{Control>}k{/Control}");
    const again = await screen.findByRole("combobox", { name: BOX });
    await typeIn(again, "fees");
    await userEvent.hover(screen.getByRole("option", { name: /Fees/ }));
    expect(screen.getByRole("option", { name: /Fees/ })).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByRole("option", { name: /Fees/ }));
    expect(await screen.findByRole("heading", { name: "Fees", level: 1 })).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/p/ledger/fees");
  });
});

describe("opening and closing", () => {
  it("Ctrl K, Cmd K, the top bar's search and / open it; Ctrl K again and Esc close it; it opens empty", async () => {
    const { box } = await ctrlK();
    await typeIn(box, "fees");
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("combobox", { name: BOX })).toBeNull();
    await userEvent.keyboard("{Meta>}k{/Meta}");
    expect(await screen.findByRole("combobox", { name: BOX })).toHaveValue("");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("combobox", { name: BOX })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Search or jump to/ }));
    expect(await screen.findByRole("combobox", { name: BOX })).toHaveValue("");
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("/");
    expect(await screen.findByRole("combobox", { name: BOX })).toBeInTheDocument();
  });

  it("/ typed into a page's own box or editable text stays there", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    openAt("/p/ledger/moorings");
    const search = await screen.findByRole("searchbox").catch(() => screen.findByRole("textbox"));
    await userEvent.type(search, "a/b");
    expect(search).toHaveValue("a/b");
    expect(screen.queryByRole("combobox", { name: BOX })).toBeNull();
    const note = document.createElement("div");
    note.contentEditable = "true";
    document.body.appendChild(note);
    note.focus();
    await userEvent.keyboard("/");
    expect(screen.queryByRole("combobox", { name: BOX })).toBeNull();
    note.remove();
  });

  it("a screen reader hears which option is picked: the box points at it", async () => {
    const { box } = await ctrlK();
    await typeIn(box, "lamps");
    const opt = screen.getByRole("option", { name: /Lamps/ });
    expect(box).toHaveAttribute("aria-activedescendant", opt.id);
    expect(box).toHaveAttribute("aria-controls", screen.getByRole("listbox", { name: "Results" }).id);
    expect(box).toHaveAttribute("aria-expanded", "true");
  });

  it("the picked option is scrolled into view as the arrows move", async () => {
    const seen = vi.fn();
    const was = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (this: Element) { seen(this.textContent); } as never;
    try {
      const { box } = await ctrlK();
      await typeIn(box, "");
      await userEvent.keyboard("{ArrowDown}{ArrowDown}");
      expect(seen).toHaveBeenLastCalledWith("OverviewTide gauge");
    } finally {
      Element.prototype.scrollIntoView = was;
    }
  });
});

describe("plug-in items: rows from the lists a tool marks find", () => {
  it("rows from two tools' lists after the pages, each naming its tool and list, with its line", async () => {
    const { box } = await ctrlK();
    await typeIn(box, "gauge");
    expect(await screen.findByRole("option", { name: /east-gauge/ })).toBeInTheDocument();
    // Pages first, then the rows; names that start with the word first, then the tool's order.
    expect(found()).toEqual(["OverviewTide gauge", "StationsTide gauge", "CrewTide gauge",
      "old-berth-gaugeTide 2.4 mTide gauge · Stations", "berth-gaugeSilentTide gauge · Stations", "east-gaugeReadingTide gauge · Stations"]);
    await typeIn(box, "berth gau");
    expect(found()).toEqual(["berth-gaugeSilentTide gauge · Stations", "old-berth-gaugeTide 2.4 mTide gauge · Stations"]);
  });

  it("a row is found by its status, line, facets, tags, more words and key, not only its title", async () => {
    const { box } = await ctrlK();
    await screen.findByRole("option", { name: /Moorings/ });
    const rowsFor = async (q: string) => {
      await typeIn(box, q);
      return found().filter((t) => t!.includes("·")).map((t) => t!.split(/[A-Z]/)[0]);
    };
    await waitFor(async () => expect(await rowsFor("spring")).toEqual(["berth-03"]));
    expect(await rowsFor("silent")).toEqual(["berth-gauge"]);
    expect(await rowsFor("south pier taken")).toEqual(["berth-07", "berth-09", "berth-11"]);
    expect(await rowsFor("owner=harbourmaster")).toEqual(["berth-07"]);
    expect(await rowsFor("pontoon")).toEqual(["berth-09"]);
    expect(await rowsFor("m10")).toEqual(["berth-10"]);
  });

  it("lists not marked find are neither read nor searched", async () => {
    const { box, calls } = await ctrlK();
    await typeIn(box, "berth");
    await screen.findByRole("option", { name: /berth-01/ });
    expect(found().some((t) => /berth-crew|berth-lamp/.test(t!))).toBe(false);
    expect(reads(calls, "/api/v1/plugins/gauges/pages/crew")).toBe(0);
    expect(reads(calls, "/api/v1/plugins/lanterns/pages/lamps")).toBe(0);
  });

  it("at most five rows over all lists, with how many there are", async () => {
    const { box } = await ctrlK();
    await typeIn(box, " berth ");
    await screen.findByRole("option", { name: /berth-01/ });
    // Neither tool is S3 or EC2, so the group is called by the lists' own names; eleven berths and two gauges.
    const group = await screen.findByRole("group", { name: "Moorings, Stations, 5 of 13" });
    expect(within(group).getAllByRole("option").map((o) => o.textContent!.slice(0, 8))).toEqual(["berth-01", "berth-02", "berth-03", "berth-04", "berth-05"]);
  });

  it("a row with a card opens it on its list page; a row without one opens the list searched for its name", async () => {
    const { box } = await ctrlK();
    await typeIn(box, "berth-03");
    await userEvent.click(await screen.findByRole("option", { name: /berth-03/ }));
    expect(window.location.pathname + window.location.search).toBe("/app/p/ledger/moorings?open=m03");
    expect(await screen.findByRole("dialog", { name: "berth-03" })).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("dialog", { name: "berth-03" })).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(window.location.search).toBe(""));
    await userEvent.keyboard("{Control>}k{/Control}");
    const again = await screen.findByRole("combobox", { name: BOX });
    await userEvent.type(again, "slipway");
    await screen.findByRole("option", { name: /slipway/ });
    // Its line, else its status, beside its name.
    expect(screen.getByRole("option", { name: /slipway/ })).toHaveTextContent("slipwayOpenHarbour · Moorings");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(window.location.search).toBe("?q=slipway"));
    expect(within(await screen.findByRole("list", { name: "Moorings" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("the lists are read when it opens, and once for the next half minute", async () => {
    const { box, calls } = await ctrlK();
    await typeIn(box, "east");
    await screen.findByRole("option", { name: /east-gauge/ });
    await userEvent.keyboard("{Escape}");
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(await screen.findByRole("combobox", { name: BOX }), "east");
    await screen.findByRole("option", { name: /east-gauge/ });
    expect(reads(calls, "/api/v1/plugins/gauges/pages/stations")).toBe(1);
    expect(reads(calls, "/api/v1/plugins/ledger/pages/moorings")).toBe(1);
  });
});

describe("no match, slow lists and lists that cannot be read", () => {
  it("nothing matching says so with the words typed, and Enter stays put", async () => {
    const { box } = await ctrlK("/p/ledger/fees");
    await screen.findByRole("option", { name: /Moorings/ });
    await typeIn(box, "zzz <b>");
    expect(await screen.findByText("Nothing found for “zzz <b>”.")).toBeInTheDocument();
    expect(found()).toEqual([]);
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(window.location.pathname).toBe("/app/p/ledger/fees");
    expect(screen.getByRole("combobox", { name: BOX })).toBeInTheDocument();
    // Typing again finds and picks the first.
    await typeIn(box, "overview");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  });

  it("while the lists are read it says so; rows that arrive later are picked with Enter", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    const calls = mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url.includes("/pages/moorings") || url.includes("/pages/stations")) await gate;
      return real(url, init);
    }));
    openAt("/");
    await within(main()).findByRole("link", { name: "Harbour" });
    await userEvent.keyboard("{Control>}k{/Control}");
    const box = await screen.findByRole("combobox", { name: BOX });
    await userEvent.type(box, "slipway");
    expect(await screen.findByText("Reading the lists…")).toBeInTheDocument();
    await userEvent.keyboard("{ArrowDown}");
    await act(async () => release());
    const opt = await screen.findByRole("option", { name: /slipway/ });
    expect(opt).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(window.location.search).toBe("?q=slipway"));
    expect(calls.length).toBeGreaterThan(0);
  });

  // Enter in the first moment of a page load, before the tool list is read.
  async function beforeTools(path = "/") {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => { release = r; });
    mockApi({ ...BASE, "/api/v1/plugins": TEAM_LIST });
    const real = globalThis.fetch;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/v1/plugins") await gate;
      return real(url, init);
    }));
    openAt(path);
    await within(main()).findByRole("link", { name: "Home" });
    await userEvent.keyboard("{Control>}k{/Control}");
    const box = await screen.findByRole("combobox", { name: BOX });
    return { box, release: () => act(async () => release()) };
  }

  it("Enter before the tools are read says it is still reading, then opens the page the words find", async () => {
    const { box, release } = await beforeTools();
    // The console's own pages are there at once, with a line saying the tools are on their way.
    expect(found()).toContain("HomeHome");
    expect(screen.getByText("Reading the tools…")).toBeInTheDocument();
    await userEvent.type(box, "moorings");
    expect(found()).toEqual([]);
    expect(screen.getByText("Reading the tools…")).toBeInTheDocument();
    expect(screen.queryByText(/Nothing found for/)).not.toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(screen.getByText("Still reading. What “moorings” finds opens once it is read.")).toBeInTheDocument();
    expect(window.location.pathname).toBe("/app/");
    await release();
    await waitFor(() => expect(window.location.pathname).toBe("/app/p/ledger/moorings"));
    expect(screen.queryByRole("combobox", { name: BOX })).not.toBeInTheDocument();
  });

  it("Enter before the tools are read waits for the lists too when the words are a row's", async () => {
    const { box, release } = await beforeTools();
    await userEvent.type(box, "slipway{Enter}");
    expect(screen.getByText(/Still reading\. What “slipway” finds/)).toBeInTheDocument();
    await release();
    await waitFor(() => expect(window.location.search).toBe("?q=slipway"));
    expect(window.location.pathname).toBe("/app/p/ledger/moorings");
  });

  it("a kept Enter that finds nothing in the end says so and stays; other words let it go", async () => {
    const { box, release } = await beforeTools("/updates");
    const at = window.location.pathname;
    await userEvent.type(box, "moorings{Enter}");
    expect(screen.getByText(/Still reading\. What “moorings” finds/)).toBeInTheDocument();
    // Typing on takes the Enter back: nothing opens by itself once the tools are read.
    await userEvent.type(box, "z");
    expect(screen.queryByText(/Still reading\./)).not.toBeInTheDocument();
    await userEvent.type(box, "{Backspace}");
    await userEvent.clear(box);
    await userEvent.type(box, "zzz{Enter}");
    expect(screen.getByText(/Still reading\. What “zzz” finds/)).toBeInTheDocument();
    await release();
    expect(await screen.findByText("Nothing found for “zzz”.")).toBeInTheDocument();
    expect(window.location.pathname).toBe(at);
    await typeIn(box, "moorings");
    expect(await screen.findByRole("option", { name: /Moorings/ })).toBeInTheDocument();
    expect(window.location.pathname).toBe(at);
  });

  // No tool list at all is not "Nothing found".
  it("a tool list that could not be read is said, at the foot when the words find a page and in place of the results when not", async () => {
    let down = true;
    mockApi({ ...BASE, "/api/v1/plugins": () => (down ? { status: 500, body: { error: "The tool folder could not be opened" } } : { body: TEAM_LIST }) });
    openAt("/settings/tags");
    await within(main()).findByRole("link", { name: "Home" });
    await userEvent.keyboard("{Control>}k{/Control}");
    const box = await screen.findByRole("combobox", { name: BOX });
    const menu = within(screen.getByRole("dialog", { name: "Command menu" }));
    const SAID = "The list of your tools can’t be read right now, so this search doesn’t cover them. The tool folder could not be opened.";
    await typeIn(box, "home");
    const foot = await menu.findByTestId("tools-not-searched");
    expect(found()).toContain("HomeHome");
    expect(foot).toHaveTextContent(SAID);
    expect(menu.getByRole("listbox", { name: "Results" })).not.toContainElement(foot);
    // A screen reader passes the foot by (it is there from the start and does not change): the box is described by the sentence.
    expect(box).toHaveAccessibleDescription(SAID);
    await typeIn(box, "moorings");
    expect(await menu.findByText("No other page matches “moorings”.")).toBeInTheDocument();
    expect(menu.getAllByText(/can’t be read right now/)).toHaveLength(1);
    expect(menu.queryByText(/Nothing found for/)).toBeNull();
    expect(menu.queryByText("Reading the tools…")).toBeNull();
    expect(box).toHaveAccessibleDescription(SAID);
    // Enter has nothing to wait for: it does not say it is still reading.
    await userEvent.keyboard("{Enter}");
    expect(menu.queryByText(/Still reading\./)).toBeNull();
    // Asked again from the box, and answered: the tool's page is found.
    down = false;
    await userEvent.click(menu.getByRole("button", { name: "Try again (the tools)" }));
    expect(await menu.findByRole("option", { name: /^Moorings/ })).toBeInTheDocument();
    expect(menu.queryByText(/can’t be read right now/)).toBeNull();
    expect(box).not.toHaveAttribute("aria-describedby");
  });

  it("a row the console cannot draw is said to be not searched; sound lists say nothing", async () => {
    const { box } = await ctrlK("/", { "/api/v1/plugins/ledger/pages/moorings": { kind: "list", title: "Moorings", rows: [berth(1), { name: "berth-99" }] } });
    await typeIn(box, "berth");
    expect(await screen.findByRole("option", { name: /berth-01/ })).toBeInTheDocument();
    expect(screen.getByTestId("rows-left-out")).toHaveTextContent("Part of Moorings (Harbour) is not in this search. Look under Settings > Updates.");
  });

  it("a list that could not be read is named, so nothing found does not mean nothing there", async () => {
    const { box } = await ctrlK("/", {
      "/api/v1/plugins/gauges/pages/stations": () => ({ status: 502, body: { error: "Tide gauge did not answer." } }) });
    await screen.findByRole("option", { name: /Moorings/ });
    await typeIn(box, "east-gauge");
    expect(await screen.findByText("Stations (Tide gauge) could not be read; its rows are not searched.")).toBeInTheDocument();
    expect(screen.getByText(/Nothing found for/)).toBeInTheDocument();
    // Pages and the other tool's rows are still found.
    await typeIn(box, "berth-01");
    expect(await screen.findByRole("option", { name: /berth-01/ })).toBeInTheDocument();
    expect(screen.getByText(/Stations \(Tide gauge\) could not be read/)).toBeInTheDocument();
    await typeIn(box, "stations");
    expect(found()).toEqual(["StationsTide gauge"]);
  });

  it("rows of the wrong shape from a tool are left out, and the console keeps going", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { box } = await ctrlK("/", {
      "/api/v1/plugins/gauges/pages/stations": { kind: "list", title: "Stations", rows: [
        null, 7, "east", { key: "n1", title: 42 }, { title: "no-key-gauge" }, { key: { a: 1 }, title: "odd-key-gauge" },
        { key: "ok1", title: "west-gauge", status: { x: 1 }, line: ["a"], facets: null, tags: "x", flag: "y" }] },
      "/api/v1/plugins/ledger/pages/moorings": { kind: "list", title: "Moorings", rows: { a: 1 } },
    });
    await typeIn(box, "gauge");
    expect(await screen.findByRole("option", { name: /west-gauge/ })).toBeInTheDocument();
    expect(found().filter((t) => t!.includes("·"))).toEqual(["west-gaugeTide gauge · Stations"]);
    await typeIn(box, "zzz");
    expect(await screen.findByText(/Nothing found for/)).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("navigation", { name: "Main" })).toBeInTheDocument();
    // The list page itself draws the good row and leaves the rest out (it stopped at the first odd row).
    await userEvent.keyboard("{Control>}k{/Control}");
    await userEvent.type(await screen.findByRole("combobox", { name: BOX }), "west");
    await userEvent.click(await screen.findByRole("option", { name: /west-gauge/ }));
    const list = await screen.findByRole("list", { name: "Stations" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["west-gauge"]);
    expect(screen.queryByText(/could not be drawn/)).toBeNull();
    err.mockRestore();
  });
});
