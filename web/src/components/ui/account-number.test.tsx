import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { AccountBox, AccountNumber, inFours, withNumbers } from "./account-number";

const N = "444455556666", READ = "AWS account 4 4 4 4 5 5 5 5 6 6 6 6";

test("twelve digits stand in fours, and anything else stays as it was typed", () => {
  expect(inFours(N)).toBe("4444 5555 6666");
  expect(inFours("4444-5555-6666")).toBe("4444 5555 6666");
  expect(inFours("44445")).toBe("4444 5");
  expect(inFours("my account")).toBe("my account");
});

test("the number is read digit by digit, stays on one line, and its gaps are not copied", () => {
  render(<AccountNumber number={N} />);
  const at = screen.getByRole("img", { name: READ });
  expect(at).toHaveTextContent("4444 5555 6666");
  expect(at).toHaveClass("whitespace-nowrap", "select-all", "font-semibold", "text-fg");
  const gaps = at.querySelectorAll(".select-none");
  expect([...gaps].map((g) => g.textContent)).toEqual([" ", " "]);
  gaps.forEach((g) => g.remove());
  expect(at.textContent).toBe(N);
});

test("in a link or a button it keeps the weight and color of that", () => {
  render(<button>Use <AccountNumber number={N} plain /> instead</button>);
  expect(screen.getByRole("img")).not.toHaveClass("font-semibold");
  expect(screen.getByRole("button")).toHaveAccessibleName(`Use ${READ} instead`);
});

test("numbers inside words are drawn by the same part; other digits are left alone", () => {
  render(<p>{withNumbers("Sign in to account 4444 5555 6666, not 14444 5555 6666.")}</p>);
  expect(screen.getAllByRole("img")).toHaveLength(1);
  expect(screen.getByText(/Sign in/)).toHaveTextContent("Sign in to account 4444 5555 6666, not 14444 5555 6666.");
});

test("called out: the label, the number or the words in its place, and a small line only when there is one", () => {
  const { rerender, container } = render(<AccountBox label="Use this AWS account" number={N} name="Production">A line.</AccountBox>);
  expect(screen.getByRole("img", { name: READ })).toHaveClass("text-[22px]");
  expect(container).toHaveTextContent("Use this AWS account4444 5555 6666ProductionA line.");
  rerender(<AccountBox label="Use this AWS account" words="Your main AWS account" />);
  expect(screen.queryByRole("img")).toBeNull();
  expect(container).toHaveTextContent("Use this AWS accountYour main AWS account");
});
