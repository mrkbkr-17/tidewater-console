import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ChartCard } from "./dashboard";
import { SummaryView } from "./plugin-kit";

// Contract section 4: a summary page may carry stat cards with a trend and a limit, time charts,
// health checks and recent activity. The console draws what the plug-in sends, nothing more.
const DOC = {
  kind: "summary" as const, title: "Overview", example: true,
  cards: [{ label: "Total size", value: 12.4, unit: "GB", series: [10, 11, 12.4], context: "+1.4 GB this week" },
    { label: "Encrypted", value: 11, of: 12, tone: "attention" as const }],
  charts: [{ key: "size", title: "Size", unit: "GB", window: "Daily, last 3 days",
    series: [{ label: "Standard", points: [["2026-12-12", 10], ["2026-12-13", 11], ["2026-12-14", 12.4]] as [string, number][] }],
    limit: { value: 20, label: "Budget" } },
  { key: "req", title: "Requests", kind: "bar" as const, series: [] }],
  checks: [{ label: "Public access", tone: "ok" as const, line: "Blocked on every bucket." },
    { label: "Encryption", tone: "broken" as const, line: "One bucket has no default encryption.", details: "demo-logs" }],
  activity: [{ at: "2026-12-14T10:00:00Z", what: "Bucket demo-logs created", tone: "ok" as const },
    { at: "2026-12-15T10:00:00Z", what: "Bucket demo-old deleted" }],
};

describe("summary dashboard", () => {
  it("draws stat cards, charts, checks worst first and activity newest first", () => {
    render(<SummaryView doc={DOC} />);
    expect(screen.getByText("Sample data")).toBeInTheDocument();
    expect(screen.getByText("of 12")).toBeInTheDocument();
    expect(screen.getByText("+1.4 GB this week")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Total size trend" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Size: Standard" })).toBeInTheDocument();
    expect(screen.getByText("Budget")).toBeInTheDocument();
    expect(screen.getByText("No readings yet.")).toBeInTheDocument();
    const checks = within(screen.getByRole("list", { name: "Health checks" })).getAllByRole("listitem");
    expect(checks[0]).toHaveTextContent("Encryption");
    expect(screen.getByText("1 needs a look")).toBeInTheDocument();
    const events = within(screen.getByRole("list", { name: "Recent activity" })).getAllByRole("listitem");
    expect(events[0]).toHaveTextContent("demo-old deleted");
  });

  it("orders a chart's times as moments when offsets and clock changes disagree with their words", () => {
    // On the day New York's clocks go back, 01:30 at -04:00 is 05:30 UTC and 01:15 at -05:00 is 06:15 UTC:
    // the later-sounding wall time comes first, and 2 is the latest reading.
    render(<ChartCard chart={{ key: "z", title: "Offsets", series: [{ label: "S", points: [["2026-11-01T01:30:00-04:00", 1], ["2026-11-01T01:15:00-05:00", 2]] }] }} />);
    expect(screen.getAllByText("2").length).toBeGreaterThan(0);
    expect(screen.queryByText("1")).not.toBeInTheDocument();
  });
});
