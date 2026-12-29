import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DetailView, FormView, isWide, previewField, sections } from "./plugin-kit";
import type { FieldDef, PageDoc } from "@/lib/plugins";

// Contract section 4, "Form layout": name preview, chips, groups, two columns, More options, footer; grouped facts.
const F = (f: Partial<FieldDef> & { key: string }): FieldDef => ({ label: f.key, kind: "text", ...f }) as FieldDef;
const DOC: PageDoc = {
  kind: "form", title: "New bucket", line: "Every bucket gets the fixed guardrails.",
  chips: ["Public access blocked", { label: "TLS only", details: "plain HTTP refused" }],
  fields: [
    F({ key: "owner", label: "Owner", required: true, group: "Who" }),
    F({ key: "scope", label: "Project or Personal", kind: "choice", group: "Who", default: "project",
      choices: [{ value: "project", label: "Project: for a project or team" }, { value: "personal", label: "Personal: just for the owner" }] }),
    F({ key: "env", label: "Environment", kind: "choice", group: "Where and what", default: "dev",
      choices: [{ value: "dev", label: "dev" }, { value: "prod", label: "prod" }] }),
    F({ key: "versioning", label: "Versioning", kind: "choice", required: true, group: "Protection", group_line: "Old versions are kept.",
      choices: [{ value: "on", label: "On (every managed bucket)" }] }),
    F({ key: "lock_days", label: "Lock days", group: "Protection", more: true, required: true }),
    F({ key: "folders", label: "Folders", kind: "list", more: true }),
    F({ key: "name", label: "Bucket name", suggest: "{owner}-{env}-use1" }),
  ],
  submit: { label: "Show the plan", plan: { action: "create" } },
};

describe("form layout", () => {
  it("draws the suggested name big at the top with Edit, and chips in place of the line", async () => {
    render(<FormView doc={DOC} onSubmit={() => {}} />);
    const box = screen.getByTestId("name-preview");
    expect(box.textContent).toContain("-dev-use1");
    expect(screen.queryByLabelText(/^Bucket name/)).toBeNull();
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    expect(box.textContent).toContain("crm-dev-use1");
    expect(within(screen.getByRole("list", { name: "Always on" })).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByText("Every bucket gets the fixed guardrails.")).toBeNull();
    await userEvent.click(within(box).getByRole("button", { name: "Edit" }));
    const name = screen.getByLabelText(/^Bucket name/) as HTMLInputElement;
    expect(name.value).toBe("crm-dev-use1");
  });

  it("puts fields under their group headings, short ones two to a row", () => {
    render(<FormView doc={DOC} onSubmit={() => {}} />);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Who", "Where and what", "Protection"]);
    expect(screen.getByText("Old versions are kept.")).toBeInTheDocument();
    expect(isWide(DOC.fields![1])).toBe(true);
    expect(isWide(DOC.fields![2])).toBe(false);
    expect(isWide(DOC.fields![5])).toBe(true);
    expect(isWide({ ...DOC.fields![2], width: "full" })).toBe(true);
    expect(sections(DOC.fields!.slice(0, 4)).map((s) => s.group)).toEqual(["Who", "Where and what", "Protection"]);
  });

  it("draws a one-answer choice as a fixed chip and sends its value", async () => {
    const sent = vi.fn();
    render(<FormView doc={{ ...DOC, fields: DOC.fields!.filter((f) => f.key !== "lock_days") }} onSubmit={sent} />);
    expect(screen.getByTestId("fixed-versioning")).toHaveTextContent("On (every managed bucket)");
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ versioning: "on", owner: "crm", name: "crm-dev-use1" }));
  });

  it("folds rare fields under More options, and opens it when one needs filling in", async () => {
    const sent = vi.fn();
    render(<FormView doc={DOC} onSubmit={sent} />);
    expect(screen.queryByLabelText(/^Folders/)).toBeNull();
    const more = screen.getByRole("button", { name: /More options/ });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await userEvent.type(screen.getByLabelText(/^Owner/), "crm");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).not.toHaveBeenCalled();
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByLabelText(/^Lock days/)).toBeInTheDocument();
    expect(screen.getByText("Fill this in.")).toBeInTheDocument();
  });

  it("in a pop-up card: Cancel left, the submit button right, in one footer", async () => {
    const cancel = vi.fn();
    render(<FormView doc={DOC} onSubmit={() => {}} onCancel={cancel} />);
    const foot = screen.getByTestId("form-footer");
    expect(within(foot).getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Show the plan"]);
    await userEvent.click(within(foot).getByRole("button", { name: "Cancel" }));
    expect(cancel).toHaveBeenCalled();
  });

  it("a form without hints looks as before; preview: false keeps the name a plain field", () => {
    expect(previewField([F({ key: "n", suggest: "{a}", preview: false })])).toBeUndefined();
    render(<FormView doc={{ kind: "form", title: "T", line: "Plain line.", fields: [F({ key: "a", label: "A" }), F({ key: "n", label: "N", suggest: "{a}", preview: false })] }} onSubmit={() => {}} />);
    expect(screen.getByText("Plain line.")).toBeInTheDocument();
    expect(screen.queryByTestId("name-preview")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    expect(screen.getByLabelText(/^N/)).toBeInTheDocument();
  });

  it("help under every field has two lines: what fits is whole with no more, longer help is cut with more", async () => {
    // Without layout two lines are 140 letters (HELP_TWO_LINES); the browser tests measure the real lines.
    const two = "Who is responsible for the data: a person or group, or type a short name like sales. It goes on the Owner tag";   // over one line, under two
    const three = "Total size and the kettle's check first, then six cards; cards and chips on the other tabs. Off: the older layout. It counts only while the tiles and pop-ups are switched on as well.";
    expect(two.length).toBeGreaterThan(70);
    expect(two.length).toBeLessThanOrEqual(140);
    expect(three.length).toBeGreaterThan(140);
    // Every kind that shows help under itself, none of them asking for two lines.
    const kinds: Partial<FieldDef>[] = [{ kind: "text" }, { kind: "number" }, { kind: "list" }, { kind: "choices", choices: [{ value: "x", label: "X" }] },
      { kind: "choice", choices: [{ value: "x", label: "X" }, { value: "y", label: "Y" }] },
      { kind: "choice", choices: ["p", "q", "r", "s", "t"].map((v) => ({ value: v, label: v })) },
      { kind: "choice", search: true, choices: [{ value: "x", label: "X" }] }];
    render(<FormView doc={{ kind: "form", title: "T", fields: [
      ...kinds.map((k, n) => F({ key: "w" + n, label: "Whole " + n, help: two, ...k })),
      ...kinds.map((k, n) => F({ key: "c" + n, label: "Cut " + n, help: three, ...k })),
      F({ key: "b", label: "B", help: "Short help" })] }} onSubmit={() => {}} />);
    for (const n of kinds.keys()) {
      const whole = document.getElementById(`pf-w${n}-help`)!, cut = document.getElementById(`pf-c${n}-help`)!;
      expect(whole.firstElementChild, "kind " + n).toHaveClass("line-clamp-2");
      expect(whole.firstElementChild).not.toHaveClass("truncate");
      expect(whole.firstElementChild).toHaveTextContent(two);
      expect(within(whole).queryByRole("button"), "kind " + n + ": two lines fit, no more").toBeNull();
      expect(cut.firstElementChild, "kind " + n).toHaveClass("line-clamp-2");
      expect(within(cut).getByRole("button", { name: "more" })).toHaveAttribute("aria-expanded", "false");
    }
    expect(screen.getAllByRole("button", { name: "more" })).toHaveLength(kinds.length);
    expect(within(document.getElementById("pf-b-help")!).queryByRole("button")).toBeNull();
    // "more" opens the whole text and "less" cuts it again.
    const first = document.getElementById("pf-c0-help")!;
    await userEvent.click(within(first).getByRole("button", { name: "more" }));
    expect(within(first).getByRole("button", { name: "less" })).toHaveAttribute("aria-expanded", "true");
    expect(first.firstElementChild).not.toHaveClass("line-clamp-2");
    expect(first.firstElementChild).toHaveTextContent(three);
    expect(screen.getAllByRole("button", { name: "more" })).toHaveLength(kinds.length - 1);
    await userEvent.click(within(first).getByRole("button", { name: "less" }));
    expect(first.firstElementChild).toHaveClass("line-clamp-2");
  });

  it("the line under a group's heading keeps one line with more", () => {
    const line = "Who is responsible for the data: a person or group, or type a short name like sales. It goes on the Owner tag";
    render(<FormView doc={{ kind: "form", title: "T", fields: [F({ key: "a", label: "A", group: "Owner", group_line: line }), F({ key: "b", label: "B", group: "Owner" })] }} onSubmit={() => {}} />);
    expect(screen.getByText(line)).toHaveClass("truncate");
    expect(screen.getAllByRole("button", { name: "more" })).toHaveLength(1);
  });

  it("a section of one field does not say its heading twice; the label stays for screen readers", () => {
    render(<FormView doc={{ kind: "form", title: "T", fields: [
      F({ key: "a", label: "A", group: "Basics" }), F({ key: "b", label: "Region", group: "Basics" }),
      F({ key: "t", label: "Tags", group: "Tags" }),
    ] }} onSubmit={() => {}} />);
    expect(screen.getByLabelText(/^Tags/, { selector: "input" })).toBeInTheDocument();
    expect(document.querySelector('label[for="pf-t"]')).toHaveClass("sr-only");
    expect(document.querySelector('label[for="pf-b"]')).not.toHaveClass("sr-only");
  });
});

describe("grouped facts", () => {
  it("draws facts with a group under its title in their own block", () => {
    render(<DetailView run={() => {}} doc={{ kind: "detail", title: "b", facts: [
      { label: "Region", value: "us-east-1" },
      { label: "Versioning", value: "on", group: "Data protection", group_line: "Kept versions." },
      { label: "Object lock", value: "off", group: "Data protection", details: "can be turned on later" },
    ] }} />);
    const g = screen.getByRole("region", { name: "Data protection" });
    expect(within(g).getByRole("heading", { name: "Data protection" })).toBeInTheDocument();
    expect(within(g).getByText("Kept versions.")).toBeInTheDocument();
    expect(within(g).getByText("Object lock")).toBeInTheDocument();
    expect(within(g).queryByText("Region")).toBeNull();
  });
});

describe("form layout fixes", () => {
  const SCOPED: PageDoc = {
    kind: "form", title: "New bucket",
    fields: [
      F({ key: "scope", label: "Project or Personal", kind: "choice", default: "personal",
        choices: [{ value: "project", label: "Project" }, { value: "personal", label: "Personal" }] }),
      F({ key: "project", label: "Project", default: "sam-rivera",
        vary: { field: "scope", values: {
          project: { label: "Project", help: "The project's short name", placeholder: "project", default: "", required: true },
          personal: { label: "Your short name", help: "Your short name", placeholder: "your-name", default: "sam-rivera" } } } }),
      F({ key: "env", label: "Environment", kind: "choice", default: "dev", choices: [{ value: "dev", label: "dev" }, { value: "prod", label: "prod" }] }),
      F({ key: "name", label: "Bucket name", suggest: "{project}-{env}-use1" }),
    ],
    submit: { label: "Show the plan", plan: { action: "create" } },
  };

  it("labels and prefills a field by another field's answer, and keeps what the person typed", async () => {
    const sent = vi.fn();
    render(<FormView doc={SCOPED} onSubmit={sent} />);
    const box = screen.getByLabelText(/^Your short name/) as HTMLInputElement;
    expect(box.value).toBe("sam-rivera");
    expect(screen.getByTestId("name-preview").textContent).toContain("sam-rivera-dev-use1");
    await userEvent.click(screen.getByRole("radio", { name: "Project" }));
    const project = screen.getByRole("textbox", { name: /^Project$/ }) as HTMLInputElement;   // required while Project is picked
    expect(project.value).toBe("");
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByText("Fill this in.")).toBeInTheDocument();
    await userEvent.type(project, "crm");
    await userEvent.click(screen.getByRole("radio", { name: "Personal" }));
    expect((screen.getByLabelText(/^Your short name/) as HTMLInputElement).value).toBe("crm");   // typed: kept
    await userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
    expect(sent).toHaveBeenCalledWith(expect.objectContaining({ scope: "personal", project: "crm", name: "crm-dev-use1" }));
  });

  it("shows a blank part of the name as a grey stand-in word, never a bare dash", async () => {
    render(<FormView doc={SCOPED} onSubmit={() => {}} />);
    await userEvent.click(screen.getByRole("radio", { name: "Project" }));
    const preview = screen.getByTestId("name-preview");
    const empty = preview.querySelector("[data-empty]");
    expect(empty?.textContent).toBe("project");
    expect(preview.textContent).toContain("project-dev-use1");
    await userEvent.type(screen.getByRole("textbox", { name: /^Project$/ }), "crm");
    expect(preview.querySelector("[data-empty]")).toBeNull();
    expect(preview.textContent).toContain("crm-dev-use1");
  });
});
