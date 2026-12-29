import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MiniStat, OfBar } from "@/components/blocks/dashboard";
import { FILLS, NO_PLAN, saysNext } from "@/components/blocks/no-data";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { Board } from "@/components/blocks/board";
import { Timeline24 } from "@/components/blocks/timeline";
import { cleanPage } from "@/lib/page-shape";
import { cleanUpdates } from "@/lib/updates";
import type { BoardRow, PageCard } from "@/lib/plugins";
import { quietNext } from "./Updates";

// The last cards and lists that said nothing, or not what to do next. Made up.

afterEach(() => vi.unstubAllGlobals());

const KILN = { id: "kiln", name: "Kiln (stub)", version: "0.0.1", answering: true, section: { label: "Kiln" }, request_types: [], settings: true,
  tabs: [{ key: "overview", label: "Overview", kind: "summary", source: "/v1/pages/overview" }] };
const BASE = { "/api/v1/plugins": { plugins: [KILN], registered: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] } };
const NONE = "No value yet. It shows here once the tool has one.";
const board = (panel: object) => {
  const doc = cleanPage({ kind: "summary", title: "B", board: [{ panels: [panel] }] })!;
  return render(<Board plugin="kiln" onOpen={() => {}} rows={doc.board as BoardRow[]} />);
};

describe("a tool's own words", () => {
  it.each([["No pots yet. Press New pot.", true], ["Any pots? None", true], ["まだありません。新規を押してください", true], ["No pots (yet.) Press New pot.", true],
    ["No pots yet.", false], ["No pots in St. Ives", false], ["No pots in the U.S. rooms", false], ["It takes approx. ten days", false]] as const)(
    "%s: says what to do too: %s", (words, says) => expect(saysNext(words)).toBe(says));
});

describe("a value sent as null is not known, not a part from a newer tool", () => {
  it("keeps the card, the lead number and the figures, and blames no old console", () => {
    const doc = cleanPage({ kind: "summary", title: "K", cards: [{ label: "Heat", value: null }, { label: "Renamed", amount: 3 }],
      hero: { label: "Pots", value: null }, timeline: { lanes: [], totals: [{ label: "Hours", value: null }] },
      board: [{ panels: [{ kind: "cards", key: "c", items: [{ title: "a", figures: [{ value: null, line: "days" }] }] }] }] })!;
    expect(doc.cards).toEqual([{ label: "Heat", value: "" }]);
    expect(doc.hero?.value).toBe("");
    expect(doc.timeline?.totals).toEqual([{ label: "Hours", value: "—" }]);
    expect(doc.board![0].panels![0]).toMatchObject({ items: [{ figures: [{ value: "—", line: "days" }] }] });
    expect(doc.leftOut).toBe(1);   // the renamed one only
  });

  it("a small tile says so, or the tool's reason, and draws no bar at 0", () => {
    const { rerender, container } = render(<MiniStat c={{ label: "Heat", value: "", of: 4 } as PageCard} />);
    expect(screen.getByTestId("no-value")).toHaveTextContent(NONE);
    expect(screen.queryByRole("meter")).toBeNull();
    rerender(<MiniStat c={{ label: "Heat", value: "", of: 4, context: "The probe is out." } as PageCard} />);
    expect(screen.getByText("The probe is out.")).toBeInTheDocument();
    expect(screen.queryByTestId("no-value")).toBeNull();
    rerender(<OfBar c={{ label: "Heat", value: "", of: 4 } as PageCard} />);
    expect(container).toBeEmptyDOMElement();
  });

  it.each([["tool", undefined], ["lead", { lead: "overview" }]] as const)("Home's %s card says why its big number is a dash", async (_n, home) => {
    mockApi({ ...BASE, "/api/v1/plugins": { plugins: [{ ...KILN, home }], registered: [] },
      "/api/v1/plugins/kiln/pages/overview": { kind: "summary", title: "K", cards: [{ label: "Pots fired", value: null }] } });
    openAt("/");
    expect(await screen.findByText(NONE)).toBeInTheDocument();
    expect(screen.queryByText(/can’t be shown/i)).toBeNull();
  });
});

describe("boards and timelines", () => {
  it("a hero with only an empty title gets a next step; one with a line, or two sentences, does not", () => {
    const hero = (empty: object) => board({ kind: "hero", key: "h", label: "Pots", empty });
    const a = hero({ title: "No pots yet" });
    expect(screen.getByText(FILLS)).toBeInTheDocument();
    a.unmount();
    const b = hero({ title: "No pots yet", line: "Press New pot." });
    expect(screen.queryByText(FILLS)).toBeNull();
    b.unmount();
    hero({ title: "No pots yet. Make one." });
    expect(screen.queryByText(FILLS)).toBeNull();
  });

  it("a small card with only a title, and a part of a split with no figure", () => {
    const a = board({ kind: "cards", key: "c", title: "Kilns", items: [{ title: "North kiln" }] });
    expect(screen.getByText("No figures for this yet. They show here once the tool has some.")).toBeInTheDocument();
    a.unmount();
    board({ kind: "split", key: "s", title: "By room", segments: [{ label: "Hall" }, { label: "Attic", value: 2 }] });
    expect(within(screen.getByRole("list", { name: "By room: legend" })).getAllByRole("listitem")[0]).toHaveTextContent("Hall—");
  });

  it("24 hours with nothing busy says so", () => {
    render(<Timeline24 lanes={[{ key: "n", label: "North kiln", spans: [] }]} />);
    expect(screen.getByRole("status")).toHaveTextContent("Nothing was busy in the last 24 hours. A busy spell shows here by itself.");
    expect(screen.queryByText(/Tap a bar/)).toBeNull();
  });
});

describe("Settings", () => {
  const doc = (sections: object[]) => ({ plugin: { id: "kiln", name: "Kiln (stub)", label: "Kiln" }, sections, values: {}, base: null, waiting: {},
    status: [], problem: null, answering: true });

  it("a tool's section with nothing in it says so instead of a table of headings only", async () => {
    mockApi({ ...BASE, "/api/v1/plugins/kiln/settings": doc([{ key: "a", label: "Heat", fields: [] }, { key: "b", label: "Glaze", fields: [], newer: ["Gloss"] }]) });
    openAt("/settings/tools/kiln");
    expect(await screen.findByText("Nothing to set here.")).toBeInTheDocument();
    expect(screen.getByText(/Not shown: Gloss/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("Updates says what to do when nothing is offered", () => {
    const v = cleanUpdates({ check: "daily", checked_at: 1, reached: true });
    expect(quietNext(v)).toMatch(/^Nothing to do/);
    expect(quietNext({ ...v, reached: false })).toMatch(/Press Check now/);
    expect(quietNext({ ...v, checked_at: null })).toMatch(/Press Check now/);
    expect(quietNext({ ...v, check: "off" })).toMatch(/pick Once a day/);
    expect(quietNext({ ...v, problem: "Unreadable." })).toBe("");
  });

  it("a set that lists no changes says so", async () => {
    mockApi({ ...BASE, "/api/v1/updates": { check: "daily", channel: "stable", checked_at: 1, reached: true, offer: { set: "2026.12.3", channel: "stable", parts: [] } } });
    openAt("/settings/updates");
    expect(await screen.findByText(/does not say what changes in this one/)).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "What changes" })).toBeNull();
  });
});

describe("a tool's plan and an agent's page", () => {
  it("a change whose plan lists nothing says so before Confirm", async () => {
    mockApi({ ...BASE, "/api/v1/plugins/kiln/pages/overview": { kind: "detail", title: "K", facts: [{ label: "Heat", value: 3 }],
      actions: [{ key: "fire", label: "Fire", plan: { action: "fire" } }] }, "POST /api/v1/plugins/kiln/plan": { status: "planned", plan: { a: 1 } } });
    openAt("/p/kiln/overview");
    await userEvent.click(await screen.findByRole("button", { name: "Fire" }));
    expect(await screen.findByText(NO_PLAN.why)).toBeInTheDocument();
    expect(screen.getByText(/^Nothing changes until you confirm/)).toBeInTheDocument();
    expect(screen.queryByText(/exact changes/)).toBeNull();
  });

  it("an agent that never ran says what will show on each card", async () => {
    mockApi({ ...BASE, "/api/v1/plugins": { plugins: [{ ...KILN, agents: [{ key: "stoker", label: "Stoker" }] }], registered: [] },
      "/api/v1/plugins/agents": { rows: [{ plugin: "kiln", key: "stoker", label: "Stoker", tone: "idle", line: "", last_run: null, next_run: null }] } });
    openAt("/agents/kiln/stoker");
    await waitFor(() => expect(screen.getByText("Its first run shows here by itself.")).toBeInTheDocument());
    expect(screen.getByText("Nothing to do: a planned run shows here.")).toBeInTheDocument();
    expect(screen.getByText("A run shows here while it goes on.")).toBeInTheDocument();
  });
});
