import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormView, paired, settledFields } from "./plugin-kit";
import type { FieldDef, PageDoc } from "@/lib/plugins";

// Contract section 4, "Form layout": in a pop-up card, what is already answered folds under More options.
const F = (f: Partial<FieldDef> & { key: string }): FieldDef => ({ label: f.key, kind: "text", ...f }) as FieldDef;
const DOC: PageDoc = {
  kind: "form", title: "New thing",
  fields: [
    F({ key: "owner", label: "Owner", required: true, group: "Basics" }),
    F({ key: "scope", label: "Scope", kind: "choice", group: "Basics", default: "a", required: true,
      choices: [{ value: "a", label: "A long answer for the first choice" }, { value: "b", label: "B long answer for the second" }] }),
    F({ key: "env", label: "Environment", kind: "choice", group: "Basics", default: "dev", required: true,
      choices: [{ value: "dev", label: "dev" }, { value: "prod", label: "prod" }] }),
    F({ key: "region", label: "Region", group: "Basics", default: "r1" }),
    F({ key: "note", label: "Note", group: "Basics" }),
    F({ key: "level", label: "Level", kind: "choice", required: true, group: "Protection",
      choices: [{ value: "low", label: "low" }, { value: "high", label: "high" }] }),
    F({ key: "lock", label: "Lock", kind: "choice", required: true, default: "off", group: "Protection",
      choices: [{ value: "off", label: "Off" }, { value: "on", label: "On: kept for good (asks again)" }] }),
    F({ key: "fixed", label: "Copies", kind: "choice", required: true, group: "Protection", choices: [{ value: "2", label: "Two (always)" }] }),
    F({ key: "days", label: "Days", group: "Protection", pattern: "^[0-9]*$" }),
    F({ key: "keep", label: "Keep", kind: "choice", required: true, default: "30", group: "Protection", more: false,
      choices: [{ value: "30", label: "30 days" }, { value: "90", label: "90 days" }] }),
    F({ key: "tags", label: "Tags", kind: "list", pairs: true, group: "Tags", rows: [{ key: "Owner", from: "owner", locked: true }] }),
  ],
  submit: { label: "Show the plan", plan: { action: "create" } },
};

describe("folding what is already answered", () => {
  it("keeps the first section and what needs an answer; folds the rest, with its answers in one line", () => {
    render(<FormView doc={DOC} onSubmit={() => {}} onCancel={() => {}} />);
    for (const l of [/^Owner/, /^Region/, /^Keep/]) expect(screen.getByLabelText(l)).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Level" })).toBeInTheDocument();
    for (const l of [/^Note/, /^Days/]) expect(screen.queryByLabelText(l)).toBeNull();
    expect(screen.queryByRole("radiogroup", { name: "Lock" })).toBeNull();
    expect(screen.queryByTestId("fixed-fixed")).toBeNull();
    expect(screen.getByRole("button", { name: /More options/ })).toHaveTextContent("5");
    expect(screen.getByTestId("more-summary")).toHaveTextContent("Lock: Off · Copies: Two · Tags: Owner");
  });

  it("opens More options when a folded field has a problem, and sends folded answers", async () => {
    const sent = vi.fn();
    const { rerender } = render(<FormView doc={DOC} onSubmit={sent} onCancel={() => {}} />);
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    await userEvent.click(screen.getByRole("radio", { name: "high" }));
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ lock: "off", fixed: "2", owner: "crm", level: "high" }));
    rerender(<FormView doc={DOC} onSubmit={sent} onCancel={() => {}} problems={{ days: "a number of days" }} />);
    expect(screen.getByRole("button", { name: /More options/ })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText(/^Days/)).toBeInTheDocument();
    expect(screen.queryByTestId("more-summary")).toBeNull();
  });

  it("folds nothing on a page, or in a form of one section", () => {
    render(<FormView doc={DOC} onSubmit={() => {}} />);
    expect(screen.getByLabelText(/^Note/)).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Lock" })).toBeInTheDocument();
    expect(settledFields(DOC.fields!.slice(0, 5).map((f) => ({ ...f, group: undefined })), {})).toEqual(new Set());
  });

  it("key and value rows the person must fill in, and fields that follow another answer, stay", () => {
    const rows = F({ key: "tags", kind: "list", pairs: true, group: "T", rows: [{ key: "Team", locked: true }] });
    const vary = F({ key: "v", group: "T", default: "x", vary: { field: "owner", values: {} } });
    const out = settledFields([DOC.fields![0], rows, vary], { tags: [{ id: 1, key: "Team", value: "", locked: true }], v: "x" });
    expect(out).toEqual(new Set());
  });

  it("puts a lone short field's partner beside it when a wide one follows", () => {
    const [owner, scope, env, region] = DOC.fields!;
    expect(paired([owner, scope, env, region, F({ key: "x" })]).map((f) => f.key)).toEqual(["owner", "x", "scope", "env", "region"]);
    expect(paired([owner, scope, env, region]).map((f) => f.key)).toEqual(["owner", "scope", "env", "region"]);
    render(<FormView doc={DOC} onSubmit={() => {}} onCancel={() => {}} />);
    const basics = screen.getByRole("region", { name: "Basics" });
    expect(within(basics).getAllByText(/^(Owner|Region|Scope|Environment)/).map((e) => e.textContent?.replace(/ \(optional\)/, "")))
      .toEqual(["Owner", "Scope", "Environment", "Region"]);   // Environment and Region already share a row
  });
});
