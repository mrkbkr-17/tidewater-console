import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { Options } from "./parts";
import { usePress } from "./state";

// What the sign-in pages count on in the parts they share with others.

it("runs one press at a time, and says what went wrong with it until the next one", async () => {
  const { result } = renderHook(() => usePress());
  let fail = (_: Error) => {};
  const first = vi.fn(() => new Promise<void>((_, no) => { fail = no; })), second = vi.fn(async () => {});
  let going: Promise<unknown>;
  act(() => { going = result.current.press(first); void result.current.press(second); });
  expect(result.current.busy).toBe(true);
  expect(second).not.toHaveBeenCalled();
  await act(async () => { fail(new Error("Refused.")); await going; });
  expect(result.current.busy).toBe(false);
  expect(result.current.problem).toEqual(new Error("Refused."));
  await act(async () => { await result.current.press(second); });
  expect(second).toHaveBeenCalledTimes(1);
  expect(result.current.problem).toBeNull();
});

it("names each choice by its title, describes it by its line, and says when none was picked", () => {
  const pick = vi.fn();
  const options = [{ value: "a", title: "Password", body: "One for the admin." }, { value: "b c", title: "AWS", body: "Each person their own." }];
  const { rerender } = render(<Options name="way" label="How" value="a" onPick={pick} options={options} />);
  const aws = screen.getByRole("radio", { name: "AWS" });
  expect(screen.getByRole("radio", { name: "Password" })).toBeChecked();
  expect(aws).toHaveAccessibleDescription("Each person their own.");
  fireEvent.click(aws);
  expect(pick).toHaveBeenCalledWith("b c");
  expect(screen.getByRole("radiogroup", { name: "How" })).not.toHaveAttribute("aria-invalid");
  rerender(<><Options name="way" label="How" value="" onPick={pick} options={options} bad describedBy="why" /><p id="why">Pick one.</p></>);
  expect(screen.getByRole("radiogroup", { name: "How" })).toHaveAttribute("aria-invalid", "true");
  expect(screen.getByRole("radiogroup", { name: "How" })).toHaveAccessibleDescription("Pick one.");
  expect(screen.queryByRole("radio", { checked: true })).toBeNull();
});
