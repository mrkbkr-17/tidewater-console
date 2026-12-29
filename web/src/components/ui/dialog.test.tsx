import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Confirm } from "./confirm";
import { Sheet } from "./sheet";

// Every pop-up card and confirm dialog: a screen reader gets its name, the
// keyboard starts inside it, Tab and Shift+Tab cannot leave it, Escape closes it, and focus goes back to the control
// that opened it.

function Page({ sheet }: { sheet: (close: () => void) => React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <main id="content" tabIndex={-1}>
      <button type="button" onClick={() => setOpen(true)}>Open details</button>
      {open && sheet(() => setOpen(false))}
    </main>
  );
}

const inside = (panel: HTMLElement) => panel.contains(document.activeElement);

describe("pop-up cards and confirm dialogs", () => {
  it("takes focus, is named for a screen reader and marked modal", async () => {
    render(<Page sheet={(close) => <Sheet open onOpenChange={(o) => !o && close()} title="Request 12">Facts<button type="button">Act</button></Sheet>} />);
    await userEvent.click(screen.getByRole("button", { name: "Open details" }));
    const panel = screen.getByRole("dialog", { name: "Request 12" });
    expect(panel).toHaveAttribute("aria-modal", "true");
    await waitFor(() => expect(inside(panel)).toBe(true));
  });

  it("still has a name when a tool sends an empty title", async () => {
    render(<Sheet open onOpenChange={() => {}} title="   ">Facts</Sheet>);
    expect(screen.getByRole("dialog", { name: "Details" })).toBeInTheDocument();
  });

  it("starts at the marked field, and stays inside when that field cannot take focus", async () => {
    const { rerender } = render(<Sheet open onOpenChange={() => {}} title="Tag rule"><input aria-label="Key" data-initial-focus /></Sheet>);
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Key" })).toHaveFocus());
    rerender(<Sheet open onOpenChange={() => {}} title="Tag rule"><input aria-label="Key" data-initial-focus disabled /></Sheet>);
    const panel = screen.getByRole("dialog", { name: "Tag rule" });
    await waitFor(() => expect(inside(panel)).toBe(true));
  });

  it("keeps Tab and Shift+Tab inside the card", async () => {
    render(<Sheet open onOpenChange={() => {}} title="Request 12"><button type="button">First</button><button type="button">Last</button></Sheet>);
    const panel = screen.getByRole("dialog", { name: "Request 12" });
    const close = screen.getByRole("button", { name: "Close" });
    const first = screen.getByRole("button", { name: "First" });
    const last = screen.getByRole("button", { name: "Last" });
    await waitFor(() => expect(close).toHaveFocus());
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(close).toHaveFocus();
    fireEvent.keyDown(close, { key: "Tab", shiftKey: true });
    expect(last).toHaveFocus();
    expect(inside(panel)).toBe(true);
    expect(first).toBeInTheDocument();
  });

  it("closes on Escape and gives focus back to the control that opened it", async () => {
    const change = vi.fn();
    const Host = () => {
      const [open, setOpen] = useState(false);
      return (
        <main id="content" tabIndex={-1}>
          <button type="button" onClick={() => setOpen(true)}>Open details</button>
          <Sheet open={open} onOpenChange={(o) => { change(o); setOpen(o); }} title="Request 12">Facts</Sheet>
        </main>
      );
    };
    render(<Host />);
    const opener = screen.getByRole("button", { name: "Open details" });
    await userEvent.click(opener);
    const panel = screen.getByRole("dialog", { name: "Request 12" });
    await waitFor(() => expect(inside(panel)).toBe(true));
    await userEvent.keyboard("{Escape}");
    expect(change).toHaveBeenCalledWith(false);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("falls back to the start of the page when the opener is gone", async () => {
    const Host = () => {
      const [open, setOpen] = useState(false);
      const [there, setThere] = useState(true);
      return (
        <main id="content" tabIndex={-1}>
          {there && <button type="button" onClick={() => { setOpen(true); setThere(false); }}>Open details</button>}
          <Sheet open={open} onOpenChange={setOpen} title="Request 12">Facts</Sheet>
        </main>
      );
    };
    render(<Host />);
    await userEvent.click(screen.getByRole("button", { name: "Open details" }));
    await waitFor(() => expect(screen.getByRole("dialog", { name: "Request 12" })).toBeInTheDocument());
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
  });

  it("a confirm dialog is named, takes focus, keeps Tab inside, closes on Escape and returns focus", async () => {
    const yes = vi.fn();
    render(<Page sheet={(close) => (
      <Confirm open onOpenChange={(o) => !o && close()} danger title="Remove the Team rule?" body="Tools stop asking for Team."
        action="Remove" onConfirm={yes} />
    )} />);
    const opener = screen.getByRole("button", { name: "Open details" });
    await userEvent.click(opener);
    const panel = screen.getByRole("dialog", { name: "Remove the Team rule?" });
    expect(panel).toHaveAttribute("aria-modal", "true");
    await waitFor(() => expect(inside(panel)).toBe(true));
    const buttons = [...panel.querySelectorAll("button")];
    buttons[buttons.length - 1].focus();
    fireEvent.keyDown(buttons[buttons.length - 1], { key: "Tab" });
    expect(buttons[0]).toHaveFocus();
    fireEvent.keyDown(buttons[0], { key: "Tab", shiftKey: true });
    expect(buttons[buttons.length - 1]).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
    expect(yes).not.toHaveBeenCalled();
  });

  it("a confirm dialog's action runs once and closes it", async () => {
    const yes = vi.fn();
    render(<Page sheet={(close) => (
      <Confirm open onOpenChange={(o) => !o && close()} title="Cancel request 7?" body="It stops waiting." action="Cancel request"
        onConfirm={yes} />
    )} />);
    await userEvent.click(screen.getByRole("button", { name: "Open details" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel request" }));
    expect(yes).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});
