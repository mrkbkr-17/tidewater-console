import { cantShow, UPDATE_MAY_HELP } from "@/lib/cant-show";
import { isObj } from "@/lib/shape";
import { Timeline24 } from "@/components/blocks/timeline";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, ExternalLink, Hourglass, Loader2, Lock, PanelTop, ShieldCheck } from "lucide-react";
import { Fragment, memo, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useInRouterContext, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { Grid, Loading, Problem } from "@/components/blocks/page-head";
import { EXPECTED, NO_PLAN, NoData } from "@/components/blocks/no-data";
import { AccessCard } from "@/components/blocks/access-card";
import { fieldsInside, InsidePick, isCards, NoteBox, PickCards, StepList, WillWont } from "@/components/blocks/pick-cards";
import { pagePoll } from "@/lib/running";
import { putQuery } from "@/lib/query-page";
import { FoldedFact, show } from "@/components/blocks/folded-fact";
import { AddChoice, asSaid, CONTROL_H, Choice, FORM_BUTTONS, Field, Full, Help, NeedsLook, PairRows, SearchChoice, Wrong, inputClass, inSentence, keyless, ownAnswer, sendRows, sentence, startRows, type OwnBox, type PairRow, type TagPart } from "@/components/blocks/form-kit";
import { AskFirst, awayNow, CalmName, FIX_AT, FixBox, holds, misfit, missingIn, onTop, ownOpen, ownTrouble, pickedHelp, PromiseLine, RowLock, rowsOff, SettledRow, useLeaving, type AskedTag, type Fix, type Trouble } from "@/components/blocks/form-calm";
import { FieldHelp } from "@/components/blocks/help-card";
import { asksTags, fromList, noValue, tagPart, tagsTrouble, useTagKit } from "@/components/blocks/tag-part";
import { anyValue, askTrouble, ruleOf, valuePicks, type TagKit } from "@/lib/tags";
import { FieldSteps, stepsSource } from "@/components/blocks/field-steps";
import { FilesView } from "@/components/blocks/files-view";
import { PickCard, TimesFields, TimesPlan } from "@/components/blocks/times-part";
import { ManyLists, ManyNone, ManyOff, ManyResult } from "@/components/blocks/many-parts";
import { CalmPlan, typeWords } from "@/components/blocks/plan-calm";
import { PlanWays, RefusalWays, WayDone } from "@/components/blocks/plan-ways";
import { MeterBar } from "@/components/blocks/meter-bar";
import { type Ask, Bold, PagedBar, PagedCount, PagedFoot, saysTheSame, usePagedCard } from "@/components/blocks/paged-list";
import { ListCard } from "@/components/blocks/tiles";
import { DayHead, FROM_ROW } from "@/components/blocks/day-rows";
import { ListDownload } from "@/components/blocks/list-download";
import { columnsOf, ListFoot, ListTable, sortList, useListSort } from "@/components/blocks/list-table";
import { RowActions, RowTrouble, useLight, type Act, type Light } from "@/components/blocks/row-actions";
import { countLine, haystack, listRows, narrow, NoMatch, nouns, PAGE_ROWS, type Picked, readPicked, SearchBar, ShowMore, wantsSearch } from "@/components/blocks/list-search";
import { fileOf } from "@/lib/list-file";
import { LongTools } from "@/components/blocks/long-list";
import { PagerFoot, PageWays, usePageWays } from "@/components/blocks/page-ways";
import { ListPlace } from "@/components/blocks/page-views";
import { hasSteps, placeNotes } from "@/components/blocks/step-flow";
import { ActivityCard, ChartCard, ChecksCard, StatCard } from "@/components/blocks/dashboard";
import { actionsBeside, factsBeside, WhoPart } from "@/components/blocks/who-part";
import { ToolSteps } from "@/pages/setup/aws/ToolSteps";
import { PickNot, Tick, useSeveral, type Ticks } from "@/components/blocks/several";
import { shares } from "@/lib/scale";
import { CardProblem, LeftOut, ReadProblem, TooLong, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Board } from "@/components/blocks/board";
import { InPop } from "@/components/blocks/board-d";
import { NoneYet } from "@/components/blocks/none-yet";
import { AmountField } from "@/components/blocks/amount-field";
import { OpenFrom, OwnPlace } from "@/components/blocks/own-place";
import { SlowWay } from "@/components/blocks/slow-way";
import { isOwnPage, noneYet, pagePlace, type CameFrom } from "@/lib/own-page";
import { inkColour, QueueParts } from "@/components/blocks/queue-parts";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { FoldedText } from "@/components/ui/folded";
import { SubHead } from "@/components/ui/heading";
import { CopyBox } from "@/components/ui/copy-box";
import { OutLink } from "@/components/ui/out-link";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError, postJson } from "@/lib/api";
import { askPlan, onceStarted } from "@/lib/ask-plan";
import { useMe } from "@/lib/queries";
import { toolPath } from "@/lib/tool-page";
import { isSlow } from "@/lib/why-slow";
import { unsure } from "@/lib/lost";
import { ownSentence, saysNo } from "@/lib/own-words";
import { refusalWords, saysMore } from "@/lib/refusal";
import { sendTabEvent } from "@/lib/tabs";
import { getForm, getPage } from "@/lib/page-shape";
import { Said, Whole } from "@/components/ui/said";
import { Time } from "@/components/ui/time";
import { isDay, toMs, when, zoneName } from "@/lib/format";
import { localTimes } from "@/lib/said-times";
import { TONE_DOT as DOT, actionVariant, cleanHelpLink, cleanPlanAnswer, cutList, formApi, linkUrl, pageApi, settingsPath, setupPath, TONE, usePlugins, type Action, type BoardRow, type Fact, type FieldDef, type FormChip, type FormWhen, type GroupLock, type HelpCardDef, type PageDoc, type PageFilter, type PageLink, type PageRow, type PlanAnswer, type PluginTone } from "@/lib/plugins";
import { cn, wrapsWhenLong } from "@/lib/utils";
import { BACK_WORDS, forgetDraft, keepDraft, keptDraft, same, useDraft, useHere, useOnScreen } from "@/lib/drafts";
import { useToast } from "@/shell/toast";
import { SAMPLE } from "@/shell/sample-words";
import { busyPoll, busyWords, originBusy, type Origin } from "@/lib/busy";
import { digits, fmt, noReading, readTyped } from "@/lib/numbers";
import { useOnce } from "@/lib/once";
import { focusWrong } from "@/lib/focus";
import { KeptScope, KeptScroll, useForgetKept, useKept, useKeptCard } from "@/lib/places";
import { OPERATE_PLACE } from "@/lib/menu-places";
import { plainPlan, timesAmong, timesForm, timesNow, timesPlan } from "@/lib/times";
import { otherNotes, readDone, readMany, type ForTicked, type ManyDone } from "@/lib/several-form";
import { backOf, waysOf, type Back, type Way } from "@/lib/plan-ways";
import { reachForm, unasked } from "@/lib/reach";
import { isName } from "@/lib/paste";
import { LINE_MAX, MAX_ADDRESS, shorten } from "@/lib/limits";
import { sayPlace } from "@/lib/long-list";

// The four page kinds a plug-in sends (summary, list, detail, form), drawn with the console's own parts, and the
// one way a plug-in changes anything: plan, the person's confirm, apply (contract v1, sections 4 to 6).

/** Lines without the indent they all share (a tool's exact calls come indented for a terminal). */
const dedent = (lines: string[]) => {
  const n = Math.min(...lines.filter((l) => l.trim()).map((l) => l.length - l.trimStart().length));
  return Number.isFinite(n) && n > 0 ? lines.map((l) => l.slice(Math.min(n, l.length - l.trimStart().length))) : lines;
};

/** Whether a plan's answer says what would change. */
const planned = (s?: string | string[]) => !!(Array.isArray(s) ? s.join("") : s)?.trim();


/** Presses an action; `from` says where (a page or a row), so a plan card can hold its confirm while that is busy. */
export type Run = (a: Action, from?: Origin) => void;

/** The turning wheel beside busy words. For people who ask for less motion it is a still hourglass instead, since a
 *  wheel that does not turn reads as a broken one; the words beside it say what waits. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span className="inline-flex shrink-0" aria-hidden data-testid="spinner">
      <Loader2 className={cn("size-3.5 shrink-0 animate-spin motion-reduce:hidden", className)} data-motion="turning" />
      <Hourglass className={cn("hidden size-3.5 shrink-0 motion-reduce:inline-block", className)} data-motion="still" />
    </span>
  );
}

/** A short toast when something that was busy has settled ("Warehouse: Running."), while its page is open. Its mark is the tool's own
 *  tone; a status with none gets the tick only when its words do not say no ("Failed"). */
export function useSettled(items: { key: string; title: string; words: string | null; status?: string; tone?: PluginTone }[]) {
  const toast = useToast();
  const before = useRef<Map<string, string>>(new Map());
  const sig = useMemo(() => JSON.stringify(items.map((i) => [i.key, i.words, i.status])), [items]);
  useEffect(() => {
    const now = new Map<string, string>();
    for (const i of items) {
      if (i.words) now.set(i.key, i.words);
      else if (before.current.has(i.key)) {
        const said = i.tone ? TONE[i.tone] : saysNo(i.status || "") ? "warn" : "ok";
        toast(`${i.title}: ${sentence(i.status || "settled")}`, said === "muted" ? "info" : said);
      }
    }
    before.current = now;
  }, [sig]); // eslint-disable-line react-hooks/exhaustive-deps
}

function Details({ children }: { children?: string }) {
  if (!children) return null;
  return <div className="mt-0.5 font-mono text-[11.5px] text-muted [overflow-wrap:anywhere]"><Whole text={children} /></div>;
}

/** Whether a tool's apply answer says which steps it took, even if it took none. */
const listsCalls = (result: unknown) => Array.isArray((result as { calls?: unknown } | null | undefined)?.calls);

/** The steps a tool reports in its apply answer ({calls: [{operation, ok, error}]}), if it reports them. */
function calls(result: unknown): { operation: string; ok: boolean; error?: string }[] {
  const list = (result as { calls?: unknown } | null)?.calls;
  if (!Array.isArray(list)) return [];
  return list.filter((c) => c && typeof c === "object").map((c) => ({
    operation: String((c as Record<string, unknown>).operation ?? ""), ok: (c as Record<string, unknown>).ok === true,
    error: (c as Record<string, unknown>).error ? String((c as Record<string, unknown>).error) : undefined,
  }));
}

/** A failed or refused change in plain words; the technical part stays under Details. */
export function failedWords(r: { status: string; message?: string; result?: unknown }): string {
  const nested = (r.result as { message?: unknown } | null | undefined)?.message;
  const own = ownSentence(r.message) ?? ownSentence(nested);
  const errors = calls(r.result).map((c) => c.error || "").join(" ");
  const done = calls(r.result).filter((c) => c.ok).length;
  const tail = done ? ` ${done === 1 ? "One step" : `${done} steps`} went through before it stopped; see Details.` : " Nothing was changed.";
  // The tool's own sentence says it best (which permission is missing); the console adds only how far it came.
  if (own) return sentence(own) + (done ? tail : "");
  if (/AccessDenied|UnauthorizedOperation|not authorized/i.test(errors + " " + (r.message || "")))
    return "The cloud refused this change: the tool is not allowed to do it yet (a missing permission)." + tail;
  if (/Throttl|SlowDown|RequestLimitExceeded/i.test(errors)) return "The cloud was busy and turned this down. Try again in a minute." + tail;
  // Neither a sentence nor a list of its calls: the console cannot know how far the tool came.
  if (r.status === "failed" || r.status === "error") return "The change did not go through."
    + (listsCalls(r.result) ? tail : " The tool did not say whether anything was changed. Look at the page before you try again.");
  return sentence(r.message || r.status);
}

/** The change is on its way and not finished: the tool says "started", or, as Redshift does today, "held" in its answer and in its
 *  `result` as well. A bare "held" (the before_apply seam sends that) still waits for another step. */
export const hasStarted = (r: { status: string; result?: unknown }) =>
  r.status === "started" || (r.status === "held" && (r.result as { status?: unknown } | null | undefined)?.status === "held");

/** The tool's own words after a change that went through: what it read back, or the answer that was asked for, which may have
 *  several lines. One word ("ok") says less than the console's sentence. */
const doneSaid = (v: unknown): string | null => (typeof v === "string" && /\S\s+\S/.test(v.trim()) ? shorten(v.trim(), LINE_MAX) : null);

/** How a change went, in one sentence. */
export function applyWords(r: { status: string; message?: string; result?: unknown }): string {
  return hasStarted(r) ? ownSentence(r.message) ?? "Started. It is not finished yet; its page shows how it goes."
    : r.status === "not known" ? "The tool sent an answer the console cannot read; open its page to see what changed."
    : r.status === "held" ? r.message || "Held: it waits for another step before anything changes."
    : r.status === "done" ? doneSaid(r.message) ?? "Done. Read back after the change: as planned."
    : r.status === "differs" ? "Made, but the read-back differs from the plan. Open it to see what."
    : failedWords(r);
}

// ---------------------------------------------------------------- summary

/** Its tool waits for its setup step, so an empty page does not fill in by itself: the page names the step, or (for a person
 *  who cannot run setup, who gets no button) the server marked it from the tool's status. */
export const notOn = (doc: PageDoc) => !!(doc.setup_step || doc.not_set_up) || [doc.line, doc.empty].some((s) => !!s && CANNOT_CONNECT.test(s));
/** A tool with no way to connect yet says so in its own words, on the page's line or in `empty`; its page does not fill in by itself. */
const CANNOT_CONNECT = /\bcan(?:['’]t|not) connect to AWS\b/i;

/** On a list, a row of nothing but cards (more things, each with its own button) goes under the list; a note or numbers stay above it. */
const isUnder = (r: BoardRow) => !!r?.under || (!!r?.panels?.length && r.panels.every((p) => p.kind === "cards"));
/** A board with at least one panel the console can draw (a newer tool's unknown kinds are left out). */
const hasPanels = (doc: PageDoc) => (doc.board || []).some((r) => (r?.panels || []).length > 0);

/** The last parts of a summary page, side by side where there is room: the health checks and what happened lately. */
function ChecksAndActivity({ doc }: { doc: PageDoc }) {
  const checks = doc.checks || [], activity = doc.activity || [];
  return checks.length > 0 || activity.length > 0 ? (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      {checks.length > 0 && <ChecksCard checks={checks} />}
      {activity.length > 0 && <ActivityCard events={activity} />}
    </div>
  ) : null;
}

/** Draws a tool's summary page: its board, or the headline, cards, lists, meters, charts, checks and activity it sends. */
export function SummaryView({ doc, plugin = "", pluginName = "This tool", run, none, ranked }: {
  doc: PageDoc; plugin?: string; pluginName?: string; run?: Run;
  /** A part of the console's own, after the page's ranked list, or last without one. */
  ranked?: ReactNode;
  /** Said in place of the usual words when the page has no part to draw (an agent's page, whose runs are elsewhere). */
  none?: { why: string; next: string };
}) {
  // The agent rows show the same numbers as the split bar, so a page with meters draws only the rows.
  // The status bar's parts as shares of their sum (a part below 0 counts as none; no sum past the largest number).
  const widths = shares((doc.bar || []).map((b) => b.value ?? 0));
  const total = doc.meters?.length ? 0 : widths.reduce((a, b) => a + b, 0);
  // The parts are named with their numbers also when all are 0 or not known, and there is no bar to draw.
  const parts = doc.meters?.length ? [] : doc.bar || [];
  const charts = doc.charts || [];
  if (hasPanels(doc)) return <div className="flex flex-col gap-4"><LeftOut doc={doc} /><BoardView doc={doc} plugin={plugin} run={run} ranked={ranked} /></div>;
  const blank = !doc.headline && !doc.asks && !doc.meters?.length && !doc.lists?.length && !doc.cards?.length && !parts.length
    && !doc.timeline?.lanes?.length && !charts.length && !doc.checks?.length && !doc.activity?.length;
  return (
    <div className="flex flex-col gap-4">
      {doc.example && <span><StatusPill tone="muted">{SAMPLE.word}</StatusPill></span>}
      {!blank && <LeftOut doc={doc} />}
      {blank && (doc.board?.length || doc.leftOut
        ? <NoData box why={cantShow("This page")} next={UPDATE_MAY_HELP} />
        : <NoData box said={doc.empty} why={none?.why || `${pluginName} has nothing to show on this page yet.`} next={none?.next || (notOn(doc) ? null : EXPECTED)} />)}
      <QueueParts doc={doc} plugin={plugin} pluginName={pluginName}
        renderNeed={(n) => <PluginNeedItem need={n} />}
        renderDetail={(source, close) => <DetailLoader plugin={plugin} source={source} run={(a, f) => { close(); run?.(a, f); }} back={close} to="the page" />} />
      <Grid min={180}>
        {(doc.cards || []).map((c, i) => <StatCard key={i} c={c} />)}
      </Grid>
      {parts.length > 0 && (
        <Card className="p-4">
          {total > 0 && <div className="flex h-2.5 overflow-hidden rounded-full bg-panel-2" role="img"
            aria-label={parts.map((b) => `${b.label}: ${b.value === null ? "no reading" : fmt(b.value)}`).join(", ")}>
            {parts.map((b, i) => <span key={i} className={DOT[b.tone] || "bg-muted"} style={{ width: `${widths[i]}%` }} />)}
          </div>}
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-caption text-muted">
            {parts.map((b, i) => (
              <li key={i} className="inline-flex min-w-0 max-w-full items-center gap-1.5 [overflow-wrap:anywhere] [&>*]:shrink-0">
                <span className={cn("size-2 rounded-full", DOT[b.tone] || "bg-muted")} aria-hidden />{b.label}
                <span className="font-mono text-fg">{fmt(b.value)}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {(doc.timeline?.lanes || []).length > 0 && <Timeline24 lanes={doc.timeline!.lanes} totals={doc.timeline!.totals} title={doc.timeline!.title} />}
      {charts.length > 0 && (
        <div className="grid gap-4 lg:grid-cols-2">{charts.map((c) => <ChartCard key={c.key} chart={c} />)}</div>
      )}
      <ChecksAndActivity doc={doc} />
      {ranked}
    </div>
  );
}

/** An open card as it is kept for Back and a reload: which of the tool's pages it shows, and its title. */
const isCard = (v: unknown) => !!v && typeof v === "object" && typeof (v as { source?: unknown }).source === "string" && typeof (v as { title?: unknown }).title === "string";

/** A summary page with a dashboard board: the board, then the health checks and recent activity below
 *  it (never above). A panel's page button opens that page in a pop-up card; its plan button starts the plan. */
function BoardView({ doc, plugin, run, ranked }: { doc: PageDoc; plugin: string; run?: Run; ranked?: ReactNode }) {
  const [open, setOpen] = useKeptCard<{ source: string; title: string } | null>("card", null, isCard);
  return (
    <div className="flex flex-col gap-4">
      {doc.example && <span><StatusPill tone="muted">{SAMPLE.word}</StatusPill></span>}
      <Board rows={doc.board || []} plugin={plugin} run={run} ranked={ranked} onOpen={(source, title) => setOpen({ source, title })} />
      <ChecksAndActivity doc={doc} />
      <Sheet wide open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title={open?.title || ""}>
        {open && <KeptScope name="card"><KeptScroll /><DetailLoader plugin={plugin} source={open.source} run={(a, f) => { setOpen(null); run?.(a, f); }} back={() => setOpen(null)} to="the page" /></KeptScope>}
      </Sheet>
    </div>
  );
}

// ---------------------------------------------------------------- list

/** On an empty list whose page has a main button that opens a form: that button is where to start. */
const startWith = (doc: PageDoc) => {
  const a = (doc.actions || []).find((x) => x.form && x.primary);
  return a && `Press “${a.label}” at the top of the page to start.`;
};

/** What to do about an empty list, in the tool's words; the part it names leads to its own page in Settings. */
function EmptyNext({ plugin, next: { text, link } }: { plugin: string; next: NonNullable<PageDoc["empty_next"]> }) {
  const at = link ? text.indexOf(link) : -1;
  if (!link || at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<Link className="text-accent underline" to={settingsPath(plugin)}>{link}</Link>{text.slice(at + link.length)}</>;
}

/** Characters of an address kept free for the search box: SEARCH_MAX letters, each up to nine once encoded, and what else is in it. */
const ROOM_FOR_WORDS = 2_000;

interface RowProps { filters: PageFilter[]; open: (r: PageRow) => void; act: Act; light: Light; ticks?: Ticks }

/** The rows shown. Not drawn again while a letter typed in the search box has not changed which they are. */
const ListRows = memo(function ListRows({ title, rows, ...rest }: RowProps & { title: string; rows: PageRow[] }) {
  return <ul aria-label={title}>{rows.map((r, i) => (
    <Fragment key={r.key}>
      {r.day && r.day.key !== rows[i - 1]?.day?.key && <DayHead day={r.day} />}
      <ListRow r={r} {...rest} />
    </Fragment>
  ))}</ul>;
});

/** One row; one that stays while the list is narrowed around it is not drawn again. */
const ListRow = memo(function ListRow({ r, filters, open, act, light, ticks }: RowProps & { r: PageRow }) {
  const busy = busyWords(r), side = r.day?.clock || r.side;
  const inner = (
    <>
      {r.ink && <span className="w-[3px] self-stretch rounded-full" style={{ background: inkColour(r.ink) }} data-ink={r.ink} aria-hidden />}
      {!r.rich && <span className={cn("size-2 shrink-0 rounded-full", DOT[r.tone] || "bg-muted")} aria-hidden />}
      {/* On a phone the words take the whole width: long ones wrap, and the side word goes under them. */}
      <div className="flex min-w-0 flex-1 items-center gap-3 max-sm:flex-col max-sm:items-start max-sm:gap-1">
      <div className="min-w-0 flex-1 max-sm:w-full">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="truncate font-medium max-sm:whitespace-normal max-sm:[overflow-wrap:anywhere]" title={r.title}>{saysTheSame(r.parts, r.title) ? <Bold parts={r.parts} /> : r.title}</span>
          {r.rich && !busy && r.status && <StatusPill tone={TONE[r.tone]}>{localTimes(r.status)}</StatusPill>}
          {r.rich?.figures?.map((f, i) => (
            <span key={i} className="text-caption text-muted">{f.label} <b className="font-mono text-fg">{fmt(f.value)}</b></span>
          ))}
        </div>
        <div className={cn("text-caption text-muted", !r.rich && "truncate max-sm:whitespace-normal")}>
          {busy ? <span className="inline-flex items-center gap-1 align-middle" role="status" aria-label={busy}><Spinner />{busy}</span> : !r.rich && <Said text={r.status} />}
          {r.line && <span className="text-faint">{r.status && !r.rich ? " · " : ""}<bdi><Said text={r.line} /></bdi></span>}
          {r.flag && <em className={cn("line-gap ms-2 not-italic font-medium", r.flag.tone === "attention" ? "text-warn" : r.flag.tone === "broken" ? "text-crit" : r.flag.tone === "ok" ? "text-ok" : "text-muted")}><Said text={r.flag.label} /></em>}
        </div>
        {r.rich?.facets?.map((key) => {
          const v = r.facets?.[key];
          if ((typeof v !== "string" && typeof v !== "number") || noReading(v)) return null;
          return <span key={key} className="me-3 inline-block max-w-full text-caption text-muted">
            {filters.find((f) => f.key === key)?.label || key} <span className="text-fg">{typeof v === "number" ? digits(v) : <Said text={v} />}</span>
          </span>;
        })}
        <PickNot r={r} ticks={ticks} />
        <Details>{r.details}</Details>
      </div>
      {side && <span className={cn("shrink-0 whitespace-nowrap text-caption text-faint", wrapsWhenLong(side) && [wrapsWhenLong(side), "sm:max-w-[30%]"])}><Said text={side} /></span>}
      </div>
    </>
  );
  return (
    <li {...(r.from && FROM_ROW)} className={cn("flex items-center gap-2 border-t border-line pe-[18px]", r.from && "bg-accent-soft shadow-[inset_3px_0_0_rgb(var(--accent))]", (r.action || r.actions?.length) && "max-sm:flex-col max-sm:items-stretch max-sm:pb-2", ticks?.on.has(r.key) && "bg-accent-soft")}>
      {ticks && <Tick r={r} ticks={ticks} className="ms-[18px] max-sm:mt-3" />}
      {r.open ? (
        <button type="button" onClick={() => open(r)}
          className="touch-44 flex min-w-0 flex-1 items-center gap-3 px-[18px] py-3 text-start hover:bg-panel-2/60 focus-visible:-outline-offset-2 [li:last-child_&]:focus-visible:rounded-bl-[calc(var(--radius-card)-1px)]">
          {inner}<ChevronRight className="rtl:-scale-x-100 size-4 shrink-0 text-muted" aria-hidden />
        </button>
      ) : <div className="flex min-w-0 flex-1 items-center gap-3 px-[18px] py-3">{inner}</div>}
      {r.actions?.length ? <RowActions r={r} act={act} light={light} className="max-sm:ms-4" /> : r.action && (
        <Button size="sm" variant={actionVariant(r.action, "default")} className={cn("max-sm:ms-4", wrapsWhenLong(r.action.label) && "sm:max-w-[30%]")} disabled={!!busy} aria-busy={!!busy || undefined} title={busy ? `${busy}: waits until it settles` : undefined}
          onClick={() => act(r, r.action!)}>
          {busy && <Spinner />}{r.action.label}
        </Button>
      )}
    </li>
  );
});

/** The count above a list. A table says it at its foot, so above it the count is only heard, until a search or a filter is on. */
const Count = ({ doc, found, all }: { doc: PageDoc; found: number; all: number }) => doc.paged ? <PagedCount doc={doc} paged={doc.paged} /> :
  <span aria-live="polite" className={cn(!!doc.columns?.length && found === all && "sr-only")}>{countLine(doc, found, all)}</span>;

/** Whether a list's rows open as pages of their own (contract section 4, "One row as a page of its own"; item-page.tsx draws them). */
export const opensPages = (doc?: PageDoc) => doc?.kind === "list" && doc.rows_as === "page";
/** Kept with the step of the browser's history that a press on a row made: Back is then the list as it was left. */
export const FROM_LIST = { fromList: true };

/** Draws a tool's list page on its tab: search, filters and sort (kept in the address), the rows, their buttons, and the card or page a row opens. */
export function ListView({ plugin, doc, run, source, reading = false, ask, boardFirst }: { plugin: string; doc: PageDoc; run: Run; source?: string; /** A page of its own under a row (under-page.tsx): every panel stands over the list, small cards too, and they say what an empty list means. */ boardFirst?: boolean;
  /** A list in pages: how the tab asks for another part of it, and whether that is on its way. */ ask?: Ask; reading?: boolean }) {
  // A row's card; a page link opened from it takes its place (with Back), never a second card on top.
  const [stack, setStack] = useKeptCard<{ source: string; title: string; wide?: boolean }[]>("card", [], (v) => Array.isArray(v) && v.every(isCard));
  const [params, setParams] = useSearchParams();
  const toast = useToast();
  const top = stack[stack.length - 1];
  // "Back to" the page before in the card: that page is where it was left; the one left is forgotten, as a card closed is.
  const forget = useForgetKept();
  const backOne = () => { forget(`card>${stack.length}`); setStack(stack.slice(0, -1)); };
  const rows = useMemo(() => listRows(doc), [doc.rows]); // eslint-disable-line react-hooks/exhaustive-deps
  // Search and filters (contract section 4, "Search and filters"): kept in the address so a link or Back keeps them.
  // A long list is searched and paged by its tool (contract section 4, "Long lists"): what it sent is drawn as it is.
  const ways = usePageWays(), long = ways ? doc.long : undefined;
  const filters = useMemo(() => (long ? [] : doc.filters || []), [doc.filters, long]);
  const q = params.get("q") || "";
  // The address is new with each letter typed; the picks in it stay the same object until a pick changes, or every letter
  // would narrow and draw the list once more.
  const picks = readPicked(params, filters), picksAre = JSON.stringify(picks);
  const picked = useMemo(() => picks, [picksAre]); // eslint-disable-line react-hooks/exhaustive-deps
  const hay = useMemo(() => rows.map(haystack), [rows]);
  const lookFor = useDeferredValue(long ? "" : q);
  const found = useMemo(() => narrow(rows, hay, lookFor, picked), [rows, hay, lookFor, picked]);
  const [limit, setLimit] = useKept("rows", PAGE_ROWS, (v) => typeof v === "number" && v >= PAGE_ROWS);
  // Other words or filters start from the top of the list; the same ones (a row's link, the list read again) keep its length.
  const asked = JSON.stringify([lookFor, picked]), askedFor = useRef(asked);
  useEffect(() => {
    if (askedFor.current === asked) return;
    askedFor.current = asked;
    setLimit(PAGE_ROWS);
  }, [asked, setLimit]);
  // Columns (contract section 4, "Row buttons and columns"): sorted over all rows found, then cut to those drawn.
  const columns = useMemo(() => (doc.columns?.length ? columnsOf(doc) : null), [doc]);
  const { sort: sortPicked, setSort } = useListSort(`${plugin}:${source || doc.title}`, columns || [], rows);
  const sort = long ? null : sortPicked;
  const sorted = useMemo(() => (columns ? sortList(found, columns, sort) : found), [columns, found, sort]);
  const shown = useMemo(() => sorted.slice(0, limit), [sorted, limit]);
  const several = useSeveral(plugin, source, doc, rows, { found: sorted, shown, run }), quiet = several.quiet;
  useSettled(useMemo(() => rows.filter((r) => !quiet.has(r.key)).map((r) => ({ key: r.key, title: r.title, words: busyWords(r), status: r.status, tone: r.tone })), [rows, quiet]));
  // A list narrowed by its address (Ctrl K, a link) always has the box, so it says why it is short and can be cleared; once
  // there it stays, or it would go from under the person who empties it.
  const narrowed = !!q || Object.keys(picked).length > 0;
  const [boxed, setBoxed] = useState(narrowed);
  if (narrowed && !boxed) setBoxed(true);
  const searching = wantsSearch(doc) || boxed;
  // From the address as it is now, not as last drawn: two changes in one press (Clear all), or a filter picked right after the
  // last letter, each kept only the second.
  const change = (fn: (p: URLSearchParams) => void) => setParams(() => {
    const p = new URLSearchParams(window.location.search);
    fn(p);
    return p;
  }, { replace: true });
  const setQ = (v: string) => change((p) => (v ? p.set("q", v) : p.delete("q")));
  const pick = (key: string, next: (was: string[]) => string[]) => {
    const p = new URLSearchParams(window.location.search), was = p.getAll(`f.${key}`), vals = next(was);
    p.delete(`f.${key}`);
    for (const v of vals) p.append(`f.${key}`, v);
    // A reload or a link of an address over the limit is refused, so a pick that would make one is not taken.
    if (vals.length > was.length && window.location.pathname.length + p.toString().length > MAX_ADDRESS - ROOM_FOR_WORDS) {
      toast("That is as much as one filter address can hold, so it was not added. Remove a pick, or search for a word instead.", "warn");
      return;
    }
    setParams(p, { replace: true });
  };
  const clear = () => change((p) => { p.delete("q"); for (const f of filters) p.delete(`f.${f.key}`); });
  // ?open=<row key> opens that row's card (Ctrl K finds a row and lands here); closing it drops the word.
  const openKey = params.get("open");
  useEffect(() => {
    if (!openKey) return;
    const r = rows.find((x) => x.key === openKey);
    if (r?.open && stack[0]?.source !== r.open) setStack([{ source: r.open, title: r.title }]);
  }, [openKey, rows]); // eslint-disable-line react-hooks/exhaustive-deps
  // A link to a record that is not in the list says so. The list on the
  // screen may be older than the record (Ctrl K has just found it), so it is read once more before saying so.
  const qc = useQueryClient();
  const readAgain = () => (source ? qc.refetchQueries({ queryKey: ["plugins", plugin, "page", source], exact: true }) : Promise.resolve());
  const missing = !!openKey && !rows.some((x) => x.key === openKey) && !(long && ways?.reading);
  const [lookedFor, setLookedFor] = useState<string | null>(null);
  useEffect(() => {
    if (!missing) return;
    let here = true;
    void readAgain().then(() => { if (here) setLookedFor(openKey); });
    return () => { here = false; };
  }, [missing, openKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // Back to the address without it closes the card again.
  const hadKey = useRef(openKey);
  useEffect(() => {
    if (hadKey.current && !openKey) setStack([]);
    hadKey.current = openKey;
  }, [openKey]);
  // In a list in pages a link of a card can lead to this same list with other picks: the card then makes room for it.
  const step = useLocation().key, stepWas = useRef(step), inPages = !!doc.paged;
  useEffect(() => {
    if (inPages && stepWas.current !== step && stack.length) setStack([]);
    stepWas.current = step;
  }, [step, inPages]); // eslint-disable-line react-hooks/exhaustive-deps
  const toPage = (key: string) => {
    const p = new URLSearchParams(window.location.search);
    p.set("open", key);
    setParams(p, { state: FROM_LIST });
  };
  const opener = useContext(OpenFrom);
  const setOpen = (o: { source: string; title: string } | null) => {
    if (o && opener) return opener(o.source, o.title);
    setStack(o ? [{ source: o.source, title: o.title }] : []);
    // The page of a long list that the link's row is on stays on the screen.
    if (!o && openKey) change((p) => (long ? sayPlace(p, doc) : p.delete("open")));
  };
  // The rows get the same two functions for as long as the list is there, so a letter typed does not draw them all again;
  // each calls what the last drawing of the page gave.
  const now = useRef({ setOpen, toPage, asPage: opensPages(doc), run, source });
  useLayoutEffect(() => { now.current = { setOpen, toPage, asPage: opensPages(doc), run, source }; });
  const openRow = useCallback((r: PageRow) => (now.current.asPage ? now.current.toPage(r.key) : now.current.setOpen({ source: r.open!, title: r.title })), []);
  const actOn = useCallback<Act>((r, a) => {
    const { run, source } = now.current;
    run(a, source ? { source, row: r.key } : undefined);
  }, []);
  const { light, trouble, clear: clearTrouble } = useLight(plugin, source, actOn);
  const board = hasPanels(doc) ? doc.board || [] : [], below = boardFirst ? (r: BoardRow) => !!r?.under : isUnder, above = board.filter((r) => !below(r)), under = board.filter(below);
  return (
    <>
      {missing && !top && (lookedFor !== openKey ? <p className="text-muted" role="status">Looking for what the link opens…</p> : (
        <Card className="flex flex-col items-start gap-3 p-5" data-testid="record-missing">
          <div role="alert">
            <h2 className="font-medium">Not in this list</h2>
            <p className="mt-1 text-muted [overflow-wrap:anywhere]">The link opens “{openKey!.length > 80 ? Array.from(openKey!).slice(0, 80).join("") + "…" : openKey}”, which is not here. It may have been removed or renamed.</p>
          </div>
          <Button onClick={() => setOpen(null)}>Back to {doc.title}</Button>
        </Card>
      ))}
      {above.length > 0 && <Board rows={above} plugin={plugin} run={run} onOpen={(source, title) => setOpen({ source, title })} />}
      {trouble && <RowTrouble trouble={trouble} clear={clearTrouble} />}
      {noneYet(doc) ? <NoneYet plugin={plugin} doc={doc} onOpen={(source, title) => setOpen({ source, title })} run={run} /> : <ListCard title={long?.title || doc.title} className="list-cards" sub={!long && rows.length > 0 && <Count doc={doc} found={found.length} all={rows.length} />}
        right={long && ways?.reading ? <span className="text-caption text-muted" role="status">Reading…</span> : doc.file && <ListDownload plugin={plugin} file={doc.file} noun={nouns(doc)} {...fileOf(doc, found.length, rows.length, lookFor, picked)} />}>
        {long && <LongTools doc={doc} long={long} q={q} />}
        {doc.paged && ask && <PagedBar doc={doc} paged={doc.paged} at={source || doc.paged.source} ask={ask} />}
        {searching && !long && !doc.paged && rows.length > 0 && <SearchBar doc={doc} q={q} setQ={setQ} picked={picked} pick={pick} clear={clear} rows={rows} />}
        {several.over}
        {rows.length === 0 ? <div className="px-[18px] pb-4"><NoData box said={doc.empty} why={`The tool has no ${doc.noun ? nouns(doc).many : "rows"} to list yet.`} next={doc.empty_next ? <EmptyNext plugin={plugin} next={doc.empty_next} /> : notOn(doc) || boardFirst ? null : startWith(doc) || EXPECTED} /></div>
          : found.length === 0 ? <NoMatch doc={doc} q={lookFor} picked={picked} clear={clear} /> : (
          columns ? <ListTable doc={doc} columns={columns} rows={shown} sort={sort} setSort={setSort} open={openRow} act={actOn} light={light} ticks={several.ticks} still={!!long} />
            : <ListRows title={doc.title} rows={shown} filters={filters} open={openRow} act={actOn} light={light} ticks={several.ticks} />
        )}
        <ShowMore left={found.length - shown.length} press={() => setLimit(limit + PAGE_ROWS)} className="border-t border-line px-[18px] py-3" />
        {doc.paged && ask ? <PagedFoot paged={doc.paged} ask={ask} reading={reading} /> : found.length > 0 && (long ? <PagerFoot pager={long.pager} total={long.matched} className="border-t border-line px-[18px] py-3" />
          : <ListFoot shown={shown.length} all={rows.length} sum={doc.sum} rows={found} />)}
      </ListCard>}
      {several.bar}
      {several.card}
      {under.length > 0 && <Board rows={under} plugin={plugin} run={run} onOpen={(source, title) => setOpen({ source, title })} />}
      <Sheet open={!!top} onOpenChange={(o) => !o && setOpen(null)} title={top?.title || "Detail"} wide={!!top?.wide}>
        {stack.length > 1 && (
          <button type="button" onClick={backOne}
            className="touch-44 -mt-1 mb-3 inline-flex items-center gap-1 text-caption font-medium text-accent hover:underline">
            <ChevronLeft className="rtl:-scale-x-100 size-4" aria-hidden />Back to {stack[stack.length - 2].title}
          </button>
        )}
        {top && <KeptScope name="card"><KeptScope name={String(stack.length)}><KeptScroll /><DetailLoader key={top.source} plugin={plugin} source={top.source} run={(a, f) => { setOpen(null); run(a, f); }}
          openPage={(l) => setStack([...stack, { source: l.open!, title: l.label, wide: true }])}
          to={stack.length > 1 ? stack[stack.length - 2].title : doc.title}
          back={() => {
            if (stack.length > 1) return backOne();
            setOpen(null);
            void readAgain();  // the row that led here is likely gone too
          }} /></KeptScope></KeptScope>}
      </Sheet>
    </>
  );
}

/** `back` leaves a card whose record is gone, for the place `to` names. A card has no page of its own to change (page-ways.tsx). */
export function DetailLoader(props: Parameters<typeof CardPage>[0]) {
  return <PageWays.Provider value={null}><CardPage {...props} /></PageWays.Provider>;
}

function CardPage({ plugin, source, run, openPage, back, to }: { plugin: string; source: string; run: Run; openPage?: (l: PageLink) => void; back: () => void; to: string }) {
  // A files page opens its folders in its own place; the one before stays on the screen until the next is there.
  const [folder, setFolder] = useState<{ from: string; at: string } | null>(null);
  const inside = folder?.from === source, at = inside ? folder.at : source;
  const url = pageApi(plugin, at);
  const q = useQuery({ queryKey: ["plugins", plugin, "page", at], enabled: !!url, retry: false,
    queryFn: () => getPage(url!), refetchInterval: pagePoll,
    placeholderData: (before: PageDoc | undefined) => (inside && before?.kind === "files" ? before : undefined) });
  const failure = useFailure(at, q);
  if (!url) return <Problem error={new Error("This row opens an address the console does not follow.")} />;
  if (failure && inside) return <CardProblem error={failure} again={q.refetch} asking={q.isFetching} back={() => setFolder(null)} to="the first folder" />;
  if (failure) return <CardProblem error={failure} again={q.refetch} asking={q.isFetching} back={back} to={to} />;
  if (!q.data) return <Waiting what="this page" />;
  if (q.data.kind === "files") return <FilesView doc={q.data} plugin={plugin} source={at} open={(to) => setFolder({ from: source, at: to })} reading={q.isPlaceholderData} />;
  const own = isOwnPage(q.data);
  if (q.data.kind === "list") {
    const rows = <CardList doc={q.data} run={run} plugin={plugin} openPage={openPage} source={source} />;
    // One that stands beside a tab (a second row of tabs, or a list in pages) goes there; another long one is a page of its own.
    const card = own ? <OwnPlace plugin={plugin} source={source}>{rows}</OwnPlace> : rows;
    return q.data.paged || q.data.views || q.data.links?.some((l) => l.key?.startsWith("view-")) ? <ListPlace plugin={plugin} source={source} doc={q.data}>{card}</ListPlace> : card;
  }
  const detail = <DetailView doc={q.data} run={run} plugin={plugin} openPage={openPage} source={source} lead />;
  return own ? <OwnPlace plugin={plugin} source={source}>{detail}</OwnPlace> : detail;
}

/** The rows of a list on a card of its own that are drawn at a time. */
const OWN_ROWS = 25;

/**
 * A list page inside a pop-up card: the same rows, search and filters as on a tab. What is typed and picked stays in the
 * card, not in the address, which belongs to the page behind it. A row's own card takes the list's place, with Back.
 */
export function CardList({ doc: sent, run, plugin, openPage, source: from, own = false }: { doc: PageDoc; run: Run; plugin: string; openPage?: (l: PageLink) => void; source: string;
  /** On a card of its own under a page (own-lists.tsx): its sentence stands in the card, and its rows come a page at a time. */ own?: boolean }) {
  const { doc, at: source, ask, reading, failure, again, asking } = usePagedCard(plugin, from, sent);
  const [stack, setStack] = useState<{ source: string; title: string }[]>([]);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Picked>({});
  const [limit, setLimit] = useState(PAGE_ROWS);
  const rows = useMemo(() => listRows(doc), [doc.rows]); // eslint-disable-line react-hooks/exhaustive-deps
  const hay = useMemo(() => rows.map(haystack), [rows]);
  const filters = useMemo(() => doc.filters || [], [doc.filters]);
  useSettled(useMemo(() => rows.map((r) => ({ key: r.key, title: r.title, words: busyWords(r), status: r.status, tone: r.tone })), [rows]));
  const lookFor = useDeferredValue(q);
  const found = useMemo(() => narrow(rows, hay, lookFor, picked), [rows, hay, lookFor, picked]);
  const columns = useMemo(() => (doc.columns?.length ? columnsOf(doc) : null), [doc]);
  const { sort, setSort } = useListSort(`${plugin}:${source}`, columns || [], rows);
  const sorted = useMemo(() => (columns ? sortList(found, columns, sort) : found), [columns, found, sort]);
  const [turned, setTurned] = useState(0), at = Math.min(turned, Math.max(0, Math.ceil(sorted.length / OWN_ROWS) - 1)) * OWN_ROWS;
  const shown = useMemo(() => (own ? sorted.slice(at, at + OWN_ROWS) : sorted.slice(0, limit)), [sorted, limit, own, at]);
  const look = (v: string) => { setQ(v); setLimit(PAGE_ROWS); setTurned(0); };
  const pick = (key: string, next: (was: string[]) => string[]) => { setPicked((p) => ({ ...p, [key]: next(Object.hasOwn(p, key) ? p[key] : []) })); setLimit(PAGE_ROWS); setTurned(0); };
  const clear = () => { look(""); setPicked({}); };
  const busy = busyWords(doc);
  // In a card only a row that says so stands under the list (`under`).
  const board = hasPanels(doc) ? doc.board || [] : [], above = board.filter((r) => !r?.under), under = board.filter((r) => r?.under);
  const go = (to: { source: string; title: string }) => (openPage ? openPage({ key: to.source, label: to.title, open: to.source }) : setStack((s) => [...s, to]));
  // The rows keep the same two functions, so a letter typed does not draw them all again.
  const now = useRef({ go, run, source });
  useLayoutEffect(() => { now.current = { go, run, source }; });
  const openRow = useCallback((r: PageRow) => now.current.go({ source: r.open!, title: r.title }), []);
  const actOn = useCallback<Act>((r, a) => now.current.run(a, { source: now.current.source, row: r.key }), []);
  const { light, trouble, clear: clearTrouble } = useLight(plugin, source, actOn);
  const top = stack[stack.length - 1];
  if (top) {
    const before = stack.length > 1 ? stack[stack.length - 2].title : doc.title || "the list";
    const back = () => setStack((s) => s.slice(0, -1));
    return (
      <div className="flex flex-col items-stretch gap-3">
        <button type="button" onClick={back} className="touch-44 -mt-1 inline-flex items-center gap-1 self-start text-caption font-medium text-accent hover:underline">
          <ChevronLeft className="rtl:-scale-x-100 size-4" aria-hidden />Back to {before}
        </button>
        <SubHead className="font-semibold [overflow-wrap:anywhere]">{top.title}</SubHead>
        <DetailLoader key={top.source} plugin={plugin} source={top.source} run={run} back={back} to={before}
          openPage={(l) => setStack((s) => [...s, { source: l.open!, title: l.label }])} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      {((doc.example && !own) || busy) && (
        <div className="flex flex-wrap gap-2">
          {busy && <span className="inline-flex items-center gap-1.5" data-busy="true"><Spinner /><StatusPill tone={TONE[doc.tone || "attention"]}>{busy}</StatusPill></span>}
          {doc.example && !own && <StatusPill tone="muted">{SAMPLE.word}</StatusPill>}
        </div>
      )}
      {doc.line && !own && <p className="break-words"><Said text={doc.line} /></p>}
      <TooLong doc={doc} />
      <LeftOut doc={doc} />
      <PageLinks plugin={plugin} links={doc.links} omittedLinks={doc.omittedLinks} run={run} openPage={openPage} />
      {!!doc.actions?.length && (
        <div className="flex flex-wrap gap-2">
          {doc.actions.map((a) => (
            <Button key={a.key} variant={actionVariant(a, a.primary ? "primary" : "default")} disabled={!!busy} aria-busy={!!busy || undefined}
              title={busy ? `${busy}: waits until it settles` : undefined} onClick={() => run(a, { source })}>{a.label}</Button>
          ))}
        </div>
      )}
      {above.length > 0 && <Board rows={above} plugin={plugin} run={run} onOpen={(source, title) => go({ source, title })} />}
      {trouble && <RowTrouble trouble={trouble} clear={clearTrouble} />}
      {!!failure && <ReadProblem error={failure} again={again} asking={asking} />}
      {!(doc.kind === "summary" && hasPanels(doc)) && <ListCard title={doc.title} className="list-cards" sub={own ? <>{rows.length > 0 && <>{doc.paged ? <PagedCount doc={doc} paged={doc.paged} /> : <span aria-live="polite">{countLine(doc, found.length, rows.length)}</span>}. </>}<Said text={doc.line} /></>
        : rows.length > 0 && <Count doc={doc} found={found.length} all={rows.length} />}
        right={doc.file && <ListDownload plugin={plugin} file={doc.file} noun={nouns(doc)} {...fileOf(doc, found.length, rows.length, lookFor, picked)} />}>
        {doc.paged && <PagedBar doc={doc} paged={doc.paged} at={source} ask={ask} />}
        {wantsSearch(doc) && rows.length > 0 && <SearchBar doc={doc} q={q} setQ={look} picked={picked} pick={pick} clear={clear} rows={rows} />}
        {rows.length === 0 ? <div className="px-[18px] pb-4"><NoData box said={doc.empty} why={`The tool has no ${doc.noun ? nouns(doc).many : "rows"} to list yet.`} next={doc.empty_next ? <EmptyNext plugin={plugin} next={doc.empty_next} /> : notOn(doc) ? null : startWith(doc) || EXPECTED} /></div>
          : found.length === 0 ? <NoMatch doc={doc} q={lookFor} picked={picked} clear={clear} />
          : columns ? <ListTable doc={doc} columns={columns} rows={shown} sort={sort} setSort={setSort} open={openRow} act={actOn} light={light} />
          : <ListRows title={doc.title} rows={shown} filters={filters} open={openRow} act={actOn} light={light} />}
        {!own && <ShowMore left={found.length - shown.length} press={() => setLimit(limit + PAGE_ROWS)} className="border-t border-line px-[18px] py-3" />}
        {doc.paged ? <PagedFoot paged={doc.paged} ask={ask} reading={reading} /> : own ? <PagedFoot paged={{ source, filters: [], total: found.length, from: at + 1, to: at + shown.length, previous: at ? "back" : undefined, next: at + shown.length < found.length ? "on" : undefined }}
          ask={(way) => setTurned(at / OWN_ROWS + (way === "on" ? 1 : -1))} reading={false} />
          : found.length > 0 && <ListFoot shown={shown.length} all={rows.length} sum={doc.sum} rows={found} />}
      </ListCard>}
      {under.length > 0 && <Board rows={under} plugin={plugin} run={run} onOpen={(source, title) => go({ source, title })} />}
    </div>
  );
}

// ---------------------------------------------------------------- detail

/** Runs `run` when the console's address moves on; not as the page is drawn, which would close a card that has just come back. */
function OnMove({ run }: { run: () => void }) {
  const step = useLocation().key, was = useRef(step);
  useEffect(() => {
    if (was.current === step) return;
    was.current = step;
    run();
  }, [step, run]);
  return null;
}

/**
 * A page's link buttons (contract section 4, "Links and copy boxes"): `url` opens another site in a new window
 * (rel noopener, so it cannot reach back into the console); `open` shows another of the tool's pages in a pop-up
 * card on top. A link the console would not follow is left out.
 */
export function PageLinks({ plugin, links, omittedLinks, run, openPage }: {
  plugin: string; links?: PageLink[]; omittedLinks?: boolean; run?: Run;
  /** Inside a pop-up card: show an `open` page in place of this one (the card keeps a Back link) instead of on top. */
  openPage?: (l: PageLink) => void;
}) {
  const routed = useInRouterContext(), ways = usePageWays();
  const shown = (links || []).filter(l => l?.label?.trim() && (
    l.open === undefined ? linkUrl(l.url) : l.url === undefined && pageApi(plugin, l.open)
  ));
  // Kept by the page it opens; a link the tool no longer sends is not opened again.
  const [open, setOpen] = useKeptCard<{ open: string; label: string } | null>("link", null,
    (v) => shown.some((l) => l.open !== undefined && l.open === (v as { open?: unknown }).open) && typeof (v as { label?: unknown }).label === "string");
  // One that leads to a tab (a list in pages) leaves no card behind.
  const close = useCallback(() => setOpen(null), [setOpen]);
  const warning = (omittedLinks || shown.length !== (links?.length ?? 0)) &&
    <Problem tone="warn" error={new Error("The tool sent links the console cannot open. Those links were left out.")} />;
  if (!shown.length) return warning || null;
  return (
    <>
      {routed && <OnMove run={close} />}
      {warning}
      <ul className="flex flex-wrap gap-2" aria-label="Links">
        {shown.map((l, n) => {
          const href = linkUrl(l.url);
          return (
            <li key={l.key || n} className="flex min-w-0 flex-col">
              {href ? (
                <OutLink href={href} title={l.details}
                  className="touch-44 inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-line bg-panel px-3 text-[13px] font-medium hover:bg-panel-2">
                  {l.label}<ExternalLink className="size-3.5 text-muted" aria-hidden /><span className="sr-only"> (opens in a new window)</span>
                </OutLink>
              ) : l.in_place && ways && l.settings ? (
                <Button asChild title={l.details}><Link to={settingsPath(plugin)}>{l.label}</Link></Button>
              ) : l.in_place && ways?.to?.(l.open!) ? (
                <Button asChild title={l.details}><Link to={ways.to(l.open!)!}>{l.label}</Link></Button>
              ) : l.in_place && ways?.to?.(l.open!) === "" ? (
                <Button type="button" title={l.details} aria-disabled={ways.asking === l.open || undefined} aria-busy={ways.asking === l.open || undefined} onClick={() => ways.inPlace(l.open!)}>{l.label}</Button>
              ) : (
                <Button type="button" title={l.details} aria-busy={(l.in_place && ways?.asking === l.open) || undefined}
                  onClick={() => (openPage ? openPage(l) : l.in_place && ways ? ways.inPlace(l.open!) : setOpen({ open: l.open!, label: l.label }))}>
                  {l.label}{!(l.in_place && ways) && <PanelTop className="size-3.5 text-muted" aria-hidden />}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      <Sheet wide open={open !== null} onOpenChange={(o) => !o && setOpen(null)} title={open?.label || ""}>
        {open && <KeptScope name="link"><KeptScroll /><DetailLoader plugin={plugin} source={open.open} run={(a, f) => { setOpen(null); run?.(a, f); }} back={() => setOpen(null)} to="the page" /></KeptScope>}
      </Sheet>
    </>
  );
}

/** The way to one of the tool's own setup steps, in the same window, named by the step's title (docs/tool-steps.md). A
 *  step the tool does not have (any more) gives no button. */
export function SetupStepButton({ plugin, step, size, variant = "primary" }: { plugin: string; step: string; size?: "sm"; variant?: "primary" | "default" }) {
  const tool = usePlugins(useMe().data).data?.plugins.find((p) => p.id === plugin);
  if (tool?.setup_page) return <Button asChild variant={variant} size={size} className="self-start"><Link to={toolPath(plugin)}>Turn on {tool.section?.label || tool.name}</Link></Button>;
  const steps = tool?.setup_steps;
  const to = Array.isArray(steps) ? steps.find((s) => s.id === step) : undefined;
  return to ? <Button asChild variant={variant} size={size} className="self-start"><Link to={setupPath(plugin, to.id)}>{to.title}</Link></Button> : null;
}

/** The way to the page of its tool an item of Needs you leads to. No button when that page has no place here. */
export function NeedPageButton({ need, label, size, variant = "primary" }: { need: import("@/lib/plugins").PluginNeed; label: string; size?: "sm"; variant?: "primary" | "default" }) {
  const tabs = usePlugins(useMe().data).data?.plugins.find((p) => p.id === need.plugin)?.tabs || [];
  const { pathname } = useLocation();
  if (isSlow(need.action?.page)) return <SlowWay plugin={need.plugin} words={label} variant={variant} size={size} className="self-start" aria-label={`${label}: ${need.title}`} />;
  const to = need.action?.page ? pagePlace(need.plugin, tabs, need.action.page) : null;
  return to ? <Button asChild variant={variant} size={size} className="self-start"><Link to={to} state={{ before: pathname === "/" ? "Home" : undefined } satisfies CameFrom} aria-label={`${label}: ${need.title}`}>{label}</Link></Button> : null;
}

/** A fact's value in words: a time as the person's own, anything else as sent. */
export function FactValue({ v }: { v: unknown }) {
  if (typeof v !== "string") return <>{show(v)}</>;
  return !isDay(v) && toMs(v) !== null ? <Time at={v} /> : <Said text={show(v)} />;
}

/** `button`: the fact's own action, at its right; a fact with nothing else to say then has no dash. */
export function FactRow({ f, button }: { f: Fact; button?: ReactNode }) {
  if (f.fold) return <FoldedFact f={f} />;
  if (f.copy && (typeof f.value === "object" ? f.value !== null : show(f.value) !== "—")) {
    const text = typeof f.value === "string" ? f.value : typeof f.value === "object" ? JSON.stringify(f.value) : show(f.value); // whole: it is copied
    return (
      <div className="flex flex-col gap-1.5 px-3 py-2.5">
        <dt className="text-caption text-muted">{f.label}</dt>
        <dd className="min-w-0">
          <CopyBox text={text} label={f.label} wrap />
          {f.details && <div className="mt-1 text-caption text-muted">{f.details}</div>}
        </dd>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-3">
      <dt className="w-40 shrink-0 text-caption text-muted">{f.label}</dt>
      <dd className={cn("min-w-0 break-words", button && "flex flex-1 flex-wrap items-center justify-between gap-2")}>
        <div className="min-w-0 break-words">
          {!(button && show(f.value) === "—") && <FactValue v={f.value} />}
          <MeterBar m={f.meter} />
          {f.details && <div className="mt-0.5 break-words text-caption text-muted">{f.details}</div>}
        </div>
        {button}
      </dd>
    </div>
  );
}

/** Consecutive facts with the same `group` in one framed block under its title; facts without one as before. */
export function factBlocks(facts: Fact[]): { group?: string; line?: string; facts: Fact[] }[] {
  const out: { group?: string; line?: string; facts: Fact[] }[] = [];
  for (const f of facts) {
    const last = out[out.length - 1];
    if (last && last.group === f.group) { last.facts.push(f); if (!last.line && f.group_line) last.line = f.group_line; continue; }
    out.push({ group: f.group, line: f.group_line, facts: [f] });
  }
  return out;
}

/** lead: a pop-up card has no page head, so the page's `line` is its first sentence, above the buttons (a tab draws it under
 *  the title instead). A page with `access` is the Who has access card: it stands in place of the status, line, facts, buttons
 *  and details, which stay in the answer for an older console. rest: a page of its own has drawn the status, the facts and the
 *  buttons (item-page.tsx); only what is left is drawn here. */
export function DetailView({ doc, run, plugin = "", openPage, source, lead, rest }: { doc: PageDoc; run: Run; plugin?: string; openPage?: (l: PageLink) => void; source?: string; lead?: boolean; rest?: boolean }) {
  // With `access` drawn nothing of `who` is: not its Check again, nor that its own check is under way.
  const busy = doc.access && doc.who?.progress ? null : busyWords(doc);
  useSettled(rest ? [] : [{ key: "page", title: doc.title || "It", words: busy, status: doc.status, tone: doc.tone }]);
  // `who` says the facts and holds some of the actions; what it does not is drawn as ever: a fact on its own above it, one of a group below.
  // `access` is drawn in place of the facts, the actions and `who`, so a page that sends both shows one card.
  const access = doc.access, who = access ? undefined : doc.who, steps = access ? undefined : doc.steps, facts = access || steps ? [] : factsBeside(doc), actions = access ? [] : actionsBeside(doc);
  // With `steps` the note says how it goes, so the status and the facts, which say it for an older console, are not drawn.
  const note = !access && typeof doc.note === "object" ? doc.note : undefined;
  if (doc.aws_steps && !access) return (
    <div className="flex flex-col gap-4">
      {doc.example && <div><StatusPill tone="muted">{SAMPLE.word}</StatusPill></div>}
      <ToolSteps doc={doc.aws_steps} plugin={plugin} source={source} />
    </div>
  );
  const again = doc.who?.check_again?.open, links = again ? doc.links?.filter((l) => l.open !== again) : doc.links;
  const act = (a: Action) => run(a, source ? { source } : undefined);
  const factButton = (f: Fact) => f.action && (
    <Button size="sm" className="shrink-0" variant={f.action.confirm_name ? "danger" : actionVariant(f.action, "default")} disabled={!!busy || !!f.action.not_now}
      aria-busy={!!busy || undefined} title={busy ? `${busy}: waits until it settles` : f.action.not_now} onClick={() => act(f.action!)}>{f.action.label}</Button>
  );
  const framed = (list: Fact[]) => factBlocks(list).map((b, i) => (
    <section key={`${b.group || "-"}-${i}`} aria-label={b.group} data-group={b.group || undefined} className="flex flex-col gap-1.5">
      {b.group && (
        <div>
          <SubHead className="card-label">{b.group}</SubHead>
          {b.line && <p className="mt-0.5 text-caption text-muted"><Said text={b.line} /></p>}
        </div>
      )}
      <dl className="divide-y divide-line rounded-tile border border-line">
        {b.facts.map((f, n) => <FactRow key={`${f.label}-${n}`} f={f} button={factButton(f)} />)}
      </dl>
    </section>
  ));
  // Panels under the facts of a card (contract section 4, "Long lists"); they say more than `history`, which is for an older console.
  const board = !access && !!openPage && hasPanels(doc);
  // Steps come before the facts: where it stopped is what the card is opened for.
  const panels = board ? placeNotes(doc.board!) : [], flow = panels.filter(hasSteps), others = panels.filter((r) => !hasSteps(r));
  const drawn = (rows: BoardRow[]) => rows.length > 0 && <InPop.Provider value><Board rows={rows} plugin={plugin} run={run} onOpen={(open, label) => openPage!({ key: open, label, open })} /></InPop.Provider>;
  const blank = !busy && !access && !who && !board && !note && !steps?.length && !(lead && doc.line) && !doc.facts?.length && !doc.charts?.length && !doc.history?.length && !doc.actions?.length && !doc.links?.length && !doc.setup_step
    && !doc.omittedLinks && !doc.details && !doc.leftOut;
  return (
    <div className="flex flex-col gap-4 empty:hidden">
      {blank && <NoData box said={doc.empty} why={doc.status ? "The tool sent nothing more than this status." : "The tool has no details to show here yet."} next={notOn(doc) ? null : EXPECTED} />}
      {((!rest && ((doc.status && !access && !steps) || busy)) || doc.example) && (
        <div className="flex flex-wrap gap-2">
          {!rest && busy && <span className="inline-flex items-center gap-1.5" data-busy="true"><Spinner /><StatusPill tone={TONE[doc.tone || "attention"]}>{busy}</StatusPill></span>}
          {!rest && !busy && !access && !steps && doc.status && <StatusPill tone={TONE[doc.tone || "idle"]}>{localTimes(doc.status)}</StatusPill>}
          {doc.example && <StatusPill tone="muted">{SAMPLE.word}</StatusPill>}
        </div>
      )}
      {lead && !access && doc.line && <p className="break-words">{saysTheSame(doc.parts, doc.line) ? <Bold parts={doc.parts} /> : <Said text={doc.line} />}</p>}
      {note && <NoteBox note={note} plugin={plugin} live={!!steps} />}
      {steps && <StepList steps={steps} />}
      <TooLong doc={doc} />
      <LeftOut doc={doc} />
      {doc.setup_step && <SetupStepButton plugin={plugin} step={doc.setup_step} />}
      {access && <AccessCard access={access} held={!!busy} lost={!!doc.tooLong || !!doc.leftOutIn?.access} act={act} />}
      <PageLinks plugin={plugin} links={links} omittedLinks={doc.omittedLinks} run={run} openPage={openPage} />
      {drawn(flow)}
      {!rest && framed(who ? facts.filter((f) => !f.group) : facts)}
      {who && <WhoPart doc={doc} who={who} plugin={plugin} source={source} held={!!busy} act={act}
        facts={(list) => <dl className="divide-y divide-line">{list.map((f, n) => <FactRow key={`${f.label}-${n}`} f={f} button={factButton(f)} />)}</dl>} />}
      {!rest && who && framed(facts.filter((f) => f.group))}
      {(doc.charts || []).map((c) => <ChartCard key={c.key} chart={c} />)}
      {drawn(others)}
      {!board && !!doc.history?.length && (
        <section>
          <SubHead className="card-label mb-1.5">History</SubHead>
          <ul className="text-[13px]">
            {doc.history.map((h, n) => <li key={n} className="py-1"><Time at={h.at} className="text-muted" /> · <Said text={h.what} /></li>)}
          </ul>
        </section>
      )}
      {!rest && !!actions.length && (
        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          {actions.map((a) => (
            <Button key={a.key} variant={a.confirm_name ? "danger" : actionVariant(a, a.primary ? "primary" : "default")} disabled={!!busy} aria-busy={!!busy || undefined}
              onClick={() => act(a)}>{a.label}</Button>
          ))}
          {busy && <p className="flex basis-full items-center gap-1.5 text-caption text-muted" role="status"><Spinner />{sentence(busy)} These buttons come back when it settles.</p>}
        </div>
      )}
      {!access && <Details>{doc.details}</Details>}
    </div>
  );
}

// ---------------------------------------------------------------- form

type Values = Record<string, unknown>;

/** A field's suggestion from its template: each {key} becomes that field's value (empty when it has none). */
export function fillSuggest(template: string, values: Values, keys: Set<string>): string {
  return template.replace(/\{([a-z0-9_-]+)\}/gi, (_, k: string) => {
    if (!keys.has(k)) return "";
    const v = values[k];
    return v === undefined || v === null || v === false ? "" : Array.isArray(v) ? v.join("-") : String(v);
  });
}

/** The suggestion in parts: a part with `empty` is a field still blank, drawn as its grey stand-in word. */
export function suggestParts(template: string, values: Values, fields: FieldDef[]): { text: string; empty?: boolean }[] {
  const byKey = new Map(fields.map((f) => [f.key, f]));
  const out: { text: string; empty?: boolean }[] = [];
  let at = 0;
  for (const m of template.matchAll(/\{([a-z0-9_-]+)\}/gi)) {
    if (m.index! > at) out.push({ text: template.slice(at, m.index) });
    at = m.index! + m[0].length;
    const f = byKey.get(m[1]);
    if (!f) continue;
    const text = fillSuggest(m[0], values, new Set([f.key]));
    out.push(text ? { text } : { text: standIn(varied(f, values)), empty: true });
  }
  if (at < template.length) out.push({ text: template.slice(at) });
  return out;
}

/** A blank field's stand-in in the name preview: its placeholder, else its label as one lowercase word. */
function standIn(f: FieldDef): string {
  return (f.placeholder || f.label).trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || f.key;
}

/** The choices the other field's current answer hides (`hide` of the `vary` entry), as text; none when that would leave nothing
 *  to pick, or when the field follows itself. */
function hiddenNow(f: FieldDef, values: Values): Set<string> {
  if (!f.vary || f.vary.field === f.key || (f.kind !== "choice" && f.kind !== "choices")) return new Set();
  const hide = new Set((f.vary.values?.[String(values[f.vary.field] ?? "")]?.hide || []).map(String));
  return (f.choices || []).some((c) => !hide.has(String(c.value))) ? hide : new Set();
}

/** A text field's `help_typed` with what is typed in it; none while nothing is typed. */
const typedHelp = (f: FieldDef, v: unknown): string | undefined => {
  const typed = f.kind === "text" && typeof v === "string" ? v.trim() : "";
  return typed && f.help_typed?.includes("{answer}") ? f.help_typed.split("{answer}").join(typed) : undefined;
};

/** The field as drawn now: its `vary` entry for the other field's current answer replaces label, help, placeholder, and the
 *  choices it hides are left out. */
export function varied(f: FieldDef, values: Values): FieldDef {
  const v = f.vary?.values?.[String(values[f.vary.field] ?? "")];
  if (!v) return f;
  const hide = hiddenNow(f, values);
  return { ...f, label: v.label ?? f.label, help: v.help ?? f.help, help_typed: v.help ? undefined : f.help_typed, placeholder: v.placeholder ?? f.placeholder,
    required: v.required ?? f.required, ...(v.allow_other === false ? { allow_other: false } : {}), ...(hide.size ? { choices: f.choices!.filter((c) => !hide.has(String(c.value))) } : {}) };
}

/** The value a varying field starts with for an answer: that answer's `default`, else the field's own. */
function variedDefault(f: FieldDef, answer: unknown): unknown {
  const v = f.vary?.values?.[String(answer ?? "")];
  return v && "default" in v ? v.default ?? "" : f.default ?? "";
}

/** Fields that follow another field's answer: when it changes, each one still holding the old answer's starting
 *  value (the person has not changed it) takes the new answer's. */
function followAnswers(fields: FieldDef[], before: Values, after: Values): Values {
  const out = { ...after };
  for (const f of fields) {
    if (!f.vary || before[f.vary.field] === after[f.vary.field]) continue;
    const was = variedDefault(f, before[f.vary.field]);
    if ((out[f.key] ?? "") === (was ?? "")) out[f.key] = variedDefault(f, after[f.vary.field]);
  }
  return out;
}

/** An own answer the field cannot hold now (`allow_other: false` of the `vary` entry). */
const ownShut = (f: FieldDef, v: unknown, values: Values) => !!f.allow_other && varied(f, values).allow_other === false && !emptyValue(f, v)
  && !(f.choices || []).some((c) => String(c.value) === String(v));

/** No field holds a choice that is hidden now, not even one the person picked: a pick goes to the entry's starting value, or to
 *  nothing when that is hidden too; of several picks the hidden ones go. A single choice left is the answer, as it is drawn.
 *  One field can hide another's choice and that one a third's, so it is read again until nothing changes. `but` is the field
 *  being answered, left alone. */
function withoutHidden(fields: FieldDef[], values: Values, but?: string): Values {
  let out = values;
  for (let n = 0; n < fields.length; n++) {
    let changed = false;
    for (const f of fields) {
      if (f.key === but) continue;
      const hide = hiddenNow(f, out);
      const v = out[f.key], shut = ownShut(f, v, out);
      if (!hide.size && !shut) continue;
      let to = v;
      if (Array.isArray(v)) { if (v.some((x) => hide.has(String(x)))) to = v.filter((x) => !hide.has(String(x))); }
      else {
        const now = varied(f, out);
        if (shut || hide.has(String(v ?? "")) || (isFixed(now) && noAnswer(now, v, out))) {
          const start = startOf(now, variedDefault(f, out[f.vary!.field]));
          to = hide.has(String(start)) ? "" : start;
        }
      }
      if (to !== v) { out = { ...out, [f.key]: to }; changed = true; }
    }
    if (!changed) break;
  }
  return out;
}

/** Fills every suggested field the person has not typed in, from the other fields' current values. */
function withSuggestions(fields: FieldDef[], values: Values, typed: Set<string>): Values {
  // A field that is not asked now (a calm form's `only_when`) is no part of a suggestion.
  const away = awayNow(fields, values);
  const keys = new Set(fields.map((f) => f.key).filter((k) => !away.has(k)));
  const out = { ...values };
  for (const f of fields) if (f.suggest && !typed.has(f.key)) out[f.key] = fillSuggest(f.suggest, values, keys);
  return out;
}

/** Paragraphs, and steps, drawn in a field's help card; the rest are counted. */
const HELP_LINES_MAX = 50;
/** Characters of a row's own line (`untouched`): it stands in one line of a card. */
const ROW_LINE_MAX = 300;
const KINDS = new Set(["text", "number", "choice", "choices", "check", "list", "hidden"]);

/** What a field says about tags (contract section 4, "Tags from the one list"); nothing for a field that is no list of tags. */
const tagsOf = (f: Record<string, unknown>, kind: string): Pick<FieldDef, "source" | "was" | "skip" | "tags"> => {
  const on = f.source === "tags" && kind === "list" && f.pairs === true, was = f.was;
  return { source: on ? "tags" : undefined, tags: undefined, skip: on && Array.isArray(f.skip) ? f.skip.filter((k): k is string => typeof k === "string") : undefined,
    was: on && was && typeof was === "object" && !Array.isArray(was) ? Object.fromEntries(Object.entries(was).filter((x): x is [string, string] => typeof x[1] === "string")) : undefined };
};
/** A form's fields as the console can draw them: each an object
 *  with a key and a label in words, a key once (the first wins); choices that are words or numbers, or objects with
 *  a value that is one; help, placeholder and the like only when they are words. A field the console does not know
 *  how to draw is a text box. Anything else is left out, so one odd field never stops the form. `calm`: the form has that
 *  look, and its fields may carry the names only it reads. */
export function cleanFields(raw: unknown, calm = false): FieldDef[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: FieldDef[] = [];
  const words = (v: unknown) => (typeof v === "string" ? shorten(v) : undefined);
  const plain = (v: unknown) => typeof v === "string" || typeof v === "boolean" || (typeof v === "number" && Number.isFinite(v));
  const start = (v: unknown) => (Array.isArray(v) ? v.filter(plain) : plain(v) ? v : undefined);
  const when = (v: unknown): FormWhen | undefined => (isObj(v) && typeof v.field === "string" && Array.isArray(v.values) ? { field: v.field, values: v.values.filter((x) => typeof x === "string" || typeof x === "number") } : undefined);
  const rowOf = (v: unknown): FieldDef["row"] => {
    if (!isObj(v) || typeof v.key !== "string" || !words(v.label)) return undefined;
    const off = when(v.off), line = isObj(v.off) ? words(v.off.line) : undefined;
    const says = isObj(v.says) && isObj(v.says.values) ? { other: words(v.says.other),
      values: Object.assign(Object.create(null), Object.fromEntries(Object.entries(v.says.values).filter(([, x]) => words(x)).map(([k, x]) => [k, words(x)]))) } : undefined;
    const untouched = typeof v.untouched === "string" && v.untouched.trim() ? shorten(v.untouched.trim(), ROW_LINE_MAX) : undefined;
    return { key: v.key, label: words(v.label)!, ...(untouched ? { untouched } : {}), ...(words(v.needs) ? { needs: words(v.needs) } : {}), ...(off && line ? { off: { ...off, line } } : {}), ...(says ? { says } : {}) };
  };
  const cardOf = (v: unknown): HelpCardDef | undefined => {
    if (!isObj(v) || typeof v.title !== "string" || !v.title.trim()) return undefined;
    const said = (x: unknown) => (typeof x === "string" && x.trim() ? shorten(x) : undefined);
    const all = (x: unknown) => { const l = cutList((Array.isArray(x) ? x : []).flatMap((s) => said(s) ?? []), HELP_LINES_MAX, "lines"); return l.length ? l : undefined; };
    const card = { lines: all(v.lines), steps: all(v.steps), see: said(v.see), different: said(v.different), good_to_know: said(v.good_to_know), source: said(v.source) };
    const open = typeof v.open === "string" && v.open.startsWith("/v1/pages/") ? { open: v.open, ...(typeof v.open_with === "string" && v.open_with ? { open_with: v.open_with } : {}) } : {};
    return Object.values(card).some(Boolean) ? { title: shorten(v.title.trim()), ...card, ...open } : undefined;
  };
  for (const r of raw) {
    if (!r || typeof r !== "object" || Array.isArray(r)) continue;
    const f = r as Record<string, unknown>;
    if (typeof f.key !== "string" || !f.key.trim() || typeof f.label !== "string" || seen.has(f.key)) continue;
    seen.add(f.key);
    const kind = (typeof f.kind === "string" && KINDS.has(f.kind) ? f.kind : "text") as FieldDef["kind"];
    const choices = (Array.isArray(f.choices) ? f.choices : []).flatMap((c): NonNullable<FieldDef["choices"]> => {
      if (typeof c === "string" || (typeof c === "number" && Number.isFinite(c))) return [{ value: c, label: String(c) }];
      if (!c || typeof c !== "object") return [];
      const o = c as Record<string, unknown>;
      if (typeof o.value !== "string" && !(typeof o.value === "number" && Number.isFinite(o.value))) return [];
      return [{ value: o.value, label: typeof o.label === "string" && o.label ? o.label : String(o.value),
        ...(typeof o.short === "string" ? { short: o.short } : {}), ...(o.disabled === true ? { disabled: true } : {}),
        ...(words(o.line) ? { line: words(o.line) } : {}), ...(o.suggested === true ? { suggested: true } : {}), ...(typeof o.with === "string" ? { with: o.with } : {}) }];
    });
    out.push({ ...(f as unknown as FieldDef), key: f.key, label: shorten(f.label), kind, choices, help: words(f.help), help_typed: words(f.help_typed), help_link: cleanHelpLink(f.help_link),
      placeholder: words(f.placeholder), suggest: words(f.suggest), group: words(f.group), group_line: words(f.group_line),
      ...tagsOf(f, kind), hint: words(f.hint), pattern: words(f.pattern), missing: words(f.missing), wrong: words(f.wrong),
      can_be_none: (kind === "choice" && f.required !== true && f.allow_other !== true && f.search !== true && f.drawn !== "cards" && (f.default === undefined || f.default === null || f.default === "")) ? (calm ? "list" : "clear") : undefined,
      only_when: calm ? when(f.only_when) : undefined, required_then: calm ? when(f.required_then) : undefined, row: calm ? rowOf(f.row) : undefined, ask_first: (calm && f.ask_first === true) || undefined, help_card: calm ? cardOf(f.help_card) : undefined, hint_first: words(f.hint_first), heading: words(f.heading),
      other: isObj(f.other) ? { entry: words(f.other.entry), label: words(f.other.label), placeholder: words(f.other.placeholder), help: words(f.other.help), wrong: words(f.other.wrong), ...(calm && f.other.inline === true ? { inline: true } : {}) } : undefined,
      suffix: calm && isObj(f.suffix) && typeof f.suffix.field === "string" && isObj(f.suffix.values) ? { field: f.suffix.field,
        values: Object.assign(Object.create(null), Object.fromEntries(Object.entries(f.suffix.values).filter(([, x]) => words(x)).map(([k, x]) => [k, words(x)]))) } : undefined, add_label: words(f.add_label), key_label: words(f.key_label), value_label: words(f.value_label),
      // An object as a starting value would read "[object Object]" (a
      // hidden field's is only sent back, so it stays as it came), and odd quick keys, rows or `vary` would stop the form.
      default: kind === "hidden" || (kind === "list" && Array.isArray(f.default)) ? f.default : start(f.default),
      quick_keys: Array.isArray(f.quick_keys) ? f.quick_keys.filter((k): k is string => typeof k === "string") : undefined,
      rows: Array.isArray(f.rows) ? f.rows.filter((x) => typeof x === "string" || (isObj(x) && (x.key === undefined || plain(x.key)))).map((x) => (isObj(x)
        ? { ...x, value: plain(x.value) ? x.value : undefined, missing: words(x.missing), choices: Array.isArray(x.choices)
          ? x.choices.filter((c) => typeof c === "string" || (isObj(c) && plain(c.value))).map((c) => (isObj(c) ? { ...c, label: words(c.label) || String(c.value) } : c)) : undefined } : x)) as FieldDef["rows"] : undefined,
      vary: isObj(f.vary) && typeof f.vary.field === "string" && isObj(f.vary.values) ? { field: f.vary.field,
        // No built-in names in it: an answer "constructor" finds nothing.
        values: Object.assign(Object.create(null), Object.fromEntries(Object.entries(f.vary.values).filter(([, x]) => isObj(x)).map(([k, x]) => {
          const { label, help, placeholder, required, hide, allow_other, ...rest } = x as Record<string, unknown>;
          return [k, { ...rest, ...("default" in rest ? { default: start(rest.default) } : {}), label: words(label), help: words(help), placeholder: words(placeholder),
            required: typeof required === "boolean" ? required : undefined, ...(calm && allow_other === false ? { allow_other: false } : {}),
            hide: Array.isArray(hide) && hide.every((h) => typeof h === "string" || (typeof h === "number" && Number.isFinite(h))) ? hide as (string | number)[] : undefined }];
        }))) } : undefined,
      // A lock is a group's: on a field without one, or in a shape that is not words, it is left out and the field is drawn as before.
      locked: isObj(f.locked) && words(f.group) ? { line: words(f.locked.line), button: words(f.locked.button), confirm: words(f.locked.confirm),
        warning: words(f.locked.warning), summary: words(f.locked.summary),
        key: typeof f.locked.key === "string" && /^[A-Za-z0-9_-]{1,64}$/.test(f.locked.key) ? f.locked.key : undefined } : undefined });
  }
  // What follows another field needs that field, and not itself.
  for (const f of out) {
    if (f.only_when && (!seen.has(f.only_when.field) || f.only_when.field === f.key)) f.only_when = undefined;
    if (f.required_then && (!seen.has(f.required_then.field) || f.required_then.field === f.key)) f.required_then = undefined;
    if (f.row?.off && !seen.has(f.row.off.field)) f.row = { ...f.row, off: undefined };
  }
  // A row takes its value only from a field that is there.
  for (const f of out) f.rows = f.rows?.map((x) => (typeof x === "object" && x.from !== undefined && !seen.has(x.from) ? { ...x, from: undefined } : x));
  return out;
}

/** The value a pick sends: the choice's own value as the tool gave it (a number stays a number), else the words. */
function chosen(f: FieldDef, v: unknown): unknown {
  const c = (f.choices || []).find((x) => String(x.value) === String(v));
  return c ? c.value : typeof v === "string" ? v.trim() : v;
}

/** Whether a field holds no answer: nothing, only spaces, no picks, no rows. */
function noAnswer(f: FieldDef, v: unknown, values: Values): boolean {
  if (isPairs(f)) return !sendRows((v as PairRow[]) || [], values).length;
  if (Array.isArray(v)) return !v.length;
  return v === undefined || v === null || (typeof v === "string" && !v.trim());
}

/** Whether a field holds the answer the form opened with, as it would be sent: typed back counts, also a number typed as words. */
function asOpened(f: FieldDef, values: Values, start: Values): boolean {
  const sent = (all: Values) => {
    const v = all[f.key];
    if (isPairs(f)) return sendRows((v as PairRow[]) || [], all);
    return Array.isArray(v) ? v.map(String).sort() : String(v ?? "").trim();
  };
  return same(sent(values), sent(start));
}

/** What is wrong with a field's answer on a calm form; `own` is what stands in its open Add box. */
function troubleIn(f: FieldDef, values: Values, own?: string): Trouble | undefined {
  if (f.kind === "check" || f.kind === "hidden") return undefined;
  if (own !== undefined) return ownTrouble(f, own);
  const v = values[f.key];
  // The entry for an own answer picked, and nothing typed: no answer, also where the field needs none.
  if (noAnswer(f, v, values)) return f.required || ownOpen(f, v) ? missingIn(f) : undefined;
  if (isPairs(f)) return keylessSaid(f, v as PairRow[]);
  const wrong = misfit(f, v);
  if (wrong) return { say: wrong };
  const typed = f.kind === "number" ? readTyped(v) : null;
  return typed && "problem" in typed ? { say: typed.problem, bare: true } : undefined;
}

/** A row with a value and no key, said by its value. */
function keylessSaid(f: FieldDef, rows: PairRow[]): Trouble | undefined {
  const row = (rows || []).find(keyless);
  return row && { say: `fill in the ${(f.key_label || "Key").toLowerCase()} beside “${row.value.trim().slice(0, 40)}”`, bare: true };
}

/** A `list` field drawn as Key and Value rows (contract section 4, "Key and value rows"). */
const isPairs = (f: FieldDef) => f.kind === "list" && !!f.pairs;

/** A field's starting value: its default, except a pick that is not one of the field's choices (it would be sent
 *  without being shown) unless the person may use their own words. */
function startOf(f: FieldDef, d: unknown): unknown {
  const known = (x: unknown) => (f.choices || []).some((c) => String(c.value) === String(x) && !(c.disabled && isCards(f)));
  if (d === undefined || d === null) return isFixed(f) ? f.choices![0].value : f.kind === "check" ? false : f.kind === "choices" ? [] : "";
  if (f.kind === "choice" && !f.allow_other && !known(d)) return isFixed(f) ? f.choices![0].value : "";
  if (f.kind === "choices") return Array.isArray(d) ? d.filter(known) : [];
  return d;
}

function startValues(fields: FieldDef[]): Values {
  const base = Object.fromEntries(fields.map((f) => [f.key, isPairs(f) ? startRows(f.rows, f.default)
    : startOf(f, f.default)]));
  for (const f of fields) {
    const v = f.vary?.values?.[String(base[f.vary.field] ?? "")];
    if (v && "default" in v) base[f.key] = startOf(f, v.default);
  }
  return withSuggestions(fields, withoutHidden(fields, base), new Set(fields.filter((f) => f.suggest && f.default !== undefined).map((f) => f.key)));
}

/** A locked group as drawn: the tool's words, the console's own where it sent none, and the name its answer goes under. */
export type Lock = Required<Pick<GroupLock, "line" | "button" | "confirm" | "key">> & Pick<GroupLock, "warning" | "summary">;

/** A form's locked groups by their title (contract section 4, "Locked groups"): the first `locked` hint among a
 *  group's fields. A lock whose key is a field's own, or another lock's, is left out: its fields are drawn as before. */
export function groupLocks(fields: FieldDef[]): Map<string, Lock> {
  const out = new Map<string, Lock>();
  const taken = new Set(fields.map((f) => f.key));
  for (const f of fields) {
    if (!f.group || !f.locked || f.kind === "hidden" || out.has(f.group)) continue;
    const key = f.locked.key || `${f.group.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "group"}_locked`;
    if (taken.has(key)) continue;
    taken.add(key);
    out.set(f.group, { line: f.locked.line || "Set to the usual answers.", button: f.locked.button || "Change these",
      confirm: f.locked.confirm || "I want to set these myself.", warning: f.locked.warning, summary: f.locked.summary, key });
  }
  return out;
}

/** The field drawn as the big name at the top of a form: `preview: true`, else the first text field with `suggest`. */
export function previewField(fields: FieldDef[]): FieldDef | undefined {
  return fields.find((f) => f.preview === true && f.kind === "text")
    || fields.find((f) => f.kind === "text" && !!f.suggest && f.preview !== false);
}

/** A choice with a single answer, and no words of the person's own. */
const oneAnswer = (f: FieldDef) => f.kind === "choice" && !isCards(f) && !f.allow_other && !f.search && (f.choices || []).length === 1;

/** Whether some answer of the field it follows (`vary`) makes it needed, or gives it a starting answer. */
const neededThen = (f: FieldDef) => Object.values(f.vary?.values || {}).some((v) => v.required || "default" in v);

/** A choice that may be left at None: optional, with no starting answer. Never picked for the person, even with one answer. Off a calm
 *  form a single answer that is needed for another field's answer stays filled in. */
const orNone = (f: FieldDef) => !!f.can_be_none && !f.required && (f.can_be_none === "list" || !oneAnswer(f) || !neededThen(f));

/** Drawn as a pull-down with None on top; the others are buttons with Clear once one is picked. */
const noneList = (f: FieldDef) => orNone(f) && (f.can_be_none === "list" || oneAnswer(f));

/** One answer that is required, or that the tool starts with: nothing to choose, so it is drawn as a fixed chip. */
const isFixed = (f: FieldDef) => oneAnswer(f) && !orNone(f);

/** Whether a field has no answer yet; key and value rows count as none only when there is no row. */
const emptyValue = (f: FieldDef, v: unknown) => isPairs(f)
  ? !(Array.isArray(v) && v.length) : v === "" || v === undefined || v === null || (Array.isArray(v) && !v.length);

/** Fields a pop-up form card folds under More options by itself (contract section 4, "Form layout"): after the
 *  form's first section, every field that needs nothing from the person: a fixed answer, a starting value, or
 *  optional and empty. Kept in view: the first section, a field that is required and empty, one that follows
 *  another field's answer (`vary`), key and value rows the person must fill in, and any field with `more: false`. */
export function settledFields(fields: FieldDef[], start: Values): Set<string> {
  const shown = fields.filter((f) => f.kind !== "hidden");
  const name = shown.length > 1 ? previewField(shown) : undefined;
  const rest = shown.filter((f) => f !== name && f.more !== true);
  const first = rest[0]?.group;
  const out = new Set<string>();
  if (!rest.some((f) => f.group !== first)) return out;   // one section only: a short form, nothing folds
  const locks = groupLocks(fields);
  let past = false;
  for (const f of rest) {
    if (f.group !== first) past = true;
    // A locked group is already one line in its box; folded as well, its button would be out of sight.
    if (f.more === false || f.tags || f.vary || (f.group && locks.has(f.group))) continue;
    const v = start[f.key];
    // In the first section only what is optional and starts empty folds (it says nothing by being left).
    if (!past) { if (!f.required && f.kind !== "check" && !isPairs(f) && emptyValue(f, v)) out.add(f.key); continue; }
    if (isPairs(f) && (v as PairRow[] | undefined)?.some((r) => !r.locked || (!r.from && !String(r.value ?? "").trim()))) continue;
    if (f.required && !isPairs(f) && f.kind !== "check" && emptyValue(f, v)) continue;
    out.add(f.key);
  }
  return out;
}

/** One line under a closed More options: the folded fields' answers, so nothing is decided out of sight. */
function foldedSummary(folded: FieldDef[], values: Values): string {
  return answers(folded, values).map(([label, w]) => `${label}: ${w}`).join(" · ");
}

/** Each field's answer in a word or two, fields without one left out. */
function answers(list: FieldDef[], values: Values): [label: string, answer: string][] {
  const word = (f: FieldDef): string => {
    const v = values[f.key];
    if (isPairs(f)) return sendRows((v as PairRow[]) || [], values).map((r) => r.key).join(", ");
    if (f.kind === "check") return v ? "on" : "";
    if (emptyValue(f, v)) return "";
    if (f.kind === "choices") return (v as unknown[]).map((x) => pickWord(f, x)).join(", ");
    return f.kind === "choice" ? pickWord(f, v) : String(v);
  };
  return list.map((f) => [varied(f, values).label, word(f)] as [string, string]).filter(([, w]) => w);
}

function pickWord(f: FieldDef, v: unknown): string {
  const c = (f.choices || []).find((x) => String(x.value) === String(v));
  if (!c) return String(v).trim();
  return c.short || String(c.label).split(/[:(]/)[0].trim() || String(c.label);
}

/** Whether a field takes the card's full width; short ones sit two to a row on wide screens (one on a phone). */
export function isWide(f: FieldDef): boolean {
  if (f.width === "full") return true;
  if (f.width === "half") return false;
  if (f.kind === "list" || f.kind === "choices" || f.kind === "check" || isCards(f)) return true;
  if (f.kind === "choice" && !f.search && !f.allow_other && (f.choices || []).length > 1 && (f.choices || []).length <= 4)
    return (f.choices || []).reduce((n, c) => n + String(c.label).length + 4, 0) > 34;
  return false;
}

type Section = { group?: string; line?: string; fields: FieldDef[] };

/** Two-column order: a short field left alone on its row because a wide one follows takes the section's last field
 *  beside it, when that one would otherwise end the section alone on its row too (one row fewer, no gap). */
export function paired(fields: FieldDef[]): FieldDef[] {
  const out = [...fields];
  let col = 0;
  for (let i = 0; i < out.length; i++) {
    if (isWide(out[i])) { col = 0; continue; }
    if (col === 0 && i + 1 < out.length && isWide(out[i + 1])) {
      let tail = 0;
      while (tail < out.length - i - 2 && !isWide(out[out.length - 1 - tail])) tail++;
      const last = out[out.length - 1];
      if (tail % 2 === 1 && !last.vary) out.splice(i + 1, 0, out.pop()!);
    }
    col = col === 0 ? 1 : 0;
  }
  return out;
}

/** The same words, any case, punctuation aside ("Tags" and "TAGS"). */
const sameWords = (a?: string, b?: string) => !!a && !!b && a.toLowerCase().replace(/[^a-z0-9]+/g, "") === b.toLowerCase().replace(/[^a-z0-9]+/g, "");

/** Consecutive fields with the same `group` become one section; fields without one sit in an untitled section. */
export function sections(fields: FieldDef[]): Section[] {
  const out: Section[] = [];
  for (const f of fields) {
    const last = out[out.length - 1];
    if (last && last.group === f.group) { last.fields.push(f); if (!last.line && f.group_line) last.line = f.group_line; continue; }
    out.push({ group: f.group, line: f.group_line, fields: [f] });
  }
  return out;
}

function Chips({ chips, label }: { chips: FormChip[]; label?: string }) {
  return (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label={label || "Always on"}>
      {label && <li className="me-1 text-caption text-muted">{label}</li>}
      {chips.map((c, n) => {
        const text = typeof c === "string" ? c : c.label;
        return (
          <li key={n} title={typeof c === "string" ? undefined : c.details}
            className={cn("inline-flex h-6 items-center gap-1 rounded-full border border-line bg-panel px-2 text-[11.5px] text-muted", wrapsWhenLong(text) && [wrapsWhenLong(text), "min-h-6 rounded-[12px] py-0.5"])}>
            <ShieldCheck className="size-3 shrink-0 text-ok" aria-hidden />{text}
          </li>
        );
      })}
    </ul>
  );
}

/** What a form holds while it is filled in, with what it started from. */
interface Filled { /** Lines of "Already set for you" that are open (a calm form). */ rows?: string[]; start: Values; values: Values; typed: string[]; /** Locked groups the person has unlocked. */ open?: string[];
  /** Hidden fields that hold what the tool sent back (a name's code), not what the form starts with now. */ kept?: string[];
  /** Choices and tick boxes the person answered, also with what the form started with: that is an answer as well. */ picked?: string[] }

/** A value the field can still hold: a pick that is no longer offered is not brought back. */
function canHold(f: FieldDef, v: unknown): boolean {
  if (f.allow_other || (f.kind !== "choice" && f.kind !== "choices")) return true;
  const offered = new Set((f.choices || []).map((c) => String(c.value)));
  return (Array.isArray(v) ? v : [v]).every((x) => x === "" || offered.has(String(x)));
}

/** Answered by a pick: going back to the first answer is a choice too. Words typed and taken out again are not. */
const isPick = (f?: FieldDef) => f?.kind === "choice" || f?.kind === "choices" || f?.kind === "check";

/** A filled-in form on the fields as the tool sends them now: what the person changed or picked stays, all the rest follows the tool.
 *  A Change form open in two tabs would else send the other tab's change back to what it was. */
export function carryForm(fields: FieldDef[], was: Filled): Filled {
  const start = startValues(fields);
  const values = { ...start };
  const locks = groupLocks(fields);
  const open = (was.open || []).filter((g) => locks.has(g));
  for (const f of fields) {
    // A group that is locked now keeps the tool's starting values: an older answer in it could not be seen or changed.
    if (f.group && locks.has(f.group) && !open.includes(f.group)) continue;
    if (was.kept?.includes(f.key)) values[f.key] = was.values[f.key];
    else if (f.kind !== "hidden" && f.key in was.values && (was.picked?.includes(f.key) || !same(was.values[f.key], was.start[f.key])) && canHold(f, was.values[f.key])) values[f.key] = was.values[f.key];
  }
  return { start, values: withSuggestions(fields, withoutHidden(fields, values), new Set(was.typed)), typed: was.typed, open, ...(was.picked ? { picked: was.picked.filter((k) => fields.some((f) => f.key === k && canHold(f, was.values[k]))) } : {}), ...(was.kept ? { kept: was.kept } : {}), ...(was.rows ? { rows: was.rows } : {}) };
}

/** The form with the answers a tool sent back with its plan (lib/plan-ways.ts, Back), on top of what was typed here (`drafted`) or
 *  of the form's starting values. An answer the form cannot hold any more is left out. */
function withAnswers(fields: FieldDef[], was: Filled, sent: Values, drafted: boolean): Filled {
  const values = { ...was.values };
  const locks = groupLocks(fields);
  const kept: string[] = [];
  for (const f of fields) {
    if (!Object.hasOwn(sent, f.key) || (f.group && locks.has(f.group) && !was.open?.includes(f.group))) continue;
    const v = sent[f.key];
    // Rows typed here know more than what was sent (which of them follow a field).
    if (isPairs(f)) {
      if (drafted || !Array.isArray(v)) continue;
      const rows = startRows(v, undefined);
      // The rows asked first are known by being locked, so the tool's own rows stay and take the values sent.
      const own = f.ask_first ? ((was.start[f.key] as PairRow[]) || []).filter((r) => r.locked) : [];
      values[f.key] = [...own.map((r) => ({ ...r, value: rows.find((x) => x.key === r.key)?.value ?? r.value })), ...rows.filter((r) => !own.some((x) => x.key === r.key))];
      continue;
    }
    const to = f.kind === "list" && Array.isArray(v) ? v.join("\n") : v;
    if (to === null || to === undefined || (typeof to === "object") !== (f.kind === "choices") || !canHold(f, to)) continue;
    values[f.key] = startOf(f, to);
    if (f.kind === "hidden") kept.push(f.key);
  }
  const keys = new Set(fields.map((f) => f.key));
  const own = fields.filter((f) => f.suggest && sent[f.key] && sent[f.key] !== fillSuggest(f.suggest, values, keys)).map((f) => f.key);
  const typed = [...new Set([...was.typed, ...own])];
  return { ...was, kept, typed, values: withSuggestions(fields, withoutHidden(fields, values), new Set(typed)) };
}

/** A locked group, closed (contract section 4, "Locked groups"): its answers in one line, greyed, and the button that
 *  asks before it opens. The fields themselves are not drawn, so nothing in it can be changed or reached by Tab. */
function LockBox({ group, lock, parts, onUnlock }: { group: string; lock: Lock; parts: [string, string][]; onUnlock: () => void }) {
  const [asking, setAsking] = useState(false);
  const [ticked, setTicked] = useState(false);
  const tick = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  // The keyboard goes with what was pressed: to the tick box when the question opens, back to the button when it closes.
  useEffect(() => {
    if (asking) tick.current?.focus();
    else if (asked.current) opener.current?.focus();
    asked.current = asking;
  }, [asking]);
  const id = `lock-${group.replace(/[^A-Za-z0-9]+/g, "-")}`;
  return (
    <div className="rounded-tile border border-line bg-panel-2 px-4 py-3" data-testid="group-lock" data-locked>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <p id={`${id}-sum`} className="min-w-0 text-muted [overflow-wrap:anywhere]" data-testid="lock-summary">
          {lock.summary || (parts.length ? parts.map(([label, w], n) => (
            <span key={n}>{n > 0 && " · "}{label} <b className="font-medium">{w}</b></span>
          )) : "Nothing set.")}
        </p>
        {!asking && (
          <Button ref={opener} type="button" aria-describedby={`${id}-sum ${id}-line`} onClick={() => setAsking(true)}>{lock.button}</Button>
        )}
      </div>
      <p id={`${id}-line`} className="mt-1.5 flex items-start gap-1.5 text-caption leading-snug text-muted">
        <Lock className="mt-px size-3.5 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{lock.line}</span>
      </p>
      {asking && (
        <div role="group" aria-labelledby={`${id}-ask`} className="mt-3 flex flex-col gap-2 rounded-control border border-warn/40 bg-warn-soft p-3">
          <p id={`${id}-ask`} className="font-medium">Before you change these</p>
          {lock.warning && <p className="text-caption leading-snug text-warn [overflow-wrap:anywhere]">{lock.warning}</p>}
          <label className={cn("flex items-start gap-2.5", CONTROL_H)}>
            <input ref={tick} type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent-solid" />
            <span className="min-w-0 [overflow-wrap:anywhere]">{lock.confirm}</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button type="button" disabled={!ticked} onClick={onUnlock}>Unlock</Button>
            <Button type="button" onClick={() => { setTicked(false); setAsking(false); }}>Keep the defaults</Button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A tool's form. One with the tag part waits for the list of tags, as the form starts from it. */
export function FormView(props: Parameters<typeof FormBody>[0]) {
  return asksTags(props.doc.fields) ? <FormWithTags {...props} /> : <FormBody {...props} />;
}
function FormWithTags(props: Parameters<typeof FormBody>[0]) {
  const kit = useTagKit();
  return kit === undefined ? <Loading what="the tags" /> : <FormBody {...props} kit={kit || undefined} />;
}

function FormBody({ doc, onSubmit, busy, problems, refused = 0, onCancel, cancelLabel = "Cancel", beside, draft, returned, answers: sent, plugin, kit }: {
  /** The list of tags, for a form with the tag part. */ kit?: TagKit;
  doc: PageDoc; onSubmit: (fields: Values) => void; busy?: boolean; problems?: Record<string, string>;
  /** Another number for each refusal, 0 for none: one that names no field sends no `problems`. */
  refused?: number;
  /** In a pop-up card: Cancel on the left and the submit button on the right, in a footer that stays in view. */
  onCancel?: () => void; cancelLabel?: string;
  /** On a page of its own: another button, before the one that sends the form. */
  beside?: ReactNode;
  /** The answers to open it with: a tool's own Back from a plan. */
  answers?: Values;
  /** Where what is typed is kept when the person leaves the page (lib/drafts.ts). */
  draft?: string;
  /** Opened again with Back from its own plan: the picks are as they were, which needs no words. */
  returned?: boolean;
  plugin?: string;
}) {
  // Of the list only its own words count here: the values used before come later and change no field.
  const listed = JSON.stringify(kit && [kit.rules, kit.other_tags]);
  const fields = useMemo(() => cleanFields(doc.fields, doc.look === "calm").map((f) => (kit ? fromList(f, kit) : f)), [doc.fields, doc.look, listed]); // eslint-disable-line react-hooks/exhaustive-deps
  const begin = (): Filled => {
    const start = startValues(fields);
    return { start, values: start, typed: fields.filter((f) => f.suggest && f.default !== undefined).map((f) => f.key), open: [] };
  };
  const locks = useMemo(() => groupLocks(fields), [fields]);
  // Who can reach it, and on and off times (lib/reach.ts, lib/times.ts), known by their shape: cards to pick from, and fields that are
  // asked for with one answer only. The answers, the checks and the send are every form's.
  const reach = useMemo(() => reachForm(fields), [fields]);
  const alone = useMemo(() => timesForm(fields), [fields]);
  const among = useMemo(() => (alone ? null : timesAmong(fields)), [fields, alone]);
  // Those two have a drawing of their own, so a form with one of them is not drawn calm.
  const calm = doc.look === "calm" && !reach && !alone && !among;
  const [back, setBack] = useState(() => !returned && !sent && !!keptDraft<Filled>(draft));
  const [form, setForm] = useState<Filled>(() => {
    const before = keptDraft<Filled>(draft);
    const base = before ? carryForm(fields, before) : begin();
    return sent ? withAnswers(fields, base, sent, !!before) : base;
  });
  const { values } = form;
  useDraft(draft, form, !same(form.values, form.start));
  // The tool sent the form again with other fields or other values in them (read afresh, or changed in another tab).
  const sentFields = useRef(fields);
  useEffect(() => {
    if (sentFields.current === fields) return;
    sentFields.current = fields;
    setForm((s) => carryForm(fields, s));
  }, [fields]);
  const labels = Object.fromEntries(fields.map((f) => [f.key, varied(f, values).label]));
  const [missing, setMissing] = useState<Record<string, string>>({});
  // On a calm form: the fields that were left (all of them, once the button was pressed), the words in an open Add box, and whether
  // the box with everything to fix stands on top. What is wrong is read from the answers each time, so it goes as soon as it is right.
  const [seen, setSeen] = useState<string[]>([]);
  const [adding, setAdding] = useState<Record<string, string>>({});
  const [listing, setListing] = useState(false);
  const leaving = useLeaving();
  const see = (k: string) => setSeen((s) => (s.includes(k) ? s : [...s, k]));
  // What the tool said is wrong, until the person changes that field: an old reason under a new answer misleads.
  const [redone, setRedone] = useState<string[]>([]);
  const sentFrom = useRef<Element | null>(null);
  useEffect(() => {
    setRedone([]);
    const named = Object.keys(problems || {});
    if (calm && named.length) { setListing(true); focusWrong([], sentFrom.current, [FIX_AT, REFUSAL_AT]); return; }
    if (named.length || refused) focusWrong(named.map((k) => `pf-${k}`), sentFrom.current, [REFUSAL_AT, "form-also"]);
  }, [problems, refused]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once the person types in a suggested field, it is theirs: the suggestion stops following the other fields.
  const typed = useMemo(() => new Set(form.typed), [form.typed]);
  const [editName, setEditName] = useState(false);
  const [more, setMore] = useState(false);
  // In a pop-up card, what is already answered after the first section folds under More options (decided once, on
  // opening, so nothing moves while the person types).
  const [settled] = useState<Set<string>>(() => onCancel ? settledFields(fields, startValues(fields)) : new Set());
  /** The form with another answer in one field, and all that follows from it. */
  const answered = (s: Filled, k: string, v: unknown): Filled => {
    const typed = fields.some((f) => f.key === k && f.suggest) && !s.typed.includes(k) ? [...s.typed, k] : s.typed;
    const picked = isPick(fields.find((f) => f.key === k)) ? { picked: [...new Set([...(s.picked || []), k])] } : {};
    return { ...s, ...picked, typed, values: withSuggestions(fields, withoutHidden(fields, followAnswers(fields, s.values, { ...s.values, [k]: v }), k), new Set(typed)) };
  };
  const set = (k: string, v: unknown) => {
    const f = fields.find((x) => x.key === k);
    if (f && errorOf(f)) {
      // A locked group drawn open because of this problem stays open once the problem is answered.
      if (f.group && locks.has(f.group)) openGroup(f.group);
      setMissing(({ [k]: _, ...rest }) => rest);
      setRedone((r) => [...r, k]);
      // It was open because of its problem; it stays open while the person types.
      if (f === name) setEditName(true);
      else if (isFolded(f)) setMore(true);
    }
    // What the tool said of a field was said with the other answers as they were: it goes too when one that the field depends on changes,
    // but not while the field is still needed and has no answer.
    const next = same(values[k], v) ? values : answered(form, k, v).values;
    if (next !== values) for (const g of fields) {
      if (g.key === k || !toldOf(g) || ![g.required_then, g.only_when, g.vary].some((w) => w?.field === k)) continue;
      if (g.required_then && holds(g.required_then, next) && noAnswer(g, next[g.key], next)) continue;
      if (g.group && locks.has(g.group)) openGroup(g.group);
      setRedone((r) => [...r, g.key]);
      if (g === name) setEditName(true);
      else if (isFolded(g)) setMore(true);
    }
    setForm((s) => answered(s, k, v));
  };
  const openGroup = (g: string) => setForm((s) => (s.open?.includes(g) ? s : { ...s, open: [...(s.open || []), g] }));
  // Where the keyboard goes once a group has opened or closed: its first field, or its button.
  const formEl = useRef<HTMLFormElement>(null);
  const moved = useRef<string | null>(null);
  useEffect(() => {
    const g = moved.current;
    if (!g) return;
    moved.current = null;
    const section = [...(formEl.current?.querySelectorAll<HTMLElement>("section[data-group]") || [])].find((el) => el.dataset.group === g && el.querySelector("[data-lock-part]"));
    const first = section?.querySelector<HTMLElement>('[data-lock-part] :is(input, select, textarea, button, [tabindex="0"]):not(:disabled)');
    // In a row of buttons of which one is picked, the picked one is where Tab would land.
    const picked = first instanceof HTMLInputElement && first.type === "radio"
      ? [...section!.querySelectorAll<HTMLInputElement>('input[type="radio"]:checked')].find((el) => el.name === first.name) : null;
    (picked || first)?.focus();
  }, [form.open]);
  const unlock = (g: string) => { moved.current = g; openGroup(g); };
  /** Back to the safe defaults: the group's fields as they started (for the other fields' answers now), then locked again. */
  const relock = (g: string) => {
    const keys = fields.filter((f) => f.group === g).map((f) => f.key);
    moved.current = g;
    setMissing((m) => Object.fromEntries(Object.entries(m).filter(([k]) => !keys.includes(k))));
    setRedone((r) => [...r, ...keys]);
    setForm((s) => {
      const values = { ...s.values };
      for (const f of fields) {
        if (f.group !== g) continue;
        const v = f.vary?.values?.[String(values[f.vary.field] ?? "")];
        values[f.key] = v && "default" in v ? startOf(f, v.default) : isPairs(f) ? startRows(f.rows, f.default) : startOf(f, f.default);
      }
      const now = s.typed.filter((k) => !keys.includes(k) || fields.some((f) => f.key === k && f.default !== undefined));
      return { ...s, values: withSuggestions(fields, withoutHidden(fields, values), new Set(now)), typed: now, picked: s.picked?.filter((k) => !keys.includes(k)), open: (s.open || []).filter((x) => x !== g) };
    });
  };
  const afresh = () => {
    forgetDraft(draft);
    setBack(false); setMissing({}); setSeen([]); setListing(false);
    setForm(begin());
  };
  const idle = new Set([...unasked(reach, values), ...(calm ? awayNow(fields, values) : [])]);
  const now = (f: FieldDef) => (f === reach?.wall ? { ...varied(f, values), required: true } : varied(f, values));
  // A calm form's required tags that had no value when it opened (`ask_first`): asked on top, one box each, and sent with the other rows.
  // Tags from the one list are asked there on every form, also one that has its value already.
  const askedRows = (f: FieldDef) => ((calm || f.tags) && f.ask_first && isPairs(f) ? ((form.start[f.key] as PairRow[]) || []).filter((r) => r.locked && !r.from && (f.tags || !r.value.trim())) : []);
  const setApart = (f: FieldDef, r: PairRow) => !!r.from || (!!r.locked && askedRows(f).some((x) => x.key === r.key));
  const asks: (AskedTag & { f: FieldDef; row: PairRow })[] = fields.filter((f) => !idle.has(f.key)).flatMap((f) => askedRows(f).map((row, n, all) => {
    const value = ((values[f.key] as PairRow[]) || []).find((r) => r.locked && r.key === row.key)?.value ?? "", key = `${f.key} ${row.key}`;
    const choices = row.choices?.map((c) => (typeof c === "string" ? { value: c, label: c } : { value: String(c.value), label: c.label }));
    const said = f.rows?.find((r) => typeof r === "object" && r.key === row.key)?.missing || (all.length === 1 && f.missing)
      || `${choices?.length ? "Pick" : "Enter"} ${/^[aeiou]/i.test(row.key) ? "an" : "a"} ${row.key}.`;
    const id = `pf-${f.key}-first-${n}`;
    if (f.tags && kit) {
      const rule = ruleOf(kit, row.key), bad = askTrouble(kit, row.key, value);
      return { f, row, key, id, label: row.key, value, choices: valuePicks(kit, row.key), error: seen.includes(key) && bad ? bad : undefined,
        tag: { anyValue: anyValue(rule), none: (w) => noValue(kit, row.key, w), help: rule?.help ? `${rule.help}.` : undefined, wrong: !!bad } };
    }
    return { f, row, key, id, label: `${row.key} tag`, value, choices, error: seen.includes(key) && !value.trim() ? said : undefined };
  }));
  const answerAsk = (a: AskedTag, value: string) => {
    const { f, row } = asks.find((x) => x.key === a.key)!;
    const rows = (values[f.key] as PairRow[]) || [];
    set(f.key, rows.some((r) => r.locked && r.key === row.key) ? rows.map((r) => (r.locked && r.key === row.key ? { ...r, value } : r)) : [{ ...row, value }, ...rows]);
  };
  const tagsWrong = (f: FieldDef) => (f.tags && kit && !idle.has(f.key) ? tagsTrouble(kit, f, (values[f.key] as PairRow[]) || []) : undefined);
  const askWrong = (a: AskedTag) => a.tag?.wrong || !a.value.trim();
  const troubleOf = (f: FieldDef): Trouble | undefined => (f.tags ? (tagsWrong(f) ? { say: tagsWrong(f)! } : undefined) : idle.has(f.key) || isLocked(f) ? undefined : troubleIn(now(f), values, Object.hasOwn(adding, f.key) ? adding[f.key] : undefined));
  /** The form's answers with the good words that still stand in an Add box: they count as added. */
  const given = (): Filled => Object.entries(adding).reduce((s, [k, text]) => {
    const f = fields.find((x) => x.key === k);
    const use = f && ownAnswer((f.choices || []).map((c) => ({ value: String(c.value), label: c.label })), f.pattern, text);
    return use ? answered(s, k, use) : s;
  }, form);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (doc.can === false) return;
    sentFrom.current = document.activeElement;
    // Only spaces, no picks, or Other… with no words (or a pull-down left on "Add a new …") is no answer;
    // a number box must hold a number (a browser may let any text through, and 1e999 is no number to send).
    const need: Record<string, string> = {};
    if (calm) {
      setSeen([...fields.map((f) => f.key), ...asks.map((a) => a.key)]);
      if (fields.some((f) => troubleOf(f)) || asks.some(askWrong)) { setListing(true); focusWrong([], sentFrom.current, [FIX_AT]); return; }
    } else for (const f of fields) {
      if (f.tags) { if (tagsWrong(f)) need[f.key] = tagsWrong(f)!; continue; }
      // A locked group holds its starting values, which the person cannot change here: nothing to ask them for.
      if (isLocked(f) || idle.has(f.key)) continue;
      const v = values[f.key];
      const typed = f.kind === "number" && !noAnswer(f, v, values) ? readTyped(v) : null;
      if (typed && "problem" in typed) need[f.key] = typed.problem;
      else if (now(f).required && f.kind !== "check" && f.kind !== "hidden" && noAnswer(f, v, values)) need[f.key] = "fill this in";
      else if (isPairs(f)) {
        const row = keylessSaid(f, v as PairRow[]);
        if (row) need[f.key] = row.say;
      }
    }
    setMissing(need);
    // The tag part says what is wrong at its own rows, on every form.
    const askedFor = calm ? [] : asks.filter(askWrong).map((a) => a.id);
    if (!calm) setSeen([...fields.filter((f) => f.tags).map((f) => f.key), ...asks.map((a) => a.key)]);
    if (askedFor.length) { focusWrong(askedFor, sentFrom.current); return; }
    if (Object.keys(need).length) { if (fields.some((f) => isFolded(f) && need[f.key])) setMore(true); focusWrong(Object.keys(need).map((k) => `pf-${k}`), sentFrom.current); return; }
    const out: Values = {};
    const filled = calm ? given().values : values;
    for (const f of fields) {
      if (idle.has(f.key)) continue;
      const v = filled[f.key];
      // Rows always go, even none left: on a Change form "no rows" means "no tags of your own afterwards".
      if (isPairs(f)) { out[f.key] = sendRows(v as PairRow[], filled); continue; }
      if (noAnswer(f, v, filled) && f.kind !== "choices") continue;
      out[f.key] = f.kind === "number" ? (readTyped(v) as { value: number }).value : f.kind === "choice" ? chosen(f, v)
        : f.kind === "choices" ? (v as unknown[]).map((x) => chosen(f, x)) : typeof v === "string" ? v.trim() : v;
    }
    // Each locked group says whether it is still locked, so the tool can keep to its own safe answers whatever else came.
    // A group that is not asked now counts as locked.
    for (const [g, lock] of locks) out[lock.key] = lockedNow(g) || (calm && shown.every((f) => f.group !== g || idle.has(f.key)));
    onSubmit(out);
  };
  const shown = fields.filter((f) => f.kind !== "hidden");
  const name = shown.length > 1 ? previewField(shown) : undefined;
  // Own entries only: a field named "constructor" has no problem of its own.
  const toldOf = (f: FieldDef) => (!idle.has(f.key) && problems && Object.hasOwn(problems, f.key) && !redone.includes(f.key) ? problems[f.key] : undefined);
  const errorOf = (f: FieldDef): string | undefined => idle.has(f.key) ? undefined : f.tags ? toldOf(f) : (calm ? (seen.includes(f.key) ? troubleOf(f)?.say : undefined) : Object.hasOwn(missing, f.key) ? missing[f.key] : undefined) || toldOf(f);
  const isFolded = (f: FieldDef) => (calm ? f.more === true && !f.row : f.more === true || settled.has(f.key));
  // Locked until the person unlocks it; a problem the tool names in it opens it, as it opens More options.
  const lockedNow = (g: string): boolean => locks.has(g) && !form.open?.includes(g) && !fields.some((f) => f.group === g && f.kind !== "hidden" && !!(calm ? toldOf(f) : errorOf(f)));
  const isLocked = (f: FieldDef) => !!f.group && f.kind !== "hidden" && lockedNow(f.group);
  // A field drawn inside a box of another one is not drawn a second time under it; the four that go with `times` are drawn in its section.
  const inside = fieldsInside(shown);
  const within = new Set([...inside.values()].flatMap((m) => [...m.values()]));
  const drawnApart = (f: FieldDef) => within.has(f) || idle.has(f.key) || (!!among && f !== among.times && Object.values(among).includes(f));
  const body = shown.filter((f) => f !== name && !isFolded(f) && !drawnApart(f) && !(calm && f.row));
  const folded = shown.filter((f) => f !== name && isFolded(f) && !drawnApart(f));
  const summary = foldedSummary(folded, values);
  const moreOpen = more || (!calm && folded.some((f) => !!errorOf(f)));
  const nameOpen = editName || (!!name && !!errorOf(name));
  // A problem the tool names by a key that is no field the person can see is still shown, at the top of the form.
  const drawn = new Set(shown.map((f) => f.key));
  const elsewhere = Object.entries(problems || {}).filter(([k, m]) => !drawn.has(k) && typeof m === "string" && m).map(([, m]) => m);
  // A refusal that names no field stands at the top until the form is sent again; a field's goes once it is changed.
  const look = !calm && !busy && (fields.some((f) => !!errorOf(f)) || elsewhere.length > 0 || (refused > 0 && !Object.keys(problems || {}).length));
  // A calm form's lines under "Already set for you", in the order their first fields came.
  const off = calm ? rowsOff(fields, values) : new Map<string, string>();
  const inRows = calm ? shown.filter((f) => f !== name && f.row) : [];
  const settledRows = [...new Set(inRows.map((f) => f.row!.key))].map((key) => {
    const all = inRows.filter((f) => f.row!.key === key);
    const untouched = all.find((f) => f.row!.untouched)?.row!.untouched;
    return { key, label: all[0].row!.label, off: off.get(key), untouched: untouched && all.every((f) => idle.has(f.key) || (!Object.hasOwn(adding, f.key) && asOpened(f, values, form.start))) ? untouched : undefined, fields: all.filter((f) => !drawnApart(f)) };
  }).filter((r) => r.off || r.fields.length);
  const openRow = (key: string, on: boolean) => setForm((s) => ({ ...s, rows: [...(s.rows || []).filter((k) => k !== key), ...(on ? [key] : [])] }));
  /** Opens what the field is in and puts the keyboard in it. */
  const goTo = (f: FieldDef) => {
    if (f === name) setEditName(true);
    else if (calm && f.row) openRow(f.row.key, true);
    else if (isFolded(f)) setMore(true);
    focusWrong([Object.hasOwn(adding, f.key) || ownOpen(now(f), values[f.key]) ? `pf-${f.key}-own` : `pf-${f.key}`], document.activeElement);
  };
  const fixes: Fix[] = !calm || !listing ? [] : [
    ...elsewhere.map((m) => ({ key: `also ${m}`, say: asSaid(m) })),
    ...asks.flatMap((a): Fix[] => (a.error ? [{ key: a.key, say: asSaid(a.error), go: () => focusWrong([a.id], document.activeElement) }] : [])),
    ...[...(name ? [name] : []), ...body, ...settledRows.flatMap((r) => r.fields), ...folded].flatMap((f): Fix[] => {
      const bad = seen.includes(f.key) ? troubleOf(f) : undefined, told = toldOf(f);
      return bad || told ? [{ key: f.key, say: bad ? onTop(bad, labels[f.key]) : asSaid(told!), go: () => goTo(f) }] : [];
    })];
  const allRight = listing && !fixes.length;
  useEffect(() => { if (allRight) setListing(false); }, [allRight]);
  const chips = (doc.chips || []).filter((c) => (typeof c === "string" ? c : c?.label));
  /** Another answer inside a box picks that box as well. */
  const inBox = (f: FieldDef, choice: string) => {
    const own = inside.get(f)?.get(choice);
    if (!own) return null;
    const v = varied(own, values), put = (x: unknown) => { set(own.key, x); set(f.key, choice); };
    return v.kind === "choice" && v.choices?.length && !v.search && !v.allow_other
      ? <InsidePick f={v} value={values[own.key]} set={put} error={errorOf(own)} />
      : <FieldInput f={v} value={values[own.key]} set={put} error={errorOf(own)} values={values} labels={labels} plugin={plugin} />;
  };
  // Known by their shape first (who can reach it), then the fields a tool asks to have drawn as cards.
  const input = (f: FieldDef, quietLabel = false) => (calm || f.tags
    ? <div className="min-w-0" onBlur={leaving(() => see(f.key))}>{oneInput(f, quietLabel)}</div> : oneInput(f, quietLabel));
  const ownBox = (k: string): OwnBox | undefined => (calm ? {
    words: (text) => setAdding(({ [k]: _, ...rest }) => (text === undefined ? rest : { ...rest, [k]: text })), tried: () => see(k) } : undefined);
  const fieldNow = (f: FieldDef): FieldDef => {
    const v = f.required ? varied(f, values) : { ...varied(f, values), required: now(f).required };
    // On a calm form the rows have one button and no quick picks; a tool's own words for the button stay.
    return calm && isPairs(f) ? { ...v, quick_keys: undefined, add_label: !v.add_label || v.add_label === "Add tag" ? "Add a tag" : v.add_label } : v;
  };
  /** The rows of tags of the person's own: those asked on top and those that follow a field are not drawn a second time, only sent. */
  const ownRows = (f: FieldDef) => {
    const all = values[f.key];
    if (!(calm || f.tags) || !f.ask_first || !Array.isArray(all)) return { value: all, set: (v: unknown) => set(f.key, v) };
    const apart = (all as PairRow[]).filter((r) => setApart(f, r));
    return { value: (all as PairRow[]).filter((r) => !apart.includes(r)), set: (v: unknown) => set(f.key, [...apart, ...(v as PairRow[])]) };
  };
  const oneInput = (f: FieldDef, quietLabel: boolean) => doc.suggested?.key === f.key && (f.kind === "text" || f.kind === "number") ? (
    <AmountField f={{ ...varied(f, values), required: now(f).required }} value={values[f.key]} set={(v) => set(f.key, v)} error={errorOf(f)} suggested={doc.suggested} now={doc.now} />
  ) : reach?.cards.has(f.key) ? (
    <Cards f={varied(f, values)} value={String(values[f.key] ?? "")} pick={(v) => set(f.key, v)} error={errorOf(f)} />
  ) : isCards(f) ? (
    <PickCards f={varied(f, values)} value={values[f.key]} set={(v) => set(f.key, v)} error={errorOf(f)}
      inner={(choice) => inBox(shown.find((x) => x.key === f.key)!, choice)} />
  ) : (
    <FieldInput {...ownRows(f)} f={fieldNow(f)} error={errorOf(f)} values={values} labels={labels} plugin={plugin}
      quietLabel={quietLabel} unmarked={(calm && f === name) || (!!f.tags && !!f.was)} calm={ownBox(f.key)}
      tags={f.tags && kit ? tagPart(kit, f, (values[f.key] as PairRow[]) || [], seen.includes(f.key)) : undefined} />
  );
  const drawSections = (list: FieldDef[]) => sections(list).map((s, n) => (
    <section key={`${s.group || "-"}-${n}`} aria-label={s.group} data-group={s.group || undefined}
      className={cn("flex flex-col gap-2", n > 0 && "border-t border-line pt-3")}>
      {s.group && (
        <div>
          <SubHead className="card-label">{s.group}</SubHead>
          {s.line && <p className="mt-0.5 flex min-w-0"><Help text={s.line} /></p>}
        </div>
      )}
      {s.group && lockedNow(s.group) ? (
        <div data-lock-part>
          <LockBox group={s.group} lock={locks.get(s.group)!} parts={answers(shown.filter((f) => f.group === s.group), values)} onUnlock={() => unlock(s.group!)} />
        </div>
      ) : s.group && locks.has(s.group) ? (
        <div className="flex flex-col gap-3 rounded-tile border border-line px-4 py-3" data-lock-part data-testid="group-lock">
          <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">
            {paired(s.fields.map((f) => varied(f, values))).map((f) => <div key={f.key} className={cn("min-w-0", isWide(f) && "sm:col-span-2")} data-wide={isWide(f) || undefined}>{input(f)}</div>)}
          </div>
          <div><Button type="button" onClick={() => relock(s.group!)}>Back to the safe defaults</Button></div>
        </div>
      ) : among && s.fields.some((f) => f.key === "times") ? (
        <TimesFields among form={among} values={values} set={set} errorOf={errorOf} input={(f) => input(f)} />
      ) : (
      <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">
        {paired(s.fields.map((f) => varied(f, values))).map((f) => <div key={f.key} className={cn("min-w-0", (isWide(f) || doc.suggested?.key === f.key) && "sm:col-span-2")} data-wide={isWide(f) || undefined}>
          {input(f, s.fields.length === 1 && sameWords(varied(f, values).label, s.group))}</div>)}
      </div>
      )}
    </section>
  ));
  /** Fields one under the other. A locked group keeps its lock: inside a row the row is its box, elsewhere it has its own. */
  const stacked = (list: FieldDef[], row?: { label: string; fields: FieldDef[] }) => sections(list).map((s, n) => {
    const locked = !!s.group && locks.has(s.group);
    if (locked && !row) return <Fragment key={n}>{drawSections(s.fields)}</Fragment>;
    const quiet = (f: FieldDef) => !!row && row.fields.length === 1 && sameWords(labels[f.key], row.label);
    const all = s.fields.map((f) => <Fragment key={f.key}>{input(f, quiet(f))}</Fragment>);
    return locked ? (
      <section key={n} aria-label={s.group} data-group={s.group}>
        <div className="flex flex-col gap-4" data-lock-part>
          {lockedNow(s.group!) ? <RowLock lock={locks.get(s.group!)!} unlock={() => unlock(s.group!)} />
            : <>{all}<div><Button type="button" onClick={() => relock(s.group!)}>Back to the safe defaults</Button></div></>}
        </div>
      </section>
    ) : <Fragment key={n}>{all}</Fragment>;
  });
  /** A row's answers in a few words, or what in it still needs one; while nothing in it was changed, the tool's own line (`untouched`). */
  const rowWords = (r: (typeof settledRows)[number]): { words: string; need?: boolean } => {
    if (r.off) return { words: r.off };
    const need = r.fields.filter((f) => troubleOf(f) || toldOf(f));
    if (need.length) return { words: need.map((f) => (noAnswer(f, values[f.key], values) && f.row?.needs) || `${labels[f.key]} needs your answer`).join(" · "), need: true };
    if (r.untouched) return { words: r.untouched };
    const shut = [...new Set(r.fields.flatMap((f) => (isLocked(f) && locks.get(f.group!)!.summary ? [f.group!] : [])))];
    const rest = r.fields.filter((f) => !f.group || !shut.includes(f.group)).flatMap((f) => answers([f], values).map(([label, w]) => {
      const says = f.row?.says, own = says?.values[String(values[f.key])] ?? says?.other?.replaceAll("{answer}", () => w);
      return own || (r.fields.length === 1 && sameWords(label, r.label) ? w : `${label}: ${w}`);
    }));
    const said = [...shut.map((g) => locks.get(g)!.summary!), ...rest];
    return { words: said.join(" · ") || "Nothing set." };
  };
  const nameNow = !name ? null : name.suggest && !typed.has(name.key) && values[name.key]
    ? suggestParts(name.suggest, values, fields.filter((f) => !idle.has(f.key))).map((p, n) => p.empty
      ? <span key={n} className="italic text-faint" data-empty>{p.text}</span> : <span key={n}>{p.text}</span>)
    : String(values[name.key] || "") || "Fills in as you choose";
  /** What is added to the name for another field's answer, once every field in it is filled in and fits. */
  const ending = (): string | undefined => {
    const words = name?.suffix?.values[String(values[name.suffix.field] ?? "")];
    if (!words || idle.has(name!.suffix!.field)) return undefined;
    const used = [...words.matchAll(/\{([a-z0-9_-]+)\}/gi)].map((m) => fields.find((f) => f.key === m[1]));
    return used.every((f) => f && !idle.has(f.key) && !noAnswer(f, values[f.key], values) && !troubleOf(f) && !toldOf(f))
      ? fillSuggest(words, values, new Set(used.map((f) => f!.key))).replace(/\s+/g, "") : undefined;
  };
  /** The person's own name on a calm form, and the way back to the suggestion. A name the tool filled in is not one the person chose. */
  const ownName = () => {
    if (!name?.suggest || !typed.has(name.key) || same(values[name.key], name.default)) return undefined;
    const asked = new Set(fields.map((f) => f.key).filter((k) => !idle.has(k)));
    if (values[name.key] === fillSuggest(name.suggest, values, asked)) return undefined;
    const used = [...name.suggest.matchAll(/\{([a-z0-9_-]+)\}/gi)].map((m) => (asked.has(m[1]) ? inSentence(labels[m[1]]) : ""));
    const follows = used.includes("project") && used.includes("environment");
    return {
      line: values[name.key] ? `You chose this name.${follows ? " It no longer follows the project and environment." : ""}` : undefined,
      back: () => {
        setMissing(({ [name.key]: _, ...rest }) => rest);
        setRedone((r) => [...r, name.key]);
        setEditName(false);
        setForm((s) => { const left = s.typed.filter((k) => k !== name.key); return { ...s, typed: left, values: withSuggestions(fields, s.values, new Set(left)) }; });
      },
    };
  };
  const calmBody = () => (
    <div className="flex flex-col gap-5">
      {asks.length > 0 && <AskFirst asks={asks} hint={asks[0].f.hint_first} set={answerAsk} leave={(a) => leaving(() => see(a.key))} />}
      {(name || doc.promise) && (
        <div className="flex flex-col gap-1.5">
          {name && <CalmName label={name.label} open={nameOpen} toggle={() => setEditName(!nameOpen)} name={nameNow} ending={ending()} empty={!values[name.key]} own={ownName()}>{nameOpen && input(name, true)}</CalmName>}
          {doc.promise && <PromiseLine promise={doc.promise} values={values} />}
        </div>
      )}
      <OddFields raw={doc.fields} shown={shown} />
      {doc.intro ? <p className="[overflow-wrap:anywhere]"><Said text={doc.intro} /></p> : doc.line && !doc.promise && <p className="text-muted">{doc.line}</p>}
      {typeof doc.note === "object" && <NoteBox note={doc.note} plugin={plugin} />}
      {!shown.length && nothingToAsk}
      {stacked(body)}
      {settledRows.length > 0 && (
        <div>
          <p id="form-settled" className="mb-2 text-[13px] font-medium text-muted">Already set for you</p>
          <ul aria-labelledby="form-settled" className="border-t border-line">
            {settledRows.map((r) => (
              <SettledRow key={r.key} label={r.label} {...rowWords(r)} off={!!r.off} open={!!form.rows?.includes(r.key)} toggle={() => openRow(r.key, !form.rows?.includes(r.key))}>
                {stacked(r.fields, r)}
              </SettledRow>
            ))}
          </ul>
        </div>
      )}
      {folded.length > 0 && foldedPart(() => stacked(folded))}
      {doc.foot && <p className="text-caption text-muted">{doc.foot}</p>}
    </div>
  );
  const times = alone;
  const counted = alone || among;
  const unfit = !!counted && !!timesNow(counted, values).bad;
  const nothingToAsk = doc.fields?.some((f) => f?.kind !== "hidden")
    ? <NoData why={cantShow("This form")} next={UPDATE_MAY_HELP} />
    : <NoData why="There is nothing to fill in." next={`Press “${doc.submit?.label || "Show the plan"}” to see what would change. Nothing changes until you confirm.`} />;
  const foldedPart = (open: () => ReactNode) => (
    <div className="border-t border-line pt-1">
      <button type="button" className="touch-44 inline-flex min-h-8 items-center gap-1.5 text-[13px] font-medium text-muted hover:text-fg"
        aria-expanded={moreOpen} onClick={() => setMore(!moreOpen)}>
        <ChevronRight className={cn("size-4 transition-transform", moreOpen ? "rotate-90" : "rtl:rotate-180")} aria-hidden />
        More options <span className="font-mono text-caption text-faint">{folded.length}</span>
      </button>
      {!moreOpen && summary && (
        <p className="-mt-1 truncate ps-6 text-caption text-faint" title={summary} data-testid="more-summary">{summary}</p>
      )}
      {moreOpen && <div className="mt-2 flex flex-col gap-3">{open()}</div>}
    </div>
  );
  const submitLabel = busy ? "Working…" : doc.submit?.label || "Show the plan";
  return (
    <form ref={formEl} onSubmit={submit} className="flex flex-col gap-3" noValidate aria-label={doc.title}>
      {back && (
        <p role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption text-muted" data-testid="draft-back">
          {BACK_WORDS}
          <button type="button" className="touch-44 font-medium text-accent hover:underline" onClick={afresh}>Start afresh</button>
        </p>
      )}
      {!busy && <FixBox fixes={fixes} />}
      {calm ? calmBody() : <>
      {asks.length > 0 && <AskFirst asks={asks} hint={asks[0].f.hint_first} set={answerAsk} leave={(a) => leaving(() => see(a.key))} />}
      {name && (
        <div className="rounded-tile border border-line bg-panel-2 px-4 py-2.5" data-testid="name-preview">
          <div className="flex items-center justify-between gap-3">
            <span className="card-label">{name.label}</span>
            <button type="button" className="touch-44 text-caption font-medium text-fg underline decoration-accent underline-offset-2"
              aria-expanded={nameOpen} onClick={() => setEditName(!nameOpen)}>{nameOpen ? "Done" : "Edit"}</button>
          </div>
          <div className={cn("break-all font-mono text-[18px] leading-snug", values[name.key] ? "text-fg" : "text-faint")} aria-live="polite">
            {nameNow}
          </div>
          {nameOpen && <div className="mt-3">{input(name)}</div>}
          {chips.length > 0 && <div className="mt-2"><Chips chips={chips} label={doc.chips_label} /></div>}
        </div>
      )}
      {shown.length > 0 && <OddFields raw={doc.fields} shown={shown} />}
      {!name && chips.length > 0 && <Chips chips={chips} label={doc.chips_label} />}
      {doc.intro ? <p className="[overflow-wrap:anywhere]"><Said text={doc.intro} /></p> : doc.line && !chips.length && <p className="text-muted">{doc.line}</p>}
      {typeof doc.note === "object" && <NoteBox note={doc.note} plugin={plugin} />}
      {elsewhere.length > 0 && (
        <ul id="form-also" className="list-disc ps-5 text-caption text-crit" aria-label="Also to change">{elsewhere.map((m) => <li key={m}>{sentence(m)}</li>)}</ul>
      )}
      {!shown.length && nothingToAsk}
      {times ? <TimesFields form={times} values={values} set={set} errorOf={errorOf} input={(f) => input(f)} /> : drawSections(body)}
      {!times && folded.length > 0 && foldedPart(() => drawSections(folded))}
      </>}
      {onCancel ? (
        <div className={cn("sticky -bottom-5 z-10 -mx-5 -mb-5 mt-2 flex items-center justify-between gap-2 border-t border-line bg-panel px-5 py-3 shadow-[0_-12px_16px_-12px_rgba(0,0,0,0.35)]", look && "max-sm:flex-wrap")} data-testid="form-footer" {...FORM_BUTTONS}>
          <Button type="button" onClick={onCancel}>{cancelLabel}</Button>
          {/* On a phone a line of its own above the two buttons. */}
          {!calm && <NeedsLook on={look} className={cn("sm:ms-auto", look && "max-sm:order-first max-sm:basis-full")} />}
          {doc.can !== false && <Button type="submit" variant="primary" disabled={busy || unfit}>{submitLabel}</Button>}
        </div>
      ) : doc.can !== false && <div className="flex flex-wrap items-center gap-x-3 gap-y-1" {...FORM_BUTTONS}>{beside}<Button type="submit" variant="primary" disabled={busy || unfit}>{submitLabel}</Button>{!calm && <NeedsLook on={look} />}</div>}
    </form>
  );
}

/** A choice as cards, one under the other: its title, the mark Suggested and what is said about it. */
function Cards({ f, value, pick, error }: { f: FieldDef; value: string; pick: (v: string) => void; error?: string }) {
  const id = `pf-${f.key}`;
  return (
    <Field label={f.label} id={id} help={f.help} helpLines={2} error={error} group>
      <div id={id} role="radiogroup" aria-label={f.label} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : f.help ? `${id}-help` : undefined} className="flex flex-col gap-2">
        {f.choices!.map((c) => <PickCard key={String(c.value)} name={id} value={String(c.value)} label={c.label} on={String(c.value) === value} pick={() => pick(String(c.value))} />)}
      </div>
    </Field>
  );
}

/** What a form asks for that this console does not know how to ask: a field of a newer kind is a plain text box, and one
 *  with no key or label is left out; both are said. */
function OddFields({ raw, shown }: { raw: unknown; shown: FieldDef[] }) {
  const all = (Array.isArray(raw) ? raw : []).filter((f): f is Record<string, unknown> => !!f && typeof f === "object" && !Array.isArray(f));
  const names = new Set(shown.map((f) => f.key));
  const boxes = all.filter((f, i) => typeof f.kind === "string" && !KINDS.has(f.kind) && names.has(String(f.key)) && all.findIndex((x) => x.key === f.key) === i);
  const lost = all.filter((f) => typeof f.key !== "string" || !f.key.trim() || typeof f.label !== "string").length;
  if (!boxes.length && !lost) return null;
  const say = [
    boxes.length && `This console does not know how to ask for ${boxes.map((f) => `“${f.label}”`).join(", ")}, so ${boxes.length === 1 ? "it is a plain text box" : "they are plain text boxes"}.`,
    lost && cantShow(`${lost === 1 ? "One thing" : `${lost} things`} this form asks for`),
    `Check the plan before you confirm. ${UPDATE_MAY_HELP}`,
  ].filter(Boolean).join(" ");
  return <Problem tone="warn" error={new Error(say)} />;
}

/** One field of a tool's form: its label, the control for its kind, the help under it and what is wrong with it. */
export function FieldInput({ f, value, set, error, values = {}, labels = {}, quietLabel, unmarked, helpLines = 2, calm, tags, plugin }: {
  /** For the tag part: what its rows pick from. */ tags?: TagPart;
  /** Whose form it is, for a page of the tool's that the "?" opens. */
  plugin?: string;
  f: FieldDef; value: unknown; set: (v: unknown) => void; error?: string; values?: Values; labels?: Record<string, string>;
  /** The label only says the section's heading again (a section of one field, such as Tags): kept for screen readers. */
  quietLabel?: boolean;
  /** Lines of help shown before "more": two for every field of a tool, in a form and in a settings card,
   *  since many texts that one line would cut are whole on two. */
  helpLines?: 1 | 2;
  /** On a calm form: "Required" or "Optional" beside the label, help shown whole, and its words for the Add box. */
  calm?: OwnBox;
  /** Without "Required" or "Optional": the name's box behind Edit, whose label stands above it already. */
  unmarked?: boolean;
}) {
  const id = `pf-${f.key}`;
  // The text box of "Add a new …" is open: its own help stands in for the field's (the field's is about the list).
  const [adding, setAdding] = useState(false);
  const opts = (f.choices || []).map((c) => ({ value: String(c.value), label: c.label, ...(c.short ? { short: c.short } : {}), ...((f.search || calm) && c.disabled ? { disabled: true } : {}) }));
  const pullDown = f.kind === "choice" && !f.search && (!!f.allow_other || opts.length > 4 || noneList(f));
  const help = isPairs(f) ? f.hint ?? f.help : (adding && f.other?.help) || (calm && pullDown ? pickedHelp(f, value) : typedHelp(f, value) ?? f.help);
  const described = error ? `${id}-err` : help ? `${id}-help` : undefined;
  const page = plugin && f.help_card ? stepsSource(f.help_card, values) : undefined;
  const ask = calm && f.help_card && <FieldHelp card={f.help_card} steps={page ? (card) => <FieldSteps plugin={plugin!} source={page}>{card}</FieldSteps> : undefined} />;
  if (f.kind === "check") {
    const tick = (
      <label className={cn("flex items-center gap-2.5", CONTROL_H)}>
        <input id={id} type="checkbox" checked={!!value} onChange={(e) => set(e.target.checked)} className="size-4 accent-accent-solid"
          aria-invalid={!!error || undefined} aria-describedby={described} />
        <span>{f.label}</span>
      </label>
    );
    return (
      <div className="flex flex-col gap-1">
        {ask ? <div className="flex items-center gap-2">{tick}{ask}</div> : tick}
        {help && !error && <Help id={`${id}-help`} text={help} lines={helpLines} />}
        {error && <Wrong id={`${id}-err`} text={error} />}
      </div>
    );
  }
  let control: ReactNode;
  if ((f.kind === "choice" || f.kind === "choices") && !opts.length && !f.allow_other) {
    control = <div id={id}><NoData className="py-0" why="The tool sent nothing to pick from." next={`Close this and open it again later. If it stays empty, look at the tool under ${OPERATE_PLACE}.`} /></div>;
  } else if (isFixed(f)) {
    control = (
      <span className="inline-flex h-9 w-fit items-center gap-1.5 rounded-full border border-line bg-panel-2 px-3 text-[13px]" data-testid={`fixed-${f.key}`}>
        <Lock className="size-3.5 text-muted" aria-hidden />{opts[0].label}<span className="sr-only"> (always)</span>
      </span>
    );
  } else if (f.kind === "choice" && f.search) {
    control = <SearchChoice id={id} label={f.label} options={opts} value={String(value ?? "")} onPick={set} allowOther={f.allow_other}
      placeholder={f.placeholder} bad={!!error} describedBy={described} />;
  } else if (f.kind === "choice" && opts.length <= 4 && !f.allow_other && !noneList(f)) {
    const clear = orNone(f) && value !== "" && value !== undefined && value !== null && !(f.vary && variedDefault(f, values[f.vary.field]));
    control = <Choice label={f.label} name={id} value={String(value ?? "")} onPick={set} options={opts} describedBy={described} bad={!!error} onClear={clear ? () => set("") : undefined} />;
  } else if (calm && f.kind === "choice" && f.allow_other && f.other?.inline) {
    const own = ownOpen(f, value), bad = !!error;
    control = (
      <div className="flex flex-col gap-2">
        <select id={id} aria-describedby={described} aria-invalid={(bad && !own) || undefined} className={inputClass(bad && !own)} value={own ? "__other" : String(value ?? "")}
          onChange={(e) => set(e.target.value === "__other" ? " " : e.target.value)}>
          <option value="">Choose…</option>
          {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          <option value="__other">{f.other.entry || "Other…"}</option>
        </select>
        {own && (
          <div className="flex flex-col gap-1">
            <label htmlFor={`${id}-own`} className="text-caption font-medium text-fg">{f.other.label || `${f.label}: your own value`}</label>
            <input id={`${id}-own`} type="text" autoComplete="off" spellCheck={false} aria-describedby={described} aria-invalid={bad || undefined} className={inputClass(bad)}
              placeholder={f.other.placeholder ?? f.placeholder} value={String(value ?? "").trimStart()} onChange={(e) => set(e.target.value || " ")} />
          </div>
        )}
      </div>
    );
  } else if (f.kind === "choice" && f.allow_other && f.other) {
    // Only where the tool sends `other`: `allow_other` alone keeps "Other…" below.
    control = <AddChoice id={id} label={f.label} options={opts} value={String(value ?? "")} onPick={set} pattern={f.pattern}
      words={{ ...f.other, placeholder: f.other?.placeholder ?? f.placeholder }} bad={!!error} describedBy={described} onOpen={setAdding} calm={calm} />;
  } else if (f.kind === "choice") {
    const listed = opts.some((o) => o.value === String(value ?? "")) || value === "";
    control = (
      <div className="flex flex-col gap-2">
        <select id={id} aria-describedby={described} aria-invalid={!!error || undefined} className={inputClass(!!error)} value={listed ? String(value ?? "") : "__other"}
          onChange={(e) => set(e.target.value === "__other" ? " " : e.target.value)}>
          <option value="">{noneList(f) ? "None" : "Choose…"}</option>
          {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          {f.allow_other && <option value="__other">Other…</option>}
        </select>
        {f.allow_other && !listed && (
          <input aria-label={`${f.label}: your own value`} aria-invalid={!!error || undefined} aria-describedby={described} className={inputClass(!!error)} value={String(value ?? "").trimStart()}
            onChange={(e) => set(e.target.value)} />
        )}
      </div>
    );
  } else if (f.kind === "choices") {
    const picked = Array.isArray(value) ? (value as string[]) : [];
    control = (
      <div id={id} className="flex flex-wrap gap-2" role="group" aria-label={f.label} aria-describedby={described}>
        {opts.map((o) => (
          <label key={o.value} className={cn("flex items-center gap-2 rounded-control border border-line px-3", CONTROL_H)}>
            <input type="checkbox" checked={picked.includes(o.value)}
              onChange={(e) => set(e.target.checked ? [...picked, o.value] : picked.filter((x) => x !== o.value))} />{o.label}
          </label>
        ))}
      </div>
    );
  } else if (isPairs(f)) {
    control = <PairRows id={id} label={f.label} rows={Array.isArray(value) ? (value as PairRow[]) : []} onRows={set} values={values}
      fieldLabels={labels} keyLabel={f.key_label} valueLabel={f.value_label} addLabel={f.add_label} quickKeys={f.quick_keys}
      bad={!!error} describedBy={described} tags={tags} />;
  } else if (f.kind === "list") {
    control = <textarea id={id} data-paste="lines" aria-describedby={described} aria-invalid={!!error || undefined} rows={3} className={cn(inputClass(!!error), "py-2")} value={String(value ?? "")}
      onChange={(e) => set(e.target.value)} />;
  } else {
    control = <input id={id} aria-describedby={described} aria-invalid={!!error || undefined} type="text" inputMode={f.kind === "number" && f.min !== undefined && f.min >= 0 ? "decimal" : undefined}
      autoComplete={f.kind === "number" ? "off" : undefined} className={inputClass(!!error)} placeholder={f.placeholder}
      value={String(value ?? "")} onChange={(e) => set(e.target.value)} />;
  }
  // A group of buttons, boxes or rows is named by its own label; only a single box has a label that leads to it.
  const group = isFixed(f) || f.kind === "choices" || isPairs(f) || (f.kind === "choice" && !f.search && opts.length <= 4 && !f.allow_other && !noneList(f));
  return <Field label={f.label + (f.required || calm || f.was ? "" : " (optional)")} mark={calm && (f.required ? "Required" : f.required_then && holds(f.required_then, values) ? "Required then" : "Optional")} unmarked={unmarked} beside={ask} wholeHelp={!!calm} id={id} help={help} helpLink={f.help_link} helpLines={helpLines} error={error} quietLabel={quietLabel} group={group}>{control}</Field>;
}

// ---------------------------------------------------------------- plan, confirm, apply

type Step =
  | { at: "form"; title: string; source: string; undo?: string; from?: Origin; /** Back to it from its plan: the picks are as they were. */ returned?: boolean;
      /** To open it with (a tool's Back). */ answers?: Values }
  /** back: the form it was made from, or the card its button is on. */
  | { at: "plan"; title: string; answer: PlanAnswer; undo?: string; onPage?: boolean; from?: Origin; back?: Step;
      /** The buttons that came with a refusal. */ ways?: Way[]; /** What the change on the way to this plan did. */ said?: string }
  /** A page of the tool in the card, after a change that goes on (`open` in the apply's answer). */
  | { at: "page"; title: string; source: string; /** The plan it was opened from. */ back?: Step }
  | { at: "done"; title: string; status: string; message: string; next?: string; result?: unknown; /** A plan for several: who was done, and its Undo. */ many?: ManyDone };

/** Where Back leads from a plan made now: the form with what was typed (kept as a draft), or what the plan before it had. */
const backFrom = (s: Step | null): Step | undefined => (s?.at === "form" ? { ...s, answers: undefined, returned: true } : s?.at === "plan" ? s.back : undefined);

/** A refusal with buttons: a card of its own, which keeps where it was asked from. */
const waysCard = (s: Step | null, ways: Way[]): Step => ({
  ...(s?.at === "plan" || s?.at === "form" ? { undo: s.undo, from: s.from, back: backFrom(s) } : {}), ...(s?.at === "plan" ? { onPage: s.onPage, said: s.said } : {}),
  at: "plan", title: s?.title || "Plan", answer: { status: "refused", plan: {}, title: "This cannot go ahead yet" }, ways });

/** A plan refused for want of the typed name alone (key `confirm`), and not by a field of that name on the form it came from. */
const wantsName = (e: ApiError, body: Record<string, unknown>) => {
  const keys = Object.keys(e.fields);
  return e.status >= 400 && e.status < 500 && ![404, 409, 410].includes(e.status) && keys.length === 1 && keys[0] === "confirm"
    && !(typeof body.fields === "object" && !!body.fields && Object.hasOwn(body.fields, "confirm"));
};

/**
 * The one way a plug-in changes anything: the exact plan first, then the person's confirm (the name typed back
 * for a removal), then apply and its read-back. Nothing else sits in between, unless something is
 * hooked into the before_apply seam: then the apply may come back held.
 */
export function usePluginActions(plugin: string, onChanged?: () => void, onClose?: () => void) {
  const go = useNavigate();
  const [step, setStep] = useState<Step | null>(null);
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [refused, setRefused] = useState(0);
  const refusals = useRef(0);
  // The same for the change itself, refused after its plan: `from` had the keyboard when it was sent.
  const [applyRefused, setApplyRefused] = useState(0);
  const applyFrom = useRef<Element | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  // Amber when the tool answered no (a reason the person can act on), red when something broke.
  const [failureTone, setFailureTone] = useState<"crit" | "warn">("crit");
  const [failureDetails, setFailureDetails] = useState<string | undefined>(undefined);
  const [failureNext, setFailureNext] = useState<string | undefined>(undefined);
  const [typed, setTyped] = useState("");
  /** The tool refused the change because no name was typed, and its plan did not say that one is needed. */
  const [askName, setAskName] = useState(false);
  /** The tool makes no plan before the name is typed: the refused card has the box, and the plan is asked for again with it. */
  const [namePlan, setNamePlan] = useState(false);
  const toast = useToast();
  const qc = useQueryClient();
  const clearFailure = () => { setProblems({}); setFailure(null); setFailureTone("crit"); setFailureDetails(undefined); setFailureNext(undefined); };
  const reset = () => { clearFailure(); setRefused(0); setTyped(""); setAskName(false); setNamePlan(false); setStale(false); };
  // Which card is open: every new card and every close moves it on, so a plan or a change that comes back after its
  // card was cancelled never reopens it or takes the place of the next card's plan.
  const card = useRef(0);
  const once = useOnce();
  const fresh = (n: number) => n === card.current;
  // Left by Back or a press in the menu, the card is closed too: how a change on its way went is then said in a toast.
  useEffect(() => () => { card.current++; }, []);
  // The form the open plan was made from, kept until its change is sent (lib/drafts.ts).
  const draft = useRef<string | undefined>(undefined);
  // What the open plan was asked with, to make a new one when the tool says the old one no longer holds.
  const asked = useRef<Record<string, unknown> | null>(null);
  const [stale, setStale] = useState(false);
  // The rows ticked, when the open form was opened for them (lib/several-form.ts): they go with its plan.
  const ticked = useRef<ForTicked | null>(null);
  // A way on that is a change of its own (Close it): what is asked for once it is made, and the form it all started from.
  const onward = useRef<{ then: Record<string, unknown>; draft?: string; title: string; back?: Step; undo?: string; from?: Origin; ticked: ForTicked | null } | null>(null);
  useOnScreen(step?.at === "plan" ? draft.current : null);
  // A plan or its reason starts at its first line, also after a long form that was scrolled: what to know before is said there.
  const top = useRef<HTMLSpanElement>(null);
  const settled = step?.at === "plan" ? step.answer.status : "";
  useEffect(() => {
    if (!settled || settled === "loading") return;
    for (let el = top.current?.parentElement; el && el !== document.body; el = el.parentElement) if (el.scrollTop) el.scrollTop = 0;
  }, [settled]);
  // The person is at the foot of a long plan, by the button: the reason at the top is brought into sight, as on a form. Only
  // the name box can be refused by itself here; other fields' ids may be on a form on the page behind.
  useEffect(() => {
    if (applyRefused) focusWrong(problems.confirm ? ["pf-confirm"] : [], applyFrom.current, [REFUSAL_AT]);
  }, [applyRefused]); // eslint-disable-line react-hooks/exhaustive-deps
  // The page or row the open plan came from, read again while it is busy: its confirm waits until it settles.
  // Same cache entry as the page itself, so no second reader.
  const from = step?.at === "plan" ? step.from : undefined;
  const fromUrl = from ? pageApi(plugin, from.source) : null;
  const fromPage = useQuery({ queryKey: ["plugins", plugin, "page", from?.source], enabled: !!fromUrl, retry: false,
    queryFn: () => getPage(fromUrl!), refetchInterval: busyPoll });
  const held = from ? originBusy(fromPage.data, from.row) : null;
  const pageAt = step?.at === "page" ? step.source : undefined;
  const pageUrl = pageAt ? pageApi(plugin, pageAt) : null;
  const cardPage = useQuery({ queryKey: ["plugins", plugin, "page", pageAt], enabled: !!pageUrl, retry: false,
    queryFn: () => getPage(pageUrl!), refetchInterval: pagePoll });
  const cardFailure = useFailure(pageAt || "", cardPage);

  // A tool can decline in a successful response. There is nothing left to confirm.
  function showRefusal(answer: { status: string; message?: unknown; result?: unknown }, n: number) {
    const nested = (answer.result as { message?: unknown } | null)?.message;
    const words = [answer.message, nested].find((v): v is string => typeof v === "string" && !!v.trim());
    const message = words ? sentence(words.trim()) : "The tool declined this change.";
    if (fresh(n)) {
      // With ways on from there (also at the last step, when something changed since the plan) it is the same card as a plan's refusal.
      const ways = waysOf(plugin, (answer as { ways?: unknown }).ways);
      setFailure(message);
      setFailureTone(ways.length ? "crit" : "warn");
      setFailureDetails(ways.length ? undefined : JSON.stringify(answer, null, 2));
      setStep((s) => (ways.length ? waysCard(s, ways) : { at: "plan", title: s?.title || "Plan", answer: { status: "refused", plan: {} }, back: s?.at === "plan" ? s.back : undefined }));
    }
    return message;
  }

  const plan = useMutation({
    // `name` was typed by the person for this one plan; it is not kept in `asked`, so a new plan asks for it again.
    mutationFn: ({ body, card: n, name }: { body: Record<string, unknown>; card: number; name?: string }) =>
      askPlan(plugin, name ? { ...body, confirm: name } : body, () => fresh(n)),
    onMutate: ({ body, card: n }) => { if (fresh(n)) { reset(); asked.current = body; } },
    onSuccess: (a, { card: n }) => {
      if (!fresh(n)) return;
      if (a?.status === "refused") {
        showRefusal(a, n);
        return;
      }
      // A plan the console cannot read is never offered for a confirm: it needs a status in words and,
      // unless there is nothing to do, the plan itself to send back.
      const ok = !!a && typeof a === "object" && typeof a.status === "string"
        && (a.status === "nothing to do" || (!!a.plan && typeof a.plan === "object" && !Array.isArray(a.plan)));
      if (!ok) {
        setFailure("The tool sent a plan the console cannot read; nothing was changed.");
        setStep((s) => ({ at: "plan", title: s?.title || "Plan", answer: { status: "refused", plan: {} } }));
        return;
      }
      // A plan made from a form opened on a page (Resize on a warehouse) keeps where it was pressed and its undo
      // line, so its confirm waits while that page is busy too.
      setStep((s) => ({ at: "plan", title: s?.title || "Plan", answer: cleanPlanAnswer(a),
        undo: s?.at === "plan" || s?.at === "form" ? s.undo : undefined,
        said: s?.at === "plan" ? s.said : undefined,
        from: s?.at === "plan" || s?.at === "form" ? s.from : undefined, back: backFrom(s) }));
    },
    onError: (e, { body, card: n, name }) => {
      if (!fresh(n)) return;
      // The tool says no and sends the ways on from there: a card of its own, with the reason and the buttons.
      const ways = e instanceof ApiError ? waysOf(plugin, e.ways) : [];
      if (ways.length && e instanceof ApiError) {
        const reasons = Object.values(e.fields).filter((m) => typeof m === "string" && m);
        setFailure(reasons.length ? reasons.map(sentence).join(" ") : e.message);
        setFailureTone("crit");
        setFailureNext(e.next || "Nothing was changed.");
        applyFrom.current = document.activeElement;
        setApplyRefused((x) => x + 1);
        setStep((s) => waysCard(s, ways));
        return;
      }
      // Only the name is missing: the box for it, with the tool's reason, on a card that leads back to where it was asked.
      if (e instanceof ApiError && wantsName(e, body)) {
        setFailure(refusalWords(e, true));
        setFailureTone("warn");
        setFailureDetails(e.details);
        setFailureNext(e.next);
        setProblems(e.fields);
        setTyped(name || "");
        setNamePlan(true);
        applyFrom.current = document.activeElement;
        setApplyRefused((x) => x + 1);
        setStep((s) => (s?.at === "plan" ? { ...s, answer: { status: "refused", plan: {} } }
          : { at: "plan", title: s?.title || "Plan", answer: { status: "refused", plan: {} }, ...(s?.at === "form" ? { undo: s.undo, from: s.from, back: backFrom(s) } : {}) }));
        return;
      }
      // On an open form each reason stands by its field, so the top line does not say it again. A calm form has them all in its own
      // box on top, so there a line that only counts them is left out.
      const boxed = step?.at === "form" && qc.getQueryData<PageDoc>(["plugins", plugin, "form", step.source])?.look === "calm";
      setFailure(boxed && e instanceof ApiError && !saysMore(e) ? null : e instanceof ApiError ? refusalWords(e, step?.at === "form") : e instanceof Error ? e.message : "The plan could not be made.");
      setFailureDetails(e instanceof ApiError ? e.details : undefined);
      setFailureNext(e instanceof ApiError ? e.next : undefined);
      // A 4xx answer is the tool (or the console's checks) saying no, with a reason: needs attention, not broken.
      setFailureTone(e instanceof ApiError && e.status >= 400 && e.status < 500 ? "warn" : "crit");
      const fields = e instanceof ApiError ? e.fields : {};
      setProblems(fields);
      setRefused(++refusals.current);
      // A form on the page itself: close the panel so the problems show beside the fields. Anything else (an
      // action that opens straight on its plan, such as Delete) keeps the card open and says why there, with no
      // "Working out" line left behind.
      setStep((s) => {
        if (s?.at !== "plan" || s.answer.status !== "loading") return s;
        if (s.onPage && Object.keys(fields).length) return null;
        return { ...s, answer: { status: "refused", plan: {} } };
      });
    },
  });
  const apply = useMutation({
    mutationFn: ({ a }: { a: PlanAnswer; card: number }) => postJson<{ status: string; message?: string; next?: unknown; open?: unknown; result?: unknown }>(
      `/api/v1/plugins/${encodeURIComponent(plugin)}/apply`, { plan: a.plan, ...(a.confirm_name ? { confirm: isName(typed, a.confirm_name) ? a.confirm_name : typed } : askName ? { confirm: typed.trim() } : {}) }),
    // Once sent, what was typed is not offered again: pressing it a second time would ask for the same change twice.
    // An earlier refusal goes as well, or it would still stand above "Done"; the typed name stays.
    onMutate: ({ card: n }) => { forgetDraft(draft.current); if (fresh(n)) clearFailure(); },
    onSuccess: (r0, { a, card: n }) => {
      // An answer with no status in words: said so, never a blank card.
      const r = r0 && typeof r0 === "object" && typeof r0.status === "string" ? r0
        : { status: "not known", message: undefined, next: undefined, open: undefined, result: r0 ?? undefined };
      // Pages and the Now box at once; the Needs you feed when the panel closes (an item may go away).
      qc.invalidateQueries({ queryKey: ["plugins"], predicate: (q) => q.queryKey[1] !== "needs" });
      sendTabEvent({ kind: "changed", plugin });
      onChanged?.();
      if (r.status === "refused") {
        toast(showRefusal(r, n), "warn");
        if (fresh(n)) setApplyRefused((x) => x + 1);
        return;
      }
      // On and off times: the tool's own sentence, as it says when they count first, or that they wait for a yes.
      // The same for a plan with ways on (its times are saved, or are not), and for a change on the way to one.
      const done = readDone(a, r), speaks = backOf(plugin, a.back) || onward.current || done || a.undoes;
      if (fresh(n) && (r.status === "done" || done)) ticked.current?.saved();
      const message = (fresh(n) && ((r.status === "done" && (speaks || timesPlan(a, asked.current))) || (r.status === "differs" && speaks)) && ownSentence(r.message)) || applyWords(r);
      // A card closed while the change was made stays closed; the toast below still says how it went.
      const next = typeof r.next === "string" && r.next.trim() ? r.next.trim() : undefined;
      const open = typeof r.open === "string" && pageApi(plugin, r.open) && (r.status === "done" || hasStarted(r)) ? r.open : undefined;
      // From a button on a card that shows how work goes: that card again, and the tool's words in the toast.
      const onCard = r.status === "done" && !onward.current && (!!open || (step?.at === "plan" && step.back?.at === "page"));
      // Done on the way to another plan: on to that one, before anything else.
      if (fresh(n) && r.status === "done" && onward.current) goOnward(message);
      else if (fresh(n)) setStep((s) => open ? { at: "page", title: s?.title || "", source: open }
        : r.status === "done" && s?.at === "plan" && s.back?.at === "page" ? s.back
        : { at: "done", title: s?.title || "Done", status: r.status, message: (next && ownSentence(r.message)) || message, next, result: r.result, many: done });
      toast(onCard ? ownSentence(r.message) ?? "Done." : r.status === "done" ? "Done." : message, r.status === "done" ? "ok" : hasStarted(r) ? "info" : r.status === "held" ? "warn" : "crit");
    },
    onError: (e, { a, card: n }) => {
      // It may have gone through: the page behind is read again, so "look again" shows what is there.
      // Someone else was first (409), or what it was about is gone: the old plan cannot be confirmed any more, and the page
      // behind is read again too, so it shows what is there now.
      const late = e instanceof ApiError && [404, 409, 410].includes(e.status);
      if (late || unsure(e)) void qc.invalidateQueries({ queryKey: ["plugins"], predicate: (q) => q.queryKey[1] !== "needs" });
      // Only the box for the name has a place of its own on this card, and only while the plan stands.
      // A tool that asks for the name only now, with no `confirm_name` in its plan: the box is drawn for the next press.
      if (fresh(n) && !late && !a.confirm_name && e instanceof ApiError && Object.hasOwn(e.fields, "confirm")) setAskName(true);
      const beside = fresh(n) && !late && e instanceof ApiError && (!!a.confirm_name || Object.hasOwn(e.fields, "confirm")) && Object.keys(e.fields).every((k) => k === "confirm");
      const words = e instanceof ApiError ? refusalWords(e, beside) : e instanceof Error ? e.message : "The change could not be made.";
      if (!fresh(n)) { toast(words, "crit"); return; }
      setFailure(words);
      setApplyRefused((x) => x + 1);
      // As for the plan: a 4xx is the tool saying no with a reason (amber), anything else broke (red).
      setFailureTone(e instanceof ApiError && e.status >= 400 && e.status < 500 ? "warn" : "crit");
      if (e instanceof ApiError) { setProblems(e.fields); setFailureDetails(e.details); setFailureNext(e.next); }
      if (late) {
        setStale(true);
        setFailureNext(e.next || (asked.current ? "The page now shows what is there. Make a new plan to see what would change from here."
          : "Close this and look at what is there now."));
        setStep((s) => (s?.at === "plan" ? { ...s, answer: { status: "refused", plan: {} } } : s));
      }
    },
  });
  /** The same request again, against what is there now. */
  const planAgain = () => {
    const body = asked.current;
    if (!body || step?.at !== "plan") return;
    const n = ++card.current;
    reset();
    setStep({ ...step, answer: { status: "loading", plan: {} } });
    once(() => plan.mutateAsync({ body, card: n }), `plan ${n}`);
  };

  /** The same request with the name the person typed, for a tool that makes no plan without it. */
  const planWithName = () => {
    const body = asked.current, name = typed.trim();
    if (!body || !name) return;
    const n = card.current;
    once(() => plan.mutateAsync({ body, card: n, name }), `plan ${n}`);
  };

  /** Asks for another plan in the open card. */
  const askAnother = (body: Record<string, unknown>, next: Omit<Extract<Step, { at: "plan" }>, "at" | "answer">) => {
    const n = ++card.current;
    reset();
    setStep({ ...next, at: "plan", answer: { status: "loading", plan: {} } });
    once(() => plan.mutateAsync({ body, card: n }), `plan ${n}`);
  };
  /** The change on the way is made, or was left: back to what it was for, asked for again. */
  const goOnward = (said?: string) => {
    const o = onward.current;
    if (!o) return;
    forgetDraft(draft.current);
    onward.current = null;
    draft.current = o.draft;
    ticked.current = o.ticked;
    askAnother(o.then, { title: o.title, back: o.back, undo: o.undo, from: o.from, said });
  };
  /** The tool's own Back: its form, with the answers it sent. */
  const openBack = (b: Back) => {
    if (step?.at !== "plan") return;
    if (step.onPage) { close(); return; }   // the form is on the page behind, as it was filled in
    ++card.current;
    reset();
    draft.current = formDraft(plugin, b.form);
    setStep({ at: "form", title: step.title, source: b.form, undo: step.undo, from: step.from, answers: b.fields });
  };
  const takeWay = (w: Way) => {
    if (step?.at !== "plan") return;
    if (w.back) openBack(w.back);
    else if (w.plan) askAnother(w.plan, { title: step.title, back: step.back, undo: step.undo, from: step.from, onPage: step.onPage });
    else if (w.form && w.then) {
      onward.current = { then: w.then, draft: draft.current, title: step.title, back: step.back, undo: step.undo, from: step.from, ticked: ticked.current };
      // The rows ticked belong to what comes after: this change is another one, and its plan must not get them.
      ticked.current = null;
      ++card.current;
      reset();
      draft.current = formDraft(plugin, w.form);
      setStep({ at: "form", title: w.label, source: w.form });
    }
  };

  /** The one way back from a plan: to the form it was made from, with the answers as they were (kept as a draft), or to the card its button is on. */
  const goBack = () => {
    if (step?.at !== "plan" || !step.back) return;
    ++card.current;
    reset();
    setStep(step.back);
  };

  const run: Run = (a, origin) => {
    onward.current = null;
    ticked.current = a.ticked ?? null;
    const n = ++card.current;
    const back = step?.at === "page" ? step : undefined;
    reset();
    draft.current = a.form && formDraft(plugin, a.form);
    if (a.setup_step) { go(setupPath(plugin, a.setup_step)); return; }
    if (a.tab && a.text !== undefined) { setStep(null); putQuery(plugin, a.tab, a.text); }
    if (a.tab) { go(`/p/${encodeURIComponent(plugin)}/${encodeURIComponent(a.tab)}`); return; }
    if (a.form) { setStep({ at: "form", title: a.label, source: a.form, undo: a.undo, from: origin }); return; }
    if (a.plan) {
      setStep({ at: "plan", title: a.label, answer: { status: "loading", plan: {} }, undo: a.undo, from: origin, back });
      // Look again at where it was pressed: someone else may have started it meanwhile (its confirm then waits).
      if (origin) void qc.invalidateQueries({ queryKey: ["plugins", plugin, "page", origin.source], exact: true });
      plan.mutate({ body: a.plan, card: n });
    }
  };
  const showPlan = (title: string, answer: PlanAnswer) => { onward.current = null; ticked.current = null; ++card.current; reset(); draft.current = undefined; asked.current = null; setStep({ at: "plan", title, answer: cleanPlanAnswer(answer) }); };
  /** A form drawn on the page itself: its answers become a plan in the panel. */
  const planFor = (title: string, body: Record<string, unknown>, from?: string) => once(() => {
    onward.current = null;
    ticked.current = null;
    const n = ++card.current;
    reset();
    draft.current = from;
    setStep({ at: "plan", title, answer: { status: "loading", plan: {} }, onPage: true });
    return plan.mutateAsync({ body, card: n });
  }, "page");
  const openForm = (title: string, source: string) => { onward.current = null; ticked.current = null; ++card.current; reset(); draft.current = formDraft(plugin, source); setStep({ at: "form", title, source }); };

  const close = () => {
    ++card.current;
    const changed = step?.at === "done" || step?.at === "page";
    // Cancelled on purpose. A form on the page itself is still there, with what was typed.
    if (!(step?.at === "plan" && step.onPage)) forgetDraft(draft.current);
    forgetDraft(onward.current?.draft);
    onward.current = null;
    setStep(null); reset();
    if (changed) qc.invalidateQueries({ queryKey: ["plugins", "needs"] });
    onClose?.();
  };
  let body: ReactNode = null;
  let footer: ReactNode = null;
  const nameField = (need: string, label?: string) => (
    <Field label={label || (need ? `Type ${need} to confirm` : "Type the name to confirm")} id="pf-confirm" error={problems.confirm}>
      <input id="pf-confirm" aria-invalid={!!problems.confirm || undefined} aria-describedby={problems.confirm ? "pf-confirm-err" : undefined} className={inputClass(!!problems.confirm)} value={typed} autoComplete="off" spellCheck={false}
        onChange={(e) => { setTyped(e.target.value); if (label && need && isName(e.target.value, need)) setProblems(({ confirm: _, ...rest }) => rest); }} />
    </Field>
  );
  if (step?.at === "form") {
    body = <FormLoader key={step.source} plugin={plugin} source={step.source} busy={plan.isPending} problems={problems} refused={refused} returned={step.returned} answers={step.answers}
      onCancel={() => (onward.current ? goOnward() : close())} cancelLabel={onward.current ? "Back" : undefined}
      onTitle={(title) => setStep((s) => (s?.at === "form" && s.source === step.source && s.title !== title ? { ...s, title } : s))}
      onSubmit={(base, fields) => { const n = card.current; once(() => plan.mutateAsync({ body: { ...base, ...ticked.current?.body, fields }, card: n }), `plan ${n}`); }} />;
  } else if (step?.at === "plan") {
    const a = step.answer;
    if (plan.isPending || a.status === "loading") body = <Waiting what="the exact changes" first="Working out the exact changes…" />;
    else if (a.status === "nothing to do") {
      const many = readMany(a);
      body = many ? <ManyNone lines={[a.summary || []].flat()} many={many} /> : <p>Nothing to change: it is already as asked.</p>;
      if (many) footer = <ButtonRow end>{step.back && <Button className="me-auto" onClick={goBack}>Back</Button>}<Button variant="primary" onClick={close}>Close</Button></ButtonRow>;
      if (onward.current) footer = <div className="flex justify-end"><Button variant="primary" onClick={() => goOnward()}>Go on</Button></div>;
    }
    else if (a.status === "refused" && namePlan) {
      body = nameField("");
      footer = (
        <ButtonRow end>
          {step.back && <Button className="me-auto" onClick={goBack}>Back</Button>}
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!typed.trim()} onClick={planWithName}>Show the plan</Button>
        </ButtonRow>
      );
    }
    else if (a.status === "refused") {
      // The reason is the failure above; field problems with no form to stand beside are listed here.
      const extra = Object.values(problems).filter((m) => m && !(failure || "").includes(m));
      body = step.ways?.length ? <RefusalWays ways={step.ways} take={takeWay} />
        : extra.length ? <ul className="list-disc ps-5" aria-label="What to change first">{extra.map((m) => <li key={m}>{sentence(m)}</li>)}</ul> : null;
      footer = (
        <ButtonRow end>
          {/* Pressed on a card that shows how work goes: "look at the card again" has a way there. */}
          {step.back?.at === "page" && <Button onClick={goBack}>Back</Button>}
          <Button onClick={close}>{step.ways?.length ? "Cancel" : "Close"}</Button>
          {stale && asked.current && <Button variant="primary" onClick={planAgain}>Make a new plan</Button>}
        </ButtonRow>
      );
    }
    else {
      // `apply: null`: the tool only shows this plan (the person may not do it yet, or it is a sample), so there is nothing to
      // confirm and nothing to type.
      const only = a.apply === null;
      const need = only ? "" : a.confirm_name || "";
      // Plan fold: with the tool's plain steps in view, its exact calls (or, without them, its full text)
      // sit under one closed row. A plan that comes as a bill (no steps, its own short text) folds its `details` the same way.
      // A tool that sends only the full text has no such row.
      const steps = Array.isArray(a.steps) && a.steps.length ? a.steps : null;
      // With ways on, the first paragraph is why: it stands with their buttons, above the rest.
      const ways = waysOf(plugin, a.ways);
      const lines = Array.isArray(a.summary) ? a.summary : [];
      const lead = ways.length && !steps && lines.length > 2 && lines[0].trim() && !lines[1].trim() ? lines[0] : undefined;
      const full = Array.isArray(a.summary) ? (lead ? lines.slice(2) : lines).join("\n") : a.summary || "";
      const exact = Array.isArray(a.details) ? a.details : [];
      // Lines the full text in view already holds are not said a second time.
      const technical = a.will ? dedent(exact).join("\n") : exact.length && (steps || !full.includes(exact.join("\n"))) ? dedent(exact).join("\n") : steps && planned(a.summary) ? full : "";
      // A plan that names several is drawn the same way, whatever its form asked.
      const many = readMany(a), about = timesPlan(a, asked.current), times = about || (many && plainPlan(a));
      // The name to type stands under every plan that needs it, whatever its shape.
      // With `good_to_know` it is the calmer card (contract section 4, "A calmer plan"); a question's second step and a plan of times
      // or for several keep their own.
      const calm = !!a.good_to_know && !a.will && !times;
      const nameBox = (need || (askName && !only)) && nameField(need, calm && need ? typeWords(a, need) : undefined);
      body = calm ? <div className="flex flex-col gap-3">
        {ways.length > 0 && <PlanWays lead={lead} ways={ways} take={takeWay} />}
        <CalmPlan a={a} only={only} steps={steps} full={planned(a.summary) ? full : ""} technical={technical} undo={step.undo} nameBox={nameBox} />
      </div> : times ? <div className="flex flex-col gap-3"><TimesPlan plan={times} notes={many ? otherNotes(a.notes, many) : a.notes} stepped={!!about} who={many && <ManyLists many={many} />}
        first={many?.off && <ManyOff off={many.off} open={(source, title) => { ++card.current; setStep({ at: "page", title, source, back: step }); }} />} />{nameBox}</div> : (
        <div className="flex flex-col gap-3">
          {ways.length > 0 && <PlanWays lead={lead} ways={ways} take={takeWay} />}
          {a.cost && <p className="rounded-tile bg-warn-soft px-3 py-2 text-[14px] [overflow-wrap:anywhere]" data-testid="plan-cost">{a.cost}</p>}
          {a.will ? <p>{only ? "This only shows what would change." : "Nothing changes until you press the button."}</p>
            : planned(a.summary) || steps ? <p>{only ? "This only shows what would change." : "These are the exact changes. Nothing changes until you confirm."}</p>
            : <NoData className="py-0" why={NO_PLAN.why} next={only ? "This plan cannot be confirmed here." : `Nothing changes until you confirm. ${NO_PLAN.next}`} />}
          {/* Plain steps when the tool sends them; else its full text, whole. No box that scrolls inside the card: the card scrolls. */}
          {a.will ? <WillWont a={a} undo={step.undo} />
            : steps ? <ol className="flex list-decimal flex-col gap-1 ps-6 [overflow-wrap:anywhere]" aria-label="The plan">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
            : planned(a.summary) && <pre className="whitespace-pre-wrap [overflow-wrap:anywhere] rounded-tile border border-line bg-panel-2 p-3 font-mono text-[12px]" aria-label="The plan">{full}</pre>}
          {!!a.notes?.length && <ul className="list-disc ps-5 text-caption text-muted [overflow-wrap:anywhere]" aria-label="Notes">{a.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
          {step.undo && !a.will && <p className="text-caption text-muted">{step.undo}</p>}
          {technical && (
            <div className="rounded-tile border border-line" data-testid="plan-technical">
              <FoldedFact f={{ label: "Technical details", details: "The exact calls, in order.", value: technical, copy: true, fold: true }} />
            </div>
          )}
          {nameBox}
        </div>
      );
      const look = !!failure && !apply.isPending;
      // One Back, by one rule: on to what a change on the way was for; else the tool's own Back with the answers it sent; else `step.back`.
      // The last stands on the left beside Cancel for on and off times, in Cancel's place for a question with cards.
      const own = onward.current ? undefined : backOf(plugin, a.back);
      const leftBack = onward.current ? () => goOnward() : own ? () => openBack(own) : times && step.back ? goBack : null;
      const backButton = leftBack && !calm && <Button className="me-auto" onClick={leftBack} disabled={apply.isPending}>{own?.label || "Back"}</Button>;
      // On the calmer card Back always stands in Cancel's place; from a form on the page itself it closes the card in front of it.
      const inPlace = calm ? leftBack || (step.back ? goBack : step.onPage ? close : null) : !leftBack && a.will && step.back ? goBack : null;
      const wrongName = () => {
        if (!calm || !need || isName(typed, need)) return false;
        setProblems({ confirm: `The name doesn't match. Type ${need} exactly.` });
        focusWrong(["pf-confirm"], document.activeElement);
        return true;
      };
      // Only shown: Back all the same, so another pick of the question can be looked at.
      footer = only ? <ButtonRow end>{backButton}{inPlace && <Button onClick={inPlace}>{own?.label || "Back"}</Button>}<Button onClick={close}>Close</Button></ButtonRow> : (
        <ButtonRow end>
          {backButton}
          {/* On a phone a line of its own above the two buttons; while empty it takes no room, the gap included. */}
          <NeedsLook on={look} className={look ? "me-auto self-center max-sm:basis-full" : "-me-2"} />
          {/* Nothing to cancel once the change is sent; the card can still be closed (it then says how it went in a toast). */}
          {inPlace ? <Button onClick={inPlace} disabled={apply.isPending}>{own?.label || "Back"}</Button>
            : <Button onClick={close} disabled={apply.isPending}>Cancel</Button>}
          <Button variant={need || askName || a.warn ? "danger" : "primary"} disabled={apply.isPending || !!held || (need ? !calm && !isName(typed, need) : askName && !typed.trim())} aria-busy={!!held || undefined}
            onClick={() => { if (wrongName()) return; applyFrom.current = document.activeElement; once(() => apply.mutateAsync({ a, card: card.current }), `apply ${card.current}`); }}>
            {held && <Spinner />}{apply.isPending ? "Making the changes…" : a.confirm_label || "Make these changes"}
          </Button>
          {held && <p className="flex basis-full items-center justify-end gap-1.5 text-caption text-muted" role="status"><Spinner />{sentence(held)} Confirm waits until it settles.</p>}
        </ButtonRow>
      );
    }
  } else if (step?.at === "page") {
    const doc = cardPage.data, buttons = doc?.kind === "detail" ? doc.actions || [] : [];
    const press = (a: Action) => run(a, { source: step.source });
    const last = buttons.some((a) => a.primary && !a.warn);
    const button = (a: Action) => <Button key={a.key} variant={actionVariant(a, a.primary ? "primary" : "default")} disabled={!!busyWords(doc)} onClick={() => press(a)}>{a.label}</Button>;
    body = cardFailure ? <CardProblem error={cardFailure} again={cardPage.refetch} asking={cardPage.isFetching} back={close} to="the page" />
      : !doc ? <Waiting what="how it goes" /> : <DetailView doc={{ ...doc, actions: undefined }} run={run} plugin={plugin} source={step.source} lead />;
    footer = (
      <ButtonRow end>
        {step.back && <Button className="me-auto" onClick={() => { ++card.current; setStep(step.back!); }}>Back</Button>}
        {buttons.filter((a) => !a.primary).map(button)}
        <Button variant={last ? "default" : "primary"} onClick={close}>Close</Button>
        {buttons.filter((a) => a.primary).map(button)}
      </ButtonRow>
    );
  } else if (step?.at === "done") {
    body = (
      <div className={cn("flex flex-col gap-3", !step.next && !step.many && "[&>:first-child]:self-start")}>
        {step.many ? <ManyResult done={step.many} message={step.message} ok={step.status === "done"} /> : step.next ? <NoteBox note={{ tone: step.status === "done" ? "ok" : hasStarted(step) ? "idle" : "attention", title: step.message, line: step.next }} live /> : <><StatusPill tone={step.status === "done" ? "ok" : hasStarted(step) ? "info" : step.status === "held" ? "warn" : "crit"}>
          {step.status === "done" ? "Done" : hasStarted(step) ? "Started" : step.status === "held" ? "Held" : sentence(step.status).replace(/\.$/, "")}
        </StatusPill>
        <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{step.message}</p></>}
        {step.result !== undefined && (
          <FoldedText short summary="text-caption text-muted" title="Details">
            {calls(step.result).length > 0 && (
              <ul className="mt-2 flex flex-col gap-1" aria-label="Steps">
                {calls(step.result).map((c, n) => (
                  <li key={n} className="flex items-baseline gap-2 text-[13px]">
                    <span className={cn("size-2 shrink-0 rounded-full", c.ok ? "bg-ok" : "bg-crit")} aria-hidden />
                    <span>{c.ok ? "Done" : "Refused"}</span>
                    <span className="break-all font-mono text-[11.5px] text-muted">{c.operation}{c.error ? ` (${c.error})` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2"><FoldedText short summary="text-caption text-muted" title="The tool's full answer">
              <pre className="mt-2 max-h-[40vh] overflow-auto rounded-tile bg-panel-2 p-3 font-mono text-[11.5px]">{JSON.stringify(step.result, null, 2)}</pre>
            </FoldedText></div>
          </FoldedText>
        )}
      </div>
    );
    const undo = step.many?.undo;
    footer = <div className="flex justify-end gap-2">
      {undo && <Button className="me-auto" onClick={() => { ++card.current; reset(); asked.current = null; ticked.current = null; setStep({ at: "plan", title: undo.title || step.title, answer: cleanPlanAnswer(undo), back: step }); }}>Undo</Button>}
      <Button onClick={close}>Close</Button>
      {onward.current && <Button variant="primary" onClick={() => goOnward()}>Go on</Button>}</div>;
  }
  const panel = (
    <Sheet open={step !== null} onOpenChange={(o) => !o && close()} title={(step?.at === "plan" && step.answer.title) || (step?.at === "page" && cardPage.data?.title) || step?.title || ""} wide={step?.at === "form"} tall={step?.at === "form"}
      tone={step?.at === "plan" && step.answer.apply !== null && (step.answer.confirm_name || step.answer.warn) ? "crit" : undefined}
      footer={footer}>
      <span ref={top} aria-hidden />
      {step?.at === "plan" && step.said && step.answer.status !== "loading" && <WayDone said={step.said} />}
      {failure && <div id={REFUSAL_AT} className="mb-3"><Problem error={new Error(failure)} tone={failureTone} details={failureDetails} next={failureNext} /></div>}
      {body}
    </Sheet>
  );
  return { run, showPlan, openForm, planFor, panel, problems, refused, planning: plan.isPending };
}

// ---------------------------------------------------------------- a Needs you item from a plug-in

/**
 * One item of the Needs you feed from a plug-in, in the card its row on Home opens or in a tool's own card : the question, why now, 2 to 4
 * choices with the suggested one first and picked, optional own words, details folded away.
 */
export function PluginNeedItem({ need, onAnswered, titled = false }: { need: import("@/lib/plugins").PluginNeed; onAnswered?: () => void; /** The card around it has the title already. */ titled?: boolean }) {
  const choices = need.choices || [];
  const first = choices.find((c) => c.suggested)?.key || choices[0]?.key || "";
  const [pick, setPick] = useState(first);
  // The same id asking something else: a pick made for the old question
  // is not kept for the new one; the suggested choice is marked again, as on a question just opened.
  const [asked, setAsked] = useState(need.seen);
  if (asked !== need.seen) { setAsked(need.seen); setPick(first); }
  const key = `need ${need.plugin} ${need.id}`;
  const [own, setOwn] = useState(() => keptDraft<string>(key) || "");
  useDraft(key, own, !!own.trim());
  const here = useHere();
  const [err, setErr] = useState<{ text: string; tone: "warn" | "crit"; own?: boolean } | null>(null);
  const toast = useToast();
  const qc = useQueryClient();
  // The feed is read again only when the panel closes, so an answer that brings a plan keeps its panel open.
  const refresh = () => { qc.invalidateQueries({ queryKey: ["plugins", "needs"] }); onAnswered?.(); };
  const actions = usePluginActions(need.plugin, undefined, refresh);
  const answer = useMutation({
    mutationFn: (body: Record<string, unknown>) => postJson<{ status: string; until?: string; message?: string } & Partial<PlanAnswer>>(
      `/api/v1/plugins/${encodeURIComponent(need.plugin)}/needs/${encodeURIComponent(need.id)}/answer`, body),
    onMutate: () => { setErr(null); forgetDraft(key); },
    onSuccess: (r) => {
      if (r.plan && r.status === "plan" && here.current) {
        actions.showPlan(need.title, { status: "planned", plan: r.plan, summary: r.summary, notes: r.notes, confirm_name: r.confirm_name, confirm_label: r.confirm_label, warn: r.warn, title: r.title, apply: r.apply });
        return;
      }
      // The tool's own words when it sent some ("Backups moved."), else its status as a sentence.
      const untilAt = r.until ? toMs(r.until) : null;
      const zone = untilAt !== null ? zoneName(untilAt) : "";
      toast(r.status === "snoozed" ? `Hidden${r.until ? ` until ${when(r.until)}${zone ? ` ${zone}` : ""}` : ""}.`
        : r.message ? sentence(r.message) : sentence(r.status === "nothing to do" ? "nothing to change" : r.status),
      r.status === "plan" ? "info" : saysNo(r.status) ? "warn" : "ok");
      refresh();
    },
    // A question that is gone (answered already, by someone else,
    // or expired: 410) leaves the feed with a note; one that changed meanwhile (409) is read again. A refusal (4xx)
    // is amber, something broken red, as on the plan card.
    onError: (e) => {
      const status = e instanceof ApiError ? e.status : 0;
      const text = e instanceof Error ? e.message : "The answer could not be sent.";
      if (status === 410) { toast(text, "warn"); refresh(); return; }
      if (own.trim()) keepDraft(key, own);
      if (!here.current) toast(text, "crit");
      const why = need.own_words && e instanceof ApiError && Object.hasOwn(e.fields, "own_words") ? e.fields.own_words : "";
      setErr({ text: why || text, tone: status >= 400 && status < 500 ? "warn" : "crit", own: !!why });
      if (status === 409) refresh();
    },
  });
  const once = useOnce();
  const send = () => once(() => answer.mutateAsync({ ...(own.trim() ? { own_words: own.trim() } : { choice: pick }), ...(need.seen ? { seen: need.seen } : {}) }));
  const ownId = `need-own-${need.plugin}-${need.id}`;
  return (
    <div className="flex flex-col gap-2.5 px-[18px] py-3">
      <div>
        {!titled && <div className="font-medium"><Said text={need.title} /></div>}
        <div className="text-caption text-muted">{need.why && <><Said text={need.why} /> · </>}from {need.plugin_name}</div>
      </div>
      {need.setup_step && <SetupStepButton plugin={need.plugin} step={need.setup_step} size="sm" />}
      {need.action?.page && <NeedPageButton need={need} label={(!choices.length && !need.own_words && need.button) || need.action.label} size="sm" />}
      {need.action && !need.action.page ? (
        <div><Button size="sm" variant={actionVariant(need.action, "primary")} onClick={() => actions.run(need.action!)}>{need.action.label}</Button></div>
      ) : (choices.length > 0 || need.own_words) && (
        <>
          <Choice label={need.title} name={`need-${need.plugin}-${need.id}`} value={pick} onPick={setPick}
            options={choices.map((c) => ({ value: c.key, label: c.label }))} />
          <p className="text-caption text-muted"><Said text={choices.find((c) => c.key === pick)?.what} /></p>
          {need.own_words && (
            <div className="flex flex-col gap-1">
              <input aria-label="Or in your own words" placeholder="Or in your own words" className={inputClass(!!err?.own)} value={own} maxLength={OWN_WORDS_MAX}
                aria-invalid={err?.own || undefined} aria-describedby={err?.own ? `${ownId}-err` : undefined}
                onChange={(e) => { setOwn(e.target.value); if (err?.own) setErr(null); }} />
              <Full value={own} max={OWN_WORDS_MAX} />
              {err?.own && <Wrong id={`${ownId}-err`} text={err.text} />}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant={need.setup_step || need.action ? "default" : "primary"} disabled={answer.isPending || (!pick && !own.trim())} onClick={send}>{answer.isPending ? "Sending…" : "Answer"}</Button>
            {need.undo && <span className="text-caption text-muted">{need.undo}</span>}
          </div>
        </>
      )}
      {err && !err.own && <p className={`text-caption ${err.tone === "warn" ? "text-warn" : "text-crit"}`} role="alert" data-tone={err.tone}>{err.text}</p>}
      {need.details && <FoldedText short summary="text-caption text-muted" title="Details"><Details>{need.details}</Details></FoldedText>}
      {actions.panel}
    </div>
  );
}

/** Characters an answer in own words may have (the server's OWN_WORDS_MAX). */
const OWN_WORDS_MAX = 2000;

/** The refusal at the top of the open card. */
const REFUSAL_AT = "form-refusal";

const formDraft = (plugin: string, source: string) => `form ${plugin} ${source}`;

function FormLoader({ plugin, source, onSubmit, busy, problems, refused, onCancel, cancelLabel, answers, onTitle, returned }: {
  cancelLabel?: string; answers?: Values;
  plugin: string; source: string; busy: boolean; problems: Record<string, string>; refused: number; onCancel?: () => void;
  onSubmit: (base: Record<string, unknown>, fields: Values) => void;
  /** The form's own title, once it is read: the card is named by it, not by the button that opened it. */
  onTitle: (title: string) => void;
  returned?: boolean;
}) {
  const url = formApi(plugin, source);
  const q = useQuery({ queryKey: ["plugins", plugin, "form", source], enabled: !!url, retry: false, queryFn: ({ signal }) => onceStarted(plugin, () => getForm(url!), () => !signal.aborted) });
  const failure = useFailure(source, q);
  const own = typeof q.data?.title === "string" ? q.data.title.trim() : "";
  useEffect(() => { if (own) onTitle(own); }, [own]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!url) return <Problem error={new Error("This form is at an address the console does not follow.")} />;
  if (failure && !q.data) return <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />;
  if (!q.data) return <Waiting what="the form" />;
  return (
    <>
      <TooLong doc={q.data} />
      <LeftOut doc={q.data} />
      <FormView doc={q.data} busy={busy} problems={problems} refused={refused} onCancel={onCancel} cancelLabel={cancelLabel} answers={answers} draft={formDraft(plugin, source)} returned={returned} plugin={plugin} onSubmit={(fields) => onSubmit(q.data.submit?.plan || {}, fields)} />
    </>
  );
}
