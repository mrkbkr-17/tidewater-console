import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { wouldWarn } from "@/components/blocks/amount-field";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { ownPagePath, sourceAt } from "@/lib/own-page";
import { cleanPage } from "@/lib/page-shape";

// A page without a tab, two things side by side, a line across the columns and a suggested amount (contract section 4).
// A made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "home", label: "Overview", kind: "summary", source: "/v1/pages/home" }, { key: "more", label: "More", kind: "list", source: "/v1/pages/more" }] };
const AT = "/api/v1/plugins/mill/pages/";
const HOME = { contract: "v1", kind: "summary", title: "Overview", links: [{ key: "w", label: "Your wheels", open: "/v1/pages/wheels" }], cards: [{ label: "Wheels", value: 2 }] };
const warnForm = { key: "warn", label: "Change", form: "/v1/forms/warn?wheel=big" };

function wheels(url: string) {
  const ask = new URL(url, "http://x").searchParams, q = ask.get("q") || "", page = Number(ask.get("page")) || 1;
  const all = ["big wheel", "small wheel"].filter((n) => n.includes(q));
  return { body: { contract: "v1", kind: "list", title: "Your wheels", empty: "No wheel fits.", columns: [{ key: "title", label: "Wheel" }],
    rows: all.map((n) => ({ key: n, title: n, open: `/v1/pages/wheel/${encodeURIComponent(n)}`, open_label: "Open" })),
    long: { source: "/v1/pages/wheels", q, matched: all.length, total: 2, pager: { page, pages: 2, ask: "page", from: 1, to: 2 } } } };
}
const WHEEL = { contract: "v1", kind: "detail", title: "big wheel", status: "Early warning", tone: "attention", facts: [{ label: "Name for your code", value: "wheel-1", copy: true }],
  head: { refresh: { label: "Check again", source: "/v1/pages/wheel/big%20wheel?fresh=1" } },
  board: [{ panels: [{ kind: "bars", title: "How the month adds up", views: [{ columns: [{ label: "Dec 1", value: 2, display: "$2" }, { label: "Dec 2", value: 4, display: "$4", likely: true }],
    mark: { value: 3, label: "Early warning $3" } }] }] },
  { panels: [{ kind: "figures", title: "By part", rows: [{ label: "Oak", figure: "$2", button: { label: "See cheaper", open: "/v1/pages/cheaper/big?now=oak" } },
    { label: "Elm", button: { label: "How to fix it", open: "/v1/pages/price/elm" } }, { label: "At $3", button: { label: "Change", action: warnForm } }] }] }] };
function cheaper(url: string) {
  const ask = new URL(url, "http://x").searchParams, other = ask.get("with") || "Pine", q = (ask.get("q") || "").toLowerCase();
  return { body: { contract: "v1", kind: "detail", title: "A cheaper part", facts: [{ label: "It uses this now", value: "Oak" }], links: [{ key: "back", label: "Back to big wheel", open: "/v1/pages/wheel/big%20wheel" }],
    board: [{ panels: [{ kind: "compare", title: "Side by side", columns: [{ title: "Oak", line: "Now" }, { title: other, line: "Instead" }],
      rows: [{ label: "Likely", values: ["$4", "$1"] }, { label: "Difference", values: ["", "$3 less"] }] }] },
    { panels: [{ kind: "figures", title: "Others", empty: "Nothing matches this search.", search: { key: "q", value: "", placeholder: "Search parts" },
      rows: ["Pine", "Ash"].filter((n) => n.toLowerCase().includes(q)).map((n) => (n === other ? { label: n, figure: "$1", note: "Shown" }
        : { label: n, figure: "$2", button: { label: "Compare", in_place: true, open: `/v1/pages/cheaper/big?now=oak&with=${n}` } })) }] }] } };
}
function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [AT + "home"]: HOME, [AT + "wheels"]: wheels, [AT + "wheel/"]: WHEEL, [AT + "cheaper/"]: cheaper,
    [AT + "price/"]: { contract: "v1", kind: "detail", title: "The price of Elm", line: "Ask the maker.", facts: [] }, ...extra });
}
const asked = (calls: Call[]) => calls.filter((c) => c.url.startsWith(AT)).map((c) => c.url.slice(AT.length));
const path = () => window.location.pathname.replace(/^\/app/, "") + window.location.search;

describe("a page without a tab", () => {
  it("keeps the tool's address in the console's", () => {
    expect(ownPagePath("mill", "home", "/v1/pages/wheel/a%20b?page=2")).toBe("/p/mill/home/at/wheel/a%20b?page=2");
    expect(sourceAt("/p/mill/home/at/wheel/a%20b", "?page=2")).toBe("/v1/pages/wheel/a%20b?page=2");
    expect(ownPagePath("mill", "home", "/v1/pages/../secrets")).toBeNull();
  });

  it("a long list opened from a tab is a page; its rows lead on, and Back leads back", async () => {
    api(); openAt("/p/mill/home");
    await userEvent.click(await screen.findByRole("button", { name: /Your wheels/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "Your wheels" })).toBeInTheDocument();
    expect(path()).toBe("/p/mill/home/at/wheels");
    expect(screen.queryByRole("dialog")).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: /Open.*big wheel|big wheel.*Open/ }));
    expect(await screen.findByRole("heading", { level: 1, name: "big wheel" })).toBeInTheDocument();
    expect(path()).toBe("/p/mill/home/at/wheel/big%20wheel");
    expect(screen.getByText("wheel-1")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back to Your wheels" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Your wheels" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back to Overview" }));
    await waitFor(() => expect(path()).toBe("/p/mill/home"));
  });

  it("searches and pages through its address", async () => {
    const calls = api(); openAt("/p/mill/home/at/wheels");
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    await waitFor(() => expect(path()).toBe("/p/mill/home/at/wheels?page=2"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "small" } });
    await waitFor(() => expect(asked(calls)).toContain("wheels?q=small"));
    await waitFor(() => expect(screen.queryByText("big wheel")).toBeNull());
    expect(screen.getByRole("searchbox")).toHaveValue("small");
  });

  it("a smaller answer is a card on top", async () => {
    api(); openAt("/p/mill/home/at/wheel/big%20wheel");
    await userEvent.click(await screen.findByRole("button", { name: "How to fix it" }));
    expect(within(await screen.findByRole("dialog")).getByText("Ask the maker.")).toBeInTheDocument();
    expect(path()).toBe("/p/mill/home/at/wheel/big%20wheel");
  });

  it("a list with nothing yet says so, with its first button in the card", async () => {
    api({ [AT + "wheels"]: { contract: "v1", kind: "list", title: "Your wheels", rows: [], none: { title: "No wheel has a name yet", line: "Give one a name." },
      actions: [{ key: "new", label: "Name a wheel", form: "/v1/forms/new", primary: true }] } });
    openAt("/p/mill/home/at/wheels");
    expect(await screen.findByText("No wheel has a name yet")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Name a wheel" })).toHaveLength(1);
  });

  it("a page that cannot be read says so", async () => {
    api({ [AT + "wheels"]: () => ({ status: 502, body: { detail: "Mill did not answer." } }) }); openAt("/p/mill/home/at/wheels");
    expect(await screen.findByRole("alert")).toHaveTextContent(/not answering/);
  });
});

describe("two things side by side", () => {
  it("shows both, and Compare changes the second and keeps the way back", async () => {
    api(); openAt("/p/mill/home/at/cheaper/big?now=oak");
    const table = await screen.findByRole("table", { name: "Side by side" });
    expect(within(table).getByRole("columnheader", { name: /Pine/ })).toBeInTheDocument();
    expect(screen.queryByText("It uses this now")).toBeNull();   // the facts are for an older console
    await userEvent.click(screen.getByRole("button", { name: "Compare" }));
    await waitFor(() => expect(within(screen.getByRole("table", { name: "Side by side" })).getByRole("columnheader", { name: /Ash/ })).toBeInTheDocument());
    expect(path()).toBe("/p/mill/home/at/cheaper/big?now=oak&with=Ash");
    expect(screen.getByText("Shown")).toBeInTheDocument();
    fireEvent.change(screen.getByTestId("panel-search"), { target: { value: "zebra" } });
    expect(await screen.findByText("Nothing matches this search.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Back to big wheel" }));
    expect(await screen.findByRole("heading", { level: 1, name: "big wheel" })).toBeInTheDocument();
  });

  it("steps with a line each and no figure have no dash after them", async () => {
    const steps = { contract: "v1", kind: "detail", title: "Steps", head: {}, facts: [], board: [{ panels: [{ kind: "figures", title: "If you want to change",
      rows: [{ label: "1. Try it", figure: "", line: "Agree to its terms first." }, { label: "2. Name it", figure: "", line: "You see a plan first." }] }] }] };
    api({ [AT + "steps"]: steps }); openAt("/p/mill/home/at/steps");
    expect(await screen.findByText("1. Try it")).toBeInTheDocument();
    expect(screen.queryByText("—")).toBeNull();
  });

  it("is left out when it is not two", () => {
    const doc = cleanPage({ kind: "detail", title: "x", board: [{ panels: [{ kind: "compare", columns: [{ title: "a" }], rows: [] }] }] });
    expect(doc?.board?.[0]?.panels ?? []).toHaveLength(0);
  });
});

describe("the month's columns", () => {
  it("have a line across and say which days are to come", async () => {
    api(); openAt("/p/mill/home/at/wheel/big%20wheel");
    expect(await screen.findByTestId("bars-mark")).toHaveAccessibleName("Early warning $3");
    expect(screen.getByRole("listitem", { name: "Dec 2: likely $4" })).toBeInTheDocument();
    expect(screen.getByText("So far")).toBeInTheDocument();
  });
});

describe("a suggested amount", () => {
  const FORM = { contract: "v1", kind: "form", title: "Early warning", fields: [{ key: "dollars", label: "Dollars a month", kind: "text", required: true, default: "6", help: "Old words." }],
    submit: { label: "Continue", plan: { action: "warn" } }, suggested: { dollars: 10, label: "A little above what is likely: $10.00 a month", line: "It stays quiet." }, now: { spent: 5, likely: 7, at_least: false, warning: 6 } };

  it("fills in the suggestion and says whether it would warn", async () => {
    api({ "/api/v1/plugins/mill/forms/warn": FORM }); openAt("/p/mill/home/at/wheel/big%20wheel");
    await userEvent.click(await screen.findByRole("button", { name: "Change" }));
    const card = within(await screen.findByRole("dialog"));
    expect(await card.findByRole("radio", { name: "My own amount" })).toBeChecked();
    expect(card.getByTestId("would-warn")).toHaveTextContent("It would warn at once: $7.00 is likely this month.");
    expect(card.queryByText("Old words.")).toBeNull();
    await userEvent.click(card.getByRole("radio", { name: /A little above/ }));
    expect(card.getByRole("textbox")).toHaveValue("10");
    expect(card.getByTestId("would-warn")).toHaveTextContent("It would not warn now: $7.00 is likely this month.");
  });

  it("reads amounts as people write them", () => {
    const now = { spent: 5, likely: 7, at_least: true };
    expect(wouldWarn("$1,250.50", now)).toBe("It would not warn now: at least $7.00 is likely this month.");
    expect(wouldWarn("4", now)).toBe("It would warn at once: the app has spent more already.");
    expect(wouldWarn("lots", now)).toBe("");
    expect(wouldWarn("6", { spent: 5 })).toContain("too early to tell");
  });
});
