import { useContext, useState, type CSSProperties } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { useWidth } from "@/lib/use-width";
import { ButtonFor, Frame, InPop, Words, type Open, type Run } from "@/components/blocks/board-d";
import { NoData } from "@/components/blocks/no-data";
import { PagerFoot, PanelSearch, usePageWays } from "@/components/blocks/page-ways";
import { barAt } from "@/components/blocks/timeline";
import { Button } from "@/components/ui/button";
import { SubHead } from "@/components/ui/heading";
import { RoundFilter } from "@/components/ui/round-filter";
import { Said } from "@/components/ui/said";
import { StatusPill, type Tone } from "@/components/ui/status-pill";
import { WordSwitch } from "@/components/ui/word-switch";
import { barsOf, clockUtc, cutTo, marksOf, percent, timelineWords, windowFrom, WINDOWS, type Seen } from "@/lib/day-timeline";
import { toMs } from "@/lib/format";
import { askOf } from "@/lib/long-list";
import type { BoardFigures, DaySpan, PluginTone } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// A day's runs as bars on one line of time (contract section 4, "Runs on a line of time"). Every row says in words what
// its bars show, so nothing is lost without them.

const MIN = 60_000;
const PILL: Record<PluginTone, Tone> = { ok: "ok", attention: "warn", broken: "crit", idle: "muted" };
const DASHED = "border border-dashed";
const LOOK: Record<string, string> = {
  fine: "bg-ok-deep text-on-accent", running: "bg-accent text-on-accent", late: "bg-warn-deep text-on-accent", failed: "bg-crit-deep text-on-accent",
  "to-come": "bg-panel text-fg border border-muted", "not-started": `bg-warn-soft text-warn border-warn ${DASHED}`,
  "did-not-run": `bg-crit-soft text-crit border-crit ${DASHED}`, stopped: "bg-muted text-panel",
};
/** A state this console does not know is grey; its words say what it is. */
const lookOf = (state?: string) => (state && Object.hasOwn(LOOK, state) ? LOOK[state] : LOOK.stopped);
// Written out whole: the outline classes of their own knock each other out in cn().
const CLASH = "[outline:2px_solid_rgb(var(--warn-solid))] [outline-offset:1px]";
/** Drawn over their neighbours: short steps are wider than their time, and would cover each other. */
const URGENT = new Set(["failed", "late", "running"]);
const HATCHED: CSSProperties = { background: "repeating-linear-gradient(135deg, rgb(var(--line-2)) 0 2px, transparent 2px 7px)" };
const GRID = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5", GRID_WIDE = "md:grid-cols-[minmax(0,230px)_minmax(0,1fr)_112px]";
const TRACK = "col-span-2 row-start-2", TRACK_WIDE = "md:col-span-1 md:col-start-2 md:row-start-1";

/** `card`: in a pop-up card, where the line stands under the words at any width, as on a phone. */
interface Line { card: boolean; seen: Seen; marks: number[]; now: number | null; knownTo: number | null; wide: number; onOpen: Open }

/** What stands behind the bars: the marks, what is not known, and now. */
function Behind({ seen, marks, now, knownTo }: Line) {
  const blank = knownTo !== null && now !== null && now > knownTo && knownTo < seen.end && now > seen.start
    ? [percent(Math.max(knownTo, seen.start), seen), percent(Math.min(now, seen.end), seen)] : null;
  return (
    <span aria-hidden>
      {marks.filter((t) => t > seen.start).map((t) => <i key={t} className="absolute inset-y-0 w-px bg-line" style={{ left: `${percent(t, seen)}%` }} />)}
      {blank && <i className="absolute inset-y-0" data-testid="day-unknown" style={{ ...HATCHED, left: `${blank[0]}%`, width: `${blank[1] - blank[0]}%` }} />}
      {now !== null && now > seen.start && now < seen.end && <i className="pointer-events-none absolute inset-y-0 z-[2] w-0.5 bg-fg" data-testid="day-now" style={{ left: `${percent(now, seen)}%` }} />}
    </span>
  );
}

/** One row's bars. On a touch screen the whole line takes the tap and opens the nearest bar. */
function Track({ spans, name, line, small }: { spans: DaySpan[]; name: string; line: Line; small?: boolean }) {
  const bars = spans.flatMap((s) => { const at = cutTo(s.from, s.to, line.seen); return at ? [{ s, at }] : []; });
  const open = (s: DaySpan) => s.open && line.onOpen(s.open, s.label || name);
  return (
    <div dir="ltr" role="group" aria-label={`${name}, on the timeline`} data-testid="day-track"
      className={cn("relative overflow-hidden rounded-md bg-bg", TRACK, !line.card && TRACK_WIDE, small ? "h-6" : "h-[30px]", "[@media(pointer:coarse)]:h-11")}
      onClick={(e) => {
        // A finger is wider than most bars, so the whole line takes its tap (components/blocks/timeline.tsx).
        if (!e.detail || !window.matchMedia?.("(pointer: coarse)").matches) return;
        const box = e.currentTarget.getBoundingClientRect(), i = barAt(bars.map((b) => b.at), e.clientX - box.left, box.width);
        if (i >= 0) { e.stopPropagation(); open(bars[i].s); }
      }}>
      <Behind {...line} />
      {small && spans.map((s, i) => {
        const at = s.usual && cutTo(s.usual[0], s.usual[1], line.seen);
        return at && <i key={i} aria-hidden data-testid="day-usual" className="absolute bottom-0 h-[3px] min-w-[3px] rounded-sm bg-muted" style={{ left: `${at[0]}%`, width: `${at[1] - at[0]}%` }} />;
      })}
      {bars.map(({ s, at: [a, b] }, i) => {
        const words = s.what || s.label || name, fits = !!s.label && ((b - a) * line.wide) / 100 > s.label.length * 7.2 + 12;
        const cls = cn("tap-own absolute inset-y-[5px] left-[min(var(--at),calc(100%-9px))] z-[1] min-w-[9px] truncate rounded-[4px] text-start text-[12px] leading-none",
          fits && "px-1.5", lookOf(s.state), URGENT.has(s.state || "") && "z-[2]", s.clash && CLASH);
        const style = { "--at": `${a}%`, width: `${b - a}%` } as CSSProperties;
        return s.open ? (
          <button key={i} type="button" data-testid="day-bar" data-state={s.state} title={words} aria-label={words} style={style}
            onClick={(e) => { if (e.detail && window.matchMedia?.("(pointer: coarse)").matches) return; open(s); }}
            className={cn(cls, "hover:z-[3] hover:brightness-90 focus-visible:z-[3] focus-visible:[outline:2px_solid_rgb(var(--fg))] focus-visible:[outline-offset:1px]")}>{fits && s.label}</button>
        ) : <span key={i} role="img" data-testid="day-bar" data-state={s.state} title={words} aria-label={words} style={style} className={cls}>{fits && s.label}</span>;
      })}
    </div>
  );
}

/** One thing that runs, in words and as bars, with its steps under it once they are asked for. */
function Row({ r, near, line, run }: { r: BoardFigures["rows"][number]; near: boolean; line: Line; run?: Run }) {
  const [shown, setShown] = useState(false);
  return (
    <li className="border-t border-line py-2.5">
      <div className={cn(GRID, !line.card && GRID_WIDE)}>
        <div className="flex min-w-0 items-start gap-1">
          {r.steps?.length ? (
            <button type="button" aria-expanded={shown} aria-label={`Steps of ${r.label}`} onClick={() => setShown(!shown)}
              className="touch-44 -ms-1 grid size-[26px] shrink-0 place-items-center rounded-[7px] text-muted hover:bg-panel-2">
              {shown ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4 rtl:-scale-x-100" aria-hidden />}
            </button>
          ) : <span className="-ms-1 w-[26px] shrink-0" aria-hidden />}
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <Words text={r.label} className="font-medium" />
            {r.line && <Words text={r.line} className="block text-caption text-muted" />}
          </div>
        </div>
        <Track spans={barsOf(r, near)} name={r.label} line={line} />
        <div className={cn("col-start-2 row-start-1 flex flex-col items-end gap-0.5", !line.card && "md:col-start-3")}>
          {r.missing ? <span className="text-caption text-warn">{r.missing}</span> : r.figure && <StatusPill tone={PILL[r.tone || "idle"]}>{r.figure}</StatusPill>}
          {r.button && <ButtonFor b={r.button} onOpen={line.onOpen} run={run} link label={`${r.button.label}: ${r.label}`} className="touch-44 self-end text-[13px]" />}
        </div>
      </div>
      {shown && (
        <ol className="mt-1.5" aria-label={`Steps of ${r.label}`}>
          {r.steps!.map((s, i) => (
            <li key={i} className={cn(GRID, !line.card && GRID_WIDE, "py-1")}>
              <span className="min-w-0 ps-[26px] text-[13px] [overflow-wrap:anywhere]">{s.n ?? i + 1}. <Words text={s.label} /></span>
              <Track spans={s.spans} name={s.label} line={line} small />
              <span className={cn("col-start-2 row-start-1 text-end text-caption text-muted", !line.card && "md:col-start-3")}>{s.line}</span>
            </li>
          ))}
        </ol>
      )}
    </li>
  );
}

/** One entry of the legend. */
const Sign = ({ look, words, style }: { look: string; words: string; style?: CSSProperties }) => (
  <li className="inline-flex items-center gap-1.5"><i aria-hidden className={cn("inline-block shrink-0", look)} style={style} />{words}</li>
);

/** The whole panel: the day and the filters on top, the part of the day that is shown, the rows and what the colours mean. */
export function DayTimeline({ p, onOpen, run }: { p: BoardFigures & { from: string; to: string }; onOpen: Open; run?: Run }) {
  const ways = usePageWays(), card = useContext(InPop);
  // Whether a bar has room for its name, and how many marks fit.
  const [ref, wide] = useWidth(0);
  const from = toMs(p.from)!, to = toMs(p.to)!, now = toMs(p.now), all = (to - from) / MIN;
  // Another day starts whole again.
  const [part, setPart] = useState({ of: p.from, minutes: all, at: 0 });
  const { minutes, at } = part.of === p.from && part.minutes < all ? part : { minutes: all, at: 0 };
  const near = minutes < all, seen: Seen = { start: from + at * MIN, end: from + (at + minutes) * MIN };
  const narrow = wide > 0 && wide < 420, marks = marksOf(seen, narrow);
  const line: Line = { card, seen, marks, now, knownTo: toMs(p.known_to), wide, onOpen };
  const slide = (by: number) => setPart({ of: p.from, minutes, at: Math.max(0, Math.min(all - minutes, at + (by * minutes) / 2)) });
  // A day or a pick changes only its own words of the address; the search stays, and the rows start at their first page.
  const words = timelineWords(p);
  const press = (open: string) => ways?.ask((q) => {
    const sent = askOf(open);
    for (const w of words) { const v = sent.get(w); if (v) q.set(w, v); else q.delete(w); }
    if (p.pager) q.delete(p.pager.ask);
    q.delete("open");
  });
  const spans = p.rows.flatMap((r) => [...(r.spans || []), ...(r.steps || []).flatMap((s) => s.spans)]);
  const days = ways && p.days?.length ? p.days : null, picks = ways && p.picks?.length ? p.picks : null;
  const box = "h-3 w-[18px] rounded-[4px]";
  return (
    <Frame className="board-day" label={p.title} testid="day-timeline">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <SubHead className="card-label">{p.title}</SubHead>
        {days ? <WordSwitch wrap label="Day" items={days} value={days.find((d) => d.on)?.key ?? ""} onChange={(k) => press(days.find((d) => d.key === k)!.open)} />
          : p.corner && !picks && <span className="font-mono text-[12.5px] tabular-nums text-muted">{p.corner}</span>}
      </div>
      {p.search && <PanelSearch search={p.search} pager={p.pager} label={p.title} />}
      <div className="mb-2 flex flex-wrap items-center gap-2 empty:hidden">
        {picks && <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
          {picks.map((k) => (
            <RoundFilter key={k.key} on={!!k.on} press={() => press(k.open)} count={k.count} look="quiet" size="text-[13px]" className="gap-1.5">{k.label}</RoundFilter>
          ))}
        </div>}
        {all > 360 && p.rows.length > 0 && <div className="flex flex-wrap items-center gap-2 md:ms-auto">
          <WordSwitch wrap label="How much of the day" items={WINDOWS} value={near ? String(minutes) : "1440"}
            onChange={(k) => setPart({ of: p.from, minutes: k === "1440" ? all : Number(k), at: windowFrom(from, to, now, Number(k)) })} />
          {near && <span dir="ltr" className="flex gap-1">
            <Button size="sm" aria-label="Back in time" disabled={at <= 0} onClick={() => slide(-1)}><ChevronLeft className="size-4" aria-hidden /></Button>
            <Button size="sm" aria-label="Forward in time" disabled={at + minutes >= all} onClick={() => slide(1)}><ChevronRight className="size-4" aria-hidden /></Button>
          </span>}
        </div>}
      </div>
      <div className={cn(GRID, !card && GRID_WIDE, !p.rows.length && "hidden")}>
        <div ref={ref} dir="ltr" className={cn("relative h-[18px] font-mono text-[12px] text-muted", TRACK, !card && TRACK_WIDE, "row-start-1")} aria-hidden data-testid="day-axis">
          {marks.filter((t) => percent(t, seen) <= (narrow ? 86 : 94)).map((t) => <span key={t} className="absolute whitespace-nowrap" style={{ left: `${percent(t, seen)}%` }}>{clockUtc(t)}</span>)}
        </div>
      </div>
      {near && <p className="sr-only" role="status">{`The timeline shows ${clockUtc(seen.start)} to ${clockUtc(seen.end)} UTC.`}</p>}
      {p.rows.length ? <ul className="flex flex-col">{p.rows.map((r, i) => <Row key={r.key ?? i} r={r} near={near} line={line} run={run} />)}</ul>
        : <NoData said={p.empty} why="Nothing ran or is planned on this day." />}
      {p.pager && <PagerFoot pager={p.pager} className="border-t border-line pt-3" />}
      {p.rows.length > 0 && !!p.legend?.length && (
        <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-muted" aria-label="What the colors mean">
          {p.legend.map((l) => <Sign key={l.state} look={cn(box, lookOf(l.state))} words={l.label} />)}
          {spans.some((s) => s.clash) && <Sign look={cn(box, "bg-ok", CLASH)} words="Clash" />}
          {now !== null && now > from && now < to && <Sign look="h-3.5 w-0.5 bg-fg" words="Now" />}
          {line.knownTo !== null && now !== null && now > line.knownTo && line.knownTo < to && now > from && <Sign look={box} style={HATCHED} words="Not known" />}
          {spans.some((s) => s.usual) && <Sign look="h-[3px] w-[18px] rounded-sm bg-muted" words="Its usual time (in the steps)" />}
        </ul>
      )}
      {p.line && <p className="mt-2 text-caption text-muted"><Said text={p.line} /></p>}
      {!picks && <ButtonFor b={p.button} onOpen={onOpen} run={run} className="mt-2" />}
    </Frame>
  );
}
