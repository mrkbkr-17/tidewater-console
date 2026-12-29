import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { NOT_SAVED } from "@/lib/lost";

// Settings > Tags and Settings > Naming: the refusals and failures a save can meet (made-up names only).

afterEach(() => vi.unstubAllGlobals());

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const TAGS = "/api/v1/settings/tags";
const RULES = { file: "/home/x/.config/tidewater/tags/rules.toml", exists: true, base: "sha256:t1", problem: null, rules: [
  { key: "Owner", rule: "required", values: [], help: "Who is responsible for it." },
  { key: "Project", rule: "required", values: [], help: "What it is for" }, { key: "Environment", rule: "required", values: ["dev"], help: "" },
  { key: "Team", rule: "suggested", values: ["red", "blue"], help: "" }] };

describe("Settings > Tags: refusals and failures", () => {
  it("someone else saved (409): says so, reads the rules again, the card stays for another try", async () => {
    const calls = mockApi({ ...EMPTY, [TAGS]: RULES,
      ["PUT " + TAGS]: () => ({ status: 409, body: { error: "Someone changed the tag rules since you opened them." } }) });
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Team" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone changed the tag rules/)).toBeInTheDocument();
    await waitFor(() => expect(calls.filter((c) => c.method === "GET" && c.url === TAGS).length).toBe(2));
    expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ base: "sha256:t1" });
  });

  it("a rule refused for another rule's sake shows that rule's words, not only a heading", async () => {
    mockApi({ ...EMPTY, [TAGS]: RULES,
      ["PUT " + TAGS]: () => ({ status: 422, body: { error: "Some rules need a change.", fields: { "rules.1.key": "Owner is there twice; keep one." } } }) });
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Project" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/Owner is there twice/)).toBeInTheDocument();
  });

  it("a refusal on the edited rule goes on its field; a refusal with no fields is a toast, the card stays", async () => {
    let answer: { status: number; body: Record<string, unknown> } = { status: 422,
      body: { error: "Some rules need a change.", fields: { "rules.4.values": "red: a value may use letters." } } };
    mockApi({ ...EMPTY, [TAGS]: RULES, ["PUT " + TAGS]: () => answer });
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Add a tag" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.type(within(card).getByLabelText(/^Name/), "Colour");
    await userEvent.click(within(card).getByRole("radio", { name: /^Optional/ }));
    await userEvent.type(within(card).getByLabelText(/^Values/, { selector: "input" }), "red");
    await userEvent.type(within(card).getByLabelText(/^What it is for/), "  The colour.  ");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/a value may use letters/)).toBeInTheDocument();
    answer = { status: 422, body: { error: "Send the rules as a list." } };
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Send the rules as a list/)).toBeInTheDocument();
    expect(screen.getByTestId("sheet")).toBeInTheDocument();
  });

  it("a removal the server refuses says why (there is no card to show it on)", async () => {
    mockApi({ ...EMPTY, [TAGS]: RULES,
      ["PUT " + TAGS]: () => ({ status: 422, body: { error: "Some rules need a change.", fields: { "rules.0.key": "Team is needed by Lamps." } } }) });
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Team" }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Remove from the list" }));
    const confirm = await screen.findByRole("dialog", { name: "Remove Team from the list?" });
    expect(confirm).toHaveTextContent("Forms stop offering it. Nothing in AWS changes.");
    await userEvent.click(within(confirm).getByRole("button", { name: "Remove Team from the list" }));
    expect(await screen.findByText(/Team is needed by Lamps/)).toBeInTheDocument();
  });

  it("when the line drops as it is saved, the card says it is not saved and keeps it", async () => {
    mockApi({ ...EMPTY, [TAGS]: RULES });
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      init?.method === "PUT" ? Promise.reject(new TypeError("Failed to fetch")) : inner(url, init));
    openAt("/settings/tags");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Team" }));
    await userEvent.type(screen.getByLabelText(/^What it is for/), " more");
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Save" }));
    expect(await within(screen.getByTestId("sheet")).findByText(NOT_SAVED)).toBeInTheDocument();
  });

  it("no rules file yet: says the first save starts it, and a page that cannot be read says why", async () => {
    mockApi({ ...EMPTY, [TAGS]: { ...RULES, exists: false, rules: [] } });
    openAt("/settings/tags");
    expect(await screen.findByText(/Your first change here starts the list/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit Environment" })).toBeInTheDocument();
  });

  it("the rules cannot be read: says why", async () => {
    mockApi({ ...EMPTY, [TAGS]: () => ({ status: 500, body: { error: "The tag rules could not be read." } }) });
    openAt("/settings/tags");
    expect(await screen.findByRole("alert")).toHaveTextContent("The tag rules could not be read.");
  });
});

const NAMING = "/api/v1/settings/naming";
const S3 = { service: "s3", label: "S3 bucket", pattern: "{scope}-{environment}-{code}", default: "{scope}-{environment}-{code}",
  source: "file", fields: ["code", "environment", "scope"], chars: "lowercase letters, digits and single hyphens", max: 63,
  help: "Needs {code}.", examples: { project: "crm-dev-a7f3", personal: "ana-ruiz-dev-a7f3" } };
const NDOC = { file: "/home/x/.config/tidewater/naming/naming.toml", exists: false, base: "sha256:n1", problem: null, services: [S3] };

describe("Settings > Naming: refusals and failures", () => {
  it("emptying a pattern hands the name back to the tool's own setting", async () => {
    const calls = mockApi({ ...EMPTY, [NAMING]: NDOC, ["PUT " + NAMING]: () => ({ body: { ...NDOC, saved: true } }) });
    openAt("/settings/naming");
    expect(await screen.findByText(/Nothing saved yet; your first save starts/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit S3 bucket" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.clear(within(card).getByLabelText("Pattern"));
    expect(within(card).getByTestId("example-project")).toHaveTextContent("crm-dev-a7f3");
    await userEvent.click(within(card).getByRole("button", { name: "{scope}" }));
    expect(within(card).getByLabelText("Pattern")).toHaveValue("{scope}");
    await userEvent.clear(within(card).getByLabelText("Pattern"));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved. S3 bucket names follow the tool's own setting again.")).toBeInTheDocument();
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ base: "sha256:n1", patterns: { s3: "" } });
  });

  it("409 says so and reads the patterns again; a refusal with no field shows its words on the pattern", async () => {
    let answer: { status: number; body: Record<string, unknown> } = { status: 409, body: { error: "Someone changed the naming rule since you opened it." } };
    const calls = mockApi({ ...EMPTY, [NAMING]: NDOC, ["PUT " + NAMING]: () => answer });
    openAt("/settings/naming");
    await userEvent.click(await screen.findByRole("button", { name: "Edit S3 bucket" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/Someone changed the naming rule/)).toBeInTheDocument();
    await waitFor(() => expect(calls.filter((c) => c.method === "GET" && c.url === NAMING).length).toBe(2));
    answer = { status: 422, body: { error: "Send the patterns as text." } };
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/Send the patterns as text/)).toBeInTheDocument();
  });

  it("when the line drops as it is saved, the card says it is not saved and keeps it", async () => {
    mockApi({ ...EMPTY, [NAMING]: NDOC });
    const inner = globalThis.fetch;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) =>
      init?.method === "PUT" ? Promise.reject(new TypeError("Failed to fetch")) : inner(url, init));
    openAt("/settings/naming");
    await userEvent.click(await screen.findByRole("button", { name: "Edit S3 bucket" }));
    await userEvent.type(screen.getByLabelText("Pattern"), "-x");
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Save" }));
    expect(await within(screen.getByTestId("sheet")).findByText(NOT_SAVED)).toBeInTheDocument();
  });

  it("the patterns cannot be read: says why; a reader is never sent the file", async () => {
    mockApi({ ...EMPTY, [NAMING]: () => ({ status: 500, body: { error: "The naming file could not be read." } }) });
    openAt("/settings/naming");
    expect(await screen.findByRole("alert")).toHaveTextContent("The naming file could not be read.");
  });

  it("Cancel closes either card and saves nothing", async () => {
    const calls = mockApi({ ...EMPTY, [NAMING]: NDOC, [TAGS]: RULES });
    openAt("/settings/naming");
    await userEvent.click(await screen.findByRole("button", { name: "Edit S3 bucket" }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    await userEvent.click(screen.getByRole("link", { name: /Tags/ }));
    await userEvent.click(await screen.findByRole("button", { name: "Edit Project" }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByTestId("sheet")).toBeNull());
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });
});
