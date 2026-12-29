import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { Problem } from "./page-head";

// A problem box says one plain sentence; the technical part (an HTTP code, a tool's own words) is folded under
// Details, outside the alert, so the alert never reads out a traceback.
describe("problem box", () => {
  it("folds an API error's details away from the alert", () => {
    render(<Problem error={new ApiError(502, "Pumps: something went wrong on its side; try again in a minute", {}, "HTTP 500: Traceback")} />);
    expect(screen.getByRole("alert")).toHaveTextContent(/^Pumps: something went wrong on its side; try again in a minute$/);
    expect(screen.getByText("Details")).toBeInTheDocument();
    expect(screen.getByTestId("problem-details")).toHaveTextContent("HTTP 500: Traceback");
    expect(screen.getByTestId("problem-details").closest("details")).not.toHaveAttribute("open");
  });

  it("takes details given beside a plain error, and shows no Details without any", () => {
    const { rerender } = render(<Problem error={new Error("Refused.")} tone="warn" details="HTTP 403" />);
    expect(screen.getByTestId("problem-details")).toHaveTextContent("HTTP 403");
    rerender(<Problem error={new Error("Refused.")} />);
    expect(screen.queryByText("Details")).toBeNull();
    expect(screen.getByRole("alert")).toHaveAttribute("data-tone", "crit");
  });
});
