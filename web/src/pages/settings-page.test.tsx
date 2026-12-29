import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { cleanSettingsPage } from "@/lib/settings-page";

// A settings page the tool sends itself, and the looks that came with it: bars, a period for the page, cards under a list, a tab's old key,
// the tool's own words after a change. A made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const tabs = [{ key: "wheels", label: "Wheels", kind: "list", source: "/v1/pages/wheels", was: ["cogs"] }, { key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }];
const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, settings: true, settings_page: true, tabs, request_types: [], agents: [], now_checks: [] };
const AT = "/api/v1/plugins/mill/settings-page";
const rows = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ key: `w${from + i}`, title: `wheel-${from + i}`, line: "Oak", region: "north", open: `/v1/pages/named/w${from + i}` }));
const SENT = { kind: "settings", title: "Mill settings", line: "What may cost money.", pill: { text: "Connected", tone: "ok" }, connection: [{ label: "River", value: "ending 6666" }],
  titles: { settings: "Money" },
  settings: [{ key: "try", label: "Try a wheel", line: "Off until you switch it on.", why: "", button: { label: "Switch on", plan: { action: "switch", fields: { key: "try", on: true } } } },
    { key: "cost", label: "Real cost", why: "Set in the settings file, which wins.", button: { label: "Switch off", plan: { action: "switch" }, not_now: "Set in the settings file, which wins." } }],
  apps: { line: "Named ones.", rows: rows(25), q: "", page: 1, pages: 120, matched: 3000, total: 3000, button: { label: "Name one", form: "/v1/forms/name" } },
  stored: { rows: [{ key: "off", title: "Off in both", line: "Leave it off.", tone: "idle", button: { label: "Switch on", form: "/v1/forms/store" } }] }, not_yet: "Turning it off is not there yet." };
const NONE: Answer = () => ({ status: 404, body: { error: "Mill has no settings." } });

const api = (extra: Record<string, Answer> = {}, tool: object = TOOL) => mockApi({
  "/api/v1/plugins": { plugins: [tool], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
  "/api/v1/plugins/mill/settings": NONE, [AT]: SENT, ...extra });

describe("a settings page the tool sends", () => {
  it("draws every part, and a press is a plan with the tool's words after it", async () => {
    const calls = api({ "POST /api/v1/plugins/mill/plan": { status: "planned", plan: { a: 1 }, title: "Switch it on?", confirm_label: "Switch on", summary: ["It is on."] },
      "POST /api/v1/plugins/mill/apply": { status: "done", message: "Saved, read back: it is on." } });
    openAt("/settings/tools/mill");
    expect(await screen.findByRole("heading", { name: "Mill settings" })).toBeInTheDocument();
    for (const w of ["Money", "Your apps", "Stored prompts and answers", "ending 6666", "Turning it off is not there yet."]) expect(screen.getByText(w)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch off: Real cost" })).toBeDisabled();
    expect(screen.getByText("Set in the settings file, which wins.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Switch on: Try a wheel" }));
    const card = within(await screen.findByRole("dialog"));
    await userEvent.click(await card.findByRole("button", { name: "Switch on" }));
    expect(await card.findByText("Saved, read back: it is on.")).toBeInTheDocument();
    expect(calls.find((c) => c.url.endsWith("/plan"))!.body).toEqual({ action: "switch", fields: { key: "try", on: true } });
  });

  it("asks the tool for words and pages", async () => {
    const calls = api({ [`${AT}?page=2`]: { ...SENT, apps: { ...SENT.apps, rows: rows(25, 25), page: 2 } },
      [`${AT}?q=oak`]: { ...SENT, apps: { ...SENT.apps, rows: [], q: "oak", page: 1, pages: 1, matched: 0, empty: { title: "None fits this search", line: "Clear it." } } } });
    openAt("/settings/tools/mill");
    await userEvent.click(await screen.findByRole("button", { name: "Next" }));
    expect(await screen.findByText("wheel-25")).toBeInTheDocument();
    expect(screen.getByText("Showing 25 of 3,000, page 2 of 120")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search your apps" }), "oak");
    expect(await screen.findByText("None fits this search")).toBeInTheDocument();
    expect(calls.some((c) => c.url.endsWith("?q=oak"))).toBe(true);
    expect(screen.getByRole("searchbox", { name: "Search your apps" })).toHaveValue("oak");
  });

  it("wrong and empty say so; Check again reads it anew", async () => {
    api({ [AT]: { ...SENT, wrong: { title: "Another river", line: "Nothing changes.", button: { label: "Check again", source: "/v1/settings/page?fresh=1" } } }, [`${AT}?fresh=1`]: SENT });
    openAt("/settings/tools/mill");
    expect(await screen.findByRole("alert")).toHaveTextContent("Another river");
    await userEvent.click(screen.getByRole("button", { name: "Check again" }));
    await waitFor(() => expect(screen.queryByText("Another river")).toBeNull());
  });

  it("an older tool with none, or an odd answer, opens as before", async () => {
    api({ [AT]: NONE }, { ...TOOL, settings: undefined, settings_page: undefined });
    openAt("/settings/tools/mill");
    expect(await screen.findByText("Mill has no settings.")).toBeInTheDocument();
    expect(cleanSettingsPage({ kind: "list" })).toBeNull();
    const odd = cleanSettingsPage({ kind: "settings", settings: [null, { label: "x" }, { key: "a", label: "A", button: { label: "Nothing" } }], apps: { rows: "no" }, titles: 3, pill: {} })!;
    expect(odd.settings).toEqual([{ key: "a", label: "A" }]);
    expect(odd.apps!.rows).toEqual([]);
    expect(odd.pill).toBeUndefined();
  });
});

describe("the looks on a tool's tabs", () => {
  const list = { kind: "list", title: "Wheels", columns: [{ key: "busy", label: "Busiest minute" }], rows: [
    { key: "a", title: "a", cells: { busy: { text: "108 of 120", sort: 90, meter: { value: 108, of: 120, tone: "attention" } } } },
    { key: "b", title: "b", cells: { busy: { text: "Not known", meter: { value: null, of: 120 } } } }],
    board: [{ panels: [{ kind: "note", title: "One is at its limit" }] }, { panels: [{ kind: "cards", title: "Reserved wheels", items: [{ title: "spare", figures: [] }] }] }] };

  it("a bar under a value, cards under the list, a note above it, and a tab's old key leads to it", async () => {
    api({ "/api/v1/plugins/mill/pages/wheels": list });
    openAt("/p/mill/cogs");
    const table = await screen.findByRole("table");
    expect(screen.getAllByTestId("meter-bar")).toHaveLength(1);
    expect(screen.getByTestId("meter-bar").firstElementChild).toHaveStyle({ width: "90%" });
    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(screen.getByText("One is at its limit"), table)).toBe(true);
    expect(before(table, screen.getByText("Reserved wheels"))).toBe(true);
  });

  it("a period asks for the whole page again", async () => {
    const page = (period: string, calls: string) => ({ kind: "summary", title: "Mill", period, periods: ["day", "week"], period_words: { day: "Last 24 hours", week: "Last 7 days" }, cards: [{ label: "Turns", value: calls }] });
    api({ "/api/v1/plugins/mill/pages/overview": page("week", "700"), "/api/v1/plugins/mill/pages/overview?period=day": page("day", "100") });
    openAt("/p/mill/overview");
    const day = await screen.findByRole("button", { name: "Last 24 hours" });
    expect(screen.getByRole("button", { name: "Last 7 days" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(day);
    expect(await screen.findByText("100")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Last 24 hours" })).toHaveAttribute("aria-pressed", "true");
  });
});
