import { afterEach, describe, expect, it, vi } from "vitest";
import { applyDirection, directionOf, pageDirection } from "./direction";

afterEach(() => { vi.unstubAllGlobals(); document.documentElement.removeAttribute("dir"); });

describe("the direction of a language", () => {
  it.each([["ar", "rtl"], ["ar-EG", "rtl"], ["he-IL", "rtl"], ["iw", "rtl"], ["fa_IR", "rtl"], ["UR-pk", "rtl"], ["az-Arab", "rtl"], ["pa-Arab-PK", "rtl"],
    ["ar-Latn", "ltr"], ["en-GB", "ltr"], ["de", "ltr"], ["arn", "ltr"], ["", "ltr"], [undefined, "ltr"]])("%s is %s", (tag, dir) => {
    expect(directionOf(tag)).toBe(dir);
  });

  it("goes on the page from the browser's first language only", () => {
    vi.stubGlobal("navigator", { languages: ["he-IL", "en"], language: "he-IL" });
    applyDirection();
    expect(document.documentElement.dir).toBe("rtl");
    expect(pageDirection()).toBe("rtl");
    vi.stubGlobal("navigator", { languages: ["en", "ar"], language: "en" });
    applyDirection();
    expect(pageDirection()).toBe("ltr");
    vi.stubGlobal("navigator", { language: "ar" });
    applyDirection();
    expect(pageDirection()).toBe("rtl");
  });
});
