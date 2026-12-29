import { COSTS_TOOL, costsAnswer } from "./costs-answer";
import { COSTS_TOOL_LISTS } from "./costs-lists-answer";

// The made-up Costs tool's Savings (savings, saving) and Budgets (budgets), in its own contract (costs-1).

export type SavingsState = "fine" | "many" | "empty" | "old" | "reader" | "closed" | "none" | "off";
const cash = (v: number) => v.toFixed(2);

const tab = (key: string, label: string) => ({ key: `costs-${key}`, label, kind: "list", source: `/v1/pages/${key}` });
/** The tool with both tabs; Savings takes the place of Not in use. COSTS_TOOL and COSTS_TOOL_LISTS are older ones. */
export const COSTS_TOOL_SAVINGS = { ...COSTS_TOOL, tabs: [...COSTS_TOOL_LISTS.tabs.filter((t) => t.key !== "costs-idle"), tab("savings", "Savings"), tab("budgets", "Budgets")] };

const PILLS = { sure: { tone: "ok", label: "Sure" }, likely: { tone: "neutral", label: "Likely" }, look: { tone: "warn", label: "Look first" } };
type At = "todo" | "off" | "no" | "saved";
interface Thing { id: string; name: string; kind: string; why: string; sure: keyof typeof PILLS; amount: string | null; project: string | null; owner: string | null; at: At; url?: string }
const thing = (id: string, kind: string, why: string, sure: Thing["sure"], amount: string | null, project: string | null, owner: string | null, at: At = "todo", url?: string): Thing =>
  ({ id, name: id.split(":")[1], kind, why, sure, amount, project, owner, at, url });
const AWS = "https://us-east-1.console.aws.amazon.com/vpcconsole/home?region=us-east-1#NatGateways:";
const THINGS: Thing[] = [
  thing("ec2:forecast-lab", "Server", "Less than 5% busy for 9 days", "look", "70.08", "research", "Lena K."), thing("aws:nat-shop-old", "NAT gateway", "Not used for 32 days", "look", "32.85", "shop", "Sam O.", "todo", AWS),
  thing("redshift:trial-orders", "Warehouse", "Paused for 7 days", "look", "24.58", "shop", "Data team"), thing("ec2:data-old-01", "Loose disk, 200 GB", "Attached to nothing for 63 days", "sure", "16.00", null, null),
  thing("glue:nightly-merge", "Job", "All 9 runs in 30 days failed", "sure", null, null, null), thing("ec2:map-tiles", "Disk", "Attached to nothing", "sure", "8.00", "garden", "Alex M.", "off"),
  thing("ec2:standby-web", "Server", "A spare, on purpose", "look", "8.00", "crm", "Sam O.", "no"), thing("s3:web-logs", "Bucket, 270 GB", "Dec 18: S3 no longer finds it", "look", "6.25", "shop", "Data team", "saved"),
];
const MANY = Array.from({ length: 2400 }, (_, i) => thing(`ec2:maps-disk-${String(i + 1).padStart(4, "0")}`, "Disk", "Attached to nothing", "sure", cash(9 - i / 1000), "maps", `Team ${i % 30}`));
const SHORT: Record<string, string> = { ec2: "EC2", aws: "AWS", redshift: "Redshift", glue: "Glue", s3: "S3" }, LONG: Record<string, string> = { ec2: "Amazon EC2", aws: "Other AWS services", redshift: "Amazon Redshift", glue: "AWS Glue", s3: "Amazon S3" };
const from = (t: Thing) => t.id.split(":")[0];
const link = (t: Thing) => (t.at !== "todo" ? null : { label: `Open it in ${SHORT[from(t)]}`, url: t.url ?? `/app/p/${from(t)}/list`, new_tab: !!t.url });
const bring = (t: Thing, may: boolean) => (may && (t.at === "off" || t.at === "no") ? { label: "Bring it back", plan: { action: "bring-back", id: t.id } } : null);
const sum = (all: Thing[]) => cash(all.reduce((n, t) => n + Number(t.amount ?? 0), 0));
export const LEFT_OUT = { title: "You may not see everything", text: "This list has only things of tools you may open. An admin of the console can give you a role in another tool." };
export const OLD_BOX = { tone: "warn", title: "EC2's list is old", text: "What EC2 found is shown as it was on Dec 21, so some of it may be done already.", button: { label: "Try again", does: "lists" }, pill: "EC2's list is old" };
const HEADS: Record<At, string> = { todo: "Why", off: "Why", no: "Reason", saved: "What was done" };

function savings(ask: URLSearchParams, state: SavingsState) {
  const all = state === "empty" ? [] : state === "many" ? MANY : THINGS.filter((t) => state !== "closed" || from(t) !== "ec2"), may = state !== "reader";
  const show = (ask.get("show") || "todo") as At, q = (ask.get("q") || "").toLowerCase(), tool = ask.get("tool") || "", skip = Number(ask.get("skip") || 0);
  const of = (at: At) => all.filter((t) => t.at === at);
  const found = of(show).filter((t) => (!tool || from(t) === tool) && `${t.name} ${t.project} ${t.owner}`.toLowerCase().includes(q)), rows = found.slice(skip, skip + 25);
  return {
    title: "Savings", under: "What your tools found that would lower your bill. Amounts are list prices for a month, not your bill. Nothing here happens by itself.",
    box: state === "old" ? OLD_BOX : null, left_out: state === "closed" ? [LEFT_OUT] : [],
    tiles: [["todo", "You can save about", sum(of("todo")), `${of("todo").length} things to look at.`], ["sure", "Of that, sure", sum(of("todo").filter((t) => t.sure === "sure")), "Nothing uses these, and the price is known."],
      ["saved", "Saved so far", sum(of("saved")), "1 thing done since Dec 1. An estimate."]].map(([key, label, amount, text]) => ({ key, label, amount, unit: "a month", text })),
    q, show, tool, search: "Search by name, project or owner", tools: [{ key: "", label: "All tools" }, ...[...new Set(all.map(from))].map((key) => ({ key, label: LONG[key] }))],
    filters: ([["todo", "To look at"], ["off", "Put off"], ["no", "Not for us"], ["saved", "Saved"]] as [At, string][]).map(([key, label]) => ({ key, label, count: of(key).length })),
    heads: { what: "What", why: HEADS[show], pill: show === "todo" ? "How sure" : "", amount: "A month" },
    rows: rows.map((t) => ({ id: t.id, name: t.name, what: `${t.kind} · ${SHORT[from(t)]}`, why: t.why, small: t.at === "off" ? "Put off by Alex M." : t.at === "no" ? "Said by Sam O." : state === "old" && from(t) === "ec2" ? "As it was on Dec 21" : "",
      pill: t.at === "todo" ? PILLS[t.sure] : t.at === "off" ? { tone: "neutral", label: "Until Jan 24" } : t.at === "no" ? { tone: "neutral", label: "Not for us" } : { tone: "ok", label: "Saved" },
      amount: t.amount, open: `/v1/pages/saving?id=${encodeURIComponent(t.id)}`, link: link(t), bring: bring(t, may) })),
    empty: rows.length ? null : state === "empty" ? { title: "Nothing to save right now", text: "EC2 and S3 last looked Dec 24 11:10 UTC and found nothing you pay for without need. New finds appear here by themselves.", button: null }
      : { title: "Nothing fits", text: "Nothing fits this search and these filters. Try a shorter word.", button: { label: "Show everything", does: "clear" } },
    count: found.length, amount: sum(found), size: 25, skip, previous: skip ? Math.max(0, skip - 25) : null, next: skip + 25 < found.length ? skip + 25 : null,
    notes: ["Not here yet: pausing a warehouse, cheaper storage and AWS's own advice on server sizes."], may,
  };
}

const NOTE = "This is for everyone who sees it, with your name beside it. Nothing changes in AWS.";
function saving(id: string | null, state: SavingsState) {
  const t = THINGS.find((x) => x.id === id), may = state !== "reader";
  if (!t) return null;
  const option = (key: string, label: string, plan: object, text = "", suggested = false) => ({ key, label, text, suggested, plan: { id: t.id, ...plan } });
  return {
    id: t.id, at: t.at, title: t.name, small: `${t.kind} · ${LONG[from(t)]}`,
    facts: [{ label: "Could save", text: t.amount ? `$${t.amount} a month` : "Not known" }, { label: "Project", text: t.project ?? "No project tag" }, { label: "Owner", text: t.owner ?? "No owner tag" }],
    parts: [{ title: "Why", lines: [`${t.why}.`] }, { title: "What you can do", lines: ["Stop it, or give it a smaller size."] },
      { title: "Other ways, not added up", lines: ["Off every night and weekend would save $49.22 instead.", "A smaller size would save $35.04 instead."] }, { title: `How sure: ${PILLS[t.sure].label}`, lines: ["Quiet does not always mean useless. Ask the owner first."] }],
    help: may ? "" : "Only an editor or admin of Ledger can put this off.", bring: bring(t, may), link: link(t),
    choices: !may || t.at !== "todo" ? [] : [
      { key: "put-off", label: "Put off", title: `Put off ${t.name}?`, chosen: "month", button: "Put it off", note: NOTE,
        options: [option("month", "One month", { action: "put-off", for: "month" }, "It comes back on Jan 24.", true), option("quarter", "Three months", { action: "put-off", for: "quarter" }, "It comes back on Mar 24.")] },
      { key: "not-for-us", label: "Not for us", title: `${t.name} is not for us?`, chosen: null, button: "Not for us", note: NOTE,
        options: [option("need", "We need it", { action: "not-for-us", reason: "need" }), option("spare", "A spare, on purpose", { action: "not-for-us", reason: "spare" })] }],
  };
}

const LABELS = { passed: "Passed", likely: "Likely over", ok: "Within it", not_known: "Not known", none: "No budget" };
type Line = [name: string, budget: string | null, spent: string, likely: string, before: string, state: keyof typeof LABELS, suggest: [string, string][]];
const LINES: Line[] = [
  ["reports", "130.00", "139.10", "195.84", "146.33", "passed", [["200.00", "a little over likely"], ["150.00", "about November"]]],
  ["shop", "220.00", "166.90", "234.98", "226.81", "likely", [["240.00", "a little over likely"], ["230.00", "about November"]]],
  ["research", "120.00", "78.60", "110.66", "77.58", "ok", [["120.00", "a little over likely"], ["80.00", "about November"]]],
  ["website", null, "15.70", "22.10", "21.26", "none", [["25.00", "a little over likely"]]],
];
const BIG: Line[] = Array.from({ length: 1200 }, (_, i) => [`project-${String(i + 1).padStart(4, "0")}`, i % 2 ? null : "10.00", "2.00", "3.00", "2.50", i % 2 ? "none" : "ok", []]);
const line = ([name, budget, spent, likely, last_month, was, suggest]: Line, state: SavingsState) => {
  const now = state === "none" ? "none" : state === "old" && was !== "passed" && was !== "none" ? "not_known" : was;
  return { name, state: now, label: LABELS[now], budget: state === "none" ? null : budget, spent, likely: state === "old" ? null : likely, words: `$${spent} so far${state === "old" ? "" : `, likely $${likely}`}`, last_month,
    suggest: suggest.map(([amount, words]) => ({ amount, words })), help: `It counts what has the project tag ${name}. It only warns: nothing is stopped in AWS.` };
};
export const SHOP_WARNING = "Project shop will likely cost $234.98 this month, $14.98 over its budget of $220.00. So far it is $166.90.";

function budgets(ask: URLSearchParams, state: SavingsState) {
  const none = { title: "", words: "", missing: [], warnings: [], more_warnings: 0, more_words: "", empty: null, nothing: null, not_here: "", readers: "", note: "A budget only warns. It stops nothing in AWS.", old: null, size: 10, skip: 0, previous: null, next: null, last_month: "November" };
  if (state === "off") return { ...none, title: "AWS is not splitting costs by project yet", words: "AWS leaves tags off the bill until someone switches them on in Billing. It is free and takes about a day. Budgets you set before are kept.", missing: ["project"], tiles: null, filters: null, rows: null, count: null };
  const all = (state === "many" ? BIG : LINES).map((l) => line(l, state)), show = ask.get("show") || "all", q = (ask.get("q") || "").toLowerCase(), skip = Number(ask.get("skip") || 0), over = ["passed", "likely"], admin = state !== "reader";
  const of: Record<string, typeof all> = { all, over: all.filter((r) => over.includes(r.state)), with: all.filter((r) => r.budget), none: all.filter((r) => !r.budget) }, found = of[show].filter((r) => r.name.includes(q));
  return {
    ...none, tiles: { whole: { label: "Whole account, likely", likely: state === "old" ? null : "668.05", budget: "600.00", words: state === "old" ? "Not known while the numbers are old. So far $474.10." : "$68.05 over. So far $474.10." },
      with: { label: "Projects with a budget", count: of.with.length, of: all.length, words: "Together $470.00 a month." }, over: { label: state === "old" ? "Over already" : "Over, or likely over", count: of.over.length, words: "Each one gives an admin one early warning a month." } },
    warnings: !admin || state === "old" ? [] : of.over.map((r) => ({ id: `budget-${r.name}`, title: r.state === "passed" ? `The monthly budget for project ${r.name} is passed` : `Early warning: project ${r.name} will likely go over its budget`, words: r.name === "shop" ? SHOP_WARNING : "", row: r })),
    more_words: state === "fine" ? "3 more early warnings" : "",
    empty: state === "none" ? { title: "No project has a budget yet", words: "Start with the project that costs most. An admin gets an early warning when it will likely go over.", button: "Set a budget for reports", row: all[0] } : null,
    old: state === "old" ? { title: "The numbers are old", pill: "Numbers are old", words: "Ledger could not read AWS since Dec 20. No early warning can come until this is fixed.", again: true, connection: false } : null,
    filters: [["all", "All"], ["over", "Over or likely over"], ["with", "With a budget"], ["none", "No budget"]].map(([key, label]) => ({ key, label, count: of[key].length })), column: "This month, counted to Dec 22",
    rows: found.slice(skip, skip + 10), nothing: found.length ? null : { title: "Nothing fits", words: "Nothing fits this search and these filters. Try a shorter word." }, count: found.length, skip, previous: skip ? Math.max(0, skip - 10) : null, next: skip + 10 < found.length ? skip + 10 : null,
    untagged: "$42.10 has no project tag, so no project's budget counts it.", readers: admin ? "" : "Only an admin of Ledger may change budgets.",
  };
}

/** An answer by the address after /pages/; null: there is no such page. */
export function costsSavingsAnswer(address: string, state: SavingsState = "fine"): Record<string, unknown> | null {
  const [screen, query] = address.split("?"), ask = new URLSearchParams(query), who = state === "reader" ? "reader" : "overview", make = { savings, budgets }[screen];
  if (!make && screen !== "saving") return costsAnswer(address, state === "off" ? "tags-off" : who);
  const data = make ? make(ask, state) : saving(ask.get("id"), state), base = costsAnswer("overview", who)!;
  return data && { ...base, screen, may_press: { ...(base.may_press as object), budget: state !== "reader", "budget-seen": state !== "reader" }, data };
}
