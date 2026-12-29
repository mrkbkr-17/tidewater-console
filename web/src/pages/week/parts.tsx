import { ButtonRow } from "@/components/ui/button-row";
import { LEDGER_NAME } from "@/lib/ledger";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Labels } from "@/components/ui/labels";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import type { WeekChange } from "@/lib/catalog-week";
import type { PluginNeed, WordPart } from "@/lib/plugins";
import { cn } from "@/lib/utils";
import { lasted, moment, plus, sinceWords, usd, when, type Broke, type CostRow } from "@/lib/week";
import { CATALOG, COSTS, GLUE, homeOf, labelOf, placeIn, thingIn, TRAIL, type Week } from "./use-week";
import { W } from "./words";

// The rows of the Weekly summary and the card a row opens.

/** What a pressed row opens. */
export type Opened = { kind: "needs"; need: PluginNeed } | { kind: "broke"; row: Broke } | { kind: "cost"; row: CostRow } | { kind: "changed"; row: ChangeLine } | { kind: "catalog"; row: WeekChange; now: number; names: boolean };
/** One change in AWS, as CloudTrail words it. done: it went through. */
export interface ChangeLine { key: string; title: string; parts?: WordPart[]; line: string; at: string; status: string; done: boolean }

/** A row of a list: it opens something here, or leads to another page. */
export function Line({ onClick, to, dot, title, sub, right }: { onClick?: () => void; to?: string; dot?: string; title: ReactNode; sub: ReactNode; right?: ReactNode }) {
  const look = "touch-44 group flex w-full items-center gap-3 border-t border-line px-[18px] py-[11px] text-start first:border-t-0 hover:bg-panel-2/50";
  const inside = (
    <>
      {dot && <span aria-hidden className={cn("size-2 shrink-0 rounded-full", dot)} />}
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]"><span className="block">{title}</span><span className="block text-[13px] text-muted">{sub}</span></span>
      {right && <span className="shrink-0 whitespace-nowrap text-end font-mono text-[13px]">{right}</span>}
      <span aria-hidden className="shrink-0 text-muted rtl:-scale-x-100">›</span>
    </>
  );
  return to ? <Link to={to} className={look}>{inside}</Link> : <button type="button" onClick={onClick} className={look}>{inside}</button>;
}
const B = ({ children }: { children: ReactNode }) => <b className="font-semibold group-hover:text-accent"><bdi>{children}</bdi></b>;
/** For the middle of a sentence; "AWS stopped the server", "S3 could not" and "Tidewater could not" stay. */
const lower = (s: string) => (/^(\p{Lu}[\p{Lu}\d]|Tidewater\b)/u.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
/** The tool of something that broke, by its name in the menu. */
export const toolOf = (week: Week, row: Broke) => { const p = week.tool(row.tool); return p ? labelOf(p) : row.tool; };
const STATE = { broken: ["crit", "Still broken"], back: ["ok", "Works again"], gone: ["muted", "Removed"] } as const;

/** Something that needs somebody. */
export const NeedLine = ({ need, week, now, open }: { need: PluginNeed; week: Week; now: number; open: (o: Opened) => void }) => {
  const since = sinceWords(need, now)?.replace(/ UTC/, "").replace(/^Today/, "today");
  return <Line dot={need.tone === "broken" ? "bg-crit" : "bg-warn"} onClick={() => open({ kind: "needs", need })} title={<B>{need.title}</B>}
    sub={[week.needs.labelOf(need.plugin, need.plugin_name), since && `since ${since}`, need.why].filter(Boolean).join(" · ")} />;
};
/** What the console itself adds to Needs you: its button's place, else the row on Home. */
export const OwnLine = ({ need }: { need: Week["needs"]["own"][number] }) => (
  <Line dot={need.tone === "broken" ? "bg-crit" : "bg-warn"} to={need.to || "/#needs-you"} title={<B>{need.title}</B>} sub={[need.from, need.why].filter(Boolean).join(" · ")} />
);
/** Something that broke. */
export const BrokeLine = ({ row, week, now, open }: { row: Broke; week: Week; now: number; open: (o: Opened) => void }) => (
  <Line onClick={() => open({ kind: "broke", row })} title={<><B>{row.thing}</B>: {lower(row.what)}</>} sub={`${toolOf(week, row)} · ${row.seen ? "first seen " : ""}${when(row.at, now, row.days)}${row.before && row.fails === undefined ? ", or earlier" : ""}`}
    right={<StatusPill className="font-sans" tone={STATE[row.state][0]}>{STATE[row.state][1]}</StatusPill>} />
);
/** Something that cost more than the week before. */
export const CostLine = ({ row, open }: { row: CostRow; open: (o: Opened) => void }) => (
  <Line onClick={() => open({ kind: "cost", row })} title={<B>{row.name}</B>} sub={`${usd(row.is)} in these 7 days`} right={plus(row.change)} />
);
/** What was changed, with the names in it marked. */
const Words = ({ row }: { row: ChangeLine }) => (row.parts ? <>{row.parts.map((p, i) => (p.strong ? <b key={i} className="font-semibold"><bdi>{p.text}</bdi></b> : <span key={i}>{p.text}</span>))}</> : <>{row.title}</>);
/** A change in AWS. */
export const ChangeRow = ({ row, open }: { row: ChangeLine; open: (o: Opened) => void }) => (
  <Line onClick={() => open({ kind: "changed", row })} title={<Words row={row} />} sub={[row.line, row.at].filter(Boolean).join(" · ")} right={row.done ? undefined : <StatusPill className="font-sans" tone="muted">{row.status}</StatusPill>} />
);

/** One change in Catalog. What a tool's list brought is nobody's change. */
export const CatalogRow = ({ row, now, names, open }: { row: WeekChange; now: number; names: boolean; open: (o: Opened) => void }) => {
  const at = moment(row.at);
  return <Line onClick={() => open({ kind: "catalog", row, now, names })} title={row.title}
    sub={[row.thing?.name, row.by_person ? row.by : row.by && `seen in ${row.by}`, at && when(at.at, now)].filter(Boolean).join(" · ")} />;
};

/** Labels with their values, in a card. */
export const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <Labels rows={rows} />;

/** Where a tool shows what broke, when its rows do not say it. */
const PLACES: Record<string, string> = { [GLUE]: "/v1/pages/work", ec2: "/v1/pages/tab/servers" };

/** One row's card: the details, and the button to the tool's own page. */
export function Opened({ what, week, now, close }: { what: Opened | null; week: Week; now: number; close: () => void }) {
  if (!what) return null;
  const tool = week.tool(what.kind === "needs" ? what.need.plugin : what.kind === "broke" ? what.row.tool : what.kind === "cost" ? COSTS : what.kind === "catalog" ? CATALOG : TRAIL);
  const name = tool ? tool.section?.label || tool.name : "";
  let title = "", rows: [string, ReactNode][] = [], more: ReactNode = null, to = tool ? homeOf(tool) : "";
  if (what.kind === "needs") {
    title = what.need.title;
    rows = [["Since", sinceWords(what.need, now) || W.unknown], ["Where", week.needs.labelOf(what.need.plugin, what.need.plugin_name)], ...(what.need.why ? [["Why", what.need.why] as [string, ReactNode]] : [])];
    more = <p className="mt-3"><Link2 to="/#needs-you">Answer it on Home, under Needs you.</Link2></p>;
  } else if (what.kind === "broke") {
    const r = what.row;
    title = `${r.thing}: ${lower(r.what)}`;
    // A tool that knows only the days gives no clock time, and no time in between.
    const at = (t: number) => `${when(t, now, r.days)}${r.days ? "" : " UTC"}`;
    const again = r.state === "gone" ? "No, it was removed" : r.state === "broken" ? <StatusPill key="s" tone="crit">Not yet</StatusPill> : r.back === null ? "Yes, but the time is not known" : `${at(r.back)}${r.backBefore ? ", or earlier" : r.days || r.seen || (r.before && r.fails === undefined) ? "" : `, after ${lasted(r.back - r.at)}`}`;
    rows = [["Broke", r.seen ? `${W.unknown}. First seen ${at(r.at)}` : `${at(r.at)}${r.before ? (r.fails === undefined ? ", or earlier" : ", or before these 7 days") : ""}`], ["Works again", again],
      ...(r.region ? [["Region", r.region] as [string, ReactNode]] : []), ...(r.fails === undefined ? [] : [["Runs that failed", r.fails.toLocaleString("en-US")] as [string, ReactNode]]), ["Why it broke", r.why || W.unknown], ["Changed in between", W.unknown]];
    if (tool) to = thingIn(tool, r.page || PLACES[r.tool] || "");
  } else if (what.kind === "cost") {
    const r = what.row;
    title = r.name;
    rows = [["These 7 days", <><span className="font-mono">{usd(r.is)}</span> (estimate)</>], ["The 7 days before", <span key="w" className="font-mono">{usd(r.was)}</span>], ["Difference", <span key="d" className="font-mono">{plus(r.change)}</span>],
      ["Why", `Not known for one week. ${LEDGER_NAME} explains the month, under “What changed”.`]];
    if (tool) to = placeIn(tool, "/v1/pages/changed");
  } else if (what.kind === "catalog") {
    const r = what.row, at = moment(r.at);
    title = r.title;
    rows = [["When", at ? `${when(at.at, what.now)} UTC` : W.unknown], ["Who", r.by_person ? r.by || (what.names ? W.unknown : W.namesOff) : r.by ? W.nobody(r.by) : "No person"],
      ...(r.thing ? [["Where", [r.thing.name, r.thing.where].filter(Boolean).join(" · ")] as [string, ReactNode]] : []), ["Before", r.before || W.noBefore], ...(r.now ? [["Now", r.now] as [string, ReactNode]] : [])];
    if (to && r.thing) to += `?${new URLSearchParams({ open: r.thing.id })}`;
    else if (to && r.word) to += `?${new URLSearchParams({ tab: "words" })}`;
  } else {
    const r = what.row;
    title = r.title;
    rows = [["When", `${r.at} UTC`], ["Where", r.line || W.unknown], ["Result", r.status]];
    if (tool) to = `${placeIn(tool, "/v1/pages/changes")}?${new URLSearchParams({ "p.day": "168", open: r.key })}`;
  }
  return (
    <Sheet open whole onOpenChange={(v) => { if (!v) close(); }} title={title} footer={<ButtonRow end>
      <Button onClick={close}>Close</Button>
      {to && <Button asChild variant="primary"><Link to={to}>Open {name}</Link></Button>}
    </ButtonRow>}><Facts rows={rows} />{more}</Sheet>
  );
}

/** A link inside the page's text. */
export const Link2 = ({ to, children }: { to: string; children: ReactNode }) => <Link to={to} className="font-medium text-accent underline underline-offset-2">{children}</Link>;
/** Nothing to show: why, and what may be done. */
export const None = ({ title, words, children }: { title: string; words: string; children?: ReactNode }) => (
  <div className="px-4 pb-6 pt-3 text-center text-muted"><b className="mb-1.5 block font-serif text-[20px] font-medium text-fg">{title}</b><p className="mx-auto max-w-[460px]">{words}</p>{children && <div className="mt-3.5">{children}</div>}</div>
);

/** What is missing from this page, and which tools: the amber box. */
export function missing(week: Week): { tools: string[]; words: string[] } {
  const { needs, broke, cost, changed, catalog } = week, tools = new Set<string>(), words: string[] = [];
  const say = (name: string, w: string) => { tools.add(name); words.push(w); };
  for (const n of needs.quiet) say(n, `${n} did not answer, so anything it needs is not counted.`);
  for (const n of needs.starting) say(n, `${n} is still starting, so anything it needs is not counted yet.`);
  if (needs.failed) words.push("What needs somebody could not be read.");
  for (const n of broke.failed) say(n, `${n} did not send its list of what broke, so that is not counted.`);
  for (const u of broke.unread) say(u.name, u.words);
  if (cost.state === "failed") say(LEDGER_NAME, `${LEDGER_NAME} could not be read.`);
  if (cost.state === "ok" && cost.data.old) say(LEDGER_NAME, `${LEDGER_NAME} does not have all the recent days it needs to compare.`);
  if (changed.state === "failed") say(changed.name, `${changed.name} did not send its list of changes, so who changed what is not known.`);
  if (changed.note) say(changed.name, changed.note);
  if (catalog.state === "failed") say(catalog.name, `${catalog.name} did not send its list of changes, so they are not counted.`);
  return { tools: [...tools], words };
}
const NUMBER = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
/** Which tools are not in the numbers and why, with one button to read everything again. */
export function MissingBox({ week }: { week: Week }) {
  const { tools, words } = missing(week), n = tools.length;
  if (!words.length) return null;
  const again = () => { for (const p of [week.needs, week.broke, week.cost, week.changed, week.catalog]) void p.again(); };
  return (
    <div role="status" data-testid="week-missing" className="rounded-card border border-warn/50 bg-warn-soft px-4 py-3">
      <b className="font-semibold">{n > 1 ? `${NUMBER[n] || n} tools are missing from this page` : n ? "One tool is missing from this page" : "Something is missing from this page"}</b><br />
      {words.join(" ")}
      <div className="mt-3"><Button variant="primary" onClick={again}>{W.again}</Button></div>
    </div>
  );
}
