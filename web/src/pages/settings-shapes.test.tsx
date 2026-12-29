import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";

// One address of a tool, GET /v1/settings/page, has three shapes (contract section 5, "Which shape is drawn"): the console draws one of them, and
// asks for the next only when the one before is known not to be there. A made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const API = "/api/v1/plugins/mill";
const NONE: Answer = () => ({ status: 404, body: { error: "Mill has no settings." } });
const CARDS = { screen: { title: "Mill cards", state: "connected", pill: null, note: null, cards: [{ key: "here", title: "Set up here", rows: [
  { key: "queries", label: "Everyone’s queries", line: "One step is left.", button: { label: "Open", goes: "everyones-queries" } }] }] } };
const SENT = { kind: "settings", title: "Mill settings, sent", settings: [{ key: "a", label: "Try a wheel" }] };
const ROWS = { state: "on", wrong: null, groups: null, settings: [{ key: "k", label: "Remove loose wheels", value: false, line: "Only reported.", button: { label: "Switch on", plan: { type: "mill" } } }] };
const at = (answers: Record<string, Answer>) => {
  const calls = mockApi({ "/api/v1/plugins": { plugins: [{ id: "mill", name: "Mill", version: "1", answering: true, section: { label: "Mill" }, tabs: [], request_types: [] }], registered: [], folder: null },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [`${API}/settings`]: NONE, [`${API}/settings-page`]: NONE, [`${API}/settings/page`]: NONE, [`${API}/setup/screen`]: { screen: null }, ...answers });
  openAt("/settings/tools/mill");
  return calls;
};

it("cards are drawn before the others, which are then not asked for; a row leads to its screen", async () => {
  const calls = at({ [`${API}/setup/screen`]: CARDS, [`${API}/settings-page`]: SENT, [`${API}/settings/page`]: ROWS });
  expect(await screen.findByRole("heading", { name: "Mill cards" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open: Everyone’s queries" })).toBeInTheDocument();
  await waitFor(() => expect(calls.some((c) => c.url.endsWith("?check=1"))).toBe(true));
  expect(calls.filter((c) => c.url.includes("/settings-page") || c.url.includes("/settings/page"))).toEqual([]);
});

it("a page that says it is settings comes next", async () => {
  const calls = at({ [`${API}/settings-page`]: SENT });
  expect(await screen.findByRole("heading", { name: "Mill settings, sent" })).toBeInTheDocument();
  expect(calls.some((c) => c.url.includes("/settings/page"))).toBe(false);
});

it("then the rows of a tool that says neither", async () => {
  at({ [`${API}/settings/page`]: ROWS });
  expect(await screen.findByRole("button", { name: /Switch on/ })).toBeInTheDocument();
  expect(screen.getByText("Remove loose wheels")).toBeInTheDocument();
});

it("an older tool has none of them", async () => {
  at({});
  expect(await screen.findByText("Mill has no settings.")).toBeInTheDocument();
});

it("the card of a change stays while the page is read again after it", async () => {
  let asked = 0;
  at({ [`${API}/settings/page`]: ROWS, [`${API}/settings-page`]: () => { asked += 1; return { status: 404, body: { error: "Mill has no settings." } }; },
    [`POST ${API}/plan`]: { status: "planned", plan: { a: 1 }, title: "Switch it on?", confirm_label: "Yes, on", summary: ["It is on."] }, [`POST ${API}/apply`]: { status: "done", message: "Saved: it is on." } });
  const quick = globalThis.fetch;   // answers that take a moment, as real ones do
  vi.stubGlobal("fetch", async (...a: Parameters<typeof fetch>) => { await new Promise((r) => setTimeout(r, 20)); return quick(...a); });
  await userEvent.click(await screen.findByRole("button", { name: /Switch on/ }));
  await userEvent.click(await within(await screen.findByRole("dialog")).findByRole("button", { name: "Yes, on" }));
  await waitFor(() => expect(asked).toBeGreaterThan(1));
  await new Promise((r) => setTimeout(r, 100));
  expect(within(screen.getByRole("dialog")).getByText("Saved: it is on.")).toBeInTheDocument();
});
