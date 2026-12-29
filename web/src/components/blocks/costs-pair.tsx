import { LEDGER_NAME } from "@/lib/ledger";
import type { ReactNode } from "react";
import { Note } from "@/components/blocks/costs-cards";
import type { Pop } from "@/components/blocks/costs-cards";
import { Swatch } from "@/components/blocks/costs-chart";
import { Chips, ListFoot, OldBox, SearchBox, useAsked } from "@/components/blocks/costs-lists";
import { Blank } from "@/components/blocks/costs-view";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { plus, usd, type Costs } from "@/lib/costs";
import { PAIR, readPair, type PairBox, type PairOwner, type PairRow } from "@/lib/costs-lists";
import { cn } from "@/lib/utils";

// Where it goes, "Project and owner": each project with who owns it, and how much of the whole has somebody to ask.

const GREY = "rgb(var(--cat-7))", REST = "rgb(var(--line-2))";
const INKS = [1, 2, 3, 4, 5, 6].map((n) => `rgb(var(--cat-${n}))`);
/** One colour for an owner in every row of the page; when two owners of one row would share it, the later one takes a free one. */
function inksOf(rows: PairRow[]): (row: PairRow) => string[] {
  const names = [...new Set(rows.flatMap((r) => r.owners.filter((w) => !w.none).map((w) => w.name)))];
  return (row) => row.owners.reduce<string[]>((used, w) => {
    const own = INKS[names.indexOf(w.name) % INKS.length];
    return [...used, w.none ? GREY : used.includes(own) ? INKS.find((i) => !used.includes(i)) ?? own : own];
  }, []);
}

/** One of the boxes over the list. */
function Box({ label, box, share, children }: { label: string; box: PairBox; share?: boolean; children?: ReactNode }) {
  return (
    <Card className="flex min-w-0 flex-col gap-0.5">
      <h2 className="card-label">{label}</h2>
      <span className="readout mt-1 text-[27px] leading-tight md:text-[32px]"><b className="font-medium">{usd(box.amount)}</b>{share && box.share !== null && <small className="ms-1.5 font-sans text-[13px] font-normal text-muted">{box.share}%</small>}</span>
      <p className="text-[13px] text-muted">{box.words}</p>
      {children}
    </Card>
  );
}

/** Every project with its owners in one list, for who wants to know who spends what where. */
export function PairView({ plugin, costs, setPop, segments, off }: { /** In place of the list, while AWS does not split by tag. */ off: ReactNode; plugin: string; costs: Costs; setPop: (p: Pop) => void; segments: ReactNode }) {
  const asked = useAsked(plugin, PAIR), { page } = asked, list = page.data && readPair(page.data.answer);
  const go = "touch-44 mt-2 self-start text-[13px] font-medium text-accent hover:underline";
  const open = (r: PairRow) => setPop({ card: "one", dim: "project", group: { key: r.key, name: r.name, amount: r.amount, before: r.before, none: r.none, open: r.open } });
  // The card of what has no project tag, from where its two amounts stand; the card of the untagged things when neither list has it.
  const bare = () => {
    const row = list?.rows?.find((r) => r.none) ?? costs.groups.project.find((g) => g.none);
    setPop(row ? { card: "one", dim: "project", group: { ...row, open: list?.boxes?.can.open ?? row.open } } : { card: "untagged" });
  };
  return (
    <>
      {list && <OldBox old={list.old} said={list.said} />}
      {list?.boxes && (
        <div className="grid gap-2.5 md:grid-cols-3 md:gap-4" data-testid="pair-boxes">
          <Box label="Has a project and an owner" box={list.boxes.both} share />
          <Box label="You can still tag" box={list.boxes.can}>
            {list.boxes.can.open && <button type="button" className={go} onClick={bare}>See what it is</button>}
            {list.boxes.can.show && <button type="button" className={go} onClick={() => asked.setShow(list.boxes!.can.show!)}>Show only these</button>}
          </Box>
          <Box label="Can never have a tag" box={list.boxes.never} />
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">{segments}{(!list || list.rows) && <SearchBox asked={asked} label="Search for a project or an owner" />}</div>
      {(!list || list.rows) && <div className="flex flex-wrap gap-2"><Chips asked={asked} items={[["all", "All"], ["noowner", "No owner tag"], ["up", "Went up"]]} /></div>}
      {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {!list ? !page.error && <Waiting what="projects and owners" tool={LEDGER_NAME} />
        : !list.rows ? list.missing.length ? off : <Blank title={list.title || "Nothing to show yet"}><p>{list.words || list.said}</p></Blank>
        : !list.rows.length ? asked.narrowed
          ? <Blank title="Nothing matches" buttons={<Button onClick={asked.clear}>Clear the search</Button>}><p>{list.words}</p></Blank>
          : <Blank title="Nothing to list"><p>{list.words}</p></Blank>
        : (
          <>
            {list.change_words && <p className="text-[12.5px] text-muted">{list.change_words}</p>}
            <Rows rows={list.rows} open={open} waiting={page.isPlaceholderData} />
            <ListFoot page={list} asked={asked} together={`Together ${usd(list.amount)}`} />
          </>
        )}
      {list?.note && list.rows && <Note flat>{list.note}</Note>}
    </>
  );
}

const HEADS = ["Project", "So far", "Who owns it", "Change"];
/** The list itself: a project, its amount and its owners. */
function Rows({ rows, open, waiting }: { rows: PairRow[]; open: (r: PairRow) => void; waiting: boolean }) {
  const inks = inksOf(rows);
  return (
    <Card className={cn("overflow-hidden p-0 sm:p-0", waiting && "opacity-60")} aria-busy={waiting || undefined}>
      <table role="table" className="fold-table w-full border-collapse text-start" aria-label="Project and owner">
        <thead><tr>{HEADS.map((h, i) => <th key={h} scope="col" className={cn("whitespace-nowrap px-[18px] py-2.5 text-caption font-medium text-muted", i % 2 ? "text-end" : "text-start")}>{h}</th>)}</tr></thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-line [&>tr:first-child]:border-t-0 lg:[&>tr:first-child]:border-t [&>tr:hover]:bg-panel-2/60 [&_td]:align-middle lg:[&_td]:px-[18px] lg:[&_td]:py-2.5">
          {rows.map((r) => (
            <tr key={r.key}>
              <td className="max-lg:!col-[1/-1]"><button type="button" onClick={() => open(r)} className="touch-44 text-start font-semibold [overflow-wrap:anywhere] hover:text-accent hover:underline"><bdi>{r.name}</bdi></button></td>
              <td data-label={HEADS[1]} className="whitespace-nowrap font-mono text-[12.5px] lg:text-end">{usd(r.amount)}</td>
              <td className="lg:min-w-[260px]"><Owners row={r} inks={inks(r)} /></td>
              <td data-label={HEADS[3]} className="whitespace-nowrap font-mono text-[12.5px] max-lg:!col-[1/-1] max-lg:!row-auto lg:text-end">{r.same ? <span className="text-muted">same</span> : plus(r.change)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** A project's owners as one bar and in words; those there is no room for are one part together. */
function Owners({ row: { owners, more_owners: more }, inks }: { row: PairRow; inks: string[] }) {
  const parts: (Pick<PairOwner, "name" | "amount" | "share"> & { ink: string })[] = [...owners.map((w, i) => ({ ...w, ink: inks[i] })),
    ...(more ? [{ name: `${more.count} more`, amount: more.amount, share: more.share, ink: REST }] : [])];
  return (
    <div className="w-full min-w-0">
      <div aria-hidden className="flex h-[9px] gap-0.5 overflow-hidden rounded">{parts.filter((w) => (w.amount ?? 0) > 0).map((w, i) => <span key={i} className="min-w-0.5" style={{ flex: `${w.amount} 1 0`, background: w.ink }} />)}</div>
      <div className="mt-1 flex flex-wrap gap-x-3.5 gap-y-0.5 text-[12.5px] text-muted">
        {parts.map((w, i) => <span key={i} className="inline-flex min-w-0 items-center gap-1.5"><Swatch color={w.ink} /><span className="[overflow-wrap:anywhere]"><bdi>{w.name}</bdi>{w.share !== null && ` ${w.share}%`}</span></span>)}
      </div>
    </div>
  );
}
