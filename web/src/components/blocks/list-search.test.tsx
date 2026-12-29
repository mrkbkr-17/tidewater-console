import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt } from "./ops-testkit";
import { countLine, filterValues, haystack, narrow } from "./list-search";
import type { PageRow } from "@/lib/plugins";

// Contract section 4, "Search and filters" (first user: Tidewater S3's Buckets). Made-up buckets only.
const REGIONS = ["eu-west-1", "us-east-1", "us-west-2"];
const OWNERS = ["Sales team", "Finance", "Ops crew", "Ana Diaz"];
const bucket = (i: number): PageRow => ({
  key: `b${i}`, title: `dev-${OWNERS[i % 4].split(" ")[0].toLowerCase()}-raw-${String(i).padStart(3, "0")}`,
  status: i % 7 === 0 ? "Differs from the recipe" : "Matches the recipe", tone: i % 7 === 0 ? "attention" : "ok",
  open: `/v1/pages/buckets/b${i}`, details: REGIONS[i % 3], line: i === 42 ? "Quarterly invoices, kept seven years" : undefined,
  facets: { region: REGIONS[i % 3], owner: OWNERS[i % 4] }, tags: { project: i % 2 ? "crm" : "billing" },
});
const ROWS = Array.from({ length: 450 }, (_, i) => bucket(i));
const LIST = {
  contract: "v1", kind: "list", title: "Buckets", noun: { one: "bucket", many: "buckets" },
  search: { placeholder: "Search buckets" },
  filters: [{ key: "status", label: "Status" }, { key: "region", label: "Region" }, { key: "owner", label: "Owner" }],
  rows: ROWS,
};
const S3 = { id: "s3", name: "S3", version: "1", answering: true, section: { label: "S3" },
  tabs: [{ key: "buckets", label: "Buckets", kind: "list", source: "/v1/pages/buckets", find: true }],
  request_types: [], agents: [], now_checks: [] };
const DETAIL = { contract: "v1", kind: "detail", title: "dev-ops-raw-042", status: "Matches the recipe", tone: "ok", facts: [{ label: "Region", value: "eu-west-1" }] };

function api(extra: Record<string, unknown> = {}) {
  return mockApi({
    "/api/v1/plugins": { plugins: [S3], registered: [], folder: "/plugins.d" },
    "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] },
    "/api/v1/plugins/agents": { rows: [] },
    "/api/v1/plugins/s3/pages/buckets/b42": DETAIL,
    "/api/v1/plugins/s3/pages/buckets": LIST,
    ...extra,
  });
}
afterEach(() => vi.unstubAllGlobals());
const box = () => screen.getByRole("searchbox", { name: "Search buckets" }) as HTMLInputElement;
// The two tests that draw 400 rows and type into them take under a second alone, but ran out of vitest's 5 s when the machine was
// very busy (a full check beside other jobs). They get 20 s; what they check is as before.
const BUSY_MACHINE = 20_000;
const titles = () => within(screen.getByRole("list", { name: "Buckets" })).getAllByRole("button").map((b) => b.textContent || "");

describe("search and filters on a list page", () => {
  it("finds rows by every word in name, description, owner, region and tags, any case and order", () => {
    const hay = ROWS.map(haystack);
    expect(narrow(ROWS, hay, "INVOICES", {}).map((r) => r.key)).toEqual(["b42"]);
    expect(narrow(ROWS, hay, "billing finance", {}).every((r) => r.facets!.owner === "Finance" && (r.tags as Record<string, string>).project === "billing")).toBe(true);
    expect(narrow(ROWS, hay, "project=crm", {}).length).toBe(225);
    expect(narrow(ROWS, hay, "", { region: ["eu-west-1"], owner: ["Finance", "Sales team"] }).every((r) =>
      r.facets!.region === "eu-west-1" && ["Finance", "Sales team"].includes(String(r.facets!.owner)))).toBe(true);
    expect(filterValues(ROWS, { key: "status", label: "Status" })).toEqual([
      { value: "Matches the recipe", count: 385 }, { value: "Differs from the recipe", count: 65 }]);
    expect(countLine(LIST as never, 12, 450)).toBe("12 of 450 buckets");
    expect(countLine(LIST as never, 1, 1)).toBe("1 bucket");
  });

  it("stays quick for hundreds of rows", () => {
    const many = Array.from({ length: 2000 }, (_, i) => bucket(i));
    const t0 = performance.now();
    const hay = many.map(haystack);
    for (const q of ["d", "de", "dev", "dev-f", "dev-fi", "dev-fin eu"]) narrow(many, hay, q, { status: ["Matches the recipe"] });
    expect(performance.now() - t0).toBeLessThan(250);
  });

  it("narrows as the person types, shows N of M, keeps the words in the address, and shows 200 at a time", async () => {
    api();
    openAt("/p/s3/buckets");
    expect(await screen.findByText("450 buckets")).toBeInTheDocument();
    expect(titles()).toHaveLength(200);
    // By its words: looked up by role, the name of each of the 200 rows' buttons is worked out first (a third of a second).
    await userEvent.click(screen.getByText("Show 200 more of 250", { selector: "button" }));
    expect(titles()).toHaveLength(400);
    await userEvent.type(box(), "finance EU");
    await waitFor(() => expect(screen.getByText(/of 450 buckets/)).toBeInTheDocument());
    expect(titles().every((t) => t.includes("finance"))).toBe(true);
    expect(new URLSearchParams(window.location.search).get("q")).toBe("finance EU");
    await userEvent.clear(box());
    await waitFor(() => expect(window.location.search).toBe(""));
  }, BUSY_MACHINE);

  it("filters with chips (one of the picks within a chip, every chip together) and says when nothing matches", async () => {
    api();
    openAt("/p/s3/buckets");
    await screen.findByText("450 buckets");
    // Among the filters only, not among the 200 rows' buttons, for the same reason.
    await userEvent.click(within(screen.getByRole("group", { name: "Filters" })).getByRole("button", { name: "Filter by Region: All regions" }));
    await userEvent.click(await screen.findByRole("menuitemcheckbox", { name: /us-west-2/ }));
    await userEvent.keyboard("{Escape}");
    expect(await screen.findByText("150 of 450 buckets")).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).getAll("f.region")).toEqual(["us-west-2"]);
    await userEvent.type(box(), "invoices");
    expect(await screen.findByText(/No buckets match “invoices”, Region: us-west-2/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Clear the search" }));
    expect(await screen.findByText("450 buckets")).toBeInTheDocument();
    expect(window.location.search).toBe("");
  }, BUSY_MACHINE);

  it("opens with the search from the address (a shared link or Back)", async () => {
    api();
    openAt("/p/s3/buckets?q=raw-04&f.owner=Finance");
    expect(await screen.findByText("3 of 450 buckets")).toBeInTheDocument();
    expect(box().value).toBe("raw-04");
    expect(screen.getByRole("button", { name: /Owner: Finance/ })).toBeInTheDocument();
  });

  it("keeps the old look for a short list that asks for nothing", async () => {
    api({ "/api/v1/plugins/s3/pages/buckets": { contract: "v1", kind: "list", title: "Buckets", rows: ROWS.slice(0, 3) } });
    openAt("/p/s3/buckets");
    expect(await screen.findByText("3 rows")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("Ctrl K finds rows of a list marked find", () => {
  it("finds a bucket by a word of its description and opens its card", async () => {
    api();
    openAt("/");
    await screen.findAllByRole("link", { name: /S3/ });
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true })); });
    const input = await screen.findByRole("combobox", { name: "Search tasks, settings, pages and names" });
    await userEvent.type(input, "invoices");
    const hit = await screen.findByRole("option", { name: /dev-ops-raw-042/ });
    expect(hit).toHaveTextContent("S3 · Buckets");
    await userEvent.click(hit);
    const panel = await screen.findByTestId("sheet");
    expect(await within(panel).findByText("eu-west-1")).toBeInTheDocument();
    expect(new URLSearchParams(window.location.search).get("open")).toBe("b42");
  });

  it("says how many there are when more rows match than it shows", async () => {
    api();
    openAt("/");
    await screen.findAllByRole("link", { name: /S3/ });
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true })); });
    await userEvent.type(await screen.findByRole("combobox", { name: "Search tasks, settings, pages and names" }), "sales");
    expect(within(await screen.findByRole("group", { name: "Buckets and servers, 5 of 113" })).getAllByRole("option")).toHaveLength(5);
  });
});

it("shows selected facets and zero figures, and opens a plan independently of the detail", async () => {
  const calls = api({ "/api/v1/plugins/s3/pages/buckets": { ...LIST, board: [{ panels: [
    { kind: "stat", key: "count", label: "Total", value: 1, change: { direction: "up", label: "One added" } },
  ] }], rows: [{
    ...bucket(0), details: undefined, rich: { figures: [{ label: "Bytes", value: 0 }, { label: "Bad", value: {} }], facets: ["region"] },
    action: { key: "repair", label: "Repair bucket", plan: { action: "repair", bucket: "b0" } },
  }] } });
  openAt("/p/s3/buckets");
  const button = await screen.findByRole("button", { name: "Repair bucket" });
  expect(screen.getByText("↑")).toBeVisible();
  const row = within(button.closest("li")!);
  expect(row.getByText("Differs from the recipe")).toHaveClass("rounded-full");
  expect(row.getByText("0")).toBeVisible();
  expect(row.getByText(REGIONS[0])).toBeVisible();
  expect(row.queryByText(OWNERS[0])).toBeNull();
  expect(row.getByText("Bad")).toHaveTextContent("Bad —");
  await userEvent.click(button);
  await waitFor(() => expect(calls.filter(c => c.method === "POST")).toEqual([
    expect.objectContaining({ url: "/api/v1/plugins/s3/plan", body: { action: "repair", bucket: "b0" } }),
  ]));
  expect(calls.some(c => c.url.endsWith("/buckets/b0"))).toBe(false);
});
