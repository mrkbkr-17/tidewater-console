// Copying a text for the person, on every address the console may be opened at, also one without https.

/** How a copy went: done, or not allowed, and then the text is left selected for the person's own copy. */
export type Copied = "copied" | "selected";

function select(el: Node) {
  const range = document.createRange();
  range.selectNodeContents(el);
  const now = window.getSelection();
  now?.removeAllRanges();
  now?.addRange(range);
}

/** The older way, which needs no permission for the clipboard and no https: the browser's own copy of what is selected. The listener
 *  hands it the exact text. Nothing else takes focus, which an open pop-up card would take back before the copy. */
function copySelected(text: string): boolean {
  let given = false;
  const give = (e: ClipboardEvent) => {
    if (!e.clipboardData) return;
    e.clipboardData.setData("text/plain", text);
    e.preventDefault();
    e.stopImmediatePropagation();
    given = true;
  };
  document.addEventListener("copy", give, true);
  try {
    return document.execCommand("copy") && given;
  } catch {
    return false;
  } finally {
    document.removeEventListener("copy", give, true);
  }
}

/**
 * Copies text exactly as it is. The clipboard is missing on a plain http address and can be refused by the browser; then
 * the older way is tried, and if that is refused too, `shown` (the element that shows the text) stays selected.
 */
export async function copyText(text: string, shown: Node): Promise<Copied> {
  try {
    // Missing: this throws too, and the older way follows.
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch {
    select(shown);
    if (!copySelected(text)) return "selected";
    window.getSelection()?.removeAllRanges();
    return "copied";
  }
}
