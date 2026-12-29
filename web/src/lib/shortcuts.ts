// The console's keyboard shortcuts, in one place: which keys they are, when
// they wait, and the words on the help card, so the list a person reads is the list that works.

type Press = Pick<KeyboardEvent, "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">;

/** A Mac (or an iPad with a keyboard), where ⌘ does what Ctrl does elsewhere. */
export function onMac() {
  const n = navigator as Navigator & { userAgentData?: { platform?: string } };
  return /mac|iphone|ipad/i.test(n.userAgentData?.platform || n.platform || "");
}

/** The name of the key held with another: ⌘ on a Mac, Ctrl elsewhere. */
export const held = () => (onMac() ? "⌘" : "Ctrl");

const NOT_TYPED_IN = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

/** Whether a key pressed here belongs to a field: a box to type in, a pick list (letters jump in it), editable text. */
export function isTyping(target: EventTarget | null | undefined) {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !NOT_TYPED_IN.has(target.type);
  return target.isContentEditable || !!target.closest("textarea, select, [role=textbox], [role=searchbox], [role=combobox]");
}

/** K with nothing else held but Ctrl or ⌘. On a keyboard with other letters (Greek, Russian) the key in K's place. */
const isK = (e: Press) => !e.altKey && !e.shiftKey
  && (e.key.toLowerCase() === "k" || (e.code === "KeyK" && !/^[a-z]$/i.test(e.key)));

/** This computer's own Ctrl K or ⌘ K. On a Mac, Ctrl K in a box deletes to the end of the line, and is left alone. */
export const isOwnSearchKey = (e: Press) => isK(e) && (onMac() ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey);

/** The shortcut a key press means anywhere in the console, or null: never from a field, a held key or a half-made letter. */
export function shortcutOf(e: KeyboardEvent): "search" | "help" | null {
  // The real place of the press, also inside a part that hides its insides.
  if (e.defaultPrevented || e.repeat || e.isComposing || !e.key || isTyping(e.composedPath()[0] ?? e.target)) return null;
  // Either key opens it on either computer: a Mac may have a Windows keyboard.
  if (e.ctrlKey !== e.metaKey) return isK(e) ? "search" : null;
  if (e.ctrlKey || e.altKey) return null;
  // By the letter, not the place: / and ? are elsewhere, with or without Shift, on other keyboards.
  return e.key === "/" ? "search" : e.key === "?" ? "help" : null;
}

/** Ctrl, ⌘ or Alt is held: the press is the browser's or the computer's (Alt ← is Back), not a chart's or a group's. */
export const withHeld = (e: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey">) => e.ctrlKey || e.metaKey || e.altKey;

/** What the help card lists. `keys`: the ways to do it, each the keys pressed together; "Mod" is Ctrl or ⌘. */
export const SHORTCUTS: { where: string; lines: { what: string; keys: string[][] }[] }[] = [
  { where: "Anywhere", lines: [
    { what: "Search, jump to a page or start an action", keys: [["Mod", "K"], ["/"]] },
    { what: "Show or close this list", keys: [["?"]] },
    { what: "Close a card", keys: [["Esc"]] },
  ] },
  { where: "In search", lines: [
    { what: "Move through the results", keys: [["↑"], ["↓"]] },
    { what: "Open the picked result", keys: [["Enter"]] },
    { what: "Close search", keys: [["Esc"], ["Mod", "K"]] },
  ] },
  { where: "In a box", lines: [
    { what: "Send a chat message", keys: [["Mod", "Enter"]] },
    { what: "Clear a list's search", keys: [["Esc"]] },
  ] },
  { where: "On a chart or a row of choices", lines: [
    { what: "Move along it", keys: [["←"], ["→"]] },
    { what: "Pick a choice, or zoom in on Charts over time", keys: [["Enter"]] },
  ] },
];
