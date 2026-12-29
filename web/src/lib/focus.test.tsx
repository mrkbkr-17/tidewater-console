import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { arrowKeys, giveBack, lastOutside, onceLeft, watchFocus } from "./focus";

// Focus that the browser would drop is put back.

let stop = () => {};
beforeEach(() => { window.history.replaceState(null, "", "/app/"); stop = watchFocus(); });
afterEach(() => stop());

const page = (inner: React.ReactNode) => <main id="content" tabIndex={-1}>{inner}</main>;
const drop = () => act(() => (document.activeElement as HTMLElement).blur());

describe("watchFocus", () => {
  it("gives focus back to a button that was off while it worked", async () => {
    const { rerender } = render(page(<button>Save</button>));
    const save = screen.getByRole("button");
    save.focus();
    rerender(page(<button disabled>Save</button>));
    drop();
    rerender(page(<button>Save</button>));
    await waitFor(() => expect(save).toHaveFocus());
  });

  it("starts at the new page when a followed link went with its page", async () => {
    const { rerender } = render(page(<a href="/app/x">Open</a>));
    screen.getByRole("link").focus();
    window.history.pushState(null, "", "/app/x");
    rerender(page(<p>New page</p>));
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
  });

  it("leaves focus alone when a control goes from a page that stays, and after a press on the page", async () => {
    const { rerender } = render(page(<><button key="a">Remove</button><button key="b">Keep</button></>));
    screen.getByRole("button", { name: "Remove" }).focus();
    rerender(page(<button key="b">Keep</button>));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.body).toHaveFocus();

    const keep = screen.getByRole("button", { name: "Keep" });
    keep.focus();
    fireEvent.pointerDown(document.body);
    keep.blur();
    rerender(page(<><button key="b">Keep</button><p>More</p></>));
    await new Promise((r) => setTimeout(r, 20));
    expect(document.body).toHaveFocus();
    expect(lastOutside()).toBeNull();
  });

  // The browser runs the watcher between the old control's blur and the new one's focus; here that moment is made by hand.
  it.each([["to the next control", true], ["out of the page by Tab", false]])("lets the keyboard go %s when a list shuts as its box is left", async (_, on) => {
    render(page(<><input aria-label="Room" /><ul><li>Attic</li></ul><button>Next</button></>));
    const box = screen.getByRole("textbox");
    box.focus();
    if (!on) fireEvent.keyDown(box, { key: "Tab" });
    fireEvent.focusOut(box, { relatedTarget: on ? screen.getByRole("button") : null });
    box.blur();
    screen.getByRole("list").remove();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.body).toHaveFocus();
  });
});

describe("onceLeft", () => {
  it("runs when the next control has the keyboard, or none took it, once; not while the control still has it", async () => {
    const at: string[] = [];
    render(page(<><input aria-label="Room" onBlur={onceLeft(() => at.push(document.activeElement!.tagName))} /><button>Send</button></>));
    const box = screen.getByRole("textbox"), later = () => new Promise((r) => setTimeout(r, 20));
    box.focus();
    screen.getByRole("button").focus();
    expect(at).toEqual(["BUTTON"]);   // at once: a press on Send finds the box's words
    await later();
    expect(at).toEqual(["BUTTON"]);
    box.focus();
    fireEvent.blur(box);              // another window
    await later();
    expect(at).toEqual(["BUTTON"]);
    fireEvent.pointerDown(document.body);
    box.blur();
    await later();
    expect(at).toEqual(["BUTTON", "BODY"]);
  });
});

describe("a tall box to type in", () => {
  const seen = vi.fn();
  beforeEach(() => { seen.mockClear(); Element.prototype.scrollIntoView = seen; });
  afterEach(() => { delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView; });

  it("is brought into sight whole when the keyboard reaches it, not under a mouse's press", () => {
    render(page(<><textarea aria-label="Message" /><input aria-label="Name" /></>));
    const box = screen.getByRole("textbox", { name: "Message" });
    fireEvent.pointerDown(box);
    box.focus();
    expect(seen).not.toHaveBeenCalled();
    fireEvent.pointerUp(box);
    box.blur();
    screen.getByRole("textbox", { name: "Name" }).focus();
    expect(seen).not.toHaveBeenCalled();   // one line: the browser does it
    box.focus();
    expect(seen).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
  });
});

describe("after Tab", () => {
  // The browser's own doing in Chromium; Firefox and Safari's engine need the help.
  const tab = async (el: HTMLElement) => { fireEvent.keyDown(el, { key: "Tab" }); await new Promise((r) => setTimeout(r, 5)); };

  it("brings the whole control into sight, and asks for the mark only where the browser shows none", async () => {
    render(page(<><button>Save</button><button>Undo</button></>));
    const [save, undo] = screen.getAllByRole("button");
    for (const b of [save, undo]) b.scrollIntoView = vi.fn();
    const shown = (b: HTMLElement, yes: boolean) => { const real = b.matches.bind(b); b.matches = ((s: string) => (s === ":focus-visible" ? yes : real(s))) as typeof b.matches; };
    shown(save, false);
    shown(undo, true);
    save.focus();
    const asked = vi.spyOn(save, "focus");
    await tab(save);
    expect(asked).toHaveBeenCalledWith({ preventScroll: true, focusVisible: true });
    expect(save).toHaveFocus();
    expect(save.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });

    undo.focus();
    const again = vi.spyOn(undo, "focus");
    await tab(undo);
    expect(again).not.toHaveBeenCalled();
    expect(undo.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  it("brings the label of a hidden box to tick into sight, and does nothing when the keyboard is nowhere or another key was pressed", async () => {
    render(page(<label><input type="checkbox" className="sr-only" />Night mode</label>));
    const box = screen.getByRole("checkbox"), label = box.closest("label")!;
    box.scrollIntoView = vi.fn();
    label.scrollIntoView = vi.fn();
    box.focus();
    fireEvent.keyDown(box, { key: "a" });
    await new Promise((r) => setTimeout(r, 5));
    expect(label.scrollIntoView).not.toHaveBeenCalled();
    await tab(box);
    expect(label.scrollIntoView).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
    expect(box.scrollIntoView).not.toHaveBeenCalled();
    box.blur();
    await tab(document.body);
    expect(label.scrollIntoView).toHaveBeenCalledTimes(1);
  });
});

describe("giveBack", () => {
  it("takes the first control still there, else the page", () => {
    render(page(<><button>Row</button><button disabled>Off</button></>));
    const gone = document.createElement("button");
    const off = screen.getByRole("button", { name: "Off" });
    giveBack([gone, off, screen.getByRole("button", { name: "Row" })]);
    expect(screen.getByRole("button", { name: "Row" })).toHaveFocus();
    giveBack([gone, null]);
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("never takes focus out of a card that is open, and puts it at the card's start when the old place is gone", () => {
    render(<>{page(<button>Row</button>)}<div role="dialog" tabIndex={-1}><button disabled>Off</button><button>First</button><button>Inside</button></div></>);
    screen.getByRole("button", { name: "Inside" }).focus();
    giveBack([screen.getByRole("button", { name: "Row" })]);
    expect(screen.getByRole("button", { name: "Inside" })).toHaveFocus();
    // Focus already inside the card that stays is left where it is.
    giveBack([document.createElement("button"), screen.getByRole("button", { name: "Row" })]);
    expect(screen.getByRole("button", { name: "Inside" })).toHaveFocus();
    // With nothing focused in the card, it starts at the first control that can take focus.
    screen.getByRole("button", { name: "Inside" }).blur();
    giveBack([document.createElement("button"), screen.getByRole("button", { name: "Row" })]);
    expect(screen.getByRole("button", { name: "First" })).toHaveFocus();
  });

  it("puts focus on the card itself when an open card has no control that can take it", () => {
    render(<>{page(<button>Row</button>)}<div role="dialog" tabIndex={-1} aria-label="Waiting">Waiting</div></>);
    giveBack([document.createElement("button")]);
    expect(screen.getByRole("dialog", { name: "Waiting" })).toHaveFocus();
  });
});

describe("arrowKeys", () => {
  it("moves between the options, round the ends, and leaves other keys alone", () => {
    render(<div role="radiogroup" onKeyDown={arrowKeys("radio")}>
      {["One", "Two", "Three"].map((n) => <button key={n} role="radio" aria-checked={false}>{n}</button>)}<input aria-label="Other" />
    </div>);
    const press = (key: string) => fireEvent.keyDown(document.activeElement!, { key });
    const on = (name: string) => expect(screen.getByRole("radio", { name })).toHaveFocus();
    screen.getByRole("radio", { name: "One" }).focus();
    press("ArrowLeft"); on("Three");
    press("ArrowRight"); on("One");
    press("ArrowDown"); on("Two");
    press("ArrowUp"); on("One");
    press("End"); on("Three");
    press("Home"); on("One");
    expect(press("a")).toBe(true); on("One");
    screen.getByLabelText("Other").focus();
    expect(press("ArrowLeft")).toBe(true);
  });

  it("goes the other way on a right-to-left page, where the next option is on the left", () => {
    document.documentElement.dir = "rtl";
    render(<div role="radiogroup" onKeyDown={arrowKeys("radio")}>
      {["One", "Two", "Three"].map((n) => <button key={n} role="radio" aria-checked={false}>{n}</button>)}
    </div>);
    screen.getByRole("radio", { name: "One" }).focus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(screen.getByRole("radio", { name: "Two" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(screen.getByRole("radio", { name: "One" })).toHaveFocus();
    document.documentElement.removeAttribute("dir");
  });
});
