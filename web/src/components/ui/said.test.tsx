import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BigNumber, Said, Whole } from "./said";

// Numbers and words never break in the middle; in a browser: web/e2e/tool/whole-words.spec.ts.
describe("dates and ranges in a sentence", () => {
  it("stay in one piece, and the words are as sent", () => {
    const text = "Stopped since 2026-11-13; quiet 22-02 and 3–5.";
    const { container } = render(<p><Said text={text} /></p>);
    expect(container.textContent).toBe(text);
    expect([...container.querySelectorAll(".whitespace-nowrap")].map((e) => e.textContent)).toEqual(["2026-11-13", "22-02", "3–5"]);
  });
  it("a name with figures is left as it is, so a long one can still wrap", () => {
    const { container } = render(<p><Whole text="rs:sample-market-2026-12-24-05-00-00 in us-east-1, i-0000-11" /></p>);
    expect(container.querySelector("span")).toBeNull();
  });
});

describe("a card's big number", () => {
  it("knows how many letters it has, for the size its box has room for", () => {
    render(<BigNumber value="$19.33" />);
    expect(screen.getByText("$19.33")).toHaveClass("whole-num");
    expect(screen.getByText("$19.33").style.getPropertyValue("--letters")).toBe("6");
  });
  it.each([["words", "Not known yet"], ["a word no size would fit", "x".repeat(21)], ["a small number", 76]])("%s: drawn as before", (_, value) => {
    const { container } = render(<p><BigNumber value={value} /></p>);
    expect(container.querySelector("span")).toBeNull();
    expect(container.textContent).toBe(String(value));
  });
});
