import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FILLS, NoData } from "@/components/blocks/no-data";

// What an empty card says: why, then what to do next.

describe("NoData", () => {
  it("says the console's reason and what happens next", () => {
    render(<NoData why="No kilns yet." />);
    expect(screen.getByText("No kilns yet.")).toBeInTheDocument();
    expect(screen.getByText(FILLS)).toBeInTheDocument();
  });

  it("a tool's one sentence takes the reason's place and keeps the next step", () => {
    render(<NoData said="No pots fired." why="Nothing yet." next="Fire one." />);
    expect(screen.getByText("No pots fired.")).toBeInTheDocument();
    expect(screen.queryByText("Nothing yet.")).toBeNull();
    expect(screen.getByText("Fire one.")).toBeInTheDocument();
  });

  it("a tool that says what to do itself is not talked over; blank words count as none", () => {
    const { rerender } = render(<NoData said="No pots fired. Press Fire to start." why="Nothing yet." next="Wait." />);
    expect(screen.queryByText("Wait.")).toBeNull();
    rerender(<NoData said="  " why="Nothing yet." next="Wait." />);
    expect(screen.getByText("Nothing yet.")).toBeInTheDocument();
    expect(screen.getByText("Wait.")).toBeInTheDocument();
  });
});
