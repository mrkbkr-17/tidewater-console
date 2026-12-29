// A made-up Costs tool's answers in its own contract (costs-1, kept with that tool's code), with made-up numbers.
// Used by the page tests and the browser tests. Every amount is added up from ROWS, so the parts agree with each other.

type Row = { tool: string; project: string; owner: string; now: number; then: number; service?: string };
const NP = "No project tag", NO = "No owner tag";
const TOOLS = [{ key: "ec2", name: "Amazon EC2" }, { key: "redshift", name: "Amazon Redshift" }, { key: "s3", name: "Amazon S3" },
  { key: "other", name: "Other AWS services" }];
const row = (tool: string, project: string, owner: string, now: number, then: number, service?: string): Row => ({ tool, project, owner, now, then, service });
export const ROWS: Row[] = [
  row("ec2", "shop", "Priya N.", 61.2, 58.9), row("ec2", "shop", "Sam O.", 73.5, 72.3), row("ec2", "reports", "Lena K.", 28.4, 27.8), row("ec2", "research", "Lena K.", 57, 38.5),
  row("ec2", "website", "Data team", 12.6, 12.4), row("ec2", NP, NO, 14.3, 14.1), row("redshift", "reports", "Data team", 96.5, 65.3), row("redshift", "shop", "Priya N.", 22.4, 24),
  row("s3", "shop", "Priya N.", 9.8, 9.1), row("s3", "reports", "Data team", 14.2, 12.9), row("s3", "research", "Lena K.", 21.6, 17.7), row("s3", "website", "Alex M.", 3.1, 3),
  row("s3", NP, "Alex M.", 1.9, 1.8), row("s3", NP, NO, 4.2, 4.2), row("other", "crm", "Sam O.", 31.7, 31.1, "Amazon Relational Database Service"), row("other", NP, NO, 6.4, 5.2, "AmazonCloudWatch"),
  row("other", NP, NO, 3, 3, "AWS Key Management Service"), row("other", NP, NO, 11.2, 9.6, "Tax"), row("other", NP, NO, 1.1, 1.1, "AWS Cost Explorer"),
];
const IDLE = [
  { id: "ec2:forecast-lab", name: "forecast-lab", kind: "Server", from: "ec2", why: "Less than 5% busy for 9 days", project: "research", owner: "Lena K.", amount: "70.08" },
  { id: "aws:nat-shop-old", name: "nat-shop-old", kind: "NAT gateway", from: "aws", why: "No traffic for 32 days", project: "shop", owner: "Sam O.", amount: "32.85" },
  { id: "aws:crm-old-db", name: "crm-old-db", kind: "Database", from: "aws", why: "No one connected for 14 days", project: "crm", owner: "Sam O.", amount: "24.82" },
  { id: "ec2:data-old-01", name: "data-old-01", kind: "Loose disk, 200 GB", from: "ec2", why: "Attached to nothing for 63 days", amount: "16.00" },
  { id: "ec2:export-worker", name: "export-worker", kind: "Server", from: "ec2", why: "Less than 5% busy for 12 days", project: "reports", owner: "Lena K.", amount: "15.18" },
  { id: "s3:ledger-old-use1-q2w8", name: "ledger-old-use1-q2w8", kind: "Bucket, 135 GB", from: "s3", why: "Nothing read it for 140 days", project: "reports", owner: "Data team", amount: "3.10" },
];
const round = (v: number) => Math.round(v * 100) / 100;
const add = <T,>(all: T[], of: (x: T) => number) => round(all.reduce((t, x) => t + of(x), 0));
const two = (n: number) => String(n).padStart(2, "0");
const toolName = (key: string) => TOOLS.find((t) => t.key === key)!.name;
type Dim = "tool" | "project" | "owner";
export type State = "overview" | "tags-off" | "new" | "refused" | "calm" | "never" | "limit" | "stopped" | "no-yes" | "changed" | "never-no-yes" | "reader" | "reader-no-yes" | "editor" | "editor-no-yes" | "raised" | "editor-raised";
/** The tool's sentence on a limit raised above the yes to reading by itself (its example overview-new-yes). */
export const NEW_YES = "The monthly limit is now $5.00, but the yes to reading by itself was for at most $3.00. Reading by itself still stops at $3.00 until an admin says yes to the new amount.";
const NEVER = ["Tax", "AWS Cost Explorer"];
const cash = (v: number) => v.toFixed(2);
const none = (name: string) => /^No /.test(name);
const who = (name: string) => (none(name) ? null : name);
const SERVICES: Record<string, string> = { ec2: "Amazon Elastic Compute Cloud - Compute", redshift: "Amazon Redshift", s3: "Amazon Simple Storage Service" };
const service = (r: Row) => r.service || SERVICES[r.tool];

/** Added up by a name, the largest first, no tag last. */
function sums(rows: Row[], of: (r: Row) => string, value = (r: Row) => r.now) {
  return [...new Set(rows.map(of))].map((name) => ({ name, sum: add(rows.filter((r) => of(r) === name), value) })).sort((a, b) => Number(none(a.name)) - Number(none(b.name)) || b.sum - a.sum);
}
const part = (rows: Row[], dim: Dim | "service") => sums(rows, (r) => r[dim] || "").sort((a, b) => b.sum - a.sum)
  .map(({ name, sum }) => ({ key: who(name), name: dim === "tool" ? toolName(name) : name, none: none(name), amount: cash(sum) }));
const BLANK: Record<string, [string, string]> = {
  new: ["not_open", "Cost Explorer is not opened in this account yet, or its figures are not ready."],
  refused: ["refused", "AWS refuses these costs: the main account keeps them closed to this account."],
  never: ["never", "AWS has not been asked for costs yet."],
  "never-no-yes": ["never", "AWS has not been asked for costs yet."],
};
/** The tool's plan for the yes to reading by itself (its example plan-daily). */
export const dailyPlan = (read: "day" | "week") => ({ status: "ready",
  line: `Tidewater will read the costs ${read === "day" ? "every morning" : "once a week"} at 06:00 by its computer's clock. That is about ${read === "day" ? "$1.55" : "$0.25"} a month and at most $3.00, with what is read by hand counted in. There it stops until the next month.`,
  plan: { kind: "costs-plan", action: "daily", read, at: "06:00", cost: read === "day" ? "1.55" : "0.25", at_most_cost: "3.00", checksum: `made-up-${read}` } });

/** The tool's answer to one address, "overview" or "one?by=project&value=shop", in one state; null for no such page. */
export function costsAnswer(address: string, state: State = "overview"): Record<string, unknown> | null {
  const [screen, query] = address.split("?"), ask = new URLSearchParams(query), calm = state === "calm", tag = state !== "tags-off", blank = BLANK[state];
  const [at, words] = blank || (state === "limit" ? ["limit", "The monthly limit for paid cost questions is reached. The last figures stay until next month, or until the limit is raised."] 
    : state === "stopped" ? ["stopped", "The reading stopped at the most it may cost, $0.15, because AWS's answers are longer than expected. The last figures stay."] : ["ok", ""]);
  const reader = state.startsWith("reader"), admin = !reader && !state.startsWith("editor"), raised = state.endsWith("raised");
  const daily = state.endsWith("no-yes") || state === "changed" ? { last: null, next: null, words: "Costs are not read by themselves until the owner or an admin says yes.", needs_yes: true, most: state === "changed" ? "3.00" : null }
    : { last: "2026-12-24T06:10:00+00:00", next: "2026-12-25T06:00:00+00:00", words: `Next reading: Dec 25 06:00 UTC.${raised ? ` ${NEW_YES}` : ""}`, needs_yes: false, most: "3.00" };
  const new_yes = raised ? { read: "week", from: "3.00", to: "5.00", words: NEW_YES } : null;
  const answer = (data: unknown) => ({ contract: "costs-1", screen, example: true, may_change: !reader, may_set: admin, may_press: { ask: !reader, hide: !reader, unhide: !reader, settings: admin, daily: admin }, state: at, words, read_at: blank ? null : "2026-12-24T06:10:00+00:00", counted_to: blank ? null : "2026-12-22",
    currency: "USD", tags: { project: blank ? null : tag, owner: blank ? null : tag }, paid: { questions: 7, cost: "0.07", limit: "3.00" }, daily: { ...daily, new_yes }, data });
  const rows = calm ? ROWS.map((r) => (r.project === NP && !NEVER.includes(r.service || "") ? { ...r, project: "website", owner: "Alex M." } : r)) : ROWS;
  const things = IDLE.map((i) => ({ project: null, owner: null, region: "us-east-1", from_name: i.from === "aws" ? "Other AWS services" : toolName(i.from), ...i })), idle = calm ? [] : things;
  const budget = calm ? 750 : 600, idle_sum = cash(add(idle, (i) => Number(i.amount)));
  if (screen === "idle") return answer({ amount: idle_sum, not_known: 0, rows: idle, hidden: calm ? things : [], sources: [...TOOLS.slice(0, 3), { key: "aws", name: "AWS" }].map((s) => ({ ...s, state: "ok", words: "", read_at: null })), asked_about: "AWS was asked about us-east-1 only. What is in other regions is not in its list." });
  if (screen === "settings") return answer({ values: { read: "day", limit: "3.00", budget: cash(budget), aws_idle: true }, defaults: { read: "day", limit: "3.00", budget: null, aws_idle: false },
    choices: [{ key: "day", questions: 155, cost: "1.55" }, { key: "week", questions: 25, cost: "0.25" }, { key: "hand", questions: 5, cost: "0.05" }] });
  if (screen === "again") return answer({ questions: 5, cost: "0.05", at_most: 15, at_most_cost: "0.15", asked_today: !blank, may: state !== "limit" && !reader,
    words: reader ? "Only the console's owner and admins may read again or change this." : state === "limit" ? "This would go over your limit of $3.00 a month. Raise it in Settings, or wait until next month." : "" });
  if (blank) return answer(null);

  const so_far = add(rows, (r) => r.now), before = add(rows, (r) => r.then), guess = 193.95;
  const period = { start: "2026-12-01", end: "2026-12-22", before_start: "2026-11-01", before_end: "2026-11-22" };
  const place = (key: string | null) => TOOLS.findIndex((t) => t.key === key);
  const split = (dim: Dim) => (dim !== "tool" && !tag ? null : sums(rows, (r) => r[dim]).map(({ name, sum }) => {
    const then = add(rows.filter((r) => r[dim] === name), (r) => r.then);
    return { key: who(name), name: dim === "tool" ? toolName(name) : name, none: none(name), amount: cash(sum), before: cash(then), change: cash(sum - then), share: Math.round((sum / so_far) * 100),
      open: `/v1/pages/one?by=${dim}&${none(name) ? "none=1" : `value=${encodeURIComponent(name)}`}` };
  }).sort((a, b) => (dim === "tool" ? place(a.key) - place(b.key) : 0)));
  const dim = (ask.get("by") || "tool") as Dim;
  if (screen === "where") return answer({ period, by: dim, total: cash(so_far), before: cash(before), rows: split(dim) });
  if (screen === "one") {
    const row = split(dim)?.find((r) => (ask.get("none") ? r.none : r.key === ask.get("value")));
    if (!row) return null;
    const mine = rows.filter((r) => r[dim] === (row.key ?? row.name)), at_tool = (i: (typeof things)[number]) => (i.from === "aws" ? "other" : i.from);
    return answer({ period, by: dim, ...row, tools: dim === "tool" ? null : part(mine, "tool"), services: row.key === "other" ? part(mine, "service") : null,
      projects: dim === "project" || !tag ? null : part(mine, "project"), owners: dim === "owner" || !tag ? null : part(mine, "owner"),
      idle: idle.filter((i) => (dim === "tool" ? at_tool(i) : i[dim]) === row.key) });
  }
  const changes = sums(rows, (r) => [r.tool, service(r), tag ? r.project : ""].join("|"), (r) => r.now - r.then).map(({ name, sum }) => {
    const [tool, what, project] = name.split("|");
    return { service: what, tool, project: project ? who(project) : null, none: none(project), change: cash(sum) };
  }).sort((a, b) => Math.abs(Number(b.change)) - Math.abs(Number(a.change)));
  const big = changes.filter((c) => Math.abs(Number(c.change)) >= 1);
  if (screen === "change") return answer({ period, total: cash(so_far - before), smaller: cash(so_far - before - add(big, (c) => Number(c.change))), rows: big });
  const bare = rows.filter((r) => r.project === NP);
  const lines = (never: boolean) => {
    const mine = bare.filter((r) => NEVER.includes(r.service || "") === never);
    return { amount: cash(add(mine, (r) => r.now)), rows: sums(mine, (r) => [r.tool, service(r)].join("|")).map(({ name, sum }) => ({ service: name.split("|")[1], tool: name.split("|")[0], amount: cash(sum) })) };
  };
  const un = tag ? { amount: cash(add(bare, (r) => r.now)), fixable: lines(false), never: lines(true) } : null, bare_sum = Number(un?.amount || 0);
  if (screen === "untagged") return answer(un);
  if (screen !== "overview") return null;

  const likely = { amount: cash(so_far + guess), so_far: cash(so_far), guess: cash(guess), guess_from: "2026-12-24", guess_to: "2026-12-31", days_missing: ["2026-12-23"], budget: cash(budget),
    over: so_far + guess > budget ? cash(so_far + guess - budget) : null };
  const wave = Array.from({ length: 22 }, (_, i) => 1 + 0.13 * Math.sin(i * 1.7) + 0.07 * Math.cos(i * 3.1)), waves = wave.reduce((t, v) => t + v, 0);
  const parts = (of: (r: Row) => number, share: number) => Object.fromEntries(TOOLS.map((t) => [t.key, cash(add(rows.filter((r) => r.tool === t.key), of) * share)]));
  const day = (name: string, tools: Record<string, string> | null) => ({ day: name, amount: tools && cash(add(Object.values(tools), Number)), not_final: name > "2026-12", tools });
  const days = [
    ...Array.from({ length: 8 }, (_, i) => day(`2026-11-${23 + i}`, parts((r) => r.then, (wave[i + 8] / waves) * 1.04))),
    ...wave.map((w, i) => day(`2026-12-${two(i + 1)}`, parts((r) => r.now, w / waves))), day("2026-12-23", null), day("2026-12-24", null),
  ];
  const months = [0.42, 0.44, 0.47, 0.5, 0.52, 0.6, 0.63, 0.66, 0.71, 0.77, 0.82, 0.85].map((f, i) => {
    // Redshift came in May.
    const tools = parts((r) => (i < 5 && r.tool === "redshift" ? 0 : r.now), (f * (so_far + guess)) / so_far), amount = add(Object.values(tools), Number);
    const tagged = tag ? (i >= 9 ? amount * (1 - bare_sum / so_far) : 0) : null;
    return { month: i ? `2026-${two(i)}` : "2025-12", amount: cash(amount), not_final: false, tools, tagged: tagged === null ? null : cash(tagged), untagged: tagged === null ? null : cash(amount - tagged), guess: null };
  });
  return answer({ period, so_far: { amount: cash(so_far), before: cash(before), change: cash(so_far - before) }, likely, idle: { amount: idle_sum, count: idle.length, not_known: 0, first: idle.slice(0, 4) },
    untagged: un && { amount: un.amount, share: Math.round((bare_sum / so_far) * 100), fixable: un.fixable.amount }, usual_day: cash(so_far / 22),
    biggest: { tool: big[0].tool, tool_name: toolName(big[0].tool), project: big[0].project, none: big[0].none, change: big[0].change }, days,
    months: [...months, { month: "2026-12", amount: cash(so_far), not_final: true, tools: parts((r) => r.now, 1), tagged: tag ? cash(so_far - bare_sum) : null, untagged: un && un.amount, guess: cash(guess) }],
    by: { tool: split("tool"), project: split("project")?.slice(0, 6) ?? null, owner: split("owner")?.slice(0, 6) ?? null } });
}

const tab = (key: string, label: string, kind: string) => ({ key: `costs-${key}`, label, kind, source: `/v1/pages/${key}` });
/** The tool as the console's own list names it (GET /api/v1/plugins). */
export const COSTS_TOOL = { id: "ledger", name: "Ledger", version: "0.1.0", answering: true, section: { label: "Ledger", group: "AWS" },
  tabs: [tab("overview", "Overview", "summary"), tab("where", "Where it goes", "list"), tab("idle", "Not in use", "list")], request_types: [], agents: [], now_checks: [] };
