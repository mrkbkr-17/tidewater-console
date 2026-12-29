import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { styleSingleton, stylesheetSingleton } from "./style-singleton";

// The pop-ups' scroll lock without a <style> written into the page.

class Sheet { text = ""; replaceSync(t: string) { this.text = t; } }

function withSheets() {
  const held: Sheet[] = [];
  vi.stubGlobal("CSSStyleSheet", Sheet);
  Object.defineProperty(document, "adoptedStyleSheets", { configurable: true, get: () => held.slice(), set: (v: Sheet[]) => { held.splice(0, held.length, ...v); } });
  return held;
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete (document as unknown as Record<string, unknown>).adoptedStyleSheets;
  document.head.querySelectorAll("style").forEach((s) => s.remove());
});

describe("the style sheet a pop-up's scroll lock asks for", () => {
  it("is made by the script, once, and taken away with the last that asked", () => {
    const held = withSheets();
    const other = new Sheet();
    held.push(other);
    const one = stylesheetSingleton();
    one.add("body { overflow: hidden }");
    one.add("body { overflow: scroll }");
    expect(held.map((s) => s.text)).toEqual(["", "body { overflow: hidden }"]);
    expect(document.querySelectorAll("style")).toHaveLength(0);
    one.remove();
    expect(held).toHaveLength(2);
    one.remove();
    expect(held).toEqual([other]);
    one.add("p { color: red }");
    expect(held.map((s) => s.text)).toEqual(["", "p { color: red }"]);
    one.remove();
  });

  it("is there while its part is on the page", () => {
    const held = withSheets();
    const Style = styleSingleton();
    const a = render(<Style styles="a { top: 0 }" />);
    const b = render(<Style styles="a { top: 1px }" />);
    expect(held.map((s) => s.text)).toEqual(["a { top: 0 }"]);
    a.unmount();
    expect(held).toHaveLength(1);
    b.unmount();
    expect(held).toHaveLength(0);
  });

  it("falls back to a style in the page where the browser cannot make a sheet", () => {
    vi.stubGlobal("CSSStyleSheet", class { constructor() { throw new TypeError("no"); } });
    const one = stylesheetSingleton();
    one.add("p { margin: 0 }");
    expect(document.head.querySelector("style")?.textContent).toBe("p { margin: 0 }");
    one.remove();
    expect(document.head.querySelector("style")).toBeNull();
  });
});
