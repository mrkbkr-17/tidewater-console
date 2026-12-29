import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormView } from "./plugin-kit";
import { matches } from "./form-kit";

// Contract section 4: a choice field with search: true is a type-to-filter list (first user: Tidewater S3's Owner).
const people = [
  { value: "ana", label: "Ana Diaz · person · ana (you)" },
  { value: "sales", label: "Sales team · group · sales · 2 buckets" },
  { value: "finance", label: "Finance · group · finance" },
  { value: "bo", label: "Bo Lind · person · bo" },
  { value: "ops", label: "Ops crew · group · ops" },
];
const doc = (extra: Record<string, unknown> = {}) => ({
  kind: "form" as const, title: "New bucket",
  fields: [{ key: "owner", label: "Owner", kind: "choice" as const, choices: people, required: true, search: true,
    placeholder: "Search people and groups", ...extra }],
});
const box = () => screen.getByRole("combobox", { name: /^Owner/ }) as HTMLInputElement;
const shown = () => screen.queryAllByRole("option").map((o) => o.textContent);

describe("searchable choice", () => {
  it("shows only the name in the closed box (the whole label on hover and in the list), or the choice's short", async () => {
    const choices = [{ value: "sam", label: "Samantha Rivera (you) · person · samantha-rivera · 2 buckets" },
      { value: "ops", label: "Ops crew · group · ops", short: "Ops" }];
    const { unmount } = render(<FormView doc={{ ...doc({ default: "sam" }), fields: [{ ...doc().fields[0], choices, default: "sam" }] }} onSubmit={vi.fn()} />);
    expect(box().value).toBe("Samantha Rivera (you)");
    expect(box().title).toBe("Samantha Rivera (you) · person · samantha-rivera · 2 buckets");
    await userEvent.click(box());
    expect(shown()).toEqual(["Samantha Rivera (you) · person · samantha-rivera · 2 buckets", "Ops crew · group · ops"]);
    await userEvent.click(screen.getByRole("option", { name: /Ops crew/ }));
    expect(box().value).toBe("Ops");
    unmount();
  });

  it("filters as the person types and sends the picked value", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({ default: "ana" })} onSubmit={sent} />);
    expect(box().value).toBe("Ana Diaz");
    expect(box().placeholder).toBe("Search people and groups");
    await userEvent.click(box());
    expect(shown()).toHaveLength(5);
    await userEvent.type(box(), "group");
    expect(shown()).toEqual(["Sales team · group · sales · 2 buckets", "Finance · group · finance", "Ops crew · group · ops"]);
    await userEvent.type(box(), " fin");
    expect(shown()).toEqual(["Finance · group · finance"]);
    await userEvent.click(screen.getByRole("option", { name: /Finance/ }));
    expect(box().value).toBe("Finance");
    expect(screen.queryByRole("listbox")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).toHaveBeenCalledWith({ owner: "finance" });
  });

  it("moves with the arrows, picks with Enter, closes with Escape", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc()} onSubmit={sent} />);
    await userEvent.click(box());
    await userEvent.type(box(), "person");
    await userEvent.keyboard("{ArrowDown}{Enter}");
    expect(box().value).toBe("Bo Lind");
    await userEvent.click(box());
    expect(screen.getByRole("listbox")).toBeTruthy();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(box().value).toBe("Bo Lind");
  });

  it("a press outside shuts the list, also when the box keeps the keyboard, and keeps the pick", async () => {
    render(<><p>Words beside the form</p><FormView doc={doc({ default: "ops" })} onSubmit={() => {}} onCancel={() => {}} /></>);
    await userEvent.click(box());
    fireEvent.pointerDown(screen.getAllByRole("option")[0]);
    expect(screen.getByRole("listbox")).toBeTruthy();
    fireEvent.pointerDown(screen.getByText("Words beside the form"));
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(document.activeElement).toBe(box());
    expect(box().value).toBe("Ops crew");
    await userEvent.click(box());
    expect(screen.getByRole("listbox")).toBeTruthy();
  });

  it("without allow_other says nothing matches and keeps the old pick", async () => {
    render(<FormView doc={doc({ default: "ops" })} onSubmit={() => {}} />);
    await userEvent.click(box());
    await userEvent.type(box(), "zzz");
    expect(screen.getByText(/Nothing matches/)).toBeTruthy();
    await userEvent.tab();
    expect(box().value).toBe("Ops crew");
  });

  it("with allow_other uses typed words that match nothing", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({ allow_other: true })} onSubmit={sent} />);
    await userEvent.click(box());
    await userEvent.type(box(), "marketing");
    await userEvent.click(screen.getByRole("option", { name: /Use “marketing”/ }));
    expect(box().value).toBe("marketing");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).toHaveBeenCalledWith({ owner: "marketing" });
    // Leaving the box after typing an exact value picks that choice.
    await userEvent.clear(box());
    await userEvent.type(box(), "SALES");
    await userEvent.tab();
    expect(box().value).toBe("Sales team");
  });

  it("a required search list left empty asks to be filled in", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc()} onSubmit={sent} />);
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByText("Fill this in.")).toBeTruthy();
  });

  it("a disabled choice is grey and said so; the arrows, Enter, a press and its typed name all pass it over", async () => {
    const sent = vi.fn();
    const off = { bo: true, ana: true, ops: true } as Record<string, boolean>;
    render(<FormView doc={doc({ choices: people.map((p) => (off[p.value] ? { ...p, disabled: true } : p)) })} onSubmit={sent} />);
    const marked = () => document.getElementById(box().getAttribute("aria-activedescendant") || "")?.textContent;
    await userEvent.click(box());
    expect(screen.getAllByRole("option").map((o) => o.getAttribute("aria-disabled"))).toEqual(["true", null, null, "true", "true"]);
    // The first and the last are grey: the mark starts on the second and stops on the third.
    expect(marked()).toMatch(/^Sales team/);
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(marked()).toMatch(/^Finance/);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(marked()).toMatch(/^Sales team/);
    await userEvent.click(screen.getByRole("option", { name: /Bo Lind/ }));
    expect(screen.getByRole("listbox")).toBeTruthy();
    expect(box().value).toBe("");
    await userEvent.type(box(), "bo lind");
    expect(shown()).toEqual(["Bo Lind · person · bo"]);
    expect(marked()).toBeUndefined();
    await userEvent.keyboard("{Enter}");
    expect(box().value).toBe("bo lind");
    await userEvent.clear(box());
    await userEvent.type(box(), "bo");
    await userEvent.tab();
    expect(box().value).toBe("");
    await userEvent.click(box());
    await userEvent.keyboard("{Enter}");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).toHaveBeenCalledWith({ owner: "sales" });
  });

  it("a disabled choice the form came with stays and is sent: the tool answers", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({ default: "bo", choices: people.map((p) => ({ ...p, disabled: p.value === "bo" })) })} onSubmit={sent} />);
    expect(box().value).toBe("Bo Lind");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).toHaveBeenCalledWith({ owner: "bo" });
  });

  it("matches every word in label or value", () => {
    expect(matches("sal 2", people[1])).toBe(true);
    expect(matches("sal fin", people[1])).toBe(false);
    expect(matches("", people[0])).toBe(true);
  });
});
