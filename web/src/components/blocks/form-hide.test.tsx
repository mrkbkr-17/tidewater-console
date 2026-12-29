import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { carryForm, cleanFields, FormView } from "./plugin-kit";
import type { FieldDef, PageDoc } from "@/lib/plugins";

// Contract section 4, "One answer hides a choice in another field": `hide` in a `vary` entry. Made-up lamps.
const KIND = { key: "kind", label: "Kind", kind: "choice", default: "normal", choices: ["normal", "fast"] };
const lamp = (entry: object, more: object = {}) => ({ key: "lamp", label: "Lamp", kind: "choice", default: "plain",
  choices: [{ value: "plain", label: "Plain" }, { value: "warm", label: "Warm" }, { value: "own", label: "Your own" }],
  vary: { field: "kind", values: { fast: entry } }, ...more });
const form = (...fields: object[]): PageDoc => ({ kind: "form", title: "New lamp", fields: fields as unknown as FieldDef[],
  submit: { label: "Show the plan", plan: { action: "create" } } });
const pick = (name: string) => userEvent.click(screen.getByRole("radio", { name }));
const send = () => userEvent.click(screen.getByRole("button", { name: "Show the plan" }));

describe("one answer hides a choice in another field", () => {
  it("hides the choice, moves a pick of it to the entry's default, and shows it again", async () => {
    const sent = vi.fn();
    render(<FormView doc={form(KIND, lamp({ default: "warm", hide: ["own"] }))} onSubmit={sent} />);
    await pick("Your own");
    await pick("fast");
    expect(screen.queryByRole("radio", { name: "Your own" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Warm" })).toBeChecked();
    await send();
    expect(sent).toHaveBeenLastCalledWith({ kind: "fast", lamp: "warm" });
    await pick("normal");
    expect(screen.getByRole("radio", { name: "Your own" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Plain" })).toBeChecked();
  });

  it("keeps a pick that is not hidden", async () => {
    render(<FormView doc={form(KIND, lamp({ hide: ["own"] }))} onSubmit={() => {}} />);
    await pick("Warm");
    await pick("fast");
    expect(screen.getByRole("radio", { name: "Warm" })).toBeChecked();
  });

  it("is left empty, and asked for, when the default is hidden too", async () => {
    const sent = vi.fn();
    render(<FormView doc={form(KIND, lamp({ hide: ["plain"] }, { required: true }))} onSubmit={sent} />);
    await pick("fast");
    expect(screen.getByRole("radio", { name: "Warm" })).not.toBeChecked();
    expect(screen.getByRole("radio", { name: "Your own" })).not.toBeChecked();
    await send();
    expect(sent).not.toHaveBeenCalled();
    expect(screen.getByText("Fill this in.")).toBeInTheDocument();
  });

  it("draws a single choice left as a fixed answer, and sends it", async () => {
    const sent = vi.fn();
    render(<FormView doc={form(KIND, lamp({ hide: ["plain", "own"] }))} onSubmit={sent} />);
    await pick("fast");
    expect(screen.getByTestId("fixed-lamp")).toHaveTextContent("Warm");
    await send();
    expect(sent).toHaveBeenLastCalledWith({ kind: "fast", lamp: "warm" });
  });

  it("holds from the start, when the first answer hides the field's own default", () => {
    render(<FormView doc={form({ ...KIND, default: "fast" }, lamp({ default: "warm", hide: ["plain"] }))} onSubmit={() => {}} />);
    expect(screen.queryByRole("radio", { name: "Plain" })).toBeNull();
    expect(screen.getByRole("radio", { name: "Warm" })).toBeChecked();
  });

  it("takes only the hidden ones out of several picks, numbers too", async () => {
    const sent = vi.fn();
    render(<FormView doc={form(KIND, { key: "rooms", label: "Rooms", kind: "choices", choices: [1, 2, 3], default: [1, 2],
      vary: { field: "kind", values: { fast: { hide: [2] } } } })} onSubmit={sent} />);
    await pick("fast");
    expect(screen.queryByRole("checkbox", { name: "2" })).toBeNull();
    await send();
    expect(sent).toHaveBeenLastCalledWith({ kind: "fast", rooms: [1] });
  });

  it("follows on: a pick that gets hidden can hide a choice in a third field, whatever their order", async () => {
    render(<FormView doc={form(
      { key: "shade", label: "Shade", kind: "choice", default: "red", choices: ["red", "blue", "green"], vary: { field: "lamp", values: { warm: { default: "blue", hide: ["red"] } } } },
      KIND, lamp({ default: "warm", hide: ["own"] }))} onSubmit={() => {}} />);
    await pick("Your own");
    await pick("fast");
    expect(screen.queryByRole("radio", { name: "red" })).toBeNull();
    expect(screen.getByRole("radio", { name: "blue" })).toBeChecked();
  });

  it.each([["all of them", ["plain", "warm", "own"]], ["a word", "own"], ["odd entries", ["own", { a: 1 }]], ["nothing", null]])(
    "ignores a hide of %s", async (_, hide) => {
      render(<FormView doc={form(KIND, lamp({ hide }))} onSubmit={() => {}} />);
      await pick("Your own");
      await pick("fast");
      expect(screen.getByRole("radio", { name: "Plain" })).toBeInTheDocument();
      expect(screen.getByRole("radio", { name: "Your own" })).toBeChecked();
    });

  it("does not bring a hidden pick back from a form left half filled in", () => {
    const fields = cleanFields(form(KIND, lamp({ default: "warm", hide: ["own"] })).fields);
    const start = { kind: "normal", lamp: "plain" };
    expect(carryForm(fields, { start, values: { kind: "fast", lamp: "own" }, typed: [] }).values).toEqual({ kind: "fast", lamp: "warm" });
  });
});
