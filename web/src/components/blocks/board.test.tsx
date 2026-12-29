import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import type { BoardPanel } from "@/lib/plugins";
import { Board } from "./board";
import { inkColour } from "./board-d";
import { OwnPills } from "./header-pills";

// Contract section 4, "Dashboard board". Made-up numbers only.
const HERO: BoardPanel = {
  kind: "hero", key: "size", label: "Total size", value: "1.81", unit: "TB", line: "12 buckets",
  ranges: [
    { key: "7d", label: "7d", line: "+0.4 TB in 7 days", series: [1, 2, 3] },
    { key: "30d", label: "30d", line: "+0.9 TB in 30 days", series: [1, 2, 3, 4] },
  ],
  range: "30d",
  status: { title: "10 of 12 buckets match the recipe", segments: [{ label: "a", tone: "ok" }, { label: "b", tone: "attention" }],
    button: { label: "See the repair plan", open: "/v1/pages/repair" } },
};
const ROWS = (extra: BoardPanel[] = []) => [
  { panels: [HERO] },
  { panels: [
    { kind: "stat", key: "obj", label: "Objects", value: "4.2M" },
    { kind: "stat", key: "cost", label: "Est. cost this month", value: "$35", line: "of $60 budget", meter: { value: 35, of: 60 } },
    { kind: "stat", key: "acc", label: "Access", missing: { line: "Tool's role is behind: can't read grants" } },
  ] as BoardPanel[] },
  { panels: [
    { kind: "ranked", key: "top", switch: [
      { key: "size", label: "Size", title: "Top 5 by size", rows: [{ label: "demo-logs", value: 9, display: "900 GB", open: "/v1/pages/bucket/demo-logs" }] },
      { key: "growth", label: "Growth", title: "Top 5 by growth", rows: [{ label: "demo-raw", value: 40, display: "+40%" }] },
    ] },
    { kind: "trend", key: "req", title: "Requests and errors", items: [],
      paid: { line: "About $4.80 a month per bucket, billed by AWS.", price: "$4.80", button: { label: "Turn on for a bucket", open: "/v1/pages/request-metrics" } } },
  ] as BoardPanel[] },
  ...extra.map((p) => ({ panels: [p] })),
];

function draw(rows = ROWS(), onOpen = vi.fn()) {
  render(<MemoryRouter><Board rows={rows} plugin="s3" onOpen={onOpen} /></MemoryRouter>);
  return onOpen;
}

describe("dashboard board", () => {
  it("draws the hero on the picked range and switches range in place", () => {
    draw();
    expect(screen.getByTestId("hero-value")).toHaveTextContent("1.81TB");
    expect(screen.getByTestId("hero-line")).toHaveTextContent("+0.9 TB in 30 days");
    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    expect(screen.getByTestId("hero-line")).toHaveTextContent("+0.4 TB in 7 days");
  });

  it("opens the tool's page from a button and from a ranked row", () => {
    const onOpen = draw();
    fireEvent.click(screen.getByRole("button", { name: "See the repair plan" }));
    expect(onOpen).toHaveBeenCalledWith("/v1/pages/repair", "See the repair plan");
    fireEvent.click(screen.getByRole("button", { name: /demo-logs/ }));
    expect(onOpen).toHaveBeenCalledWith("/v1/pages/bucket/demo-logs", "demo-logs");
  });

  it("switches the ranked list without a fetch", () => {
    draw();
    expect(screen.getByTestId("ranked-title")).toHaveTextContent("Top 5 by size");
    fireEvent.click(screen.getByRole("button", { name: "Growth" }));
    expect(screen.getByTestId("ranked-title")).toHaveTextContent("Top 5 by growth");
    expect(screen.getByText("+40%")).toBeInTheDocument();
  });

  it("a card of figures without rows says the tool's own words, else the console's", () => {
    draw([{ panels: [{ kind: "figures", key: "a", title: "Needs you", rows: [], empty: "Nothing needs you. A new limit shows here." }, { kind: "figures", key: "b", title: "Other", rows: [] }] as BoardPanel[] }]);
    expect(within(screen.getByLabelText("Needs you")).getByTestId("no-data")).toHaveTextContent(/^Nothing needs you\. A new limit shows here\.$/);
    expect(within(screen.getByLabelText("Other")).getByText("No figures here yet.")).toBeInTheDocument();
  });

  it("says what a card cannot read, never a zero, with the way to Settings", () => {
    draw();
    const card = screen.getByLabelText("Access");
    expect(within(card).getByRole("status")).toHaveTextContent("Tool's role is behind");
    expect(within(card).queryByText("0")).toBeNull();
    expect(within(card).getByRole("link", { name: "Open Settings" })).toBeInTheDocument();
  });

  it("shows the paid extra's price first", () => {
    draw();
    expect(screen.getByTestId("paid-callout")).toHaveTextContent("About $4.80 a month per bucket");
  });

  it("hides every other row when there is nothing yet", () => {
    const empty: BoardPanel = { kind: "hero", key: "size", label: "Total size", empty: { title: "No buckets yet", button: { label: "New bucket", open: "/v1/pages/new" } } };
    draw([{ panels: [empty] }, ...ROWS().slice(1)]);
    expect(screen.getByText("No buckets yet")).toBeInTheDocument();
    expect(screen.queryByText("Objects")).toBeNull();
  });

  it("leaves out a panel kind it does not know", () => {
    draw(ROWS([{ kind: "gauge", key: "x" } as unknown as BoardPanel]));
    expect(screen.getByText("Objects")).toBeInTheDocument();
  });

  it("uses accent and teal shades for kinds, amber only for attention", () => {
    expect(inkColour("teal-2")).toContain("--teal");
    expect(inkColour("accent-2")).toContain("--cat-1");
    expect(inkColour(undefined, "attention")).toContain("--warn-solid");
  });
});

describe("page header pills", () => {
  it("shows this page's needs and an amber pill for old data", () => {
    render(<OwnPills head={{ needs: 2, fresh: { text: "Sizes from 2 days ago", tone: "attention" } }} />);
    expect(screen.getByTestId("own-needs")).toHaveTextContent("2 need you");
    expect(screen.getByTestId("fresh-pill")).toHaveAttribute("data-tone", "warn");
  });
  it("is calm when nothing needs you and data is fresh", () => {
    render(<OwnPills head={{ needs: 0, fresh: { text: "Sizes as of this morning · checks live" } }} />);
    expect(screen.getByTestId("own-needs")).toHaveTextContent("Nothing needs you");
    expect(screen.getByTestId("fresh-pill")).toHaveAttribute("data-tone", "ok");
  });
});

describe("the page's own needs pill beside something amber", () => {
  it.each([
    ["one check", 1, undefined, "1 needs a look"], ["two checks", 2, undefined, "2 need a look"],
    ["the check pill only", 0, { text: "1 bucket off the recipe", tone: "attention" as const }, "Something needs a look"],
  ])("%s: amber, with the Health checks card's count", (_n, look, check, words) => {
    render(<OwnPills head={{ needs: 0, check }} look={look} />);
    expect(screen.getByTestId("own-needs")).toHaveTextContent(words);
    expect(screen.getByTestId("own-needs")).toHaveAttribute("data-tone", "warn");
  });
  it("a question that waits comes first", () => {
    render(<OwnPills head={{ needs: 1 }} look={3} />);
    expect(screen.getByTestId("own-needs")).toHaveTextContent("1 needs you");
  });
});

it("shows a directional change and the separate price, and passes the form to the action flow", () => {
  const run = vi.fn();
  const action = { key: "enable", label: "Enable", form: "/v1/forms/metrics" };
  render(<Board plugin="demo" onOpen={vi.fn()} run={run} rows={[{ panels: [
    { kind: "stat", key: "bill", label: "Bill", value: "$12", meter: { value: 12, of: 24 },
      change: { direction: "down", label: "$3 this week" } },
    { kind: "trend", key: "metrics", title: "Metrics", items: [{ title: "Reads", series: [1, 3] }],
      paid: { price: "$2 monthly", line: "Per item", button: { label: "Enable", action } } },
  ] }]} />);
  expect(screen.getByRole("meter")).toHaveAttribute("aria-valuenow", "50");
  expect(screen.getByText("↓").parentElement).toHaveTextContent("Down $3 this week");
  expect(screen.getByTestId("paid-callout")).toHaveTextContent("$2 monthly · Per item");
  fireEvent.click(screen.getByRole("button", { name: "Enable" }));
  expect(run).toHaveBeenCalledWith(action);
});
