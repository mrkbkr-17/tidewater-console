// Copying from a table into a spreadsheet. The browser's own copy left out the headings
// (they are buttons), added the words of a row's buttons, broke a cell with a line break into rows, and let text such as
// =HYPERLINK(...) arrive as a live formula. One listener for the whole page rewrites what a copy hands over when the
// selection holds cells of a table: whole cells in their rows and columns, as tab-separated text and as an HTML table. A
// selection inside one cell is left to the browser, so a single name or command still copies exactly as it is.

const NUMBER = /^[+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?(?:[eE][+-]?\d+)?%?$/;
/** Numbers a spreadsheet keeps as they are: no leading zeros and few enough digits. Any other cell is marked as text. */
const SAFE_NUMBER = /^[+-]?(?:0|[1-9]\d{0,14}|[1-9]\d{0,2}(?:,\d{3}){1,4})(?:\.\d+)?%?$/;
/** What a spreadsheet may run: = + - @ (and their full-width twins) first, also after spaces or unseen characters. */
const FORMULA = /^[\s\p{Cc}\p{Cf}]*[=+\-@＝＋－＠]/u;

/** A cell's text made safe: one kind of line break, no control characters, and an apostrophe before a would-be formula. */
export function safeCell(raw: string): string {
  const text = raw.replace(/\r\n?|[\v\f\x85\u{2028}\u{2029}]/gu, "\n").replace(/[\x00-\x08\x0E-\x1F\x7F]/g, "").trim();
  if (!FORMULA.test(text) || NUMBER.test(text) || /^-+$/.test(text)) return text;
  return "'" + text;
}

/** Rows as tab-separated text; a cell with a tab, a line break or a leading quote is quoted, its quotes doubled. */
export const toTsv = (rows: string[][]) => rows.map((r) => r.map((c) => {
  const text = safeCell(c);
  return /[\t\n]|^"/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}).join("\t")).join("\n");

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Rows as an HTML table. The mso- styles are Excel's: keep the cell as text, and a line break inside its cell. */
export const toHtml = (rows: string[][]) => "<table>" + rows.map((r) => "<tr>" + r.map((c) => {
  const text = safeCell(c);
  const style = "white-space:pre-wrap" + (text && !SAFE_NUMBER.test(text) ? ";mso-number-format:'\\@'" : "");
  return '<td style="' + style + '">' + esc(text).replace(/\n/g, '<br style="mso-data-placement:same-cell">') + "</td>";
}).join("") + "</tr>").join("") + "</table>";

/** The part of a text node inside the range. */
function clipped(node: Text, range: Range): string {
  if (!range.intersectsNode(node)) return "";
  const from = node === range.startContainer ? range.startOffset : 0;
  return node.data.slice(from, node === range.endContainer ? range.endOffset : undefined);
}

const SKIP = "button, svg, script, style, [aria-hidden=true]";

/** The words an element shows, a line for each block in it; without its buttons, whose words are not data. */
function words(root: Node): string {
  let out = "";
  const line = () => { if (out && !out.endsWith("\n")) out += "\n"; };
  const walk = (node: Node) => {
    if (node instanceof Text) out += node.data;
    if (!(node instanceof Element) || node.matches(SKIP)) return;
    if (node.tagName === "BR") { out += "\n"; return; }
    // A heading's plain words are hidden beside its sort button on a computer, so hidden words are not left out here.
    const block = node !== root && /^(block|flex|grid|list-item)$/.test(getComputedStyle(node).display);
    if (block) line();
    node.childNodes.forEach(walk);
    if (block) line();
  };
  walk(root);
  return out.trim();
}

/** Whether some of the cell's text is selected: a drag often ends at the very start of the next cell. */
function touched(cell: Element, ranges: Range[]): boolean {
  const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.parentElement?.closest("button:not(.sort-button)") && ranges.some((r) => clipped(n as Text, r).trim())) return true;
  }
  return false;
}

interface Block { rows: string[][]; count: number }

/** The selected cells of a table, whole, in a full block of rows and columns so each stays under its heading. */
function selectedCells(table: HTMLTableElement, ranges: Range[]): Block {
  const rows: string[][] = [];
  let count = 0, first = Infinity, last = -1;
  for (const row of table.rows) {
    let any = false;
    const cells = [...row.cells].map((cell, i) => {
      const text = touched(cell, ranges) ? words(cell) : "";
      if (!text) return "";
      any = true;
      count++;
      first = Math.min(first, i);
      last = Math.max(last, i);
      return text;
    });
    if (any) rows.push(cells);
  }
  return { rows: rows.map((r) => Array.from({ length: last - first + 1 }, (_, i) => r[first + i] ?? "")), count };
}

/** What a copy of these ranges should hand over, or null to leave it to the browser. */
export function tableCopy(ranges: Range[]): { text: string; html: string } | null {
  const found = new Map<Element, Block>();
  let count = 0;
  for (const table of document.querySelectorAll("table")) {
    const got = selectedCells(table, ranges);
    if (got.count) found.set(table, got);
    count += got.count;
  }
  if (!count) return null;

  // The words around the tables, in page order, and each table in its place.
  const text: string[] = [], html: string[] = [];
  let prose = "", outside = false;
  const flush = () => {
    for (const l of prose.split("\n").map((x) => x.trim()).filter(Boolean)) {
      outside = true;
      text.push(l);
      html.push("<div>" + esc(l) + "</div>");
    }
    prose = "";
  };
  const walk = (node: Node, range: Range) => {
    if (!range.intersectsNode(node)) return;
    if (node instanceof Text) { prose += clipped(node, range); return; }
    if (!(node instanceof Element) || node.matches(SKIP)) return;
    if (node instanceof HTMLTableElement) {
      flush();
      const got = found.get(node);
      if (got) { text.push(toTsv(got.rows)); html.push(toHtml(got.rows)); found.delete(node); }
      return;
    }
    const style = getComputedStyle(node);
    if (style.display === "none" || style.visibility === "hidden") return;
    const block = !style.display.startsWith("inline");
    if (block) prose += "\n";
    node.childNodes.forEach((n) => walk(n, range));
    if (block) prose += "\n";
  };
  for (const r of ranges) {
    const root = r.commonAncestorContainer;
    const at = root instanceof Element ? root : root.parentElement!;
    walk(at.closest("table") ?? at, r);
    flush();
  }
  return count > 1 || outside ? { text: text.join("\n"), html: html.join("") } : null;
}

/** Starts the listener; returns what stops it. A box being typed in, and a Copy button (lib/copy.ts), copy as before. */
export function safeTableCopy(doc: Document = document): () => void {
  const on = (e: ClipboardEvent) => {
    const at = e.target;
    if (e.defaultPrevented || !e.clipboardData || at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) return;
    const sel = doc.getSelection();
    if (!sel || sel.isCollapsed) return;
    const got = tableCopy(Array.from({ length: sel.rangeCount }, (_, i) => sel.getRangeAt(i)));
    if (!got) return;
    e.clipboardData.setData("text/plain", got.text);
    e.clipboardData.setData("text/html", got.html);
    e.preventDefault();
  };
  doc.addEventListener("copy", on);
  return () => doc.removeEventListener("copy", on);
}
