import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer } from "./ops-testkit";
import { changeWords, money, monthApi, monthSource, type Month } from "@/lib/month-report";
import { COSTS_TOOL, costsAnswer } from "@/test/costs-answer";

// The month report: the card, one month in its pop-up card, nothing to show, what went wrong, and the file. Made-up numbers only.

const TOOL = { id: "ferry", name: "Ferry", version: "1", answering: true, section: { label: "Ferry" }, request_types: [], agents: [], now_checks: [],
  tabs: [{ key: "money", label: "Money", kind: "summary", source: "/v1/pages/money" }] };
const row = (name: string, amount: number | null, before: number | null, more = {}) => ({ name, amount, before, change: amount === null || before === null ? null : amount - before, ...more });
const split = (key: string, label: string, rows: unknown[], more = {}) => ({ key, label, head: label.slice(3), rows, more: 0, words: "", change_words: "", ...more });
const MONTH = {
  month: "2026-11", months: ["2026-12", "2026-11", "2026-10"], before_month: "2026-10", finished: true, currency: "USD", amount: 568.74, at_least: false, likely: null,
  before: 547.8, change: 20.94, against: "month", sentence: "", line: "", facts: ["Budget passed: reports."], missing: [], not_known: ["Tax never has a tag."], foot: "Made-up figures.", none: null,
  splits: [split("boat", "By boat", [row("Big", 30, 20), row("Same", 5, 5), row("Small", 4, 6), row("New", 3, null), row("No boat tag", 9, 1, { none: true })]),
    split("pier", "By pier", Array.from({ length: 60 }, (_, i) => row(`Pier ${i + 1}`, 60 - i, 0)), { more: 34 }),
    split("day", "By day", [row("2026-11-01", 3, null), row("2026-11-02", null, null), row("2026-11-03", 6, null)], { chart: "days" })],
} as unknown as Month;
const none = (more = {}) => ({ ...MONTH, amount: null, splits: [], none: { title: "No use found in November", line: "Nobody used a boat.", who: "", read: false, ...more } });
const REPORT = "/api/v1/plugins/ferry/month-report/money", FILE = "/api/v1/plugins/ferry/month-file/money?month=2026-11";

function show(answers: Record<string, Answer> = { [REPORT]: MONTH }, page: Record<string, unknown> = {}, path = "/p/ferry/money") {
  const calls = mockApi({
    "/api/v1/plugins": { plugins: [TOOL], registered: [], folder: "/plugins.d" }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    "/api/v1/plugins/ferry/pages/money": { contract: "v1", kind: "summary", title: "Money", line: "All paid.", month_report: { source: "/v1/pages/money" }, ...page }, ...answers });
  openAt(path);
  return () => calls.map((c) => c.url).filter((u) => u.includes("/month-"));
}
const dialog = () => screen.findByRole("dialog", { name: "Month report: Ferry" });
async function open() {
  await userEvent.click(await screen.findByRole("button", { name: "Open the report" }));
  return within(await dialog());
}
const lines = (d: Pick<typeof screen, "getAllByRole">) => d.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell").map((c) => c.textContent).join(" | "));
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("the card", () => {
  it("is on a page whose tool has a report, and asks nothing before it is opened", async () => {
    const asked = show();
    expect(await screen.findByTestId("month-report")).toHaveTextContent("Month reportWhat a whole month cost, and what went up.Open the report");
    expect(asked()).toEqual([]);
  });

  it.each([[undefined], [null], ["yes"], [{}], [{ source: "https://elsewhere.example/x" }], [{ source: "/v1/pages/../plan" }]])("an older tool, or an odd answer, has none: %j", async (month_report) => {
    show({}, { month_report });
    expect(await screen.findByText("All paid.")).toBeInTheDocument();
    expect(screen.queryByTestId("month-report")).toBeNull();
  });

  it("stands on the Costs overview, and Read again opens the card with the price", async () => {
    const api = "/api/v1/plugins/ledger/pages/";
    show({ "/api/v1/plugins": { plugins: [COSTS_TOOL], registered: [], folder: null },
      ...Object.fromEntries(["overview", "idle", "settings", "again"].map((a) => [api + a, a === "overview" ? { ...(costsAnswer(a, "overview") as object), month_report: { source: "/v1/pages/overview" } } : costsAnswer(a, "overview")])),
      "/api/v1/plugins/ledger/month-report/overview": none({ title: "Ledger has no figures for November yet", read: true }) }, {}, "/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Open the report" }));
    await userEvent.click(within(await screen.findByRole("dialog", { name: "Month report: Ledger" })).getByRole("button", { name: "Read again" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Month report: Ledger" })).toBeNull());
    expect(await screen.findByRole("dialog")).toHaveTextContent(/questions?/);
  });
});

describe("one month", () => {
  it("shows the total, its change, what went up first and what is not known", async () => {
    const asked = show();
    const d = await open();
    expect(await d.findByTestId("month-total")).toHaveTextContent("$568.74");
    expect(d.getByText("$20.94 more than in October ($547.80).")).toBeInTheDocument();
    expect(d.getByText("Biggest increase first")).toBeInTheDocument();
    expect(d.getAllByRole("columnheader").map((h) => h.textContent)).toEqual(["boat", "November", "October", "Change"]);
    expect(lines(d)).toEqual(["Big | $30.00 | $20.00 | ▲ up $10.00", "Same | $5.00 | $5.00 | no change", "Small | $4.00 | $6.00 | ▼ down $2.00",
      "New | $3.00 | not known | not known", "No boat tag | $9.00 | $1.00 | ▲ up $8.00"]);
    expect(d.getByText("Budget passed: reports.")).toBeInTheDocument();
    expect(d.getByText("Tax never has a tag.")).toBeInTheDocument();
    expect(d.getByText("Made-up figures.")).toBeInTheDocument();
    expect(asked()).toEqual([REPORT]);
  });

  it("goes to another month with Previous, Next and the list, and back without asking again", async () => {
    const asked = show({ [REPORT]: MONTH, [REPORT + "?month=2026-10"]: { ...MONTH, month: "2026-10", before_month: "2026-09", amount: 547.8, before: null, change: null },
      [REPORT + "?month=2026-12"]: { ...MONTH, month: "2026-12", before_month: "2026-11", finished: false, against: "same_days", amount: 474.1, before: 412, change: 62.1 } });
    const d = await open();
    await userEvent.click(await d.findByRole("button", { name: "Previous" }));
    expect(await d.findByText("The change is not known: there are no figures for September.")).toBeInTheDocument();
    expect(d.getByRole("button", { name: "Previous" })).toBeDisabled();
    await userEvent.click(d.getByRole("button", { name: "Next" }));
    expect(await d.findByText("$568.74")).toBeInTheDocument();
    await userEvent.selectOptions(d.getByRole("combobox", { name: "Month" }), "2026-12");
    expect(await d.findByText("$62.10 more than on the same days of November ($412.00).")).toBeInTheDocument();
    expect(d.getByText("December is not over. Only the days counted so far are in it.")).toBeInTheDocument();
    expect(d.getByRole("option", { name: "December, so far" })).toBeInTheDocument();
    expect(d.getByRole("columnheader", { name: "November, same days" })).toBeInTheDocument();
    expect(asked()).toEqual([REPORT, REPORT + "?month=2026-10", REPORT + "?month=2026-12"]);
  });

  it("a long split has pages and a search", async () => {
    show();
    const d = await open();
    await userEvent.click(await d.findByRole("button", { name: "By pier" }));
    expect(lines(d)).toHaveLength(25);
    expect(d.getByText("Page 1 of 3, 60 rows")).toBeInTheDocument();
    expect(d.getByText("34 more, not in this list.")).toBeInTheDocument();
    await userEvent.click(d.getByRole("button", { name: "Next page" }));
    expect(lines(d)[0]).toContain("Pier 26");
    await userEvent.type(d.getByRole("searchbox"), "pier 60");
    expect(lines(d)).toHaveLength(1);
    await userEvent.type(d.getByRole("searchbox"), "zzz");
    expect(d.getByText("Nothing fits. Try other words.")).toBeInTheDocument();
  });

  it("days are bars, and one that is not known says so", async () => {
    show();
    const d = await open();
    await userEvent.click(await d.findByRole("button", { name: "By day" }));
    expect(d.getByRole("img")).toHaveAccessibleName("Cost of each day of November. Nov 1: $3.00, Nov 2: not known, Nov 3: $6.00");
    expect(d.queryByRole("table")).toBeNull();
  });

  it("a missing part is said, and the total is at least that", async () => {
    show({ [REPORT]: { ...MONTH, at_least: true, before: 5, change: null, missing: ["us-west-2 could not be read."] } });
    const d = await open();
    expect(await d.findByTestId("month-total")).toHaveTextContent("At least $568.74");
    expect(d.getByText("A part is missing").parentElement).toHaveTextContent("us-west-2 could not be read.");
    expect(d.getByText("The change is not known.")).toBeInTheDocument();
  });
});

describe("nothing to show, and what went wrong", () => {
  it("an empty month says why, and has no file", async () => {
    show({ [REPORT]: none({ who: "Ask an editor.", read: true }) });
    const d = await open();
    expect(await d.findByRole("heading", { name: "No use found in November" })).toBeInTheDocument();
    expect(d.getByText("Ask an editor.")).toBeInTheDocument();
    expect(d.queryByRole("button", { name: "Read again" })).toBeNull(); // this page has no such card
    expect(d.getByRole("button", { name: "Download as CSV" })).toBeDisabled();
  });

  it("a failed read says so, and Try again reads it", async () => {
    let n = 0;
    show({ [REPORT]: () => (n++ ? { body: MONTH } : { status: 502, body: { error: "Ferry did not answer." } }) });
    const d = await open();
    expect(await d.findByRole("alert")).toHaveTextContent("The report could not be readFerry did not answer. Nothing has changed.");
    expect(d.getByRole("button", { name: "Download as CSV" })).toBeDisabled();
    await userEvent.click(d.getByRole("button", { name: "Try again" }));
    expect(await d.findByText("$568.74")).toBeInTheDocument();
  });
});

describe("the file", () => {
  let saved: { name: string; blob: Blob }[] = [];
  beforeEach(() => {
    saved = [];
    let last: Blob;
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: (b: Blob) => { last = b; return "blob:x"; }, revokeObjectURL: () => {} }));
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { saved.push({ name: this.download, blob: last }); });
  });

  it("is the whole month, from all its parts", async () => {
    show({ [REPORT]: MONTH, [FILE]: { text: "Name\na\n", rows: 1, after: "2", total: null }, [FILE + "&after=2"]: { text: "Name\nb\n", rows: 1, after: null, total: null } });
    const d = await open();
    await d.findByText("$568.74");
    await userEvent.click(d.getByRole("button", { name: "Download as CSV" }));
    expect(await screen.findByText("Downloaded ferry-2026-11.csv.")).toBeInTheDocument();
    expect(saved.map((s) => s.name)).toEqual(["ferry-2026-11.csv"]);
    expect(await new Response(saved[0].blob).text()).toBe("Name\na\nb\n");
  });

  it("one that could not be made says why, and nothing is saved", async () => {
    show({ [REPORT]: MONTH, [FILE]: () => ({ status: 502, body: { error: "Ferry did not answer." } }) });
    const d = await open();
    await d.findByText("$568.74");
    await userEvent.click(d.getByRole("button", { name: "Download as CSV" }));
    expect(await d.findByRole("alert")).toHaveTextContent("The file could not be made. Ferry did not answer.");
    expect(saved).toEqual([]);
  });
});

describe("the words", () => {
  it.each<[Partial<Month>, string]>([
    [{ change: -5 }, "$5.00 less than in October ($547.80)."], [{ change: 0 }, "The same as in October."], [{ sentence: "As the tool says." }, "As the tool says."],
    [{ against: "likely", likely: 600 }, "$600.00 is likely for all of November, $20.94 more than in October ($547.80)."],
    [{ against: "likely", likely: 600, change: null, before: null }, "$600.00 is likely for all of November. The change is not known: there are no figures for October."],
  ])("%j", (more, words) => expect(changeWords({ ...MONTH, ...more })).toBe(words));

  it("money, and the addresses", () => {
    expect([money(1234.5), money(-0.001), money(2, "EUR")]).toEqual(["$1,234.50", "$0.00", "€2.00"]);
    expect(monthApi("a", "/v1/pages/x/y")).toEqual({ report: "/api/v1/plugins/a/month-report/x/y", file: "/api/v1/plugins/a/month-file/x/y" });
    expect([monthApi("a", "/v1/pages/x?y=1"), monthApi("a", "/v1/plan"), monthSource(null), monthSource({ month_report: 4 })]).toEqual([null, null, null, null]);
  });
});
