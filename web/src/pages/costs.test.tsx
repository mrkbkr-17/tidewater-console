import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { toolLink } from "@/components/blocks/costs-view";
import { awsConsoleUrl } from "@/lib/plugins";
import { mockApi, openAt, type Answer, type Call } from "@/components/blocks/ops-testkit";
import { cents, range, usd, type Costs } from "@/lib/costs";
import { firstOnWay, readChange, readCosts, readUntagged } from "@/lib/costs-read";
import { cleanPage } from "@/lib/page-shape";
import { COSTS_TOOL, costsAnswer, dailyPlan, NEW_YES, type State } from "@/test/costs-answer";

// The Costs pages (contract costs-1), against a made-up tool.

afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); });

const API = "/api/v1/plugins/ledger", PLAN = `POST ${API}/plan`, APPLY = `POST ${API}/apply`;
const ADDRESSES = ["overview", "where", "where?by=tool", "where?by=project", "where?by=owner", "idle", "settings", "again", "change", "untagged", "one?by=project&value=reports", "one?by=tool&value=redshift"];
const EC2 = { ...COSTS_TOOL, id: "ec2", name: "Amazon EC2", section: { label: "Amazon EC2", group: "AWS" }, tabs: [{ key: "servers", label: "Servers", kind: "list", source: "/v1/pages/servers" }] };
function api(state: State = "overview", extra: Record<string, Answer> = {}, tools: unknown[] = [COSTS_TOOL, EC2]): Call[] {
  return mockApi({
    "/api/v1/plugins": { plugins: tools, registered: [], folder: null }, "/api/v1/plugins/needs": { items: [], total: 0, not_answering: [] },
    "/api/v1/plugins/now": { lines: [] }, "/api/v1/plugins/agents": { rows: [] }, "/api/v1/catalog": { tools: [] },
    ...Object.fromEntries(ADDRESSES.map((a) => [`${API}/pages/${a}`, costsAnswer(a, state)])),
    "/api/v1/plugins/ec2/pages/servers": { contract: "v1", kind: "list", title: "Servers", rows: [] },
    [PLAN]: (_url: string, body: unknown) => ({ body: { status: "planned", plan: body } }), [APPLY]: { status: "done", result: {} }, ...extra });
}
const sent = (calls: Call[], end: string) => calls.filter((c) => c.method === "POST" && c.url.endsWith(end)).map((c) => c.body);
const dialog = () => screen.findByRole("dialog");
const press = async (name: string | RegExp, at: { getByRole: typeof screen.getByRole } = screen) => userEvent.click(at.getByRole("button", { name }));

describe("Overview", () => {
  it("shows the four numbers, the biggest change and the splits, in the mockup's words", async () => {
    api(); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("Counted up to Dec 22")).toBeInTheDocument();
    expect(screen.getByText("What this AWS account spends, and on what. One account, in US dollars, before credits.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Likely this month/ })).toHaveTextContent("$668 of your $600 budget$68 over. AWS’s own guess for all of December.");
    expect(screen.getByRole("button", { name: /So far, Dec 1 to 22/ })).toHaveTextContent("$474.10+$62.10 against the same days in November.");
    expect(screen.getByRole("button", { name: /Nothing uses|nothing uses/ })).toHaveTextContent("$162.03 a month6 things you pay for and nothing uses.");
    expect(screen.getByRole("button", { name: /No project tag.*See what it is/ })).toHaveTextContent("9% of the spend so far. It can’t be counted to a project.");
    expect(screen.getByText(/^Biggest change:/)).toHaveTextContent("Biggest change: Amazon Redshift for reports, +$31.20 against the same days in November.");
    expect(screen.getAllByTestId("cost-chart")).toHaveLength(2);
    await press("What has a project tag");
    expect(screen.getByText(/The tags were switched on in September/)).toBeInTheDocument();
  });

  it("each number opens the card behind it", async () => {
    api(); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: /Likely this month/ }));
    expect(await dialog()).toHaveTextContent("Dec 23AWS has not counted this yet, so it is in neither number.—AWS’s guess for Dec 24 to 31$193.95Likely for December$668.05");
    await press("Change the budget", within(await dialog()));
    expect(await screen.findByRole("dialog", { name: "Ledger settings" })).toBeInTheDocument();
    await press("Cancel", within(await dialog()));
    await press(/So far, Dec 1 to 22/);
    expect(await dialog()).toHaveTextContent("Dec 1 to 22 against Nov 1 to 22.");
    await waitFor(async () => expect(await dialog()).toHaveTextContent("Together+$62.10"));
    await userEvent.keyboard("{Escape}");
    await press(/No project tag.*See what it is/);
    const bare = await screen.findByRole("dialog", { name: "No project tag, $42.10" });
    await waitFor(() => expect(bare).toHaveTextContent("These can never have a tag, $12.30"));
  });

  const NUMBERS = { "/api/v1/setup/aws-accounts": { v: 1, managed: "444455556666", tools: {}, sign_in: "111122223333" },
    "POST /api/v1/setup/aws-link": (_u: string, b: unknown) => ({ body: { v: 1, kind: "both", open: "https://example.awsapps.com/start/#/console?p=" + (b as { page: string }).page, page: "https://console.aws.amazon.com/", portal: "https://example.awsapps.com/start" } }) };
  const steps = () => screen.findByTestId("costs-steps");

  it("before the tags are on: no warning and no question mark, the costs by tool, and the quiet card only by project and by owner", async () => {
    api("tags-off"); const page = openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("By tool")).toBeInTheDocument();
    expect(screen.queryByTestId("tags-off")).toBeNull();
    expect(screen.queryByText("No project tag")).toBeNull();
    expect(screen.queryByText("By owner")).toBeNull();
    page.unmount();
    api("tags-off"); openAt("/p/ledger/costs-where");
    expect(await screen.findByRole("table", { name: "Where it goes" })).toBeInTheDocument();
    await press("By owner");
    expect(await screen.findByTestId("tags-off")).toHaveTextContent("Not split by owner yet");
    await press("Hide “By project” and “By owner”");
    expect(await screen.findByRole("table", { name: "Where it goes" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "By owner" })).toBeNull();
    await press("Show “By project” and “By owner”");
    expect(await screen.findByTestId("tags-off")).toBeInTheDocument();
  });

  it("the tags: the main account on top, the tags of Settings, and the way back", async () => {
    api("tags-off", { ...NUMBERS, "/api/v1/settings/tags": { file: "", exists: true, base: "", problem: null, rules: [{ key: "Owner" }, { key: "Team" }] } });
    openAt("/p/ledger/costs-where?by=project");
    await userEvent.click(await screen.findByRole("button", { name: "Show me how" }));
    expect(await screen.findByRole("heading", { name: "Turn on your tags in AWS’s bill" })).toBeInTheDocument();
    await waitFor(async () => expect(await steps()).toHaveTextContent("Use your main AWS account1111 2222 3333"));
    expect(await steps()).toHaveTextContent("Owner, TeamThese are the tags from Settings, Tags.");
    expect(await screen.findByRole("link", { name: "Open Cost allocation tags in AWS" })).toHaveAttribute("href", "https://example.awsapps.com/start/#/console?p=tags");
    expect(await steps()).toHaveTextContent("AWS asks which role to use. Choose one that may manage billing.");
    expect(screen.getByRole("link", { name: "Open the Account page in AWS", hidden: true })).toHaveAttribute("href", "https://console.aws.amazon.com/billing/home#/account");
    expect(screen.queryByRole("button", { name: "Show me how" })).toBeNull();
    await press("Ask an AI assistant");
    expect(await dialog()).toHaveTextContent("Choose the Activate button");
    expect(await dialog()).not.toHaveTextContent(/Team|1111/);   // nothing of the person's in the prompt
    await userEvent.keyboard("{Escape}");
    await press("Back to Ledger");
    expect(await screen.findByTestId("tags-off")).toBeInTheDocument();
  });

  it("a tool that sends its own steps: its words, with the console's account, role, Access denied, Try again and star", async () => {
    const step = (title: string, more: object = {}) => ({ title, ...more }), url = "https://console.aws.amazon.com/costmanagement/";
    const sent = (account: string, steps: object[]) => ({ contract: "v1", kind: "detail", title: "Let this account see its own costs, says the tool", facts: [], aws_steps: { version: 1, account, line: "The tool's own line.", steps, undo: "To undo it, clear the same tick." } });
    const folded = (text: string) => ({ fold: { title: "AWS says “Access denied”?", text } });
    api("tags-off", { ...NUMBERS,
      "/api/v1/plugins/ledger/pages/steps-linked": sent("main", [step("Open Billing in AWS", { line: "If AWS asks you to sign in, sign in to your main account. Use a role that may manage billing.", button: { label: "Open Billing in AWS", url }, ...folded("All in one sentence.") }), step("Come back here and try again")]),
      "/api/v1/plugins/ledger/pages/steps-explorer": sent("managed", [step("Open Billing in AWS", { button: { label: "Open Billing in AWS", url }, ...folded("Its main account decides.") })]) });
    openAt("/p/ledger/costs-where?steps=explorer");
    expect(await screen.findByText("The tool's own line.")).toBeInTheDocument();
    await waitFor(async () => expect(await steps()).toHaveTextContent("Use this AWS account4444 5555 6666"));
    await userEvent.click(screen.getByRole("button", { name: "Let this account see its own costs", hidden: true }));
    await waitFor(async () => expect(await steps()).toHaveTextContent("Use your main AWS account1111 2222 3333"));
    expect(await steps()).toHaveTextContent("AWS asks which role to use. Choose one that may manage billing.");
    expect(await steps()).not.toHaveTextContent("All in one sentence.");
    expect(screen.getByRole("link", { name: "Open the Account page in AWS", hidden: true })).toHaveAttribute("href", "https://console.aws.amazon.com/billing/home#/account");
    expect(screen.getByRole("button", { name: "Ask an AI assistant" })).toBeInTheDocument();
    await press("Try again");
    expect(await dialog()).toBeInTheDocument();
  });

  it("Compute Optimizer from the settings and Cost Explorer on the first day name the account Tidewater manages", async () => {
    api("overview", NUMBERS); const page = openAt("/p/ledger/costs-overview");
    await press("Settings", { getByRole: (await screen.findByTestId("costs"), within(screen.getByTestId("costs")).getByRole) });
    await press("Turn on AWS Compute Optimizer", within(await dialog()));
    await waitFor(async () => expect(await steps()).toHaveTextContent("Use this AWS account4444 5555 6666"));
    expect(screen.queryByRole("dialog")).toBeNull();
    page.unmount();
    api("new", NUMBERS); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Open Cost Explorer once" }));
    expect(await steps()).toHaveTextContent("choose the “Launch Cost Explorer” button");
    await userEvent.click(screen.getByRole("button", { name: "Let this account see its own costs", hidden: true }));
    expect(await screen.findByRole("heading", { name: "Let this account see its own costs" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("the first day, and an account AWS shows nothing", async () => {
    api("new"); const page = openAt("/p/ledger/costs-overview");
    expect(await screen.findByRole("heading", { name: "AWS is getting your numbers ready" })).toBeInTheDocument();
    expect(screen.queryByText(/Counted up to/)).toBeNull();
    page.unmount();
    const calls = api("refused", { [APPLY]: { status: "done", message: "AWS still says no." } }); openAt("/p/ledger/costs-overview");
    expect(await screen.findByRole("heading", { name: "AWS won’t show this account its costs" })).toBeInTheDocument();
    // Trying costs the same as Read again, so the price comes first.
    await press("Try again");
    await userEvent.click(await screen.findByRole("button", { name: "Read again for about 5 cents" }));
    expect(await screen.findByText("AWS still says no.")).toBeInTheDocument();
    expect(sent(calls, "/apply")).toEqual([{ plan: { action: "ask" } }]);
  });

  it("all tidy", async () => {
    api("calm"); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("Nothing. Tidewater looks again every morning.")).toBeInTheDocument();
    expect(screen.getByText("Only tax and fees, which can never have a tag.")).toBeInTheDocument();
  });
});

describe("Where it goes", () => {
  it("sorts, searches, and opens what is behind a name", async () => {
    api(); openAt("/p/ledger/costs-where");
    const table = await screen.findByRole("table", { name: "Where it goes" });
    const names = () => within(table).getAllByRole("row").slice(1).map((r) => within(r).getByRole("button").textContent);
    expect(names()).toEqual(["shop", "reports", "research", "No project tag", "crm", "website"]);
    await press("Project", within(table));
    expect(names()[0]).toBe("crm");
    expect(screen.getByText("Showing 6 of 6. 25 on a page.")).toBeInTheDocument();
    await press("reports", within(table));
    const card = await screen.findByRole("dialog", { name: "reports" });
    await within(card).findByText("By tool");
    for (const words of ["$139.10", "By tool", "By owner", "Not in use", "export-worker"]) expect(card).toHaveTextContent(words);
    expect(card).not.toHaveTextContent("By project");
    await userEvent.keyboard("{Escape}");
    await userEvent.type(screen.getByRole("searchbox"), "zzz");
    expect(await screen.findByRole("heading", { name: "Nothing matches" })).toBeInTheDocument();
    await press("Clear the search");
    await press("By tool");
    expect(await screen.findByRole("button", { name: "Other AWS services" })).toBeInTheDocument();
    expect(window.location.search).toBe("?by=tool");
  });

  it("without tags there is no split by project, but one by tool", async () => {
    api("tags-off"); openAt("/p/ledger/costs-where?by=project");
    expect(await screen.findByTestId("tags-off")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Where it goes" })).toBeNull();
    await press("By tool");
    expect(await screen.findByRole("table", { name: "Where it goes" })).toBeInTheDocument();
  });
});

describe("Not in use", () => {
  it("chips narrow it; it opens a tool that is there and AWS for the rest", async () => {
    // The tool sends no address in AWS yet; one that does gets the button.
    const idle = costsAnswer("idle") as { data: { rows: object[] } };
    idle.data.rows = idle.data.rows.map((r) => ((r as { from: string }).from === "aws" ? { ...r, url: "https://us-east-1.console.aws.amazon.com/rds/home" } : r));
    api("overview", { [`${API}/pages/idle`]: idle }); openAt("/p/ledger/costs-idle");
    const table = await screen.findByRole("table", { name: "Not in use" });
    expect(within(table).getAllByRole("button", { name: "Open in EC2" })).toHaveLength(3);
    expect(within(table).getAllByRole("link", { name: "Open in AWS" })).toHaveLength(2);
    expect(within(table).queryByRole("button", { name: "Open in S3" })).toBeNull();   // S3 is not plugged in here
    await press(/^Other AWS services 2/);
    expect(screen.getByText("Together $57.67 a month")).toBeInTheDocument();
    await press(/^All 6/);
    await userEvent.click(within(table).getAllByRole("button", { name: "Open in EC2" })[0]);
    expect(window.location.pathname).toBe("/app/p/ec2/servers");
  });

  it("a thing with a page of its own in a tool gets a link to it", async () => {
    const idle = costsAnswer("idle") as { data: { rows: { name: string; from: string }[] } };
    idle.data.rows = idle.data.rows.map((r) => (r.from === "s3" ? { ...r, url: "/p/ec2/servers?open=old-thing" } : r));   // the S3 tool's id is not "s3"
    api("overview", { [`${API}/pages/idle`]: idle }); openAt("/p/ledger/costs-idle");
    const table = await screen.findByRole("table", { name: "Not in use" });
    expect(within(table).getByRole("link", { name: "Open in S3" })).toHaveAttribute("href", "/app/p/ec2/servers?open=old-thing");
    expect(within(table).getAllByRole("button", { name: "Open in EC2" })).toHaveLength(3);
  });

  it("Hide plans and applies, and can be taken back", async () => {
    const calls = api(); openAt("/p/ledger/costs-idle");
    await userEvent.click(await screen.findByRole("button", { name: "Hide crm-old-db" }));
    expect(await screen.findByText("crm-old-db is hidden here. Nothing changed in AWS.")).toBeInTheDocument();
    expect(sent(calls, "/apply")).toEqual([{ plan: { action: "hide", id: "aws:crm-old-db" } }]);
    await press("Undo");
    await waitFor(() => expect(sent(calls, "/apply")[1]).toEqual({ plan: { action: "unhide", id: "aws:crm-old-db" } }));
  });

  it("with all hidden it offers them back", async () => {
    const calls = api("calm"); openAt("/p/ledger/costs-idle");
    await userEvent.click(await screen.findByRole("button", { name: "Show the 6 you hid" }));
    await waitFor(() => expect(sent(calls, "/apply")).toEqual([{ plan: { action: "unhide", id: "all" } }]));
  });
});

describe("what costs money or changes a setting", () => {
  it("Read again says the price first; nothing is sent before the yes", async () => {
    const calls = api("overview", { [APPLY]: { status: "done", message: "Done. AWS has nothing newer than Dec 22." } }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Read again" }));
    await waitFor(async () => expect(await dialog()).toHaveTextContent("takes 5 questions, so about 5 cents. AWS charges more for long answers: at most 15 cents, and there it stops.AWS adds new numbers about once a day. You already have today’s"));
    expect(sent(calls, "/plan")).toEqual([]);
    await userEvent.click(await screen.findByRole("button", { name: "Read again for about 5 cents" }));
    expect(await screen.findByText("Done. AWS has nothing newer than Dec 22.")).toBeInTheDocument();
    expect(sent(calls, "/plan")).toEqual([{ action: "ask" }]);
  });

  it("a refusal is said on the page, and nothing is applied", async () => {
    const calls = api("overview", { [PLAN]: { status: "refused", message: "This month's limit of $3 is reached." } }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Read again" }));
    await userEvent.click(await screen.findByRole("button", { name: "Read again for about 5 cents" }));
    expect(await screen.findByText(/This month's limit of \$3 is reached/)).toBeInTheDocument();
    expect(sent(calls, "/apply")).toEqual([]);
  });

  it("a plan with something to read opens the plan card in place of being applied", async () => {
    const calls = api("overview", { [PLAN]: { status: "planned", plan: { a: 1 }, summary: "Read", cost: "$0.40" } }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Read again" }));
    await userEvent.click(await screen.findByRole("button", { name: "Read again for about 5 cents" }));
    await waitFor(async () => expect(await dialog()).toHaveTextContent("$0.40"));
    expect(sent(calls, "/apply")).toEqual([]);
  });

  it("Settings: a wrong amount is said at its box; the right ones are saved", async () => {
    const calls = api(); openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("Settings");
    const card = within(await dialog()), cap = card.getByLabelText("Most to pay AWS for reading, a month");
    await userEvent.clear(cap);
    await userEvent.type(cap, "lots");
    await press("Save", card);
    expect(cap).toHaveAttribute("aria-invalid", "true");
    expect(sent(calls, "/plan")).toEqual([]);
    await userEvent.clear(cap);
    await userEvent.type(cap, "$5");
    await userEvent.clear(card.getByLabelText("Monthly budget"));
    await userEvent.click(card.getByLabelText(/Once a week/));
    await press("Save", card);
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(sent(calls, "/plan")).toEqual([{ action: "settings", values: { read: "week", limit: "5", budget: null } }]);
  });
});

it("no Costs tool, no menu entry", async () => {
  api("overview", {}, [EC2]); openAt("/");
  const menu = within(await screen.findByRole("navigation", { name: "Main" }));
  expect(await menu.findByText("Amazon EC2")).toBeInTheDocument();
  expect(menu.queryByText("Ledger")).toBeNull();
});

describe("the tool's other states", () => {
  it("never asked: it can be read from here", async () => {
    api("never"); openAt("/p/ledger/costs-overview");
    expect(await screen.findByRole("heading", { name: "The costs have not been read yet" })).toBeInTheDocument();
    await press("Read the costs");
    expect(await screen.findByRole("dialog", { name: "Read the costs again?" })).toBeInTheDocument();
  });
  it("the monthly limit is reached: the last numbers stay, the tool's words above them, and it cannot be asked", async () => {
    api("limit"); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText(/The monthly limit for paid cost questions is reached/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /So far, Dec 1 to 22/ })).toHaveTextContent("$474.10");
    await press("Read again");
    expect(await screen.findByText(/This would go over your limit of \$3.00 a month/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Read again for about 5 cents" })).toBeDisabled();
  });
  it("who only looks gets no button that changes something, and the settings as text", async () => {
    api("reader"); const page = openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    expect(screen.queryByRole("button", { name: "Read again" })).toBeNull();
    await press(/Likely this month/);
    expect(within(await dialog()).queryByRole("button", { name: "Change the budget" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await press("Settings");
    const card = await screen.findByRole("dialog", { name: "Ledger settings" });
    expect(card).toHaveTextContent("Monthly budget$600.00");
    expect(within(card).queryByRole("button", { name: "Save" })).toBeNull();
    expect(card.querySelector("input")).toBeNull();
    page.unmount();
    api("reader"); openAt("/p/ledger/costs-idle");
    await screen.findByRole("table", { name: "Not in use" });
    expect(screen.queryByRole("button", { name: /^Hide/ })).toBeNull();
  });
  it("who only looks gets no empty column where the buttons would be", async () => {
    api("reader", {}, [COSTS_TOOL]); openAt("/p/ledger/costs-idle");
    expect(within(await screen.findByRole("table", { name: "Not in use" })).getAllByRole("columnheader")).toHaveLength(5);
  });
  it("the monthly limit before the first numbers: the way to read them stays, for when the limit is raised", async () => {
    const stop = { [`${API}/pages/overview`]: { ...costsAnswer("overview", "never"), state: "limit", words: "The monthly limit is reached." } };
    api("limit", stop); const page = openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("The monthly limit is reached.")).toBeInTheDocument();
    await press("Read the costs");
    expect(await dialog()).toHaveTextContent("This would go over your limit of $3.00 a month.");
    expect(within(await dialog()).getByRole("button", { name: /^Read again for/ })).toBeDisabled();
    page.unmount();
    api("limit", { [`${API}/pages/overview`]: { ...costsAnswer("overview", "never"), state: "limit", words: "The monthly limit is reached.", may_change: false, may_set: false, may_press: undefined } }); openAt("/p/ledger/costs-overview");
    await screen.findByText("The monthly limit is reached.");
    expect(screen.queryByRole("button", { name: "Read the costs" })).toBeNull();
  });
  const idle = (sources: unknown[]) => ({ [`${API}/pages/idle`]: { ...costsAnswer("idle"), data: { amount: "0.00", not_known: 0, rows: [], hidden: [], sources } } });
  const from = (key: string, state = "ok") => ({ key, name: key, state, words: "", read_at: null });
  const noCheck = { [`${API}/pages/settings`]: { ...costsAnswer("settings"), data: { ...(costsAnswer("settings")!.data as object), values: { read: "day", limit: "3.00", budget: null, aws_idle: false } } } };
  it("an empty list names only who did look", async () => {
    api("overview", idle([from("ec2"), from("s3"), from("redshift", "failed"), from("aws", "off")])); openAt("/p/ledger/costs-idle");
    expect(await screen.findByText("Tidewater looked at your servers, disks and buckets.")).toBeInTheDocument();
  });
  it("nobody looked: said, never called tidy", async () => {
    api("overview", { ...idle([from("aws", "off")]), ...noCheck }); const page = openAt("/p/ledger/costs-idle");
    expect(await screen.findByRole("heading", { name: "Nothing has been checked yet" })).toBeInTheDocument();
    expect(screen.queryByText("Nothing is sitting unused")).toBeNull();
    await press("Open the settings");
    expect(await screen.findByRole("dialog", { name: "Ledger settings" })).toBeInTheDocument();
    page.unmount();
    openAt("/p/ledger/costs-overview");
    expect(await screen.findByRole("button", { name: /Not in use/ })).toHaveTextContent("?Nothing has been checked yet.");
  });
  it("a refusal the tool gives two reasons for is told with both", async () => {
    api("refused"); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText(/^Either Tidewater may not read costs in AWS yet, or/)).toBeInTheDocument();
  });
  it("a state this console does not know, without numbers, is told in the tool's words", async () => {
    api("overview", { [`${API}/pages/overview`]: { ...costsAnswer("overview"), state: "moved", words: "The costs moved to another place.", data: null } }); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("The costs moved to another place.")).toBeInTheDocument();
  });
  it("one of the tool's screens cannot be read: said, never drawn as nothing in use", async () => {
    api("overview", { [`${API}/pages/idle`]: () => ({ status: 502, body: { error: "Costs is not answering." } }) }); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText(/Costs is not answering/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing found that you pay for/)).toBeNull();
  });
});

const USED = () => ({ status: 422, body: { error: "Costs: it could not use what was sent", fields: { plan: "this was already done or is too old; press the button again" } } });
const TOLD = /This was already done or is too old; press the button again\./;
describe("after the security mends of the tool", () => {
  const with_ = (page: string, state: State, more: object) => ({ [`${API}/pages/${page}`]: { ...costsAnswer(page, state), ...more } });
  it("Read again from an older tool names no most", async () => {
    const again = costsAnswer("again") as { data: object };
    api("overview", { [`${API}/pages/again`]: { ...again, data: { ...again.data, at_most_cost: undefined } } }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Read again" }));
    await waitFor(async () => expect(await dialog()).toHaveTextContent("so about 5 cents.AWS adds"));
  });
  it("a reading cut short: the tool's words above the last figures", async () => {
    api("stopped"); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText(/The reading stopped at the most it may cost, \$0\.15/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /So far, Dec 1 to 22/ })).toHaveTextContent("$474.10");
    expect(screen.queryByText(/raise/i)).toBeNull();
  });
  it("a reading cut short before the first figures: the words fill the page, and only who may can go on reading", async () => {
    api("stopped", with_("overview", "stopped", { data: null })); const page = openAt("/p/ledger/costs-overview");
    expect(await screen.findByRole("heading", { name: "No costs to show" })).toBeInTheDocument();
    expect(screen.getByText(/The reading stopped at the most/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Read the costs" })).toBeInTheDocument();
    page.unmount();
    api("stopped", with_("overview", "stopped", { data: null, may_change: false, may_set: false, may_press: undefined })); openAt("/p/ledger/costs-overview");
    await screen.findByText(/The reading stopped at the most/);
    expect(screen.queryByRole("button", { name: "Read the costs" })).toBeNull();
  });
  it("a used or old plan is told in the tool's words: Read again, Hide, Save", async () => {
    api("overview", { [APPLY]: USED }); const page = openAt("/p/ledger/costs-idle");
    await userEvent.click(await screen.findByRole("button", { name: "Hide crm-old-db" }));
    expect(await screen.findByText(TOLD)).toBeInTheDocument();
    await press("Read again");
    await userEvent.click(await screen.findByRole("button", { name: "Read again for about 5 cents" }));
    await waitFor(() => expect(screen.getByText(TOLD)).toBeInTheDocument());
    page.unmount();
    api("overview", { [APPLY]: USED }); openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("Settings");
    const card = within(await dialog());
    await userEvent.click(card.getByLabelText(/Once a week/));
    await press("Save", card);
    expect(await card.findByText(TOLD)).toBeInTheDocument();
  });
  it("each press makes a plan of its own", async () => {
    let n = 0;
    const calls = api("overview", { [PLAN]: () => ({ body: { status: "ready", plan: { n: ++n } } }), [APPLY]: () => (n === 1 ? USED() : { body: { status: "done", message: "Saved." } }) }); openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("Settings");
    const card = within(await dialog());
    await userEvent.click(card.getByLabelText(/Once a week/));
    await press("Save", card);
    await card.findByText(TOLD);
    await press("Save", card);
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(sent(calls, "/apply")).toEqual([{ plan: { n: 1 } }, { plan: { n: 2 } }]);
  });
  it("no next reading, no promise of one: How it works, the settings, and the pages without numbers", async () => {
    api("no-yes"); let page = openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("How it works");
    expect(await dialog()).toHaveTextContent("When you press Read again, it asks AWS what you spent.That is 5 questions at 1 cent each, about 5 cents each time.");
    page.unmount();
    api("no-yes", with_("overview", "no-yes", { may_change: false, may_set: false, may_press: undefined })); page = openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("Settings");
    expect(await dialog()).toHaveTextContent("Costs are not read by themselves until the owner or an admin says yes.");
    page.unmount();
    const none = { daily: { last: null, next: null, words: "", needs_yes: true, most: null } };
    for (const [state, title] of [["never", "The costs have not been read yet"], ["new", "AWS is getting your numbers ready"]] as const) {
      api(state, with_("overview", state, none)); page = openAt("/p/ledger/costs-overview");
      expect(await screen.findByRole("heading", { name: title })).toBeInTheDocument();
      expect(screen.queryByText(/morning/)).toBeNull();
      page.unmount();
    }
    api("calm", with_("overview", "calm", none)); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("Nothing.")).toBeInTheDocument();
  });
});

describe("the yes to reading by itself", () => {
  const PLANNED = { [PLAN]: (_url: string, body: unknown) => ({ body: (body as { action: string }).action === "daily" ? dailyPlan((body as { read: "day" }).read) : { status: "ready", plan: body } }) };
  const yesDone = { [APPLY]: { status: "done", message: "Saved. The costs are read every morning from now on." } };
  const settingsSay = (read: string) => {
    const page = costsAnswer("settings") as { data: { values: object } };
    return { [`${API}/pages/settings`]: { ...page, data: { ...page.data, values: { ...page.data.values, read } } } };
  };
  const LIMIT = "The monthly limit is too low for a reading. Raise it in Settings.";
  const card = async () => within(await screen.findByRole("dialog", { name: "Read the costs by itself?" }));
  it("a box on Overview only; nothing is planned before it is opened", async () => {
    const calls = api("no-yes", PLANNED); const page = openAt("/p/ledger/costs-overview");
    expect(await screen.findByTestId("costs-ask")).toHaveTextContent("Costs are not read by themselves yetChoose how often Tidewater may ask AWS. You see the price first.Choose how often");
    expect(sent(calls, "/plan")).toEqual([]);
    page.unmount();
    api("no-yes"); const where = openAt("/p/ledger/costs-where");
    await screen.findByRole("table", { name: "Where it goes" });
    expect(screen.queryByTestId("costs-ask")).toBeNull();
    where.unmount();
    api(); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("Next reading: Dec 25 06:00 UTC.")).toBeInTheDocument();
    expect(screen.queryByTestId("costs-ask")).toBeNull();
  });
  it("every morning is chosen; the yes sends back the plan of the line that was shown", async () => {
    const calls = api("no-yes", { ...PLANNED, ...yesDone }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Choose how often" }));
    const at = await card();
    expect(at.getByLabelText(/Every morning/)).toBeChecked();
    expect(await at.findByText(dailyPlan("day").line)).toBeInTheDocument();
    expect(at.queryByText(/earlier yes/)).toBeNull();
    await userEvent.click(at.getByLabelText(/Once a week/));
    expect(await at.findByText(dailyPlan("week").line)).toBeInTheDocument();
    expect(sent(calls, "/apply")).toEqual([]);
    await press("Yes, once a week", at);
    expect(await screen.findByText("Saved. The costs are read every morning from now on.")).toBeInTheDocument();   // the tool's own words, as they come
    expect(sent(calls, "/plan")).toEqual([{ action: "daily", read: "day" }, { action: "daily", read: "week" }]);
    expect(sent(calls, "/apply")).toEqual([{ plan: dailyPlan("week").plan }]);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("only when I press: saves the setting, and says yes to nothing", async () => {
    const calls = api("no-yes", { ...PLANNED, [APPLY]: { status: "done", message: "Saved." } }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Choose how often" }));
    const at = await card();
    await userEvent.click(at.getByLabelText(/Only when I press/));
    expect(at.getByText("Nothing is read by itself. Each time you press Read again, you see the price first.")).toBeInTheDocument();
    await press("Only when I press", at);
    expect(await screen.findByText("Saved.")).toBeInTheDocument();
    expect(sent(calls, "/apply")).toEqual([{ plan: { action: "settings", values: { read: "hand" } } }]);
  });
  it("no yes without the tool's line; Not now changes nothing", async () => {
    const calls = api("no-yes", { [PLAN]: { status: "ready", plan: { a: 1 } } }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Choose how often" }));
    const at = await card();
    expect(await at.findByText(/a plan the console cannot read/)).toBeInTheDocument();
    expect(at.getByRole("button", { name: "Yes, every morning" })).toBeDisabled();
    await press("Not now", at);
    expect(sent(calls, "/apply")).toEqual([]);
  });
  it("a used or old plan: said in the card, with a new plan for the next press", async () => {
    let n = 0;
    const calls = api("no-yes", { ...PLANNED, [APPLY]: () => (n++ ? { body: yesDone[APPLY] } : USED()) }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Choose how often" }));
    const at = await card();
    await at.findByText(dailyPlan("day").line);
    await press("Yes, every morning", at);
    expect(await at.findByText(TOLD)).toBeInTheDocument();
    await at.findByText(dailyPlan("day").line);
    expect(sent(calls, "/plan")).toHaveLength(2);
    await press("Yes, every morning", at);
    expect(await screen.findByText("Saved. The costs are read every morning from now on.")).toBeInTheDocument();
  });
  it("the monthly limit is too low: the tool's words, no yes, and the way to Settings", async () => {
    const calls = api("no-yes", { [PLAN]: () => ({ status: 422, body: { error: "Costs: it could not use what was sent", fields: { limit: LIMIT } } }) }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Choose how often" }));
    const at = await card();
    expect(await at.findByText(LIMIT)).toBeInTheDocument();
    expect(at.getByRole("button", { name: "Yes, every morning" })).toBeDisabled();
    await press("Open the settings", at);
    expect(await screen.findByRole("dialog", { name: "Ledger settings" })).toBeInTheDocument();
    expect(sent(calls, "/apply")).toEqual([]);
  });
  it("Settings saved while the yes is missing: the card comes next, and says why after an earlier yes", async () => {
    let state: State = "overview";
    api("overview", { ...PLANNED, ...settingsSay("week"), [`${API}/pages/overview`]: () => ({ body: costsAnswer("overview", state) }), [APPLY]: () => { state = "changed"; return { body: { status: "done", message: "Saved." } }; } });
    openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("Settings");
    const settings = within(await dialog());
    await userEvent.click(settings.getByLabelText(/Every morning/));
    await press("Save", settings);
    expect((await card()).getByText(/^You chose every morning in Settings\. The earlier yes was for once a week/)).toBeInTheDocument();
    expect((await card()).getByLabelText(/Every morning/)).toBeChecked();
    await press("Not now", await card());
    expect(screen.getByTestId("costs-ask")).toHaveTextContent("Reading every morning needs your yesThe earlier yes was for once a week. Until there is a new one, nothing is read by itself.See the price");
  });
  it("once a week chosen in Settings: the card opens with that chosen, and asks the price of nothing else", async () => {
    const calls = api("no-yes", PLANNED); openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("Settings");
    const settings = within(await dialog());
    await userEvent.click(settings.getByLabelText(/Once a week/));
    await press("Save", settings);
    const at = await card();
    expect(at.getByLabelText(/Once a week/)).toBeChecked();
    expect(await at.findByText(dailyPlan("week").line)).toBeInTheDocument();
    expect(at.getByRole("button", { name: "Yes, once a week" })).toBeEnabled();
    expect(sent(calls, "/plan")).toEqual([{ action: "settings", values: { read: "week" } }, { action: "daily", read: "week" }]);
  });
  it("the box opens the card with once a week chosen too, when the settings say so", async () => {
    api("no-yes", { ...PLANNED, ...settingsSay("week") }); openAt("/p/ledger/costs-overview");
    await userEvent.click(await screen.findByRole("button", { name: "Choose how often" }));
    expect((await card()).getByLabelText(/Once a week/)).toBeChecked();
  });
  it("who only looks sees the tool's line and no box", async () => {
    api("reader-no-yes"); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("Costs are not read by themselves until the owner or an admin says yes.")).toBeInTheDocument();
    expect(screen.queryByTestId("costs-ask")).toBeNull();
  });
  it("before the first numbers: the box above, and Read the costs beside it", async () => {
    api("never-no-yes", PLANNED); openAt("/p/ledger/costs-overview");
    expect(await screen.findByTestId("costs-ask")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Read the costs" })).toBeInTheDocument();
  });
});

describe("after the yes, before the first numbers", () => {
  afterEach(() => { vi.useRealTimers(); });
  // The tool's own answers, in the order it gives them.
  const said = (daily: object, state: State = "never") => ({ ...costsAnswer("overview", state), daily: { last: null, next: null, words: "", needs_yes: false, most: "3.00", ...daily } });
  const NOW = "2026-12-24T11:10:00+00:00";
  const SOON = said({ next: NOW, words: "The next reading starts in a moment." }), READING = said({ last: NOW, words: "The costs are being read now." });
  const FAILED = said({ last: NOW, next: "2026-12-24T11:11:00+00:00", words: "The last try did not work: Dec 24 11:10 UTC. Next reading: Dec 24 11:11 UTC." });
  const begin = (first: unknown) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const tool = { now: first }, calls = api("never", { [`${API}/pages/overview`]: () => ({ body: tool.now }) }), page = openAt("/p/ledger/costs-overview");
    return { tool, page, calls, looks: () => calls.filter((c) => c.url.endsWith("/pages/overview")).length };
  };
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  // The menu's count of Needs you reads the same page once a minute, on every page (needs-count.ts); the page's own following is quicker.
  const COUNT = 1;

  it("follows by itself until the numbers are there, then stops", async () => {
    const { tool, calls, looks } = begin(SOON);
    expect(await screen.findByText("The next reading starts in a moment.")).toBeInTheDocument();
    tool.now = READING;
    await pass(5_500);
    expect(screen.getByText("The costs are being read now.")).toBeInTheDocument();
    const idle = calls.filter((c) => c.url.endsWith("/pages/idle")).length;
    tool.now = costsAnswer("overview");
    await pass(5_500);
    expect(screen.getByText("Counted up to Dec 22")).toBeInTheDocument();
    expect(calls.filter((c) => c.url.endsWith("/pages/idle")).length).toBeGreaterThan(idle);
    const n = looks();
    await pass(60_000);
    expect(looks() - n).toBeLessThanOrEqual(COUNT);
    expect(sent(calls, "/plan")).toEqual([]);
  });
  it("stops when the tool says why there are none", async () => {
    for (const [end, words] of [[FAILED, /The last try did not work/], [costsAnswer("overview", "refused"), /AWS won’t show this account its costs/]] as const) {
      const { tool, page, looks } = begin(READING);
      await screen.findByText("The costs are being read now.");
      tool.now = end;
      await pass(5_500);
      expect(screen.getByText(words)).toBeInTheDocument();
      const n = looks();
      await pass(60_000);
      expect(looks() - n).toBeLessThanOrEqual(COUNT);
      page.unmount();
      vi.useRealTimers();
    }
  });
  it("goes slower after a minute, and stops after five", async () => {
    const { looks } = begin(SOON);
    await screen.findByText("The next reading starts in a moment.");
    const n = looks();
    await pass(61_000);
    const minute = looks() - n;
    expect(minute).toBeGreaterThanOrEqual(11);
    expect(minute).toBeLessThanOrEqual(12);
    await pass(60_000);
    expect(looks() - n - minute).toBeLessThanOrEqual(5);
    await pass(240_000);
    const five = looks() - n;
    expect(five).toBeGreaterThanOrEqual(28);
    expect(five).toBeLessThanOrEqual(28 + COUNT);
    await pass(120_000);
    expect(looks() - n - five).toBeLessThanOrEqual(2 * COUNT);
  });
  it("waits while the browser tab is hidden, and ends when the page is left", async () => {
    const { page, looks } = begin(SOON);
    await screen.findByText("The next reading starts in a moment.");
    const n = looks(), hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await pass(30_000);
    expect(looks()).toBe(n);
    hidden.mockRestore();
    await pass(5_500);
    expect(looks()).toBe(n + 1);
    page.unmount();
    await pass(30_000);
    expect(looks()).toBe(n + 1);
  });
  it("only then: not without a yes, by hand, at the limit, or once there are numbers", () => {
    const set = (read: string) => ({ data: { values: { read } } }), on = (x: unknown, read = "day") => firstOnWay(x, set(read));
    expect([on(SOON), on(READING), on(SOON, "week"), on({ ...SOON, state: "refused" })]).toEqual([true, true, true, true]);
    expect([on(FAILED), on(READING, "hand"), on({ ...SOON, state: "limit" }), on({ ...READING, state: "damaged" }), on({ ...SOON, state: "not_connected" }),
      on(costsAnswer("overview", "never-no-yes")), on({ ...SOON, data: {} }), on(null)]).toEqual(Array(8).fill(false));
  });
});

describe("odd answers", () => {
  const base = costsAnswer("overview") as { data: object }, idle = costsAnswer("idle"), settings = costsAnswer("settings");
  const costs = (more: object, head: object = {}) => readCosts({ ...base, ...head, data: { ...base.data, ...more } }, idle, settings) as Costs;
  it("an answer of the Costs contract is a page; without its state it is none", () => {
    expect(cleanPage(costsAnswer("overview"))).toMatchObject({ kind: "costs" });
    expect(cleanPage({ kind: "costs", title: "Ledger" })).toBeNull();
    expect(readCosts({ contract: "costs-1" }, idle, settings)).toBeNull();
  });
  it("what is no number is not known, never zero", () => {
    expect(costs({ so_far: { amount: "12.30", before: "abc" }, likely: null })).toMatchObject({ so_far: 12.3, before: null, likely: null });
    expect(costs({ days: [{ day: "2026-12-01", tools: { ec2: "1.5", s3: "x" } }, { day: "soon" }] }).days).toEqual([{ day: "2026-12-01", parts: { ec2: 1.5, s3: null } }]);
  });
  it("a tool that costs nothing this month keeps its place in the charts", () => {
    const by = { tool: [{ key: "s3", name: "Amazon S3", amount: "1.00" }] };
    expect(costs({ by }).tools.map((t) => t.key)).toEqual(["ec2", "redshift", "s3", "other"]);
  });
  it("two AWS services under one tool and project are told apart", () => {
    const row = (service: string, project: string) => ({ service, tool: "ec2", project, none: false, change: "2.00" });
    expect(readChange({ data: { rows: [row("EC2 - Other", "shop"), row("Compute", "shop"), row("Compute", "crm")] } }).rows.map((r) => r.sub)).toEqual(["shop, EC2 - Other", "shop, Compute", "crm"]);
    expect(readUntagged({ data: { fixable: { rows: [{ service: "EC2 - Other", tool: "ec2", amount: "1.00" }, { service: "AmazonCloudWatch", tool: "other", amount: "1.00" }] } } }).can.map((r) => r.label)).toEqual(["Amazon EC2", "AmazonCloudWatch"]);
  });
  it("the first days of a month: last month whole, nothing to compare with, no guess", async () => {
    const early = { ...base, counted_to: "2026-11-30", data: { ...base.data, period: { start: "2026-11-01", end: "2026-11-30", before_start: null, before_end: null }, so_far: { amount: "568.00", before: null, change: null },
      likely: { amount: null, so_far: null, guess: null, days_missing: [] }, biggest: null, months: [{ month: "2026-11", tools: { ec2: "568.00" } }, { month: "2026-12", tools: null }] } };
    api("overview", { [`${API}/pages/overview`]: early }); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("So far, Nov 1 to 30")).toBeInTheDocument();
    expect(screen.getByText("There is no month before it to compare with.")).toBeInTheDocument();
    await press(/Likely this month/);
    expect(await dialog()).toHaveTextContent("Likely for DecemberAWS gave no guess this time.—");
  });
  it("an answer with next to nothing in it still draws", async () => {
    api("overview", { [`${API}/pages/overview`]: { contract: "costs-1", state: "ok", data: { period: { start: "2026-12-01", end: "2026-12-01" } } } }); openAt("/p/ledger/costs-overview");
    expect(await screen.findByText("So far, Dec 1")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/NaN|undefined|Infinity/);
  });
  it("only AWS's own console is linked: every kind of link the tools make passes, and nothing that only looks like one", () => {
    const linked = (url: unknown) => awsConsoleUrl(url, { signIn: false });
    for (const good of ["https://console.aws.amazon.com/cost-management/", "https://us-east-1.console.aws.amazon.com/rds/home", "https://us-east-1.console.aws.amazon.com/vpcconsole/home?region=us-east-1#NatGateways:",
      "https://us-east-1.console.aws.amazon.com/rds/home?region=us-east-1#database:id=reports-old;is-cluster=false", "https://us-east-1.console.aws.amazon.com/ec2/home?region=us-east-1#LoadBalancers:search=arn%3Aaws%3Aelasticloadbalancing"]) expect(linked(good)).toBe(good);
    for (const bad of [undefined, "javascript:alert(1)", "http://console.aws.amazon.com/", "https://console.aws.amazon.com.example.com/", `https://me${"@"}console.aws.amazon.com/`, `https://:word${"@"}console.aws.amazon.com/`,
      "https://console.aws.amazon.com:8443/", "https://console.aws.amazon.com/a\\b", "https://console.aws.amazon.com/é", "https://signin.aws.amazon.com/"]) expect(linked(bad)).toBeNull();
  });
  it("a tool's page: only of a tool in this person's menu", () => {
    const mine = [{ ...COSTS_TOOL, id: "buckets" }] as Parameters<typeof toolLink>[1];
    expect([toolLink("/p/buckets/list?open=a%20b", mine), toolLink("/app/p/buckets/list", mine)]).toEqual(["/p/buckets/list?open=a%20b", "/p/buckets/list"]);
    for (const bad of [undefined, "/p/other/list", "//p/buckets/list", "https://example.com/p/buckets/list", "/p/buckets/..\\x", "/signin/sign-out", "/p/buckets/list/../x", "javascript:alert(1)"]) expect(toolLink(bad, mine)).toBeNull();
  });
  it("days and money", () => {
    expect([range("2026-12-01", "2026-12-22"), range("2026-12-01", "2026-12-01"), range("2026-11-28", "2026-12-02")]).toEqual(["Dec 1 to 22", "Dec 1", "Nov 28 to Dec 2"]);
    expect([usd(1234.5), usd(-3), usd(null), usd(-0.001), cents(0.05), cents(0.01), cents(1.55)]).toEqual(["$1,234.50", "-$3.00", "—", "$0.00", "5 cents", "1 cent", "$1.55"]);
    expect([0.99, 0.994, 0.995, 0.999, 1].map(cents)).toEqual(["99 cents", "99 cents", "$1.00", "$1.00", "$1.00"]);
  });
});

describe("each button goes by who may press it", () => {
  const NONE = { ask: false, hide: false, unhide: false, settings: false, daily: false };
  it("an editor reads and hides, and is shown neither Save nor the yes to reading by itself", async () => {
    api("editor-no-yes"); const page = openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    expect(screen.queryByTestId("costs-ask")).toBeNull();
    expect(screen.getByText("Costs are not read by themselves until the owner or an admin says yes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Read again" })).toBeInTheDocument();
    await press(/Likely this month/);
    expect(within(await dialog()).queryByRole("button", { name: "Change the budget" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    await press("Settings");
    const card = await dialog();
    expect(card).not.toHaveTextContent("Only an admin");
    expect(within(card).queryByRole("button", { name: "Save" })).toBeNull();
    page.unmount();
    api("editor"); openAt("/p/ledger/costs-idle");
    expect(await screen.findByRole("button", { name: "Hide crm-old-db" })).toBeInTheDocument();
  });
  it("an older tool: may_set for the settings and the yes, may_change for the rest", () => {
    const may = (head: object) => (readCosts({ ...costsAnswer("overview"), may_press: undefined, may_set: undefined, ...head }, costsAnswer("idle"), costsAnswer("settings")) as Costs).may;
    const all = { ask: true, hide: true, unhide: true, settings: true, daily: true };
    expect(may({ may_change: true, may_set: false })).toEqual({ ...all, settings: false, daily: false });
    expect([may({ may_change: true }), may({ may_change: false }), may({ may_change: true, may_set: true, may_press: NONE })]).toEqual([all, NONE, NONE]);
  });
  it("a raised limit: the tool's sentence once, and in it the way to the card for the new yes", async () => {
    const calls = api("raised", { [PLAN]: (_url: string, body: unknown) => ({ body: dailyPlan((body as { read: "day" | "week" }).read) }), [APPLY]: { status: "done", message: "Saved, and read by itself from now on." } });
    openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    expect(document.body.textContent!.split(NEW_YES)).toHaveLength(2);
    expect(screen.queryByTestId("costs-ask")).toBeNull();
    expect(sent(calls, "/plan")).toEqual([]);
    await press("yes to the new amount");
    const card = within(await screen.findByRole("dialog", { name: "Read the costs by itself?" }));
    expect(card.getByLabelText(/Once a week/)).toBeChecked();   // new_yes.read
    expect(await card.findByText(dailyPlan("week").line)).toBeInTheDocument();
    await press("Yes, once a week", card);
    await waitFor(() => expect(sent(calls, "/apply")).toEqual([{ plan: dailyPlan("week").plan }]));
  });
  it("a raised limit, for who may not say the yes: the sentence and no link; in other words, a link after it", async () => {
    api("editor-raised"); const page = openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    expect(document.body).toHaveTextContent(NEW_YES);
    expect(screen.queryByRole("button", { name: /yes to the new amount/ })).toBeNull();
    page.unmount();
    const other = costsAnswer("overview", "raised") as { daily: object };
    api("raised", { [`${API}/pages/overview`]: { ...other, daily: { ...other.daily, words: "The limit is higher now." } } }); openAt("/p/ledger/costs-overview");
    expect(await screen.findByRole("button", { name: "Say yes to the new amount" })).toBeInTheDocument();
  });
  it("Settings saved with a raised limit: the tool's own words on it", async () => {
    const words = "Saved. Reading by itself still stops at $3.00 a month, until an admin says yes to $5.00.";
    api("overview", { [APPLY]: { status: "done", message: words } }); openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("Settings");
    const card = within(await dialog()), cap = card.getByLabelText("Most to pay AWS for reading, a month");
    await userEvent.clear(cap);
    await userEvent.type(cap, "5");
    await press("Save", card);
    expect(await screen.findByText(words)).toBeInTheDocument();
  });
});

describe("only what is true of the other tools", () => {
  const AWS_SAID = "AWS was asked about us-east-1 only. What is in other regions is not in its list.";
  const how = async (sources: [string, string][], aws_idle = true) => {
    const idle = costsAnswer("idle") as { data: object }, set = costsAnswer("settings") as { data: { values: object } };
    api("overview", { [`${API}/pages/idle`]: { ...idle, data: { ...idle.data, sources: sources.map(([key, state]) => ({ key, name: key, state, words: "" })) } },
      [`${API}/pages/settings`]: { ...set, data: { ...set.data, values: { ...set.data.values, aws_idle } } } });
    const page = openAt("/p/ledger/costs-overview");
    await screen.findByText("Counted up to Dec 22");
    await press("How it works");
    const said = (await dialog()).textContent!;
    page.unmount();
    return said;
  };
  it("How Ledger works names only the tools whose list Ledger has", async () => {
    const all = await how([["ec2", "ok"], ["redshift", "ok"], ["s3", "ok"], ["aws", "ok"]]);
    expect(all).toContain("Amazon EC2 tells it about stopped servers, loose disks and unused addresses. Amazon Redshift tells it about unused warehouses. Amazon S3 tells it about unused buckets. It asks AWS about databases and more, for free.");
    const one = await how([["ec2", "never"], ["s3", "ok"], ["aws", "off"]], false);
    expect(one).toContain("Amazon S3 tells it about unused buckets. It can ask AWS about databases and more, for free, once that is switched on in the settings.");
    for (const not of ["EC2", "Redshift"]) expect(one).not.toContain(`Amazon ${not} tells`);
    expect(await how([["aws", "off"]], false)).not.toContain("tells it");
  });
  describe("things of tools this person has no role in", () => {
    const LEFT_OUT = "Things of tools you have no role in are not shown to you, and are not in the sum.";
    const left = (state: State, sources?: object[]) => {
      const idle = costsAnswer("idle", state) as { data: { asked_about: string } };
      return { [`${API}/pages/idle`]: { ...idle, data: { ...idle.data, ...(sources ? { sources, asked_about: LEFT_OUT, hidden: [] } : { asked_about: `${idle.data.asked_about} ${LEFT_OUT}` }), not_shown: LEFT_OUT } } };
    };
    const NOTHING = /Nothing is sitting unused|Nothing has been checked yet|Nothing found that you pay for|^Nothing\./;
    it.each([["with a list", "overview", undefined], ["with an empty one", "calm", undefined], ["with nobody asked", "calm", []]] as const)("Overview says so, %s", async (_name, state, sources) => {
      api(state, left(state, sources && [...sources])); openAt("/p/ledger/costs-overview");
      expect((await screen.findAllByText(LEFT_OUT)).length).toBe(state === "overview" ? 1 : 2);
      expect(screen.queryByText(NOTHING)).toBeNull();
    });
    it.each([["with a list", "overview", undefined], ["with an empty one", "calm", undefined], ["with nobody asked", "calm", []]] as const)("Not in use says so once, %s", async (_name, state, sources) => {
      api(state, left(state, sources && [...sources])); openAt("/p/ledger/costs-idle");
      expect(await screen.findAllByText(new RegExp(LEFT_OUT))).toHaveLength(1);
      expect(screen.queryByText(NOTHING)).toBeNull();
      if (state === "calm") expect(screen.getByRole("heading", { name: "Nothing to show you here" })).toBeInTheDocument();
    });
    it("the card of one tool says so, also with nothing in its list", async () => {
      const one = costsAnswer("one?by=tool&value=redshift") as { data: object };
      api("overview", { [`${API}/pages/one?by=tool&value=redshift`]: { ...one, data: { ...one.data, idle: [], idle_not_shown: LEFT_OUT } } }); openAt("/p/ledger/costs-overview");
      await screen.findByText(/^Biggest change:/);
      await userEvent.click(within(screen.getByText(/^Biggest change:/)).getByRole("button", { name: "Amazon Redshift" }));
      expect(await within(await dialog()).findByText(LEFT_OUT)).toBeInTheDocument();
    });
  });
  it.each(["overview", "calm"] as const)("Not in use says why lists came without the console's key, once, and only when they did: %s", async (state) => {
    const SAID = "Harbor is on another machine without https, so its list came without the key that protects account numbers.";
    api(state, { [`${API}/pages/idle`]: { ...costsAnswer("idle", state), without_key: SAID } }); const page = openAt("/p/ledger/costs-idle");
    expect(await screen.findAllByText(SAID)).toHaveLength(1);
    page.unmount();
    api(state); openAt("/p/ledger/costs-idle");
    await screen.findByText(/This page never stops or deletes anything/);
    expect(screen.queryByText(/without https/)).toBeNull();
  });
  it("Not in use says which regions AWS was asked about, with a list and without one", async () => {
    api(); const page = openAt("/p/ledger/costs-idle");
    expect(await screen.findByText(AWS_SAID)).toBeInTheDocument();
    page.unmount();
    api("calm"); openAt("/p/ledger/costs-idle");
    expect(await screen.findByText("Nothing is sitting unused")).toBeInTheDocument();
    expect(screen.getByText(AWS_SAID)).toBeInTheDocument();
  });
});
