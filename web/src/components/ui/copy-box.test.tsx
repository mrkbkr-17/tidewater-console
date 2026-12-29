import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CopyBox } from "./copy-box";

const EXACT = "  lamps  switch hall\t--on \\\n    --say 'it’s “on”' && echo <b>$HOME</b>\n";

/** The browser's clipboard: one that takes text, one that refuses, or none at all (a plain http address). */
function clipboard(writeText?: (t: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { value: writeText && { writeText }, configurable: true });
}
/** The older copy: hands out a copy event as a browser does, and keeps what was put in it. */
function olderCopy(allowed: boolean) {
  const got: string[] = [];
  document.execCommand = vi.fn(() => {
    if (!allowed) return false;
    const e = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { setData: (_: string, t: string) => got.push(t) } });
    document.body.dispatchEvent(e);
    return true;
  });
  return got;
}
const press = async () => { await act(async () => { fireEvent.click(screen.getByRole("button")); }); };

beforeEach(() => { vi.useFakeTimers(); olderCopy(false); });
afterEach(() => {
  vi.useRealTimers();
  clipboard();
  delete (document as { execCommand?: unknown }).execCommand;
});

describe("a copy box", () => {
  it("copies the exact text, shows it exactly, and says Copied for a moment, aloud too", async () => {
    const write = vi.fn(async () => {});
    clipboard(write);
    render(<CopyBox text={EXACT} label="Commands" />);
    expect(screen.getByTestId("copy-box").querySelector("pre code")!.textContent).toBe(EXACT);
    await press();
    expect(write).toHaveBeenCalledWith(EXACT);
    expect(document.execCommand).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Copy Commands" })).toHaveTextContent("Copied");
    expect(screen.getByRole("status")).toHaveTextContent("Copied Commands.");
    act(() => { vi.advanceTimersByTime(2500); });
    expect(screen.getByRole("button")).toHaveTextContent(/^Copy$/);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("keeps two spaces in a one-line text, and a command of several lines on its lines", () => {
    const { rerender } = render(<CopyBox text="a  b" />);
    expect(screen.getByText(/a\s+b/)).toHaveClass("whitespace-pre");
    rerender(<CopyBox text={"a\nb"} />);
    expect(screen.getByTestId("copy-box").querySelector("pre")!.textContent).toBe("a\nb");
  });

  for (const [why, set] of [
    ["there is no clipboard", () => clipboard()],
    ["the clipboard is refused", () => clipboard(() => Promise.reject(new DOMException("no", "NotAllowedError")))],
  ] as const) {
    it(`copies the exact text the older way when ${why}`, async () => {
      set();
      const got = olderCopy(true);
      render(<CopyBox text={EXACT} />);
      await press();
      expect(got).toEqual([EXACT]);
      expect(screen.getByRole("button")).toHaveTextContent("Copied");
      expect(screen.getByRole("status")).toHaveTextContent("Copied.");
    });

    it(`selects the text and says what to press when ${why} and the older way is off too`, async () => {
      set();
      render(<CopyBox text={EXACT} />);
      await press();
      expect(screen.getByRole("button")).toHaveTextContent(/^Copy$/);
      expect(screen.getByRole("status")).toHaveTextContent(/The text is selected: press Ctrl\+C/);
      expect(window.getSelection()!.toString()).toBe(EXACT);
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(screen.getByRole("status")).toHaveTextContent(/selected/);
      olderCopy(true);
      await press();
      expect(screen.getByRole("button")).toHaveTextContent("Copied");
      expect(screen.queryByText(/selected/)).toBeNull();
    });
  }

  it("never says Copied when the browser claims a copy but took no text, or throws", async () => {
    clipboard();
    render(<CopyBox text="a" />);
    document.execCommand = () => true;
    await press();
    expect(screen.getByRole("button")).toHaveTextContent(/^Copy$/);
    document.execCommand = () => { throw new Error("no"); };
    await press();
    expect(screen.getByRole("button")).toHaveTextContent(/^Copy$/);
  });

  it("a second press keeps Copied up for its full time", async () => {
    clipboard(async () => {});
    render(<CopyBox text="a" />);
    await press();
    act(() => { vi.advanceTimersByTime(1500); });
    await press();
    act(() => { vi.advanceTimersByTime(1500); });
    expect(screen.getByRole("button")).toHaveTextContent("Copied");
  });

  it("another text in the same box is not called copied, even when the old copy ends late", async () => {
    let end = () => {};
    clipboard(() => new Promise<void>((done) => { end = done; }));
    const { rerender } = render(<CopyBox text="old" />);
    await press();
    await act(async () => { end(); });
    expect(screen.getByRole("button")).toHaveTextContent("Copied");
    rerender(<CopyBox text="new" />);
    expect(screen.getByRole("button")).toHaveTextContent(/^Copy$/);
    await press();
    rerender(<CopyBox text="newer" />);
    await act(async () => { end(); });
    expect(screen.getByRole("button")).toHaveTextContent(/^Copy$/);
  });
});
