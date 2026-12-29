// The made-up Costs tool's two lists, Project and owner (pair) and What changed (changed, why), in its own contract (costs-1), from the same numbers as
// costs-answer.ts: used by the page tests and the browser tests. Sample mode's copy of LISTS is tidewater_console/sample_costs_lists.json.
import { COSTS_TOOL, costsAnswer, ROWS } from "./costs-answer";

const NP = "No project tag", NO = "No owner tag", SIZE = 25, NEVER = ["Tax", "AWS Cost Explorer"];
const cash = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
const sum = (all: number[]) => Math.round(all.reduce((t, v) => t + v, 0) * 100) / 100;
const last = (name: string) => Number(/^No /.test(name));
interface Owned { project: string; owner: string; now: number; then: number }

/** One row for each project, the largest first, no project tag last. */
function pairRows(all: Owned[]) {
  const by = new Map<string, Owned[]>();
  for (const r of all) by.set(r.project, [...(by.get(r.project) || []), r]);
  return [...by].map(([name, mine]) => {
    const now = sum(mine.map((r) => r.now)), then = sum(mine.map((r) => r.then)), none = !!last(name);
    const owners = [...new Set(mine.map((r) => r.owner))].map((w) => ({ w, v: sum(mine.filter((r) => r.owner === w).map((r) => r.now)) })).sort((a, b) => last(a.w) - last(b.w) || b.v - a.v)
      .map(({ w, v }) => ({ key: last(w) ? null : w, name: w, none: !!last(w), amount: cash(v), share: Math.round((v / now) * 100) }));
    return { key: none ? null : name, name, none, amount: cash(now), before: cash(then), change: cash(now - then), same: Math.abs(now - then) < 0.05, owners, more_owners: null,
      open: none ? "/v1/pages/one?by=project&none=1" : `/v1/pages/one?by=project&value=${encodeURIComponent(name)}` };
  }).sort((a, b) => Number(a.none) - Number(b.none) || Number(b.amount) - Number(a.amount));
}

const WAVE = Array.from({ length: 22 }, (_, i) => 1 + 0.13 * Math.sin(i * 1.7) + 0.07 * Math.cos(i * 3.1)), WAVES = WAVE.reduce((t, v) => t + v, 0);
const even = (v: number) => WAVE.map((w) => (v * w) / WAVES);
const SLOW = "A little more on every day of the month, with no jump.";
/** What the tool says of each change: kind, its label, the sentence, what it means, and what AWS would add. */
const SAYS: Record<string, { name: string; short: string; kind: string; tag: string; words: string; means: string; answer?: [string, [string, string][]] }> = {
  "redshift reports": { name: "Amazon Redshift", short: "Redshift", kind: "on", tag: "Still going on", words: "It costs more each day since Dec 9: about $5.20 a day, before that about $3.00.", means: "If it goes on, that is about $69 more in a full month.",
    answer: ["The warehouse ran more hours. The price of an hour is the same.", [["Hours it ran, Nov 1 to 22", "261"], ["Hours it ran, Dec 1 to 22", "386"], ["Price of an hour, both months", "$0.25"]]] },
  "ec2 research": { name: "Amazon EC2, servers", short: "EC2", kind: "over", tag: "Over", words: "Three days cost more, Dec 14 to 16. Since then it is as before.", means: "It is over, so it adds nothing more this month.",
    answer: ["More servers ran on those three days. The usual ones did not change.", [["Server hours on a usual day", "24"], ["Server hours, Dec 14 to 16", "201"], ["Price of an hour for the extra ones", "about $0.14"]]] },
  "s3 research": { name: "Amazon S3", short: "S3", kind: "slowly", tag: "Slowly", words: SLOW, means: "At this pace, about $5.50 more in a full month.",
    answer: ["More is stored. The price of a gigabyte is the same.", [["Stored in November", "about 1,050 GB"], ["Stored in December", "about 1,280 GB"]]] },
  "ec2 shop": { name: "Amazon EC2, servers", short: "EC2", kind: "slowly", tag: "Slowly", words: SLOW, means: "Too small to act on.", answer: ["Servers ran more hours.", [["Server hours, Nov 1 to 22", "2,640"], ["Server hours, Dec 1 to 22", "2,710"]]] },
  "redshift shop": { name: "Amazon Redshift", short: "Redshift", kind: "down", tag: "Went down", words: "A little less on every day of the month.", means: "Nothing to do.",
    answer: ["The warehouse ran a few hours less.", [["Hours it ran, Nov 1 to 22", "96"], ["Hours it ran, Dec 1 to 22", "90"]]] },
  Tax: { name: "Tax", short: "Tax", kind: "follows", tag: "Follows the rest", words: "Tax goes up when the rest does.", means: "Nothing to do." },
  "s3 reports": { name: "Amazon S3", short: "S3", kind: "slowly", tag: "Slowly", words: SLOW, means: "Too small to act on.", answer: ["More is stored. The price of a gigabyte is the same.", [["Stored in November", "about 765 GB"], ["Stored in December", "about 840 GB"]]] },
  AmazonCloudWatch: { name: "Amazon CloudWatch", short: "CloudWatch", kind: "slowly", tag: "Slowly", words: SLOW, means: "Too small to act on.", answer: ["More log lines were kept.", [["Logs taken in, November", "about 10 GB"], ["Logs taken in, December", "about 13 GB"]]] },
};
const two = (n: number) => String(n).padStart(2, "0"), KEYS = "abcdefgh";

function changes() {
  const by = new Map<string, typeof ROWS>();
  for (const r of ROWS) { const k = r.service || `${r.tool} ${r.project}`; by.set(k, [...(by.get(k) || []), r]); }
  const all = [...by].map(([k, mine]) => ({ k, r: mine[0], now: sum(mine.map((x) => x.now)), then: sum(mine.map((x) => x.then)) }));
  const big = all.filter((c) => Math.abs(c.now - c.then) >= 0.995).sort((a, b) => Math.abs(b.now - b.then) - Math.abs(a.now - a.then));
  const why = big.map(({ k, r, now, then }, i) => {
    const { answer, means, ...says } = SAYS[k], key = `change${KEYS[i]}`, none = r.project === NP;
    const raw = k === "redshift reports" ? WAVE.map((w, d) => (d < 8 ? 2.97 : 5.2) * (1 + (w - 1) * 0.3)) : k === "ec2 research" ? even(then).map((v, d) => v + ([5.5, 7.5, 5.5][d - 13] || 0)) : even(now);
    const days = raw.map((v) => (v * now) / raw.reduce((t, x) => t + x, 0)), before = even(then);
    return { key, ...says, tool: r.tool, project: none ? null : r.project, none, amount: cash(now), before: cash(then), change: cash(now - then), means, month: "December", before_month: "November", span: "Dec 1 to 22", before_span: "Nov 1 to 22",
      days: days.map((v, d) => ({ day: `2026-12-${two(d + 1)}`, amount: cash(v), before_day: `2026-11-${two(d + 1)}`, before: cash(before[d]) })),
      ask: answer ? { title: "Want to know more?", button: "Ask AWS for 1 cent", may: true, words: "AWS can say whether more was used or the price went up. That is one question: 1 cent, at most 3.", stopped: "", questions: 1, cost: "0.01", at_most: 3, at_most_cost: "0.03" } : null,
      answer: answer ? { title: "What AWS adds", words: answer[0], facts: answer[1].map(([name, value]) => ({ name, value })), note: "Asked Dec 24, 1 cent. Kept on this computer until the next reading.", questions: 1, cost: "0.01" } : null };
  });
  const rows = why.map(({ means: _m, month: _a, before_month: _b, span: _s, before_span: _t, ask: _q, answer: _w, days, ...r }) => ({ ...r, days: days.map((d) => d.amount), open: `/v1/pages/why?key=${r.key}` }));
  const whole = sum(ROWS.map((r) => r.now)) - sum(ROWS.map((r) => r.then));
  return { rows, why: Object.fromEntries(why.map((w) => [w.key, w])), smaller: { count: all.length - big.length, change: cash(whole - sum(rows.map((r) => Number(r.change)))) } };
}

const { rows: CHANGES, why: WHY, smaller: SMALLER } = changes();
const part = (r: (typeof CHANGES)[number]) => ({ key: r.key, name: r.short, project: r.project, change: r.change });
const boxes = (all: Owned[], never: number) => {
  const total = sum(all.map((r) => r.now)), both = sum(all.filter((r) => !last(r.project) && !last(r.owner)).map((r) => r.now)), bare = sum(all.filter((r) => last(r.project)).map((r) => r.now)) - never;
  const no_owner = total - both - bare - never, box = (v: number, words: string) => ({ amount: cash(v), share: Math.round((v / total) * 100), words });
  return { both: box(both, "Every dollar here has somebody to ask."), never: box(never, "Tax and fees. It is normal that these stay."),
    can: { ...box(bare + no_owner, no_owner > 0.005 ? "These have a project and no owner." : "Servers, buckets, logs and keys with no project tag."), no_project: cash(bare), no_owner: cash(no_owner),
      open: bare > 0.005 ? "/v1/pages/one?by=project&none=1" : null, show: no_owner > 0.005 ? "noowner" : null } };
};
/** The lists whole; the server cuts them into pages. */
export const LISTS = {
  pair: { rows: pairRows(ROWS), boxes: boxes(ROWS, sum(ROWS.filter((r) => NEVER.includes(r.service || "")).map((r) => r.now))), missing: [], change_words: "",
    note: "The names come from the Project and Owner tags that Tidewater puts on what it makes. A changed tag counts from that day on. Older costs keep the old name." },
  changed: { rows: CHANGES, smaller: SMALLER, line: "Dec 1 to 22 against Nov 1 to 22. The same number of days in both.", days_words: "", projects_words: "",
    short: { title: "$62.10 more than in November", words: "Two things make up 80% of it. One is still going on, the other is over.", strong: "One is still going on", amount: "474.10", before: "412.00", change: "62.10",
      parts: [part(CHANGES[0]), part(CHANGES[1]), { key: null, name: "All the rest", project: null, change: "12.40" }] },
    note: "AWS can say what cost more and since when. It can’t say who started it, or name the single server. Changes under $1 are added up in one line." },
  why: WHY,
};

/** 64 made-up projects, each with two owners. */
const MANY: Owned[] = "atlas birch cedar delta ember fjord grove harbor iris juniper kelp lumen maple north opal pine".split(" ").flatMap((a, x) => ["app", "data", "lab", "site"].flatMap((z, y) => {
  const n = x * 4 + y, now = Math.round(90000 / (n + 3)) / 100, people = ["Priya N.", "Sam O.", "Lena K.", "Data team", "Alex M."], first = Math.round(now * 65) / 100;
  return [{ project: `${a}-${z}`, owner: people[n % 5], now: first, then: first }, { project: `${a}-${z}`, owner: n % 4 === 3 ? NO : people[(n + 2) % 5], now: sum([now, -first]), then: sum([now, -first]) * (n % 3 ? 1 : 0.5) }];
}));
export type ListState = "fine" | "many" | "off" | "first" | "old" | "calm" | "reader";
const OLD = { title: "These numbers are old", words: "Nothing has been read since Dec 24, four mornings ago. An admin can fix it under AWS connection.", days: 4, connection: true };
export const OLD_WORDS = "AWS said no: Tidewater is not allowed to read this account's costs yet. Whoever runs the AWS account has to allow it.";
/** The sentence with the price, as the tool ends it. */
export const askWords = (state: ListState = "fine", paid = "0.07") => `${WHY.changea.ask!.words} ${state === "old" ? "It can be asked once AWS lets this computer in again." : `This month you paid $${paid} of $3.00.`}`;

/** The tool's answer to one address of the two lists ("pair?q=lena"), in one state; any other address is costs-answer.ts's. `asked`: the changes AWS was asked about. */
export function costsListsAnswer(address: string, state: ListState = "fine", asked: string[] = []): Record<string, unknown> | null {
  const [screen, query] = address.split("?"), ask = new URLSearchParams(query), q = (ask.get("q") || "").toLowerCase(), show = ask.get("show") || "all", skip = Number(ask.get("skip") || 0);
  if (!["pair", "changed", "why"].includes(screen)) return costsAnswer(address, state === "reader" ? "reader" : state === "off" ? "tags-off" : "overview");
  const answer = (data: unknown) => ({ ...costsAnswer("overview", state === "reader" ? "reader" : "overview")!, screen, ...(state === "old" && { state: "refused", words: OLD_WORDS }), data });
  if (screen === "why") {
    const one = WHY[ask.get("key") || ""], done = asked.includes(one?.key);
    return one ? answer({ ...one, ask: one.ask && !done ? { ...one.ask, may: state !== "old" && state !== "reader", words: askWords(state) } : null, answer: done ? one.answer : null }) : null;
  }
  const cut = <T,>(all: T[]) => { const at = skip < all.length ? skip : 0; return { q, show, size: SIZE, count: all.length, skip: at, previous: at ? Math.max(0, at - SIZE) : null, next: at + SIZE < all.length ? at + SIZE : null, rows: all.slice(at, at + SIZE), title: "" }; };
  const old = state === "old" ? OLD : null, none = { q, show, size: SIZE, rows: null, count: null, all: null, skip: 0, previous: null, next: null, old: null };
  if (screen === "pair") {
    if (state === "off") return answer({ ...LISTS.pair, ...none, boxes: null, amount: null, missing: ["project", "owner"], title: "AWS is not splitting costs by project or owner yet",
      words: "AWS leaves tags off the bill until someone switches them on in Billing. It is free and takes two minutes. The list fills by itself about a day later." });
    const base = state === "many" ? { ...LISTS.pair, rows: pairRows(MANY), boxes: boxes(MANY, 0) } : LISTS.pair;
    const found = base.rows.filter((r) => [r.name, ...r.owners.map((w) => w.name)].some((n) => n.toLowerCase().includes(q)) && (show === "all" || (show === "up" ? Number(r.change) >= 1 : r.owners.some((w) => w.none))));
    return answer({ ...base, ...cut(found), all: base.rows.length, amount: cash(sum(found.map((r) => Number(r.amount)))), words: found.length ? "" : "No project or owner fits this search.", old });
  }
  if (state === "first") return answer({ ...LISTS.changed, ...none, short: null, smaller: null, change: null, line: "This month against the month before.", title: "There is no month before it yet",
    words: "AWS has no costs for November in this account. From Jan 2 on you see here what went up, what went down, and since when." });
  const base = state === "calm" ? { ...LISTS.changed, rows: CHANGES.slice(2), short: { ...LISTS.changed.short, title: "$12.40 more than in November", words: "Nothing jumped. No single thing changed by more than $4.", strong: "", parts: null } } : LISTS.changed;
  const found = base.rows.filter((r) => `${r.name} ${r.project ?? "no project tag"}`.toLowerCase().includes(q) && (show === "all" || (show === "on" ? r.kind === "on" : Number(r.change) > 0 === (show === "up"))));
  const page = cut(found), smaller = !q && show === "all" ? SMALLER : null;
  return answer({ ...base, ...page, all: base.rows.length, smaller: page.next === null ? smaller : null, change: cash(sum([...found.map((r) => Number(r.change)), Number(smaller?.change ?? 0)])), words: found.length ? "" : "No change fits this.", old });
}

/** The tool as the console's own list names it, with the tab What changed; COSTS_TOOL is an older one, without it. */
export const COSTS_TOOL_LISTS = { ...COSTS_TOOL, tabs: [...COSTS_TOOL.tabs.slice(0, 2), { key: "costs-changed", label: "What changed", kind: "list", source: "/v1/pages/changed" }, ...COSTS_TOOL.tabs.slice(2)] };
