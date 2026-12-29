import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { FormView } from "./plugin-kit";
import { forgetDrafts } from "@/lib/drafts";
import { cleanPage } from "@/lib/page-shape";
import type { FieldDef, PageDoc } from "@/lib/plugins";

// Contract section 4, "A calmer form" (`look: "calm"`). A stand-in form with made-up fields; no tool is asked.
const F = (f: Partial<FieldDef> & { key: string }): FieldDef => ({ label: f.key, kind: "text", ...f }) as FieldDef;
const PROJECT = F({ key: "project", label: "Project", kind: "choice", required: true, allow_other: true, default: "ana", pattern: "^[a-z][a-z0-9-]*$",
  missing: "Please name the project, like crm.", other: { label: "New project's short name", wrong: "Use lower-case letters, digits and dashes. For example: crm" },
  choices: [{ value: "ana", label: "Personal (ana)" }, { value: "crm", label: "crm" }] });
const FIELDS: FieldDef[] = [
  F({ key: "name", label: "Thing name", required: true, suggest: "{project}-files", pattern: "^[a-z][a-z0-9-]{2,}$", wrong: "Use lower-case letters for the name." }),
  PROJECT,
  F({ key: "steps", label: "Steps", required: true, pattern: "^[A-Z]+:[0-9]+$", missing: "Enter at least one step, like COLD:30.", wrong: "Write a step like COLD:30." }),
  F({ key: "note", label: "Note" }),
];
const doc = (more: Partial<PageDoc> = {}, fields = FIELDS): PageDoc => ({ kind: "form", title: "New thing", look: "calm", fields, submit: { label: "Continue", plan: { action: "create" } }, ...more });
const press = (name: string | RegExp) => userEvent.click(screen.getByRole("button", { name }));
const top = () => screen.queryByTestId("form-fix");

describe("a calm form says what is missing and how to fix it", () => {
  it("checks a field once it is left, not before, and the message goes as soon as the answer is right", async () => {
    render(<FormView doc={doc()} onSubmit={() => {}} />);
    const steps = screen.getByLabelText(/^Steps/);
    await userEvent.type(steps, "cold");
    expect(screen.queryByText("Write a step like COLD:30.")).toBeNull();
    await userEvent.tab();
    expect(await screen.findByText("Write a step like COLD:30.")).toBeInTheDocument();
    expect(steps).toHaveAttribute("aria-invalid", "true");
    await userEvent.clear(steps);
    expect(screen.getByText("Enter at least one step, like COLD:30.")).toBeInTheDocument();
    await userEvent.type(steps, "COLD:30");
    expect(steps).not.toHaveAttribute("aria-invalid");
    expect(top()).toBeNull();
  });

  it("says Required or Optional beside each label", () => {
    render(<FormView doc={doc()} onSubmit={() => {}} />);
    expect(screen.getByLabelText("Steps Required")).toBeInTheDocument();
    expect(screen.getByLabelText("Note Optional")).toBeInTheDocument();
    expect(screen.queryByText(/\(optional\)/)).toBeNull();
  });

  it("the button puts everything to fix in one box, which has the keyboard; a line leads to its field", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({}, [...FIELDS, F({ key: "size", label: "Size", required: true })])} onSubmit={sent} />);
    await press("Continue");
    await waitFor(() => expect(top()).toHaveFocus());
    expect(top()).toHaveAccessibleName("2 answers to fix");
    expect(within(top()!).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Enter at least one step, like COLD:30.", "Size: fill this in."]);
    expect(screen.getByText("Fill this in.")).toBeInTheDocument();
    expect(screen.queryByText("Something above needs a look.")).toBeNull();
    await press("Enter at least one step, like COLD:30.");
    await waitFor(() => expect(screen.getByLabelText(/^Steps/)).toHaveFocus());
    await userEvent.keyboard("COLD:30");
    expect(top()).toHaveAccessibleName("One answer to fix");
    await userEvent.type(screen.getByLabelText(/^Size/), "big");
    expect(top()).toBeNull();
    await press("Continue");
    expect(sent).toHaveBeenCalledWith({ name: "ana-files", project: "ana", steps: "COLD:30", size: "big" });
  });

  it("a line leads into More options, which stays shut until then", async () => {
    render(<FormView doc={doc({}, [F({ key: "a", label: "A" }), F({ key: "zone", label: "Zone", required: true, more: true, missing: "Enter the zone." })])} onSubmit={() => {}} />);
    await press("Continue");
    expect(screen.queryByLabelText(/^Zone/)).toBeNull();
    await press("Enter the zone.");
    await waitFor(() => expect(screen.getByLabelText(/^Zone/)).toHaveFocus());
  });

  it("what the tool refuses stands in the same box, until that answer changes", async () => {
    const d = doc();
    const { rerender } = render(<FormView doc={d} onSubmit={() => {}} />);
    await userEvent.type(screen.getByLabelText(/^Steps/), "COLD:30");
    await press("Continue");
    rerender(<FormView doc={d} onSubmit={() => {}} refused={1} problems={{ steps: "COLD needs 90 days.", gone: "The account is full." }} />);
    await waitFor(() => expect(top()).toHaveFocus());
    expect(within(top()!).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["The account is full.", "COLD needs 90 days."]);
    expect(within(top()!).queryByRole("button", { name: "The account is full." })).toBeNull();
    await userEvent.type(screen.getByLabelText(/^Steps/), "0");
    expect(within(top()!).getAllByRole("listitem")).toHaveLength(1);
  });

  it("a sentence that starts with an ID keeps it as it is written", () => {
    const d = doc();
    render(<FormView doc={d} onSubmit={() => {}} refused={1} problems={{ steps: "usw2-az1 is not a zone of us-east-1." }} />);
    expect(within(top()!).getByRole("button", { name: "usw2-az1 is not a zone of us-east-1." })).toBeInTheDocument();
  });

  it("an optional choice starts at None and is sent only once picked, also with a single choice", async () => {
    const sent = vi.fn();
    const layout = F({ key: "layout", label: "Folder layout", kind: "choice", choices: [{ value: "lake", label: "lake" }] });
    render(<FormView doc={doc({}, [F({ key: "a", label: "A", default: "x" }), layout])} onSubmit={sent} />);
    const list = screen.getByLabelText("Folder layout Optional");
    expect(within(list).getAllByRole("option").map((o) => o.textContent)).toEqual(["None", "lake"]);
    await press("Continue");
    expect(sent).toHaveBeenLastCalledWith({ a: "x" });
    await userEvent.selectOptions(list, "lake");
    await press("Continue");
    expect(sent).toHaveBeenLastCalledWith({ a: "x", layout: "lake" });
  });

  it("a refusal in a locked group: its line leads to the field, unlocked", async () => {
    const locked = [F({ key: "a", label: "A" }), F({ key: "days", label: "Days", group: "Protection", locked: {} })];
    const d = doc({}, locked);
    const { rerender } = render(<FormView doc={d} onSubmit={() => {}} />);
    expect(screen.queryByLabelText(/^Days/)).toBeNull();
    rerender(<FormView doc={d} onSubmit={() => {}} refused={1} problems={{ days: "Enter how many days." }} />);
    await press("Enter how many days.");
    await waitFor(() => expect(screen.getByLabelText(/^Days/)).toHaveFocus());
  });

  it("a press right after typing lands before the message moves anything", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc()} onSubmit={sent} />);
    const hand = userEvent.setup();
    const steps = screen.getByLabelText(/^Steps/), go = screen.getByRole("button", { name: "Continue" });
    await userEvent.type(steps, "cold");
    await hand.pointer({ keys: "[MouseLeft>]", target: go });
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(steps).not.toHaveFocus();
    expect(screen.queryByText("Write a step like COLD:30.")).toBeNull();   // the button is still held down
    await hand.pointer({ keys: "[/MouseLeft]", target: go });
    expect(await screen.findAllByText("Write a step like COLD:30.")).toHaveLength(2);
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("the Add box on a calm form", () => {
  const open = async () => { await userEvent.selectOptions(screen.getByLabelText(/^Project/), "__other"); return screen.getByLabelText("New project's short name"); };

  it("left empty it says what is missing and stays; Escape goes back to the earlier pick", async () => {
    render(<FormView doc={doc()} onSubmit={() => {}} />);
    const box = await open();
    await userEvent.click(screen.getByLabelText(/^Note/));
    expect(await screen.findByText("Please name the project, like crm.")).toBeInTheDocument();
    await userEvent.type(box, "9 lives");
    expect(screen.getByText("Use lower-case letters, digits and dashes. For example: crm")).toBeInTheDocument();
    expect(box).toHaveAttribute("aria-invalid", "true");
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByText(/For example: crm/)).toBeNull();
    expect((screen.getByLabelText(/^Project/) as HTMLSelectElement).value).toBe("ana");
  });

  it("Add with wrong words says so, and the box on top leads into it", async () => {
    render(<FormView doc={doc()} onSubmit={() => {}} />);
    const box = await open();
    await userEvent.type(box, "9");
    await press("Add");
    expect(screen.getByText(/For example: crm/)).toBeInTheDocument();
    await press("Continue");
    await userEvent.click(within(top()!).getByRole("button", { name: /For example: crm/ }));
    await waitFor(() => expect(box).toHaveFocus());
  });

  it("a good name still in the box counts as added when the button is pressed, by mouse or by code", async () => {
    for (const how of [() => press("Continue"), () => fireEvent.submit(screen.getByRole("form"))]) {
      const sent = vi.fn();
      const { unmount } = render(<FormView doc={doc()} onSubmit={sent} />);
      await userEvent.type(screen.getByLabelText(/^Steps/), "COLD:30");
      await userEvent.type(await open(), "Billing");
      await how();
      expect(sent).toHaveBeenCalledWith({ name: "billing-files", project: "billing", steps: "COLD:30" });
      unmount();
    }
  });
});

it("a form without the look, or with one the console does not know, is as before", async () => {
  for (const look of [undefined, "loud"]) {
    const { unmount } = render(<FormView doc={doc({ look })} onSubmit={() => {}} />);
    expect(screen.getByLabelText("Note (optional)")).toBeInTheDocument();
    await press("Continue");
    expect(screen.getByText("Fill this in.")).toBeInTheDocument();
    expect(screen.getByText("Something above needs a look.")).toBeInTheDocument();
    expect(top()).toBeNull();
    unmount();
  }
});

const CH = (...v: string[]) => v.map((x) => ({ value: x.toLowerCase(), label: x }));
const more = { key: "more", label: "More options" };
const guard = { key: "guard", label: "Data protection", off: { field: "kind", values: ["fast"], line: "Not available on a fast one" } };
const LOCK = { line: "Set to the safe defaults.", button: "Change protection", confirm: "I know what this will hold.", summary: "Hold off · old copies kept", key: "guard_locked" };
const LONG: FieldDef[] = [
  F({ key: "name", label: "Thing name", required: true, suggest: "{project}-{env}" }),
  F({ key: "project", label: "Project", required: true, default: "ana" }),
  F({ key: "env", label: "Environment", kind: "choice", required: true, default: "dev", group: "Where", choices: CH("dev", "prod") }),
  F({ key: "tags", label: "Other tags", kind: "list", pairs: true, ask_first: true, hint_first: "Your settings ask for this tag on every thing.", hint: "The project tag is added for you.",
    rows: [{ key: "project", from: "project", locked: true }, { key: "cost-center", locked: true }], quick_keys: ["cost-center", "note"] }),
  F({ key: "owner", label: "Owner", kind: "choice", required: true, default: "ana", row: { key: "owner", label: "Owner" }, search: true, choices: [{ value: "ana", label: "ana (you)" }, { value: "sam", label: "sam" }] }),
  F({ key: "hold", label: "Hold", kind: "choice", required: true, default: "off", group: "Data protection", locked: LOCK, row: guard, choices: CH("Off", "Soft") }),
  F({ key: "days", label: "Days", kind: "number", group: "Data protection", row: guard }),
  F({ key: "kind", label: "Kind", kind: "choice", required: true, default: "plain", row: more, more: true, choices: CH("Plain", "Fast") }),
  F({ key: "zone", label: "Zone", required: true, missing: "Enter the zone ID, such as z4.", only_when: { field: "kind", values: ["fast"] }, row: more, more: true }),
];
const long = (over: Partial<PageDoc> = {}, fields = LONG) => doc({ line: "For older consoles.", chips: ["Private"], foot: "Region: north, the only one turned on.",
  promise: { line: "Private and kept twice.", more: "What does that mean?", points: ["Nobody else can open it.", "Old copies are kept."], when: { field: "kind", values: { fast: { line: "Private.", points: ["Nobody else can open it."] } } } }, ...over }, fields);
const row = (name: string) => screen.getAllByTestId("settled-row").find((r) => r.textContent?.startsWith(name))!;
const first = () => screen.getByTestId("ask-first");
const FULL = { name: "ana-dev", project: "ana", env: "dev", tags: [{ key: "project", value: "ana" }, { key: "cost-center", value: "4200" }], owner: "ana", hold: "off", kind: "plain", guard_locked: true };

describe("a calm form from top to bottom", () => {
  it("the missing tag first, then the name and its promise, the fields, the rows, the last line and one main button", () => {
    render(<FormView doc={long()} onSubmit={() => {}} onCancel={() => {}} />);
    const text = screen.getByRole("form").textContent!;
    const at = ["One answer is missing", "cost-center tag Required", "Your settings ask for this tag on every thing.", "Thing name", "ana-dev", "Private and kept twice.", "Project Required", "Environment Required", "Other tags Optional",
      "Already set for you", "OwnerSam", "Data protectionHold off · old copies kept", "More optionsKind: Plain", "Region: north, the only one turned on.", "Cancel", "Continue"].map((w) => text.toLowerCase().indexOf(w.toLowerCase()));
    at.splice(10, 1);   // the owner's row is read on its own below
    expect(at.every((n) => n >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect(row("Owner")).toHaveTextContent(/^Ownerana\s*Change$/);
    expect(screen.queryByText("For older consoles.")).toBeNull();
    expect(screen.queryByText("Private")).toBeNull();
    expect(screen.queryByRole("heading")).toBeNull();
    expect([...document.querySelectorAll("button[type=submit]")]).toHaveLength(1);
  });

  it("a missing tag is asked by its name, turns quiet once it is there, and is sent with the other tags", async () => {
    const sent = vi.fn();
    render(<FormView doc={long()} onSubmit={sent} />);
    expect(screen.queryByDisplayValue("cost-center")).toBeNull();   // not a second time under Tags
    expect(screen.queryByRole("button", { name: /cost-center/ })).toBeNull();
    await press("Continue");
    expect(within(top()!).getByRole("button", { name: "Enter a cost-center." })).toBeInTheDocument();
    await press("Enter a cost-center.");
    await waitFor(() => expect(screen.getByLabelText(/^cost-center tag/)).toHaveFocus());
    await userEvent.keyboard("4200");
    expect(first()).toHaveTextContent("Your answer");
    expect(first()).not.toHaveAttribute("data-missing");
    expect(top()).toBeNull();
    await press("Continue");
    expect(sent).toHaveBeenLastCalledWith(FULL);
    expect(screen.queryByText("or add")).toBeNull();
    expect(screen.queryByRole("button", { name: /note/ })).toBeNull();
    await press("Add a tag");
    await userEvent.keyboard("note{Tab}hello");
    await press("Continue");
    expect(sent).toHaveBeenLastCalledWith({ ...FULL, tags: [...FULL.tags, { key: "note", value: "hello" }] });
  });

  it("two missing tags, one of them a list; none missing, no box", async () => {
    const tags = (rows: FieldDef["rows"]) => [F({ key: "a", label: "A" }), F({ key: "tags", label: "Tags", kind: "list", pairs: true, ask_first: true, rows })];
    const { unmount } = render(<FormView doc={doc({}, tags([{ key: "area", locked: true, choices: ["north", "south"] }, { key: "team", locked: true, missing: "Which team pays?" }]))} onSubmit={() => {}} />);
    expect(first()).toHaveTextContent("2 answers are missing");
    await press("Continue");
    expect(within(top()!).getAllByRole("listitem").map((l) => l.textContent)).toEqual(["Pick an area.", "Which team pays?"]);
    await userEvent.selectOptions(screen.getByLabelText(/^area tag/), "south");
    await userEvent.type(screen.getByLabelText(/^team tag/), "x");
    expect(first()).toHaveTextContent("Your answers");
    unmount();
    render(<FormView doc={doc({}, tags([{ key: "area", value: "north", locked: true }]))} onSubmit={() => {}} />);
    expect(screen.queryByTestId("ask-first")).toBeNull();
    expect(screen.getByDisplayValue("area")).toBeInTheDocument();
  });

  it("the name is changed behind Edit, and the promise opens its points", async () => {
    render(<FormView doc={long()} onSubmit={() => {}} />);
    await press("What does that mean?");
    expect(screen.getByText("Old copies are kept.")).toBeInTheDocument();
    await press("Hide");
    expect(screen.queryByText("Old copies are kept.")).toBeNull();
    await press("Edit the thing name");
    await userEvent.type(screen.getByLabelText("Thing name"), "-two");   // the name only, without Required
    await press("Done with the thing name");
    expect(screen.getByTestId("name-preview")).toHaveTextContent("ana-dev-two");
  });

  it("a name of the person's own says so, and the button brings the suggestion back, which follows again", async () => {
    const sent = vi.fn();
    render(<FormView doc={long()} onSubmit={sent} />);
    const said = "You chose this name. It no longer follows the project and environment.";
    expect(screen.queryByTestId("own-name")).toBeNull();
    await press("Edit the thing name");
    await userEvent.type(screen.getByLabelText("Thing name"), "-two");
    expect(screen.getByText(said)).toBeInTheDocument();
    await press("Done with the thing name");
    expect(screen.getByText(said)).toBeInTheDocument();   // also with the box shut
    await press("Use the suggested name");
    expect(screen.queryByTestId("own-name")).toBeNull();
    expect(screen.getByRole("button", { name: "Edit the thing name" })).toHaveFocus();
    await userEvent.type(screen.getByLabelText(/^Project/), "x");
    expect(screen.getByTestId("name-preview")).toHaveTextContent("anax-dev");
  });

  it("a name the tool filled in is not called the person's own, and one that follows something else doesn't name the project", async () => {
    const { unmount } = render(<FormView doc={doc({}, [F({ key: "name", label: "Thing name", suggest: "{project}-files", default: "kept" }), PROJECT])} onSubmit={() => {}} />);
    expect(screen.queryByTestId("own-name")).toBeNull();
    unmount();
    render(<FormView doc={doc()} onSubmit={() => {}} />);
    await press("Edit the thing name");
    await userEvent.type(screen.getByLabelText("Thing name"), "-two");
    expect(screen.getByTestId("own-name")).toHaveTextContent(/^You chose this name\.\s*Use the suggested name$/);
  });

  it("a closed row says an answer in the tool's own words", async () => {
    const says = (v: unknown) => ({ ...more, says: v }) as FieldDef["row"];
    const fields = [F({ key: "a", label: "A" }),
      F({ key: "kind", label: "Kind", kind: "choice", required: true, default: "plain", choices: CH("Plain", "Fast"), row: says({ values: { plain: "Plain thing" } }) }),
      F({ key: "keep", label: "Delete after", default: "never", row: says({ values: { never: "kept until you delete it" }, other: "deleted after {answer} days" }) }),
      F({ key: "odd", label: "Odd", default: "x", row: says({ values: "no" }) })];
    render(<FormView doc={doc({}, fields)} onSubmit={() => {}} />);
    expect(row("More options")).toHaveTextContent("Plain thing · kept until you delete it · Odd: x");
    await press("Change more options");
    await userEvent.clear(screen.getByLabelText(/^Delete after/));
    await userEvent.type(screen.getByLabelText(/^Delete after/), "45");
    await userEvent.click(screen.getByText("Fast"));
    expect(row("More options")).toHaveTextContent("Kind: Fast · deleted after 45 days · Odd: x");
  });

  it("a row says what is in it until something is changed, and again once it is changed back", async () => {
    const adv = { key: "adv", label: "Advanced settings", untouched: "Kind, days, zone and note" };
    const fields = [F({ key: "a", label: "A" }),
      F({ key: "kind", label: "Kind", kind: "choice", required: true, default: "plain", choices: CH("Plain", "Fast"), row: adv }),
      F({ key: "days", label: "Days", kind: "number", default: 30, row: adv }),
      F({ key: "zone", label: "Zone", required: true, only_when: { field: "kind", values: ["fast"] }, row: adv }),
      F({ key: "note", label: "Note", row: adv })];
    const { unmount } = render(<FormView doc={doc({}, fields)} onSubmit={() => {}} />);
    const line = () => row("Advanced settings");
    const UNTOUCHED = /^Advanced settingsKind, days, zone and note(Change|Done)$/;
    expect(line()).toHaveTextContent(UNTOUCHED);
    await userEvent.type(screen.getByLabelText("A Optional"), "x");   // a field outside the row
    expect(line()).toHaveTextContent(UNTOUCHED);
    await press("Change advanced settings");
    const days = screen.getByLabelText(/^Days/), note = screen.getByLabelText(/^Note/);
    await userEvent.type(note, "hi");
    expect(line()).toHaveTextContent("Kind: Plain · Days: 30 · Note: hi");
    await userEvent.clear(note);
    await userEvent.clear(days);
    expect(line()).not.toHaveTextContent(adv.untouched);
    await userEvent.type(days, "30");   // typed back, as words
    expect(line()).toHaveTextContent(adv.untouched);
    await userEvent.click(screen.getByRole("radio", { name: "Fast" }));
    expect(line()).toHaveTextContent("Zone needs your answer");
    await userEvent.type(screen.getByLabelText(/^Zone/), "z4");
    expect(line()).toHaveTextContent("Kind: Fast · Days: 30 · Zone: z4");
    await userEvent.click(screen.getByRole("radio", { name: "Plain" }));   // the zone is not asked any more
    expect(line()).toHaveTextContent(adv.untouched);
    unmount();
    // Missing from the start is said first; a long line is cut, and one that is no words is left out.
    const one = (untouched: unknown, more: Partial<FieldDef> = {}) => render(<FormView doc={doc({}, [F({ key: "a", label: "A" }), F({ key: "k", label: "K", default: "v", ...more, row: { key: "r", label: "Rest", untouched } as FieldDef["row"] })])} onSubmit={() => {}} />);
    const said = (r: ReturnType<typeof one>) => { const t = row("Rest").textContent!; r.unmount(); return t; };
    expect(said(one("Only K", { default: undefined, required: true }))).toContain("K needs your answer");
    expect(said(one("w".repeat(5000))).length).toBeLessThan(330);
    for (const odd of [7, {}, "  ", null]) expect(said(one(odd))).toContain("K: v");
  });

  it("another word for the tags' button is kept", () => {
    render(<FormView doc={doc({}, [F({ key: "a", label: "A" }), F({ key: "t", label: "Rules", kind: "list", pairs: true, add_label: "Add a rule" })])} onSubmit={() => {}} />);
    expect(screen.getByRole("button", { name: "Add a rule" })).toBeInTheDocument();
  });

  it("a row opens on Change and names itself; its answer shows in its line", async () => {
    render(<FormView doc={long()} onSubmit={() => {}} />);
    expect(screen.queryByLabelText(/^Owner/)).toBeNull();
    await press("Change owner");
    const box = screen.getByLabelText(/^Owner/);
    await userEvent.click(box);
    await userEvent.click(screen.getByRole("option", { name: "sam" }));
    await press("Done with owner");
    expect(row("Owner")).toHaveTextContent(/^Ownersam/);
  });

  it("the lock in a row works and is sent as ever", async () => {
    const sent = vi.fn();
    render(<FormView doc={long()} onSubmit={sent} />);
    await userEvent.type(screen.getByLabelText(/^cost-center tag/), "4200");
    await press("Change data protection");
    expect(screen.getByText("Set to the safe defaults.")).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup", { name: "Hold" })).toBeNull();
    expect(screen.getByRole("button", { name: "Change protection" })).toBeDisabled();
    await userEvent.click(screen.getByRole("checkbox", { name: LOCK.confirm }));
    await press("Change protection");
    await userEvent.click(screen.getByRole("radio", { name: "Soft" }));
    expect(row("Data protection")).toHaveTextContent("Hold: Soft");
    await press("Continue");
    expect(sent).toHaveBeenLastCalledWith({ ...FULL, hold: "soft", guard_locked: false });
    await press("Back to the safe defaults");
    expect(screen.getByRole("checkbox", { name: LOCK.confirm })).toHaveFocus();
    await press("Continue");
    expect(sent).toHaveBeenLastCalledWith(FULL);
  });

  it("another answer asks for more, turns a row off, and brings everything back", async () => {
    const sent = vi.fn();
    render(<FormView doc={long()} onSubmit={sent} />);
    await userEvent.type(screen.getByLabelText(/^cost-center tag/), "4200");
    await press("Change data protection");
    await userEvent.click(screen.getByRole("checkbox", { name: LOCK.confirm }));
    await press("Change protection");
    await userEvent.type(screen.getByLabelText(/^Days/), "x");
    await press("Change more options");
    expect(screen.queryByLabelText(/^Zone/)).toBeNull();
    await userEvent.click(screen.getByRole("radio", { name: "Fast" }));
    expect(row("Data protection")).toHaveTextContent(/^Data protectionNot available on a fast one$/);
    expect(row("More options")).toHaveTextContent("Zone needs your answer");
    expect(screen.getByText("Private.")).toBeInTheDocument();
    await press("Done with more options");
    await press("Continue");
    expect(within(top()!).getAllByRole("listitem")).toHaveLength(1);   // the wrong Days are not asked now
    await press("Enter the zone ID, such as z4.");
    await waitFor(() => expect(screen.getByLabelText(/^Zone/)).toHaveFocus());
    await userEvent.keyboard("z4");
    await press("Continue");
    const { hold: _, ...rest } = FULL;
    expect(sent).toHaveBeenLastCalledWith({ ...rest, kind: "fast", zone: "z4", guard_locked: true });
    await userEvent.click(screen.getByRole("radio", { name: "Plain" }));
    expect(screen.getByLabelText(/^Days/)).toHaveValue("x");
    await userEvent.click(screen.getByRole("radio", { name: "Fast" }));
    expect(screen.getByLabelText(/^Zone/)).toHaveValue("z4");
  });

  it("what was typed is kept with its open rows when the person comes back, and Back from a plan too", async () => {
    const d = long();
    const { unmount } = render(<FormView doc={d} draft="calm" onSubmit={() => {}} />);
    await userEvent.type(screen.getByLabelText(/^cost-center tag/), "4200");
    await press("Change owner");
    unmount();
    const again = render(<FormView doc={d} draft="calm" onSubmit={() => {}} />);
    expect(screen.getByLabelText(/^cost-center tag/)).toHaveValue("4200");
    expect(first()).toHaveTextContent("Your answer");
    expect(screen.getByRole("button", { name: "Done with owner" })).toBeInTheDocument();
    again.unmount();
    forgetDrafts();
    const sent = vi.fn();
    render(<FormView doc={d} answers={{ tags: FULL.tags }} onSubmit={sent} />);
    expect(screen.getByLabelText(/^cost-center tag/)).toHaveValue("4200");
    await press("Continue");
    expect(sent).toHaveBeenLastCalledWith(FULL);
  });

  it("parts in an odd shape are left out and the form still draws", async () => {
    const odd = [F({ key: "a", label: "A", required: true, only_when: { field: "gone", values: ["x"] } }), F({ key: "b", label: "B", row: { key: 3 } as never }),
      F({ key: "c", label: "C", row: { key: "r", label: "Rest", off: { field: "gone", values: ["x"], line: "No" } }, only_when: "x" as never })];
    const page = cleanPage({ ...doc({}, odd), promise: { more: "What?" }, foot: { a: 1 } })!;
    expect(page.promise).toBeUndefined();
    render(<FormView doc={page} onSubmit={() => {}} />);
    expect(screen.getByLabelText("A Required")).toBeInTheDocument();
    expect(screen.getByLabelText("B Optional")).toBeInTheDocument();
    expect(row("Rest")).toHaveTextContent("Nothing set.");
    expect(screen.getByRole("button", { name: "Change rest" })).toBeInTheDocument();
  });

  it("without the look the new names do nothing", () => {
    render(<FormView doc={long({ look: undefined })} onSubmit={() => {}} />);
    expect(screen.queryByTestId("ask-first")).toBeNull();
    expect(screen.queryByText("Already set for you")).toBeNull();
    expect(screen.queryByText("Private and kept twice.")).toBeNull();
    expect(screen.getByDisplayValue("cost-center")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /More options/ })).toHaveTextContent("2");
  });
});

const SPEED: FieldDef[] = [
  F({ key: "name", label: "Thing name", required: true, suggest: "{project}", suffix: { field: "kind", values: { fast: "--{zone}--x" } } }),
  F({ key: "project", label: "Project", required: true, default: "ana" }),
  F({ key: "kind", label: "Kind", kind: "choice", required: true, default: "plain", choices: [{ value: "plain", label: "Plain" }, { value: "fast", label: "Fast" }, { value: "own", label: "Your own", disabled: true }] }),
  F({ key: "zone", label: "Zone", required: true, pattern: "^z[0-9]+$", wrong: "Enter a zone ID, such as z4.", only_when: { field: "kind", values: ["fast"] } }),
  F({ key: "steps", label: "Steps", kind: "choice", required: true, default: "auto", allow_other: true, help: "You can change this later.", pattern: "^[A-Z]+:[0-9]+$",
    missing: "Enter at least one step, like COLD:30.", wrong: "Write a step like COLD:30.", other: { inline: true, entry: "Your own steps…", label: "Your own steps", placeholder: "COLD:30", help: "The class and after how many days." },
    choices: [{ value: "auto", label: "By itself", line: "Moved when nobody reads it." }, { value: "none", label: "None", line: "Best when all is read often." }],
    vary: { field: "kind", values: { fast: { default: "none", hide: ["auto"], allow_other: false, help: "A fast one has one tier." } } } }),
];

describe("small parts of a calm form", () => {
  it("a grey button cannot be picked by mouse or keyboard; as the starting answer it stays for the tool to answer", async () => {
    const sent = vi.fn();
    const { unmount } = render(<FormView doc={doc({}, SPEED)} onSubmit={sent} />);
    const own = screen.getByRole("radio", { name: "Your own" });
    expect(own).toBeDisabled();
    expect(own.closest("label")).toHaveClass("border-dashed");
    await userEvent.click(own);
    expect(own).not.toBeChecked();
    screen.getByRole("radio", { name: "Plain" }).focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(own).not.toBeChecked();
    unmount();
    render(<FormView doc={doc({}, SPEED.map((f) => (f.key === "kind" ? { ...f, default: "own" } : f)))} onSubmit={sent} />);
    expect(screen.getByRole("radio", { name: "Your own" })).toBeChecked();
    await press("Continue");
    expect(sent).toHaveBeenLastCalledWith({ name: "ana", project: "ana", kind: "own", steps: "auto" });
  });

  it("the picked choice's line stands before the help of a pull-down", async () => {
    render(<FormView doc={doc({}, SPEED)} onSubmit={() => {}} />);
    expect(screen.getByText("Moved when nobody reads it. You can change this later.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/^Steps/), "none");
    expect(screen.getByText("Best when all is read often. You can change this later.")).toBeInTheDocument();
  });

  it("the plain box for an own answer has no Add, and is checked and sent", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({}, SPEED)} onSubmit={sent} />);
    await userEvent.selectOptions(screen.getByLabelText(/^Steps/), "Your own steps…");
    expect(screen.queryByRole("button", { name: "Add" })).toBeNull();
    expect(screen.getByText("The class and after how many days. You can change this later.")).toBeInTheDocument();
    await press("Continue");
    await press("Enter at least one step, like COLD:30.");
    const box = screen.getByLabelText("Your own steps");
    await waitFor(() => expect(box).toHaveFocus());
    await userEvent.keyboard("cold");
    expect(screen.getAllByText("Write a step like COLD:30.")).toHaveLength(2);
    await userEvent.clear(box);
    expect(screen.getByLabelText("Your own steps")).toHaveFocus();   // emptied, the box stays
    await userEvent.keyboard("COLD:30");
    await press("Continue");
    expect(sent).toHaveBeenCalledWith({ name: "ana", project: "ana", kind: "plain", steps: "COLD:30" });
  });

  it("an optional pull-down with its own box open and empty is asked too", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({}, [F({ key: "a", label: "A" }), { ...SPEED[4], required: false, vary: undefined }])} onSubmit={sent} />);
    await userEvent.selectOptions(screen.getByLabelText(/^Steps/), "Your own steps…");
    await press("Continue");
    expect(top()).toBeInTheDocument();
    expect(sent).not.toHaveBeenCalled();
  });

  it("an own answer goes to the entry's default where none is allowed, and one choice left is a fixed answer", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({}, SPEED)} onSubmit={sent} />);
    await userEvent.selectOptions(screen.getByLabelText(/^Steps/), "Your own steps…");
    await userEvent.type(screen.getByLabelText("Your own steps"), "COLD:30");
    await userEvent.click(screen.getByRole("radio", { name: "Fast" }));
    expect(screen.getByTestId("fixed-steps")).toHaveTextContent("None");
    expect(screen.getByText("A fast one has one tier.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/^Zone/), "z4");
    await press("Continue");
    expect(sent).toHaveBeenCalledWith({ name: "ana", project: "ana", kind: "fast", zone: "z4", steps: "none" });
  });

  it("the ending of the name is drawn only when its field fits, and is never sent", async () => {
    const sent = vi.fn();
    render(<FormView doc={doc({}, SPEED)} onSubmit={sent} />);
    const name = () => screen.getByTestId("name-preview");
    await userEvent.click(screen.getByRole("radio", { name: "Fast" }));
    expect(name()).not.toHaveTextContent("--");
    await userEvent.type(screen.getByLabelText(/^Zone/), "4z");
    expect(name()).not.toHaveTextContent("--");
    await userEvent.clear(screen.getByLabelText(/^Zone/));
    await userEvent.type(screen.getByLabelText(/^Zone/), "z4");
    expect(name()).toHaveTextContent("ana--z4--x");
    await press("Continue");
    expect(sent.mock.lastCall![0].name).toBe("ana");
    await userEvent.click(screen.getByRole("radio", { name: "Plain" }));
    expect(name()).not.toHaveTextContent("--");
  });

  it("without the look a grey button, an inline box and an ending are not read", async () => {
    render(<FormView doc={doc({ look: undefined }, SPEED)} onSubmit={() => {}} />);
    expect(screen.getByRole("radio", { name: "Your own" })).toBeEnabled();
    expect(screen.getByText("You can change this later.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText(/^Steps/), "__other");
    expect(screen.getByRole("button", { name: "Add" })).toBeInTheDocument();
  });
});

describe("a lock's days, in the tool's own words", () => {
  const ROW = { key: "guard", label: "Protection" };
  const form = (days: object = {}): PageDoc => ({ kind: "form", title: "New box", look: "calm", submit: { label: "Continue", plan: { action: "x" } }, fields: [
    { key: "lock", label: "Lock", kind: "choice", required: true, default: "off", choices: [{ value: "off", label: "Off" }, { value: "on", label: "On" }] },
    { key: "days", label: "Lock days", kind: "text", pattern: "^[0-9]+$", wrong: "Use a number of days.", row: { ...ROW, needs: "Lock days are missing" }, required_then: { field: "lock", values: ["on"] }, ...days }] }) as unknown as PageDoc;
  const line = () => screen.getByTestId("settled-row");
  const change = () => userEvent.click(screen.getByRole("button", { name: "Change protection" }));

  it("the mark follows the other answer, and the form still sends without the days", async () => {
    const sent = vi.fn();
    render(<FormView doc={form()} onSubmit={sent} />);
    await change();
    expect(line()).toHaveTextContent("Lock days Optional");
    await userEvent.click(screen.getByRole("radio", { name: "On" }));
    expect(line()).toHaveTextContent("Lock days Required then");
    await userEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(sent).toHaveBeenLastCalledWith({ lock: "on" });
  });

  it("the closed line says the tool's words for a missing answer, not for a wrong one", async () => {
    const { rerender } = render(<FormView doc={form()} onSubmit={() => {}} problems={{ days: "Enter how many days." }} />);
    expect(line()).toHaveTextContent("Lock days are missing");
    expect(line()).not.toHaveTextContent("needs your answer");
    rerender(<FormView key="b" doc={form({ default: "x" })} onSubmit={() => {}} />);
    expect(line()).toHaveTextContent("Lock days needs your answer");
  });

  it("what the tool said of the days goes when they are not needed any more, and stays while they are", async () => {
    const d = form();
    Object.assign((d.fields as object[])[0], { default: "on", choices: [{ value: "off", label: "Off" }, { value: "on", label: "On" }, { value: "strict", label: "Strict" }] });
    Object.assign((d.fields as object[])[1], { required_then: { field: "lock", values: ["on", "strict"] } });
    (d.fields as object[]).push({ key: "note", label: "Note", kind: "text" });
    render(<FormView doc={d} onSubmit={() => {}} refused={1} problems={{ days: "Enter how many days." }} />);
    await userEvent.type(screen.getByLabelText(/^Note/), "x");
    await userEvent.click(screen.getByRole("radio", { name: "Strict" }));
    expect(line()).toHaveTextContent("Lock days are missing");
    await userEvent.click(screen.getByRole("radio", { name: "Off" }));
    expect(line()).not.toHaveTextContent("Lock days are missing");
    expect(screen.queryByText("Enter how many days.")).toBeNull();
  });

  it("without the words, or with odd ones, it is as before", async () => {
    render(<FormView doc={form({ required: true, row: { ...ROW, needs: 5 }, required_then: { field: "nowhere", values: ["on"] } })} onSubmit={() => {}} />);
    expect(line()).toHaveTextContent("Lock days needs your answer");
    await change();
    expect(line()).toHaveTextContent("Lock days Required");
    expect(line()).not.toHaveTextContent("Required then");
  });
});
