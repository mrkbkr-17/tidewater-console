import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { pagePlace } from "@/lib/own-page";
import type { PluginInfo } from "@/lib/plugins";

// A list the tool searches, filters and cuts into pages itself (contract section 4, "A list in pages"), with a made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "start", label: "Overview", kind: "summary", source: "/v1/pages/start" }, { key: "turns", label: "Turns", kind: "list", source: "/v1/pages/turns" }] };
const PAGES = "/api/v1/plugins/mill/pages";
const WHO = ["Ana Reyes", "Tom Lind"];

function turns(url: string, source = "/v1/pages/turns") {
  const asked = new URLSearchParams(url.split("?")[1] || ""), page = Number(asked.get("page") || 1), who = asked.get("person") || "", search = asked.get("search") || "";
  const all = Array.from({ length: 3000 }, (_, n) => ({ n, who: WHO[n % 2] })).filter((r) => (!who || r.who === who) && (!search || `${r.who} wheel-${r.n}`.toLowerCase().includes(search)));
  const to = (p: number) => { const q = new URLSearchParams(asked); q.set("page", String(p)); return `${source}?${q}`; };
  const rows = all.slice((page - 1) * 10, page * 10);
  return { body: { contract: "v1", kind: "list", title: "Turns", line: `${all.length} turns, newest first.`, search: false, noun: { one: "turn", many: "turns" }, empty: "No turns match. Take a word away.",
    rows: rows.map((r) => ({ key: `k${r.n}`, title: `${r.who} turned wheel-${r.n}`, status: "Done", tone: "ok", open: `/v1/pages/turns/k${r.n}`,
      parts: [{ text: r.who, strong: true }, { text: ` turned ${r.n === 1 ? "another" : `wheel-${r.n}`}` }] })),
    paged: { source, search: { key: "search", value: search, placeholder: "Search a person or a wheel" },
      filters: [{ key: "person", label: "Person", all: "Everybody", picked: who, more: 4, choices: WHO.map((w) => ({ value: w, label: w })) },
        { key: "show", label: "Show", picked: asked.get("show") || "all", as: "chips", choices: [{ value: "all", label: "All" }, { value: "no", label: "Refused" }] }],
      page, total: all.length, from: rows.length ? (page - 1) * 10 + 1 : 0, to: (page - 1) * 10 + rows.length, previous: page > 1 ? to(page - 1) : null, next: page * 10 < all.length ? to(page + 1) : null } } };
}
const ONE = { contract: "v1", kind: "detail", title: "One turn", line: "Tom Lind turned wheel-1.", parts: [{ text: "Tom Lind", strong: true }, { text: " turned wheel-1." }], facts: [],
  links: [{ key: "near", label: "More by Tom Lind", open: "/v1/pages/turns?person=Tom+Lind" }] };
const START = { contract: "v1", kind: "summary", title: "Mill", board: [{ panels: [{ kind: "figures", title: "Needs you", rows: [],
  button: { label: "See all", open: "/v1/pages/turns?person=Ana+Reyes" } }] }], links: [{ key: "others", label: "Other mills", open: "/v1/pages/start/others" }] };

function api(extra: Record<string, Answer> = {}): Call[] {
  return mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${PAGES}/turns`]: (url: string) => turns(url), [`${PAGES}/turns/k`]: ONE, [`${PAGES}/start`]: START,
    [`${PAGES}/start/others`]: (url: string) => turns(url, "/v1/pages/start/others"), ...extra });
}
const asked = (calls: Call[]) => calls.filter((c) => c.url.startsWith(`${PAGES}/turns?`)).map((c) => decodeURIComponent(c.url.split("?")[1]));
const rows = () => within(screen.getByRole("list", { name: "Turns" })).getAllByRole("listitem");

describe("a list in pages", () => {
  it("shows one page, turns it with Previous and Next, and keeps it in the address", async () => {
    const calls = api(); openAt("/p/mill/turns");
    expect(await screen.findByText("1 to 10 of 3,000")).toBeInTheDocument();
    expect(rows()).toHaveLength(10);
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(await screen.findByText("11 to 20 of 3,000")).toBeInTheDocument();
    expect(window.location.search).toBe("?p.page=2");
    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(await screen.findByText("1 to 10 of 3,000")).toBeInTheDocument();
    expect(asked(calls)).toEqual(["page=2", "page=1"]);
  });

  it("asks once the typing rests, from the first page, and a pick keeps the words", async () => {
    const calls = api(); openAt("/p/mill/turns?p.page=3");
    await screen.findByText("21 to 30 of 3,000");
    const box = screen.getByRole("searchbox", { name: "Search a person or a wheel" });
    await userEvent.type(box, "wheel-12");
    await waitFor(() => expect(asked(calls)).toContain("search=wheel-12"));
    expect(asked(calls)).toEqual(["page=3", "search=wheel-12"]);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: "Person" }), "Tom Lind");
    await waitFor(() => expect(asked(calls)).toContain("search=wheel-12&person=Tom+Lind"));
    expect(box).toHaveValue("wheel-12");
    expect(await screen.findByText(/^55 turns, newest first/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
    expect(await screen.findByText("1 to 10 of 3,000")).toBeInTheDocument();
    expect(box).toHaveValue("");
    expect(window.location.search).toBe("");
  });

  it("a link from Needs you or the search opens the list with what it asks", async () => {
    const calls = api(); openAt(`${pagePlace("mill", TOOL.tabs as PluginInfo["tabs"], "/v1/pages/turns?person=Ana+Reyes")}&open=k0`);
    expect(await screen.findByText("1 to 10 of 1,500")).toBeInTheDocument();
    expect(asked(calls)).toEqual(["person=Ana+Reyes"]);
    expect(new URLSearchParams(window.location.search).get("p.person")).toBe("Ana Reyes");
    expect(new URLSearchParams(window.location.search).has("person")).toBe(false);
  });

  it("nothing found: the tool's words, and the search stays to be changed", async () => {
    api(); openAt("/p/mill/turns?p.search=nobody");
    expect(await screen.findByText("No turns match. Take a word away.")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("nobody");
    expect(screen.queryByText("0 turns")).toBeNull();
  });

  it("a chip is pressed, and says so", async () => {
    const calls = api(); openAt("/p/mill/turns");
    const chip = await screen.findByRole("button", { name: "Refused" });
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(chip);
    await waitFor(() => expect(chip).toHaveAttribute("aria-pressed", "true"));
    expect(asked(calls)).toEqual(["show=no"]);
  });

  it("the person and the thing are bold, only when the pieces say the same words", async () => {
    api(); openAt("/p/mill/turns");
    expect((await screen.findAllByText("Ana Reyes", { selector: "b" })).length).toBe(5);
    expect(screen.getByText("Tom Lind turned wheel-1")).toBeInTheDocument();
  });

  it("a button of another page leads to the tab with its picks", async () => {
    api(); openAt("/p/mill/start");
    await userEvent.click(await screen.findByRole("button", { name: "See all" }));
    expect(await screen.findByText("1 to 10 of 1,500")).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/app/p/mill/turns?p.person=Ana+Reyes");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a link in a row's card leads to the same list, and the card closes", async () => {
    api(); openAt("/p/mill/turns");
    await userEvent.click(await screen.findByRole("button", { name: /wheel-3/ }));
    await userEvent.click(await screen.findByRole("button", { name: "More by Tom Lind" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByText("1 to 10 of 1,500")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Person" })).toHaveValue("Tom Lind");
  });

  it("one that is no tab stays in its card and turns its pages there", async () => {
    api(); openAt("/p/mill/start");
    await userEvent.click(await screen.findByRole("button", { name: "Other mills" }));
    const card = within(await screen.findByRole("dialog"));
    await userEvent.click(await card.findByRole("button", { name: "Next" }));
    expect(await card.findByText("11 to 20 of 3,000")).toBeInTheDocument();
    expect(window.location.pathname + window.location.search).toBe("/app/p/mill/start");
  });
});
