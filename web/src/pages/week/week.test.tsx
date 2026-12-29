import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ADMIN_ME, mockApi, openAt } from "@/components/blocks/ops-testkit";
import { readWeek } from "@/lib/catalog-week";
import { brokeItems, brokeNotes, brokeRuns, costWeek, csvRows, lasted, sinceWords, span, when, whoWeek } from "@/lib/week";

// The Weekly summary: only what the tools send is counted; what they do not send is "Not known" or "At least". Made-up data.

const DAY = 86_400_000, NOW = Date.now();
const at = (days: number) => new Date(NOW - days * DAY).toISOString().slice(0, 16).replace("T", " ");
const HEAD = "Name,Kind,Chain,Region,Started (UTC),Minutes,Result,Why it failed,Cost,Read on (UTC)";
const run = (name: string, days: number, result: string, why = "") => `${name},Job,,eu-west-1,${at(days)},5,${result},"${why}",0.1,${at(0)}`;
const FILE = [HEAD, run("trips", 1, "Fine"), run("trips", 2, "Failed", "It ran out of memory, twice."), run("trips", 3, "Failed", "Older."), run("stations", 1, "Failed", "No table."), run("quiet", 1, "Fine")].join("\r\n") + "\r\n";
const file = (text: string, more = {}) => ({ text, rows: 5, after: null, total: 5, ...more });

const tool = (id: string, label: string, tabs: [string, string, string][]) => ({ id, name: `Tidewater ${label}`, version: "1", answering: true, section: { label }, request_types: [], agents: [], now_checks: [],
  tabs: tabs.map(([key, kind, source]) => ({ key, label: key, kind, source })) });
const GLUE = tool("glue", "AWS Glue", [["overview", "summary", "/v1/pages/overview"], ["work", "list", "/v1/pages/work"]]);
const COSTS = tool("ledger", "Ledger", [["overview", "summary", "/v1/pages/overview"], ["changed", "list", "/v1/pages/changed"]]);
const TRAIL = tool("cloudtrail", "AWS CloudTrail", [["overview", "summary", "/v1/pages/overview"], ["changes", "list", "/v1/pages/changes"]]);
const EC2 = tool("ec2", "Amazon EC2", [["overview", "summary", "/v1/pages/overview"]]);
const overview = (days: unknown[], read = NOW) => ({ contract: "costs-1", state: "ok", read_at: new Date(read).toISOString(), data: { days, by: { tool: [{ key: "ec2", name: "Amazon EC2" }] } } });
const DAYS = Array.from({ length: 16 }, (_, i) => { const day = new Date(NOW - (17 - i) * DAY).toISOString().slice(0, 10), up = i > 7 ? 3 : 0; return i > 14 ? { day, amount: null, tools: null } : { day, amount: String(10 + up), tools: { ec2: String(6 + up), s3: "4" } }; });
const CHANGES = (url: string) => {
  const q = new URL(url, "http://x").searchParams, who = q.get("person") || "", none = q.get("search") === "zebra", no = q.get("show") === "no", total = none ? 0 : no ? 2 : who ? 3 : 30;
  return { body: { contract: "v1", kind: "list", title: "Changes", empty: "x", rows: none ? [] : [{ key: "k1", title: "Ana stopped a server", parts: [{ text: "Ana", strong: true }, { text: " stopped a server" }], line: "EC2 · eu-west-1", side: "Mon 10:05", status: "Done", tone: "ok", open: "/v1/pages/changes/k1" }],
    paged: { source: "/v1/pages/changes", search: { key: "search", value: "" }, total, from: total ? 1 : 0, to: total ? 1 : 0, next: total > 1 ? "/v1/pages/changes?day=168&page=2" : null, previous: null, filters: [
      { key: "person", label: "Person", all: "Everybody", picked: who, choices: [{ value: "Ana", label: "Ana" }, { value: "Ben", label: "Ben" }] }, { key: "day", label: "Day", picked: "168", choices: [{ value: "168", label: "Last 7 days" }] }] } } };
};
const BOARD = { contract: "v1", kind: "summary", title: "CloudTrail", board: [{ panels: [{ kind: "ranked", title: "Who changed most, last 7 days", switch: [{ key: "week", label: "7 days", title: "Who changed most, last 7 days", rows: [{ label: "Ana", value: 21 }, { label: "Ben", value: 9 }] }] }] }] };
const NEED = { id: "n1", plugin: "glue", plugin_name: "Tidewater AWS Glue", title: "A table has a new column", why: "Nobody described it." };
const BEDROCK = tool("bedrock", "Amazon Bedrock", [["overview", "summary", "/v1/pages/overview"], ["limits", "list", "/v1/pages/limits"]]);
const NOTES_HEAD = "Name,ID,Region,What broke,Why,Broke (UTC),Works again (UTC),State,First seen (UTC)";
const NOTES = [NOTES_HEAD, `batch-worker,i-3,us-east-1,AWS stopped the server,AWS's reason.,${at(3)},${at(2)},Works again,${at(3)}`, `orders-api,i-1,us-east-1,The server was not stopped at its time,Nobody checked.,,,Still broken,${at(1)}`,
  `old-mail,i-9,us-east-1,AWS stopped the server,x,${at(4)},,Removed,${at(4)}`].join("\n") + "\n";
const notes = (more: { since?: string; read_at?: string } = {}): ReturnType<typeof file> & { since?: string } => file(NOTES, { since: new Date(NOW - 20 * DAY).toISOString(), read_at: new Date(NOW).toISOString(), ...more });
const ymd = (days: number) => new Date(NOW - days * DAY).toISOString().slice(0, 10);
const DAYS_BROKE = { items: [{ id: "t1", thing: "Dune Compact", what: "Many calls were refused", why: "AWS refused 294 calls, over a limit.", region: "us-east-1", start: ymd(4), before: false, end: ymd(2), over: true, page: "/v1/pages/limits" }], cut: false, unread: "", read_at: null };
const REDSHIFT = tool("redshift", "Amazon Redshift", [["overview", "summary", "/v1/pages/overview"], ["queries", "list", "/v1/pages/queries"], ["backups", "list", "/v1/pages/backups"]]);
const iso = (days: number, hour = "00") => `${ymd(days)}T${hour}:00:00Z`;
const RS = (id: string, what: string, more = {}) => ({ id, thing: "sample-market", what, why: "", region: "us-east-1", start: iso(3), before: false, end: null, over: false, end_before: false, page: "/v1/pages/queries", ...more });
/** Redshift's answer as the console passes it on: times, the first one at midnight. */
const TIMES_BROKE = { items: [RS("b", "No new backup", { start: iso(1, "08"), page: "/v1/pages/backups" }), RS("q", "Many queries failed", { end: iso(3, "03"), over: true }),
  RS("s", "The warehouse could not be used", { start: iso(4, "05"), before: true, end: iso(4, "09"), over: true, end_before: true })], cut: false, unread: "", read_at: iso(0), first: iso(30) };
const withRedshift = (more = {}) => ({ "/api/v1/plugins": { plugins: [REDSHIFT], registered: [], folder: null }, "/api/v1/plugins/redshift/broke": { ...TIMES_BROKE, ...more } });
const S3 = tool("s3", "Amazon S3", [["s3-overview", "summary", "/v1/pages/overview"], ["s3", "list", "/v1/pages/buckets"]]);
/** S3's answer as the console passes it on: every time is "or before", and the sign-in has no region. */
const S3_ITEM = (id: string, thing: string, what: string, more = {}) => ({ id, thing, what, why: "The check found its key disabled.", region: "us-east-1", start: iso(2, "17"), before: true, end: iso(1, "17"), over: true, end_before: true, page: `/v1/pages/buckets/${thing}`, ...more });
const S3_BROKE = { items: [S3_ITEM("a", "AWS sign-in", "Tidewater could not sign in to AWS", { region: "", end: null, over: false, end_before: false, page: "/v1/pages/overview" }),
  S3_ITEM("k", "sample-maps", "S3 could not use the encryption key"), S3_ITEM("c", "sample-logs", "Files were not copied")], cut: false, unread: "", read_at: iso(0), first: iso(30) };
const withS3 = (more = {}, id = "s3") => ({ "/api/v1/plugins": { plugins: [{ ...S3, id }], registered: [], folder: null }, [`/api/v1/plugins/${id}/broke`]: { ...S3_BROKE, ...more } });
const WHO = { from: "x", to: "y", changes: 30, complete: true, by: [{ key: "people", changes: 18, names: 2, top: [{ name: "Ana", changes: 12 }, { name: "Ben", changes: 6 }] }, { key: "programs", changes: 9, names: 1, top: [{ name: "nightly-backup", changes: 9 }] }, { key: "unclear", changes: 3, names: 1, top: [] }] };
/** The tools as they are now: EC2 and Bedrock say what broke, CloudTrail counts people and programs apart. */
const NOW_TOOLS = {
  "/api/v1/plugins": { plugins: [GLUE, COSTS, TRAIL, EC2, BEDROCK], registered: [], folder: null }, "/api/v1/plugins/ec2/list-file/csv/broke": notes(), "/api/v1/plugins/bedrock/broke": DAYS_BROKE,
  "/api/v1/plugins/cloudtrail/pages/changes": (url: string) => { const got = CHANGES(url), by = new URL(url, "http://x").searchParams.get("by") || "";
    return { body: { ...got.body, week: WHO, paged: { ...got.body.paged, filters: [...got.body.paged.filters, { key: "by", label: "Made by", all: "People and programs", picked: by, choices: [{ value: "people", label: "By people" }, { value: "programs", label: "By programs" }, { value: "unclear", label: "Not known which" }] }] } } }; },
};
const ALL = {
  "/api/v1/plugins": { plugins: [GLUE, COSTS, TRAIL], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [NEED], total: 1, not_answering: [] },
  "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
  "/api/v1/plugins/glue/list-file/work/runs/csv": file(FILE), "/api/v1/plugins/ledger/pages/overview": overview(DAYS),
  "/api/v1/plugins/cloudtrail/pages/overview": BOARD, "/api/v1/plugins/cloudtrail/pages/changes": CHANGES,
};
const show = (path: string, more: Record<string, unknown> = {}) => { const calls = mockApi({ ...ALL, ...more } as Parameters<typeof mockApi>[0]); openAt(path); return calls; };
const tile = async (label: string) => (await waitFor(() => { const t = [...screen.getByTestId("week-tiles").children].find((c) => c.textContent!.startsWith(label)); if (!t) throw new Error(label); return t; })) as HTMLElement;

beforeEach(() => sessionStorage.setItem("tw_first_run_shown", "1"));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); sessionStorage.clear(); localStorage.clear(); });

describe("what is counted", () => {
  it("one thing broke once, however many of its runs failed, and works again at the first run that worked", () => {
    const rows = brokeRuns(FILE, "glue")!;
    expect(rows.map((r) => [r.thing, r.fails, r.state])).toEqual([["stations", 1, "broken"], ["trips", 2, "back"]]);
    expect(rows[1].why).toBe("It ran out of memory, twice.");
    expect(brokeRuns([HEAD, run("a", 1, "Failed"), run("a", 2, "Fine")].join("\n"), "glue")![0].before).toBe(false);
    expect(rows[0].before).toBe(true);
    expect(brokeRuns("Other,Heads\n1,2\n", "glue")).toBeNull();
    expect(brokeRuns(HEAD + "\n", "glue")).toEqual([]);
  });

  it("the cost is the last 7 counted days beside the 7 before; an old or short reading is not known", () => {
    const c = costWeek(overview(DAYS), NOW);
    expect(c).toMatchObject({ old: false, change: 21, is: 91, rows: [{ name: "Amazon EC2", change: 21 }, { key: "s3", change: 0 }] });
    expect(costWeek(overview(DAYS), NOW + 5 * DAY)).toMatchObject({ old: true });
    expect(costWeek(overview(DAYS.slice(4)), NOW)).toMatchObject({ old: true });
    expect(costWeek({}, NOW)).toBeNull();
  });

  it("small things: a quoted cell, days over two months, how long", () => {
    expect(csvRows('a,b\n"x ""y"", z","1\n2"\n')).toEqual([{ a: 'x "y", z', b: "1\n2" }]);
    expect(span(Date.UTC(2026, 10, 28), Date.UTC(2026, 11, 5))).toBe("Saturday 28 November to Saturday 5 December");
    expect([lasted(60_000), lasted(7_200_000), lasted(3 * DAY)]).toEqual(["1 minute", "2 hours", "3 days"]);
  });
});

describe("what the tools send now", () => {
  it("EC2's notes: a missing time is not made up, and a removed server is neither broken nor working", () => {
    const { rows, left } = brokeNotes(NOTES, "ec2")!;
    expect(rows.map((r) => [r.thing, r.state, !!r.seen, r.back !== null])).toEqual([["orders-api", "broken", true, false], ["batch-worker", "back", false, true], ["old-mail", "gone", false, false]]);
    expect([left, brokeNotes(NOTES + "a,b,c,d,e,,,Still broken,\n", "ec2")!.left, brokeNotes("Other\n", "ec2")]).toEqual([false, true, null]);
  });

  it("Bedrock's days stay days, and an end that cannot be read is not still broken", () => {
    expect(brokeItems(DAYS_BROKE, "bedrock")!.rows[0]).toMatchObject({ days: true, state: "back", before: false });
    expect(brokeItems({ items: [{ ...DAYS_BROKE.items[0], end: null }] }, "bedrock")!.rows[0]).toMatchObject({ state: "back", back: null });
    expect(brokeItems({ items: [{ id: "x" }] }, "bedrock")).toEqual({ rows: [], left: true });
    expect(brokeItems({}, "bedrock")).toBeNull();
  });

  it("since when: a time, a day, a date for what is a week old, and nothing when it is not said", () => {
    const now = Date.parse("2026-12-25T17:00:00Z");
    expect([{ since: "2026-12-24T17:03:23Z" }, { since: "2026-12-12", since_or_before: true }, { since: "2026-11-14T00:00:00Z" }, { since: "2025-11-14T17:03:00+00:00" }, {}, { since: "soon" }].map((n) => sinceWords(n, now)))
      .toEqual(["Thursday, 17:03 UTC", "12 December, or earlier", "14 November", "14 November 2025, 17:03 UTC", null, null]);
    expect(when(Date.parse("2026-12-18T17:00:00Z"), now)).toBe("18 December, 17:00");
  });

  it("people and programs apart, or not at all", () => {
    expect(whoWeek(WHO)).toMatchObject({ people: { changes: 18 }, programs: { changes: 9 }, unclear: { changes: 3 }, complete: true });
    expect([whoWeek(undefined), whoWeek({ by: [WHO.by[0]] })]).toEqual([null, null]);
  });

  it("the page counts all three, with no At least when every tool knows its whole week", async () => {
    show("/week", NOW_TOOLS);
    await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("Broke63 work again, 2 still broken, 1 removed"));
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("3018 by people, 9 by programs, 3 where AWS does not say which. AWS refused 2 of them"));
    const card = screen.getByLabelText("What was changed, and by whom");
    expect(within(card).getByText("nightly-backup")).toBeVisible();
    expect(within(card).getByRole("button", { name: /Not known which/ })).toBeVisible();
    expect(screen.queryByTestId("week-missing")).toBeNull();
  });

  it("EC2 that noted only a part of the week, or nothing yet, or looked long ago: At least, and why", async () => {
    show("/week", { ...NOW_TOOLS, "/api/v1/plugins/ec2/list-file/csv/broke": notes({ since: new Date(NOW - 2 * DAY).toISOString(), read_at: new Date(NOW - 2 * DAY).toISOString() }) });
    await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("At least 6"));
    expect(screen.getByText(/Amazon EC2 has records only since .* Amazon EC2 last looked on/)).toBeVisible();
    cleanup();
    const { since: _, ...none } = notes();
    show("/week", { "/api/v1/plugins": { plugins: [EC2], registered: [], folder: null }, "/api/v1/plugins/ec2/list-file/csv/broke": { ...none, text: NOTES_HEAD + "\n", rows: 0 } });
    await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("Not knownNothing recorded yet"));
  });

  it("Redshift's times stay times, also at midnight, and 'or earlier' where it was only seen then", async () => {
    show("/week/broke", withRedshift());
    fireEvent.click(await screen.findByRole("button", { name: /many queries failed/ }));
    let card = await screen.findByRole("dialog");
    expect(card).toHaveTextContent(/Broke\w+day, 00:00 UTC/);
    expect(card).toHaveTextContent(/03:00 UTC, after 3 hours/);
    expect(within(card).getByRole("link", { name: "Open Amazon Redshift" })).toHaveAttribute("href", "/app/p/redshift/queries");
    fireEvent.click(within(card).getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(screen.getByRole("button", { name: /could not be used.*05:00, or earlier/ }));
    card = await screen.findByRole("dialog");
    expect(card).toHaveTextContent(/05:00 UTC, or earlier/);
    expect(card).toHaveTextContent(/09:00 UTC, or earlier/);
    expect(card).not.toHaveTextContent("after");
  });

  it("Redshift that knows the whole week counts in full; only a part, or something not read: At least; nothing known: Not known", async () => {
    const says = async (more: object, tileSays: string | RegExp) => { show("/week", withRedshift(more)); await waitFor(async () => expect(await tile("Broke")).toHaveTextContent(tileSays)); };
    await says({}, "Broke32 work again, 1 still broken");
    expect(screen.queryByTestId("week-missing")).toBeNull();
    cleanup();
    await says({ items: [] }, "0No tool saw a problem");
    cleanup();
    await says({ first: iso(2) }, "At least 3");
    expect(screen.getByText(/Amazon Redshift has records only since/)).toBeVisible();
    cleanup();
    await says({ first: null }, "At least 3");
    expect(screen.getByText("Amazon Redshift has information for only part of these 7 days.")).toBeVisible();
    cleanup();
    await says({ items: [], first: null }, "Not knownNothing recorded yet");
    cleanup();
    await says({ items: [], first: null, unread: "sample-market is a Serverless warehouse." }, "Not known");
    expect(screen.getByTestId("week-missing")).toHaveTextContent("sample-market is a Serverless warehouse.");
    expect(screen.queryByText(/has not recorded anything/)).toBeNull();
  });

  it("Redshift that is older or not turned on keeps nothing: At least, and no amber box", async () => {
    for (const status of [404, 409]) {
      show("/week", { ...NOW_TOOLS, "/api/v1/plugins": { plugins: [GLUE, REDSHIFT], registered: [], folder: null }, "/api/v1/plugins/redshift/broke": () => ({ status, body: { error: "no" } }) });
      await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("At least 2"));
      expect(screen.getByText("Only AWS Glue keeps a list of what broke. Amazon Redshift does not.")).toBeVisible();
      expect(screen.queryByTestId("week-missing")).toBeNull();
      cleanup();
    }
  });

  it("S3's rows: names keep their capital, times are 'or earlier', and a bucket's card opens from its list", async () => {
    show("/week/broke", withS3());
    fireEvent.click(await screen.findByRole("button", { name: /sample-maps\s*:\s*S3 could not use the encryption key.*17:00, or earlier/ }));
    let card = await screen.findByRole("dialog");
    expect(card).toHaveTextContent("The check found its key disabled.");
    expect(card).not.toHaveTextContent("after");
    expect(within(card).getByRole("link", { name: "Open Amazon S3" })).toHaveAttribute("href", "/app/p/s3/s3?open=sample-maps");
    fireEvent.click(within(card).getAllByRole("button", { name: "Close" })[0]);
    expect(screen.getByRole("button", { name: /sample-logs\s*:\s*files were not copied/ })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /AWS sign-in\s*:\s*Tidewater could not sign in to AWS/ }));
    card = await screen.findByRole("dialog");
    expect(card).toHaveTextContent("Not yet");
    expect(card).not.toHaveTextContent("Region");
    expect(within(card).getByRole("link", { name: "Open Amazon S3" })).toHaveAttribute("href", "/app/p/s3/s3-overview");
  });

  it("S3 counts in full, At least or Not known, also under its first id; an older one or one that is off keeps nothing", async () => {
    const says = async (more: object, tileSays: string, id?: string) => { show("/week", withS3(more, id)); await waitFor(async () => expect(await tile("Broke")).toHaveTextContent(tileSays)); };
    await says({}, "Broke32 work again, 1 still broken");
    expect(screen.queryByTestId("week-missing")).toBeNull();
    cleanup();
    await says({}, "Broke32 work again, 1 still broken", "buckets");
    cleanup();
    await says({ items: [] }, "0No tool saw a problem");
    cleanup();
    await says({ first: iso(2) }, "At least 3");
    cleanup();
    await says({ unread: "The last check could not run." }, "At least 3");
    cleanup();
    await says({ items: [], first: null, unread: "S3 has not checked its buckets yet, so what broke there is not known." }, "Not known");
    expect(screen.getByTestId("week-missing")).toHaveTextContent("S3 has not checked its buckets yet");
    cleanup();
    for (const status of [404, 409]) {
      show("/week", { "/api/v1/plugins": { plugins: [S3], registered: [], folder: null }, "/api/v1/plugins/s3/broke": () => ({ status, body: { error: "no" } }) });
      await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("Not known"));
      expect(screen.queryByTestId("week-missing")).toBeNull();
      cleanup();
    }
  });

  it("one that does not answer is named, and the others still count", async () => {
    show("/week", { ...NOW_TOOLS, "/api/v1/plugins/bedrock/broke": () => ({ status: 503, body: { error: "AWS could not be read" } }) });
    await waitFor(() => expect(screen.getByTestId("week-missing")).toHaveTextContent("One tool is missing from this pageAmazon Bedrock did not send its list of what broke, so that is not counted."));
    expect(await tile("Broke")).toHaveTextContent("At least 5");
  });

  it("a day has no clock time in its card; a need says since when", async () => {
    show("/week/broke", { ...NOW_TOOLS, "/api/v1/plugins/needs": { items: [{ ...NEED, since: ymd(2) }], total: 1, not_answering: [] } });
    fireEvent.click(await screen.findByRole("button", { name: /Dune Compact/ }));
    const card = await screen.findByRole("dialog");
    expect(card).not.toHaveTextContent(/\d\d:\d\d/);
    expect(within(card).getByRole("link", { name: "Open Amazon Bedrock" })).toHaveAttribute("href", "/app/p/bedrock/limits");
    fireEvent.click(within(card).getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Removed" }));
    expect(screen.getByText(/: AWS stopped the server/)).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: /Still needs somebody/ }));
    expect(await screen.findByText(/AWS Glue · since \w+day · Nobody described it\./)).toBeVisible();
  });

  it.each([["empty", ""], ["left out", undefined]])("a thing that needs somebody with its why %s: no loose dot, no Why in its card, not found by \"undefined\"", async (_, why) => {
    show("/week/needs", { "/api/v1/plugins/needs": { items: [{ ...NEED, why }, { ...NEED, id: "n2", title: "A job failed" }], total: 2, not_answering: [] } });
    const bare = await screen.findByRole("button", { name: /A table has a new column/ });
    expect(bare.textContent).toBe("A table has a new columnAWS Glue›");
    expect(screen.getByRole("button", { name: /A job failed/ })).toHaveTextContent("AWS Glue · Nobody described it.");
    fireEvent.click(bare);
    const terms = () => within(screen.getByTestId("sheet")).getAllByRole("term").map((t) => t.textContent);
    expect(terms()).toEqual(["Since", "Where"]);
    fireEvent.click(within(screen.getByTestId("sheet")).getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(screen.getByRole("button", { name: /A job failed/ }));
    expect(terms()).toEqual(["Since", "Where", "Why"]);
    fireEvent.click(within(screen.getByTestId("sheet")).getAllByRole("button", { name: "Close" })[0]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "undefined" } });
    expect(screen.getByText("Nothing matches")).toBeVisible();
  });

  it("the list of changes by people or by programs, asked of CloudTrail", async () => {
    const calls = show("/week/changed?by=programs", NOW_TOOLS);
    expect(await screen.findByRole("button", { name: "By programs" })).toHaveAttribute("aria-pressed", "true");
    expect(calls.some((c) => c.url.includes("by=programs"))).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "By people" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("by=people"))).toBe(true));
  });
});

const CATALOG = tool("catalog", "Catalog", [["find", "catalog", "/v1/pages/list"]]);
const THING = { id: "redshift:shop/dev/sales.orders", name: "sales.orders", kind: "table", where: "Table in shop", open: "/v1/pages/one?id=x" };
const WROTE = { what: "owner", title: "The owner changed", before: null, now: "Maya R.", by: "Maya R." as string | null, at: iso(2, "15"), by_person: true, thing: THING, word: null };
const CAME = { what: "column-new", title: "A new column: refund_reason", before: null, now: "refund_reason, varchar", by: "Amazon Redshift", at: iso(1, "06"), by_person: false, thing: THING, word: null };
const WORD = { what: "word", title: "A word was taken away: Refund", before: "Money back.", now: null, by: "Maya R.", at: iso(3, "09"), by_person: true, thing: null, word: { number: 4, word: "Refund", open: null } };
/** Catalog's answer: two changes by a person and a column that came. It searches and filters itself. */
const catalogWeek = (more: Record<string, unknown> = {}) => (url: string) => {
  const p = new URL(url, "http://x").searchParams, show = p.get("show") || "all", q = p.get("q") || "";
  const rows = q === "zebra" ? [] : [CAME, WROTE, WORD].filter((r) => show === "all" || r.what.startsWith(show));
  return { body: { contract: "catalog-1", screen: "week", example: false, now: new Date(NOW).toISOString(), read_at: null, sources: [], counting: null, data: { asked: { q, show }, since: ymd(7), names: true, line: "In the last 7 days: 2 changes by 1 person, and 1 column came or went.",
    total: 3, people: 1, most: [], filters: [["all", "All", 3], ["owner", "Owners", 1], ["column", "Columns that came or went", 1]].map(([key, label, count]) => ({ show: key, label, count, on: key === show })),
    found: rows.length, page: 1, pages: 1, per_page: 50, rows, empty: null, note: null, ...more } } };
};
const CAT = "/api/v1/plugins/catalog/pages/week";
const withCatalog = (answer: unknown, plugins: unknown[] = [GLUE, COSTS, TRAIL, EC2, BEDROCK, CATALOG]) => ({ ...NOW_TOOLS, "/api/v1/plugins": { plugins, registered: [], folder: null }, [CAT]: answer });

describe("what was changed in Catalog", () => {
  it("counts beside AWS's changes, apart from people and programs, with a row that opens its list", async () => {
    show("/week", withCatalog(catalogWeek()));
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("3318 by people, 9 by programs, 3 where AWS does not say which, 3 in Catalog. AWS refused 2 of them"));
    const card = screen.getByLabelText("What was changed, and by whom");
    expect(within(card).getByRole("link", { name: "See all 33" })).toBeVisible();
    fireEvent.click(within(card).getByRole("button", { name: /Catalog.*2 changes by 1 person, and 1 column came or went/ }));
    expect(await screen.findByText("1 to 3 of 3")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox", { name: "Changed where" }), { target: { value: "" } });
    expect(await screen.findByText("1 to 1 of 30")).toBeVisible();
  });

  it("a column that came is no person's change; a row leads to its table, a word to the words", async () => {
    show("/week/changed?in=catalog", withCatalog(catalogWeek()));
    fireEvent.click(await screen.findByRole("button", { name: /A new column: refund_reason.*sales.orders · seen in Amazon Redshift/ }));
    let card = await screen.findByRole("dialog");
    expect(card).toHaveTextContent("WhoNo person. Seen in Amazon Redshift");
    expect(card).toHaveTextContent("BeforeNothing, or not known");
    expect(within(card).getByRole("link", { name: "Open Catalog" })).toHaveAttribute("href", `/app/p/catalog/find?${new URLSearchParams({ open: THING.id })}`);
    fireEvent.click(within(card).getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(screen.getByRole("button", { name: /A word was taken away/ }));
    card = await screen.findByRole("dialog");
    expect(within(card).getByRole("link", { name: "Open Catalog" })).toHaveAttribute("href", "/app/p/catalog/find?tab=words");
  });

  it("Catalog searches and filters it", async () => {
    const calls = show("/week/changed?in=catalog", withCatalog(catalogWeek()));
    fireEvent.click(await screen.findByRole("button", { name: "Owners" }));
    expect(await screen.findByText("1 to 1 of 1")).toBeVisible();
    expect(calls.some((c) => c.url.includes("week?show=owner"))).toBe(true);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), { target: { value: "zebra" } });
    expect(await screen.findByText("Nothing matches")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(await screen.findByText("1 to 3 of 3")).toBeVisible();
  });

  it("names hidden stay hidden", async () => {
    show("/week/changed?in=catalog", withCatalog(catalogWeek({ names: false, rows: [{ ...WROTE, now: null, by: null }] })));
    fireEvent.click(await screen.findByRole("button", { name: /The owner changed/ }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("WhoNot shown: names are off in Catalog");
    expect(document.body).not.toHaveTextContent("Maya");
  });

  it("an older Catalog reads as before; one that does not answer is named, and one that knows its columns for a part only makes it At least", async () => {
    show("/week", withCatalog(() => ({ status: 404, body: { error: "No such page." } })));
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("3018 by people, 9 by programs, 3 where AWS does not say which. AWS refused 2 of them"));
    expect(screen.queryByTestId("week-missing")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Which tools" }));
    expect(await screen.findByText(/It does not send what was changed[.]/)).toBeVisible();
    cleanup();
    show("/week", withCatalog(() => ({ status: 502, body: { error: "no answer" } })));
    await waitFor(() => expect(screen.getByTestId("week-missing")).toHaveTextContent("Catalog did not send its list of changes, so they are not counted."));
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("At least 30"));
    cleanup();
    show("/week", withCatalog(catalogWeek({ note: "Columns that came or went are known since December 24." })));
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("At least 33"));
  });

  it("without CloudTrail it is At least, and says that AWS is not known; with nothing in it, Not known as before", async () => {
    show("/week", withCatalog(catalogWeek(), [CATALOG]));
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("At least 33 in Catalog. What was changed in AWS is not known"));
    expect(screen.getByText(/AWS CloudTrail is not in your menu/)).toBeVisible();
    cleanup();
    show("/week/changed", withCatalog(catalogWeek(), [CATALOG]));
    expect(await screen.findByText("1 to 3 of 3")).toBeVisible();
    expect(screen.getByText("What was changed in AWS is not known.")).toBeVisible();
    expect(screen.queryByRole("combobox", { name: "Changed where" })).toBeNull();
    cleanup();
    show("/week", withCatalog(catalogWeek({ total: 0, found: 0, rows: [], line: "Nothing was changed in Catalog in the last 7 days." }), [CATALOG]));
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("Not knownAWS CloudTrail is not in your menu"));
    expect(readWeek({ data: {} })).toBeNull();
  });
});

describe("the page", () => {
  it("four numbers from what the tools sent, and Costs is not asked to read again", async () => {
    const calls = show("/week");
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("30By 2 people and programs. AWS refused 2 of them"));
    expect(await tile("Still needs somebody")).toHaveTextContent("1As of today");
    expect(await tile("Broke")).toHaveTextContent("21 works again, 1 still broken");
    expect(await tile("Cost more")).toHaveTextContent("+$21.00About $91.00 in all. An estimate.");
    expect(screen.queryByTestId("week-missing")).toBeNull();
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
    expect(within(await screen.findByLabelText("What was changed, and by whom")).getByText("21 changes")).toBeVisible();
  });

  it("a tool that keeps nothing for a week makes it At least; with nothing seen it is Not known, never 0", async () => {
    const plugins = { plugins: [GLUE, COSTS, TRAIL, EC2], registered: [], folder: null };
    show("/week", { "/api/v1/plugins": plugins });
    await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("At least 2"));
    cleanup();
    show("/week", { "/api/v1/plugins": plugins, "/api/v1/plugins/glue/list-file/work/runs/csv": file(HEAD + "\n") });
    await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("Not knownNothing broke in AWS Glue"));
  });

  it("a quiet week says so", async () => {
    show("/week", { "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] }, "/api/v1/plugins/glue/list-file/work/runs/csv": file(HEAD + "\n") });
    await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("0No tool saw a problem"));
    expect(await screen.findByText("Nothing needs anybody")).toBeVisible();
  });

  it("tools that do not answer, and an old reading of the costs: the amber box, and Try again", async () => {
    const failed = () => ({ status: 502, body: { error: "no answer" } });
    show("/week", { "/api/v1/plugins/needs": { items: [NEED], total: 1, not_answering: ["Amazon S3"] }, "/api/v1/plugins/glue/list-file/work/runs/csv": failed,
      "/api/v1/plugins/ledger/pages/overview": overview(DAYS.slice(6)) });
    await waitFor(() => expect(screen.getByTestId("week-missing")).toHaveTextContent("Three tools are missing from this page"));
    expect(screen.getByTestId("week-missing")).toHaveTextContent("Ledger does not have all the recent days it needs to compare.");
    expect(await tile("Still needs somebody")).toHaveTextContent("At least 1");
    expect(await tile("Broke")).toHaveTextContent("Not known");
    expect(await tile("Cost")).toHaveTextContent("Not knownLedger was last read on");
    expect(screen.getByText(/^Ledger was last read on .+\. This card compares the last 7 days with the 7 before, and some of those days are missing\. Ledger can read again, and shows the price first\.$/)).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  });

  it("before the first reading of the costs the card says where to read them", async () => {
    show("/week", { "/api/v1/plugins/ledger/pages/overview": { contract: "costs-1", state: "never", data: null } });
    expect(await screen.findByText("Ledger has not been read yet, so there is nothing to compare. Open Ledger to read your costs. It shows the price first.")).toBeVisible();
  });

  it("without CloudTrail, Glue or Costs in the menu each part says so", async () => {
    show("/week", { "/api/v1/plugins": { plugins: [EC2], registered: [], folder: null } });
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("Not knownAWS CloudTrail is not in your menu"));
    expect(await tile("Broke")).toHaveTextContent("Not known");
    expect(await tile("Cost")).toHaveTextContent("Not knownLedger is not in your menu.");
  });

  /** A tool with no way to connect yet: its first page says so, and anything else is refused. */
  const OFF = (name: string) => ({ contract: "v1", kind: "summary", title: name, line: `Tidewater ${name} can't connect to AWS yet. You can look around with the sample data.`, cards: [] });
  const REFUSED = () => ({ status: 502, body: { error: "it can't connect to AWS yet" } });

  it("tools that are not connected are not asked, and none is named as failing", async () => {
    const calls = show("/week", { ...NOW_TOOLS, "/api/v1/plugins": { plugins: [GLUE, TRAIL, BEDROCK], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [NEED], total: 1, not_answering: [] },
      "/api/v1/plugins/glue/pages/overview": OFF("Glue"), "/api/v1/plugins/bedrock/pages/overview": OFF("Bedrock"), "/api/v1/plugins/cloudtrail/pages/overview": OFF("CloudTrail"),
      "/api/v1/plugins/glue/list-file/work/runs/csv": REFUSED, "/api/v1/plugins/bedrock/broke": REFUSED, "/api/v1/plugins/cloudtrail/pages/changes": REFUSED });
    await waitFor(async () => expect(await tile("Changed")).toHaveTextContent("Not knownAWS CloudTrail is not turned on yet."));
    await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("Not knownNone of the tools in your menu keeps a week’s list of what broke."));
    expect(screen.queryByTestId("week-missing")).toBeNull();
    expect(screen.getByRole("button", { name: /A table has a new column/ })).toHaveTextContent("AWS Glue · Nobody described it.");   // its name in the menu, also while it is off
    expect(document.body.textContent).not.toMatch(/did not answer|does not send it yet/);
    expect(calls.filter((c) => /runs\/csv|\/broke|pages\/changes/.test(c.url))).toEqual([]);
  });

  it("a tool that is connected later is asked then; one whose first page cannot be read is asked too", async () => {
    let on = false;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const calls = show("/week", { ...NOW_TOOLS, "/api/v1/plugins": { plugins: [GLUE, BEDROCK], registered: [], folder: null },
        "/api/v1/plugins/glue/pages/overview": () => ({ body: on ? { contract: "v1", kind: "summary", title: "Glue", cards: [] } : OFF("Glue") }), "/api/v1/plugins/bedrock/pages/overview": REFUSED, "/api/v1/plugins/bedrock/broke": REFUSED });
      await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("Not knownAmazon Bedrock did not answer."));
      expect(calls.some((c) => c.url.includes("runs/csv"))).toBe(false);
      on = true;
      await vi.advanceTimersByTimeAsync(61_000);
      await waitFor(async () => expect(await tile("Broke")).toHaveTextContent("At least 2"));
      expect(calls.some((c) => c.url.includes("runs/csv"))).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  it("Which tools, and a row's card with the way to the tool", async () => {
    show("/week");
    fireEvent.click(await screen.findByRole("button", { name: "Which tools" }));
    expect(await screen.findByText("Runs that failed and worked again, and what needs somebody")).toBeVisible();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
    fireEvent.click(await screen.findByRole("button", { name: /trips ?: the job failed/ }));
    expect(await screen.findByText("It ran out of memory, twice.")).toBeVisible();
    expect(screen.getByRole("link", { name: "Open AWS Glue" })).toHaveAttribute("href", "/app/p/glue/work");
  });
});

describe("the lists", () => {
  it("what broke: search and the two buttons", async () => {
    show("/week/broke");
    expect(await screen.findByText("1 to 2 of 2")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Still broken" }));
    expect(screen.getByText("1 to 1 of 1")).toBeVisible();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search" }), { target: { value: "zebra" } });
    expect(screen.getByText("Nothing matches")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.getByText("1 to 2 of 2")).toBeVisible();
  });

  it("what was changed: CloudTrail searches and cuts it, one person from the page's row", async () => {
    const calls = show("/week/changed?person=Ana");
    expect(await screen.findByText("1 to 1 of 3")).toBeVisible();
    fireEvent.change(screen.getByRole("combobox", { name: "Person" }), { target: { value: "" } });
    expect(await screen.findByText("1 to 1 of 30")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(calls.some((c) => c.url.includes("page=2"))).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /Ana stopped a server/ }));
    expect(await screen.findByRole("link", { name: "Open AWS CloudTrail" })).toHaveAttribute("href", "/app/p/cloudtrail/changes?p.day=168&open=k1");
  });

  it("an address that is no list opens the summary", async () => {
    show("/week/zebra");
    expect(await screen.findByRole("heading", { name: "Weekly summary" })).toBeVisible();
  });
});

describe("Home", () => {
  it("has the card, under Needs you, with the way in; the menu has no such entry", async () => {
    show("/");
    const card = await screen.findByLabelText("Weekly summary");
    await waitFor(() => expect(within(card).getByTestId("week-says")).toHaveTextContent("1 thing still needs somebody, 2 things broke, it cost $21.00 more."));
    expect(within(card).getByRole("link", { name: "Open the weekly summary" })).toHaveAttribute("href", "/app/week");
    expect(screen.getAllByRole("link", { name: /weekly summary/i })).toHaveLength(1);
  });

  it("says that the first summary is still to come while no tool has recorded anything", async () => {
    show("/", { ...withS3({ items: [], first: null }), "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] } });
    await waitFor(() => expect(screen.getByTestId("week-says")).toHaveTextContent("The first summary of problems and costs will be here after Tidewater has collected some data."));
  });

  it("says what is not known, also for somebody who only looks", async () => {
    show("/", { "/api/v1/me": { ...ADMIN_ME, roles: ["reader"], team_role: "" }, "/api/v1/plugins": { plugins: [EC2], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] } });
    await waitFor(() => expect(screen.getByTestId("week-says")).toHaveTextContent("Nothing needs anybody, what broke is not known, what it cost is not known yet."));
  });
});
