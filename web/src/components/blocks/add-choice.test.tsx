import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormView } from "./plugin-kit";
import type { FieldDef, PageDoc } from "@/lib/plugins";

// Contract section 4, "A pull-down that takes a new answer" (first user:
// Tidewater S3's Project). A stand-in New bucket form with made-up names. Drawn only where the tool sends `other` beside
// `allow_other`: here an empty one, so the console's own words show.
const PROJECT: FieldDef = {
  key: "project", label: "Project", kind: "choice", required: true, allow_other: true, other: {}, pattern: "^[a-z][a-z0-9-]*$", default: "alex-rivera",
  help: "Starts the bucket's name. The list is the projects your buckets already use.",
  choices: [{ value: "alex-rivera", label: "Personal: just for you (alex-rivera)", short: "alex-rivera" },
    { value: "crm", label: "crm" }, { value: "finance", label: "finance" }, { value: "web-shop", label: "web-shop" }],
};
const doc = (project: Partial<FieldDef> = {}): PageDoc => ({
  kind: "form", title: "New bucket",
  fields: [{ ...PROJECT, ...project } as FieldDef,
    { key: "env", label: "Environment", kind: "choice", default: "dev", choices: [{ value: "dev", label: "dev" }, { value: "prod", label: "prod" }] },
    { key: "name", label: "Bucket name", kind: "text", suggest: "{project}-{env}-files" }],
  submit: { label: "Show the plan", plan: { action: "create" } },
});
const list = () => screen.getByLabelText("Project") as HTMLSelectElement;
const entries = () => [...list().options].map((o) => o.textContent);
const name = () => screen.getByTestId("name-preview").textContent;
const show = () => userEvent.click(screen.getByRole("button", { name: "Show the plan" }));
const openBox = async (label = "New project") => {
  await userEvent.selectOptions(list(), "__other");
  return screen.getByLabelText(label) as HTMLInputElement;
};

describe("a pull-down that takes a new answer (allow_other with other)", () => {
  it("ends with Add a new project…, which opens a text box with Add; the name card follows once it is added", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc()} onSubmit={sent} />);
    expect(entries()).toEqual(["Choose…", "Personal: just for you (alex-rivera)", "crm", "finance", "web-shop", "＋ Add a new project…"]);
    expect(screen.queryByText("Other…")).toBeNull();
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(name()).toContain("alex-rivera-dev-files");
    const box = await openBox();
    expect(box).toHaveFocus();
    await userEvent.type(box, "billing");
    // Until Add the earlier pick stands.
    expect(name()).toContain("alex-rivera-dev-files");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.queryByLabelText("New project")).toBeNull();
    expect(list().value).toBe("billing");
    expect(list()).toHaveFocus();
    expect(entries()).toEqual(["Choose…", "Personal: just for you (alex-rivera)", "crm", "finance", "web-shop", "billing", "＋ Add a new project…"]);
    expect(name()).toContain("billing-dev-files");
    await show();
    expect(sent).toHaveBeenCalledWith({ project: "billing", env: "dev", name: "billing-dev-files" });
  });

  it("Enter adds without sending the form; Escape goes back to the earlier pick", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc()} onSubmit={sent} />);
    await userEvent.type(await openBox(), "ops{Enter}");
    expect(sent).not.toHaveBeenCalled();
    expect(list().value).toBe("ops");
    await userEvent.type(await openBox(), "never{Escape}");
    expect(screen.queryByLabelText("New project")).toBeNull();
    expect(list().value).toBe("ops");
    expect(list()).toHaveFocus();
    expect(name()).toContain("ops-dev-files");
    // The added name stays in the list when another is picked.
    await userEvent.selectOptions(list(), "crm");
    expect(name()).toContain("crm-dev-files");
    expect(entries()).toContain("ops");
    expect(entries()).not.toContain("never");
  });

  it("words that do not fit the pattern are said in red and not added; capitals are made small when that is all it takes", async () => {
    render(<FormView doc={doc()} onSubmit={vi.fn()} />);
    const box = await openBox();
    await userEvent.type(box, "9 lives");
    await userEvent.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByText("That cannot be used as a project.")).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");
    expect(box).toHaveAccessibleDescription("That cannot be used as a project.");
    expect(box).toHaveFocus();
    expect(name()).toContain("alex-rivera-dev-files");
    expect(entries()).not.toContain("9 lives");
    await userEvent.clear(box);
    expect(screen.queryByText("That cannot be used as a project.")).toBeNull();
    await userEvent.type(box, " Sales {Enter}");
    expect(list().value).toBe("sales");
    expect(name()).toContain("sales-dev-files");
  });

  it("the tool's own words (other) name the entry, the box, its hint, its help and its refusal", async () => {
    render(<FormView doc={doc({ other: { entry: "Start another project…", label: "New project's short name", placeholder: "like crm",
      help: "Lower-case letters, digits and dashes. It starts the bucket's name.",
      wrong: "Use lower-case letters, digits and dashes, starting with a letter. For example: crm" } })} onSubmit={vi.fn()} />);
    expect(entries().at(-1)).toBe("＋ Start another project…");
    expect(screen.getByText(/The list is the projects your buckets already use/)).toBeInTheDocument();
    const box = await openBox("New project's short name");
    expect(box.placeholder).toBe("like crm");
    // The box's help stands in for the field's while it is open, and the field's comes back after.
    expect(screen.getByText("Lower-case letters, digits and dashes. It starts the bucket's name.")).toBeInTheDocument();
    expect(screen.queryByText(/The list is the projects your buckets already use/)).toBeNull();
    await userEvent.type(box, "_x{Enter}");
    expect(screen.getByText("Use lower-case letters, digits and dashes, starting with a letter. For example: crm.")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.getByText(/The list is the projects your buckets already use/)).toBeInTheDocument();
    expect(list().value).toBe("alex-rivera");
  });

  it("leaving the box: with a name in it the name is added and sent, empty it goes back, a wrong one goes to the tool to refuse", async () => {
    const sent = vi.fn();
    const { unmount } = render(<FormView doc={doc()} onSubmit={sent} />);
    await userEvent.type(await openBox(), "billing");
    await show();
    expect(sent).toHaveBeenLastCalledWith({ project: "billing", env: "dev", name: "billing-dev-files" });
    expect(list().value).toBe("billing");
    await openBox();
    await userEvent.click(screen.getByRole("radio", { name: "prod" }));
    expect(screen.queryByLabelText("New project")).toBeNull();
    expect(list().value).toBe("billing");
    await userEvent.type(await openBox(), "No Good!");
    await show();
    // Never the earlier pick while another name is in the box: the tool's own check answers.
    expect(sent).toHaveBeenLastCalledWith({ project: "No Good!", env: "prod", name: "No Good!-prod-files" });
    expect(screen.getByText("That cannot be used as a project.")).toBeInTheDocument();
    unmount();
  });

  it.each([["", {}], [" on a calm form", { look: "calm" as const }]])("one press on another field is enough after typing a name: nothing moves while the button is down%s", async (_, look) => {
    const user = userEvent.setup();
    render(<FormView doc={{ ...doc(), ...look }} onSubmit={vi.fn()} />);
    await user.selectOptions(screen.getByLabelText(/^Project/), "__other");
    await user.type(screen.getByLabelText("New project"), "billing");
    const prod = screen.getByRole("radio", { name: "prod" }), before = document.body.innerHTML;
    await user.pointer({ keys: "[MouseLeft>]", target: prod });
    // Long enough for anything that does not wait for the button to come up.
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByLabelText("New project")).toHaveValue("billing");
    expect(document.body.innerHTML).toBe(before);
    await user.pointer({ keys: "[/MouseLeft]", target: prod });
    expect(prod).toBeChecked();
    expect(screen.queryByLabelText("New project")).toBeNull();
    expect(screen.getByLabelText(/^Project/)).toHaveValue("billing");
    expect(name()).toContain("billing-prod-files");
  });

  it("typing a name that is already in the list picks that one; a required field left on Add a new… still asks", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({ default: undefined })} onSubmit={sent} />);
    expect(list().value).toBe("");
    await openBox();
    await show();
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByText("Fill this in.")).toBeInTheDocument();
    await userEvent.type(await openBox(), "CRM{Enter}");
    expect(list().value).toBe("crm");
    expect(entries().filter((e) => e === "crm")).toHaveLength(1);
  });

  it("an answer the form came with that is not in the list is shown picked, not lost", () => {
    render(<FormView doc={doc({ default: "old-site" })} onSubmit={vi.fn()} />);
    expect(list().value).toBe("old-site");
    expect(entries()).toContain("old-site");
    expect(name()).toContain("old-site-dev-files");
  });

  it("a label of several words reads as a sentence, and a field with no pattern takes any words", async () => {
    const sent = vi.fn();
    render(<FormView doc={{ kind: "form", title: "T", fields: [{ key: "sc", label: "AWS Storage class", kind: "choice", allow_other: true, other: {},
      choices: ["a", "b", "c", "d", "e"].map((v) => ({ value: v, label: v })) }], submit: { label: "Show the plan", plan: { action: "x" } } }} onSubmit={sent} />);
    const pick = screen.getByLabelText("AWS Storage class (optional)") as HTMLSelectElement;
    expect([...pick.options].at(-1)!.textContent).toBe("＋ Add a new AWS storage class…");
    await userEvent.selectOptions(pick, "__other");
    await userEvent.type(screen.getByLabelText("New AWS storage class"), "Deep Cold{Enter}");
    await show();
    expect(sent).toHaveBeenCalledWith({ sc: "Deep Cold" });
  });

  // The hint is `other`. Every pull-down with `allow_other` alone (in Tidewater S3: Region,
  // "Delete files after", Storage class, "Who") keeps "Other…" with its plain box, and what is typed is the value at once.
  it("allow_other alone keeps Other…: a plain text box, no Add, the typed words sent as they are", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({ other: undefined })} onSubmit={sent} />);
    expect(entries()).toEqual(["Choose…", "Personal: just for you (alex-rivera)", "crm", "finance", "web-shop", "Other…"]);
    expect(screen.queryByText(/Add a new/)).toBeNull();
    await userEvent.selectOptions(list(), "__other");
    expect(list().value).toBe("__other");
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(screen.queryByLabelText("New project")).toBeNull();
    const own = screen.getByLabelText("Project: your own value") as HTMLInputElement;
    // The list and the box under it, nothing else; no pattern is read here (the tool checks).
    expect([...list().parentElement!.children].map((c) => c.tagName)).toEqual(["SELECT", "INPUT"]);
    await userEvent.type(own, " Has Spaces");
    expect(name()).toContain("Has Spaces-dev-files");
    await show();
    expect(sent).toHaveBeenCalledWith({ project: "Has Spaces", env: "dev", name: "Has Spaces-dev-files" });
    expect(entries().at(-1)).toBe("Other…");
  });

  it("allow_other alone with an answer the form came with shows it in the Other… box", () => {
    render(<FormView doc={doc({ other: undefined, default: "old-site" })} onSubmit={vi.fn()} />);
    expect(list().value).toBe("__other");
    expect((screen.getByLabelText("Project: your own value") as HTMLInputElement).value).toBe("old-site");
  });

  it("other without allow_other adds nothing: a plain pull-down", () => {
    render(<FormView doc={doc({ allow_other: undefined, choices: [...PROJECT.choices!, { value: "hr", label: "hr" }] })} onSubmit={vi.fn()} />);
    expect(entries()).toEqual(["Choose…", "Personal: just for you (alex-rivera)", "crm", "finance", "web-shop", "hr"]);
  });

  it("a pull-down without allow_other is drawn as before: its choices, no last entry, no box", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({ allow_other: undefined, other: undefined, choices: [...PROJECT.choices!, { value: "hr", label: "hr" }] })} onSubmit={sent} />);
    expect(entries()).toEqual(["Choose…", "Personal: just for you (alex-rivera)", "crm", "finance", "web-shop", "hr"]);
    const field = list().parentElement!.parentElement!;
    expect([...list().parentElement!.children].map((c) => c.tagName)).toEqual(["SELECT"]);
    expect(within(field).queryByRole("button", { name: "Add" })).toBeNull();
    await userEvent.selectOptions(list(), "hr");
    await show();
    expect(sent).toHaveBeenCalledWith({ project: "hr", env: "dev", name: "hr-dev-files" });
  });
});
