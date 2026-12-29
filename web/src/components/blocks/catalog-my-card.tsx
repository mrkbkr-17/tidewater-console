import { useState } from "react";
import { Link } from "react-router-dom";
import { SaveTablesCard } from "@/components/blocks/catalog-collection-card";
import { nameLink } from "@/components/blocks/catalog-keep";
import { MINE, OPEN, STARTS, useTab } from "@/components/blocks/catalog-parts";
import { ReadProblem } from "@/components/blocks/tool-read";
import { AmberBox } from "@/components/ui/amber-box";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { called, count, onDay, readAt, type Late } from "@/lib/catalog";
import { mineSource, readMine, tablesOf, type StartHere } from "@/lib/catalog-collections";
import type { PluginInfo } from "@/lib/plugins";
import { listed } from "@/lib/format";
import { useScreen } from "@/lib/use-screen";

// My list as the first card of Start here. The whole list has no tab of its own: it is one press
// away, at its old address.

/** Up to when a tool is known: a day, or the time when that is today. Null: it was never read. */
const upTo = (l: Late, now: string | null) => { const day = onDay(l.read_at, now); return day === "today" ? readAt(l.read_at, now) : day; };
const NUMBERS = ["", "One source", "Two sources", "Three sources", "Four sources", "Five sources"];

/** Amber: which tools did not answer, up to when their changes are known, and the tool's own sentence. One box for all of them. */
export function NotAnswering({ late, now, again, asking }: { late: Late[]; now: string | null; again: () => unknown; asking: boolean }) {
  if (!late.length) return null;
  const names = new Map<string | null, string[]>();
  for (const l of late) names.set(upTo(l, now), [...(names.get(upTo(l, now)) ?? []), called(l.tool, l.name)]);
  const lines = [...names].map(([day, of]) => `Changes in ${listed(of)} are ${day ? `known up to ${day}` : "not known"}.`);
  return (
    <AmberBox title={`${NUMBERS[late.length] ?? `${count(late.length)} sources`} did not answer`} testId="catalog-late"
      beside={<Button onClick={() => again()} disabled={asking} aria-busy={asking || undefined}>Try again</Button>}>
      {[...lines, ...new Set(late.map((l) => l.says).filter(Boolean))].join(" ")}
    </AmberBox>
  );
}

const FIRST = 3;
/** What was saved and what changed in it, with the first three changes. While a tool does not answer, no change is shown, as some may be missing. */
export function MyCard({ info, mine, late, now }: { info: PluginInfo; mine: StartHere["data"]["mine"]; late: Late[]; now: string | null }) {
  const tab = useTab(), [adding, setAdding] = useState(false);
  const save = <Button onClick={() => setAdding(true)}>Save a table</Button>, card = adding && <SaveTablesCard plugin={info.id} close={() => setAdding(false)} />;
  if (mine && !mine.saved) return (
    <Card className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 sm:py-3" data-testid="catalog-my-card">
      <h2 className="text-[15px] font-semibold">My list: <span className="font-normal text-muted">nothing saved yet</span></h2>{save}{card}
    </Card>
  );
  const days = late.map((l) => l.read_at).filter((d) => d !== null).sort(), since = late.length && days.length === late.length ? upTo({ ...late[0], read_at: days[0] }, now) : null;
  const changes = late.length ? `changes not known${since ? ` since ${since}` : ""}` : `${mine?.changed ? count(mine.changed) : "none"} changed since last week`;
  return (
    <Card data-testid="catalog-my-card">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2"><h2 className="card-label">My list</h2>{save}</div>
      {mine && <p className="mt-1.5">{tablesOf(mine.saved)} saved, {changes}{mine.gone > 0 && `, ${count(mine.gone)} gone for now`}.</p>}
      {mine && mine.changed > 0 && !late.length && <Changed info={info} />}
      <p className="mt-3"><Button asChild><Link to={tab(MINE)}>{mine && mine.saved > 1 ? `See all ${tablesOf(mine.saved)}` : "Open my list"}</Link></Button></p>
      {card}
    </Card>
  );
}

/** The first few saved tables that changed; nothing when none did. */
function Changed({ info }: { info: PluginInfo }) {
  const page = useScreen(info.id, mineSource({ q: "", show: "changed", page: 1 }), { keep: true }), list = page.data && readMine(page.data.answer), tab = useTab();
  const to = (id: string) => { const p = new URLSearchParams(tab(STARTS).search); p.set(OPEN, id); return { search: p.toString() }; };
  if (page.error) return <div className="mt-2"><ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /></div>;
  const rows = list?.data.rows.filter((r) => r.here && r.changed).slice(0, FIRST) ?? [];
  if (!rows.length) return null;
  return (
    <ul aria-label="Changed in my list" className="mt-1.5">
      {rows.map((r) => {
        const day = onDay(r.changed!.at, list!.now);
        return (
          <li key={r.id} className="flex items-center justify-between gap-x-4 border-t border-line py-2.5 first:border-t-0">
            <div className="min-w-0 flex-1 gap-x-4 [overflow-wrap:anywhere] sm:grid sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] sm:items-center">
              <Link to={to(r.id)} className={nameLink}><bdi>{r.name}</bdi></Link>
              <span className="block text-muted">{r.changed!.line}{day && ` ${day[0].toUpperCase()}${day.slice(1)}.`}</span>
            </div>
            <Button asChild size="sm"><Link to={to(r.id)} aria-label={`Open ${r.name}`}>Open</Link></Button>
          </li>
        );
      })}
    </ul>
  );
}
