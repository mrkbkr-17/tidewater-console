import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { mockApi } from "@/components/blocks/ops-testkit";
import { FormView } from "@/components/blocks/plugin-kit";
import type { PageDoc } from "@/lib/plugins";

afterEach(() => vi.unstubAllGlobals());

const RULES = [
  { key: "Owner", rule: "required", values: [], help: "Who is responsible for it" },
  { key: "Project", rule: "required", values: ["crm"], help: "What it is for", new_values: true },
  { key: "Environment", rule: "required", values: ["dev", "prod"], help: "Where it is used" },
  { key: "cost-center", rule: "required", values: ["4200", "4310"], help: "Which budget pays for it" },
  { key: "team", rule: "suggested", values: ["data", "web"], help: "The team that uses it", new_values: true },
];
const LIST = { listed: true, rules: RULES, other_tags: false };
const FIELD = { key: "tags", label: "Tags", kind: "list", pairs: true, source: "tags", rows: [{ key: "Owner", from: "owner", locked: true }, { key: "old-own", value: "" }] };
const doc = (field: object, look?: string) => ({ contract: "v1", kind: "form", title: "New server", look,
  fields: [{ key: "size", label: "Size", kind: "text", default: "small" }, field], submit: { label: "Continue", plan: { action: "x" } } }) as unknown as PageDoc;

function show(field: object, list: object = LIST, look?: string) {
  mockApi({ "/api/v1/tags/used": { values: { team: ["data", "data-science"] } }, "/api/v1/tags": list });
  const sent = vi.fn();
  render(<MemoryRouter><QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <FormView doc={doc(field, look)} onSubmit={sent} />
  </QueryClientProvider></MemoryRouter>);
  return sent;
}
const go = () => userEvent.click(screen.getByRole("button", { name: "Continue" }));

it.each([undefined, "calm"])("asks the required tags on top and sends them first (look: %s)", async (look) => {
  const sent = show(FIELD, LIST, look);
  const top = await screen.findByTestId("ask-first");
  expect(top).toHaveTextContent("One answer is missing");
  expect(top).toHaveTextContent("Your settings ask for this tag in every tool.");
  expect(top).toHaveTextContent("Which budget pays for it.");
  await go();
  expect(sent).not.toHaveBeenCalled();
  expect(within(top).getByText("Pick a cost-center.")).toBeInTheDocument();
  await userEvent.click(within(top).getByRole("combobox"));
  await userEvent.click(within(top).getByRole("option", { name: "4310" }));
  await userEvent.click(screen.getByRole("button", { name: "Add a tag" }));
  await userEvent.click(await screen.findByRole("option", { name: /^team/ }));
  await userEvent.click(screen.getByRole("combobox", { name: "Value for team" }));
  expect(screen.getByRole("option", { name: "data-science · Used before" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("option", { name: "web" }));
  expect(screen.getByText(/Every tag on the list is used\. Owner, Project and Environment are saved as tags too\./)).toBeInTheDocument();
  await go();
  expect(sent).toHaveBeenCalledWith({ size: "small", tags: [{ key: "cost-center", value: "4310" }, { key: "team", value: "web" }] });
});

it("says what is wrong with a tag that is not on the list, and sends nothing", async () => {
  const sent = show(FIELD);
  const top = await screen.findByTestId("ask-first");
  await userEvent.type(within(top).getByRole("combobox"), "4200{enter}");
  await userEvent.click(screen.getByRole("button", { name: "Add a tag" }));
  const box = screen.getByRole("combobox", { name: "Tag 1" });
  await userEvent.type(box, "env");
  expect(screen.getByText("Use Environment, so it's spelled the same everywhere.")).toBeInTheDocument();
  await userEvent.clear(box);
  await userEvent.type(box, "customer");
  expect(screen.getByRole("link", { name: "Add “customer” in Settings, Tags" })).toHaveAttribute("href", expect.stringContaining("/settings/tags?add=customer"));
  await go();
  expect(await screen.findByText('"customer" is not on the list. Pick a tag from the list.')).toBeInTheDocument();
  expect(sent).not.toHaveBeenCalled();
});

it("something that exists keeps its tags, and a required one is only offered", async () => {
  const sent = show({ ...FIELD, was: { Project: "crm", "cost-center": "3900", customer: "northwind", ManagedBy: "tidewater-ec2" } });
  expect(await screen.findByText("Not on your list. It stays until you remove it.")).toBeInTheDocument();
  expect(screen.getByText("3900 is no longer on the list. It stays until you pick another.")).toBeInTheDocument();
  expect(screen.queryByTestId("ask-first")).toBeNull();
  expect(screen.queryByDisplayValue("ManagedBy")).toBeNull();
  expect(screen.getByLabelText("Value of Project")).toHaveValue("crm");
  await userEvent.click(screen.getByRole("button", { name: "Remove cost-center" }));
  expect(screen.getByText("Your settings now ask for cost-center. This one doesn't have it yet. You can add it here.")).toBeInTheDocument();
  await go();
  expect(sent).toHaveBeenCalledWith({ size: "small", tags: [{ key: "customer", value: "northwind" }] });
});

it("with no list, or from an older tool, the form is drawn as the tool sent it", async () => {
  show({ ...FIELD, rows: [{ key: "colour", value: "warm" }] }, { listed: false, rules: [], other_tags: false });
  await waitFor(() => expect(screen.getByLabelText("Key 1")).toHaveValue("colour"));
  expect(screen.queryByTestId("ask-first")).toBeNull();
});
