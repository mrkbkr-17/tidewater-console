import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { cleanFields, FormView } from "./plugin-kit";

// A field's help that follows what is typed (contract section 4, `help_typed`). Made-up form.
const show = (more: Record<string, unknown>) => render(<FormView onSubmit={() => {}} doc={{ kind: "form", title: "New access point",
  fields: cleanFields([{ key: "point", label: "Short name", kind: "text", help: "Its full name will be crm-prod-....", ...more }]),
  submit: { label: "Next", plan: { action: "point" } } }} />);
const help = () => document.getElementById("pf-point-help")!.textContent;

describe("help that follows what is typed", () => {
  it("shows the typed text in its place, and the normal help with nothing typed", async () => {
    show({ help_typed: "Its full name will be crm-prod-{answer}." });
    expect(help()).toBe("Its full name will be crm-prod-....");
    await userEvent.type(screen.getByLabelText(/^Short name/), "reports$&");
    expect(help()).toBe("Its full name will be crm-prod-reports$&.");
    await userEvent.clear(screen.getByLabelText(/^Short name/));
    expect(help()).toBe("Its full name will be crm-prod-....");
  });
  it.each([["a sentence without the place", "Its full name is made for you."], ["no words", 7]])("keeps the normal help for %s", async (_, help_typed) => {
    show({ help_typed });
    await userEvent.type(screen.getByLabelText(/^Short name/), "reports");
    expect(help()).toBe("Its full name will be crm-prod-....");
  });
});
