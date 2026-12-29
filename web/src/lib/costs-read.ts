import { isObj, obj as o, objsIn, type Obj } from "@/lib/shape";
import type { CostAgain, CostChanges, CostGroup, CostOne, Costs, CostUntagged, Dim, Unused } from "@/lib/costs";
import { costsSavingsShape, costsShape } from "@/lib/page-shape";

// The Costs tool's answers (contract costs-1: tools/costs/docs/contract.md in tidewater-toolkit) as the pages draw them. Each screen of the tool is
// an address of its own; none of them asks AWS. Every part is cleaned as a tool's page is, so one odd part never stops the page.

const data = (answer: unknown) => o(o(answer).data);

/** The key of what has no tag: AWS allows no "|" in a tag, so no tag's value can be this. */
export const NO_TAG = "|none|";
const NAMES: Record<string, string> = { ec2: "Amazon EC2", redshift: "Amazon Redshift", s3: "Amazon S3", other: "Other AWS services" };
const OTHER = "other";
/** The name of a tool or service as the Costs pages write it; one that is not known, by its own key. */
export const nameOf = (tool: unknown) => NAMES[String(tool)] || String(tool);

const group = (r: Obj) => ({ ...r, key: r.none === true ? NO_TAG : r.key });
const thing = (r: Obj) => ({ key: r.id, name: r.name, what: r.kind, why: r.why, tool: r.from === "aws" ? OTHER : r.from, project: r.project, owner: r.owner, month: r.amount, url: r.url });

/** Without numbers: which full-page message. The monthly limit, a reading cut short, a damaged file and anything newer are told in the tool's words. */
const NO_NUMBERS: Record<string, Costs["state"]> = { never: "never", not_open: "getting_ready", refused: "refused", limit: "limit", stopped: "cut_short" };

/** What this person may press. An older tool sends no `may_press`: then `may_set` is for the settings and the yes, `may_change` for the rest. */
function mayPress(answer: unknown): Costs["may"] {
  const head = o(answer), said = o(head.may_press), change = head.may_change !== false, set = typeof head.may_set === "boolean" ? head.may_set : change;
  const at = (key: keyof Costs["may"], older: boolean) => (typeof said[key] === "boolean" ? (said[key] as boolean) : older);
  return { ask: at("ask", change), hide: at("hide", change), unhide: at("unhide", change), settings: at("settings", set), daily: at("daily", set) };
}

/** What stands on every Costs page, from three of the tool's screens; null when they are not what they should be. */
export function readCosts(overview: unknown, idle: unknown, settings: unknown): Costs | null {
  const head = o(overview), d = data(overview), period = o(d.period), so_far = o(d.so_far), likely = o(d.likely), by = o(d.by), un = o(d.untagged), big = o(d.biggest);
  if (typeof head.state !== "string") return null;
  const things = data(idle), set = data(settings), daily = o(head.daily), sources = objsIn(things.sources), aws = sources.find((s) => s.key === "aws");
  const words = typeof head.words === "string" ? head.words : "";
  const days = objsIn(d.days).map((x) => ({ day: x.day, parts: x.tools })), months = objsIn(d.months).map((x) => ({ month: x.month, parts: x.tools, tagged: x.tagged, guess: x.guess }));
  // Every tool with a cost in the charts, whether or not it has one this month; what is under no tool comes last.
  const keys = new Set([...objsIn(by.tool).map((r) => String(r.key)), ...[...months, ...days].flatMap((x) => Object.entries(o(x.parts)).filter(([, v]) => Number(v)).map(([k]) => k))]);
  const order = [...Object.keys(NAMES), ...keys].filter((k, i, all) => keys.has(k) && all.indexOf(k) === i);
  const tools = [...order.filter((k) => k !== OTHER), ...order.filter((k) => k === OTHER)];
  return costsShape.costs({
    state: !isObj(head.data) ? NO_NUMBERS[head.state] || "other" : period.start && period.end ? "ok" : "getting_ready",
    note: head.state !== "ok" && words ? words : undefined, example: head.example === true, may: mayPress(head),
    by_itself: typeof daily.next === "string" && daily.next ? o(set.values).read : undefined, daily_words: daily.words,
    needs_yes: daily.needs_yes, daily_most: daily.most, new_yes: daily.new_yes,
    read_at: head.read_at, counted_to: head.counted_to, from: period.start, to: period.end, before_from: period.before_start, before_to: period.before_end,
    so_far: so_far.amount, before: so_far.before, usual_day: d.usual_day,
    likely: likely.amount, guess: { amount: likely.guess, from: likely.guess_from, to: likely.guess_to, missing: likely.days_missing },
    tags: { project: o(head.tags).project === true, owner: o(head.tags).owner === true },
    // The first month with a tag in it, when there are months without one before it.
    tags_since: months.find((m, i) => i > 0 && Number(m.tagged) > 0 && !Number(months[i - 1].tagged))?.month,
    tools: tools.map((key) => ({ key, name: objsIn(by.tool).find((r) => r.key === key)?.name || nameOf(key) })),
    groups: { tool: objsIn(by.tool).map(group), project: objsIn(by.project).map(group), owner: objsIn(by.owner).map(group) },
    biggest: { tool: big.tool, project: big.none === true ? NO_TAG : big.project, amount: big.change },
    untagged: { amount: un.amount, fixable: un.fixable }, days, months,
    idle: objsIn(things.rows).map(thing), idle_sum: things.amount, idle_unknown: things.not_known, hidden: objsIn(things.hidden).length,
    idle_words: sources.filter((s) => s.state !== "ok" && s.state !== "off").map((s) => s.words), asked_aws: aws?.state === "ok",
    looked: sources.filter((s) => s.state === "ok").map((s) => s.key), asked_about: things.asked_about || undefined, not_shown: things.not_shown || undefined,
    without_key: o(idle).without_key || undefined,
    settings: { ...o(set.values), prices: Object.fromEntries(objsIn(set.choices).map((c) => [String(c.key), c.cost])) },
  }) as Costs | null;
}

/** Overview's box Not in use as a newer tool sends it, from its page Savings; null from an older one, whose box is made from `idle`. */
export function readUnused(overview: unknown): Unused | null {
  const box = o(data(overview).idle);
  return (costsSavingsShape.unused({ ...box, first: objsIn(box.first).map(thing) }) ?? null) as Unused | null;
}

/** Whether an answer of the tool, whichever page's, asks this person for the yes to reading by itself. */
export const asksYes = (answer: unknown) => o(o(answer).daily).needs_yes === true && mayPress(answer).daily;

/** Without numbers, the states a reading that is due or under way can still change. The others say themselves why none starts. */
const MAY_COME = ["never", "not_open", "refused", "stopped"];
/** Whether the first numbers are on their way by themselves: a yes is there, and the tool's own reading is due (none tried yet) or under way (tried,
 *  and no next time named meanwhile; by hand it names none either). A try that failed names its next time, so it is no longer on its way. */
export function firstOnWay(overview: unknown, settings: unknown): boolean {
  const head = o(overview), daily = o(head.daily), next = typeof daily.next === "string" && !!daily.next, tried = typeof daily.last === "string" && !!daily.last;
  if (isObj(head.data) || !MAY_COME.includes(String(head.state)) || daily.needs_yes !== false) return false;
  const read = o(data(settings).values).read;
  return tried !== next && (read === "day" || read === "week");
}

/** The whole table of one split; null when AWS does not split by it. */
export function readRows(where: unknown): CostGroup[] | null {
  const { rows } = data(where);
  return Array.isArray(rows) ? (costsShape.groups(objsIn(rows).map(group)) as CostGroup[]) : null;
}
/** The card of one tool, project or owner out of the tool's answer. */
export function readOne(one: unknown): CostOne {
  const d = data(one), parts = (v: unknown, tool = false) => (Array.isArray(v) ? objsIn(v).map((r) => ({ name: r.name, amount: r.amount, none: r.none, ...(tool ? { tool: r.key } : {}) })) : undefined);
  return costsShape.one({ by: { tool: parts(d.tools, true), service: parts(d.services), project: parts(d.projects), owner: parts(d.owners) }, idle: objsIn(d.idle).map(thing), idle_not_shown: d.idle_not_shown || undefined }) as CostOne;
}
/** A line by its tool's name, by AWS's own name for the rest; AWS's name also tells two lines of one tool and project apart. */
export function readChange(change: unknown): CostChanges {
  const d = data(change), rows = objsIn(d.rows), project = (r: Obj) => (r.none === true ? "No project tag" : r.project), same = (a: Obj, b: Obj) => a.tool === b.tool && a.project === b.project;
  return costsShape.change({ total: d.total, smaller: d.smaller, rows: rows.map((r) => ({ tool: r.tool, amount: r.change, label: r.tool === OTHER ? r.service : nameOf(r.tool),
    sub: [project(r), r.tool !== OTHER && rows.filter((x) => same(x, r)).length > 1 && r.service].filter(Boolean).join(", ") || undefined })) }) as CostChanges;
}
/** What has no tag: what can be tagged, and what AWS never lets anybody tag. */
export function readUntagged(untagged: unknown): CostUntagged {
  const d = data(untagged), lines = (v: unknown) => objsIn(o(v).rows).map((r, _i, all) => {
    const own = r.tool !== OTHER && all.filter((x) => x.tool === r.tool).length === 1;
    return { label: own ? nameOf(r.tool) : r.service, tool: r.tool, amount: r.amount };
  });
  return costsShape.untagged({ can: lines(d.fixable), never: lines(d.never) }) as CostUntagged;
}
/** What a new reading would cost and whether one can be asked for now. */
export const readAgain = (again: unknown): CostAgain => costsShape.again(data(again)) as CostAgain;
/** The address of one split's table. */
export const whereSource = (dim: Dim) => `/v1/pages/where?by=${dim}`;
