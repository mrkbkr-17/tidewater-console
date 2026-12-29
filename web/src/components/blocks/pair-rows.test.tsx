import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormView } from "./plugin-kit";
import { sendRows, startRows } from "./form-kit";

// Contract section 4, "Key and value rows": a list field with pairs: true (first user: Tidewater S3's Tags).
const owners = [{ value: "ana", label: "Ana" }, { value: "sales", label: "Sales team" }];
const tags = (extra: Record<string, unknown> = {}) => ({
  key: "tags", label: "Tags", kind: "list" as const, pairs: true, default: "cost-center=", help: "One per line, like env=dev.",
  hint: "A tag is a label like project = crm. Value can be left empty.", add_label: "Add tag", key_label: "Key", value_label: "Value",
  quick_keys: ["project", "env", "owner", "cost-center"],
  rows: [{ key: "Owner", value: "", locked: true, from: "owner" }, { key: "cost-center", value: "", locked: true }],
  ...extra,
});
const doc = (extra: Record<string, unknown> = {}, owner: unknown = "ana") => ({
  kind: "form" as const, title: "New bucket",
  fields: [{ key: "owner", label: "Owner", kind: "choice" as const, choices: owners, default: owner }, tags(extra)],
});
const keys = () => screen.getAllByRole("textbox", { name: /^Key \d/ }).map((b) => (b as HTMLInputElement).value);
const plan = () => userEvent.click(screen.getByRole("button", { name: "Show the plan" }));

describe("key and value rows", () => {
  it("draws locked rows, the hint, quick picks; Owner follows the Owner field", async () => {
    render(<FormView doc={doc()} onSubmit={() => {}} />);
    expect(screen.getByRole("group", { name: "Tags" })).toBeTruthy();
    expect(keys()).toEqual(["Owner", "cost-center"]);
    expect((screen.getByRole("textbox", { name: "Key 1" }) as HTMLInputElement).readOnly).toBe(true);
    const owner = screen.getByRole("textbox", { name: /Value 1 \(Owner\), set by the Owner field/ }) as HTMLInputElement;
    expect(owner.value).toBe("ana");
    expect(owner.readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: /Remove Owner/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Remove cost-center/ })).toBeNull();
    expect(screen.getByText(/A tag is a label like project = crm/)).toBeTruthy();
    expect(screen.queryByText(/One per line/)).toBeNull();
    // owner and cost-center are rows already (any case), so only project and env are offered.
    expect(screen.getAllByRole("button", { name: /^Add tag: / }).map((b) => b.textContent)).toEqual(["project", "env"]);
    await userEvent.click(screen.getByRole("radio", { name: "Sales team" }));
    expect((screen.getByRole("textbox", { name: /Value 1 \(Owner\)/ }) as HTMLInputElement).value).toBe("sales");
  });

  it("adds, fills, removes and sends rows as key and value, dropping empty ones", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc()} onSubmit={sent} />);
    await userEvent.type(screen.getByRole("textbox", { name: /Value 2 \(cost-center\)/ }), "cc-42");
    await userEvent.click(screen.getByRole("button", { name: "Add tag: project" }));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: /Value 3 \(project\)/ }));
    await userEvent.keyboard("crm");
    expect(screen.queryByRole("button", { name: "Add tag: project" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    expect(document.activeElement).toBe(screen.getByRole("textbox", { name: "Key 4" }));
    await userEvent.keyboard("test");
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));   // left empty: dropped
    await userEvent.click(screen.getByRole("button", { name: "Add tag" }));
    await userEvent.type(screen.getByRole("textbox", { name: "Key 6" }), "gone");
    await userEvent.click(screen.getByRole("button", { name: "Remove gone" }));
    expect(keys()).toEqual(["Owner", "cost-center", "project", "test", ""]);
    await plan();
    expect(sent).toHaveBeenCalledWith({ owner: "ana", tags: [
      { key: "Owner", value: "ana" }, { key: "cost-center", value: "cc-42" }, { key: "project", value: "crm" }, { key: "test", value: "" }] });
  });

  it("a locked row with allowed values is a list to pick from", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({ rows: [{ key: "env", value: "", locked: true, choices: ["dev", "prod"] }] })} onSubmit={sent} />);
    await userEvent.selectOptions(screen.getByRole("combobox", { name: /Value 1 \(env\)/ }), "prod");
    await plan();
    expect(sent).toHaveBeenCalledWith({ owner: "ana", tags: [{ key: "env", value: "prod" }] });
  });

  it("with no rows left still sends an empty list, and shows the tool's problem on the field", async () => {
    const sent = vi.fn();
    render(<FormView doc={{ kind: "form", title: "Change", fields: [tags({ key: "own_tags", rows: [{ key: "env", value: "dev" }] })] }}
      onSubmit={sent} problems={{ own_tags: "please fill in cost-center: it is a required tag" }} />);
    expect(screen.getByText("Please fill in cost-center: it is a required tag.")).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Remove env" }));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Add tag" }));
    await plan();
    expect(sent).toHaveBeenCalledWith({ own_tags: [] });
  });

  it("a row from an empty field keeps its own value box", async () => {
    render(<FormView doc={doc({}, "")} onSubmit={() => {}} />);
    const box = screen.getByRole("textbox", { name: "Value 1 (Owner)" }) as HTMLInputElement;
    expect(box.readOnly).toBe(false);
  });

  it("a required field with no rows asks to be filled in", async () => {
    const sent = vi.fn();
    render(<FormView doc={{ kind: "form", title: "T", fields: [tags({ rows: [], required: true })] }} onSubmit={sent} />);
    await plan();
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByText("Fill this in.")).toBeTruthy();
  });

  it("starts from the text default when no rows are sent", () => {
    const rows = startRows(undefined, "env=dev\ntest, a=b=c");
    expect(rows.map((r) => [r.key, r.value])).toEqual([["env", "dev"], ["test", ""], ["a", "b=c"]]);
    expect(sendRows(rows, {})).toEqual([{ key: "env", value: "dev" }, { key: "test", value: "" }, { key: "a", value: "b=c" }]);
  });

  it("a plain list without pairs is still one text box", () => {
    render(<FormView doc={{ kind: "form", title: "T", fields: [{ key: "tags", label: "Tags", kind: "list", default: "env=dev" }] }} onSubmit={() => {}} />);
    expect((screen.getByRole("textbox") as HTMLInputElement).value).toBe("env=dev");
    expect(screen.queryByRole("button", { name: "Add tag" })).toBeNull();
  });
});
