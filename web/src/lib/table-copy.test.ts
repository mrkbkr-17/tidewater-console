import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { safeCell, safeTableCopy, toHtml, toTsv } from "./table-copy";

describe("a cell made safe for a spreadsheet", () => {
  it.each([
    ["=1+1", "'=1+1"], ['=HYPERLINK("http://x","y")', "'=HYPERLINK(\"http://x\",\"y\")"], ["+cmd|' /C calc'!A0", "'+cmd|' /C calc'!A0"],
    ["-2+3", "'-2+3"], ["@SUM(A1)", "'@SUM(A1)"], ["＝1+1", "'＝1+1"], ["\u{200B}=1+1", "'\u{200B}=1+1"], ["  =1+1", "'=1+1"], ["\x00=1+1", "'=1+1"],
    ["-5", "-5"], ["+1,500.25", "+1,500.25"], ["-3%", "-3%"], ["-", "-"], ["—", "—"], ["", ""],
    ["a, b", "a, b"], ["a=b", "a=b"], ["Zoë 東京 🚰 שלום", "Zoë 東京 🚰 שלום"], ["one\r\ntwo\rthree\u{2028}four", "one\ntwo\nthree\nfour"],
  ])("%j is handed over as %j", (raw, safe) => expect(safeCell(raw)).toBe(safe));

  it("quotes only what would break the rows and columns", () => {
    expect(toTsv([['say "hi"', '"quoted"', "a\tb"], ["one\ntwo", "a, b", ""]]))
      .toBe('say "hi"\t"""quoted"""\t"a\tb"\n"one\ntwo"\ta, b\t');
  });

  it("escapes HTML, keeps line breaks in the cell, and marks as text what a spreadsheet would change", () => {
    const html = toHtml([["<b>&\"", "one\ntwo", "0012", "12345678901234567890", "42", "1,500", "=1"]]);
    expect(html).toContain("&lt;b&gt;&amp;&quot;");
    expect(html).toContain('one<br style="mso-data-placement:same-cell">two');
    const box = document.createElement("div");
    box.innerHTML = html;
    expect([...box.querySelectorAll("td")].map((td) => td.getAttribute("style")!.includes("mso-number-format")))
      .toEqual([true, true, true, true, false, false, true]);
    expect(box.querySelectorAll("td")[6].textContent).toBe("'=1");
  });
});

describe("copying from a page with a table", () => {
  const head = (h: string) => '<th><button class="sort-button">' + h + '</button><span style="display:none">' + h + "</span></th>";
  let stop: () => void;
  beforeEach(() => {
    document.body.innerHTML = "<h2>Rules</h2><table><thead><tr>" + head("Key") + head("Help") + "<th></th></tr></thead><tbody>"
      + "<tr><td>=1+1</td><td><div>one</div><div>two<br>three</div></td><td><button>Edit</button></td></tr>"
      + '<tr><td>b</td><td></td><td><button>Edit</button></td></tr></tbody></table><p>Kept <b style="display:inline">here</b></p><input value="typed">';
    stop = safeTableCopy();
  });
  afterEach(() => { stop(); document.getSelection()?.removeAllRanges(); document.body.innerHTML = ""; });

  function copy(from: Node, a: number, to: Node, b: number, target: Element = document.body) {
    const range = document.createRange();
    range.setStart(from, a);
    range.setEnd(to, b);
    const sel = document.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
    const got: Record<string, string> = {};
    const e = new Event("copy", { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", { value: { setData: (k: string, v: string) => { got[k] = v; } } });
    target.dispatchEvent(e);
    return e.defaultPrevented ? got : null;
  }
  const td = (i: number) => document.querySelectorAll("td")[i];
  const table = () => document.querySelector("table")!;

  it("hands over headings and whole cells, without the rows' buttons", () => {
    const got = copy(table(), 0, table(), 2)!;
    expect(got["text/plain"]).toBe("Key\tHelp\n'=1+1\t\"one\ntwo\nthree\"\nb\t");
    expect(got["text/html"]).not.toContain("Edit");
  });

  it("keeps the words around a table when they are selected too", () => {
    const got = copy(document.body, 0, document.body, 3)!;
    expect(got["text/plain"]).toBe("Rules\nKey\tHelp\n'=1+1\t\"one\ntwo\nthree\"\nb\t\nKept here");
    expect(got["text/html"].startsWith("<div>Rules</div><table>")).toBe(true);
    expect(got["text/html"].endsWith("</table><div>Kept here</div>")).toBe(true);
  });

  it("leaves one cell, words outside a table, no selection and a box being typed in to the browser", () => {
    expect(copy(td(0).firstChild!, 0, td(0).firstChild!, 4)).toBeNull();
    expect(copy(td(0).firstChild!, 0, td(1), 0), "a drag that ends where the next cell starts").toBeNull();
    const p = document.querySelector("p")!;
    expect(copy(p, 0, p, 2)).toBeNull();
    expect(copy(td(0), 0, td(0), 0)).toBeNull();
    expect(copy(table(), 0, table(), 2, document.querySelector("input")!)).toBeNull();
  });
});
