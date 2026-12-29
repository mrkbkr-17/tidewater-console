import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PasteLimit } from "@/shell/PasteLimit";
import { ToastProvider } from "@/shell/toast";
import { getJson, postJson, signInAgain } from "./api";
import { cutAt, landing, LONG_ADDRESS, MAX_ADDRESS, MAX_SEND, PASTE_MAX, TOO_MUCH, TOO_MUCH_TO_PASTE, tooMuch } from "./limits";

// Very large pastes, bodies and addresses. In a real browser: e2e/tests/huge-input.spec.ts.

afterEach(() => { vi.unstubAllGlobals(); window.history.pushState({}, "", "/app/"); });

describe("what is sent", () => {
  it("counts bytes, not letters", () => {
    expect(tooMuch("x".repeat(MAX_SEND))).toBe(false);
    expect(tooMuch("x".repeat(MAX_SEND + 1))).toBe(true);
    expect(tooMuch("é".repeat(MAX_SEND / 2 + 1))).toBe(true);
  });

  it("a change over 1 MB and a read with a long address are refused in words without asking the server", async () => {
    const fetch = vi.fn(() => Promise.resolve(new Response("{}")));
    vi.stubGlobal("fetch", fetch);
    await expect(postJson("/api/v1/x", { note: "x".repeat(MAX_SEND) })).rejects.toMatchObject({ status: 413, message: TOO_MUCH });
    await expect(getJson("/api/v1/x?q=" + "x".repeat(MAX_ADDRESS))).rejects.toMatchObject({ status: 414, message: LONG_ADDRESS });
    expect(fetch).not.toHaveBeenCalled();
    await postJson("/api/v1/x", { note: "x" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("signing in again leaves a very long search behind", () => {
    window.history.pushState({}, "", "/app/p/lamps/lamps?q=hall");
    expect(signInAgain()).toBe("/signin/start?next=" + encodeURIComponent("/app/p/lamps/lamps?q=hall"));
    window.history.pushState({}, "", "/app/p/lamps/lamps?q=" + "x".repeat(MAX_ADDRESS));
    expect(signInAgain()).toBe("/signin/start?next=" + encodeURIComponent("/app/p/lamps/lamps"));
    window.history.pushState({}, "", "/app/" + "x".repeat(MAX_ADDRESS));
    expect(signInAgain()).toBe("/signin/start?next=" + encodeURIComponent("/app/"));
  });
});

describe("what is pasted", () => {
  const box = (value: string, maxLength: number, from = value.length, to = from) => ({ value, maxLength, selectionStart: from, selectionEnd: to });

  it("says when a box with a limit leaves some out, counting what the paste replaces", () => {
    expect(landing(box("abc", 5), "de")).toBeNull();
    expect(landing(box("abc", 5), "def")).toEqual({ say: cutAt(5), stop: false });
    expect(landing(box("abc", 5, 0, 3), "defgh")).toBeNull();
  });

  function page() {
    render(<ToastProvider><PasteLimit /><input aria-label="Name" /><textarea aria-label="Words" maxLength={10} /><input aria-label="Fixed" readOnly /></ToastProvider>);
  }
  const paste = (label: string, text: string) => fireEvent.paste(screen.getByLabelText(label), { clipboardData: { getData: () => text } });

  it("keeps a huge paste out of any box and says so", () => {
    page();
    expect(paste("Name", "x".repeat(PASTE_MAX))).toBe(true);
    expect(screen.queryByTestId("toast")).toBeNull();
    expect(paste("Name", "x".repeat(PASTE_MAX + 1))).toBe(false); // false: the browser does not paste it
    expect(screen.getByTestId("toast")).toHaveTextContent(TOO_MUCH_TO_PASTE);
  });

  it("lets a box with a limit cut it, with a word about it; a fixed box is left alone", () => {
    page();
    paste("Fixed", "x".repeat(PASTE_MAX + 1));
    expect(screen.queryByTestId("toast")).toBeNull();
    expect(paste("Words", "x".repeat(11))).toBe(true);
    expect(screen.getByTestId("toast")).toHaveTextContent("Only 10 characters fit here, so the rest was left out.");
  });
});
