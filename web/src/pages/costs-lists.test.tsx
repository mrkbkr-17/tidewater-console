import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { readChanged, readPair, readWhy } from "@/lib/costs-lists";
import { COSTS_TOOL } from "@/test/costs-answer";
import { askWords, COSTS_TOOL_LISTS, costsListsAnswer, OLD_WORDS, type ListState } from "@/test/costs-lists-answer";

// Costs' two long lists (contract costs-1), Project and owner and What changed, against a made-up tool.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const API = "/api/v1/plugins/ledger", PAGES = `${API}/pages/`, PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`;
const EC2 = { ...COSTS_TOOL, id: "redshift", name: "Amazon Redshift", section: { label: "Amazon Redshift", group: "AWS" }, tabs: [{ key: "list", label: "Warehouses", kind: "list", source: "/v1/pages/list" }] };
function api(state: ListState = "fine", { extra = {}, asked = [], tool = COSTS_TOOL_LISTS }: { extra?: Record<string, Answer>; asked?: string[]; tool?: unknown } = {}): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: [tool, EC2], registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    [PAGES]: (url: string) => { const body = costsListsAnswer(url.slice(PAGES.length), state, asked); return body ? { body } : { status: 404, body: { error: "No such page." } }; }, ...extra });
}
const read = (calls: Call[], screen: string) => calls.filter((c) => c.url.startsWith(PAGES + screen)).map((c) => c.url.slice(PAGES.length));
const sent = (calls: Call[]) => calls.filter((c) => c.method === "POST").map((c) => [c.url.slice(API.length + 1), c.body]);
const press = async (name: string | RegExp, at: { getByRole: typeof screen.getByRole } = screen) => userEvent.click(at.getByRole("button", { name }));

describe("Project and owner", () => {
  const table = () => screen.findByRole("table", { name: "Project and owner" });
  const names = (t: HTMLElement) => within(t).getAllByRole("button").map((b) => b.textContent);

  it("is a fourth way to split; three boxes, and each project with who owns it", async () => {
    api(); openAt("/p/ledger/costs-where");
    await userEvent.click(await screen.findByRole("button", { name: "Project and owner" }));
    const t = await table();
    expect(window.location.search).toBe("?by=pair");
    expect(names(t)).toEqual(["shop", "reports", "research", "crm", "website", "No project tag"]);
    expect(within(t).getAllByRole("row")[2]).toHaveTextContent("reports$139.10Data team 80%Lena K. 20%+$33.10");
    expect(screen.getByTestId("pair-boxes")).toHaveTextContent("Has a project and an owner$432.0091%Every dollar here has somebody to ask.You can still tag$29.80Servers, buckets, logs and keys with no project tag.See what it isCan never have a tag$12.30");
    expect(screen.getByText("Showing 1 to 6 of 6. 25 on a page.")).toBeInTheDocument();
    expect(screen.getByText("Together $474.10")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    await press("By owner");
    expect(await screen.findByRole("table", { name: "Where it goes" })).toBeInTheDocument();
  });

  it("a name opens the card behind it; what has no tag says what can get one", async () => {
    api(); openAt("/p/ledger/costs-where?by=pair");
    await press("reports", within(await table()));
    const card = await screen.findByRole("dialog", { name: "reports" });
    await waitFor(() => expect(card).toHaveTextContent("By owner"));
    expect(card).not.toHaveTextContent("can get a tag");
    await userEvent.keyboard("{Escape}");
    await press("See what it is");
    expect(await screen.findByRole("dialog", { name: "No project tag" })).toHaveTextContent("$29.80 of this can get a tag. In Amazon S3 and Amazon EC2, choose “Tags missing” to find the things. The other $12.30 is tax and fees.");
  });

  it("a big account: the tool searches, narrows and sends page after page", async () => {
    const calls = api("many"); openAt("/p/ledger/costs-where?by=pair");
    expect(names(await table())).toHaveLength(25);
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();
    await press("Next");
    expect(await screen.findByText("Showing 26 to 50 of 64. 25 on a page.")).toBeInTheDocument();
    await press("Next");
    expect(await screen.findByText("Showing 51 to 64 of 64. 25 on a page.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    // "Show only these" is the same as the button No owner tag, from the first page on.
    await press("Show only these");
    expect(await screen.findByText("Showing 1 to 16 of 16. 25 on a page.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "No owner tag" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.type(screen.getByRole("searchbox", { name: "Search for a project or an owner" }), "atlas");
    expect(await screen.findByText("Showing 1 to 1 of 1. 25 on a page.")).toBeInTheDocument();
    expect(read(calls, "pair")).toEqual(["pair", "pair?skip=25", "pair?skip=50", "pair?show=noowner", "pair?q=atlas&show=noowner"]);
    await userEvent.type(screen.getByRole("searchbox"), " zzz");
    expect(await screen.findByRole("heading", { name: "Nothing matches" })).toBeInTheDocument();
    await press("Clear the search");
    expect(await screen.findByText("Showing 1 to 25 of 64. 25 on a page.")).toBeInTheDocument();
    expect(screen.getByRole("searchbox")).toHaveValue("");
  });

  it("the tags are not switched on: the tool's words, and how", async () => {
    api("off"); openAt("/p/ledger/costs-where?by=pair");
    expect(await screen.findByTestId("tags-off")).toHaveTextContent("Not split by project yetAWS leaves tags off its bill");
    expect(screen.queryByRole("searchbox")).toBeNull();
    await press("Show me how");
    expect(await screen.findByRole("heading", { name: "Turn on your tags in AWS’s bill" })).toBeInTheDocument();
  });

  it("old numbers: one box with the reason, and the list stays", async () => {
    api("old"); openAt("/p/ledger/costs-where?by=pair");
    const box = await screen.findByTestId("costs-old");
    expect(box).toHaveTextContent("These numbers are oldNothing has been read since Dec 24, four mornings ago.");
    expect(document.body.textContent!.split(OLD_WORDS)).toHaveLength(2);
    expect(await table()).toBeInTheDocument();
  });

  it("an older tool has no such page: no button, no error, also at that address", async () => {
    const older = { [`${PAGES}pair`]: () => ({ status: 404, body: { error: "No such page." } }) };
    const calls = api("fine", { extra: older, tool: COSTS_TOOL }); const page = openAt("/p/ledger/costs-where");
    await screen.findByRole("table", { name: "Where it goes" });
    await waitFor(() => expect(read(calls, "pair")).toHaveLength(1));
    expect(screen.queryByRole("button", { name: "Project and owner" })).toBeNull();
    page.unmount();
    api("fine", { extra: older, tool: COSTS_TOOL }); openAt("/p/ledger/costs-where?by=pair");
    expect(await screen.findByRole("table", { name: "Where it goes" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a list that can't be read is said, with the switch still there", async () => {
    api("fine", { extra: { [`${PAGES}pair`]: () => ({ status: 502, body: { error: "Costs: it failed" } }) } }); openAt("/p/ledger/costs-where?by=pair");
    expect(await screen.findByText(/it failed/)).toBeInTheDocument();
    await press("By tool");
    expect(await screen.findByRole("table", { name: "Where it goes" })).toBeInTheDocument();
  });
});

describe("What changed", () => {
  const list = () => screen.findByRole("list", { name: "What changed" });
  const why = async () => { await userEvent.click(await screen.findByRole("button", { name: "See why, Amazon Redshift for reports" })); return screen.findByRole("dialog", { name: "Amazon Redshift for reports" }); };

  it("in short, then each change with its label, its sentence and its days", async () => {
    api(); openAt("/p/ledger/costs-changed");
    const rows = within(await list()).getAllByRole("listitem");
    expect(rows).toHaveLength(9);
    expect(rows[0]).toHaveTextContent("Amazon Redshift for reports Still going onIt costs more each day since Dec 9: about $5.20 a day, before that about $3.00.+$31.20See why");
    expect(rows[5]).toHaveTextContent("Tax no project tag Follows the rest");
    expect(rows[8]).toHaveTextContent("All smaller changes+$2.50");
    expect(within(rows[0]).getByRole("img", { name: "The days of December" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "What changed" })).toBeInTheDocument();
    expect(screen.getByText("Dec 1 to 22 against Nov 1 to 22. The same number of days in both.")).toBeInTheDocument();
    expect(screen.getByTestId("costs-short")).toHaveTextContent("$412.00 → $474.10$62.10 more than in NovemberTwo things make up 80% of it. One is still going on, the other is over.Redshift, reports +$31.20EC2, research +$18.50All the rest +$12.40");
    expect(screen.getByText("One is still going on").tagName).toBe("B");
    expect(screen.getByText("Together +$62.10")).toBeInTheDocument();
  });

  it("search and buttons are the tool's; the smaller ones are then left out", async () => {
    const calls = api(); openAt("/p/ledger/costs-changed");
    await list();
    await press("Still going on");
    await waitFor(async () => expect(within(await list()).getAllByRole("listitem")).toHaveLength(1));
    await press("Went down");
    expect(await screen.findByText("Together −$1.60")).toBeInTheDocument();
    await userEvent.type(screen.getByRole("searchbox", { name: "Search for a service or a project" }), "tax");
    expect(await screen.findByText("No change fits this.")).toBeInTheDocument();
    await press("Show all");
    expect(await screen.findByText("All smaller changes")).toBeInTheDocument();
    expect([...new Set(read(calls, "changed"))]).toEqual(["changed", "changed?show=on", "changed?show=down", "changed?q=tax&show=down"]);
  });

  it("Overview leads to the tab; with an older tool, to the small card", async () => {
    api(); const page = openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: /So far, Dec 1 to 22/ }));
    expect(await list()).toBeInTheDocument();
    page.unmount();
    api("fine", { tool: COSTS_TOOL }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: /So far, Dec 1 to 22/ }));
    expect(await screen.findByRole("dialog", { name: "What changed since November" })).toBeInTheDocument();
  });

  it("See why asks AWS nothing; the button with the price sends one plan, and the answer stands on the card", async () => {
    const asked: string[] = [], plan = { action: "why", key: "changea", checksum: "made-up" };
    const calls = api("fine", { asked, extra: { [PLAN]: { status: "ready", line: askWords(), plan }, [APPLY]: () => { asked.push("changea"); return { body: { status: "done", state: "ok", message: "The warehouse ran more hours." } }; } } });
    openAt("/p/ledger/costs-changed");
    const card = await why();
    await waitFor(() => expect(card).toHaveTextContent("+$31.20against November$96.50Dec 1 to 22$65.30Nov 1 to 22"));
    expect(card).toHaveTextContent("If it goes on, that is about $69 more in a full month.");
    expect(within(card).getByRole("table", { name: "Each day of December beside the same day of November" })).toHaveTextContent("Dec 22");
    expect(within(card).getByTestId("why-ask")).toHaveTextContent("Want to know more?AWS can say whether more was used or the price went up. That is one question: 1 cent, at most 3. This month you paid $0.07 of $3.00.");
    expect(sent(calls)).toEqual([]);
    await press("Ask AWS for 1 cent", within(card));
    expect(await within(card).findByTestId("why-answer")).toHaveTextContent("What AWS addsThe warehouse ran more hours. The price of an hour is the same.Hours it ran, Nov 1 to 22261");
    expect(sent(calls)).toEqual([["plan", { action: "why", key: "changea" }], ["apply", { plan }]]);
    expect(within(card).queryByRole("button", { name: /Ask AWS/ })).toBeNull();
    expect(within(card).getByRole("button", { name: "Open Amazon Redshift" })).toBeInTheDocument();
  });

  it("a plan with another price is not made", async () => {
    const calls = api("fine", { extra: { [PLAN]: { status: "ready", line: askWords("fine", "0.09"), plan: { action: "why" } } } }); openAt("/p/ledger/costs-changed");
    const card = await why();
    await userEvent.click(await within(card).findByRole("button", { name: "Ask AWS for 1 cent" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent("Nothing was asked.");
    expect(sent(calls).map(([to]) => to)).toEqual(["plan"]);
  });

  it("the tool refuses, or AWS says no: said on the card", async () => {
    const no = "This would go over your limit of $3.00 a month. Raise it in Settings, or wait until next month.";
    api("fine", { extra: { [PLAN]: () => ({ status: 422, body: { error: "Costs: it could not use what was sent", fields: { ask: no } } }) } }); const page = openAt("/p/ledger/costs-changed");
    let card = await why();
    await userEvent.click(await within(card).findByRole("button", { name: "Ask AWS for 1 cent" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent(no);
    page.unmount();
    api("fine", { extra: { [PLAN]: { status: "ready", line: askWords(), plan: { action: "why" } }, [APPLY]: { status: "done", state: "refused", message: "AWS said no to this question." } } }); openAt("/p/ledger/costs-changed");
    card = await why();
    await userEvent.click(await within(card).findByRole("button", { name: "Ask AWS for 1 cent" }));
    expect(await within(card).findByRole("alert")).toHaveTextContent("AWS said no to this question.");
  });

  it("no button for who only looks, none that works while the numbers are old, and no question about tax", async () => {
    api("reader"); let page = openAt("/p/ledger/costs-changed");
    let card = await why();
    expect(await within(card).findByTestId("why-ask")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: /Ask AWS/ })).toBeNull();
    page.unmount();
    api("old"); page = openAt("/p/ledger/costs-changed");
    card = await why();
    expect(await within(card).findByRole("button", { name: "Ask AWS for 1 cent" })).toBeDisabled();
    expect(card).toHaveTextContent("It can be asked once AWS lets this computer in again.");
    expect(document.body.textContent!.split(OLD_WORDS)).toHaveLength(2);
    page.unmount();
    api(); openAt("/p/ledger/costs-changed");
    await userEvent.click(await screen.findByRole("button", { name: "See why, Tax" }));
    card = await screen.findByRole("dialog", { name: "Tax" });
    await waitFor(() => expect(card).toHaveTextContent("Nothing to do."));
    expect(within(card).queryByTestId("why-ask")).toBeNull();
  });

  it("no month before: the whole page says so; a quiet month has no bar", async () => {
    api("first"); const page = openAt("/p/ledger/costs-changed");
    expect(await screen.findByRole("heading", { name: "There is no month before it yet" })).toBeInTheDocument();
    expect(screen.getByText("This month against the month before.")).toBeInTheDocument();
    expect(screen.queryByRole("searchbox")).toBeNull();
    await press("Back to Overview");
    expect(await screen.findByRole("heading", { level: 1, name: "Ledger" })).toBeInTheDocument();
    page.unmount();
    api("calm"); openAt("/p/ledger/costs-changed");
    expect(await screen.findByTestId("costs-short")).toHaveTextContent("Nothing jumped.");
    expect(screen.queryByTestId("costs-short-bar")).toBeNull();
  });
});

describe("answers of the wrong shape", () => {
  it("what is no number is not known, and an odd row is left out", () => {
    for (const odd of [null, {}, { data: null }, { data: [] }]) {
      expect(readPair(odd).rows).toBeNull();
      expect(readChanged(odd).rows).toBeNull();
      expect(readWhy(odd)).toBeNull();
    }
    const [row, ...more] = readPair({ state: "ok", data: { rows: [{ key: "a", name: "a", amount: "lots", owners: [{ name: "x", share: "?" }, 3] }, 7, null] } }).rows!;
    expect(more).toEqual([]);
    expect(row).toMatchObject({ amount: null, change: null, same: false, owners: [{ name: "x", amount: null, share: null }] });
    expect(readChanged({ state: "ok", data: { rows: [{ key: "a", name: "a", kind: "new", days: ["1.00", null, "x"] }], short: { title: "x", words: "y", parts: [{ name: "a", change: "-1.00" }] } } }))
      .toMatchObject({ rows: [{ kind: "slowly", days: [1, null, null] }], short: { parts: [{ key: null, change: -1 }] }, said: "" });
  });

  it("a part below zero: no bar, only the words", async () => {
    const odd = costsListsAnswer("changed") as { data: { short: { parts: { change: string }[] } } };
    odd.data = { ...odd.data, short: { ...odd.data.short, parts: odd.data.short.parts.map((p, i) => (i ? p : { ...p, change: "-5.00" })) } };
    api("fine", { extra: { [`${PAGES}changed`]: odd } }); openAt("/p/ledger/costs-changed");
    expect(await screen.findByTestId("costs-short")).toHaveTextContent("Redshift, reports −$5.00");
    expect(screen.queryByTestId("costs-short-bar")).toBeNull();
  });
});
