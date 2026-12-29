import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import { PasteLimit } from "@/shell/PasteLimit";
import { ToastProvider } from "@/shell/toast";
import { cutAt, PASTE_MAX } from "./limits";
import { cutTo, isName, leftOut, NOTHING_TO_PASTE, ONE_LINE, tidyPaste } from "./paste";

// Pasted text with odd ends, line breaks, tabs and unseen characters. In a real browser:
// e2e/tests/paste-edges.spec.ts.

const FAMILY = "\u{1F469}\u{200D}\u{1F467}", ENGLAND = "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}";
const PERSIAN = "\u{645}\u{6CC}\u{200C}\u{62E}";

describe("a one-line box", () => {
  it.each([
    ["  hall-lamp \r\n", "hall-lamp", null],
    ["\u{A0}hall\u{A0}lamp\u{3000}", "hall lamp", null],
    ["hall\r\n  lamp\tone", "hall lamp one", ONE_LINE],
    ["hall\u{2028}lamp", "hall lamp", ONE_LINE],
    ["\u{FEFF}hall\u{200B}-lamp", "hall-lamp", leftOut(2)],
    ["\u{202E}hall\u{202C}\x07\nlamp", "hall lamp", ONE_LINE + " " + leftOut(3)],
    ["so\u{AD}fa", "sofa", leftOut(1)],
    ["hall\u{200D}", "hall", leftOut(1)],
    ["half" + String.fromCharCode(0xd83d), "half", leftOut(1)],
    [" \t\n", "", NOTHING_TO_PASTE],
    ["\u{200B}\u{FEFF}", "", NOTHING_TO_PASTE],
    ["", "", null],
  ])("%j becomes %j", (raw, text, say) => { expect(tidyPaste(raw, "line")).toEqual({ text, say }); });

  it.each([FAMILY, ENGLAND, PERSIAN, "\u{4F60}\u{597D}", "a  b", "\u{2764}\u{FE0F}", "1\u{2013}2"])("%s is left as it is", (raw) => {
    expect(tidyPaste(raw, "line")).toEqual({ text: raw, say: null });
  });

  it("keeps the spaces that part it from the words around it", () => {
    expect(tidyPaste(" big ", "line", "the", "lamp").text).toBe(" big ");
    expect(tidyPaste(" big ", "line", "the ", " lamp").text).toBe("big");
    expect(tidyPaste("\n", "line", "the", "").text).toBe(" ");
  });
});

it("free text keeps its lines and tabs; a list takes a sheet's row as one item per line", () => {
  expect(tidyPaste("a\r\n\tb\u{200B}\u{A0}c", "text")).toEqual({ text: "a\n\tb c", say: leftOut(1) });
  expect(tidyPaste("dev \t test\r\nprod", "lines")).toEqual({ text: "dev\ntest\nprod", say: null });
  expect(tidyPaste("\n", "text")).toEqual({ text: "\n", say: null });
  expect(tidyPaste("\u{200B}", "text")).toEqual({ text: "", say: NOTHING_TO_PASTE });
});

it("a name to confirm is matched letter for letter, or as a paste of it lands", () => {
  expect(isName("hall", "hall")).toBe(true);
  expect(isName("hall ", "hall")).toBe(false);
  expect(isName("Hall", "hall")).toBe(false);
  expect(isName("hall lamp", "hall\u{A0}lamp")).toBe(true);
  expect(isName("caf\u{E9}", "cafe\u{301}")).toBe(true);
  expect(isName("", "\u{200B}")).toBe(false);
});

it("a cut never leaves half a letter", () => {
  expect(cutTo("ab\u{1F4A1}", 3)).toBe("ab");
  expect(cutTo("abc", -1)).toBe("");
});

describe("on the page", () => {
  function Page() {
    const [name, setName] = useState("");
    return <ToastProvider><PasteLimit /><input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} /><p data-testid="kept">{name}</p>
      <input aria-label="Short" maxLength={6} /><input aria-label="Find" type="search" /><input aria-label="Day" type="date" />
      <input aria-label="Fixed" readOnly /><textarea aria-label="Items" data-paste="lines" /><textarea aria-label="Words" /></ToastProvider>;
  }
  const paste = (label: string, text: string) => fireEvent.paste(screen.getByLabelText(label), { clipboardData: { getData: () => text } });
  const drop = (label: string, value: string) => fireEvent.input(screen.getByLabelText(label), { target: { value }, inputType: "insertFromDrop" });

  it("puts the tidied words in the box, where the page hears of them, and says what it changed", () => {
    render(<Page />);
    expect(paste("Name", " hall\nlamp ")).toBe(false); // false: the browser does not paste it as well
    expect(screen.getByTestId("kept")).toHaveTextContent("hall lamp");
    expect(screen.getByTestId("toast")).toHaveTextContent(ONE_LINE);
    paste("Items", "dev\ttest");
    expect(screen.getByLabelText("Items")).toHaveValue("dev\ntest");
    paste("Words", "a\u{A0}b\n\tc");
    expect(screen.getByLabelText("Words")).toHaveValue("a b\n\tc");
  });

  it("leaves plain words, other kinds of box and fixed ones to the browser", () => {
    render(<Page />);
    expect(paste("Name", "hall lamp")).toBe(true);
    expect(paste("Day", " 2026-12-21 ")).toBe(true);
    expect(paste("Fixed", " x ")).toBe(true);
    expect(screen.queryByTestId("toast")).toBeNull();
  });

  it("nothing to paste changes nothing and says so", () => {
    render(<Page />);
    expect(paste("Find", "\u{200B} ")).toBe(false);
    expect(screen.getByLabelText("Find")).toHaveValue("");
    expect(screen.getByTestId("toast")).toHaveTextContent(NOTHING_TO_PASTE);
  });

  it("counts a box's limit after tidying", () => {
    render(<Page />);
    paste("Short", "  abcdef  ");
    expect(screen.getByLabelText("Short")).toHaveValue("abcdef");
    expect(screen.queryByTestId("toast")).toBeNull();
    paste("Short", " x ");
    expect(screen.getByLabelText("Short")).toHaveValue("abcdef");
    expect(screen.getByTestId("toast")).toHaveTextContent(cutAt(6));
  });

  it("joins an accent to its letter, but not in a search", () => {
    render(<Page />);
    paste("Name", "cafe\u{301}");
    expect(screen.getByLabelText("Name")).toHaveValue("caf\u{E9}");
    expect(paste("Find", "cafe\u{301}")).toBe(true);
  });

  it("tidies a drop too; a huge one is kept out", () => {
    render(<Page />);
    drop("Name", " hall\u{200B} lamp ");
    expect(screen.getByTestId("kept").textContent).toBe("hall lamp");
    expect(screen.getByTestId("toast")).toHaveTextContent(leftOut(1));
    drop("Items", "dev");
    expect(screen.getByLabelText("Items")).toHaveValue("dev");
    expect(fireEvent.drop(screen.getByLabelText("Name"), { dataTransfer: { getData: () => "x".repeat(PASTE_MAX + 1) } })).toBe(false);
  });
});
