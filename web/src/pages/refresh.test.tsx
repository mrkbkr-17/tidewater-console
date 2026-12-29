import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { BUSY_FAST } from "@/lib/busy";
import { cleanPage } from "@/lib/page-shape";

// The Refresh button beside a page's "As of" pill. A made-up tool, Kiln, with a list of pots.

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); localStorage.clear(); });

const TOOL = {
  id: "kiln", name: "Kiln", version: "1.0.0", answering: true, section: { label: "Kiln" },
  tabs: [{ key: "pots", label: "Pots", kind: "list", source: "/v1/pages/tab/pots" }, { key: "glazes", label: "Glazes", kind: "list", source: "/v1/pages/glazes" }],
  request_types: [], agents: [], now_checks: [],
};
const PAGE = "/api/v1/plugins/kiln/pages/tab/pots", FRESH = PAGE + "?fresh=1", GLAZES = "/api/v1/plugins/kiln/pages/glazes";
const pots = (time: string, pot: string, refresh: object | null = {}) => ({ contract: "v1", kind: "list", title: "Pots",
  head: { fresh: { text: "As of " + time }, ...(refresh && { refresh: { label: "Refresh", source: "/v1/pages/tab/pots?fresh=1", reading: false, ...refresh } }) },
  actions: [{ key: "new", label: "New pot", plan: { action: "new" } }], rows: [{ key: pot, title: pot, status: "Fine", tone: "ok" }] });

const api = (extra: Record<string, Answer>): Call[] => mockApi({
  "/api/v1/plugins": { plugins: [TOOL], registered: [{ id: "kiln", name: "Kiln", state: "ok", reasons: [], version: "1.0.0", address: null, tabs: 2, checked_at: null }], folder: null },
  "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
  [PAGE]: pots("09:00", "Old pot"), [GLAZES]: { contract: "v1", kind: "list", title: "Glazes", rows: [] },
  ...extra,
});
const reads = (calls: Call[], path: string) => calls.filter((c) => c.method === "GET" && c.url === path).length;
const main = () => within(screen.getByRole("main"));
const button = () => main().getByRole("button", { name: "Refresh" });

/** Holds the answers to one address until `open` is called. */
function gate(path: string) {
  const usual = globalThis.fetch;
  let open = () => {};
  const held = new Promise<void>((go) => { open = go; });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) === path) await held;
    return usual(input, init);
  });
  return () => open();
}

describe("the Refresh button", () => {
  it("one press: held with a spinner, then the answer takes the page's place, with no card and no words", async () => {
    const calls = api({ [FRESH]: pots("10:00", "New pot from the kiln") });
    const open = gate(FRESH);
    openAt("/p/kiln/pots");
    await main().findByText("Old pot");
    expect(main().getByTestId("fresh-pill").nextElementSibling).toBe(button());
    await userEvent.click(button());
    expect(button()).toHaveAttribute("aria-busy", "true");
    expect(within(button()).getByTestId("spinner")).toBeInTheDocument();
    expect(button()).toHaveFocus();
    expect(main().getByText("Old pot")).toBeInTheDocument();
    expect(main().getByRole("button", { name: "New pot" })).toBeEnabled();
    await userEvent.click(button());   // a second press while it asks sends nothing
    open();
    expect(await main().findByText("New pot from the kiln")).toBeInTheDocument();
    expect(main().getByTestId("fresh-pill")).toHaveTextContent("As of 10:00");
    expect(main().queryByText("Old pot")).toBeNull();
    await waitFor(() => expect(button()).not.toHaveAttribute("aria-busy"));
    expect(button()).toHaveFocus();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText(/Done|Read back/)).toBeNull();
    expect(reads(calls, FRESH)).toBe(1);
    expect(reads(calls, PAGE)).toBe(1);
  });

  it("a refresh that fails keeps the old page and says so in one line, gone with the next press that works", async () => {
    let n = 0;
    api({ [FRESH]: () => (n++ ? { body: pots("10:00", "New pot from the kiln") } : { status: 502, body: { detail: "Kiln did not answer." } }) });
    openAt("/p/kiln/pots");
    await main().findByText("Old pot");
    await userEvent.click(button());
    expect(await main().findByRole("alert")).toHaveTextContent(/^Refresh did not work\. This is still the earlier page\. ./);
    expect(main().getByText("Old pot")).toBeInTheDocument();
    expect(main().getByTestId("fresh-pill")).toHaveTextContent("As of 09:00");
    await userEvent.click(button());
    expect(await main().findByText("New pot from the kiln")).toBeInTheDocument();
    expect(main().queryByRole("alert")).toBeNull();
  });

  it("an answer that comes after another tab was opened does not take that tab's place", async () => {
    api({ [FRESH]: pots("10:00", "New pot from the kiln") });
    const open = gate(FRESH);
    openAt("/p/kiln/pots");
    await main().findByText("Old pot");
    await userEvent.click(button());
    await userEvent.click(screen.getAllByRole("link", { name: "Glazes" })[0]);
    await main().findByRole("heading", { name: "Glazes", level: 1 });
    await act(async () => { open(); });
    expect(main().getByRole("heading", { level: 1 })).toHaveTextContent("Glazes");
    expect(main().queryByText("New pot from the kiln")).toBeNull();
  });

  it.each(["https://example.com/v1/pages/x", "//example.com/x", "/v1/pages/../../other/pages/x", "/v1/forms/x", ""])(
    "no button for an address that is not one of the tool's own pages: %j", async (source) => {
    api({ [PAGE]: pots("09:00", "Old pot", { source }) });
    openAt("/p/kiln/pots");
    await main().findByText("Old pot");
    expect(main().getByTestId("fresh-pill")).toBeInTheDocument();
    expect(main().queryByRole("button", { name: "Refresh" })).toBeNull();
  });

  it("while the tool is reading, the page is asked for every 5 seconds with nothing held, and then no more", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let n = 0;
    const calls = api({ [PAGE]: () => ({ body: n++ < 15 ? pots("09:00", "Old pot", { reading: true }) : pots("10:00", "New pot from the kiln") }) });
    openAt("/p/kiln/pots");
    await main().findByText("Old pot");
    expect(button()).not.toHaveAttribute("aria-disabled");
    expect(main().getByRole("button", { name: "New pot" })).toBeEnabled();
    expect(main().queryByTestId("spinner")).toBeNull();
    // Still every 5 seconds after the first minute, unlike a busy page.
    for (let i = 0; i < 15; i++) await act(() => vi.advanceTimersByTimeAsync(BUSY_FAST));
    expect(reads(calls, PAGE)).toBe(16);
    expect(await main().findByText("New pot from the kiln")).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(BUSY_FAST * 4));
    expect(reads(calls, PAGE)).toBe(16);
    expect(reads(calls, FRESH)).toBe(0);
  });

  it("the page reader names the button when the tool does not, and leaves out one with no address", () => {
    const head = (refresh: unknown) => cleanPage({ kind: "list", title: "P", head: { refresh } })!.head!.refresh;
    expect(head({ source: "/v1/pages/p" })).toEqual({ label: "Refresh", source: "/v1/pages/p" });
    expect(head({ label: "Refresh", reading: true })).toBeUndefined();
    expect(head({ source: "/v1/pages/p", reading: "yes" })!.reading).toBeUndefined();
  });
});
