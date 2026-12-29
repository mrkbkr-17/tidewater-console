import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { sayPlace, withAsk } from "@/lib/long-list";
import { cleanPage } from "@/lib/page-shape";

// Chips over a long list, what a row with columns may say more, panels in a card, and a setting typed in a small window (contract sections 4
// and 5). A made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [], settings: true, settings_page: true,
  tabs: [{ key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels" }] };
const AT = "/api/v1/plugins/mill/", PAGES = AT + "pages/";
const WHEELS = [["north", "Failed"], ["south", "Turning"], ["east", "Fine"], ["west", "Fine"]];

function wheels(url: string) {
  const ask = new URL(url, "http://x").searchParams, show = ask.get("show") || (ask.get("f.last") || "").toLowerCase();
  const rows = WHEELS.filter(([n, s]) => (!show || s.toLowerCase() === show) && n.includes(ask.get("q") || ""));
  return { body: { contract: "v1", kind: "list", title: "Wheels", empty: "Nothing fits.", search: { placeholder: "Search wheels" },
    columns: [{ key: "title", label: "Wheel" }, { key: "status", label: "Last turn" }],
    rows: rows.map(([n, s]) => ({ key: n, title: n, status: s, tone: s === "Failed" ? "broken" : "ok", status_line: "Turned at noon", open: `/v1/pages/wheels/${n}`, open_label: s === "Failed" ? "See why" : "Open",
      ...(s === "Turning" ? { action: { key: "stop", label: "Stop", plan: { action: "stop", name: n } } } : {}) })),
    long: { source: "/v1/pages/wheels", q: ask.get("q") || "", matched: rows.length, total: 4, pager: { page: 1, pages: 1, from: 1, to: rows.length, ask: "page" },
      pick: { key: "show", label: "Show", as: "chips", value: show, choices: [{ value: "", label: "All", count: 4 }, { value: "failed", label: "Failed", count: 1 }, { value: "fine", label: "Fine", count: 2 }] } } } };
}
const CARD = { contract: "v1", kind: "detail", title: "east", status: "Fine", tone: "ok", facts: [{ label: "Turns", value: "Every day" }], history: [{ at: "", what: "An older line" }],
  board: [{ panels: [{ kind: "bars", title: "Last 2 turns", views: [{ columns: [{ label: "a", value: 1 }, { label: "b", parts: [{ label: "Failed", value: 2, tone: "broken" }] }], line: "Red ones failed." }] }] }] };
const SETTINGS = { title: "Mill settings", line: "What the mill may do.", settings: [
  { card: "River", key: "side", label: "Side", display: "Left", value: "left", why: "Shown only." },
  { card: "Costs", key: "limit", label: "Limit", display: "$200.00", button: { label: "Change", plan: { action: "set-limit", fields: { kept: 1 } } },
    ask: { title: "Monthly limit", line: "It stops nothing.", field: { key: "limit", label: "Limit in dollars", value: "200.00" }, button: "Save it" } },
  { card: "Costs", key: "stop", label: "Over it", display: "Only tell me", value: false, button: { label: "Let it stop", plan: { action: "flip" } } }] };

function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [PAGES + "wheels"]: wheels, [PAGES + "wheels/"]: CARD, [AT + "settings"]: () => ({ status: 404, body: { error: "none" } }), [AT + "settings-rows/page"]: SETTINGS, ...extra });
}
const asked = (calls: Call[]) => calls.filter((c) => c.url.startsWith(PAGES)).map((c) => c.url.slice(PAGES.length));

describe("chips over a long list", () => {
  it("show their counts and ask the tool; a link's own pick goes to the tool until a chip is pressed", async () => {
    const calls = api(); openAt("/p/mill/wheels?f.last=Failed");
    await waitFor(() => expect(asked(calls)).toContain("wheels?f.last=Failed"));
    await waitFor(() => expect(screen.queryByText("east")).toBeNull());
    const chips = within(screen.getByRole("group", { name: "Show" }));
    expect(chips.getByRole("button", { name: "Failed 1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("combobox", { name: "Show" })).toBeNull();
    await userEvent.click(chips.getByRole("button", { name: "Fine 2" }));
    expect(await screen.findByText("east")).toBeInTheDocument();
    expect(window.location.search).toBe("?show=fine");
    await userEvent.click(chips.getByRole("button", { name: "All 4" }));
    expect(await screen.findByText("north")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("the search keeps the link's pick", async () => {
    const calls = api(); openAt("/p/mill/wheels?f.last=Fine");
    await waitFor(() => expect(screen.queryByText("north")).toBeNull());
    fireEvent.change(await screen.findByRole("searchbox"), { target: { value: "ea" } });
    await waitFor(() => expect(asked(calls)).toContain("wheels?f.last=Fine&q=ea"));
  });

  it("no other word of the address goes to the tool", () => {
    const p = new URLSearchParams("f.last=Failed&f.X=1&other=2&q=a");
    expect(withAsk("/v1/pages/w", ["q", "open"], p)).toBe("/v1/pages/w?f.last=Failed&q=a");
    expect(withAsk("/v1/pages/w", ["pageno"], p)).toBe("/v1/pages/w");
    sayPlace(p, cleanPage(wheels("/x?show=failed").body)!);
    expect(p.toString()).toBe("f.X=1&other=2&show=failed");
  });
});

describe("a row with columns", () => {
  it("has its small line, and its own button in words: open it, or the action that stands there instead", async () => {
    api(); openAt("/p/mill/wheels");
    const row = within((await screen.findByText("east")).closest("tr")!);
    expect(row.getByText("Turned at noon")).toBeInTheDocument();
    expect(within(screen.getByText("south").closest("tr")!).getByRole("button", { name: "Stop" })).toBeInTheDocument();
    expect(within(screen.getByText("south").closest("tr")!).queryByRole("button", { name: /^Open/ })).toBeNull();
    expect(screen.getByRole("button", { name: "See why: north" })).toBeInTheDocument();
    await userEvent.click(row.getByRole("button", { name: "Open: east" }));
    const card = within(await screen.findByRole("dialog"));
    expect(await card.findByText("Last 2 turns")).toBeInTheDocument();
    expect(card.queryByText("An older line")).toBeNull();     // the panels say it
  });

  it("a meter is a bar before the amount; an odd one is left out", async () => {
    const rows = [{ key: "a", title: "a", status: "$5.00", meter: { value: 5, of: 10 } }, { key: "b", title: "b", status: "$1.00", meter: { value: "x", of: 10 } }, { key: "c", title: "c", status: "$0.00", meter: { value: 0, of: 0 } }];
    api({ [PAGES + "wheels"]: { contract: "v1", kind: "list", title: "Costs", rows, columns: [{ key: "title", label: "Name" }, { key: "status", label: "This month", end: true }] } });
    openAt("/p/mill/wheels");
    await screen.findByText("$5.00");
    const bars = screen.getAllByTestId("row-meter").map((m) => (m.firstElementChild as HTMLElement).style.width);
    expect(bars).toEqual(["50.0%", "0.0%"]);
    expect(screen.getByText("$1.00")).toBeInTheDocument();
  });
});

describe("settings under their cards, and one that is typed", () => {
  const PLAN = "POST " + AT + "plan";
  it("each card has its heading, each row its value in words", async () => {
    api(); openAt("/settings/tools/mill");
    expect(await screen.findByRole("list", { name: "River" })).toHaveTextContent("Left");
    const costs = within(screen.getByRole("list", { name: "Costs" }));
    expect(costs.getByText("Only tell me")).toBeInTheDocument();
    expect(costs.queryByText("Off")).toBeNull();
    expect(screen.getByText("What the mill may do.")).toBeInTheDocument();
  });

  it("asks for the value, shows the plan, and a wrong value says why beside the field with what was typed", async () => {
    let no = true;
    const calls = api({ [PLAN]: () => (no ? { status: 422, body: { error: "Not like this.", fields: { limit: "Type an amount above 0." }, problems: { limit: "Type an amount above 0." } } }
      : { body: { status: "planned", title: "Change the limit?", confirm_label: "Save", summary: ["You hear of it over $250.00."], confirm_name: null, plan: { limit: 250 } } }) });
    openAt("/settings/tools/mill");
    await userEvent.click(await screen.findByRole("button", { name: "Change: Limit" }));
    const field = await screen.findByLabelText(/Limit in dollars/);
    expect(field).toHaveValue("200.00");
    expect(calls.some((c) => c.url.endsWith("/plan"))).toBe(false);
    fireEvent.change(field, { target: { value: "nothing" } });
    await userEvent.click(screen.getByRole("button", { name: "Save it" }));
    expect(await screen.findByText(/Type an amount above 0/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Limit in dollars/)).toHaveValue("nothing");
    expect(calls.find((c) => c.url.endsWith("/plan"))?.body).toEqual({ action: "set-limit", fields: { kept: 1, limit: "nothing" } });
    no = false;
    fireEvent.change(screen.getByLabelText(/Limit in dollars/), { target: { value: "250" } });
    await userEvent.click(screen.getByRole("button", { name: "Save it" }));
    expect(await screen.findByText("You hear of it over $250.00.")).toBeInTheDocument();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
