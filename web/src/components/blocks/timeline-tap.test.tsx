import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { barAt, Timeline24 } from "./timeline";

// A tap on the 24-hour timeline: a finger is wider than most bars.
describe("barAt", () => {
  // A lane 300 px long: 0-150 px, a thin one at 150-153, a thin one at 240-243.
  const bars: [number, number][] = [[0, 50], [50, 51], [80, 81]];
  it("reads a thin bar from anywhere within reach, also beside a long one", () => {
    expect(barAt(bars, 151, 300)).toBe(1);
    expect(barAt(bars, 135, 300)).toBe(1);
    expect(barAt(bars, 255, 300)).toBe(2);
  });
  it("reads the long bar under the finger away from the thin one", () => expect(barAt(bars, 60, 300)).toBe(0));
  it("reads the nearest long bar just past its end", () => expect(barAt([[0, 50]], 165, 300)).toBe(0));
  it("reads nothing where no bar is near, or none is there", () => {
    expect(barAt(bars, 200, 300)).toBe(-1);
    expect(barAt([], 10, 300)).toBe(-1);
  });
});

describe("a lane", () => {
  afterEach(() => vi.unstubAllGlobals());
  const now = Date.parse("2026-12-21T12:00:00Z");
  const lanes = [{ key: "l", label: "Hall", spans: [{ from: "2026-12-21T00:00:00Z", to: "2026-12-21T00:10:00Z", what: "Nightly check" }] }];
  const tap = (coarse: boolean, detail = 1) => {
    vi.stubGlobal("matchMedia", () => ({ matches: coarse, addEventListener() {}, removeEventListener() {} }));
    render(<Timeline24 lanes={lanes} now={now} />);
    const lane = screen.getByLabelText("Hall: 1 busy spell");
    vi.spyOn(lane, "getBoundingClientRect").mockReturnValue({ left: 0, width: 300 } as DOMRect);
    fireEvent.click(lane, { clientX: 165, detail });
  };
  it("takes a finger's tap for the bar beside it", () => { tap(true); expect(screen.getByRole("status")).toHaveTextContent("Nightly check"); });
  it("is exact with a mouse", () => { tap(false); expect(screen.getByRole("status")).toBeEmptyDOMElement(); });
  it("leaves a key press to the bar itself", () => { tap(true, 0); expect(screen.getByRole("status")).toBeEmptyDOMElement(); });
});
