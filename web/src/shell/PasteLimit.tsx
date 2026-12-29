import { useEffect } from "react";
import { cutAt, landing, PASTE_MAX } from "@/lib/limits";
import { cutTo, tidyPaste, type BoxKind } from "@/lib/paste";
import { useToast } from "./toast";

/** A box that text can be put in. */
type Box = HTMLInputElement | HTMLTextAreaElement;
const TEXT_TYPES = ["text", "search", "url", "tel"];

/** The box an event is about, or null when it takes no text. */
function boxOf(e: Event): Box | null {
  const box = e.target;
  if (!(box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement) || box.readOnly || box.disabled) return null;
  return box;
}
const kindOf = (box: Box): BoxKind | null => box instanceof HTMLTextAreaElement ? (box.dataset.paste === "lines" ? "lines" : box.dataset.paste === "line" ? "line" : "text")
  : TEXT_TYPES.includes(box.type) ? "line" : null;
/** An accent written apart from its letter (a Mac's file names) becomes one letter, as rules for names expect; a search
 *  keeps it, since it looks for what is really there. */
const joinAccents = (box: Box, text: string) => (box.type === "search" || box.getAttribute("role") === "combobox" ? text : text.normalize("NFC"));

/** Sets what a box holds the way the browser does, so React sees the change, with the cursor after it. */
function put(box: Box, value: string, cursor: number) {
  Object.getOwnPropertyDescriptor(box instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype, "value")!.set!.call(box, value);
  box.setSelectionRange(cursor, cursor);
}

/** Puts text where the cursor is as if it were typed, so undo and the page's own handling work. */
function insert(box: Box, text: string) {
  if (document.execCommand?.("insertText", false, text)) return;
  const from = box.selectionStart ?? box.value.length, to = box.selectionEnd ?? from;
  put(box, box.value.slice(0, from) + text + box.value.slice(to), from + text.length);
  box.dispatchEvent(new Event("input", { bubbles: true }));
}

/**
 * Every box of every page, pop-up cards included: a paste (or a drop) too large for the browser to draw is kept out, and one
 * the box cuts says so, in plain words. Without it a few megabytes froze the page, and a box with a limit dropped the rest
 * without a word. What does go in is tidied first (lib/paste.ts): spaces at the ends, line
 * breaks and tabs in a one-line box, characters nobody can see.
 */
export function PasteLimit() {
  const toast = useToast();
  useEffect(() => {
    /** Says what does not fit; true when the text must stay out. */
    const tooLong = (box: Box, text: string): boolean => {
      const found = landing(box, text);
      if (found) toast(found.say, "crit");
      return !!found?.stop;
    };
    const paste = (e: ClipboardEvent) => {
      const box = boxOf(e);
      if (!box) return;
      const raw = e.clipboardData?.getData("text") || "";
      const kind = kindOf(box);
      // Megabytes are refused or cut as they are, before anything looks at each letter.
      if (!raw || !kind || raw.length > PASTE_MAX) { if (tooLong(box, raw)) e.preventDefault(); return; }
      const from = box.selectionStart ?? box.value.length, to = box.selectionEnd ?? from;
      const tidy = tidyPaste(raw, kind, box.value.slice(0, from), box.value.slice(to));
      const text = joinAccents(box, tidy.text);
      if (text === raw) { if (tooLong(box, raw)) e.preventDefault(); return; }
      e.preventDefault();
      if (!text) { if (tidy.say) toast(tidy.say, "crit"); return; }
      const room = box.maxLength >= 0 ? box.maxLength - (box.value.length - (to - from)) : Infinity;
      if (tidy.say) toast(tidy.say, "ok");
      if (text.length > room) toast(cutAt(box.maxLength), "crit");
      const fits = text.length > room ? cutTo(text, room) : text;
      if (fits) insert(box, fits);
    };
    const drop = (e: DragEvent) => {
      const box = boxOf(e);
      if (box && tooLong(box, e.dataTransfer?.getData("text") || "")) e.preventDefault();
    };
    // A drop lands where the browser puts it, so the box is tidied just after, before the page hears of it.
    const dropped = (e: Event) => {
      const box = (e as InputEvent).inputType === "insertFromDrop" ? boxOf(e) : null;
      const kind = box && kindOf(box);
      if (!box || !kind || box.value.length > PASTE_MAX) return;
      const tidy = tidyPaste(box.value, kind);
      const text = joinAccents(box, tidy.text);
      if (text === box.value) return;
      put(box, text, text.length);
      if (tidy.say) toast(tidy.say, text ? "ok" : "crit");
    };
    // Capture: before any box handles it, wherever it is drawn.
    document.addEventListener("paste", paste, true);
    document.addEventListener("drop", drop, true);
    document.addEventListener("input", dropped, true);
    return () => {
      document.removeEventListener("paste", paste, true);
      document.removeEventListener("drop", drop, true);
      document.removeEventListener("input", dropped, true);
    };
  }, [toast]);
  return null;
}
