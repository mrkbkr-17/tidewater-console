import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { FormView, SummaryView } from "@/components/blocks/plugin-kit";
import { leftOutOf } from "@/components/blocks/tool-read";
import { leftOutWords } from "@/lib/cant-show";
import { cleanPage } from "@/lib/page-shape";
import type { PageDoc } from "@/lib/plugins";

// Tools made for a newer or an older console, with a made-up tool, Orrery.

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const tab = (key: string, kind: string) => ({ key, label: key[0].toUpperCase() + key.slice(1), kind, source: "/v1/pages/" + key });
const TOOL = { id: "orrery", name: "Orrery", version: "9.0", answering: true, section: { label: "Orrery" }, settings: true,
  tabs: [tab("sky", "summary"), tab("atlas", "map"), tab("planets", "list")], request_types: [], agents: [], now_checks: [] };
const reg = (state: string, reasons: string[] = []) => ({ id: "orrery", name: "Orrery", state, reasons, version: "9.0", address: null, tabs: 3, checked_at: null });
const QUIET = { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const world = (more: object = {}, plugins: object[] = [TOOL], registered = [reg("ok")]) =>
  mockApi({ ...QUIET, "/api/v1/plugins": { plugins, registered, folder: null }, ...more });
const note = { kind: "note", key: "n", title: "All in orbit" };

describe("parts this console cannot draw", () => {
  it("counts an unknown panel kind and an item without what it needs, each once, and nothing else", () => {
    const n = (doc: object) => cleanPage({ title: "t", ...doc })!.leftOut;
    expect(n({ kind: "summary", board: [{ panels: [note, { kind: "hologram", title: "x", rows: [{}, {}] }] }] })).toBe(1);
    expect(n({ kind: "list", rows: [{ key: "a", title: "Mars" }, { id: "b", name: "Venus" }] })).toBe(1);
    expect(n({ kind: "summary", lists: [{ title: "no key", rows: [{}, {}] }], cards: [{ label: "Moons" }] })).toBe(2);
    expect(n({ kind: "summary", board: [{ panels: [{ kind: "tile", label: "T", pop: { title: "p", rows: [{ panels: [{ kind: "hologram" }] }] } }] }] })).toBe(1);
    // Fields nobody knows, blanks, a key twice and a link (which has its own notice) are not counted.
    expect(n({ kind: "list", orbit: { a: 1 }, rows: [null, "x", { key: "a", title: "Mars", spin: 3 }, { key: "a", title: "Mars" }], links: [{ url: "x" }] })).toBeUndefined();
    expect(n({ kind: "summary", leftOut: 7 })).toBeUndefined();
  });

  it("draws a ranked list and a budget that send only why their numbers are missing", () => {
    const why = { line: "Not read yet." };
    const doc = cleanPage({ kind: "summary", title: "t", board: [{ panels: [{ kind: "ranked", key: "r", title: "Moons by size", missing: why }, { kind: "budget", key: "b", title: "Fuel", missing: why }] }] })!;
    expect(doc.leftOut).toBeUndefined();
    render(<MemoryRouter><SummaryView plugin="orrery" doc={doc as never} /></MemoryRouter>);
    expect(within(screen.getByLabelText("Moons by size")).getByText("Not read yet.")).toBeInTheDocument();
    expect(within(screen.getByLabelText("Fuel")).getByText("Not read yet.")).toBeInTheDocument();
    // Without a reason they still need their numbers.
    expect(cleanPage({ kind: "summary", title: "t", board: [{ panels: [{ kind: "ranked", key: "r" }, { kind: "budget", key: "b", missing: {} }] }] })!.leftOut).toBe(2);
  });

  it("counts them for each part of the page too, so a card that draws some parts says only those", () => {
    const doc = cleanPage({ kind: "summary", title: "t", leftOutIn: { cards: 9 }, cards: [{ label: "Moons" }, { label: "Rings", value: 4 }],
      charts: [{ title: "no key" }], board: [{ panels: [{ kind: "hologram" }] }], log: [{ text: "ok" }, { line: "?" }, { said: "?" }] })!;
    expect(doc.leftOut).toBe(5);
    expect(doc.leftOutIn).toEqual({ cards: 1, charts: 1, board: 1, log: 2 });
    expect(leftOutOf(doc, ["cards", "hero", "charts"])).toBe(2);
    expect(leftOutOf(doc, ["constructor", "rows"])).toBe(0);
    expect(cleanPage({ kind: "summary", title: "t", leftOutIn: { cards: 9 } })!.leftOutIn).toBeUndefined();
  });

  it("a tool's card on Home says how much of what it draws is left out, not what the rest of the page lost", async () => {
    world({ "/api/v1/plugins/orrery/pages/sky": { kind: "summary", title: "Sky", cards: [{ label: "Moons", value: 2 }, { label: "Rings" }, { name: "Comets" }],
      board: [{ panels: [{ kind: "hologram" }] }] } });
    openAt("/");
    expect(await screen.findByText("Moons")).toBeInTheDocument();
    const card = document.querySelector<HTMLElement>('[data-card="tool:orrery"]')!;
    expect(within(card).getByTestId("card-left-out")).toHaveTextContent(leftOutWords(2, "this card"));
    expect(leftOutWords(2, "this card")).toMatch(/^2 parts of this card can’t be shown\. An update may help: look under Settings > Updates\.$/);
  });

  it("a Home card with nothing it can draw says so, not that the tool has no numbers; a sound one says nothing", async () => {
    world({ "/api/v1/plugins/orrery/pages/sky": { kind: "summary", title: "Sky", cards: [{ name: "Moons", number: 2 }] } });
    const view = openAt("/");
    expect(await screen.findByText("The numbers of Orrery can’t be shown.")).toBeInTheDocument();
    expect(screen.queryByText(/has no numbers to show yet/)).toBeNull();
    expect(screen.queryByTestId("card-left-out")).toBeNull();
    view.unmount();
    world({ "/api/v1/plugins/orrery/pages/sky": { kind: "summary", title: "Sky", cards: [{ label: "Moons", value: 2 }], glow: [{}] } });
    openAt("/");
    expect(await screen.findByText("Moons")).toBeInTheDocument();
    expect(screen.queryByTestId("card-left-out")).toBeNull();
  });

  // The cards Home shares between the tools.
  it("Home's health checks, recent activity and last 24 hours each say how much of their own they leave out", async () => {
    const at = new Date(Date.now() - 3600e3).toISOString(), to = new Date(Date.now() - 1800e3).toISOString();
    world({ "/api/v1/plugins/orrery/pages/sky": { kind: "summary", title: "Sky", cards: [{ label: "Moons", value: 2 }],
      checks: [{ label: "Lens", tone: "ok", line: "Clear" }, { name: "Mirror" }, { title: "Dome" }],
      activity: [{ what: "Comet seen", at }, { text: "Eclipse" }],
      timeline: { lanes: [{ key: "dome", label: "Dome", spans: [{ from: at, to, what: "Open" }, { start: at }] }, { name: "Mount" }], totals: [{ label: "Open", value: "30 min" }, { value: 3 }] } } });
    openAt("/");
    expect(await screen.findByText("Orrery · Lens")).toBeInTheDocument();
    const said = (id: string) => within(document.querySelector<HTMLElement>(`[data-card="${id}"]`)!).getByTestId("card-left-out");
    expect(said("checks")).toHaveTextContent(leftOutWords(2, "this card"));
    expect(said("activity")).toHaveTextContent(leftOutWords(1, "this card"));
    expect(said("timeline")).toHaveTextContent(leftOutWords(3, "this card"));
    // The tool's own card draws its cards only, and those are sound.
    expect(within(document.querySelector<HTMLElement>('[data-card="tool:orrery"]')!).queryByTestId("card-left-out")).toBeNull();
  });

  it("a shared card with nothing it can draw is still there and says why; sound ones say nothing", async () => {
    world({ "/api/v1/plugins/orrery/pages/sky": { kind: "summary", title: "Sky", cards: [{ label: "Moons", value: 2 }],
      checks: [{ name: "Mirror" }], activity: [{ text: "Eclipse" }], timeline: { lanes: [{ name: "Mount" }] } } });
    const view = openAt("/");
    expect(await screen.findByText("The health checks can’t be shown.")).toBeInTheDocument();
    expect(screen.getByText("The recent activity can’t be shown.")).toBeInTheDocument();
    expect(screen.getByText("The last 24 hours can’t be shown.")).toBeInTheDocument();
    expect(screen.getByText("Can’t be shown")).toBeInTheDocument();
    expect(screen.queryByText("All healthy")).toBeNull();
    expect(screen.queryByTestId("card-left-out")).toBeNull();
    view.unmount();
    world({ "/api/v1/plugins/orrery/pages/sky": { kind: "summary", title: "Sky", cards: [{ label: "Moons", value: 2 }],
      checks: [{ label: "Lens", tone: "ok" }, null], activity: [{ what: "Comet seen" }], timeline: { lanes: [{ key: "dome", label: "Dome" }] } } });
    openAt("/");
    expect(await screen.findByText("Orrery · Lens")).toBeInTheDocument();
    expect(screen.getByText("Comet seen", { exact: false })).toBeInTheDocument();
    expect(screen.queryByTestId("card-left-out")).toBeNull();
    expect(screen.queryByText(/can’t be shown/i)).toBeNull();
  });

  it("a board draws what it knows and says how much is missing", async () => {
    world({ "/api/v1/plugins/orrery/pages/sky": { kind: "summary", title: "Sky", board: [{ panels: [note, { kind: "hologram" }] }, { panels: [{ kind: "spin" }] }] } });
    openAt("/p/orrery/sky");
    expect(await screen.findByText("All in orbit")).toBeInTheDocument();
    expect(screen.getAllByText(leftOutWords(2))).toHaveLength(1);
    expect(screen.getByText(leftOutWords(2))).toHaveAttribute("data-tone", "warn");
  });

  it("a list with a row it cannot draw never passes for the whole list", async () => {
    world({ "/api/v1/plugins/orrery/pages/planets": { kind: "list", title: "Planets", rows: [{ key: "a", title: "Mars" }, { key: "b" }] } });
    openAt("/p/orrery/planets");
    expect(await screen.findByText("Mars")).toBeInTheDocument();
    expect(screen.getByText(leftOutWords(1))).toBeInTheDocument();
  });

  it("a page with nothing left to draw says so once, not that the tool has nothing", () => {
    const doc = cleanPage({ kind: "summary", title: "Sky", cards: [{ name: "Moons", number: 2 }] }) as PageDoc;
    render(<MemoryRouter><SummaryView doc={doc} pluginName="Orrery" /></MemoryRouter>);
    expect(screen.getByText("This page can’t be shown.")).toBeInTheDocument();
    expect(screen.queryByText(/nothing to show/)).toBeNull();
    expect(screen.queryByText(leftOutWords(1))).toBeNull();
  });
});

describe("a page of an unknown kind", () => {
  it("is an amber sentence with the way out, and the tool's other pages stay in the menu", async () => {
    const said = "Orrery sent a kind of page this console does not know. An update may help: look under Settings > Updates.";
    world({ "/api/v1/plugins/orrery/pages/atlas": () => ({ status: 501, body: { error: said } }) });
    openAt("/p/orrery/atlas");
    const alert = await screen.findByText(said);
    expect(alert).toHaveAttribute("data-tone", "warn");
    expect(within(screen.getByRole("navigation", { name: "Main" })).getAllByRole("link", { name: /Orrery|Planets/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText("This page didn’t open")).toBeNull();
  });

  it("reads the same when only the browser does not know it", async () => {
    world({ "/api/v1/plugins/orrery/pages/atlas": { kind: "charts", title: "Atlas" } });
    openAt("/p/orrery/atlas");
    expect(await screen.findByText(/^The tool sent a kind of page this console does not know\./)).toHaveAttribute("data-tone", "warn");
  });
});

describe("a form", () => {
  const form = (fields: unknown[]) => render(<MemoryRouter><FormView doc={{ kind: "form", title: "Launch", fields } as PageDoc} onSubmit={() => undefined} /></MemoryRouter>);
  it("names the fields it can only ask for as plain text, and counts the ones it left out", () => {
    form([{ key: "a", label: "Name", kind: "text" }, { key: "b", label: "Launch day", kind: "calendar" }, { key: "c", kind: "text" }]);
    expect(screen.getByRole("textbox", { name: /^Launch day/ })).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("This console does not know how to ask for “Launch day”, so it is a plain text box. One thing this form asks for can’t be shown. Check the plan before you confirm. An update may help: look under Settings > Updates.");
  });
  it("says nothing about a form it knows, with or without kinds and extras", () => {
    form([{ key: "a", label: "Name" }, { key: "b", label: "Size", kind: "number", glow: true }]);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a tool that does not fit", () => {
  it("a refused tool's page says it is installed but does not fit, with the reason", async () => {
    world({}, [], [reg("refused", ["contract must be 'v1' (it says 'v2')"])]);
    openAt("/p/orrery/sky");
    const card = await screen.findByTestId("tool-refused");
    expect(card).toHaveTextContent("Orrery does not fit this console");
    expect(card).toHaveTextContent("contract must be 'v1' (it says 'v2')");
    expect(screen.queryByText(/may have been removed/)).toBeNull();
  });

  it("settings of an unknown kind are named; a section with nothing else has no Edit", async () => {
    world({ "/api/v1/plugins/orrery/settings": { plugin: { id: "orrery", name: "Orrery", label: "Orrery" }, sections: [
      { key: "look", label: "Look", fields: [{ key: "shade", label: "Shade", kind: "text" }], newer: ["Glow"] }, { key: "when", label: "When", fields: [], newer: ["Dusk", "Dawn"] }],
      values: { shade: "warm" }, base: null, waiting: {}, status: [], problem: null, answering: true } });
    openAt("/settings/tools/orrery");
    expect(await screen.findByText(/^Not shown: Glow\. This console does not know how to set it, and its value stays as the tool has it\./)).toBeInTheDocument();
    expect(screen.getByText(/^Not shown: Dusk, Dawn\..*them, and their values stay/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Look" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit When" })).toBeNull();
  });
});
