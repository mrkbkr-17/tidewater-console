import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormView, carryForm, cleanFields, groupLocks, settledFields } from "./plugin-kit";
import type { FieldDef, PageDoc } from "@/lib/plugins";

// Contract section 4, "Locked groups": a group with the `locked` hint is one greyed line until the person ticks the box.
// A stand-in form with made-up fields; no tool is asked.
const F = (f: Partial<FieldDef> & { key: string }): FieldDef => ({ label: f.key, kind: "text", ...f }) as FieldDef;
const LOCK = { line: "Set to the safe defaults. Most things never need to change these.", button: "Change protection",
  confirm: "I know what this will hold and want to set its protection myself.", warning: "Hold can never be turned off again.",
  key: "protection_locked" };
const fields = (locked?: unknown): FieldDef[] => [
  F({ key: "owner", label: "Owner", required: true, group: "Basics" }),
  F({ key: "env", label: "Environment", kind: "choice", group: "Basics", default: "dev", required: true,
    choices: [{ value: "dev", label: "dev" }, { value: "prod", label: "prod" }] }),
  F({ key: "hold", label: "Hold", kind: "choice", required: true, default: "off", group: "Data protection",
    ...(locked ? { locked: locked as FieldDef["locked"] } : {}),
    choices: [{ value: "off", label: "Off" }, { value: "soft", label: "Soft" }, { value: "hard", label: "Hard" }] }),
  F({ key: "days", label: "Days", group: "Data protection", kind: "number" }),
  F({ key: "note", label: "Note", group: "Other" }),
];
const doc = (locked?: unknown): PageDoc => ({ kind: "form", title: "New thing", fields: fields(locked), submit: { label: "Show the plan", plan: { action: "create" } } });
const box = () => screen.getByTestId("group-lock");
const send = async () => userEvent.click(screen.getByRole("button", { name: "Show the plan" }));

describe("a locked group", () => {
  it("is one greyed line with its answers, the tool's sentence and its button; its fields are not drawn", () => {
    render(<FormView doc={doc(LOCK)} onSubmit={() => {}} />);
    const section = screen.getByRole("region", { name: "Data protection" });
    expect(within(section).getByTestId("lock-summary")).toHaveTextContent("Hold Off");
    expect(within(section).getByText(LOCK.line)).toBeInTheDocument();
    expect(within(section).getByRole("button", { name: "Change protection" })).toBeInTheDocument();
    expect(box()).toHaveAttribute("data-locked");
    expect(screen.queryByRole("radiogroup", { name: "Hold" })).toBeNull();
    expect(screen.queryByLabelText(/^Days/)).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    // The other groups are as ever.
    expect(screen.getByLabelText(/^Owner/)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Note/)).toBeInTheDocument();
  });

  it("the tool's own summary replaces the console's line of answers", () => {
    render(<FormView doc={doc({ ...LOCK, summary: "Hold off · Copies kept" })} onSubmit={() => {}} />);
    expect(screen.getByTestId("lock-summary")).toHaveTextContent(/^Hold off · Copies kept$/);
  });

  it("sends that it is locked, with the starting values, and asks for nothing inside it", async () => {
    const sent = vi.fn();
    const d = doc(LOCK);
    d.fields![3] = { ...d.fields![3], required: true };   // Days: required and empty, but locked
    render(<FormView doc={d} onSubmit={sent} />);
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    await send();
    expect(sent).toHaveBeenCalledWith({ owner: "crm", env: "dev", hold: "off", protection_locked: true });
  });

  it("the button shows the tick box and Unlock; Unlock waits for the tick; Keep the defaults closes it again", async () => {
    render(<FormView doc={doc(LOCK)} onSubmit={() => {}} />);
    await userEvent.click(screen.getByRole("button", { name: "Change protection" }));
    const ask = screen.getByRole("group", { name: "Before you change these" });
    expect(within(ask).getByText(LOCK.warning)).toBeInTheDocument();
    const tick = within(ask).getByRole("checkbox", { name: LOCK.confirm });
    expect(tick).toHaveFocus();
    expect(tick).not.toBeChecked();
    expect(within(ask).getByRole("button", { name: "Unlock" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Change protection" })).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Hold" })).toBeNull();
    await userEvent.click(tick);
    expect(within(ask).getByRole("button", { name: "Unlock" })).toBeEnabled();
    await userEvent.click(within(ask).getByRole("button", { name: "Keep the defaults" }));
    expect(screen.queryByRole("group", { name: "Before you change these" })).toBeNull();
    expect(screen.getByRole("button", { name: "Change protection" })).toHaveFocus();
    // Asked again, the box is not already ticked.
    await userEvent.click(screen.getByRole("button", { name: "Change protection" }));
    expect(screen.getByRole("checkbox", { name: LOCK.confirm })).not.toBeChecked();
  });

  it("unlocked, its fields are drawn and what is picked is sent with locked false", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc(LOCK)} onSubmit={sent} />);
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    await userEvent.click(screen.getByRole("button", { name: "Change protection" }));
    await userEvent.click(screen.getByRole("checkbox", { name: LOCK.confirm }));
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(box()).not.toHaveAttribute("data-locked");
    expect(screen.queryByText(LOCK.line)).toBeNull();
    expect(screen.getByRole("radio", { name: "Off" })).toHaveFocus();
    await userEvent.click(screen.getByRole("radio", { name: "Hard" }));
    await userEvent.type(screen.getByLabelText(/^Days/), "30");
    await send();
    expect(sent).toHaveBeenCalledWith({ owner: "crm", env: "dev", hold: "hard", days: 30, protection_locked: false });
  });

  it("Back to the safe defaults puts the fields back and locks again", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc(LOCK)} onSubmit={sent} />);
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    await userEvent.click(screen.getByRole("button", { name: "Change protection" }));
    await userEvent.click(screen.getByRole("checkbox", { name: LOCK.confirm }));
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    await userEvent.click(screen.getByRole("radio", { name: "Soft" }));
    await userEvent.type(screen.getByLabelText(/^Days/), "7");
    await userEvent.click(screen.getByRole("button", { name: "Back to the safe defaults" }));
    expect(box()).toHaveAttribute("data-locked");
    expect(screen.getByTestId("lock-summary")).toHaveTextContent(/^Hold Off$/);
    expect(screen.queryByRole("radiogroup", { name: "Hold" })).toBeNull();
    expect(screen.getByRole("button", { name: "Change protection" })).toHaveFocus();
    await send();
    expect(sent).toHaveBeenCalledWith({ owner: "crm", env: "dev", hold: "off", protection_locked: true });
    // Opened once more, the fields start from the defaults.
    await userEvent.click(screen.getByRole("button", { name: "Change protection" }));
    await userEvent.click(screen.getByRole("checkbox", { name: LOCK.confirm }));
    await userEvent.click(screen.getByRole("button", { name: "Unlock" }));
    expect(screen.getByRole("radio", { name: "Off" })).toBeChecked();
    expect(screen.getByLabelText(/^Days/)).toHaveValue("");
  });

  it("works from the keyboard alone", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc(LOCK)} onSubmit={sent} />);
    const user = userEvent.setup();
    screen.getByRole("button", { name: "Change protection" }).focus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("checkbox", { name: LOCK.confirm })).toHaveFocus();
    await user.keyboard(" ");
    await user.tab();
    expect(screen.getByRole("button", { name: "Unlock" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("radio", { name: "Off" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Soft" })).toBeChecked();
    await user.tab();
    expect(screen.getByLabelText(/^Days/)).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "Back to the safe defaults" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("button", { name: "Change protection" })).toHaveFocus();
    expect(box()).toHaveAttribute("data-locked");
  });

  it("opens by itself when the tool names a problem in it, and stays open while that is answered", async () => {
    const sent = vi.fn();
    const { rerender } = render(<FormView doc={doc(LOCK)} onSubmit={sent} />);
    rerender(<FormView doc={doc(LOCK)} onSubmit={sent} problems={{ days: "a number of days" }} />);
    expect(screen.getByLabelText(/^Days/)).toBeInTheDocument();
    expect(screen.getByText("A number of days.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Days/), "3");
    expect(screen.getByLabelText(/^Days/)).toHaveValue("3");
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    await send();
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ days: 3, protection_locked: false }));
  });

  it("in a pop-up card it stays in view, not under More options", () => {
    render(<FormView doc={doc(LOCK)} onSubmit={() => {}} onCancel={() => {}} />);
    expect(box()).toHaveAttribute("data-locked");
    expect(settledFields(cleanFields(fields(LOCK)), { hold: "off", days: "", note: "" })).toEqual(new Set(["note"]));
    // Without the hint the same fields fold as they did.
    expect(settledFields(cleanFields(fields()), { hold: "off", days: "", note: "" })).toEqual(new Set(["hold", "days", "note"]));
  });
});

describe("the lock hint itself", () => {
  it("a form without it looks and sends as before", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc()} onSubmit={sent} />);
    expect(screen.queryByTestId("group-lock")).toBeNull();
    expect(screen.queryByRole("button", { name: /Change|Unlock|safe defaults/ })).toBeNull();
    expect(screen.getByRole("radiogroup", { name: "Hold" })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Days/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    await send();
    expect(sent).toHaveBeenCalledWith({ owner: "crm", env: "dev", hold: "off" });
  });

  it("the same form draws the same page with the hint taken away", () => {
    const plain = render(<FormView doc={doc()} onSubmit={() => {}} />);
    const before = plain.container.innerHTML;
    plain.unmount();
    // Shapes that are no lock: not an object, or on a field with no group.
    for (const odd of ["yes", true, 3, ["x"]]) {
      const r = render(<FormView doc={doc(odd)} onSubmit={() => {}} />);
      expect(r.container.innerHTML).toBe(before);
      r.unmount();
    }
    expect(groupLocks(cleanFields([{ key: "a", label: "A", locked: LOCK }])).size).toBe(0);
  });

  it("has words of the console's own where the tool sent none, and a name made from the group's", () => {
    const locks = groupLocks(cleanFields(fields({})));
    expect(locks.get("Data protection")).toEqual({ line: "Set to the usual answers.", button: "Change these", confirm: "I want to set these myself.",
      warning: undefined, summary: undefined, key: "data_protection_locked" });
    expect(groupLocks(cleanFields(fields({ line: 7, button: {}, key: "not a name" }))).get("Data protection")!.key).toBe("data_protection_locked");
  });

  it("takes the group's first hint, and leaves out a lock named like a field", () => {
    const two = fields(LOCK);
    two[3] = { ...two[3], locked: { button: "Second" } };
    expect(groupLocks(cleanFields(two)).get("Data protection")!.button).toBe("Change protection");
    render(<FormView doc={doc({ ...LOCK, key: "days" })} onSubmit={() => {}} />);
    expect(screen.queryByTestId("group-lock")).toBeNull();
    expect(screen.getByLabelText(/^Days/)).toBeInTheDocument();
  });

  it("a form that comes back keeps an unlocked group open, and drops answers in one that is locked", () => {
    const f = cleanFields(fields(LOCK));
    const start = { owner: "", env: "dev", hold: "off", days: "", note: "" };
    const was = { start, values: { ...start, hold: "hard" }, typed: [] };
    expect(carryForm(f, { ...was, open: ["Data protection", "Gone"] })).toMatchObject({ open: ["Data protection"], values: { hold: "hard" } });
    expect(carryForm(f, was)).toMatchObject({ open: [], values: { hold: "off" } });
  });
});
