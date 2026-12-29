import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "@/components/blocks/ops-testkit";
import { awsExpects, readEarly } from "@/lib/costs-budget";
import { COSTS_TOOL } from "@/test/costs-answer";
import { costsListsAnswer } from "@/test/costs-lists-answer";
import { COSTS_TOOL_SAVINGS, costsSavingsAnswer } from "@/test/costs-savings-answer";

// What S3 and Redshift worked out, in Ledger (contract costs-1): the buckets on What changed and the warehouses on Savings. Made-up answers.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const API = "/api/v1/plugins/ledger", PAGES = `${API}/pages/`;
type Doc = { data: Record<string, unknown> & { rows: Record<string, unknown>[] } };
const tool = (id: string, tabs: [string, string][]) => ({ ...COSTS_TOOL, id, name: id, section: { label: id, group: "AWS" }, tabs: tabs.map(([key, source]) => ({ key, label: key, kind: "list", source })) });
const S3 = tool("s3", [["buckets", "/v1/pages/buckets"]]), REDSHIFT = tool("redshift", [["overview", "/v1/pages/overview"], ["queries", "/v1/pages/queries"]]);
const bucket = (name: string, more = {}) => ({ id: `s3:${name}`, name, small: "Alex M. · us-east-1", amount: "0.67", amount_words: "+$0.67", under: "a month · +29 GB", estimate: true, kind: "old", why: "Mostly old versions, kept 90 days: $0.50 of $0.67.",
  bar: [{ kind: "old", label: "Old versions", share: 75 }, { kind: "files", label: "Files in use", share: 25 }], pill: null, button: { label: "See why", tool: "s3", open: `/v1/pages/buckets/${name}/growth?days=30` }, ...more });
const LATE = { tone: "crit", title: "The numbers for us-west-2 are 8 days old", text: "AWS did not answer for that region since Dec 20.", pill: "Some numbers are old", button: { label: "Try again", does: "answers" } };
function buckets(ask: URLSearchParams, late: boolean) {
  const none = ask.get("q") === "zebra", skip = Number(ask.get("skip") || 0);
  return { title: "The buckets behind it", words: "38 buckets cost more.", box: late ? LATE : null, days: Number(ask.get("days")), q: ask.get("q") || "", show: ask.get("show") || "all", search: "Search by bucket, owner or region", periods_label: "In the last",
    periods: [30, 90].map((key) => ({ key, label: `${key} days`, open: `/v1/pages/buckets?days=${key}` })), filters: [{ key: "all", label: "All", count: 38 }, { key: "old", label: "Old versions", count: 6 }],
    legend: [{ kind: "files", label: "Files in use" }, { kind: "old", label: "Old versions" }], heads: { name: "Bucket", amount: "Costs more by", why: "What is behind it" }, hide: "Hide the buckets",
    rows: none ? [] : [bucket(skip ? "trail-maps" : "harbor-photos"), bucket("garden-logs", { bar: [], why: "The reason is not known yet.", pill: { tone: "warn", label: "Up to Dec 20" } })],
    empty: none ? { title: "Nothing matches this search.", text: "" } : null, count: none ? 0 : 38, size: 25, skip, previous: skip ? 0 : null, next: skip ? null : 25 };
}
const GROWN = { name: "Amazon S3", words: "38 buckets cost $4.94 a month more.", amount: "4.94", count: 38, button: { label: "See the buckets", open: "/v1/pages/buckets?days=30" } };
const S3_ROW = (costsListsAnswer("changed") as Doc).data.rows.find((r) => r.name === "Amazon S3")!;

function changed(grown: unknown, { late = false, tools = [S3], extra = {} }: { late?: boolean; tools?: unknown[]; extra?: Record<string, Answer> } = {}) {
  return mockApi({ "/api/v1/plugins": { plugins: [COSTS_TOOL_SAVINGS, ...tools], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [PAGES]: (url: string) => {
      const at = url.slice(PAGES.length);
      if (at.startsWith("buckets")) return { body: { contract: "costs-1", state: "ok", data: buckets(new URLSearchParams(at.split("?")[1]), late) } };
      const doc = costsListsAnswer(at) as Doc | null;
      return doc ? { body: at.startsWith("changed") ? { ...doc, data: { ...doc.data, buckets: grown } } : doc } : { status: 404, body: { error: "No such page." } };
    }, ...extra });
}
const press = async (name: string | RegExp) => userEvent.click(await screen.findByRole("button", { name }));

describe("the buckets behind the row of Amazon S3", () => {
  it("open inside that row, and what is asked stays in the page's address", async () => {
    const calls = changed({ ...GROWN, key: S3_ROW.key }); openAt("/p/ledger/costs-changed");
    await press("See the buckets");
    const part = await screen.findByTestId("costs-buckets");
    expect(part.closest("li")).toHaveTextContent("Amazon S3");
    expect(window.location.search).toBe("?days=30");
    expect(within(part).getAllByRole("listitem")[0]).toHaveTextContent("harbor-photos Alex M. · us-east-1+$0.67a month · +29 GBMostly old versions, kept 90 days: $0.50 of $0.67.See why");
    expect(within(part).getAllByTestId("bucket-bar")).toHaveLength(1); // none when the reason is not known
    await press("Next");
    expect(await screen.findByText("trail-maps")).toBeInTheDocument();
    await press("90 days");
    await press(/^Old versions/);
    await userEvent.type(within(part).getByRole("searchbox"), "zebra");
    expect(await screen.findByText("Nothing matches this search.")).toBeInTheDocument();
    expect(Object.fromEntries(new URLSearchParams(window.location.search))).toEqual({ days: "90", show: "old", q: "zebra" });
    expect(calls.some((c) => c.url.endsWith("buckets?days=30&skip=25"))).toBe(true);
    await press("Hide the buckets");
    await waitFor(() => expect(screen.queryByTestId("costs-buckets")).toBeNull());
    expect(window.location.search).toBe("");
  });

  it("See why opens S3's own card, for this person; without S3 in the menu there is no such button", async () => {
    const calls = changed({ ...GROWN, key: S3_ROW.key }, { extra: { "/api/v1/plugins/s3/pages/": { contract: "v1", kind: "detail", title: "harbor-photos", line: "It grew by 29 GB.", facts: [], history: [], actions: [], links: [] } } });
    const page = openAt("/p/ledger/costs-changed?days=30&skip=25");
    await press("See why, trail-maps");
    expect(await within(await screen.findByRole("dialog", { name: "See why" })).findByText("It grew by 29 GB.")).toBeInTheDocument();
    expect(calls.some((c) => c.url === "/api/v1/plugins/s3/pages/buckets/trail-maps/growth?days=30")).toBe(true);
    page.unmount();
    changed({ ...GROWN, key: S3_ROW.key }, { tools: [] }); openAt("/p/ledger/costs-changed?days=30");
    expect(await screen.findByText("harbor-photos")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^See why, harbor/ })).toBeNull();
  });

  it("old numbers are said on top and beside the title, and Try again asks the tools", async () => {
    const calls = changed({ ...GROWN, key: S3_ROW.key }, { late: true, extra: { [`POST ${API}/lists/again`]: { status: "asked" } } }); openAt("/p/ledger/costs-changed?days=30");
    expect(await screen.findByTestId("buckets-old")).toHaveTextContent(LATE.title);
    expect(await screen.findByText("Some numbers are old")).toBeInTheDocument();
    await press("Try again");
    expect(await screen.findByText("Asking the tools again. This can take a minute.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(1);
  });

  it("without a row of its own it is a line under the list; no bucket grew: words, no button; a row that is not here: nothing", async () => {
    changed({ ...GROWN, key: null }); let page = openAt("/p/ledger/costs-changed");
    expect((await screen.findByText(GROWN.words)).closest("li")).toHaveTextContent("+$4.94");
    await press("See the buckets");
    expect(await screen.findByTestId("costs-buckets")).toBeInTheDocument();
    page.unmount();
    window.history.replaceState(null, "", "/");
    changed({ ...GROWN, key: S3_ROW.key, words: "No bucket grew, so its storage costs no more.", button: null }); page = openAt("/p/ledger/costs-changed");
    expect((await screen.findByText("No bucket grew, so its storage costs no more.")).closest("li")).toHaveTextContent("Amazon S3");
    expect(screen.queryByRole("button", { name: "See the buckets" })).toBeNull();
    page.unmount();
    for (const none of [{ ...GROWN, key: "elsewhere" }, null, undefined]) {
      const calls = changed(none); page = openAt("/p/ledger/costs-changed?days=30");
      expect(await screen.findByRole("list", { name: "What changed" })).toBeInTheDocument();
      expect(screen.queryByText(GROWN.words)).toBeNull();
      expect(screen.queryByTestId("costs-buckets")).toBeNull();
      if (!none) expect(calls.some((c) => c.url.includes("pages/buckets"))).toBe(false);
      page.unmount();
    }
  });
});

describe("a warehouse that could pause, on Savings", () => {
  const GO = { label: "Pick pause times", tool: "redshift", open: "/v1/week" }, MORE = { label: "See its busy and empty hours", tool: "redshift", open: "/v1/pages/queries" };
  const NOTHING = { title: "Nothing to show for reporting", text: "Tidewater can’t see everyone’s queries.", button: { label: "Check again", does: "answers" } };
  function savings(tools: unknown[], extra: Record<string, Answer> = {}) {
    return mockApi({ "/api/v1/plugins": { plugins: [COSTS_TOOL_SAVINGS, ...tools], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
      [PAGES]: (url: string) => {
        const at = url.slice(PAGES.length), doc = costsSavingsAnswer(at) as Doc | null;
        if (!doc) return { status: 404, body: { error: "No such page." } };
        const more = { amount: "38.20", amount_words: "$38.20 to $56.40", link: null, go: GO, more: MORE };
        if (at.startsWith("savings")) return { body: { ...doc, data: { ...doc.data, left_out: [NOTHING], rows: doc.data.rows.map((r) => (r.id === "redshift:trial-orders" ? { ...r, ...more } : r)) } } };
        return { body: at.startsWith("saving?") ? { ...doc, data: { ...doc.data, ...more } } : doc };
      }, ...extra });
  }

  it("shows both amounts and leads to the week in Redshift, from the row and from its card", async () => {
    savings([REDSHIFT]); openAt("/p/ledger/costs-savings");
    const row = (await screen.findByRole("button", { name: "trial-orders" })).closest("[role=row]") as HTMLElement;
    expect(row).toHaveTextContent("$38.20 to $56.40");
    expect(within(row).getByRole("link", { name: "Pick pause times, trial-orders" })).toHaveAttribute("href", "/app/p/redshift/queries#week");
    expect(within(row).getByRole("link", { name: "See its busy and empty hours, trial-orders" })).toHaveAttribute("href", "/app/p/redshift/queries");
    await press("trial-orders");
    expect(await within(await screen.findByRole("dialog")).findByRole("link", { name: /^Pick pause times/ })).toBeInTheDocument();
  });

  it("without Redshift in the menu the row has no way there", async () => {
    savings([]); openAt("/p/ledger/costs-savings");
    expect(await screen.findByText("$38.20 to $56.40")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Pick pause times/ })).toBeNull();
  });

  it("Check again in a box asks the tools", async () => {
    const calls = savings([REDSHIFT], { [`POST ${API}/lists/again`]: { status: "asked" } }); openAt("/p/ledger/costs-savings");
    await press(/^Check again/);
    expect(await screen.findByText("Asking the tools again. This can take a minute.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST").map((c) => c.url)).toEqual([`${API}/lists/again`]);
  });
});

it("AWS expects it only when AWS said so", () => {
  const early = (month_over: unknown) => readEarly({ data: { early_warning: { state: "likely", month_over } } })!.over;
  expect(awsExpects(early({ expected: "$668", budget: "$600", by: "aws" }))).toBe("AWS expects $668. Your budget is $600.");
  expect(awsExpects(early({ expected: "$196", budget: "$130", by: "days" }))).toBeNull();
  expect(early(undefined)).toBeNull();
  expect(early({ expected: "$668", budget: "$600", by: "me" })).toBeNull();
});
