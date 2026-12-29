import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Time } from "@/components/ui/time";
import { ago, clock, day, localStamp, stampTitle, toMs, utc, when, zoneName } from "@/lib/format";

// One way to write a time. Moments are made from local parts, so these pass in any zone;
// web/e2e/tests/time-zones.spec.ts reads the pages in real ones.

const T = new Date(2026, 11, 17, 9, 5, 7).getTime();
const H = 3600e3, D = 24 * H;

describe("times", () => {
  it("reads ISO times only, and one with no zone as UTC", () => {
    const z = Date.UTC(2026, 11, 17, 9, 5);
    for (const v of ["2026-12-17T09:05:00Z", "2026-12-17T09:05", "2026-12-17 09:05:00", "2026-12-17T09:05:00.000000+00:00", "2026-12-17T14:35+0530", "2026-12-17T04:05:00-05", z]) {
      expect(toMs(v), String(v)).toBe(z);
    }
    for (const v of ["17:46", "Dec 16", "soon", "2026-13-40T00:00:00Z", "", null, undefined, NaN, Infinity, 9e15, {}]) expect(toMs(v), String(v)).toBeNull();
  });

  it("writes one format, with the year only when it is not plain", () => {
    expect([clock(T), clock(T, true), day(T, T), when(T, T)]).toEqual(["09:05", "09:05:07", "Dec 17", "Dec 17 09:05"]);
    expect(when(T, T + 200 * D)).toBe("Dec 17 2026 09:05");
    expect(when(T, T + 30 * D)).toBe("Dec 17 09:05");            // January: still only one Dec 17 it can be
    expect(utc(Date.UTC(2026, 11, 17, 9, 5, 7))).toBe("Dec 17 2026 09:05 UTC");
    expect(utc(Date.UTC(2026, 11, 17, 9, 5, 7), true)).toBe("Dec 17 2026 09:05:07 UTC");
    expect([when("2026-12-15", T), day("2026-12-15", T), when("at dusk"), when(null)]).toEqual(["Dec 15", "Dec 15", "at dusk", ""]);
  });

  it("says how long ago, or how soon, in one way", () => {
    expect([ago(T, T + 20e3), ago(T, T + 90e3), ago(T, T + 2 * H), ago(T, T + 3 * D), ago(T, T - 2 * H), ago(T, T + 61 * D), ago("soon")])
      .toEqual(["just now", "1m ago", "2h ago", "3d ago", "in 2h", "Dec 17", ""]);
  });
});

describe("Time", () => {
  afterEach(() => { vi.useRealTimers(); });

  it("carries the viewer's zone and UTC on hover; a plain date and words do not", () => {
    render(<><Time at="2026-12-17T09:05:00Z" look="clock" /><Time at="2026-12-15" /><Time at="at dusk" /><Time at={null} /></>);
    const times = document.querySelectorAll("time");
    const t = Date.parse("2026-12-17T09:05:00Z");
    expect(times).toHaveLength(2);
    expect(times[0]).toHaveAttribute("title", stampTitle(t));
    expect(times[0].getAttribute("title")).toMatch(/[A-Z][a-z]{2} \d+ \d{4} \d\d:\d\d UTC$/);
    expect(times[0].getAttribute("title")).toContain(zoneName(t));
    expect(times[0]).toHaveAttribute("datetime", "2026-12-17T09:05:00.000Z");
    expect(times[1]).not.toHaveAttribute("title");
    expect(screen.getByText("at dusk").tagName).toBe("SPAN");
  });

  it("writes the person's zone name beside their own time", () => {
    expect(localStamp(T, true)).toBe(`Dec 17 2026 09:05:07 ${zoneName(T)}`);
    expect(zoneName(T)).not.toBe("");
    expect(stampTitle(T, true)).toBe(zoneName(T) === "UTC" ? utc(T, true) : `${localStamp(T, true)} (your time) · ${utc(T, true)}`);
    expect(stampTitle(T)).toContain(utc(T));
  });

  it("keeps a relative time up to date while it is shown", () => {
    vi.useFakeTimers({ now: T });
    render(<Time at={T} look="ago" />);
    expect(screen.getByText("just now")).toHaveAttribute("title", stampTitle(T));
    act(() => { vi.advanceTimersByTime(5 * 60e3); });
    expect(screen.getByText("5m ago")).toBeInTheDocument();
  });
});
