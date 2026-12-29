import * as Dialog from "@radix-ui/react-dialog";
import { ExternalLink } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { usePluginActions } from "@/components/blocks/plugin-kit";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { inputClass } from "@/components/blocks/form-kit";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { BY_HAND } from "@/components/ui/copy-box";
import { FoldedText } from "@/components/ui/folded";
import { OutLink } from "@/components/ui/out-link";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { copyText } from "@/lib/copy";
import { useOnce } from "@/lib/once";
import type { PluginInfo } from "@/lib/plugins";
import { cn } from "@/lib/utils";
import { leadsTo, useOneQuery, type Hour, type Legend, type Message, type SlowButton, type SlowNote, type SlowRow } from "@/lib/why-slow";
import { SaidBox } from "@/components/blocks/said-box";

// The parts of "Why is it slow today?" and its list, for any tool that answers GET /v1/slow.

/** The few words that are the console's own; all others come from the tool. */
export const W = {
  who: "Who and when", why: "Why it took long", took: "Took", suggested: "Suggested", looking: "Looking…", back: "Back", close: "Close", what: "Why is it slow", list: "The queries", one: "this query",
  gone: (n: string) => `${n} does not have this screen yet. A newer version of it may.`,
  bars: (h: Hour, l: Legend) => `${h.hour}: ${amount(h.run + h.wait)} seconds. ${l.wait} ${amount(h.wait)}, ${l.run.toLowerCase()} ${amount(h.run)}`,
} as const;
const amount = (n: number) => (Math.round(n * 10) / 10).toLocaleString("en-US");

/** Runs a tool's plans and forms. */
type Actions = ReturnType<typeof usePluginActions>;
/** What the buttons on these pages can do. again: look anew. one: open one query. write: open a message to copy. */
export interface Ways { info: PluginInfo; tab: string; keep: URLSearchParams; actions: Actions; again: () => void; looking: boolean; one: (id: string) => void; write: (m: Message) => void }

/** A button of the tool, or nothing when it leads nowhere this console knows. of: what it is about, for a list with the same button on each row. */
export function press(b: SlowButton, w: Ways, of?: string): ReactNode {
  const look = { variant: b.primary ? "primary" as const : "default" as const, "aria-label": of ? `${b.label}: ${of}` : undefined };
  if (b.disabled) return <Button key={b.label} {...look} disabled>{b.label}</Button>;
  if (b.plan) return <Button key={b.label} {...look} onClick={() => w.actions.run({ key: "slow", label: b.label, plan: b.plan! })}>{b.label}</Button>;
  if (b.form) return <Button key={b.label} {...look} onClick={() => w.actions.run({ key: "slow", label: b.label, form: b.form })}>{b.label}</Button>;
  if (b.url) return <Button key={b.label} {...look} asChild><OutLink href={b.url}>{b.label}<ExternalLink aria-hidden /></OutLink></Button>;
  if (b.card) return <Button key={b.label} {...look} onClick={() => w.write(b.card!)}>{b.label}</Button>;
  const to = leadsTo(b.opens, w.info, w.tab, w.keep);
  if (!to) return null;
  if ("one" in to) return <Button key={b.label} {...look} onClick={() => w.one(to.one)}>{b.label}</Button>;
  if ("again" in to) return <Button key={b.label} {...look} disabled={w.looking} onClick={w.again}>{w.looking ? W.looking : b.label}</Button>;
  return <Button key={b.label} {...look} asChild><Link to={to.to}>{b.label}</Link></Button>;
}
/** The tool's buttons in a row; nothing when none leads anywhere. */
export function Pressed({ buttons, ways }: { buttons: SlowButton[]; ways: Ways }) {
  const all = buttons.map((b) => press(b, ways)).filter(Boolean);
  return all.length ? <div className="flex flex-wrap items-center gap-2">{all}</div> : null;
}

/** Why there is no answer. A note with no title is one plain line. */
export const Note = ({ note, ways }: { note: SlowNote; ways: Ways }) => (note.title
  ? <SaidBox note={note} tone={note.tone}><Pressed buttons={note.buttons} ways={ways} /></SaidBox>
  : <div className="rounded-card border border-line bg-panel px-[18px] py-3.5 text-muted">{note.line}</div>);

const share = (part: number, of: number) => `${of > 0 ? (part / of) * 100 : 0}%`;

/** The queries, a row each: who, why it took long, and how long it waited and ran. */
export function Rows({ rows, label, ways }: { rows: SlowRow[]; label: string; ways: Ways }) {
  const grid = "lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_118px] lg:items-center lg:gap-3.5";
  return (
    <>
      <div aria-hidden className={cn("hidden py-2 text-[13px] font-medium text-muted", grid)}><span>{W.who}</span><span>{W.why}</span><span>{W.took}</span><span /></div>
      <ul aria-label={label} className="max-lg:mt-2 [&>li]:border-t [&>li]:border-line">
        {rows.map((r) => (
          <li key={r.id} className={cn("flex items-start justify-between gap-3 py-3 [overflow-wrap:anywhere]", grid)}>
            <div className="flex min-w-0 flex-col gap-1 lg:contents">
              <div className="min-w-0"><b className="block font-semibold">{r.who}</b><span className="block text-[13px] text-muted">{r.when}</span></div>
              <div className="min-w-0">{r.why}</div>
              <div className="min-w-0">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="font-semibold">{r.took}</b>{r.pill && <StatusPill tone={r.pill.tone}>{r.pill.text}</StatusPill>}</span>
                {r.wait + r.run > 0 && (
                  <div role="img" aria-label={r.said} title={r.said} className="mt-1.5 flex h-1.5 max-w-[170px] gap-px overflow-hidden rounded bg-panel-2">
                    <span className="bg-warn" style={{ width: share(r.wait, r.wait + r.run) }} /><span className="flex-1 bg-accent" />
                  </div>
                )}
              </div>
            </div>
            <div className="shrink-0 text-end">{r.button && press(r.button, ways, `${r.who}, ${r.id}`)}</div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** What the two colours of the bars mean. */
export const LegendLine = ({ of }: { of: Legend }) => (
  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
    <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[3px] bg-warn" />{of.wait}</span>
    <span className="inline-flex items-center gap-1.5"><span aria-hidden className="size-2.5 rounded-[3px] bg-accent" />{of.run}</span>
  </p>
);

/** The day in bars: running below, waiting on top, the seconds of both over it. */
export function HourBars({ rows, legend }: { rows: Hour[]; legend: Legend }) {
  const most = Math.max(...rows.map((h) => h.run + h.wait), 1);
  return (
    <ul className="mt-2 flex h-[130px] items-stretch gap-1 sm:gap-2">
      {rows.map((h) => (
        <li key={h.hour} title={W.bars(h, legend)} className="flex min-w-0 flex-1 flex-col text-center font-mono text-[11px] text-muted">
          <span className="sr-only">{W.bars(h, legend)}</span>
          <span aria-hidden className="flex min-h-0 flex-1 flex-col justify-end">
            <span className={cn(rows.length > 12 && "max-sm:hidden")}>{Math.round(h.run + h.wait)}</span>
            {h.wait > 0 && <span className="mb-0.5 block min-h-[2px] rounded-t-[3px] bg-warn" style={{ height: `${(h.wait / most) * 80}%` }} />}
            {h.run > 0 && <span className={cn("block min-h-[2px] bg-accent", !h.wait && "rounded-t-[3px]")} style={{ height: `${(h.run / most) * 80}%` }} />}
          </span>
          <span aria-hidden className="mt-0.5">{h.hour}</span>
        </li>
      ))}
    </ul>
  );
}

/** A message for somebody, to change and copy. Tidewater sends nothing. Not useCopy (ui/copy-box.tsx): once copied, other words take the place of the box. */
export function MessageSheet({ m, close }: { m: Message; close: () => void }) {
  const [words, setWords] = useState(m.text);
  const [how, setHow] = useState<"" | "copied" | "by hand">("");
  const box = useRef<HTMLTextAreaElement>(null);
  const once = useOnce();
  const copy = () => once(async () => {
    if (!box.current) return;
    if (await copyText(words, box.current) === "copied") { setHow("copied"); return; }
    setHow("by hand");
    box.current.focus();
    box.current.select();
  });
  const done = how === "copied";
  return (
    <Sheet open whole title={m.title} onOpenChange={(o) => { if (!o) close(); }}
      footer={(
        <ButtonRow end>
          {done && <Button className="me-auto" onClick={() => setHow("")}>{W.back}</Button>}
          <Dialog.Close asChild><Button variant={done ? "primary" : "default"}>{done ? W.close : m.close}</Button></Dialog.Close>
          {!done && <Button variant="primary" disabled={!words.trim()} onClick={copy}>{m.copy}</Button>}
        </ButtonRow>
      )}>
      {done ? <SaidBox note={m.copied} tone="ok" /> : (
        <div className="flex flex-col gap-2">
          <label htmlFor="slow-message" className="text-[13px] font-medium">{m.intro || m.title}</label>
          <textarea id="slow-message" ref={box} rows={6} maxLength={4000} readOnly={!m.edit} value={words} onChange={(e) => setWords(e.target.value)} className={cn(inputClass(false), "h-auto py-2 leading-normal")} />
          {how === "by hand" && <p role="status" className="text-caption text-warn">{BY_HAND}</p>}
          {m.note && <p className="text-[13px] text-muted">{m.note}</p>}
        </div>
      )}
    </Sheet>
  );
}

/** Labels with their values on a tinted ground, without lines between them as ui/labels.tsx has. `mono`: the values are numbers to compare. */
export const TintedFacts = ({ rows, mono }: { rows: readonly { label: string; value: ReactNode }[]; mono?: boolean }) => (
  <dl className="rounded-tile bg-panel-2 px-3.5 py-3">
    {rows.map((f) => <div key={f.label} className="flex justify-between gap-4 py-0.5"><dt>{f.label}</dt><dd className={cn("text-end", mono && "font-mono")}>{f.value}</dd></div>)}
  </dl>
);

/** One query: who, when, why, and what helps. Its text is folded. */
export function QuerySheet({ id, ways, close }: { id: string; ways: Ways; close: () => void }) {
  const q = useOneQuery(ways.info.id, ways.keep, id), d = q.data;
  const failure = useFailure(`query ${id}`, q);
  const act = (d?.buttons ?? []).filter((b) => b.plan || b.form);
  return (
    <Sheet open whole title={d?.title || W.one} onOpenChange={(o) => { if (!o) close(); }}
      footer={(
        <ButtonRow end>
          {act.map((b, i) => <Button key={b.label} className={i === act.length - 1 ? "me-auto" : undefined} onClick={() => { close(); ways.actions.run({ key: "slow", label: b.label, plan: b.plan ?? undefined, form: b.form || undefined }); }}>{b.label}</Button>)}
          <Dialog.Close asChild><Button variant="primary">{W.close}</Button></Dialog.Close>
        </ButtonRow>
      )}>
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {!d && !failure && <Waiting what={W.one} tool={ways.info.name} />}
      {d && (
        <div className="flex flex-col gap-3 [overflow-wrap:anywhere]">
          {d.note && <p className="text-muted">{d.note.title} {d.note.line}</p>}
          {d.facts.length > 0 && (
            <TintedFacts rows={d.facts} />
          )}
          {d.parts.map((p) => <div key={p.title} className="rounded-tile border border-line px-3.5 py-3"><h3 className="text-[13px] font-semibold text-muted">{p.title}</h3><p className="mt-1">{p.line}</p></div>)}
          {d.text && (
            <FoldedText title={d.text.title} summary="text-[13px] text-muted">
              <pre className="mt-2 whitespace-pre-wrap rounded-tile bg-panel-2 px-3 py-2.5 font-mono text-[12.5px] leading-normal">{d.text.text}</pre>
              {d.text.line && <p className="mt-1 text-caption text-muted">{d.text.line}</p>}
            </FoldedText>
          )}
        </div>
      )}
    </Sheet>
  );
}
