import { ChevronRight } from "lucide-react";
import { useEffect, useId, type ReactNode } from "react";
import { tally } from "@/components/blocks/dashboard";
import { NoData } from "@/components/blocks/no-data";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Card } from "@/components/ui/card";
import { Said } from "@/components/ui/said";
import { Sheet } from "@/components/ui/sheet";
import { TONE_DOT, TONE_TEXT, usePluginNeeds, type Ink, type PageAsks, type PageDoc, type PageHeadline, type PageList,
  type PageListRow, type PageMeter, type PluginNeed } from "@/lib/plugins";
import { markInk } from "@/lib/inks";
import { longNumber, veryLong } from "@/lib/format";
import { fmt } from "@/lib/numbers";
import { useMe } from "@/lib/queries";
import { share } from "@/lib/scale";
import { KeptScope, KeptScroll, useKeptCard } from "@/lib/places";
import { cn, wrapsWhenLong } from "@/lib/utils";

// The work-queue parts of a summary page (contract v1, section 4, "Work queue parts"):
// a big serif headline, one row per agent with a segmented bar, the questions card whose Open shows
// the tool's own Needs you items in a pop-up card, and short lists (Running now, Up next). Any
// tool may send them. Every word and number comes from the tool; the console only draws it.

const INKS: Ink[] = ["accent", "pink", "blue", "teal", "muted"];
/** A named ink as a CSS colour; an unknown name is muted, never a guess. */
export const inkColour = (ink?: string) => markInk(INKS.includes(ink as Ink) ? ink! : "muted");

/** The big serif line in its tone (amber when something waits), with the plain line under it. */
export function Headline({ h }: { h: PageHeadline }) {
  const tone = h.tone || "ok";
  return (
    <div className="flex flex-col gap-1" data-testid="headline">
      <p className={cn("headline-text flex items-center gap-3 font-serif text-[30px] font-medium leading-tight tracking-[-0.01em] sm:text-[38px]",
        tone === "ok" || tone === "idle" ? "text-fg" : TONE_TEXT[tone])}>
        <span className={cn("size-3 shrink-0 rounded-full", TONE_DOT[tone])} aria-hidden />
        <span className="min-w-0"><Said text={h.text} /></span>
      </p>
      {h.line && <p className="headline-line ps-6 text-[15px] text-muted"><Said text={h.line} /></p>}
    </div>
  );
}

/** A row of segments, one per slot, the used ones in the row's ink. Past 24 slots, or with part of a slot, it is one plain bar.
 *  With no reading there is no bar at all: an empty one would say 0. */
export function Segments({ value, of, ink, label }: { value: number | null; of: number | null; ink?: string; label: string }) {
  if (value === null || of === null) return <span className="flex-1 text-caption text-muted" data-testid="meter-none">No reading</span>;
  const n = Math.max(0, of), v = Math.max(0, value);
  const colour = inkColour(ink);
  const aria = { role: "meter", "aria-label": `${label}: ${fmt(value)} of ${fmt(of)}`, "aria-valuenow": v, "aria-valuemin": 0, "aria-valuemax": Math.max(n, v) };
  // Past 24 slots, or more in use than 24 (a tool's 1e9 of 4), one plain bar: never a segment per unit.
  if (n > 24 || v > 24 || !Number.isInteger(n) || !Number.isInteger(v)) {
    return (
      <div {...aria} className="h-3 flex-1 overflow-hidden rounded-[4px] bg-line-2/70">
        <div className="h-full rounded-[4px]" style={{ width: `${n > 0 ? share(v, n) ?? 0 : 100}%`, background: colour }} />
      </div>
    );
  }
  const total = Math.max(n, v);
  return (
    <div {...aria} className="flex flex-1 gap-1">
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={cn("h-3 max-w-8 flex-1 rounded-[4px]", i >= v && "bg-line-2/70", i >= n && "outline outline-1 outline-warn")}
          style={i < v ? { background: colour } : undefined} />
      ))}
    </div>
  );
}

/** One row per agent: its name in its ink, the segmented bar, "2 of 4", and a small line under it. */
export function MeterRows({ meters }: { meters: PageMeter[] }) {
  return (
    <ul className="flex flex-col gap-3" aria-label="Slots">
      {meters.map((m) => (
        <li key={m.key} className="flex flex-col gap-1">
          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 sm:grid-cols-[minmax(6.5rem,9rem)_minmax(3rem,1fr)_auto]">
            <span className="inline-flex min-w-0 items-center gap-2 font-medium max-sm:col-span-2">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: inkColour(m.ink) }} aria-hidden />
              <span className="truncate max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]">{m.label}</span>
            </span>
            <Segments value={m.value} of={m.of} ink={m.ink} label={m.label} />
            <span className={cn("meter-num whitespace-nowrap font-serif text-[22px] font-medium leading-none tabular-nums",
              m.tone === "attention" ? "text-warn" : m.tone === "broken" ? "text-crit" : "text-fg", veryLong(fmt(m.value)) && "text-[15px]")}>
              {fmt(m.value)}{m.of !== null && <span className="ms-1 font-sans text-[13px] font-normal text-muted">of {fmt(m.of)}</span>}
            </span>
          </div>
          {m.context && <span className={cn("ps-[1.125rem] text-caption", m.tone === "attention" ? "text-warn" : "text-muted")}><Said text={m.context} /></span>}
        </li>
      ))}
    </ul>
  );
}

/** The Needs you items in a pop-up card, answered there exactly as on Home: one tool's (`plugin`), else every tool's. The
 *  questions card and the "N needs you" beside a tool page's title open it. */
export function QuestionsSheet({ open, onOpenChange, title, plugin, pluginName, renderNeed }: {
  open: boolean; onOpenChange: (open: boolean) => void; title: string; plugin?: string; pluginName: string;
  renderNeed: (need: PluginNeed) => ReactNode;
}) {
  const me = useMe();
  const needs = usePluginNeeds(me.data);
  // A tool that did not answer is not a tool with nothing to ask: the feed names the ones it could not read.
  const quiet = !!plugin && (needs.data?.not_answering || []).includes(pluginName);
  const failure = useFailure("needs", needs) || (quiet ? new Error(`${pluginName} did not answer, so its questions are not known just now.`) : null);
  const items = (needs.data?.items || []).filter((n) => !plugin || n.plugin === plugin);
  const starting = !!plugin && (needs.data?.starting || []).includes(pluginName);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={title}>
      {open && <KeptScroll />}
      {!!failure && <ReadProblem error={failure} again={needs.refetch} asking={needs.isFetching} tone={quiet ? "warn" : undefined} />}
      {(!needs.data || starting) && !failure && <Waiting what="the questions" tool={pluginName} />}
      {needs.data && !failure && !starting && items.length === 0 && (
        <p className="text-muted">{plugin ? `${pluginName} lists nothing to answer here just now. Home's Needs you has everything that waits for you.` : "Nothing needs you just now."}</p>
      )}
      {items.length > 0 && (
        // A link in a question may lead to another tab of the same tool, where this card would stay open.
        <ul className="-mx-5 -my-2 divide-y divide-line" aria-label="Questions" onClick={(e) => { if ((e.target as Element).closest?.("a")) onOpenChange(false); }}>
          {items.map((n) => <li key={`${n.plugin}/${n.id}`}>{renderNeed(n)}</li>)}
        </ul>
      )}
    </Sheet>
  );
}

/** The questions card: amber with "Open ›" when anything waits; Open lists the tool's own Needs you items in a
 *  pop-up card, answered there exactly as on Home. */
export function AsksCard({ asks, looks = "", plugin, pluginName, renderNeed }: {
  asks: PageAsks; /** What the Health checks card of the same page says when a check needs a look. */ looks?: string; plugin: string; pluginName: string;
  renderNeed: (need: PluginNeed) => ReactNode;
}) {
  const [open, setOpen] = useKeptCard<boolean>("asks", false, (v) => v === true);
  const id = useId();
  const me = useMe();
  const needs = usePluginNeeds(me.data);
  const has = (asks.count ?? 0) > 0, count = fmt(asks.count);
  // Back may open the card again after the last question was answered. Shut for good, so a later question doesn't open it by itself.
  useEffect(() => { if (open && !has) setOpen(false); }, [open, has, setOpen]);
  const tone = asks.tone || (has ? "attention" : "ok");
  // The tool's own line may say that nothing needs the person: not beside a check that needs a look.
  const amber = !has && !!looks, line = amber ? `No question waits. Health checks: ${looks}.` : asks.line;
  const body = (
    <>
      <span className={cn("asks-num font-serif text-[40px] font-medium leading-none tabular-nums", has ? TONE_TEXT[tone] : "text-muted", longNumber(count) && "text-[24px]", veryLong(count) && "text-[16px]")}>{count}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="font-medium">{asks.title}</b>
        {line && <span id={id} className="text-caption text-muted"><Said text={line} /></span>}
      </span>
      {has && <span className={cn("inline-flex items-center whitespace-nowrap font-medium", TONE_TEXT[tone])}>Open<ChevronRight className="rtl:-scale-x-100 size-4" aria-hidden /></span>}
    </>
  );
  const box = cn("flex w-full items-center gap-4 rounded-card border px-4 py-3 text-start",
    amber || (has && tone === "attention") ? "border-warn/60 bg-warn-soft" : has && tone === "broken" ? "border-crit/60 bg-crit-soft" : "border-line bg-panel");
  return (
    <>
      {has ? (
        <button type="button" className={cn(box, "touch-44 hover:brightness-[1.03]")} onClick={() => { setOpen(true); void needs.refetch(); }}
          aria-label={`${count} ${asks.title}: open`} aria-describedby={asks.line ? id : undefined}>{body}</button>
      ) : <div className={box}>{body}</div>}
      <KeptScope name="asks"><QuestionsSheet open={open && has} onOpenChange={setOpen} title={`${count} ${asks.title}`} plugin={plugin} pluginName={pluginName} renderNeed={renderNeed} /></KeptScope>
    </>
  );
}

/** One short list: "bars" draws a solid left bar in each row's ink (Running now), "dots" a dotted one with the
 *  row's side word on the right (Up next). A row with "open" opens its detail in a pop-up card. */
export function ShortList({ list, onOpen }: { list: PageList; onOpen: (row: PageListRow) => void }) {
  const dots = list.style === "dots";
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label={list.title}>
      <h2 className="card-label">{list.title}</h2>
      {list.rows.length === 0 ? <NoData className="py-0" said={list.empty} why="Nothing here just now." /> : (
        <ul className={cn("flex flex-col", dots ? "gap-1" : "gap-2")}>
          {list.rows.map((r) => {
            const inner = (
              <>
                <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:flex-col max-sm:items-start max-sm:gap-0.5">
                <div className="min-w-0 flex-1 max-sm:w-full">
                  <div className={cn("truncate max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]", dots ? "text-[14px]" : "font-medium")} title={r.title}>{r.title}</div>
                  {(r.line || r.flag) && (
                    <div className="truncate text-caption text-muted max-sm:whitespace-normal">
                      <Said text={r.line} />
                      {r.flag && <em className={cn("line-gap ms-2 not-italic font-medium", TONE_TEXT[r.flag.tone] || "text-muted")}><Said text={r.flag.label} /></em>}
                    </div>
                  )}
                </div>
                {r.side && <span className={cn("shrink-0 whitespace-nowrap text-caption text-faint", wrapsWhenLong(r.side) && [wrapsWhenLong(r.side), "sm:max-w-[30%]"])}><Said text={r.side} /></span>}
                </div>
                {r.open && <ChevronRight className="rtl:-scale-x-100 size-4 shrink-0 text-muted" aria-hidden />}
              </>
            );
            const edge = { borderInlineStartColor: dots ? markInk(INKS.includes(r.ink as Ink) ? r.ink! : "line-2").replace("))", ") / .6)") : inkColour(r.ink) };
            const cls = cn("flex min-w-0 items-center gap-3 border-s-[3px] py-1.5 ps-3 pe-1 text-start",
              dots ? "border-dotted" : "border-solid");
            return (
              <li key={r.key} data-ink={r.ink || "muted"}>
                {r.open ? (
                  <button type="button" className={cn(cls, "touch-44 w-full rounded-e-[8px] hover:bg-panel-2/60")} style={edge} onClick={() => onOpen(r)}>{inner}</button>
                ) : <div className={cls} style={edge}>{inner}</div>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Every work-queue part of a page, laid out as one board: the headline across the top; the questions
 *  card and the agent rows on the left; the lists on the right (one column on a phone). With `layout: "column"`
 *  everything stays in one column at every width: questions, agent rows, then the lists. */
export function QueueParts({ doc, plugin, pluginName, renderNeed, renderDetail }: {
  doc: PageDoc; plugin: string; pluginName: string;
  renderNeed: (need: PluginNeed) => ReactNode;
  renderDetail: (source: string, close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useKeptCard<{ open?: string; title: string } | null>("row", null,
    (v) => typeof v === "object" && typeof (v as { open?: unknown }).open === "string" && typeof (v as { title?: unknown }).title === "string");
  const left = !!(doc.asks || doc.meters?.length);
  const checks = tally(doc.checks || []);
  const lists = doc.lists || [];
  // layout "column" (contract section 4): every part in one column, top to bottom, at every width.
  const column = doc.layout === "column";
  // layout "display": two halves side by side, from a tablet held upright on.
  const tablet = doc.layout === "display";
  return (
    <>
      {doc.headline && <Headline h={doc.headline} />}
      {(left || lists.length > 0) && (
        <Card className={cn("grid gap-6 p-5", tablet && "md:grid-cols-2", !column && "lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]")} data-testid="queue-parts"
          data-layout={column ? "column" : tablet ? "display" : "halves"}>
          {left && (
            <div className="flex min-w-0 flex-col gap-5">
              {doc.asks && <AsksCard asks={doc.asks} looks={checks.bad ? checks.words : ""} plugin={plugin} pluginName={pluginName} renderNeed={renderNeed} />}
              {!!doc.meters?.length && <MeterRows meters={doc.meters} />}
            </div>
          )}
          {lists.length > 0 && (
            <div className={cn("flex min-w-0 flex-col gap-5", !left && !column && "lg:col-span-2")}>
              {lists.map((l) => <ShortList key={l.key} list={l} onOpen={(r) => setOpen({ open: r.open, title: r.title })} />)}
            </div>
          )}
        </Card>
      )}
      <Sheet open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title={open?.title || "Detail"}>
        {open?.open && <KeptScope name="row"><KeptScroll />{renderDetail(open.open, () => setOpen(null))}</KeptScope>}
      </Sheet>
    </>
  );
}

