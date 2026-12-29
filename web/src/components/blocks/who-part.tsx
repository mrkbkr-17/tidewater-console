import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { fold, whole, wordsOf } from "@/components/blocks/list-search";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Folded } from "@/components/ui/folded";
import { SubHead } from "@/components/ui/heading";
import { ListPages } from "@/components/ui/list-pages";
import { SearchField } from "@/components/ui/search-field";
import { StatusPill } from "@/components/ui/status-pill";
import { getPage } from "@/lib/page-shape";
import { actionVariant, pageApi, TONE, type Action, type Fact, type PageDoc, type PageWho, type WhoRow } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// Who or what can use a thing (contract section 4, "Who can open it"): counts that filter the list, a search box, filter buttons and pages inside a pop-up
// card, rows that open in place, a check under way, and folded parts. The console knows nothing about buckets or AWS: every
// word but "Showing 1 to 10 of 44", "Previous" and "Next" is the tool's.

const ALL = "all", BOTH = "both", UNSURE = "not_sure";
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** The page's facts that `who` does not say already. A tool sends facts too, for a console that does not draw `who`; one the console
 *  cannot place is drawn, as a line said twice is better than one lost. */
export function factsBeside(doc: PageDoc): Fact[] {
  const who = doc.who, facts = doc.facts || [];
  if (!who) return facts;
  const counts = new Set((who.counts || []).map((c) => c.label));
  return facts.filter((f) => {
    if (f.group === who.folded?.title && who.folded) return false;
    if (!f.group) return f.label !== who.how?.title;
    if (counts.has(f.group)) return false;   // the rows, under "Can open it" and "Not sure"
    if (f.group !== who.title) return true;
    return who.counts ? !counts.has(f.label) && f.label !== who.notice?.title : !who.rows.length;
  });
}

/** The actions that stand inside a row, so not again at the card's foot. */
export function actionsBeside(doc: PageDoc): Action[] {
  const inside = new Set((doc.who?.rows || []).flatMap((r) => (r.remove || []).map((x) => x.action)));
  return (doc.actions || []).filter((a) => !inside.has(a.key));
}

function Row({ r, open, toggle, actions, held, act }: {
  r: WhoRow; open: boolean; toggle: () => void; actions: Map<string, Action>; held: boolean; act: (a: Action) => void;
}) {
  const id = useId();
  return (
    <li className={cn(open && "bg-panel-2/50")}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={toggle}
        className="touch-44 flex w-full min-w-0 items-center gap-2.5 px-3 py-2.5 text-start hover:bg-panel-2/70">
        <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="min-w-0 flex-[1_1_180px] [overflow-wrap:anywhere]">
            <span className="font-medium">{r.name}</span>{r.kind_label && <span className="text-[13px] text-muted"> {r.kind_label}</span>}
          </span>
          {(r.level || r.partial) && (
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              {r.level && <StatusPill tone={TONE[r.tone]}>{r.level}</StatusPill>}
              {r.partial && <span className="text-caption text-muted">{r.partial}</span>}
            </span>
          )}
          {r.reason && <span className="min-w-0 text-caption text-muted sm:w-[150px]">{r.reason}</span>}
        </span>
        <ChevronRight className={cn("size-4 shrink-0 text-muted transition-transform", open ? "rotate-90" : "rtl:rotate-180")} aria-hidden />
      </button>
      <div id={id} hidden={!open} className="px-3 pb-3.5">
        {open && (
          <div className="flex min-w-0 flex-col items-start gap-2">
            {(r.lines || []).map((l, n) => <p key={n} className="max-w-full break-words">{l.head && <b className="font-semibold">{l.head}</b>} {l.text}</p>)}
            {r.small && <p className="max-w-full font-mono text-[11.5px] text-muted [overflow-wrap:anywhere]">{r.small}</p>}
            {(r.remove || []).map((x) => {
              const a = actions.get(x.action);
              return a && <Button key={x.action} variant={actionVariant(a, "default")} disabled={held} aria-busy={held || undefined} onClick={() => act(a)}>{x.label}</Button>;
            })}
          </div>
        )}
      </div>
    </li>
  );
}

/** Apart from RoundFilter (ui/round-filter.tsx): these are higher, and a picked one keeps the colour of its words. */
const chipLook = (on: boolean) => cn("touch-44 h-[34px] rounded-full border px-3 text-[13px] font-medium",
  on ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/50");

/** The whole part. `source` is the card's own address, where the answer of "Check again" goes; `held` switches the buttons off while a change
 *  is under way; `facts` draws the folded facts as the card around it does. */
export function WhoPart({ doc, who, plugin, source, held, act, facts }: {
  doc: PageDoc; who: PageWho; plugin: string; source?: string; held: boolean; act: (a: Action) => void;
  facts: (list: Fact[]) => ReactNode;
}) {
  const counts = who.counts || [], find = who.find;
  const [count, setCount] = useState<string | null>(null);   // null: the first one, which holds every row
  const [kind, setKind] = useState(ALL);
  const [why, setWhy] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const searchId = useId();
  const from = (fn: () => void) => () => { fn(); setAt(0); setOpen(null); };
  const everyone = from(() => { setCount(null); setKind(ALL); setWhy(null); setQ(""); });

  // Two rows may carry one key (one person given access twice): both are drawn, so a row goes by its key and which one it is.
  const rows = useMemo(() => {
    const seen = new Map<string, number>();
    return who.rows.map((r) => {
      const n = seen.get(r.key) || 0;
      seen.set(r.key, n + 1);
      return { id: `${r.key} ${n}`, r, hay: fold(r.name) };
    });
  }, [who.rows]);
  // Picks hold only while what they were made with is on the card: a list being checked again has no counts and no search.
  const by = counts.some((c) => c.key === count) ? count : null;
  const words = find ? wordsOf(q) : [];
  const found = rows.filter(({ r, hay }) => (by === null || (r.in || []).includes(by))
    && (!find || kind === ALL || r.kind === kind) && (!find || !why || r.why === why || r.why === BOTH) && words.every((w) => hay.includes(w)));
  const size = who.page_size && who.page_size >= 1 ? Math.floor(who.page_size) : 10;
  const last = Math.max(0, Math.ceil(found.length / size) - 1), page = Math.min(at, last);
  const unsure = found.filter(({ r }) => r.status === UNSURE).length;
  const label = (key: string) => counts.find((c) => c.key === key)?.label;
  const split = unsure > 0 && unsure < found.length && label(UNSURE) && counts[0]
    ? `: ${unsure} ${lower(label(UNSURE)!)}, ${found.length - unsure} ${lower(counts[0].label)}` : "";

  // Check again reads the tool's own address for it and puts the answer in this card's place, so no second card opens.
  const qc = useQueryClient();
  const againUrl = who.check_again && pageApi(plugin, who.check_again.open);
  const again = useMutation({ mutationFn: () => getPage(againUrl!),
    onSuccess: (d) => { setOpen(null); qc.setQueryData(["plugins", plugin, "page", source], d); } });
  const actions = useMemo(() => new Map((doc.actions || []).map((a) => [a.key, a])), [doc.actions]);
  // The words under a notice may be sent only as a fact beside it.
  const notice = who.notice, told = notice?.lines?.length ? notice.lines
    : (doc.facts || []).filter((f) => f.label === notice?.title && typeof f.value === "string").map((f) => f.value as string);
  const { progress, how, folded } = who;
  const share = progress?.of && progress.done !== undefined ? Math.min(100, Math.max(0, (progress.done / progress.of) * 100)) : null;

  return (
    <section aria-label={who.title} className="flex min-w-0 flex-col gap-3" data-testid="who">
      <div>
        <SubHead className="text-[17px] font-semibold">{who.title}</SubHead>
        {who.line && <p className="mt-0.5 break-words text-muted">{who.line}</p>}
      </div>
      {notice && (
        <div className="flex flex-col gap-2 rounded-tile bg-warn-soft px-4 py-3 ring-1 ring-inset ring-warn/20">
          <p className="font-semibold">{notice.title}</p>
          {told.map((l, n) => <p key={n} className="break-words">{l}</p>)}
        </div>
      )}
      {progress && (
        <div role="status" className="flex flex-col gap-2 rounded-tile border border-line px-4 py-3">
          <div className="flex flex-wrap justify-between gap-2">
            <span className="font-medium">{progress.title}</span>
            {share !== null && <span className="font-mono text-[13px]">{progress.done} of {progress.of}</span>}
          </div>
          {/* Apart from Progress (ui/progress.tsx): hidden from a screen reader, as the box around it says it all, and a third wide when not known. */}
          <div aria-hidden className="h-2 overflow-hidden rounded-full bg-panel-2">
            <div className={cn("h-2 rounded-full bg-accent", share === null && "w-1/3 animate-pulse motion-reduce:animate-none")}
              style={share === null ? undefined : { width: `${share}%` }} />
          </div>
          {progress.line && <p className="text-caption text-muted">{progress.line}</p>}
        </div>
      )}
      {counts.length > 0 && (
        <div role="group" aria-label={who.title} className="flex flex-wrap gap-2">
          {counts.map((c, n) => {
            const on = n === 0 ? by === null || by === c.key : by === c.key;
            return (
              <button key={c.key} type="button" aria-pressed={on} onClick={from(() => setCount(n === 0 ? null : c.key))}
                className={cn("flex-[1_1_110px] rounded-tile border px-3 py-2 text-start", on ? "border-accent bg-accent-soft" : "border-line bg-panel hover:border-accent/50")}>
                <span className={cn("block font-mono text-[21px] leading-tight", c.key === UNSURE && c.value > 0 && "text-warn")}>{c.value}</span>{" "}
                <span className="block text-caption text-muted">{c.label}</span>
              </button>
            );
          })}
        </div>
      )}
      {(who.checked || (againUrl && !progress)) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 text-caption text-muted">{who.checked}</span>
          {againUrl && !progress && (
            <Button disabled={again.isPending} aria-busy={again.isPending || undefined} onClick={() => again.mutate()}>{who.check_again!.label}</Button>
          )}
        </div>
      )}
      {again.error && <Problem error={again.error} />}
      {find && (
        <div className="flex flex-col gap-2">
          <label htmlFor={searchId} className="text-[13px] font-medium">{find.label}</label>
          <SearchField id={searchId} value={q} onChange={(v) => from(() => setQ(whole(v)))()} placeholder={find.placeholder} picture={false} clear ground="soft" className="text-[14px]" />
          <div role="group" aria-label={find.label} className="flex flex-wrap items-center gap-1.5">
            {(find.kinds || []).map((k) => (
              <button key={k.key} type="button" aria-pressed={kind === k.key} onClick={from(() => setKind(k.key))} className={chipLook(kind === k.key)}>{k.label}</button>
            ))}
            {!!find.kinds?.length && !!find.reasons?.length && <span aria-hidden className="mx-1 h-6 w-px bg-line" />}
            {(find.reasons || []).map((w) => (
              <button key={w.key} type="button" aria-pressed={why === w.key} onClick={from(() => setWhy(why === w.key ? null : w.key))} className={chipLook(why === w.key)}>{w.label}</button>
            ))}
          </div>
        </div>
      )}
      {rows.length > 0 && (found.length > 0 ? (
        <ul className="divide-y divide-line overflow-hidden rounded-tile border border-line">
          {found.slice(page * size, page * size + size).map(({ id, r }) => (
            <Row key={id} r={r} open={open === id} toggle={() => setOpen(open === id ? null : id)} actions={actions} held={held} act={act} />
          ))}
        </ul>
      ) : (
        <p className="rounded-tile border border-line px-4 py-5 text-muted" role="status">
          {find?.nobody || "Nothing matches."}{" "}
          <button type="button" onClick={everyone} className="touch-44 text-accent underline">{find?.everyone || "Show all"}</button>
        </p>
      ))}
      {found.length > size && (
        <ListPages words={`Showing ${page * size + 1} to ${Math.min(found.length, (page + 1) * size)} of ${found.length}${split}`} says="status" size="text-caption" buttons="default" className="gap-2"
          previous={page > 0 ? () => { setAt(page - 1); setOpen(null); } : undefined} next={page < last ? () => { setAt(page + 1); setOpen(null); } : undefined} />
      )}
      {who.others && <p className="text-caption text-muted">{who.others}</p>}
      {how && (
        <Folded look="tile" title={how.title}>
          <div className="flex flex-col gap-2 px-4 py-3">
            {!!how.steps?.length && <ol className="list-decimal space-y-1 ps-5">{how.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>}
            {how.cant_see_title && <p className="font-medium">{how.cant_see_title}</p>}
            {!!how.cant_see?.length && <ul className="list-disc space-y-1 ps-5">{how.cant_see.map((s, n) => <li key={n}>{s}</li>)}</ul>}
            {how.end && <p className="text-muted">{how.end}</p>}
          </div>
        </Folded>
      )}
      {!!folded?.facts.length && <Folded look="tile" title={folded.title}>{facts(folded.facts)}</Folded>}
    </section>
  );
}
