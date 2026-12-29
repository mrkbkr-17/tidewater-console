import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { startTheme, THEMES } from "@/lib/theme";
import { AppearancePage } from "./Appearance";

const LABELS = ["Light", "Cool light", "Tide", "Slate", "Dark", "Dim", "Midnight", "High contrast dark", "Color-blind safe"];
const picked = () => screen.getAllByRole("radio").filter((r) => r.getAttribute("aria-checked") === "true").map((r) => r.textContent);

describe("Settings > Appearance", () => {
  beforeEach(() => { localStorage.removeItem("edw-theme"); delete document.documentElement.dataset.theme; });

  it("offers the nine looks in order, each with a word and a picture, Light chosen by default; no Auto", () => {
    render(<AppearancePage />);
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.textContent)).toEqual(THEMES.map((t) => t.label + t.about));
    expect(THEMES.map((t) => t.label)).toEqual(LABELS);
    expect(picked()).toEqual([expect.stringMatching(/^Light/)]);
    expect(document.querySelectorAll(".theme-sample")).toHaveLength(9);
    expect(screen.queryByRole("radio", { name: /^(Auto|Tide dark)/ })).toBeNull();
    expect(document.body.textContent).not.toMatch(/tablet|match my computer|follows this device/i);
    // Shown words name no project of the owner's ("rename the theme").
    expect(document.body.textContent).not.toMatch(new RegExp("found" + "ry", "i"));
  });

  it.each(THEMES.map((t) => [t.label, t.value, t.about]))("picking %s sets the whole page's theme and keeps it", async (label, value, about) => {
    render(<AppearancePage />);
    await userEvent.click(screen.getAllByRole("radio").find((r) => r.textContent === label + about)!);
    expect(document.documentElement.dataset.theme).toBe(value);
    expect(localStorage.getItem("edw-theme")).toBe(value);
    expect(picked()).toEqual([label + about]);
  });

  it.each(["tide-dark", "tablet", "constructor"])('a saved "%s", which is no look, opens as Light, with Light shown as picked', (old) => {
    localStorage.setItem("edw-theme", old);
    startTheme();   // what main.tsx does when the console starts
    expect(document.documentElement.dataset.theme).toBe("light");
    render(<AppearancePage />);
    expect(picked()).toEqual([expect.stringMatching(/^Light/)]);
  });

  it("a buyer's file that sets an old colour alone takes the solid one along; one that sets both, or nothing, is left alone", () => {
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/app/theme.css" });
    document.head.append(link);
    const own = document.createElement("style"), theirs = document.createElement("style");
    own.textContent = ":root { --ok: 1 1 1; --ok-solid: 2 2 2; --warn: 3 3 3; --warn-solid: 4 4 4; --accent: 5 5 5; --accent-solid: 5 5 5; }";
    theirs.textContent = ":root:root { --ok: 9 9 9; --warn: 8 8 8; --warn-solid: 7 7 7; }";
    document.head.append(own, theirs);
    // jsdom keeps the rules of a sheet that is switched off, so switching it off takes them away here.
    Object.defineProperty(link, "sheet", { value: { cssRules: [1], set disabled(off: boolean) { if (off) theirs.remove(); else document.head.append(theirs); } } });
    startTheme();
    expect(document.documentElement.dataset.own).toBe("ok");
    theirs.remove(); link.remove(); own.remove();
    startTheme();
    expect(document.documentElement.dataset.own).toBeUndefined();
  });

  it("a theme picked in another tab changes this page at once; a name that is no look reads as Light, and so does nothing saved", () => {
    startTheme();
    render(<AppearancePage />);
    expect(document.documentElement.dataset.theme).toBe("light");
    localStorage.setItem("edw-theme", "slate");
    fireEvent(window, Object.assign(new Event("storage"), { key: "edw-theme", newValue: "slate" }));
    expect(document.documentElement.dataset.theme).toBe("slate");
    expect(picked()).toEqual([expect.stringMatching(/^Slate/)]);
    localStorage.setItem("edw-theme", "tide-dark");
    fireEvent(window, Object.assign(new Event("storage"), { key: "edw-theme", newValue: "tide-dark" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(picked()).toEqual([expect.stringMatching(/^Light/)]);
    localStorage.removeItem("edw-theme");
    fireEvent(window, Object.assign(new Event("storage"), { key: "edw-theme", newValue: null }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(picked()).toEqual([expect.stringMatching(/^Light/)]);
  });
});
