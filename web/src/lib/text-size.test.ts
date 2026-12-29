import { describe, expect, it } from "vitest";
import { toEm, toRem } from "../../text-size.js";
import { rem, textScale } from "./utils";

// Sizes follow the reader's own text size: the build's step, web/text-size.js.
describe("sizes that follow the reader's text size", () => {
  it("turns px into rem, and leaves hairlines, words in quotes and addresses alone", () => {
    expect(toRem("13.5px")).toBe("0.84375rem");
    expect(toRem("calc(50% - 22px)")).toBe("calc(50% - 1.375rem)");
    expect(toRem("-4px 0 1px 24PX")).toBe("-0.25rem 0 1px 24PX");
    expect(toRem("0 1px 2px rgba(20, 18, 12, .04)")).toBe("0 1px 2px rgba(20, 18, 12, .04)");
    expect(toRem("\"24px\" url(a-32px.png) .5px")).toBe("\"24px\" url(a-32px.png) .5px");
  });

  it("turns the widths at which a page changes into em", () => {
    expect(toEm("(min-width: 768px)")).toBe("(min-width: 48em)");
    expect(toEm("screen and (max-width: 1023px)")).toBe("screen and (max-width: 63.9375em)");
  });

  it("inline sizes are rem too, and the scale is 1 at the usual size", () => {
    expect(rem(220)).toBe("13.75rem");
    document.documentElement.style.fontSize = "32px";
    expect(textScale()).toBe(2);
    document.documentElement.style.fontSize = "";
    expect(textScale()).toBe(1);
  });
});
