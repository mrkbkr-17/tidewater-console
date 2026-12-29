import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keptWidth, MENU, MENU_WIDTH_KEY, MenuEdge } from "./menu-width";

const edge = () => screen.getByRole("separator", { name: "Menu width" });
const width = () => document.documentElement.style.getPropertyValue("--menu-width");
const window1600 = () => Object.defineProperty(window, "innerWidth", { value: 1600, configurable: true });

describe("the menu's edge", () => {
  beforeEach(() => { localStorage.clear(); window1600(); });
  afterEach(() => { localStorage.clear(); document.documentElement.style.removeProperty("--menu-width"); });

  it("follows the pointer, and keeps the width once it is let go", () => {
    render(<MenuEdge />);
    expect(width()).toBe("200px");
    fireEvent.pointerDown(edge(), { button: 0, clientX: 200 });
    fireEvent.pointerMove(edge(), { clientX: 312 });
    expect(width()).toBe("312px");
    expect(localStorage.getItem(MENU_WIDTH_KEY)).toBeNull();
    fireEvent.pointerUp(edge());
    expect(localStorage.getItem(MENU_WIDTH_KEY)).toBe("312");
    fireEvent.pointerMove(edge(), { clientX: 250 });   // let go: it follows no more
    expect(width()).toBe("312px");
  });

  it("stops at the narrowest and the widest, and at 40% of a small window", () => {
    render(<MenuEdge />);
    fireEvent.pointerDown(edge(), { button: 0 });
    fireEvent.pointerMove(edge(), { clientX: 20 });
    expect(width()).toBe(`${MENU.least}px`);
    fireEvent.pointerMove(edge(), { clientX: 900 });
    expect(width()).toBe(`${MENU.most}px`);
    Object.defineProperty(window, "innerWidth", { value: 800, configurable: true });
    fireEvent.pointerMove(edge(), { clientX: 900 });
    expect(width()).toBe("320px");
  });

  it("works with the arrow keys, and a double click brings the normal width back", async () => {
    render(<MenuEdge />);
    await userEvent.tab();
    expect(edge()).toHaveFocus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}{ArrowLeft}");
    expect(edge()).toHaveAttribute("aria-valuenow", String(MENU.normal + MENU.step));
    await userEvent.dblClick(edge());
    expect(width()).toBe("200px");
    expect(localStorage.getItem(MENU_WIDTH_KEY)).toBeNull();
  });

  it("starts at the width this browser kept, and at the normal one when that is no number", () => {
    localStorage.setItem(MENU_WIDTH_KEY, "280");
    render(<MenuEdge />);
    expect(width()).toBe("280px");
    localStorage.setItem(MENU_WIDTH_KEY, "wide");
    expect(keptWidth()).toBe(MENU.normal);
    localStorage.setItem(MENU_WIDTH_KEY, "9000");
    expect(keptWidth()).toBe(MENU.most);
  });
});
