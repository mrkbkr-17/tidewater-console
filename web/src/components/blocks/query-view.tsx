import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { save } from "@/lib/save";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Said } from "@/components/ui/said";
import { Sheet } from "@/components/ui/sheet";
import { inputClass } from "@/components/blocks/form-kit";
import { Problem } from "@/components/blocks/page-head";
import { DetailLoader, type Run } from "@/components/blocks/plugin-kit";
import { ReadProblem, TooLong } from "@/components/blocks/tool-read";
import { ApiError } from "@/lib/api";
import { useDraft, useHere } from "@/lib/drafts";
import { fileName } from "@/lib/list-file";
import { useOnce } from "@/lib/once";
import { getPage } from "@/lib/page-shape";
import { actionVariant, pageApi, tabPath, usePlugins, type PageDoc, type PagePager } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { RUNNING_POLL } from "@/lib/running";
import { toolPath } from "@/lib/tool-page";
import { placeOf } from "@/lib/tool-places";
import { cn } from "@/lib/utils";
import { answerCsv, askCheck, CHECK_MS, keepQuery, keptQuery, pressName, queryBox, queryDraft, readRun, startRun, stopRun,
  type QueryCheck, type QueryDoc, type QueryRun, type QueryTables, type WayOn } from "@/lib/query-page";

/** A button that leads on. One whose tool is not plugged in for this person, or whose word this console does not know, is not drawn. */
function Way({ plugin, way }: { plugin: string; way: WayOn }) {
  const me = useMe(), list = usePlugins(me.data).data;
  const other = way.tool ? list?.plugins.find((p) => p.id === way.tool) : undefined;
  const to = way.tool ? (other?.tabs[0] ? tabPath(other.id, other.tabs[0].key) : "") : way.tab ? tabPath(plugin, way.tab)
    : way.goes === "level" ? toolPath(plugin) : way.goes ? placeOf(way.goes, plugin, !!me.data?.sample) : "";
  return to ? <Button asChild><Link to={to}>{way.label}</Link></Button> : null;
}

function Pages({ pager, go, what }: { pager?: PagePager; go: (page: number) => void; what: string }) {
  if (!pager || pager.pages < 2) return null;
  return (
    <nav aria-label={`Pages of ${what}`} className="mt-3 flex flex-wrap items-center gap-2 text-caption text-muted">
      <Button size="sm" disabled={!pager.previous} onClick={() => go(pager.page - 1)}>{pager.previous_label}</Button>
      <span>{pager.from !== undefined && pager.to !== undefined && pager.total !== undefined
        ? `${pager.from.toLocaleString("en-US")} to ${pager.to.toLocaleString("en-US")} of ${pager.total.toLocaleString("en-US")}` : `Page ${pager.page} of ${pager.pages}`}</span>
      <Button size="sm" disabled={!pager.next} onClick={() => go(pager.page + 1)}>{pager.next_label}</Button>
    </nav>
  );
}

/** The tables, narrowed by their database and paged by the tool; read by themselves, so the box beside them stays as it is. */
function Tables({ plugin, source, sent, open }: { plugin: string; source: string; sent: QueryTables; open: (row: { title: string; open: string }) => void }) {
  const [asked, setAsked] = useState<{ pick: string; page: number } | null>(null);
  const { filter, pager } = sent;
  const at = useMemo(() => {
    if (!asked) return source;
    const [path, words] = source.split("?"), p = new URLSearchParams(words);
    if (filter) { if (asked.pick) p.set(filter.key, asked.pick); else p.delete(filter.key); }
    if (asked.page > 1) p.set(pager?.ask ?? "page", String(asked.page)); else p.delete(pager?.ask ?? "page");
    return p.size ? `${path}?${p}` : path;
  }, [asked, source, filter, pager?.ask]);
  const url = pageApi(plugin, at);
  const read = useQuery({ queryKey: ["plugins", plugin, "page", at], enabled: !!asked && !!url, retry: false, queryFn: () => getPage(url!), placeholderData: keepPreviousData });
  const shown = (asked && (read.data as unknown as QueryDoc | undefined)?.tables) || sent;
  return (
    <Card data-testid="query-tables">
      <CardTitle className="mb-3">{sent.title}</CardTitle>
      {filter && (
        <select aria-label={filter.label} className={inputClass(false)} value={asked?.pick ?? filter.value} onChange={(e) => setAsked({ pick: e.target.value, page: 1 })}>
          <option value="">{filter.all}</option>
          {filter.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
        </select>
      )}
      {read.error && <div className="mt-3"><ReadProblem error={read.error} again={read.refetch} asking={read.isFetching} /></div>}
      <ul className={cn("mt-2 divide-y divide-line", read.isPlaceholderData && "opacity-50")} aria-busy={read.isFetching || undefined}>
        {shown.rows.map((r) => {
          const words = <><b className="block font-semibold [overflow-wrap:anywhere]">{r.title}</b>{r.line && <span className="text-caption text-muted">{r.line}</span>}</>;
          return (
            <li key={r.key}>{r.open && pageApi(plugin, r.open)
              ? <button type="button" className="touch-44 w-full py-2 text-start hover:text-accent" onClick={() => open({ title: r.title, open: r.open! })}>{words}</button>
              : <div className="py-2">{words}</div>}</li>
          );
        })}
      </ul>
      {!shown.rows.length && shown.empty && <p className="mt-2 text-muted">{shown.empty}</p>}
      <Pages pager={shown.pager} what={sent.title.toLowerCase()} go={(page) => setAsked({ pick: asked?.pick ?? filter?.value ?? "", page })} />
    </Card>
  );
}

/** What the words in the box cost at most, or why they do not run, with Run beside it. */
function Price({ check, may, wait, running, starting, press, narrow }: {
  check?: QueryCheck; /** False on a page that may only look: the price is there, Run stays grey. */ may: boolean; /** No answer for the newest words yet, or none will come. */ wait: string; running: boolean; starting: boolean; press: () => void; narrow: (text: string) => void;
}) {
  const bad = check && (check.state === "over" || check.state === "refused");
  const on = may && !!check && !bad && check.run.on && !running && !starting;
  return (
    <div data-testid="query-price" data-state={check?.state ?? "waiting"} className={cn("mt-3 rounded-tile border p-3",
      bad ? "border-crit/40 bg-crit-soft" : check?.state === "wide" ? "border-warn/40 bg-warn-soft" : "border-line bg-panel-2")}>
      <div className="flex flex-wrap items-center gap-3">
        <div role="status" className="min-w-0 flex-[1_1_200px]">
          {!check ? <p className="text-muted">{wait}</p> : check.value !== undefined ? <>
            <span className="text-caption text-muted">{check.title}</span>
            <b className={cn("block font-serif text-title font-normal", check.state === "over" && "text-crit")}>{check.value}</b>
          </> : <b className="font-semibold [overflow-wrap:anywhere]">{check.title}</b>}
          {check?.line && <p className="text-caption text-muted">{check.line}</p>}
        </div>
        {/* Grey, but still where the keyboard is: a button switched off while it is pressed would lose it. */}
        <Button variant="primary" aria-disabled={!on || undefined} aria-busy={running || starting || undefined} className={cn("max-sm:w-full", !on && "cursor-default border border-line-2 shadow-none")}
          onClick={() => on && press()}>{running || starting ? "Running" : check?.run.label ?? "Run"}</Button>
      </div>
      {check?.more && (
        <p className="mt-3 border-t border-line pt-2">{check.more.line}{" "}
          <button type="button" className="touch-44 text-accent underline" onClick={() => narrow(check.more!.text)}>{check.more.label}</button>
        </p>
      )}
    </div>
  );
}

interface Shown { data?: QueryRun & { tooLong?: boolean }; error: Error | null; fetching: boolean; old: boolean; again: () => unknown; page: (n: number) => void; stop: () => void; stopping: boolean; wrong: unknown }

/** The query that was started: that it runs, with Stop; then its answer, or why there is none. */
function Outcome({ plugin, id, run, press }: { plugin: string; id: string; press: Run; run: Shown }) {
  const [making, setMaking] = useState(false);
  const [wrong, setWrong] = useState<unknown>(null);
  const once = useOnce();
  const doc = run.data;
  const csv = () => once(async () => {
    setMaking(true); setWrong(null);
    try { save.csv(await answerCsv(plugin, id), fileName({ source: "", name: `${plugin}-answer` })); } catch (e) { setWrong(e); } finally { setMaking(false); }
  });
  return (
    <Card data-testid="query-outcome" data-state={doc?.state} className={cn("min-w-0", doc?.state === "failed" && "border-crit/40")}>
      {!!run.error && <ReadProblem error={run.error} again={run.again} asking={run.fetching} />}
      {doc && <>
        <div role="status">
          <h2 className="font-semibold">{doc.title}</h2>
          {doc.state !== "running" && doc.line && <p className="text-caption text-muted"><Said text={doc.line} /></p>}
        </div>
        {doc.state === "running" && <>
          <div className="my-3 h-[7px] overflow-hidden rounded-full bg-panel-2" aria-hidden><div className="h-full w-full bg-accent motion-safe:animate-pulse" /></div>
          <div className="flex flex-wrap items-center gap-3">
            <Button disabled={run.stopping} onClick={run.stop}>Stop</Button>
            {doc.line && <span className="text-caption text-muted">{doc.line}</span>}
          </div>
        </>}
        <TooLong doc={doc} />
        {doc.state === "done" && doc.columns.length > 0 && (
          // A wide answer scrolls in here, with the arrow keys too, never the page.
          <div role="region" aria-label={doc.title} tabIndex={0} className={cn("mt-3 overflow-x-auto outline-none focus-visible:ring-1 focus-visible:ring-accent", run.old && "opacity-50")}>
            <table className="w-full border-collapse text-[13px]">
              <thead><tr>{doc.columns.map((c, n) => <th key={n} scope="col" className="whitespace-nowrap py-1.5 pe-4 text-start font-medium text-muted">{c}</th>)}</tr></thead>
              <tbody>{doc.rows.map((r, n) => (
                <tr key={n} className="border-t border-line">{doc.columns.map((_, k) => {
                  const v = r[k] ?? null;
                  return <td key={k} className={cn("py-1.5 pe-4 align-top font-mono", v && v.length > 60 ? "min-w-[40ch] max-w-[60ch] whitespace-pre-wrap [overflow-wrap:anywhere]" : "whitespace-pre")}>{v ?? <span className="text-muted">—</span>}</td>;
                })}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <Pages pager={doc.pager} what="the answer" go={run.page} />
        {!!doc.buttons?.length && (
          <div className="mt-3 flex flex-wrap gap-2">{doc.buttons.map((b) => (
            <Button key={b.key} variant={actionVariant(b, "default")} disabled={b.csv && making} aria-busy={(b.csv && making) || undefined} onClick={() => (b.csv ? csv() : press(b))}>{b.label}</Button>
          ))}</div>
        )}
        {doc.foot && <p className="mt-3 text-caption text-muted">{doc.foot}</p>}
      </>}
      {!!(run.wrong || wrong) && <div className="mt-3"><Problem error={run.wrong || wrong} /></div>}
    </Card>
  );
}

/** The page kind "query" (contract section 4, "Query"): tables, a box for the words, what they cost at most, the answer, saved queries. */
export function QueryView({ doc: page, plugin, tab, source, run: press }: { doc: PageDoc; plugin: string; tab: string; source: string; run: Run }) {
  const doc = page as unknown as QueryDoc;
  const begin = doc.text ?? "";
  const [text, setText] = useState(() => keptQuery(plugin, tab)?.text ?? begin);
  const [id, setId] = useState(() => keptQuery(plugin, tab)?.run);
  const [checked, setChecked] = useState<{ text: string; answer?: QueryCheck; error?: unknown } | null>(null);
  const [again, setAgain] = useState(0);
  const [starting, setStarting] = useState(false);
  const [refused, setRefused] = useState<unknown>(null);
  const [at, setAt] = useState(1);
  const [stop, setStop] = useState<{ going: boolean; wrong?: unknown }>({ going: false });
  const [open, setOpen] = useState<{ title: string; open: string } | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const named = useRef<{ text: string; once: string } | null>(null);
  const qc = useQueryClient(), here = useHere(), once = useOnce();
  const kept = useMemo(() => ({ text, run: id }), [text, id]);
  useDraft(queryDraft(plugin, tab), kept, text !== begin || !!id);

  const put = useCallback((words: string) => {
    setText(words);
    setRefused(null);
    setOpen(null);
    // After a card has closed and given the keyboard back.
    setTimeout(() => { box.current?.focus(); box.current?.scrollIntoView?.({ block: "nearest" }); }, 0);
  }, []);
  useEffect(() => queryBox(plugin, tab, put), [plugin, tab, put]);

  const long = doc.max_length !== undefined && text.length > doc.max_length;
  const asks = !doc.empty && !long;
  useEffect(() => {
    if (!asks) return;
    let newest = true;   // an answer for older words is dropped
    const t = setTimeout(() => {
      askCheck(plugin, text).then((answer) => newest && setChecked({ text, answer }), (error) => newest && setChecked({ text, error }));
    }, CHECK_MS);
    return () => { newest = false; clearTimeout(t); };
  }, [plugin, text, asks, again]);
  const now = asks && checked?.text === text ? checked : null;

  const runKey = (page: number) => ["query-run", plugin, id, page];
  const run = useQuery({ queryKey: runKey(at), enabled: !!id, retry: false, queryFn: ({ signal }) => readRun(plugin, id!, at, signal),
    placeholderData: (before, was) => (was?.queryKey[2] === id ? before : undefined),
    refetchInterval: (q) => (q.state.data?.state === "running" ? RUNNING_POLL : false),
    // An answer that is there does not change; only one that still runs is read again.
    staleTime: (q) => (q.state.data && q.state.data.state !== "running" ? Infinity : 0) });
  const running = !!id && (run.data ? run.data.state === "running" : !run.error);

  const start = () => once(async () => {
    const mark = now!.answer!.mark;
    if (named.current?.text !== text) named.current = { text, once: pressName() };
    setStarting(true); setRefused(null);
    try {
      const made = await startRun(plugin, { text, mark, once: named.current.once });
      named.current = null;
      // Left meanwhile: it runs all the same, and is there on coming back.
      if (!here.current) { keepQuery(plugin, tab, { ...(keptQuery(plugin, tab) ?? { text }), run: made }); return; }
      setAt(1); setStop({ going: false }); setId(made);
    } catch (e) {
      setRefused(e);
      if (e instanceof ApiError && e.status === 409) { setChecked(null); setAgain((n) => n + 1); }   // the price moved: the new one is shown
    } finally { setStarting(false); }
  }, "run");
  const halt = () => once(async () => {
    setStop({ going: true });
    try {
      const after = await stopRun(plugin, id!);
      await qc.cancelQueries({ queryKey: runKey(at) });
      qc.setQueryData(runKey(at), after);
      setStop({ going: false });
      box.current?.focus({ preventScroll: true });   // Stop is gone
    } catch (e) { setStop({ going: false, wrong: e }); }
  }, "stop");

  const note = doc.note && (
    <Card className={cn(doc.note.tone === "broken" ? "border-crit/40 bg-crit-soft" : doc.note.tone === "attention" && "border-warn/40 bg-warn-soft")}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_240px]"><b className="font-semibold">{doc.note.title}</b>{doc.note.line && <p className="text-muted">{doc.note.line}</p>}</div>
        {doc.note.button && <Way plugin={plugin} way={doc.note.button} />}
      </div>
    </Card>
  );
  if (doc.empty) return (
    <div className="flex flex-col gap-4" data-testid="query">
      {note}
      <Card className="py-10 text-center">
        <h2 className="text-[16px] font-semibold">{doc.empty.title}</h2>
        {doc.empty.line && <p className="mx-auto mt-1 max-w-[52ch] text-muted">{doc.empty.line}</p>}
        {doc.empty.button && <div className="mt-4"><Way plugin={plugin} way={doc.empty.button} /></div>}
      </Card>
    </div>
  );
  return (
    <div className="flex flex-col gap-4" data-testid="query">
      {note}
      <div className={cn("grid grid-cols-[minmax(0,1fr)] items-start gap-4", doc.tables && "lg:grid-cols-[250px_minmax(0,1fr)]")}>
        {doc.tables && <Tables plugin={plugin} source={source} sent={doc.tables} open={setOpen} />}
        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <label className="card-label mb-2 block" htmlFor="query-text">{doc.label ?? "Your question"}</label>
            <textarea id="query-text" ref={box} value={text} onChange={(e) => { setText(e.target.value); setRefused(null); }} rows={8} spellCheck={false} autoCapitalize="off" autoCorrect="off"
              className={cn(inputClass(long), "h-auto min-h-[150px] resize-y py-2 font-mono text-[13px] [@media(pointer:coarse)]:text-[16px]")} />
            {now?.error ? <div className="mt-3"><ReadProblem error={now.error} again={() => { setChecked(null); setAgain((n) => n + 1); }} asking={false} /></div>
              : <Price check={now?.answer} may={doc.can !== false} running={running} starting={starting} press={start} narrow={put}
                  wait={long ? `This is too long: at most ${doc.max_length!.toLocaleString("en-US")} characters fit here.` : "Working out what it costs…"} />}
            {!!refused && <div className="mt-3"><Problem error={refused} tone={refused instanceof ApiError && refused.status >= 400 && refused.status < 500 ? "warn" : "crit"} /></div>}
          </Card>
          {id && (run.data || run.error) && <Outcome key={id} plugin={plugin} id={id} press={press}
            run={{ data: run.data, error: run.error, fetching: run.isFetching, old: run.isPlaceholderData, again: run.refetch, page: setAt, stop: halt, stopping: stop.going, wrong: stop.wrong }} />}
          {!!doc.saved?.rows.length && (
            <Card data-testid="query-saved">
              <CardTitle className="mb-1">{doc.saved.title}</CardTitle>
              <ul className="divide-y divide-line">{doc.saved.rows.map((r) => (
                <li key={r.key} className="flex items-center gap-3 py-2">
                  <div className="min-w-0 flex-1"><b className="font-semibold [overflow-wrap:anywhere]">{r.title}</b>{r.line && <p className="text-caption text-muted">{r.line}</p>}</div>
                  {r.button && <Button size="sm" aria-label={`${r.button.label}: ${r.title}`} onClick={() => put(r.button!.text)}>{r.button.label}</Button>}
                </li>
              ))}</ul>
            </Card>
          )}
        </div>
      </div>
      <Sheet wide open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title={open?.title || ""}>
        {open && <DetailLoader plugin={plugin} source={open.open} run={(a, f) => { setOpen(null); press(a, f); }} back={() => setOpen(null)} to="the page" />}
      </Sheet>
    </div>
  );
}
