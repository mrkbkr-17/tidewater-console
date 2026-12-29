import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Database } from "lucide-react";
import { describe, expect, it, vi } from "vitest";
import { Button } from "./button";
import { IconChip } from "./icon-chip";
import { StatusPill } from "./status-pill";
import { MemoryRouter } from "react-router-dom";
import { ThemeLink } from "./theme-switch";
import { Confirm } from "./confirm";
import { Sheet } from "./sheet";
import { ToastProvider, UNDO_MS, useToast } from "@/shell/toast";

describe("the console's components", () => {
  it("a status pill always has a word, never colour alone", () => {
    render(<StatusPill tone="crit">Down</StatusPill>);
    const pill = screen.getByText("Down");
    expect(pill).toHaveClass("text-crit", "bg-crit-soft", "rounded-full");
  });

  it("buttons are real buttons with the token styles", async () => {
    const click = vi.fn();
    render(<Button variant="primary" onClick={click}>Request access</Button>);
    const b = screen.getByRole("button", { name: "Request access" });
    expect(b).toHaveClass("bg-accent", "text-on-accent", "touch-44");
    await userEvent.click(b);
    expect(click).toHaveBeenCalledOnce();
  });

  it("an icon chip is hidden from screen readers unless it is labelled", () => {
    const { container } = render(<IconChip icon={Database} />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    render(<IconChip icon={Database} label="Warehouse" />);
    expect(screen.getByRole("img", { name: "Warehouse" })).toBeInTheDocument();
  });

  it('"Theme" is one link to Settings > Appearance, and no row of looks; with an icon only, the word is its name', () => {
    const { unmount } = render(<MemoryRouter><ThemeLink /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Theme" })).toHaveTextContent("Theme");
    unmount();
    render(<MemoryRouter><ThemeLink iconOnly /></MemoryRouter>);
    expect(screen.getByRole("link", { name: "Theme" })).toHaveAttribute("href", "/settings/appearance");
    expect(screen.getByRole("link", { name: "Theme" })).toHaveTextContent("");
    expect(screen.getAllByRole("link")).toHaveLength(1);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a saved look: each of the nine is read back; nothing or anything unknown opens as Light", async () => {
    const { savedTheme, startTheme, THEMES } = await import("@/lib/theme");
    expect(THEMES.map((t) => t.value)).toEqual(["light", "cool", "tide", "slate", "dark", "dim", "midnight", "contrast-dark", "color-safe"]);
    for (const t of THEMES) {
      localStorage.setItem("edw-theme", t.value);
      expect(savedTheme()).toBe(t.value);
    }
    for (const odd of ["system", "tablet", "tide-dark", "purple", "toString", "constructor", "hclight", ""]) {
      localStorage.setItem("edw-theme", odd);
      expect(savedTheme()).toBe("light");
    }
    localStorage.removeItem("edw-theme");
    expect(savedTheme()).toBe("light");
    // The start: nothing saved shows Light and saves nothing.
    startTheme();
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("edw-theme")).toBeNull();
    localStorage.setItem("edw-theme", "dark");
    startTheme();
    expect(document.documentElement.dataset.theme).toBe("dark");
    localStorage.removeItem("edw-theme");
  });

  it("details and options open in a pop-up card in the middle, over a dimmed page; Esc closes it", async () => {
    const change = vi.fn();
    render(<Sheet open onOpenChange={change} title="Request 12">Facts</Sheet>);
    const panel = screen.getByRole("dialog", { name: "Request 12" });
    expect(panel).toHaveClass("fixed", "left-1/2", "top-1/2", "max-w-[560px]", "max-h-[85vh]", "rounded-card", "flex");
    expect(screen.getByTestId("sheet-dim")).toHaveClass("bg-black/35");
    await userEvent.keyboard("{Escape}");
    expect(change).toHaveBeenCalledWith(false);
  });

  it("asking first happens in the same pop-up card", async () => {
    const yes = vi.fn();
    render(<Confirm open onOpenChange={() => {}} title="Cancel request 7?" body="It stops waiting." action="Cancel request" danger onConfirm={yes} />);
    const panel = screen.getByRole("dialog", { name: "Cancel request 7?" });
    expect(panel).toHaveAttribute("data-testid", "sheet");
    expect(panel).toHaveClass("border-t-crit");
    await userEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    expect(yes).toHaveBeenCalledOnce();
  });

  it("an Undo toast runs the undo and says so; a refused undo says why", async () => {
    const undo = vi.fn(async () => ({}));
    const refused = vi.fn(async () => { throw new Error("Only a request still waiting can be cancelled."); });
    function Fire() {
      const toast = useToast();
      return <>
        <button onClick={() => toast("Request 9 sent.", "ok", { undo })}>file</button>
        <button onClick={() => toast("Request 10 sent.", "ok", { undo: refused })}>file again</button>
        <button onClick={() => toast("Saved.", "ok")}>save</button>
      </>;
    }
    render(<ToastProvider><Fire /></ToastProvider>);
    await userEvent.click(screen.getByRole("button", { name: "save" }));
    expect(screen.getByText("Saved.").closest("[data-testid=toast]")!.querySelector("button")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "file" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(undo).toHaveBeenCalledOnce();
    expect(await screen.findByText("Undone.")).toBeInTheDocument();
    expect(screen.queryByText("Request 9 sent.")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "file again" }));
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText(/Could not undo: Only a request still waiting/)).toBeInTheDocument();
  });

  it("a toast stays while the keyboard or the mouse is on it, and Undo by keyboard gives the keyboard back", () => {
    vi.useFakeTimers();
    try {
      const undo = vi.fn();
      function Fire() { const toast = useToast(); return <button onClick={() => toast("Hidden.", "ok", { undo })}>hide</button>; }
      render(<ToastProvider><Fire /></ToastProvider>);
      const hide = screen.getByRole("button", { name: "hide" });
      const wait = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
      act(() => hide.focus());
      fireEvent.click(hide);
      act(() => screen.getByRole("button", { name: "Undo" }).focus());
      wait(60_000);
      act(() => hide.focus());
      wait(UNDO_MS - 100);
      fireEvent.pointerEnter(screen.getByTestId("toast"), { pointerType: "mouse" });
      wait(60_000);
      fireEvent.pointerLeave(screen.getByTestId("toast"));
      wait(UNDO_MS - 100);
      expect(screen.getByTestId("toast")).toHaveTextContent("Hidden.");
      act(() => screen.getByRole("button", { name: "Undo" }).focus());
      fireEvent.click(screen.getByRole("button", { name: "Undo" }), { detail: 0 });
      expect(undo).toHaveBeenCalledOnce();
      expect(hide).toHaveFocus();
      fireEvent.click(hide);
      wait(UNDO_MS + 100);
      expect(screen.queryByText("Hidden.")).toBeNull();
    } finally { vi.useRealTimers(); }
  });
});
