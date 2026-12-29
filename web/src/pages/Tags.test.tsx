import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";

afterEach(() => vi.unstubAllGlobals());

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const RULES = [
  { key: "Owner", rule: "required", values: [], help: "Who is responsible for it" },
  { key: "Project", rule: "required", values: [], help: "What it is for" },
  { key: "Environment", rule: "required", values: ["dev", "prod"], help: "" },
  { key: "cost-center", rule: "required", values: ["4200", "4310"], help: "" },
];
const DOC = { file: "/home/x/.config/tidewater/tags/tags.toml", exists: true, rules: RULES, other_tags: false, base: "sha256:aa", problem: null };
const thing = (id: string, tags: Record<string, string>) => ({ id, name: id, tags });
const USED = { to_copy: [], tools: [{ id: "s3", name: "Amazon S3", read_at: "2026-12-20T06:00:00Z", total: 3,
  tags: [{ key: "cost-center", values: [{ value: "4200", count: 1 }, { value: "3900", count: 1 }] }, { key: "env", values: [{ value: "dev", count: 1 }] }, { key: "customer", values: [{ value: "northwind", count: 1 }] }],
  things: [thing("crm-1", { "cost-center": "4200" }), thing("crm-2", { "cost-center": "3900", customer: "northwind" }), thing("crm-3", { env: "dev" })] }] };
const PUT = { "PUT /api/v1/settings/tags": (_u: string, body: { rules: unknown[]; other_tags: boolean }) => ({ body: { ...DOC, rules: body.rules, other_tags: body.other_tags, base: "sha256:bb", saved: true } }) };
const start = (more: object = {}, at = "/settings/tags") => {
  const calls = mockApi({ ...EMPTY, "/api/v1/settings/tags/used": USED, "/api/v1/settings/tags": DOC, ...PUT, ...more });
  openAt(at);
  return calls;
};
const sent = (calls: ReturnType<typeof mockApi>) => calls.find((c) => c.method === "PUT")?.body;

describe("Settings > Tags", () => {
  it("lists the tags with what is in AWS now, and opens the things behind a count", async () => {
    start();
    const table = await screen.findByRole("table", { name: "Your tags" });
    expect(screen.getByText("4 tags. Changes here never change anything in AWS.")).toBeInTheDocument();
    expect(within(table).getByText("People and groups who can sign in")).toBeInTheDocument();
    expect(within(table).queryByRole("button", { name: "Edit Owner" })).toBeNull();
    await userEvent.click(await within(table).findByRole("button", { name: "cost-center: missing on 1" }));
    const card = await screen.findByTestId("sheet");
    expect(card).toHaveTextContent("1 without cost-center");
    expect(card).toHaveTextContent("1 with a value that's no longer on the list");
    expect(within(card).getByRole("button", { name: "Open crm-3" })).toBeInTheDocument();
  });

  it("opens the tool's own form for a thing's tags", async () => {
    const calls = start({ "/api/v1/plugins/s3/forms/tags": { contract: "v1", kind: "form", title: "Change tags", fields: [{ key: "tags", label: "Tags", kind: "list", pairs: true, source: "tags", was: { env: "dev" } }], submit: { label: "Continue", plan: {} } },
      "/api/v1/tags": { listed: true, rules: RULES, other_tags: false }, "/api/v1/tags/used": { values: {} } });
    await userEvent.click(await screen.findByRole("button", { name: "cost-center: missing on 1" }));
    await userEvent.click(await screen.findByRole("button", { name: "Open crm-3" }));
    expect(await screen.findByText("Not on your list. It stays until you remove it.")).toBeInTheDocument();
    expect(calls.some((c) => c.url === "/api/v1/plugins/s3/forms/tags?id=crm-3")).toBe(true);
  });

  it("adds a tag, and refuses another spelling of one that is there", async () => {
    const calls = start();
    await userEvent.click(await screen.findByRole("button", { name: "Add a tag" }));
    const card = await screen.findByTestId("sheet"), name = within(card).getByRole("textbox", { name: /^Name/ });
    await userEvent.type(name, "Cost Center");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText('cost-center is already on the list. AWS would see "Cost Center" as another tag.')).toBeInTheDocument();
    await userEvent.clear(name);
    await userEvent.type(name, "team");
    await userEvent.type(within(card).getByRole("textbox", { name: /^Values/ }), "data, web{enter}");
    await userEvent.click(within(card).getByRole("radio", { name: /These, or a new one/ }));
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved. Every tool offers team this way from now on.")).toBeInTheDocument();
    expect(sent(calls)).toEqual({ base: "sha256:aa", other_tags: false, rules: [...RULES, { key: "team", rule: "suggested", values: ["data", "web"], help: "", new_values: true }] });
  });

  it("opens with what was typed on a form", async () => {
    start({}, "/settings/tags?edit=cost-center&value=5100");
    expect(within(await screen.findByTestId("sheet")).getByRole("textbox", { name: /^Values/ })).toHaveValue("5100");
  });

  it("removes a tag after saying what stays", async () => {
    const calls = start();
    await screen.findByRole("button", { name: "cost-center: on 2 things" });
    await userEvent.click(screen.getByRole("button", { name: "Edit cost-center" }));
    await userEvent.click(within(await screen.findByTestId("sheet")).getByRole("button", { name: "Remove from the list" }));
    expect(await screen.findByText("2 things have this tag now. They keep it, and you can remove it from each one yourself.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Remove cost-center from the list" }));
    await waitFor(() => expect(sent(calls)).toEqual({ base: "sha256:aa", other_tags: false, rules: RULES.slice(0, 3) }));
  });

  it("brings in tags from AWS, and only shows those that are spelled differently", async () => {
    const calls = start();
    await screen.findByRole("button", { name: "cost-center: on 2 things" });
    await userEvent.click(screen.getByRole("button", { name: "Bring in tags from AWS" }));
    const card = await screen.findByTestId("sheet");
    expect(card).toHaveTextContent("Looks like Environment. On 1 thing in Amazon S3. Values: dev");
    await userEvent.click(within(card).getByRole("checkbox", { name: /customer/ }));
    await userEvent.click(within(card).getByRole("button", { name: "Add 1 tag" }));
    await waitFor(() => expect((sent(calls) as { rules: unknown[] }).rules.at(-1)).toEqual({ key: "customer", rule: "suggested", values: ["northwind"], help: "", new_values: true }));
  });

  it("lets people type tags of their own", async () => {
    const calls = start();
    await userEvent.click(await screen.findByRole("radio", { name: /People may also type their own/ }));
    expect(await screen.findByText("Saved. People may type tags of their own.")).toBeInTheDocument();
    expect(sent(calls)).toEqual({ base: "sha256:aa", other_tags: true, rules: RULES });
  });

  it("copies a tool's own list once and says so", async () => {
    const calls = start({ "/api/v1/settings/tags/used": { ...USED, to_copy: ["Amazon S3"] },
      "POST /api/v1/settings/tags/copy": { added: [{ tool: "Amazon S3", key: "Environment", values: ["test"] }] } });
    expect(await screen.findByText("Copied to this list from the settings of Amazon S3: Environment (test). Nothing in AWS changed.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST" && c.url.endsWith("/copy"))).toHaveLength(1);
  });

  it("works with no tool that answers, and says when there is no list or a broken one", async () => {
    start({ "/api/v1/settings/tags/used": { tools: [], to_copy: [] }, "/api/v1/settings/tags": { ...DOC, exists: false, rules: [], base: "none", problem: "The tag rules file is broken." } });
    expect(await screen.findByText(/No list is saved yet/)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("broken");
    expect(await screen.findAllByText("Not known yet")).toHaveLength(3);
  });
});
