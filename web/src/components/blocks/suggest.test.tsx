import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { FormView, fillSuggest } from "./plugin-kit";

// Contract section 4: a field's "suggest" template fills it from the other fields until the person types in it.
const DOC = {
  kind: "form" as const, title: "New lamp",
  fields: [
    { key: "room", label: "Room", kind: "text" as const, default: "hall" },
    { key: "colour", label: "Colour", kind: "text" as const },
    { key: "name", label: "Lamp name", kind: "text" as const, suggest: "{room}-{colour}-lamp-{nope}" },
  ],
};

describe("suggested field", () => {
  it("fills from defaults, follows the other fields, and stops once typed in", async () => {
    render(<FormView doc={DOC} onSubmit={() => {}} />);
    // The suggested name is the big preview at the top; Edit opens its box.
    expect(screen.getByTestId("name-preview").textContent).toContain("hall-colour-lamp-");   // a blank part shows its grey stand-in word
    await userEvent.click(screen.getByRole("button", { name: "Edit" }));
    const name = screen.getByLabelText(/^Lamp name/) as HTMLInputElement;
    expect(name.value).toBe("hall--lamp-");
    await userEvent.type(screen.getByLabelText(/^Colour/), "red");
    expect(name.value).toBe("hall-red-lamp-");
    await userEvent.clear(name);
    await userEvent.type(name, "mine");
    await userEvent.type(screen.getByLabelText(/^Colour/), "dish");
    expect(name.value).toBe("mine");
  });

  it("joins lists and leaves empty parts blank", () => {
    expect(fillSuggest("{a}/{b}/{c}", { a: ["x", "y"], b: "", c: 3 }, new Set(["a", "b", "c"]))).toBe("x-y//3");
  });
});
