import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormView } from "./plugin-kit";
import type { FieldDef, PageDoc } from "@/lib/plugins";

// Contract section 4, "Form layout": a choice with one answer is filled in only when the form needs it or the tool starts with it.
const F = (f: Partial<FieldDef> & { key: string }): FieldDef => ({ label: f.key, kind: "text", ...f }) as FieldDef;
const ONE = { kind: "choice" as const, group: "Folders", choices: [{ value: "lake", label: "lake" }] };
const doc = (layout: Partial<FieldDef>): PageDoc => ({
  kind: "form", title: "New bucket", submit: { label: "Continue", plan: { action: "create" } },
  fields: [F({ key: "owner", label: "Owner", required: true, default: "crm", group: "Basics" }), F({ key: "layout", label: "Folder layout", ...ONE, ...layout })],
});
const TWO = { choices: [{ value: "lake", label: "lake" }, { value: "plain", label: "plain" }] };
const go = () => userEvent.click(screen.getByRole("button", { name: "Continue" }));

describe("a choice with one answer", () => {
  it("that is optional starts at None, is sent only once picked, and can go back to None", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({})} onSubmit={sent} />);
    const list = screen.getByLabelText("Folder layout (optional)");
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["None", "lake"]);
    expect(list).toHaveValue("");
    await go();
    expect(sent).toHaveBeenLastCalledWith({ owner: "crm" });
    await userEvent.selectOptions(list, "lake");
    await go();
    expect(sent).toHaveBeenLastCalledWith({ owner: "crm", layout: "lake" });
    await userEvent.selectOptions(list, "None");
    await go();
    expect(sent).toHaveBeenLastCalledWith({ owner: "crm" });
  });

  it("folded under More options, it says nothing until it is picked", async () => {
    render(<FormView doc={doc({ more: true })} onSubmit={() => {}} onCancel={() => {}} />);
    const more = screen.getByRole("button", { name: /More options/ });
    expect(screen.queryByTestId("more-summary")).toBeNull();
    await userEvent.click(more);
    await userEvent.selectOptions(screen.getByLabelText("Folder layout (optional)"), "lake");
    await userEvent.click(more);
    expect(screen.getByTestId("more-summary")).toHaveTextContent("Folder layout: lake");
  });

  it.each([
    ["required", { required: true }],
    ["with a starting answer", { default: "lake" }],
    ["required for another field's answer", { vary: { field: "owner", values: { crm: { required: true } } } }],
  ])("that is %s stays filled in", async (_, more) => {
    const sent = vi.fn();
    render(<FormView doc={doc(more)} onSubmit={sent} />);
    expect(screen.getByTestId("fixed-layout")).toHaveTextContent("lake");
    await go();
    expect(sent).toHaveBeenLastCalledWith({ owner: "crm", layout: "lake" });
  });

  it("only one left by another field's answer is not picked either", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({ ...TWO, vary: { field: "owner", values: { crm: { hide: ["plain"] } } } })} onSubmit={sent} />);
    expect(screen.getByLabelText("Folder layout (optional)")).toHaveValue("");
    await go();
    expect(sent).toHaveBeenLastCalledWith({ owner: "crm" });
  });
});

describe("an optional choice drawn as buttons", () => {
  it("can be cleared once one is picked, and the keyboard stays in it", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc(TWO)} onSubmit={sent} />);
    expect(screen.queryByRole("button", { name: "Clear folder layout" })).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "plain" }));
    await go();
    expect(sent).toHaveBeenLastCalledWith({ owner: "crm", layout: "plain" });
    await userEvent.click(screen.getByRole("button", { name: "Clear folder layout" }));
    expect(screen.queryByRole("button", { name: "Clear folder layout" })).toBeNull();
    for (const r of screen.getAllByRole("radio")) expect(r).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "lake" })).toHaveFocus();
    await go();
    expect(sent).toHaveBeenLastCalledWith({ owner: "crm" });
  });

  it.each([
    ["required", { required: true }],
    ["with a starting answer", { default: "lake" }],
    ["required for another field's answer", { vary: { field: "owner", values: { crm: { required: true } } } }],
    ["given a starting answer by another field", { vary: { field: "owner", values: { crm: { default: "lake" } } } }],
  ])("that is %s has no Clear", async (_, more) => {
    render(<FormView doc={doc({ ...TWO, ...more })} onSubmit={() => {}} />);
    await userEvent.click(screen.getByRole("radio", { name: "plain" }));
    expect(screen.queryByRole("button", { name: /Clear/ })).toBeNull();
  });
});
