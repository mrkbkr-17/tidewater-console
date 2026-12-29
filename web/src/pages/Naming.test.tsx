import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "@/components/blocks/ops-testkit";
import { exampleCaption, exampleName, type NamingService, type ShownOnly } from "@/pages/Naming";

afterEach(() => vi.unstubAllGlobals());

const EMPTY = { "/api/v1/plugins": { plugins: [] }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] } };
const S3: NamingService = { service: "s3", label: "S3 bucket", pattern: "{scope}-{environment}-{region_short}-{code}",
  default: "{scope}-{environment}-{region_short}-{code}", source: "tool", fields: ["code", "environment", "region_short", "scope"],
  chars: "lowercase letters, digits and single hyphens", max: 63, help: "Needs {code}.",
  examples: { project: "crm-dev-use1-a7f3", personal: "ana-ruiz-dev-use1-a7f3" },
  title: "S3 buckets and table buckets", line: "New buckets and new table buckets start with this name. People can edit it." };
const POINTS: ShownOnly = { service: "s3_access_point", title: "S3 access points", pattern: "{project}-{environment}-{point}",
  line: "The project and environment come from the bucket. Access points you already have keep their names.",
  examples: { project: "crm-dev-loader", personal: "ana-ruiz-dev-loader" } };
const RS: NamingService = { service: "redshift_schema", label: "Redshift schema", pattern: "{scope}_{environment}",
  default: "{scope}_{environment}", source: "file", fields: ["code", "environment", "scope"],
  chars: "lowercase letters, digits and underscores", max: 127, help: "No region, no code.",
  examples: { project: "crm_dev", personal: "ana_ruiz_dev" } };
const DOC = { file: "/home/x/.config/tidewater/naming/naming.toml", exists: true, base: "sha256:aa", problem: null, services: [S3, RS] };

describe("Settings > Naming", () => {
  it("lists each service's pattern with example names and where it comes from", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": DOC });
    openAt("/settings/naming");
    const table = await screen.findByRole("table", { name: "Naming patterns" });
    expect(within(table).getByText("crm-dev-use1-a7f3")).toBeInTheDocument();
    expect(within(table).getByText("ana_ruiz_dev")).toBeInTheDocument();
    expect(within(table).getByText("Tool's own")).toBeInTheDocument();
    expect(within(table).getByText("Set here")).toBeInTheDocument();
    expect(screen.getByText(DOC.file)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Naming/ })).toBeInTheDocument();
  });

  it("names another tool's table under the list, with no warning", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": { ...DOC, others: ["ec2_server"] } });
    openAt("/settings/naming");
    expect(await screen.findByText("ec2_server")).toBeInTheDocument();
    expect(document.body.textContent).toContain("Also in it, for tools this console does not know: ec2_server. Kept as it is.");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("without another tool's table has no such line", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": { ...DOC, others: [] } });
    openAt("/settings/naming");
    await screen.findByText(DOC.file);
    expect(document.body.textContent).not.toContain("does not know");
  });

  it("a file that cannot be read is said on the page, and the refused save says it in the card", async () => {
    const words = "The naming file /home/x/naming.toml is not plain text. Nothing is saved over it.";
    mockApi({ ...EMPTY, "/api/v1/settings/naming": { ...DOC, problem: words, base: "unreadable", others: [] },
      "PUT /api/v1/settings/naming": () => ({ status: 422, body: { error: words, fields: {} } }) });
    openAt("/settings/naming");
    expect(await screen.findByRole("alert")).toHaveTextContent(words);
    await userEvent.click(screen.getByRole("button", { name: "Edit S3 bucket" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.type(within(card).getByLabelText("Pattern"), "{{scope}-{{code}");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(words)).toBeInTheDocument();
  });

  // Only what is installed: the server sends the services whose tool is plugged in.
  it("with the S3 tool alone shows S3's row and names no other service anywhere on the page", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": { ...DOC, services: [S3] } });
    openAt("/settings/naming");
    const table = await screen.findByRole("table", { name: "Naming patterns" });
    expect(within(table).getAllByRole("row")).toHaveLength(2);   // the heading row and S3's
    expect(within(table).getByText("S3 buckets and table buckets")).toBeInTheDocument();
    expect(within(table).getByText("New buckets and new table buckets start with this name. People can edit it.")).toBeInTheDocument();
    expect(within(table).queryByText("S3 access points")).toBeNull();   // an S3 that does not say how it names them
    expect(screen.getByRole("button", { name: "Edit S3 bucket" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/redshift|schema/i);
    await userEvent.click(screen.getByRole("button", { name: "Edit S3 bucket" }));
    expect(await screen.findByTestId("sheet")).toHaveTextContent("Naming: S3 buckets and table buckets");
    expect(document.body.textContent).not.toMatch(/redshift|schema/i);
  });

  it("with the S3 and Redshift tools shows both rows, S3 first", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": DOC });
    openAt("/settings/naming");
    const table = await screen.findByRole("table", { name: "Naming patterns" });
    const rows = within(table).getAllByRole("row").slice(1);
    expect(rows.map((r) => within(r).getAllByRole("cell")[0].textContent)).toEqual(["S3 buckets and table bucketsNew buckets and new table buckets start with this name. People can edit it.", "Redshift schemas"]);
    expect(screen.getByRole("button", { name: "Edit Redshift schema" })).toBeInTheDocument();
  });

  it("shows S3's access points without Edit, sorts by the row's name, and never sends them with a save", async () => {
    const doc = { ...DOC, shown_only: [POINTS] };
    const calls = mockApi({ ...EMPTY, "/api/v1/settings/naming": doc, "PUT /api/v1/settings/naming": () => ({ body: { ...doc, saved: true } }) });
    openAt("/settings/naming");
    const table = await screen.findByRole("table", { name: "Naming patterns" });
    const row = within(table).getByText("S3 access points").closest("tr")!;
    expect(row).toHaveTextContent(POINTS.line);
    expect(within(row).getByText("{project}-{environment}-{point}")).toBeInTheDocument();
    expect(within(row).getByText("crm-dev-loader")).toBeInTheDocument();
    expect(within(row).getByText("ana-ruiz-dev-loader")).toBeInTheDocument();
    expect(within(row).queryByRole("button")).toBeNull();
    await userEvent.click(within(table).getByRole("button", { name: "Service" }));
    expect(within(table).getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0].querySelector("div > div")!.textContent))
      .toEqual(["Redshift schemas", "S3 access points", "S3 buckets and table buckets"]);
    localStorage.clear();
    await userEvent.click(within(table).getByRole("button", { name: "Edit S3 bucket" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.type(within(card).getByLabelText("Pattern"), "{{scope}-{{code}");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(Object.keys((calls.find((c) => c.method === "PUT")!.body as { patterns: object }).patterns).sort()).toEqual(["redshift_schema", "s3"]);
  });

  it("a pattern the console cannot read leaves the row without a pattern and without an example", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": { ...DOC, shown_only: [{ ...POINTS, pattern: null, examples: null }] } });
    openAt("/settings/naming");
    const row = (await screen.findByText("S3 access points")).closest("tr")!;
    expect(row).toHaveTextContent(POINTS.line);
    expect(row).not.toHaveTextContent(/loader|\{/);
  });

  it("with the S3 tool alone saves only S3's pattern: the server keeps what the file has for the rest", async () => {
    const calls = mockApi({ ...EMPTY, "/api/v1/settings/naming": { ...DOC, services: [S3] },
      "PUT /api/v1/settings/naming": () => ({ body: { ...DOC, services: [{ ...S3, source: "file" }], base: "sha256:bb", saved: true } }) });
    openAt("/settings/naming");
    await userEvent.click(await screen.findByRole("button", { name: "Edit S3 bucket" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.type(within(card).getByLabelText("Pattern"), "{{scope}-{{code}");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ base: "sha256:aa", patterns: { s3: "{scope}-{code}" } });
  });

  it("with no tool plugged in says so in the card, with no row", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": { ...DOC, exists: false, base: "none", services: [] } });
    openAt("/settings/naming");
    expect(await screen.findByText("No service has a naming pattern to show.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Naming patterns" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/redshift|schema|S3/i);
  });

  it("edits a pattern in a pop-up card with a live example, and saves every pattern set here", async () => {
    const calls = mockApi({ ...EMPTY, "/api/v1/settings/naming": DOC,
      "PUT /api/v1/settings/naming": () => ({ body: { ...DOC, base: "sha256:bb", saved: true } }) });
    openAt("/settings/naming");
    await userEvent.click(await screen.findByRole("button", { name: "Edit Redshift schema" }));
    const card = await screen.findByTestId("sheet");
    expect(within(card).getByTestId("example-project")).toHaveTextContent("crm_dev");
    expect(within(card).getByTestId("example-caption")).toHaveTextContent(/^Project crm, and Personal for ana-ruiz; dev\.$/);
    const input = within(card).getByLabelText("Pattern");
    await userEvent.clear(input);
    await userEvent.type(input, "{{scope}");
    await userEvent.click(within(card).getByRole("button", { name: "{environment}" }));
    await userEvent.click(within(card).getByRole("button", { name: "{code}" }));
    expect(within(card).getByTestId("example-personal")).toHaveTextContent("ana_ruiz_dev_a7f3");
    expect(within(card).getByTestId("example-caption")).toHaveTextContent("Project crm, and Personal for ana-ruiz; dev and a made-up code.");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.some((c) => c.method === "PUT")).toBe(true));
    expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ base: "sha256:aa", patterns: { redshift_schema: "{scope}_{environment}_{code}" } });
    expect(await screen.findByText(/Saved. New redshift schema names follow/)).toBeInTheDocument();
  });

  it("shows the server's words on the pattern and keeps the card open", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": DOC,
      "PUT /api/v1/settings/naming": () => ({ status: 422, body: { error: "Some patterns need a change", fields: { "patterns.s3": "A pattern needs {account} or {code}, so names stay apart." } } }) });
    openAt("/settings/naming");
    await userEvent.click(await screen.findByRole("button", { name: "Edit S3 bucket" }));
    const card = await screen.findByTestId("sheet");
    await userEvent.type(within(card).getByLabelText("Pattern"), "{{scope}-{{environment}");
    await userEvent.click(within(card).getByRole("button", { name: "Save" }));
    expect(await within(card).findByText(/names stay apart/)).toBeInTheDocument();
  });

  it("says plainly when the file is broken", async () => {
    mockApi({ ...EMPTY, "/api/v1/settings/naming": { ...DOC, problem: "The naming file is broken, so the tools refuse new names." } });
    openAt("/settings/naming");
    expect(await screen.findByRole("alert")).toHaveTextContent(/broken/);
  });

  it("names only the parts a pattern uses under the examples", () => {
    expect(exampleCaption("{scope}-{environment}-{region_short}-{code}")).toBe("Project crm, and Personal for ana-ruiz; dev, us-east-1 and a made-up code.");
    expect(exampleCaption("{scope}_{environment}")).toBe("Project crm, and Personal for ana-ruiz; dev.");
    expect(exampleCaption("{scope}-{account}-{region}")).toBe("Project crm, and Personal for ana-ruiz; us-east-1 and account 111122223333.");
    expect(exampleCaption("{environment}")).toBe("dev.");
    expect(exampleCaption("")).toBe("");
  });

  it("writes example names each service's way", () => {
    expect(exampleName(S3, "{scope}-{environment}-{region_short}-{code}", "Sales Ops")).toBe("sales-ops-dev-use1-a7f3");
    expect(exampleName(RS, "{scope}_{environment}", "ana-ruiz")).toBe("ana_ruiz_dev");
  });
});
