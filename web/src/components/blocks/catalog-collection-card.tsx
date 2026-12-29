import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { box, Card as Writes, option, picked, Small, tick, Trouble, useSaving, Wrong } from "@/components/blocks/catalog-cards";
import { useCollection, useKeep } from "@/components/blocks/catalog-keep";
import { Chip, link, STARTS, useTab } from "@/components/blocks/catalog-parts";
import { Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { roundWord } from "@/components/blocks/costs-cards";
import { count, listSource, readList } from "@/lib/catalog";
import { editSource, readEdit, savedOf, type CollectionEdit } from "@/lib/catalog-collections";
import { nameOf, readWords, wordsSource, type GoesWith } from "@/lib/catalog-words";
import { ownSentence } from "@/lib/own-words";
import { getPage, UNREADABLE } from "@/lib/page-shape";
import { pageApi } from "@/lib/plugins";
import { useTyped } from "@/lib/typed-search";
import { useFresh, useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// The cards that make, change or remove a collection, and that save tables to my list. The Catalog tool checks
// and keeps it all; nothing changes in AWS.

type Start = CollectionEdit["data"];
type Word = Start["words"][number];

/** number null: a new one. What it starts with is read anew each time and then left alone, so nothing typed is lost when the page behind is read again. */
export function CollectionCard({ plugin, number, close }: { plugin: string; number: number | null; close: () => void }) {
  const page = useQuery({ queryKey: ["catalog-edit", plugin, number], retry: false, gcTime: 0, staleTime: Infinity, queryFn: () => getPage(pageApi(plugin, editSource(number))!) });
  const start = page.data && readEdit(page.data.answer);
  if (start) return <Form plugin={plugin} start={start.data} close={close} />;
  return (
    <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={number === null ? "Make a collection" : "Change this collection"} footer={<div className="flex justify-end"><Button onClick={close}>Cancel</Button></div>}>
      <div>
        {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
        {start === null && <Problem error={new Error(UNREADABLE)} />}
        {!page.data && !page.error && <Waiting what="this collection" tool="Catalog" />}
      </div>
    </Sheet>
  );
}

const FIELDS = ["name", "text", "owner", "tables", "words", "top"];
/** What is in a collection, to write or change. If somebody else saved first, what was typed stays and theirs is shown. */
function Form({ plugin, start, close }: { plugin: string; start: Start; close: () => void }) {
  const [version, setVersion] = useState(start.version), [name, setName] = useState(start.name), [text, setText] = useState(start.text), [owner, setOwner] = useState(start.owner ?? "");
  const [tables, setTables] = useState(start.tables), [words, setWords] = useState(start.words), [top, setTop] = useState(start.top);
  const { run, going, failed, fields, clear } = useSaving(), fresh = useFresh(plugin), [unnamed, setUnnamed] = useState(false);
  /** The removal the tool has planned, with its words, waiting for a second yes. */
  const [removal, setRemoval] = useState<{ plan: object; line: string } | null>(null);
  const { ask, finish, send } = useKeep(plugin), go = useNavigate(), to = useCollection(), tab = useTab(), number = start.number;
  // Only the version is read again after a 409, so what was typed is put in place of theirs by the next press.
  const doing = (work: () => Promise<void>) => run(() => work().catch((e) => { setRemoval(null); throw e; }), async () => {
    const there = number !== null && readEdit(await fresh(editSource(number)))?.data;
    if (there) setVersion(there.version);
  });
  const save = () => {
    setUnnamed(!name.trim());
    if (!name.trim()) { clear(); return document.getElementById("collection-name")?.focus(); }
    doing(async () => {
      const done = await send({ action: "collection", number, version, name: name.trim(), text: text.trim() || null, ...(start.owners ? { owner: owner.trim() || null } : {}), top, tables: tables.map((t) => t.id), words: words.map((w) => w.number) });
      close();
      if (number === null && typeof done.number === "number") go(to(done.number));
    });
  };
  if (removal) {
    return (
      <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={`Remove “${start.name}”?`} footer={(
        <ButtonRow end phone="card"><Button onClick={close}>Cancel</Button>
          <Button variant="danger" disabled={going} aria-busy={going || undefined} onClick={() => doing(async () => { await finish(removal.plan); close(); go(tab(STARTS)); })}>Remove it</Button></ButtonRow>
      )}>
        <p className="[overflow-wrap:anywhere]">{removal.line}</p>
      </Sheet>
    );
  }
  const plan = () => doing(async () => {
    const planned = await ask({ action: "collection-remove", number, version }), title = `Remove “${start.name}”?`, line = ownSentence(planned.line) ?? "It is removed for everybody. Its tables stay as they are, also on the lists people saved.";
    setRemoval({ plan: planned.plan, line: line.startsWith(title) ? line.slice(title.length).trim() : line });
  });
  const wrong = unnamed ? "Type a name first." : fields.name;
  const label = "mb-1.5 mt-3.5 block font-medium", at = (key: string) => ({ "aria-invalid": !!fields[key] || undefined, "aria-describedby": fields[key] ? `collection-${key}-wrong` : undefined, className: cn(box, fields[key] ? "border-crit" : "border-line") });
  return (
    <Writes title={number === null ? "Make a collection" : "Change this collection"} close={close} go={{ words: "Save", press: save }} going={going}
      left={number !== null && <Button variant="danger" disabled={going} onClick={plan}>Remove collection</Button>}>
      <Trouble failed={failed} own={FIELDS} />
      <label htmlFor="collection-name" className="mb-1.5 block font-medium">Name</label>
      <input id="collection-name" value={name} maxLength={80} placeholder="Start here for sales" autoComplete="off" onChange={(e) => { setName(e.target.value); setUnnamed(false); }}
        aria-invalid={!!wrong || undefined} aria-describedby={wrong ? "collection-name-wrong" : undefined} className={cn(box, wrong ? "border-crit" : "border-line")} />
      <Wrong id="collection-name-wrong">{wrong}</Wrong>
      <label htmlFor="collection-text" className={label}>Short text for somebody new</label>
      <textarea id="collection-text" value={text} maxLength={500} placeholder="What these tables are for, and which one to open first." onChange={(e) => setText(e.target.value)} {...at("text")} className={cn(at("text").className, "min-h-[90px] resize-y")} />
      <Wrong id="collection-text-wrong">{fields.text}</Wrong>
      {start.owners && (
        <>
          <label htmlFor="collection-owner" className={label}>Who is responsible for it</label>
          <input id="collection-owner" value={owner} maxLength={100} autoComplete="off" onChange={(e) => setOwner(e.target.value)} {...at("owner")} />
        </>
      )}
      <Wrong id="collection-owner-wrong">{fields.owner}</Wrong>
      <fieldset className="mt-3.5 min-w-0">
        <legend className="mb-1.5 font-medium">Tables ({count(tables.length)} picked)</legend>
        <PickTables plugin={plugin} value={tables} set={setTables} first />
        <Wrong id="collection-tables-wrong">{fields.tables}</Wrong>
      </fieldset>
      <fieldset className="mt-3.5 min-w-0">
        <legend className="mb-1.5 font-medium">Words that belong to it ({count(words.length)} picked)</legend>
        <PickWords plugin={plugin} value={words} set={setWords} />
        <Wrong id="collection-words-wrong">{fields.words}</Wrong>
      </fieldset>
      <label className={cn(option, picked(top), "mt-3.5")}>
        <input type="checkbox" className={tick} checked={top} onChange={(e) => setTop(e.target.checked)} />
        <span><span className="font-medium">Show it at the top of Start here</span><span className="block text-[12.5px] text-muted">Six fit there.</span></span>
      </label>
      <Wrong id="collection-top-wrong">{fields.top}</Wrong>
    </Writes>
  );
}

/** At most this many to pick from; typing finds the others. */
const PICKS = 6, WORD_PICKS = 8;
/** Tables, looked for by the tool as the person types: a catalog can hold thousands. first: their order counts, and one is put first. unsaved: without
 *  those that are on my list already. */
function PickTables({ plugin, value, set, first, unsaved }: { plugin: string; value: GoesWith[]; set: (v: GoesWith[]) => void; first?: boolean; unsaved?: boolean }) {
  const [typed, setTyped, q] = useTyped(""), page = useScreen(plugin, listSource({ q, show: "table", owner: "", sort: "use", page: 1 }), { keep: true }), list = page.data && readList(page.data.answer);
  const low = q.toLowerCase(), mine = value.filter((t) => nameOf(t).toLowerCase().includes(low));
  const free = (list?.data.rows ?? []).filter((r) => !unsaved || savedOf(r) !== true), others = free.filter((r) => !value.some((v) => v.id === r.id)).map((r): GoesWith => ({ id: r.id, name: r.name, here: true }));
  // A collection's own tables stand alone until something is searched for.
  const alone = !!first && !q && value.length > 0, shown = [...mine, ...(alone ? [] : others)].slice(0, unsaved ? Math.max(PICKS, mine.length) : PICKS);
  const settled = !!list && !page.isPlaceholderData, all = alone ? value.length : unsaved ? null : Math.max(list?.data.found ?? 0, mine.length + others.length), more = alone || !unsaved ? all! > shown.length : others.length + mine.length > shown.length || (list?.data.pages ?? 1) > 1;
  return (
    <>
      <input type="search" value={typed} maxLength={200} onChange={(e) => setTyped(e.target.value)} placeholder="Search tables" aria-label="Search tables" className={cn(box, "border-line")} />
      <div className="mt-2 flex flex-col gap-2">
        {shown.map((t) => {
          const on = value.some((v) => v.id === t.id);
          return (
            <div key={t.id} className={cn("flex items-start justify-between gap-2.5 rounded-control border px-3 py-2.5", picked(on))}>
              <label className="flex min-w-0 flex-1 cursor-pointer items-start gap-2.5">
                <input type="checkbox" className={tick} checked={on} onChange={(e) => set(e.target.checked ? [...value, t] : value.filter((v) => v.id !== t.id))} />
                <span className="min-w-0 [overflow-wrap:anywhere]"><bdi className="font-medium">{nameOf(t)}</bdi>{!t.here && <> <Chip tone="warn">Gone for now</Chip></>}</span>
              </label>
              {first && on && (value[0].id === t.id ? <Chip tone="ok">First</Chip>
                : <button type="button" className={cn(link, "shrink-0")} aria-label={`Put first: ${nameOf(t)}`} onClick={() => set([t, ...value.filter((v) => v.id !== t.id)])}>Put first</button>)}
            </div>
          );
        })}
        {!list && !page.error && !shown.length && <Waiting what="the tables" tool="Catalog" />}
        {settled && !shown.length && <p className="text-muted">{unsaved && list.data.rows.length > 0 ? "The tables found first are on your list already. Type to find others." : "No table has this in its name."}</p>}
      </div>
      {settled && shown.length > 0 && more && <p className="mt-2 text-caption text-muted">{all === null ? "Type to find others." : `Showing ${count(shown.length)} of ${count(all)}. Type to find others.`}</p>}
      {page.error && <div className="mt-2"><ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /></div>}
      {list === null && <Problem error={new Error(UNREADABLE)} />}
    </>
  );
}

/** Picks business words for a collection, with a search. The picked ones always stay in sight. */
function PickWords({ plugin, value, set }: { plugin: string; value: Word[]; set: (v: Word[]) => void }) {
  const [typed, setTyped, q] = useTyped(""), page = useScreen(plugin, wordsSource(q), { keep: true }), list = page.data && readWords(page.data.answer), low = q.toLowerCase();
  const mine = value.filter((w) => w.word.toLowerCase().includes(low)), others = (list?.data.rows ?? []).filter((r) => !value.some((v) => v.number === r.number)).map(({ number, word }): Word => ({ number, word }));
  // Those that were picked all stay in sight: there are fifty at most.
  const shown = [...mine, ...others.slice(0, Math.max(0, WORD_PICKS - mine.length))], more = Math.max(list?.data.found ?? 0, mine.length + others.length) - shown.length;
  return (
    <>
      <input type="search" value={typed} maxLength={200} onChange={(e) => setTyped(e.target.value)} placeholder="Search words" aria-label="Search words" className={cn(box, "border-line")} />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {shown.map((w) => {
          const on = value.some((v) => v.number === w.number);
          return <button key={w.number} type="button" aria-pressed={on} onClick={() => set(on ? value.filter((v) => v.number !== w.number) : [...value, w])}
            className={roundWord(on)}>{w.word}</button>;
        })}
        {more > 0 && <span className="text-caption text-muted">and {count(more)} more</span>}
        {list && !page.isPlaceholderData && !shown.length && <span className="text-muted">{q ? "No word has this in it." : "There are no words yet."}</span>}
      </div>
      {page.error && <div className="mt-2"><ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /></div>}
    </>
  );
}

/** Any tables, to my own list. */
export function SaveTablesCard({ plugin, close }: { plugin: string; close: () => void }) {
  const [tables, setTables] = useState<GoesWith[]>([]), [none, setNone] = useState(false);
  const { send } = useKeep(plugin), { run, going, failed, fields } = useSaving();
  const go = () => {
    setNone(!tables.length);
    if (tables.length) run(async () => { await send({ action: "save-to-list", ids: tables.map((t) => t.id) }); close(); });
  };
  const said: ReactNode = <Wrong id="save-tables-wrong">{none ? "Pick a table first." : fields.ids}</Wrong>;
  return (
    <Writes title="Save a table to my list" close={close} go={{ words: "Save", press: go }} going={going}>
      <Trouble failed={failed} own={["ids"]} />
      <PickTables plugin={plugin} value={tables} set={(v) => { setTables(v); setNone(false); }} unsaved />
      {said}
      <Small>Only you see your list. Nothing changes in AWS.</Small>
    </Writes>
  );
}
