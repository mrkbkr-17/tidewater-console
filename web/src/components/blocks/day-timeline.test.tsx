import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { cutTo, marksOf, windowFrom } from "@/lib/day-timeline";
import { cleanPage } from "@/lib/page-shape";
import type { BoardRow } from "@/lib/plugins";
import { Board } from "./board";

// Runs on a line of time (contract section 4), with a made-up tool, Mill.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const SOURCE = "/v1/pages/turns", D = "2026-12-24T", at = (t: string) => `${D}${t}:00+00:00`;
const span = (from: string, to: string, state: string, label: string, more = {}) =>
  ({ from: at(from), to: at(to), state, label, what: `${label}: ${from} to ${to}`, open: `${SOURCE}/${label}`, ...more });
const PANEL = {
  kind: "figures", look: "timeline", title: "Today's runs", corner: "All 2", from: at("00:00"), to: "2026-12-25T00:00:00+00:00", now: at("14:00"), known_to: at("14:00"),
  legend: [{ state: "fine", label: "Fine" }, { state: "failed", label: "Failed" }],
  rows: [
    { key: "a", label: "clay-daily", line: "Stopped at step 2 of 2, glaze", figure: "Failed", tone: "broken", button: { label: "See why", open: `${SOURCE}/why` },
      spans: [span("06:00", "07:00", "failed", "clay-daily", { clash: true })],
      steps: [{ n: 1, label: "wash", line: "usually 20 minutes", spans: [span("06:00", "06:20", "fine", "wash", { usual: [at("06:00"), at("06:20")] })] },
        { n: 2, label: "glaze", line: "not known yet", spans: [span("06:21", "07:00", "failed", "glaze")] }] },
    { key: "b", label: "kiln-count", line: "Job on its own, 13:30", figure: "Fine", tone: "ok", spans: [span("13:30", "13:45", "fine", "kiln-count"), { from: "soon", to: null }] },
  ],
};
const draw = (panel: object) => {
  const onOpen = vi.fn();
  render(<MemoryRouter><Board rows={cleanPage({ kind: "summary", title: "Mill", board: [{ panels: [panel] }] })!.board as BoardRow[]} plugin="mill" onOpen={onOpen} /></MemoryRouter>);
  return onOpen;
};
const bars = () => screen.queryAllByTestId("day-bar").map((b) => b.getAttribute("aria-label"));

describe("where things stand on the line", () => {
  const day = { start: Date.UTC(2026, 11, 24), end: Date.UTC(2026, 11, 25) };
  it("cuts a bar to what is seen, and leaves out one outside it or without a time", () => {
    expect(cutTo(at("06:00"), at("12:00"), day)).toEqual([25, 50]);
    expect(cutTo("2026-12-23T18:00:00Z", at("06:00"), day)).toEqual([0, 25]);
    expect(cutTo("2026-12-23T18:00:00Z", "2026-12-24T00:00:00Z", day)).toBeNull();
    expect(cutTo("soon", at("06:00"), day)).toBeNull();
    expect(cutTo(at("07:00"), at("06:00"), day)).toBeNull();
  });
  it("marks whole steps of the clock, fewer where it is narrow", () => {
    expect(marksOf(day, false)).toHaveLength(8);
    expect(marksOf(day, true)).toHaveLength(4);
    expect(marksOf({ start: Date.UTC(2026, 11, 24, 8, 55), end: Date.UTC(2026, 11, 24, 9, 25) }, false)[0]).toBe(Date.UTC(2026, 11, 24, 8, 55));
  });
  it("a shorter window has now in its middle, stays inside the day, and is noon on another day", () => {
    const from = day.start, to = day.end, now = (h: number) => Date.UTC(2026, 11, 24, h);
    expect(windowFrom(from, to, now(14), 360)).toBe(660);
    expect(windowFrom(from, to, now(23), 360)).toBe(1080);
    expect(windowFrom(from, to, now(1), 360)).toBe(0);
    expect(windowFrom(from, to, now(40), 120)).toBe(660);
  });
});

describe("a day's runs", () => {
  it("draws a bar for each time through, now, and every row in words", () => {
    const onOpen = draw(PANEL);
    expect(bars()).toEqual(["clay-daily: 06:00 to 07:00", "kiln-count: 13:30 to 13:45"]);
    expect(screen.getAllByTestId("day-now")).toHaveLength(2);
    expect(screen.getByText("Stopped at step 2 of 2, glaze")).toBeInTheDocument();
    expect(screen.getAllByText("Failed").length).toBeGreaterThan(1);
    const legend = within(screen.getByRole("list", { name: "What the colors mean" }));
    expect(legend.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Fine", "Failed", "Clash", "Now", "Its usual time (in the steps)"]);
    fireEvent.click(screen.getByRole("button", { name: "kiln-count: 13:30 to 13:45" }));
    expect(onOpen).toHaveBeenLastCalledWith(`${SOURCE}/kiln-count`, "kiln-count");
    fireEvent.click(screen.getByRole("button", { name: "See why: clay-daily" }));
    expect(onOpen).toHaveBeenLastCalledWith(`${SOURCE}/why`, "See why");
  });

  it("opens the steps under a chain, with their usual time", async () => {
    draw(PANEL);
    const more = screen.getByRole("button", { name: "Steps of clay-daily" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(more);
    const steps = within(screen.getByRole("list", { name: "Steps of clay-daily" }));
    expect(steps.getAllByRole("listitem").map((l) => l.textContent)).toEqual(["1. washusually 20 minutes", "2. glazenot known yet"]);
    expect(steps.getAllByTestId("day-usual")).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Steps of kiln-count" })).toBeNull();
  });

  it("6 and 2 hours show the steps of a chain, and move along the day", async () => {
    draw(PANEL);
    await userEvent.click(screen.getByRole("button", { name: "2 hours" }));
    expect(screen.getByRole("status")).toHaveTextContent("13:00 to 15:00 UTC");
    expect(bars()).toEqual(["kiln-count: 13:30 to 13:45"]);
    await userEvent.click(screen.getByRole("button", { name: "6 hours" }));
    const back = screen.getByRole("button", { name: "Back in time" });
    await userEvent.click(back); await userEvent.click(back);
    expect(screen.getByRole("status")).toHaveTextContent("05:00 to 11:00 UTC");
    expect(bars()).toEqual(["wash: 06:00 to 06:20", "glaze: 06:21 to 07:00"]);
    await userEvent.click(back); await userEvent.click(back);
    expect(back).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Whole day" }));
    expect(bars()).toHaveLength(2);
  });

  it("hatches what is not known, and says so", () => {
    draw({ ...PANEL, known_to: at("13:00") });
    expect(screen.getAllByTestId("day-unknown")).toHaveLength(2);
    expect(screen.getByText("Not known")).toBeInTheDocument();
  });

  it("without a stretch of time the rows are words, as before; without rows the tool's sentence", () => {
    draw({ ...PANEL, to: undefined });
    expect(screen.queryByTestId("day-timeline")).toBeNull();
    expect(screen.getByText("Stopped at step 2 of 2, glaze")).toBeInTheDocument();
    draw({ ...PANEL, rows: [], empty: "Nothing is late." });
    expect(screen.getByText("Nothing is late.")).toBeInTheDocument();
  });
});

describe("on its tab", () => {
  const TOOL = { id: "mill", name: "Mill", version: "1.0.0", answering: true, section: { label: "Mill" }, request_types: [], agents: [], now_checks: [],
    tabs: [{ key: "turns", label: "Turns", kind: "list", source: SOURCE }] };
  const page = (url: string) => {
    const q = new URLSearchParams(url.split("?")[1] || ""), day = q.get("day") || "today", look = q.get("look") || "look", search = q.get("search") || "";
    const to = (w: Record<string, string>) => { const s = new URLSearchParams(Object.entries(w).filter(([, v]) => v)).toString(); return s ? `${SOURCE}?${s}` : SOURCE; };
    const other = day === "today" ? "" : day;
    return { body: { contract: "v1", kind: "list", title: "Turns", rows: [],
      links: [{ key: "day-tomorrow", label: "Tomorrow on the timeline", open: to({ day: "tomorrow" }), in_place: true }],
      paged: { source: SOURCE, search: { key: "search", value: search, placeholder: "Search a wheel" }, filters: [], page: 1, total: 0, from: 0, to: 0 },
      board: [{ panels: [{ ...PANEL, title: `Runs of ${day}, ${look}`, search: { key: "find", value: q.get("find") || "", placeholder: "Search chains" },
        days: [["today", "Today"], ["tomorrow", "Tomorrow"]].map(([key, label]) => ({ key, label, open: to({ day: key === "today" ? "" : key }), on: key === day })),
        picks: [["look", "Needs a look"], ["running", "Running"]].map(([key, label]) => ({ key, label, count: 1200, open: to({ day: other, look: key }), on: key === look })),
        button: { label: "Show all 2", open: to({ look: "all" }), in_place: true },
        pager: { page: Number(q.get(`rows-${look}`) || 1), pages: 3, from: 1, to: 2, total: 6, ask: `rows-${look}` } }] }] } };
  };
  const api = () => mockApi({ "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] }, "/api/v1/plugins/mill/pages/turns": page });

  it("a day and a pick are kept in the address, also when the list below is searched", async () => {
    api(); openAt("/p/mill/turns");
    await screen.findByText("Runs of today, look");
    expect(screen.queryByText("Tomorrow on the timeline")).toBeNull();
    expect(screen.queryByText("Show all 2")).toBeNull();
    await userEvent.click(within(screen.getByTestId("day-timeline")).getByRole("button", { name: "Next" }));
    await waitFor(() => expect(window.location.search).toBe("?rows-look=2"));
    await userEvent.click(screen.getByRole("button", { name: "Tomorrow" }));
    await screen.findByText("Runs of tomorrow, look");
    expect(window.location.search).toBe("?day=tomorrow");
    await userEvent.click(screen.getByRole("button", { name: "Running 1,200" }));
    await screen.findByText("Runs of tomorrow, running");
    expect(screen.getByRole("button", { name: "Running 1,200" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search a wheel" }), "nine");
    await waitFor(() => expect(window.location.search).toContain("p.search=nine"));
    expect(await screen.findByText("Runs of tomorrow, running")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Today" }));
    await screen.findByText("Runs of today, look");
    expect(window.location.search).toBe("?p.search=nine");
  });

  it("a link with the day in it opens that day", async () => {
    api(); openAt("/p/mill/turns?day=tomorrow&look=running");
    expect(await screen.findByText("Runs of tomorrow, running")).toBeInTheDocument();
  });
});
