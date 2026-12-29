import { createContext, useContext, useId, type CSSProperties, type ReactNode } from "react";
import { FarOff, SmallTrend } from "@/components/blocks/charts";
import { NoData, NoValue } from "@/components/blocks/no-data";
import { Link } from "react-router-dom";
import { Compare } from "@/components/blocks/compare-part";
import { usePageWays } from "@/components/blocks/page-ways";
import { RegionButton } from "@/components/blocks/region-button";
import { BoardOf, SlowWay } from "@/components/blocks/slow-way";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SubHead } from "@/components/ui/heading";
import { Sheet } from "@/components/ui/sheet";
import { BigNumber, Said } from "@/components/ui/said";
import { Time } from "@/components/ui/time";
import { WordSwitch } from "@/components/ui/word-switch";
import { longNumber, veryLong } from "@/lib/format";
import { fmt } from "@/lib/numbers";
import { KeptScope, KeptScroll, useKept, useKeptCard } from "@/lib/places";
import { extent, farOff, pickBiggest, place, share, shares, total } from "@/lib/scale";
import { reading } from "@/lib/charts-shape";
import { cn, rem } from "@/lib/utils";
import { isSlow } from "@/lib/why-slow";
import { actionVariant, settingsPath, TONE_TEXT } from "@/lib/plugins";
import type {
  Action, BoardBars, BoardBudget, BoardButton, BoardCards, BoardEvents, BoardInk, BoardLanes, BoardMissing, BoardNote,
  BoardPanel, BoardPop, BoardSegBars, BoardStacked, BoardTile, PluginTone,
} from "@/lib/plugins";

// The S3 Overview layout D kinds (contract section 4, "Dashboard board"; first user the S3 Overview): a tile with a big number, a trend line and a pop-up card of more panels; a
// stacked area; a budget bar; lanes (days since, dot size for data); column bars (stacked parts, last year beside
// them, switches that redraw in place); segmented bars per thing; small cards of figures; recent activity; and a
// short note. Every word and number comes from the tool; the console only draws it. Colour: the tool's inks (c1 to
// c8 are one colour per thing, the same in every chart), amber only for attention, red only for broken.

/** Opens a page of the tool in a pop-up card, under this title. */
export type Open = (source: string, title: string) => void;
/** Starts one of the tool's changes: it is planned first and made only after a yes. */
export type Run = (a: Action) => void;
/** Draws rows of panels with these buttons' ways out (a pop-up card closes itself first). */
export type RenderRows = (rows: BoardPop["rows"], onOpen: Open, run?: Run) => ReactNode;
/** What every panel is given: the tool it belongs to, and the ways out of it. */
export interface PanelProps { plugin: string; onOpen: Open; run?: Run }

/** Inside a pop-up card: panels are sections, not cards inside a card, and a tile's own pop-up is not offered. */
export const InPop = createContext(false);
/** The link to another tab at the foot of the panel being drawn (board.tsx sets it for each). */
export const PanelFoot = createContext<ReactNode>(null);

export { TONE_TEXT };
/** The colour of a mark or a line with a tone. */
export const TONE_INK: Record<PluginTone, string> = { ok: "rgb(var(--ok-solid))", attention: "rgb(var(--warn-solid))", broken: "rgb(var(--crit-solid))", idle: "rgb(var(--faint))" };
const CAT = new Set(["c1", "c2", "c3", "c4", "c5", "c6", "c7", "c8"]);

/** A board ink as a colour: c1 to c8 one per thing; shades of the first chart colour ("accent"), teal and grey for kinds; ok and warn only
 *  for status (a tone wins over no ink). */
export function inkColour(ink?: BoardInk | string, tone?: PluginTone): string {
  if (tone && !ink) return TONE_INK[tone] || TONE_INK.idle;
  if (ink && CAT.has(ink)) return `rgb(var(--cat-${ink.slice(1)}))`;
  switch (ink) {
    case "accent-2": return "color-mix(in srgb, rgb(var(--cat-1)) 55%, rgb(var(--panel)))";
    case "accent-3": return "color-mix(in srgb, rgb(var(--cat-1)) 28%, rgb(var(--panel)))";
    case "teal": return "rgb(var(--teal))";
    case "teal-2": return "color-mix(in srgb, rgb(var(--teal)) 55%, rgb(var(--panel)))";
    case "ok": return "rgb(var(--ok-solid))";
    case "warn": return "rgb(var(--warn-solid))";
    case "crit": return "rgb(var(--crit-solid))";
    case "muted": return "rgb(var(--faint))";
    default: return "rgb(var(--cat-1))";
  }
}

const PALE = new Map([["accent-2", "--cat-1"], ["accent-3", "--cat-1"], ["teal-2", "--teal"], ["ghost", "--cat-1"]]);

/** A fill for a bar, a part or its legend mark. A pale shade gets a line round it in the full colour, so it stands out from
 *  the card in every look. "ghost" is the paler column beside a column. */
export function inkFill(ink?: BoardInk | string, tone?: PluginTone): { background: string; boxShadow?: string } {
  const pale = ink && PALE.get(ink);
  return {
    background: ink === "ghost" ? "color-mix(in srgb, rgb(var(--cat-1)) 35%, rgb(var(--panel)))" : inkColour(ink, tone),
    ...(pale && { boxShadow: `inset 0 0 0 1px rgb(var(${pale}))` }),
  };
}

/** Words with `names in backticks` drawn in monospace (a bucket name inside a sentence), and full times in the person's own
 *  zone. Nothing else is read. */
export function Words({ text, className }: { text?: string; className?: string }) {
  if (!text) return null;
  const parts = text.split("`");
  // An odd backtick count leaves the last one as written.
  const shown = parts.length % 2 === 0 ? [...parts.slice(0, -2), `${parts[parts.length - 2]}\`${parts[parts.length - 1]}`] : parts;
  return (
    <span className={className}>
      {shown.map((p, i) => (i % 2 ? <code key={i} className="font-mono text-[0.94em]">{p}</code> : <span key={i}><Said text={p} /></span>))}
    </span>
  );
}

/** Stripes in this colour: a part still to come, or a number below 0, does not look like a full bar. */
export const striped = (colour: string) => `repeating-linear-gradient(45deg, ${colour} 0 4px, transparent 4px 8px)`;

/** Whether the tool sent a value at all; a 0 is one. */
export const known = (v: unknown) => v !== null && v !== undefined && v !== "";

/** A card on the page; a plain section inside a pop-up card. */
export function Frame({ label, className, children, testid }: { label?: string; className?: string; children: ReactNode; testid?: string }) {
  const inPop = useContext(InPop), foot = useContext(PanelFoot);
  if (inPop) return <section aria-label={label} data-testid={testid} className={cn("flex min-w-0 flex-col", className)}>{children}{foot}</section>;
  return <Card aria-label={label} data-testid={testid} className={cn("flex min-w-0 flex-col p-4 sm:p-5", className)}>{children}{foot}</Card>;
}

/** The line over a panel: its title, a word or a number in the corner, and what stands between. Nothing when there is none of them. */
function Head({ title, corner, cornerTone, extra }: { title?: string; corner?: string; cornerTone?: PluginTone; extra?: ReactNode }) {
  if (!title && !corner && !extra) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
      {title && <SubHead className="card-label">{title}</SubHead>}
      {extra}
      {corner && <span className={cn("ms-auto font-mono text-[12.5px] tabular-nums", cornerTone ? TONE_TEXT[cornerTone] : "text-muted")} data-testid="panel-corner">{corner}</span>}
    </div>
  );
}

/** In the place of numbers the tool could not read: why, in its words. Never a zero. */
export function MissingLine({ m }: { m: BoardMissing }) {
  return <p className="board-missing rounded-tile bg-warn-soft px-3 py-2.5 text-[13.5px] text-warn" role="status"><Said text={m.line} /></p>;
}

/** The one button for everything a tool can put on a button: a page in a pop-up card, the same page in place, a screen that takes long, or a change. Nothing without `b`. */
export function ButtonFor({ b, onOpen, run, className, primary, label, link }: { b?: BoardButton; onOpen: Open; run?: Run; className?: string; primary?: boolean; /** Drawn as a link in a sentence. */ link?: boolean; /** Said by a screen reader where several buttons have the same words. */ label?: string }) {
  const ways = usePageWays(), inPop = useContext(InPop), plugin = useContext(BoardOf);
  if (!b) return null;
  const variant = link ? "ghost" : primary || b.primary ? "primary" : undefined;
  if (link) className = cn("h-auto px-0 text-accent hover:bg-transparent hover:text-accent hover:underline", className);
  if (plugin && isSlow(b.open)) return <SlowWay plugin={plugin} words={b.label} variant={variant} aria-label={label} className={cn("self-start", className)} />;
  if (b.in_place && b.open && ways && !inPop) {
    // The tool's page in Settings, or another of its pages, has an address of its own; this one is asked again as it stands.
    const to = b.settings && plugin ? settingsPath(plugin) : ways.to?.(b.open);
    if (to) return <Button asChild variant={variant} className={cn("self-start", className)}><Link to={to}>{b.label}</Link></Button>;
    const busy = ways.asking === b.open;
    return <Button variant={variant} aria-label={label} className={cn("self-start", className)} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={() => ways.inPlace(b.open!)}>{b.label}</Button>;
  }
  if (b.go) return plugin ? <RegionButton plugin={plugin} label={b.label} variant={variant} className={cn("self-start", className)} /> : null;
  if (b.action) return <Button variant={actionVariant(b.action, variant)} className={cn("self-start", className)} onClick={() => run?.(b.action!)}>{b.label}</Button>;
  if (b.open) return <Button variant={variant} aria-label={label} className={cn("self-start", className)} onClick={() => onOpen(b.open!, b.label)}>{b.label}</Button>;
  return null;
}

/** A small trend line for a tile (no fill, no grid); gaps stay gaps, a reading alone between them is a dot. */
export function Spark({ series, ink, tone, label, height = 44 }: { series: (number | null)[]; ink?: string; tone?: PluginTone; label: string; height?: number }) {
  return <SmallTrend data={series} label={label} colour={!ink && !tone ? "rgb(var(--cat-1))" : inkColour(ink, tone)} box={{ width: 300, height, foot: 4, free: 8 }} />;
}

/** Equal parts in a row (an exposure score's nine parts, a bucket's four checks), each in its tone or ink. */
export function Parts({ parts, label, tall }: { parts: { label: string; tone?: PluginTone; ink?: string }[]; label: string; tall?: boolean }) {
  if (!parts.length) return null;
  return (
    <div className={cn("board-parts flex gap-[4px]", tall ? "h-2.5" : "h-2")} role="img" aria-label={label}>
      {parts.map((s, i) => <i key={i} title={s.label} className="block flex-1 rounded-full" style={inkFill(s.ink, s.tone ?? "idle")} />)}
    </div>
  );
}

// ------------------------------------------------------------------ tile and its pop-up card

/** `id`: the parts a button's short name leaves out ("of", the corner, the parts, the line) carry ids, so the button can read them too. */
const TILE_REST = ["corner", "of", "parts", "line"] as const;
/** What is inside a tile, the same whether the tile can be pressed or not. */
function TileBody({ p, id }: { p: BoardTile; id: string }) {
  return (
    <>
      <div className="flex items-start justify-between gap-2">
        <span className="card-label text-[12px] leading-tight">{p.label}</span>
        {p.corner && <span id={`${id}-corner`} className={cn("font-mono text-[12px] tabular-nums", p.corner_tone ? TONE_TEXT[p.corner_tone] : "text-accent")} data-testid="tile-corner">{p.corner}</span>}
      </div>
      {p.missing ? <MissingLine m={p.missing} /> : (
        <>
          <span className={cn("num-room readout mt-1 text-[44px] leading-none tabular-nums", longNumber(fmt(p.value)) && "max-2xl:text-[28px]", veryLong(fmt(p.value)) && "!text-[18px]", p.tone === "attention" && "text-warn", p.tone === "broken" && "text-crit")} data-testid="tile-value">
            <BigNumber value={p.value} />
            {p.unit && known(p.value) && <span className="ms-2 font-sans text-[15px] font-normal text-muted">{p.unit}</span>}
            {known(p.of) && <span id={`${id}-of`} className="ms-1.5 font-sans text-[15px] font-normal text-muted">of {fmt(p.of)}</span>}
          </span>
          <div className="mt-2 min-h-[12px]">
            {p.series && <Spark series={p.series} ink={p.ink} tone={p.ink ? undefined : p.tone === "attention" ? "attention" : undefined} label={`${p.label}: trend`} />}
            {!!p.segments?.length && <div id={`${id}-parts`}><Parts parts={p.segments} tall label={`${p.label}: ${p.segments.map((s) => s.label).join(", ")}`} /></div>}
          </div>
        </>
      )}
      {!p.missing && !known(p.value) && !p.line && <NoValue className="mt-2" />}
      {p.line && <span id={`${id}-line`} className="mt-2 text-[13.5px] text-muted"><Words text={p.line} /></span>}
    </>
  );
}

/** A small box with one number. With `pop` it is a button that opens a card with more, but not inside such a card. */
export function Tile({ p, onOpen, run, renderRows }: Omit<PanelProps, "plugin"> & { p: BoardTile; renderRows: RenderRows }) {
  const card = `tile:${p.key}`;
  const [open, setOpen] = useKeptCard<boolean>(card, false, (v) => v === true);
  const id = useId();
  const inPop = useContext(InPop);
  const has = { corner: !!p.corner, of: !p.missing && known(p.of), parts: !p.missing && !!p.segments?.length, line: !!p.line };
  const pop = !inPop && p.pop ? p.pop : undefined;
  const cls = "board-tile flex h-full min-w-0 flex-col rounded-card border border-line bg-panel p-4 text-start sm:p-5";
  if (!pop) return <div className={cls} aria-label={p.label} role="group" data-testid="tile"><TileBody p={p} id={id} /></div>;
  return (
    <>
      <button type="button" className={cn(cls, "transition-colors hover:border-line-2 hover:bg-panel-2/60")} aria-haspopup="dialog"
        aria-label={`${p.label}: ${fmt(p.value)}${p.unit && known(p.value) ? " " + p.unit : ""}. Open for more`}
        aria-describedby={TILE_REST.filter((k) => has[k]).map((k) => `${id}-${k}`).join(" ") || undefined} data-testid="tile" onClick={() => setOpen(true)}>
        <TileBody p={p} id={id} />
      </button>
      <Sheet wide open={open} onOpenChange={setOpen} title={pop.title}>
        {open && <KeptScope name={card}><KeptScroll /><PopBody pop={pop} onOpen={(s, t) => { setOpen(false); onOpen(s, t); }}
          run={run && ((a) => { setOpen(false); run(a); })} renderRows={renderRows} /></KeptScope>}
      </Sheet>
    </>
  );
}

/** What a pressed tile opens: its number large, a line, and the tool's own rows of panels. */
function PopBody({ pop, onOpen, run, renderRows }: Omit<PanelProps, "plugin"> & { pop: BoardPop; renderRows: RenderRows }) {
  return (
    <InPop.Provider value={true}>
      <div className="flex flex-col gap-5" data-testid="pop">
        {(known(pop.value) || pop.line || pop.aside) && (
          <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
            <div className="min-w-0 flex-[1_1_240px]">
              {known(pop.value) && (
                <div className={cn("num-room readout text-[44px] leading-none tabular-nums", longNumber(fmt(pop.value)) && "max-xl:text-[28px]", pop.tone === "attention" && "text-warn")} data-testid="pop-value">
                  <BigNumber value={pop.value} />{pop.unit && <span className="ms-2 font-sans text-[14px] font-normal text-muted">{pop.unit}</span>}
                </div>
              )}
              {pop.line && <Words text={pop.line} className="mt-1.5 block text-[13.5px] text-muted" />}
            </div>
            {pop.aside && <div className="min-w-0 flex-[1_1_260px]">{renderRows([{ panels: [pop.aside] }], onOpen, run)}</div>}
          </div>
        )}
        {!known(pop.value) && !pop.line && !pop.aside && !(pop.rows || []).some((r) => r?.panels?.length)
          && <NoData box why="The tool has nothing more to show about this yet." />}
        {renderRows(pop.rows || [], onOpen, run)}
      </div>
    </InPop.Provider>
  );
}

// ------------------------------------------------------------------ note

const BOX: Record<PluginTone, string> = { ok: "border-ok bg-ok-soft", attention: "border-warn bg-warn-soft", broken: "border-crit bg-crit-soft", idle: "border-line-2 bg-panel-2" };

/** News, not a warning: the bar in the colour of a note. */
const NEWS = "bg-info-soft";

/** Words from the tool: one quiet line (`small`), a card of its own (`card`), a box in the colour of its tone when it has a button, or else plain words. */
export function Note({ p, onOpen, run, foot }: { p: BoardNote; onOpen?: Open; run?: Run; /** The last line of a card. */ foot?: ReactNode }) {
  if (p.small) return (
    <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-muted" data-testid="note-small">
      <Words text={p.title} />{p.line && <Words text={p.line} />}{p.button && onOpen && <ButtonFor b={p.button} onOpen={onOpen} run={run} link className="self-center" />}
    </p>
  );
  const button = p.button && onOpen && <ButtonFor b={p.button} onOpen={onOpen} run={run} className="self-center" />;
  if (p.card) {
    return (
      <Frame label={p.title} testid="note" className="items-center gap-1 !py-9 text-center">
        <Words text={p.title} className="text-[17px] font-semibold" />
        {p.line && <Words text={p.line} className="max-w-[560px] text-muted" />}
        {button && <div className="mt-3">{button}</div>}
        {foot}
      </Frame>
    );
  }
  if (p.button || p.details || p.box) {
    // The button stands at the right; where there is no room beside the words, as on a phone, under them.
    return (
      <div className={cn("flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border px-4 py-3.5 sm:px-5", p.news && p.tone !== "broken" ? NEWS : BOX[p.tone || "idle"])} role={p.tone === "broken" ? "alert" : "status"} data-testid="note-box">
        <div className="flex min-w-0 flex-[1_1_300px] flex-col gap-1">
          <Words text={p.title} className="font-semibold" />
          {p.line && <Words text={p.line} />}
          {p.details && <span className="min-w-0 text-caption text-muted [overflow-wrap:anywhere]">{p.details}</span>}
        </div>
        {button}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1" aria-label={p.over || p.title} data-testid="note">
      {p.over && <span className="text-[13.5px] text-muted">{p.over}</span>}
      <Words text={p.title} className={cn("text-[15px]", p.tone && TONE_TEXT[p.tone])} />
      {p.line && <Words text={p.line} className="text-[13.5px] text-muted" />}
    </div>
  );
}

// ------------------------------------------------------------------ budget bar

/** Spent and still expected against a budget, as one bar. With one of the two not known there is no bar. */
export function Budget({ p }: { p: BoardBudget }) {
  // With what was spent or the budget not known there is no bar: an empty or a full one would be made up.
  const known = p.spent !== null && p.of !== null, was = p.spent ?? 0, of = p.of ?? 0;
  const top = Math.max(of, was, p.forecast ?? 0) || 1;
  const spent = share(Math.max(0, was), top) ?? 0;
  const ahead = Math.max(0, (share(Math.max(0, p.forecast ?? was), top) ?? 0) - spent);
  const over = known && (p.forecast ?? was) > of;
  const colour = inkColour(p.ink, p.tone === "attention" || over ? "attention" : undefined);
  const budgetAt = share(Math.max(0, of), top) ?? 100;
  const label = [p.label, p.line].filter(Boolean).join(". ");
  return (
    <Frame label={p.title || p.label} testid="budget">
      {p.title && <Head title={p.title} />}
      {p.label && <Words text={p.label} className="mb-1.5 text-[13.5px] text-muted" />}
      {p.missing ? <MissingLine m={p.missing} /> : !known ? <NoValue /> : (
        <div className="relative h-3.5 overflow-hidden rounded-full bg-line" style={{ background: "rgb(var(--track))" }} role="img" aria-label={label || "Budget"}>
          <i className="absolute inset-y-0 left-0 block" style={{ width: `${spent}%`, background: colour }} data-testid="budget-spent" />
          {ahead > 0 && (
            <i className="absolute inset-y-0 block" data-testid="budget-forecast"
              style={{ left: `${spent}%`, width: `${ahead}%`, background: striped(colour) }} />
          )}
          {budgetAt < 100 && <i className="absolute inset-y-0 block w-[2px] bg-fg" style={{ left: `calc(${budgetAt}% - 1px)` }} data-testid="budget-limit" />}
        </div>
      )}
      {p.line && <Words text={p.line} className={cn("mt-1.5 text-[13.5px]", over ? "text-warn" : "text-muted")} />}
    </Frame>
  );
}

// ------------------------------------------------------------------ stacked area

/** What adds up over the days, one part on the other, so both the sum and the parts can be read. */
export function Stacked({ p }: { p: BoardStacked }) {
  const id = useId().replace(/:/g, "");
  const series = p.series || [];
  const n = Math.max(0, ...series.map((s) => s.points.length));
  // A day that any series lacks is left out (a stack with a hole in it would lie); the rest stay in order.
  const days = Array.from({ length: n }, (_, i) => i).filter((i) => series.every((s) => typeof s.points[i] === "number"));
  const sum = (i: number) => total(series.map((s) => Math.max(0, s.points[i] as number)));
  // Thinned to what there is room for, the highest day of each stretch kept.
  const at = pickBiggest(days.map(sum), 240), cols = at.map((k) => days[k]);
  const w = 600, h = 180;
  const hi = extent(cols.map(sum))[1];
  const below0 = cols.some((i) => series.some((s) => (s.points[i] as number) < 0));
  const far = farOff(cols.map(sum));
  const x = (k: number) => (days.length <= 1 ? 0 : (at[k] / (days.length - 1)) * w);
  const y = (v: number) => h - 2 - (hi > 0 ? place(v, 0, hi) : 0) * (h - 14);
  const below = cols.map(() => 0);
  const paths = series.map((s) => {
    const lower = below.slice();
    const upper = cols.map((i, k) => (below[k] = total([below[k], Math.max(0, s.points[i] as number)])));
    const top = upper.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).join(" L");
    const bottom = lower.map((v, k) => `${x(k).toFixed(1)},${y(v).toFixed(1)}`).reverse().join(" L");
    return { s, d: `M${top} L${bottom} Z` };
  });
  return (
    <Frame label={p.title} testid="stacked">
      <Head title={p.title} corner={p.corner} />
      {p.missing ? <MissingLine m={p.missing} /> : cols.length < 2 ? (
        <NoData said={p.empty} why="Not enough days measured yet." next="Nothing to do: the chart starts once there are two readings." />
      ) : (
        <div>
          <div className="relative" dir="ltr">
            {p.end && <span className="absolute right-0 top-0 font-mono text-[11.5px] text-fg" data-testid="stacked-end">{p.end}</span>}
            <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block w-full" style={{ height: rem(h) }} role="img"
              aria-label={`${p.title || "Stacked"}: ${series.map((s) => s.label).join(", ")}`}>
              <defs><clipPath id={`a${id}`}><rect x="0" y="0" width={w} height={h} /></clipPath></defs>
              <g clipPath={`url(#a${id})`}>
                {paths.map(({ s, d }, i) => (
                  <path key={i} d={d} fill={inkColour(s.ink)} stroke="rgb(var(--panel))" strokeWidth="0.6" vectorEffect="non-scaling-stroke" data-testid="stacked-layer">
                    <title>{s.label}</title>
                  </path>
                ))}
              </g>
              {cols.some((i) => sum(i) <= hi / 100) && <line x1={0} x2={w} y1={y(0)} y2={y(0)} stroke="rgb(var(--faint))" vectorEffect="non-scaling-stroke" data-testid="stacked-zero" />}
            </svg>
            {p.start && <span className="absolute bottom-1 left-1 rounded-[4px] bg-panel px-1 font-mono text-[11.5px] text-fg">{p.start}</span>}
          </div>
          <div dir="ltr" className="mt-1 flex justify-between font-mono text-[11.5px] text-faint"><span>{p.from || ""}</span><span>{p.to || ""}</span></div>
          {far !== null && <FarOff still className="mt-1" value={reading(far)} />}
          {(below0 || !(hi > 0)) && (
            <p className="mt-1 text-caption text-muted" data-testid="stacked-note">
              {below0 ? "Readings below 0 cannot be stacked: they are drawn as 0." : "Every reading is 0 so far."}
            </p>
          )}
        </div>
      )}
      {p.line && <Words text={p.line} className="mt-2 text-caption text-muted" />}
    </Frame>
  );
}

// ------------------------------------------------------------------ lanes

const LANE_RIGHT = "left-[calc(var(--at)+var(--gap))]";
const LANE_LEFT = "right-[calc(100%-var(--at)+var(--gap))]";
const LANE_LEFT_PHONE = "max-sm:left-auto max-sm:right-[calc(100%-var(--at)+var(--gap))]";

/** Each row's value as a place on one scale from 0, so the rows can be compared, with a zone marked where the tool names one. */
export function Lanes({ p }: { p: BoardLanes }) {
  const max = p.max > 0 ? p.max : Math.max(1, extent(p.rows.map((r) => r.value ?? 0))[1]);
  const sizes = p.rows.map((r) => (typeof r.size === "number" && r.size > 0 ? r.size : 0));
  const big = Math.max(1e-9, extent(sizes)[1]);
  const at = (v: number) => Math.min(100, Math.max(0, (v / max) * 100));
  const zone = p.zone && p.zone.from < max ? at(p.zone.from) : null;
  const zoneTone = p.zone?.tone || "attention";
  return (
    <Frame label={p.title} testid="lanes">
      <Head title={p.title} />
      {p.missing ? <MissingLine m={p.missing} /> : !p.rows.length ? <NoData why="Nothing to compare yet." /> : (
        <div className="grid grid-cols-[minmax(0,104px)_minmax(0,1fr)] gap-x-3 sm:grid-cols-[minmax(0,200px)_minmax(0,1fr)]">
          <ol className="contents">
            {p.rows.map((r, i) => {
              const v = typeof r.value === "number" ? Math.max(0, r.value) : null;
              const colour = inkColour(r.ink, r.tone ?? (v !== null && p.zone && v >= p.zone.from ? zoneTone : undefined));
              const dot = 8 + Math.round(Math.sqrt(sizes[i] / big) * 14);
              return (
                <li key={i} className="contents" data-testid="lane">
                  <span className="print-dots block h-[26px] truncate font-mono text-[12.5px] leading-[26px]" title={r.label}>{r.label}</span>
                  <span dir="ltr" className="relative flex h-[26px] items-center" aria-label={`${r.label}: ${r.display ?? (typeof r.value === "number" ? fmt(r.value) : "not known")}`}>
                    {i === 0 && zone !== null && (
                      <i aria-hidden className="pointer-events-none absolute top-0 block rounded-r-[6px]" data-testid="lanes-zone"
                        style={{ left: `${zone}%`, right: 0, height: rem(p.rows.length * 26), background: `color-mix(in srgb, ${TONE_INK[zoneTone]} 12%, transparent)`,
                          borderLeft: `1px dashed ${TONE_INK[zoneTone]}` }} />
                    )}
                    {v === null ? (
                      <span className="relative font-mono text-[12px] text-muted">{r.display || "—"}</span>
                    ) : (
                      <>
                        <i aria-hidden className="absolute block h-[3px] rounded-full" style={{ left: 0, width: `${at(v)}%`, background: colour }} />
                        <i aria-hidden className="absolute block -translate-x-1/2 rounded-full" data-testid="lane-dot"
                          style={{ left: `${at(v)}%`, width: rem(dot), height: rem(dot), background: colour }} />
                        {/* Beside its dot: on the right, or on the left near the end. A phone's lane is short, so there from half way. */}
                        <span className={cn("absolute whitespace-nowrap rounded bg-panel px-1 font-mono text-[11.5px] text-muted",
                          at(v) > 92 ? LANE_LEFT : at(v) > 50 ? cn(LANE_RIGHT, LANE_LEFT_PHONE) : LANE_RIGHT)}
                          style={{ "--at": `${at(v)}%`, "--gap": rem(dot / 2 + 6) } as CSSProperties}>{r.display ?? fmt(r.value)}</span>
                      </>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>
          <span />
          <div dir="ltr" className="relative mt-1 h-4 font-mono text-[11px] text-faint">
            {(p.ticks || []).filter((t): t is { at: number; label: string } => t.at !== null && t.at >= 0 && t.at <= max).map((t, i, all) => {
              // On a phone only the first, the last and the zone's own mark: the rest would run together.
              const keep = i === 0 || i === all.length - 1 || t.at === p.zone?.from;
              const edge = i === 0 ? "translate-x-0" : i === all.length - 1 ? "-translate-x-full" : "-translate-x-1/2";
              return <span key={i} className={cn("absolute whitespace-nowrap", edge, !keep && "hidden sm:inline")} style={{ left: `${at(t.at)}%` }}>{t.label}</span>;
            })}
          </div>
        </div>
      )}
      {p.zone?.label && !p.missing && p.rows.length > 0 && <span className={cn("mt-1 self-end font-mono text-[11.5px]", TONE_TEXT[zoneTone])}>{p.zone.label}</span>}
      {p.line && <Words text={p.line} className="mt-2 text-caption text-muted" />}
    </Frame>
  );
}

// ------------------------------------------------------------------ column bars (traffic, history)

/** Switches pick a view; a view with no `when` matches anything. The first match wins, else the first view. */
export function pickView<V extends { when?: Record<string, string> }>(views: V[], picks: Record<string, string>): V | undefined {
  return views.find((v) => Object.entries(v.when || {}).every(([k, x]) => picks[k] === x)) || views[0];
}

/** The most bars one chart draws, the newest ones; more would be thinner than a line. */
export const BARS_MAX = 120;

const partsLabel = (label: string, segs: { label: string }[]) => `${label}: ${segs.map((s, k) => `${k + 1}. ${s.label}`).join(", ")}`;

/** A bar chart with switches: each pick shows another of the views the tool sent, and is kept for the way back. */
export function Bars({ p, onOpen }: { p: BoardBars; onOpen: Open }) {
  const switches = p.switches || [];
  const [picks, setPicks] = useKept<Record<string, string>>(`bars:${p.key}`,
    Object.fromEntries(switches.filter((s) => s.items.length).map((s) => [s.key, s.pick && s.items.some((i) => i.key === s.pick) ? s.pick : s.items[0].key])),
    (v) => !!v && typeof v === "object" && switches.every((s) => !s.items.length || s.items.some((i) => i.key === (v as Record<string, unknown>)[s.key])));
  const v = pickView(p.views || [], picks);
  const cols = (v?.columns || []).slice(-BARS_MAX);
  type Col = (typeof cols)[number];
  type Part = Omit<NonNullable<Col["parts"]>[number], "value"> & { value: number };
  const partsOf = (c: Col): Part[] => (c.parts?.length ? c.parts.filter((x): x is Part => x.value !== null) : typeof c.value === "number" ? [{ value: c.value, ink: c.ink ?? (c.likely && !c.tone ? "accent-3" : undefined), tone: c.tone, label: c.label }] : []);
  /** A column's height above the 0 line and its depth below it; parts below 0 hang down. */
  const reach = (c: Col) => ({ up: total(partsOf(c).map((x) => Math.max(0, x.value))), down: -total(partsOf(c).map((x) => Math.min(0, x.value))) });
  const mark = v?.mark;
  const top = extent([0, Math.max(0, mark?.value ?? 0), ...cols.flatMap((c) => [reach(c).up, c.ghost ?? 0])])[1];
  const floor = -extent([0, ...cols.flatMap((c) => [-reach(c).down, c.ghost ?? 0])])[0];
  const whole = Math.max(1e-9, top / 2 + floor / 2);   // halves: no sum past the largest number
  const pct = (v: number) => share(v / 2, whole) ?? 0;
  const zero = pct(floor);
  const none = (c: Col) => !partsOf(c).length;
  const gaps = cols.filter(none).length;
  /** A column drawn without one of its parts is lower than it should be: said below. */
  const short = cols.some((c) => !none(c) && c.parts?.some((x) => x.value === null));
  const ghosts = cols.some((c) => typeof c.ghost === "number");
  // Days to come are paler: the tool's legend says so, or this one.
  const legend = v?.legend?.length ? v.legend : cols.some((c) => c.likely) ? [{ label: "So far" }, { label: "Likely", ink: "accent-3" as BoardInk }] : [];
  const labelled = !v?.axis?.length && cols.length <= 16;
  // The words over the columns of a month run into each other: more than 16, or long words over many, have them on hover and for a screen reader.
  const said = cols.length <= 16 && cols.length * Math.max(0, ...cols.map((c) => c.display?.length ?? 0)) <= 110;
  return (
    <Frame label={p.title} testid="bars">
      <Head title={p.title} corner={p.corner} extra={switches.length ? (
        <div className="flex flex-wrap gap-2">
          {switches.map((s) => <WordSwitch wrap key={s.key} label={s.label} items={s.items} value={picks[s.key]} onChange={(k) => setPicks({ ...picks, [s.key]: k })} />)}
        </div>
      ) : undefined} />
      {p.missing ? <MissingLine m={p.missing} /> : !v ? <NoData why="Nothing measured yet." /> : (
        <>
          {!!v.readouts?.length && (
            <div className="num-room mb-3 flex flex-wrap gap-x-8 gap-y-3" data-testid="readouts">
              {v.readouts.map((r, i) => (
                <div key={i} className="min-w-[120px]">
                  <div className={cn("readout text-[34px] leading-none tabular-nums", longNumber(fmt(r.value)) && "max-xl:text-[24px]", r.tone && r.tone !== "idle" && TONE_TEXT[r.tone])}>
                    <BigNumber value={r.value} />{r.unit && r.value !== "—" && <span className="ms-1.5 font-sans text-[14px] font-normal text-muted">{r.unit}</span>}
                  </div>
                  {r.line && <Words text={r.line} className="mt-1 block text-[13.5px] text-muted" />}
                </div>
              ))}
            </div>
          )}
          {gaps === cols.length && !cols.some((c) => typeof c.ghost === "number") ? <NoData said={v.empty} why="Nothing measured yet." /> : (
            <div>
              <div dir="ltr" className="relative flex h-[180px] items-end justify-around gap-[3px] pt-5 sm:gap-1.5" role="list" aria-label={p.title || "Bars"} data-testid="bars-columns">
                {(floor > 0 || !(top > 0)) && (
                  <i aria-hidden className="absolute inset-x-0 block h-px bg-faint" style={{ bottom: `calc((100% - 1.25rem) * ${zero / 100})` }} data-testid="bars-zero" />
                )}
                {mark && mark.value >= 0 && (
                  <div className="pointer-events-none absolute inset-x-0 z-[1] border-t-2 border-dashed border-warn" style={{ bottom: `calc((100% - 1.25rem) * ${(zero + pct(mark.value)) / 100})` }} role="listitem" aria-label={mark.label || fmt(mark.value)} data-testid="bars-mark">
                    {mark.label && <span aria-hidden className="absolute bottom-0.5 left-0 whitespace-nowrap rounded bg-panel px-1 text-[12px] font-medium text-warn">{mark.label}</span>}
                  </div>
                )}
                {cols.map((c, i) => {
                  const { up, down } = reach(c), parts = partsOf(c), ghost = c.ghost ?? 0;
                  const stack = (list: typeof parts) => {
                    const wide = shares(list.map((x) => Math.abs(x.value)));
                    return list.map((x, k) => <i key={k} className="block w-full" title={x.label} data-testid="bar-part" style={{ flex: `${wide[k]} 1 0`, ...inkFill(x.ink, x.tone) }} />);
                  };
                  const body = (
                    <>
                      {ghosts && (
                        <span aria-hidden className="relative block h-full w-[38%]">
                          <i className={cn("absolute inset-x-0 block", ghost < 0 ? "rounded-b-[3px]" : "rounded-t-[3px]")} data-testid="bar-ghost"
                            style={{ height: `${pct(Math.abs(ghost))}%`, ...(ghost < 0 ? { top: `${100 - zero}%` } : { bottom: `${zero}%` }), ...inkFill("ghost") }} />
                        </span>
                      )}
                      <span className="relative block h-full flex-1">
                        {none(c) && <i className="absolute inset-0 block bg-faint/15" title={`${c.label}: no reading`} data-testid="bar-gap" />}
                        {said && c.display && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[11px] text-fg"
                          style={{ bottom: `calc(${zero + pct(up)}% + 2px)` }}>{c.display}</span>}
                        {/* Beside a huge column a small one still shows: at least 2 px. */}
                        {up > 0 && <span className="absolute inset-x-0 flex min-h-[2px] flex-col-reverse overflow-hidden rounded-t-[3px]" data-testid="bar-up"
                          style={{ height: `${pct(up)}%`, bottom: `${zero}%` }}>{stack(parts.filter((x) => x.value > 0))}</span>}
                        {down > 0 && <span className="absolute inset-x-0 flex min-h-[2px] flex-col overflow-hidden rounded-b-[3px]" data-testid="bar-down"
                          style={{ height: `${pct(down)}%`, top: `${100 - zero}%` }}>{stack(parts.filter((x) => x.value < 0))}</span>}
                      </span>
                    </>
                  );
                  const words = [c.label, (c.likely && c.display ? `likely ${c.display}` : c.display) || (none(c) && "no reading")].filter(Boolean).join(": ");
                  return c.open ? (
                    <button key={i} type="button" role="listitem" aria-label={words} title={said ? undefined : words} onClick={() => onOpen(c.open!, c.label)}
                      className="flex h-full min-w-0 max-w-[96px] flex-1 items-end gap-[2px] hover:opacity-80">{body}</button>
                  ) : (
                    <div key={i} role="listitem" aria-label={words} title={said ? undefined : words} className="flex h-full min-w-0 max-w-[96px] flex-1 items-end gap-[2px]">{body}</div>
                  );
                })}
              </div>
              {labelled ? (
                <div dir="ltr" className="mt-1 flex justify-around gap-[3px] font-mono text-[11px] text-faint sm:gap-1.5">
                  {cols.map((c, i) => <span key={i} className="min-w-0 max-w-[96px] flex-1 truncate text-center">{c.label}</span>)}
                </div>
              ) : !!v.axis?.length && (
                <div dir="ltr" className="mt-1 flex justify-between font-mono text-[11px] text-faint">{v.axis.map((a, i) => <span key={i}>{a}</span>)}</div>
              )}
            </div>
          )}
          {gaps < cols.length && (gaps > 0 || short || (!(top > 0) && !(floor > 0))) && (
            <p className="mt-1 text-caption text-muted" data-testid="bars-note">
              {[gaps > 0 && "Grey: no reading.", short && "A part with no reading is left out of its column.", !(top > 0) && !(floor > 0) && "Every reading is 0."].filter(Boolean).join(" ")}
            </p>
          )}
          {(!!legend.length || v.line) && (
            <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13.5px]">
              {legend.map((l: NonNullable<typeof v.legend>[number], i) => (
                <span key={i} className="inline-flex min-w-0 max-w-full items-center gap-1.5 [overflow-wrap:anywhere] [&>*]:shrink-0">
                  <i aria-hidden className="size-2.5 rounded-[3px]" style={inkFill(l.ghost ? "ghost" : l.ink, l.tone)} />{l.label}
                </span>
              ))}
              {v.line && <Words text={v.line} className="text-muted" />}
            </div>
          )}
        </>
      )}
    </Frame>
  );
}

// ------------------------------------------------------------------ segmented bars per thing (exposure checks)

/** Small cards side by side, each with a bar made of parts. What the parts are is said once over them, by number. */
export function SegBars({ p, onOpen }: { p: BoardSegBars; onOpen: Open }) {
  return (
    <Frame label={p.title} testid="segbars">
      <Head title={p.title} />
      {!!p.names?.length && (
        <p className="mb-2 flex flex-wrap gap-x-3 text-[13px] text-muted" data-testid="segbars-names">
          {p.names.map((n, i) => <span key={i} className="min-w-0">{i + 1}. {n}</span>)}
        </p>
      )}
      {p.missing ? <MissingLine m={p.missing} /> : !p.items.length ? <NoData why="Nothing checked yet." /> : (
        <ul className="grid gap-2.5" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(13.75rem, 100%), 1fr))" }}>
          {p.items.map((it, i) => {
            const amber = it.tone === "attention", red = it.tone === "broken";
            const body = (
              <>
                <span className="truncate font-mono text-[12.5px]" title={it.label}>{it.label}</span>
                <span className="rounded-[8px] border border-line px-2 py-1.5">
                  {it.segments.length ? <Parts parts={it.segments} label={partsLabel(it.label, it.segments)} />
                    : <span className="text-caption text-muted">Not checked yet</span>}
                </span>
              </>
            );
            const cls = cn("flex w-full flex-col gap-2 rounded-tile border px-3 py-2.5 text-start", amber ? "border-warn/60" : red ? "border-crit/60" : "border-line");
            return (
              <li key={i} data-testid="segbar" data-tone={it.tone || "ok"}>
                {it.open ? <button type="button" className={cn(cls, "hover:bg-panel-2/60")} onClick={() => onOpen(it.open!, it.label)}>{body}</button>
                  : <div className={cls}>{body}</div>}
              </li>
            );
          })}
        </ul>
      )}
      {p.line && <Words text={p.line} className="mt-2 text-caption text-muted" />}
    </Frame>
  );
}

// ------------------------------------------------------------------ small cards of figures

/** On a page under a row (pages/under-page.tsx) and in a pop-up card, small cards that hold no figures are rows of words with their button at the right. */
export const WordRows = createContext(false);

/** Small cards side by side, each with its figures; in a list of words only, one row each. */
export function Cards({ p, onOpen, run }: { p: BoardCards; onOpen: Open; run?: Run }) {
  const inPop = useContext(InPop), words = useContext(WordRows) || inPop;
  if (words && !p.missing && p.items.length > 0 && p.items.every((c) => !c.figures?.length && c.line)) return (
    <Frame label={p.title} testid="cards">
      <Head title={p.title} />
      <ul className="divide-y divide-line">
        {p.items.map((c, i) => (
          <li key={i} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5 first:pt-0 last:pb-0" data-testid="card-item">
            <div className="min-w-0 flex-[1_1_15rem] [overflow-wrap:anywhere]">
              <b className="block font-medium"><Said text={c.title} /></b>
              <Words text={c.line} className="text-[13.5px] text-muted" />
            </div>
            <ButtonFor b={c.button} onOpen={onOpen} run={run} primary={c.button?.primary} className="self-center" label={c.button && `${c.button.label}: ${c.title}`} />
          </li>
        ))}
      </ul>
      {p.line && <Words text={p.line} className="mt-2 text-caption text-muted" />}
    </Frame>
  );
  return (
    <Frame label={p.title} testid="cards">
      <Head title={p.title} />
      {p.missing ? <MissingLine m={p.missing} /> : !p.items.length ? (
        <NoData said={p.empty} why="Nothing here just now." />
      ) : (
        <ul className="grid gap-3" style={{ gridTemplateColumns: "repeat(auto-fill, minmax(min(16.25rem, 100%), 1fr))" }}>
          {p.items.map((c, i) => (
            <li key={i} className="flex flex-col gap-2 rounded-card border border-line bg-panel px-4 py-3" data-testid="card-item">
              <span className="truncate font-mono text-[13px]" title={c.title}>{c.title}</span>
              <div className="num-room flex flex-wrap gap-x-5 gap-y-2">
                {(c.figures || []).map((f, k) => (
                  <div key={k} className="min-w-0">
                    <div className={cn("readout text-[28px] leading-none tabular-nums", longNumber(fmt(f.value)) && "text-[20px]", f.tone && f.tone !== "idle" && TONE_TEXT[f.tone])}><BigNumber value={f.value} /></div>
                    {f.line && <div className="mt-1 text-[13px] text-muted"><Said text={f.line} /></div>}
                  </div>
                ))}
              </div>
              {c.line && <Words text={c.line} className="text-[13.5px] text-muted" />}
              {!c.figures?.length && !c.line && !c.button && <span className="text-caption text-muted">No figures for this yet. They show here once the tool has some.</span>}
              <ButtonFor b={c.button} onOpen={onOpen} run={run} primary={c.button?.primary} />
            </li>
          ))}
        </ul>
      )}
      {p.line && <Words text={p.line} className="mt-2 text-caption text-muted" />}
    </Frame>
  );
}

// ------------------------------------------------------------------ recent activity

/** What happened, one line each, as the tool sent it. */
export function Events({ p }: { p: BoardEvents }) {
  return (
    <Frame label={p.title} testid="events">
      <Head title={p.title} corner={p.corner} />
      {p.missing ? <MissingLine m={p.missing} /> : !p.items.length ? (
        <NoData said={p.empty} why="Nothing happened yet." next="Nothing to do: what happens next shows here by itself." />
      ) : (
        <ol className="flex flex-col">
          {p.items.map((e, i) => (
            <li key={i} className={cn("flex flex-wrap items-start gap-x-3 gap-y-0.5 py-2.5 text-[14px]", i && "border-t border-line")} title={e.details} data-testid="event" data-tone={e.tone || "ok"}>
              <i aria-hidden className="mt-[7px] size-[7px] shrink-0 rounded-full" style={{ background: TONE_INK[e.tone || "ok"] }} />
              {/* Where the words would have less than 12rem beside the time, the time goes under them. */}
              <Words text={e.text} className={cn("min-w-0 flex-[1_1_12rem] [overflow-wrap:anywhere]", e.tone === "broken" && "text-crit")} />
              {e.at && <Time at={e.at} className="ms-auto shrink-0 font-mono text-[12px] text-faint" />}
            </li>
          ))}
        </ol>
      )}
    </Frame>
  );
}

/** Which of the D kinds draws a panel (null: not one of them). */
export function panelD(p: BoardPanel, props: PanelProps, renderRows: RenderRows): ReactNode | null {
  switch (p.kind) {
    case "tile": return <Tile p={p} {...props} renderRows={renderRows} />;
    case "note": return <Note p={p} onOpen={props.onOpen} run={props.run} />;
    case "budget": return <Budget p={p} />;
    case "stacked": return <Stacked p={p} />;
    case "lanes": return <Lanes p={p} />;
    case "bars": return <Bars p={p} onOpen={props.onOpen} />;
    case "compare": return <Compare p={p} />;
    case "segbars": return <SegBars p={p} onOpen={props.onOpen} />;
    case "cards": return <Cards p={p} onOpen={props.onOpen} run={props.run} />;
    case "events": return <Events p={p} />;
    default: return null;
  }
}
