import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { box, Card as Writes, option, picked, Small, tick, Trouble, useSave, useWriting, Wrong } from "@/components/blocks/catalog-cards";
import { link, Person, Pill, useTab, WORDS } from "@/components/blocks/catalog-parts";
import { WordCard } from "@/components/blocks/catalog-words";
import { Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { withFields, roundWord } from "@/components/blocks/costs-cards";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { called, onDay, type Thing } from "@/lib/catalog";
import { changed, historySource, readHistory, readWord, readWords, wordSource, wordsSource } from "@/lib/catalog-words";
import { useOnce } from "@/lib/once";
import { getPage, UNREADABLE } from "@/lib/page-shape";
import { pageApi } from "@/lib/plugins";
import { useTyped } from "@/lib/typed-search";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// On one thing's page: who looks after it, whether to trust it, who changed what, and the words that go with it.

const toolName = (t: Thing) => (t.tool ? called(t.tool.id, t.tool.name) : "The tool it is from");
const when = (at: string | null, now: string | null) => { const d = onDay(at, now); return d ? `, ${d}` : ""; };

/** On a table's page: its owner and its mark, where each came from, and the ways to change them for who may. */
export function OwnerAndMark({ plugin, thing: t, now, may, mark }: { plugin: string; thing: Thing; now: string | null; may: boolean; mark: () => void }) {
  const [pop, setPop] = useState<"owner" | "log" | null>(null);
  const note = t.owner_note!, m = t.mark, close = () => setPop(null);
  // With names off the tool keeps no typed owner, so there is nothing to press.
  const type = may && t.ask.names;
  return (
    <Card data-testid="catalog-owner">
      <h2 className="card-label mb-2">Owner and trust mark</h2>
      {t.owner ? <Person name={t.owner} sub={note.from === "person" ? `Owner. Typed${note.by ? ` by ${note.by}` : " here"}${when(note.at, now)}.` : `Owner. ${toolName(t)} says so.`} />
        : <p className="text-muted">No owner is known, so no one knows who to ask.</p>}
      {type && <Button className="mt-1.5" variant={t.owner ? undefined : "primary"} onClick={() => setPop("owner")}>{t.owner ? "Change the owner" : "Name an owner"}</Button>}
      {may && !type && <p className="mt-1.5 text-caption text-muted">Show names is off in Settings, so no owner can be typed here.</p>}
      <div className="mt-3.5 border-t border-line pt-3.5 [overflow-wrap:anywhere]">
        {m.mark ? <><p><Pill mark={m.mark} /> {m.why}</p>{m.by && <p className="mt-1 text-caption text-muted">Set by {m.by}{when(m.at, now)}.</p>}</>
          : <p className="text-muted">No mark yet. No one has said whether to trust it.</p>}
        {may && <Button className="mt-3.5" onClick={mark}>{m.mark ? "Change the mark" : "Add a mark"}</Button>}
      </div>
      <p className="mt-3.5"><button type="button" className={link} onClick={() => setPop("log")}>Who changed what</button></p>
      {pop === "owner" && <OwnerCard plugin={plugin} thing={t} close={close} />}
      {pop === "log" && <HistoryCard plugin={plugin} thing={t} close={close} />}
    </Card>
  );
}

/** Types an owner, or takes the typed one away. */
function OwnerCard({ plugin, thing: t, close }: { plugin: string; thing: Thing; close: () => void }) {
  const [name, setName] = useState(t.owner ?? ""), [empty, setEmpty] = useState(false);
  const note = t.owner_note!, typed = note.from === "person";
  const { send, going, failed, fields, clear } = useWriting(plugin, t, note.version, close);
  const save = (text: string | null) => send({ action: "owner", text }, { what: "owner" }, (x) => x.owner_note?.version);
  const go = () => {
    setEmpty(!name.trim());
    if (!name.trim()) { clear(); return document.getElementById("catalog-owner-name")?.focus(); }
    save(name.trim());
  };
  const wrong = empty ? "Type a name first." : fields.text;
  return (
    <Writes title={`The owner of ${t.name}`} close={close} go={{ words: "Save the owner", press: go }} going={going}
      left={typed && <Button disabled={going} onClick={() => save(null)}>Take it away</Button>}>
      <Trouble failed={failed} own={["text"]} now={t.owner} />
      <label htmlFor="catalog-owner-name" className="mb-1.5 block font-medium">Who is responsible for it?</label>
      <input id="catalog-owner-name" value={name} maxLength={100} placeholder="A name, or a team" autoComplete="off" onChange={(e) => { setName(e.target.value); setEmpty(false); }}
        aria-invalid={!!wrong || undefined} aria-describedby={wrong ? "catalog-owner-wrong" : undefined} className={cn(box, wrong ? "border-crit" : "border-line")} />
      <Wrong id="catalog-owner-wrong">{wrong}</Wrong>
      {note.from === "tool" && t.owner && <Small>{toolName(t)} names {t.owner.replace(/\.$/, "")}. What you type here is shown in its place.</Small>}
      <Small>Everyone who can open Catalog sees this name. It is saved in Tidewater. Nothing changes in AWS.</Small>
    </Writes>
  );
}

/** Who changed what about this thing, as the tool kept it. */
function HistoryCard({ plugin, thing, close }: { plugin: string; thing: Thing; close: () => void }) {
  const page = useScreen(plugin, historySource(thing.id)), log = page.data && readHistory(page.data.answer), rows = log?.data.changes ?? [];
  return (
    <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={`Who changed what: ${thing.name}`} footer={<div className="flex justify-end"><Button variant="primary" onClick={close}>Close</Button></div>}>
      <div>
        {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
        {log === null && <Problem error={new Error(UNREADABLE)} />}
        {!page.data && !page.error && <Waiting what="the changes" tool="Catalog" />}
        {log && !rows.length && <p className="text-muted">No one has changed anything here yet.</p>}
        {rows.length > 0 && (
          <>
            <ul>
              {rows.map((c, i) => (
                <li key={i} className="border-t border-line py-2.5 first:border-t-0 [overflow-wrap:anywhere]"><b className="font-semibold">{changed(c)}</b>
                  <span className="block text-caption text-muted">{[c.by, onDay(c.at, log!.now)].filter(Boolean).join(", ")}</span></li>
              ))}
            </ul>
            <Small>The newest 50 changes are kept.</Small>
          </>
        )}
      </div>
    </Sheet>
  );
}

type InWord = NonNullable<Thing["words"]>[number];
/** Words drawn before the rest is asked for: a word list can hold thousands. */
const CHIPS = 20;
/** The business words that go with a table. A press shows what one means; an editor can pick others. */
export function WordsOf({ plugin, thing, words, may }: { plugin: string; thing: Thing; words: InWord[]; may: boolean }) {
  const [pop, setPop] = useState<number | "pick" | null>(null), [all, setAll] = useState(false);
  const shown = all ? words : words.slice(0, CHIPS), close = () => setPop(null);
  return (
    <section className="mt-5" data-testid="catalog-words-of">
      <h2 className="card-label mb-2">Words that go with it</h2>
      <div className="flex flex-wrap items-center gap-2">
        {shown.map((w) => (
          <button key={w.number} type="button" onClick={() => setPop(w.number)}
            className={roundWord()}>{w.word}</button>
        ))}
        {!words.length && <span className="text-muted">None yet.</span>}
        {shown.length < words.length && <Button onClick={() => setAll(true)}>Show all {words.length} words</Button>}
        {may && <Button onClick={() => setPop("pick")}>Pick words</Button>}
      </div>
      {typeof pop === "number" && <WordCard plugin={plugin} number={pop} close={close} />}
      {pop === "pick" && <PickCard plugin={plugin} thing={thing} words={words} close={close} />}
    </section>
  );
}

/** At most this many words to pick from; typing finds the others. */
const PICKS = 6;
/** Which words go with one table. The tool keeps the tables with each word, so every word that changes is read again and saved by itself. */
function PickCard({ plugin, thing, words, close }: { plugin: string; thing: Thing; words: InWord[]; close: () => void }) {
  const [typed, setTyped, q] = useTyped("");
  /** Those that went with it when the card was opened, and those picked since: they stay in sight, also when their tick is taken off. */
  const [kept, setKept] = useState(words), [on, setOn] = useState(() => new Set(words.map((w) => w.number)));
  const [failed, setFailed] = useState<Error | null>(null), [going, setGoing] = useState(false);
  const page = useScreen(plugin, wordsSource(q), { keep: true }), list = page.data && readWords(page.data.answer), to = useTab();
  const qc = useQueryClient(), save = useSave(plugin), once = useOnce(), toast = useToast();
  const others = (list?.data.rows ?? []).filter((w) => !kept.some((k) => k.number === w.number)), bare = list?.data.total === 0;
  const pick = (w: InWord, yes: boolean) => {
    setOn((old) => { const next = new Set(old); if (yes) next.add(w.number); else next.delete(w.number); return next; });
    if (!kept.some((k) => k.number === w.number)) setKept([...kept, w]);
  };
  const go = () => once(async () => {
    const was = new Set(words.map((w) => w.number)), turned = kept.filter((w) => on.has(w.number) !== was.has(w.number));
    if (!turned.length) return close();
    setGoing(true);
    setFailed(null);
    let saved = 0;
    try {
      for (const w of turned) {
        const source = wordSource(w.number);
        const word = readWord((await qc.fetchQuery({ queryKey: ["plugins", plugin, "page", source], staleTime: 0, retry: false, queryFn: () => getPage(pageApi(plugin, source)!) })).answer)?.data;
        if (!word) throw new Error(UNREADABLE);
        const yes = on.has(w.number), ids = word.tables.map((t) => t.id);
        if (ids.includes(thing.id) !== yes) {
          await save({ action: "word", number: word.number, version: word.version, word: word.word, meaning: word.meaning, tables: yes ? [...ids, thing.id] : ids.filter((id) => id !== thing.id) });
        }
        saved++;
      }
      close();
      toast("Words saved.", "ok");
    } catch (e) {
      const why = withFields(e, "This could not be saved."), at = turned[saved].word;
      setFailed(new Error(`“${at}” could not be saved. ${why.message}${saved ? ` Saved before it: ${turned.slice(0, saved).map((w) => w.word).join(", ")}.` : ""}`));
    } finally {
      setGoing(false);
    }
  });
  const choice = (w: InWord) => (
    <label key={w.number} className={cn(option, picked(on.has(w.number)))}>
      <input type="checkbox" className={tick} checked={on.has(w.number)} onChange={(e) => pick(w, e.target.checked)} />
      <span className="min-w-0 [overflow-wrap:anywhere]"><span className="font-medium">{w.word}</span><span className="block text-[12.5px] text-muted">{w.meaning}</span></span>
    </label>
  );
  if (bare && !kept.length) {
    return (
      <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={`Words that go with ${thing.name}`} footer={(
        <ButtonRow end><Button onClick={close}>Cancel</Button><Button asChild variant="primary"><Link to={to(WORDS)}>Go to Words</Link></Button></ButtonRow>
      )}><p>The word list is empty. Add a word first, and pick its tables there.</p></Sheet>
    );
  }
  return (
    <Writes title={`Words that go with ${thing.name}`} close={close} go={{ words: "Save", press: go }} going={going}>
      {failed && <div className="mb-3.5"><Problem error={failed} tone="warn" /></div>}
      <input type="search" value={typed} maxLength={200} onChange={(e) => setTyped(e.target.value)} placeholder="Search the word list" aria-label="Search the words" className={cn(box, "border-line")} />
      <div className="mt-2.5 flex flex-col gap-2">
        {kept.map(choice)}
        {others.slice(0, PICKS).map(choice)}
        {!page.data && !page.error && <Waiting what="the words" tool="Catalog" />}
        {list && !page.isPlaceholderData && q && !list.data.rows.length && <p className="text-muted">No word fits. Add it under Words first.</p>}
      </div>
      {list && (others.length > PICKS || list.data.pages > 1) && <Small>Type to find more words.</Small>}
      {page.error && <div className="mt-2"><ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /></div>}
      {list === null && <Problem error={new Error(UNREADABLE)} />}
    </Writes>
  );
}
