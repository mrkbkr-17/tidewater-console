import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { box, Card as Writes, picked, option, Small, tick, Trouble, useSave, useSaving, Wrong } from "@/components/blocks/catalog-cards";
import { isOlder, link, PagesFoot, TopTabs, useOpen } from "@/components/blocks/catalog-parts";
import { Blank, Tag } from "@/components/blocks/costs-view";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchField } from "@/components/ui/search-field";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { kindWord, listSource, onDay, readList } from "@/lib/catalog";
import { goesWith, nameOf, readWord, readWords, wordSource, wordsSource, type GoesWith, type Word } from "@/lib/catalog-words";
import { ownSentence } from "@/lib/own-words";
import { UNREADABLE } from "@/lib/page-shape";
import { type PluginInfo } from "@/lib/plugins";
import { useTyped, useTypedSearch } from "@/lib/typed-search";
import { useFresh, useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// The Catalog's tab Words: what the business words mean, and which tables go with them. The Catalog tool
// keeps, searches and pages them; nothing here changes anything in AWS. Every word is text from outside, drawn as text.

type Pop = { card: "word"; number: number } | { card: "edit"; word: Word | null };
/** In the address beside the list's own search, so each tab comes back as it was. */
const Q = "words", PAGE = "words-page";

/** The tab Words: a list of business words with a search and pages, and for an editor the ways to add and change them. */
export function Words({ info }: { info: PluginInfo }) {
  const [params, setParams] = useSearchParams(), n = Number(params.get(PAGE));
  const q = (params.get(Q) || "").slice(0, 200), at = Number.isInteger(n) && n > 1 ? n : 1;
  const page = useScreen(info.id, wordsSource(q, at), { keep: true }), list = page.data && readWords(page.data.answer), data = list?.data;
  const [pop, setPop] = useState<Pop | null>(null), close = () => setPop(null);
  const ask = (words: string, to = 1) => setParams((old) => {
    const p = new URLSearchParams(old);
    if (words) p.set(Q, words); else p.delete(Q);
    if (to > 1) p.set(PAGE, String(to)); else p.delete(PAGE);
    return p;
  }, { replace: true });
  const [typed, setTyped, empty] = useTypedSearch(q, (words) => ask(words));
  const clear = () => { empty(); ask(""); };
  const go = (to: number) => { ask(q, to); window.scrollTo?.({ top: 0, behavior: "instant" }); };
  // A Catalog from before the word list has no such page. Only an old link leads here then, so it is no failure.
  const older = isOlder(page.error);
  const may = list?.may_edit === true, add = () => setPop({ card: "edit", word: null });
  return (
    <>
      <TopTabs plugin={info.id} on="words" />
      <PageHead title="Words" pills={false} beside sub="What your business words mean, and where the data is." extra={list?.example && <Tag dashed>Example data</Tag>}
        actions={may && data!.total > 0 ? <Button variant="primary" onClick={add}>Add a word</Button> : undefined} />
      {older ? <Blank title="No word list yet"><p>It comes with a newer version of Catalog.</p></Blank>
        : page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {list === null && <Problem error={new Error(UNREADABLE)} />}
      {!page.data && !page.error && <Waiting what="the words" tool={info.name} />}
      {data && !data.total && (
        <Blank title="No words yet" buttons={may && <Button variant="primary" onClick={add}>Add the first word</Button>}>
          <p>{may ? "Start with a word people ask about often, such as “order” or “active customer”." : "No one has added a word yet."}</p>
        </Blank>
      )}
      {data && data.total > 0 && (
        <>
          <SearchField value={typed} onChange={setTyped} placeholder="Search words and what they mean" label="Search the words" />
          {!data.rows.length ? <Blank title="Nothing found" buttons={<Button onClick={clear}>Clear the search</Button>}><p>No word has this in it. Try a shorter one.</p></Blank> : (
            <>
              <Card className="py-1 sm:py-1">
                <ul aria-label="Words">
                  {data.rows.map((w) => (
                    <li key={w.number} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-t border-line py-3 first:border-t-0">
                      <span className="min-w-0 flex-[1_1_260px] [overflow-wrap:anywhere]">
                        <button type="button" className="touch-44 text-start font-semibold hover:text-accent hover:underline" onClick={() => setPop({ card: "word", number: w.number })}>{w.word}</button>
                        <span className="mt-[3px] block max-w-[70ch] text-muted">{w.meaning}</span>
                      </span>
                      <span className="text-caption text-muted">{goesWith(w.tables, w.columns)}</span>
                    </li>
                  ))}
                </ul>
              </Card>
              <PagesFoot data={data} go={go} />
            </>
          )}
        </>
      )}
      {pop?.card === "word" && <WordCard plugin={info.id} number={pop.number} close={close} />}
      {pop?.card === "edit" && <EditCard plugin={info.id} word={pop.word} close={close} />}
    </>
  );
}

/** One word: what it means, and what goes with it. An editor goes on from here to change it. */
export function WordCard({ plugin, number, close }: { plugin: string; number: number; close: () => void }) {
  const page = useScreen(plugin, wordSource(number)), one = page.data && readWord(page.data.answer), to = useOpen();
  const [edit, setEdit] = useState(false), w = one?.data;
  if (edit && w) return <EditCard plugin={plugin} word={w} close={close} />;
  const by = w?.by && `Written by ${w.by}${onDay(w.at, one!.now) ? `, ${onDay(w.at, one!.now)}` : ""}.`;
  const line = (key: string, t: GoesWith, here: boolean, column?: string) => (
    <li key={key} className="border-t border-line py-2 first:border-t-0 [overflow-wrap:anywhere]">
      {t.here ? <Link to={to(t.id)} onClick={close} className={link}><bdi>{nameOf(t)}</bdi></Link> : <bdi className="font-mono text-[12.5px]">{nameOf(t)}</bdi>}
      {column && <>, column <bdi className="font-mono text-[12.5px]">{column}</bdi></>}
      {!here && <span className="block text-caption text-muted">Not in the catalog now. The link is kept for 90 days, in case it comes back.</span>}
    </li>
  );
  return (
    <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={w?.word ?? "One word"} footer={(
      <ButtonRow end><Button onClick={close}>Close</Button>{one?.may_edit && <Button variant="primary" onClick={() => setEdit(true)}>Change it</Button>}</ButtonRow>
    )}>
      <div>
        {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
        {one === null && <Problem error={new Error(UNREADABLE)} />}
        {!page.data && !page.error && <Waiting what="this word" tool="Catalog" />}
        {w && (
          <>
            <p className="text-[15px] leading-normal [overflow-wrap:anywhere]">{w.meaning}</p>
            {by && <p className="mt-2 text-caption text-muted">{by}</p>}
            <h3 className="card-label mb-1 mt-[18px]">Tables that go with it</h3>
            {w.tables.length ? <ul>{w.tables.map((t) => line(t.id, t, t.here))}</ul> : <p className="text-muted">None yet.</p>}
            {w.columns.length > 0 && <><h3 className="card-label mb-1 mt-[18px]">Columns that go with it</h3><ul>{w.columns.map((c, i) => line(String(i), c.table, c.here, c.column))}</ul></>}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** At most this many tables to pick from; typing finds the others. */
const PICKS = 5;
/** A new word (null), or one that is changed or taken away. */
function EditCard({ plugin, word, close }: { plugin: string; word: Word | null; close: () => void }) {
  /** What the next press is about: the word as it was opened, or as somebody else left it meanwhile. */
  const [was, setWas] = useState(word), [newer, setNewer] = useState(false);
  const [name, setName] = useState(word?.word ?? ""), [meaning, setMeaning] = useState(word?.meaning ?? ""), [tables, setTables] = useState<GoesWith[]>(word?.tables ?? []);
  const [empty, setEmpty] = useState<{ word?: string; meaning?: string }>({}), [away, setAway] = useState(false);
  const { run, going, failed, fields, clear } = useSaving(), save = useSave(plugin), toast = useToast(), fresh = useFresh(plugin);
  const wrong = { word: empty.word ?? fields.word, meaning: empty.meaning ?? fields.meaning };
  const send = (body: Record<string, unknown>) => run(async () => {
    const done = await save({ action: "word", number: was?.number ?? null, version: was?.version ?? 0, ...body });
    close();
    toast(ownSentence(done.message) || "Saved.", "ok");
  }, async () => {
    const there = was && readWord(await fresh(wordSource(was.number)))?.data;
    if (there) { setWas(there); setNewer(true); }
  });
  const go = () => {
    const miss = { word: name.trim() ? undefined : "Type a word first.", meaning: meaning.trim() ? undefined : "Write what the word means." };
    setEmpty(miss);
    if (miss.word || miss.meaning) { clear(); return document.getElementById(miss.word ? "catalog-word" : "catalog-meaning")?.focus(); }
    // Columns are not picked here. Left out, the tool keeps those that are there.
    send({ word: name.trim(), meaning: meaning.trim(), tables: tables.map((t) => t.id) });
  };
  const there = newer && was ? `${was.word}. ${was.meaning} (${goesWith(was.tables.length, was.columns.length)})` : null;
  if (away && was) {
    return (
      <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={`Take “${was.word}” away?`} footer={(
        <ButtonRow end phone="card"><Button onClick={close}>Cancel</Button>
          <Button variant="danger" disabled={going} aria-busy={going || undefined} onClick={() => send({ word: null })}>Take the word away</Button></ButtonRow>
      )}>
        <div>
          <Trouble failed={failed} own={[]} now={there} />
          <p>The word, its meaning and its links go away for everyone. The tables stay as they are.</p>
          <Small>This cannot be undone.</Small>
        </div>
      </Sheet>
    );
  }
  return (
    <Writes title={word ? `Change ${word.word}` : "Add a word"} close={close} go={{ words: "Save the word", press: go }} going={going}
      left={word && <Button disabled={going} onClick={() => { clear(); setAway(true); }}>Take the word away</Button>}>
      <Trouble failed={failed} own={["word", "meaning"]} now={there} />
      <label htmlFor="catalog-word" className="mb-1.5 block font-medium">Word</label>
      <input id="catalog-word" value={name} maxLength={80} placeholder="Such as: active customer" autoComplete="off" onChange={(e) => { setName(e.target.value); setEmpty((x) => ({ ...x, word: undefined })); }}
        aria-invalid={!!wrong.word || undefined} aria-describedby={wrong.word ? "catalog-word-wrong" : undefined} className={cn(box, wrong.word ? "border-crit" : "border-line")} />
      <Wrong id="catalog-word-wrong">{wrong.word}</Wrong>
      <label htmlFor="catalog-meaning" className="mb-1.5 mt-3.5 block font-medium">What does it mean?</label>
      <textarea id="catalog-meaning" value={meaning} maxLength={500} onChange={(e) => { setMeaning(e.target.value); setEmpty((x) => ({ ...x, meaning: undefined })); }}
        aria-invalid={!!wrong.meaning || undefined} aria-describedby={wrong.meaning ? "catalog-meaning-wrong" : undefined} className={cn(box, "min-h-[90px] resize-y", wrong.meaning ? "border-crit" : "border-line")} />
      <Wrong id="catalog-meaning-wrong">{wrong.meaning}</Wrong>
      <Tables plugin={plugin} value={tables} set={setTables} />
      {!!was?.columns.length && <Small>{was.columns.length === 1 ? "The column that goes with it stays." : `The ${was.columns.length} columns that go with it stay.`}</Small>}
      <Small>It is saved in Tidewater. Nothing changes in AWS.</Small>
    </Writes>
  );
}

/** The tables and buckets that go with a word, looked for as the person types: a catalog can hold thousands. One that was picked stays in sight. */
function Tables({ plugin, value, set }: { plugin: string; value: GoesWith[]; set: (v: GoesWith[]) => void }) {
  const [typed, setTyped, q] = useTyped(""), [seen, setSeen] = useState(value);
  const page = useScreen(plugin, listSource({ q, show: "all", owner: "", sort: "use", page: 1 }), { keep: true });
  const rows = (page.data && readList(page.data.answer)?.data.rows) || [], others = rows.filter((r) => !seen.some((s) => s.id === r.id)).slice(0, PICKS);
  const pick = (t: GoesWith, yes: boolean) => {
    set(yes ? [...value, t] : value.filter((v) => v.id !== t.id));
    if (!seen.some((s) => s.id === t.id)) setSeen([...seen, t]);
  };
  const choice = (t: GoesWith, sub?: string) => {
    const on = value.some((v) => v.id === t.id);
    return (
      <label key={t.id} className={cn(option, picked(on))}>
        <input type="checkbox" className={tick} checked={on} onChange={(e) => pick(t, e.target.checked)} />
        <span className="min-w-0 [overflow-wrap:anywhere]"><bdi className="font-medium">{nameOf(t)}</bdi>{sub && <span className="block text-[12.5px] text-muted">{sub}</span>}</span>
      </label>
    );
  };
  return (
    <fieldset className="mt-3.5 min-w-0">
      <legend className="mb-1.5 font-medium">Tables that go with it</legend>
      <input type="search" value={typed} maxLength={200} onChange={(e) => setTyped(e.target.value)} placeholder="Search tables and buckets" aria-label="Search tables and buckets" className={cn(box, "border-line")} />
      <div className="mt-2 flex flex-col gap-2">
        {seen.map((t) => choice(t, t.here ? undefined : "Not in the catalog now. Its link is kept."))}
        {others.map((r) => choice({ id: r.id, name: r.name, here: true }, `${kindWord(r)}${r.place ? ` in ${r.place}` : ""}`))}
        {q && page.data && !page.isPlaceholderData && !rows.length && <p className="text-muted">Nothing fits this search.</p>}
      </div>
      {page.error && <div className="mt-2"><ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /></div>}
    </fieldset>
  );
}
