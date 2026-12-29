import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Button } from "@/components/ui/button";
import { StatusPill } from "@/components/ui/status-pill";
import { wrapsWhenLong } from "./utils";

const LONG = "northern_canal_water_board_archive_of_readings_2026";

describe("a tool's long words", () => {
  it("wrap from 29 letters on, counted over all the words of one box", () => {
    expect(wrapsWhenLong("a".repeat(28))).toBe("");
    expect(wrapsWhenLong("a".repeat(29))).toContain("whitespace-normal");
    expect(wrapsWhenLong("Show ", 100, " more of ", 1234567890123)).toContain("whitespace-normal");
    expect(wrapsWhenLong(undefined, null, <b key="b">{LONG}</b>)).toBe("");
  });

  it("wrap inside a button; a short name keeps its one line and height", () => {
    render(<><Button>{LONG}</Button><Button>Plan it</Button></>);
    const long = screen.getByRole("button", { name: LONG }).className.split(" "), short = screen.getByRole("button", { name: "Plan it" }).className.split(" ");
    expect(long).toEqual(expect.arrayContaining(["whitespace-normal", "max-w-full", "h-auto"]));
    expect(long).not.toContain("whitespace-nowrap");
    expect(long).not.toContain("h-[34px]");
    expect(short).toEqual(expect.arrayContaining(["whitespace-nowrap", "h-[34px]"]));
  });

  it("wrap inside a status pill; a short one stays fully round", () => {
    render(<><StatusPill tone="ok">{LONG}</StatusPill><StatusPill tone="ok">Fine</StatusPill></>);
    expect(screen.getByText(LONG).className).toContain("whitespace-normal");
    expect(screen.getByText(LONG).className).not.toContain("rounded-full");
    expect(screen.getByText("Fine").className).toContain("rounded-full");
    expect(screen.getByText("Fine").className).toContain("[overflow-wrap:normal]");
  });
});
