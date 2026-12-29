import { LEDGER, LEDGER_NAME } from "@/lib/ledger";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { CostChart, Legend, Swatch, type CostSeries } from "@/components/blocks/costs-chart";
import { BudgetCard, BudgetRow, ItselfYes, ToneBox, UsedBar } from "@/components/blocks/costs-budget";
import { Bar, CostCards, withFields, type DailyPlan, type Pop, failedTone, Note } from "@/components/blocks/costs-cards";
import { ChangedView } from "@/components/blocks/costs-changed";
import { BudgetsView } from "@/components/blocks/costs-budgets";
import { BudgetOnTab } from "@/pages/setup/ledger/BudgetOnTab";
import { COST_STEPS, CostSteps, NotSplit, type CostStep } from "@/components/blocks/costs-steps";
import { PairView } from "@/components/blocks/costs-pair";
import { SavingsView } from "@/components/blocks/costs-savings";
import { MonthReport } from "@/components/blocks/month-report";
import { Pill } from "@/components/blocks/costs-press";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { ANY_BUDGET, BUDGET_ITEM } from "@/components/blocks/needs-count";
import { NotAnswering, ToolNeeds } from "@/pages/home/ToolNeeds";
import { costsNeedsFirst } from "@/lib/needs-first";
import { applyWords, Spinner } from "@/components/blocks/plugin-kit";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Table } from "@/components/blocks/tiles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ListPages } from "@/components/ui/list-pages";
import { OutLink } from "@/components/ui/out-link";
import { RoundFilter } from "@/components/ui/round-filter";
import { SearchField } from "@/components/ui/search-field";
import { WordSwitch } from "@/components/ui/word-switch";
import { ApiError, postJson } from "@/lib/api";
import { BUSY_FAST, BUSY_SLOW } from "@/lib/busy";
import { dayName, jumped, less, monthName, plus, range, readWords, shortMonth, total, usd, VIEWS, type CostGroup, type Costs, type Dim, type IdleThing, type Money, type Unused, type View, type ReadHow } from "@/lib/costs";
import { readEarly, readItself, readWarns, type Early, type Itself, type Warn } from "@/lib/costs-budget";
import { bucketsOpen, bucketsSource, CHANGED, PAIR, readBuckets, readChanged } from "@/lib/costs-lists";
import { BUDGETS, readBudgets, readSavings, SAVINGS } from "@/lib/costs-savings";
import { asksYes, firstOnWay, readCosts, readRows, readUnused, whereSource } from "@/lib/costs-read";
import { stampTitle } from "@/lib/format";
import { monthSource } from "@/lib/month-report";
import { useOnce } from "@/lib/once";
import { ownSentence } from "@/lib/own-words";
import { UNREADABLE } from "@/lib/page-shape";
import { awsConsoleUrl, cleanPlanAnswer, tabPath, usePlugins, type NeedsFirst, type PlanAnswer, type PluginInfo } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { useScreen } from "@/lib/use-screen";
import { sortRows, type SortState } from "@/lib/table-sort";
import { sendTabEvent } from "@/lib/tabs";
import { cn } from "@/lib/utils";
import { toolPage } from "@/pages/aws-connection";
import { useToast } from "@/shell/toast";

// The Costs pages: Overview, Where it goes, What changed, Savings (Not in use with an older tool) and Budgets, from the Costs tool's
// answers (contract costs-1). The tool sends the numbers it has kept; opening a page asks AWS nothing.

const GREY = "rgb(var(--cat-7))", ACCENT = "rgb(var(--cat-1))";
/** The chart colours in their order. */
const INKS = [1, 2, 3, 4, 5, 6].map((n) => `rgb(var(--cat-${n}))`);
const DIMS: Record<Dim, { one: string; head: string; tab: string; tag: string }> = {
  tool: { one: "tool", head: "Tool", tab: "By tool", tag: "" },
  project: { one: "project", head: "Project", tab: "By project", tag: "Project" },
  owner: { one: "owner", head: "Owner", tab: "By owner", tag: "Owner" },
};
const ORDER: Dim[] = ["tool", "project", "owner"];
const PAGE_ROWS = 25;
/** This browser hides "By project" and "By owner" while AWS does not split by them. */
const HIDE_KEY = "tidewater-costs-hide-tags";
const remembered = (key: string) => { try { return localStorage.getItem(key) === "1"; } catch { return false; } };
const remember = (key: string, on: boolean) => { try { if (on) localStorage.setItem(key, "1"); else localStorage.removeItem(key); } catch { /* it holds until the page is left */ } };
const OTHER = "other";

const link = "touch-44 text-accent underline underline-offset-2 hover:no-underline";
/** A word on the state of the numbers, beside the title. `old`: its dot is red. */
export const Tag = ({ children, dot, dashed, old }: { children: ReactNode; dot?: boolean; dashed?: boolean; old?: boolean }) => (
  <span className={cn("inline-flex h-[28px] items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 text-[12.5px] font-medium", dashed ? "border-dashed border-line-2 text-muted" : "border-line-2")}>
    {dot && <span aria-hidden className={cn("size-2 rounded-full", old ? "bg-crit" : "bg-ok")} />}{children}
  </span>
);
/** A switch between a few ways to split the costs. */
const Segments = <T extends string>({ items, value, set }: { items: { key: T; label: string }[]; value: T; set: (v: T) => void }) => <WordSwitch items={items} value={value} onChange={set} label="Split by" look="soft" wrap />;

/** A plan the tool takes no more (used once already, or older than 15 minutes) is told under "plan"; no page has a box for it, so it is the message. */
const planTold = (e: unknown) => {
  const why = e instanceof ApiError && typeof e.fields.plan === "string" ? e.fields.plan.trim() : "";
  return why ? new ApiError((e as ApiError).status, `${why[0].toUpperCase()}${why.slice(1)}${/[.!?]$/.test(why) ? "" : "."}`) : e;
};

const NO_PLAN = "The tool sent a plan the console cannot read; nothing was changed.";
/** A plan with something to read or type first. */
const hasMore = (plan: PlanAnswer) => !!(plan.apply === null || plan.confirm_name || plan.cost || plan.warn || plan.notes?.length);

/** Sends one of the page's own changes: planned anew at each press, then made, with no card between (each has had its yes, or changes nothing in
 *  AWS); a plan is good once, so none is kept. A plan with something to read first opens the plan card. Answers the tool's own words, or null when the card took over. */
function useSend(plugin: string, showPlan: (title: string, answer: PlanAnswer) => void) {
  const qc = useQueryClient();
  const api = `/api/v1/plugins/${encodeURIComponent(plugin)}`;
  type Raw = PlanAnswer & { message?: string; line?: unknown };
  const make = async (body: Record<string, unknown>): Promise<Raw> => {
    const raw = await postJson<Raw>(`${api}/plan`, body);
    if (!raw || typeof raw !== "object" || typeof raw.status !== "string") throw new Error(NO_PLAN);
    if (raw.status === "refused") throw new ApiError(409, ownSentence(raw.message) || "The tool declined this change.");
    const plan = cleanPlanAnswer(raw) as Raw;
    if (plan.status !== "nothing to do" && (!plan.plan || typeof plan.plan !== "object" || Array.isArray(plan.plan))) throw new Error(NO_PLAN);
    return plan;
  };
  const apply = async (title: string, plan: Raw): Promise<{ said: string | null; ok: boolean; raised?: boolean; undo: Record<string, unknown> | null } | null> => {
    if (plan.status !== "nothing to do" && hasMore(plan)) { showPlan(title, plan); return null; }
    try {
      if (plan.status === "nothing to do") return { said: ownSentence(plan.message), ok: true, undo: null };
      const done = await postJson<{ status: string; message?: string; state?: string; new_yes?: unknown; undo?: unknown }>(`${api}/apply`, { plan: plan.plan });
      if (done?.status !== "done") throw new Error(applyWords({ ...done, status: typeof done?.status === "string" ? done.status : "not known" }));
      return { said: ownSentence(done.message), ok: done.state === undefined || done.state === "ok", raised: !!done.new_yes,
        undo: done.undo && typeof done.undo === "object" && !Array.isArray(done.undo) ? (done.undo as Record<string, unknown>) : null };
    } catch (e) {
      throw planTold(e);
    } finally {
      sendTabEvent({ kind: "changed", plugin });
      await qc.invalidateQueries({ queryKey: ["plugins", plugin] });
    }
  };
  return {
    /** `agreed`: the sentence with a price that was pressed on. A plan that says another one is not made. */
    send: async (title: string, body: Record<string, unknown>, agreed?: string) => {
      const plan = await make(body);
      if (agreed !== undefined && ownSentence(plan.line) !== ownSentence(agreed)) throw new Error("What it costs, or what was paid so far, has changed. Nothing was asked. Read it again, then press once more.");
      return apply(title, plan);
    },
    /** The yes to reading by itself is planned when its card opens: the card shows the tool's line, and only a yes to that line sends the plan. */
    planDaily: async (read: "day" | "week"): Promise<DailyPlan> => {
      const answer = await make({ action: "daily", read }), line = ownSentence(answer.line);
      if (!line || answer.status === "nothing to do") throw new Error(NO_PLAN);
      return { line, answer };
    },
    apply,
    /** After a change: whether the page's newest answer asks this person for that yes. */
    asksNow: () => asksYes((qc.getQueryData(["plugins", plugin, "page", "/v1/pages/overview"]) as { answer?: unknown } | undefined)?.answer),
  };
}

export { useScreen };

/** Looks before it goes slower (a minute), and in all (five minutes). */
const FAST_LOOKS = 12, ALL_LOOKS = 28;
/** After the yes the tool reads within about half a minute: until the first numbers are there, or the tool says why not, the page looks again by
 *  itself. Only the tool is asked, never AWS. A page in a hidden browser tab waits; leaving the page ends it. */
function useFollowFirst(plugin: string, over: ReturnType<typeof useScreen>, set: ReturnType<typeof useScreen>) {
  const qc = useQueryClient();
  const settings = set.data?.answer, onWay = firstOnWay(over.data?.answer, settings);
  const { refetch } = over;
  useEffect(() => {
    if (!onWay) return;
    let looks = 0, left = false, timer: ReturnType<typeof setTimeout>;
    const wait = () => { timer = setTimeout(() => void look(), looks < FAST_LOOKS ? BUSY_FAST : BUSY_SLOW); };
    const look = async () => {
      if (document.visibilityState !== "hidden") {
        looks++;
        const { data } = await refetch();
        // It is over: the other screens were read before the numbers too.
        if (!firstOnWay(data?.answer, settings)) { await qc.invalidateQueries({ queryKey: ["plugins", plugin, "page"] }); return; }
      }
      if (!left && looks < ALL_LOOKS) wait();
    };
    wait();
    return () => { left = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the settings are part of onWay
  }, [onWay, plugin, qc, refetch]);
}

/** The Costs pages. Three of the tool's screens make one picture, so nothing is drawn before all three are there. */
export function CostsView({ info, source, showPlan }: { info: PluginInfo; source: string; showPlan: (title: string, answer: PlanAnswer) => void }) {
  const over = useScreen(info.id, "/v1/pages/overview"), idle = useScreen(info.id, "/v1/pages/idle"), set = useScreen(info.id, "/v1/pages/settings");
  useFollowFirst(info.id, over, set);
  const all = [over, idle, set], failed = all.find((q) => q.error);
  const costs = useMemo(() => (over.data && idle.data && set.data ? readCosts(over.data.answer, idle.data.answer, set.data.answer) : undefined), [over.data, idle.data, set.data]);
  // What a newer tool adds; an older one has no such page, and then nothing is said about it.
  const itself = useScreen(info.id, "/v1/pages/by-itself"), onWay = firstOnWay(over.data?.answer, set.data?.answer);
  const more = useMemo<More>(() => ({ early: readEarly(over.data?.answer), unused: readUnused(over.data?.answer), warns: readWarns(set.data?.answer), itself: itself.data ? readItself(itself.data.answer) : null, asked: !itself.isPending, onWay }),
    [over.data, set.data, itself.data, itself.isPending, onWay]);
  const again = () => Promise.all(all.filter((q) => q.error).map((q) => q.refetch()));
  const view = VIEWS.find((x) => source.split("?")[0] === `/v1/pages/${x}`) || "overview";
  // Needs you first (contract section 4): on Overview only. While the tool does not answer, a card over the old numbers stands in its place.
  const first = useMemo(() => (view === "overview" ? costsNeedsFirst(over.data?.answer) : null), [view, over.data]), down = !!first && info.answering === false;
  return (
    <>
      {failed && !(down && costs) && <ReadProblem error={failed.error} again={again} asking={all.some((q) => q.isFetching)} />}
      {costs ? <Pages costs={costs} more={more} reread={itself.refetch} info={info} view={view} first={first} down={down ? over.dataUpdatedAt : 0} showPlan={showPlan} month={monthSource(over.data?.answer)} />
        : costs === null ? <Problem error={new Error(UNREADABLE)} /> : !failed && <Waiting what="the costs" tool={info.name} />}
    </>
  );
}

/** `early`, `unused`, `warns`, `itself`: null from an older tool. `asked`: whether the tool has answered about reading by itself, with a no too. `onWay`: the first
 *  numbers are being read, and only the overview is asked again meanwhile. */
interface More { early: Early | null; unused: Unused | null; warns: Warn[] | null; itself: Itself | null; asked: boolean; onWay: boolean }

/** The page the tab asks for, with its title and boxes, and every change that can be started from it. */
function Pages({ costs, more, reread, info, view, first, down, showPlan, month }: { /** Null: the page as an older tool has it. */ first: NeedsFirst | null; /** When the numbers were read, while the tool does not answer; else 0. */ down: number; costs: Costs; more: More; reread: () => Promise<unknown>; info: PluginInfo; view: View; showPlan: (title: string, answer: PlanAnswer) => void; month: string | null }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [pop, setCard] = useState<Pop | null>(null);
  // Steps on AWS are a page, not a card: they are in the address, and Back leaves them.
  const steps = COST_STEPS.find((s) => s === params.get("steps"));
  const toSteps = (which: CostStep | null) => setParams((was) => { const next = new URLSearchParams(was); if (which) next.set("steps", which); else next.delete("steps"); return next; });
  const setPop = (p: Pop | null) => { if (p?.card !== "steps") return setCard(p); setCard(null); toSteps(p.which); };
  const [hidden, setHidden] = useState(() => remembered(HIDE_KEY));
  const [going, setGoing] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<Error | null>(null);
  const toast = useToast();
  const once = useOnce();
  const { send, planDaily, apply, asksNow } = useSend(info.id, showPlan);
  const plugins = usePlugins(useMe().data).data?.plugins;
  const trouble_at = useRef<HTMLDivElement>(null);
  useEffect(() => { if (trouble) trouble_at.current?.scrollIntoView?.({ block: "center" }); }, [trouble]);

  const by = params.get("by");
  // Before AWS splits by tag the costs by tool come first; the other two can be hidden in this browser until it does.
  const split = costs.tags.project || costs.tags.owner, away = !split && hidden;
  const dim: Dim = by === "tool" || away ? "tool" : by === "owner" || by === "project" ? by : split || by === "pair" ? "project" : "tool";
  // Project and owner in one list: only an older tool says that it has no such page, and then there is no button for it.
  // It needs both tags: before that it is not offered, and an address with it shows the costs by project (the quiet card stands there and by owner only).
  const both = costs.tags.project && costs.tags.owner, pairs = useScreen(info.id, view === "where" && both ? PAIR : null), none = pairs.error instanceof ApiError && pairs.error.status === 404;
  const hasPair = both && !none && (by === "pair" || !pairs.isPending), pair = view === "where" && by === "pair" && hasPair && !away;
  const changed = useScreen(info.id, view === "changed" ? CHANGED : null);
  // The list asks for the same first page, so it is read once; here only the line under the title and the mark beside it.
  const own = useScreen(info.id, view === "savings" ? SAVINGS : view === "budgets" ? BUDGETS : null).data?.answer;
  const savings = view === "savings" ? readSavings(own) : null, budgets = view === "budgets" ? readBudgets(own) : null;
  // The same for the buckets, once they are open: what is old there is said beside this title too.
  const grew = !!changed.data && !!readChanged(changed.data.answer).buckets?.button && bucketsOpen(params), buckets = useScreen(info.id, grew ? bucketsSource(params) : null).data;
  const mark = savings?.box?.pill || budgets?.old?.pill || (grew && buckets && readBuckets(buckets.answer)?.box?.pill);
  const setDim = (d: Dim | "pair") => setParams((old) => { const p = new URLSearchParams(old); p.set("by", d); return p; }, { replace: true });
  /** To one of the other pages; nothing when the tool has no such tab. */
  const to = (v: View, d?: Dim) => {
    // Savings takes the place of Not in use.
    const at = (page: View) => info.tabs.find((t) => t.source.split("?")[0] === `/v1/pages/${page}`), there = at(v) ?? (v === "idle" ? at("savings") : undefined);
    return there && (() => navigate(`${tabPath(info.id, there.key)}${d ? `?by=${d}` : ""}`));
  };
  /** To the tab the tool names for its box Not in use. */
  const toUnused = more.unused && (info.tabs.some((t) => t.key === more.unused!.tab) ? () => navigate(tabPath(info.id, more.unused!.tab)) : to("idle"));
  const color = (key: string | undefined) => {
    const at = costs.tools.filter((t) => t.key !== OTHER).findIndex((t) => t.key === key);
    return at < 0 ? GREY : INKS[at % INKS.length];
  };
  const openTool = (key: string) => {
    const there = plugins?.find((p) => p.id === key && p.tabs.length);
    return there && (() => navigate(tabPath(there.id, there.tabs[0].key)));
  };
  /** Runs one change; a failure is said above the page, unless the caller says it. */
  const run = (key: string, title: string, body: Record<string, unknown>, done: (said: string | null, ok: boolean) => void) => once(async () => {
    setGoing(key);
    setTrouble(null);
    try {
      const went = await send(title, body);
      setPop(null);
      if (went) done(went.said, went.ok);
    } catch (e) {
      setPop(null);
      setTrouble(withFields(e, "The change could not be made."));
    } finally {
      setGoing(null);
    }
  }, key);
  const readAgain = () => void run("again", "Read again", { action: "ask" }, (said, ok) => toast(said || "Done.", ok ? "ok" : "info"));
  const save = async (values: Record<string, unknown>) => {
    const went = await send(`${LEDGER_NAME} settings`, { action: "settings", values });
    // Saving is no yes: while the tool still waits for one, its card comes next.
    // A raised limit opens that card too: it says what was saved, and on a phone the message would lie over its buttons.
    const newYes = !!went?.raised && !!more.itself?.card;
    setPop(went && (asksNow() || newYes) ? { card: "daily", read: values.read as ReadHow | undefined } : null);
    if (went && !newYes) toast(went.said || "Saved.", "ok");
  };
  const sayYes = async (plan: DailyPlan) => {
    const went = await apply("Read the costs by itself", plan.answer);
    setPop(null);
    if (went) toast(went.said || "Saved.", went.ok ? "ok" : "info");
  };
  const saveBudget = async (values: Record<string, unknown>) => {
    const went = await send("Monthly budget", { action: "settings", values });
    setPop(null);
    if (went) toast(went.said || "Saved.", "ok");
  };
  const sayItself = async (plan: Record<string, unknown>) => {
    const went = await send("Read the costs by itself", plan);
    setPop(null);
    if (went) toast(went.said || "Saved.", went.ok ? "ok" : "info");
  };
  const gotIt = (id: string) => void run("seen", "Got it", { action: "seen", id }, (said) => toast(said || "Hidden until next month. The first box still shows it.", "ok"));
  const hide = (i: IdleThing) => void run(`hide ${i.key}`, "Hide", { action: "hide", id: i.key }, () =>
    toast(`${i.name} is hidden here. Nothing changed in AWS.`, "ok", costs.may.unhide ? { undo: () => send("Show again", { action: "unhide", id: i.key }) } : undefined));
  const showHidden = () => void run("unhide", "Show again", { action: "unhide", id: "all" }, () => {});

  const ok = costs.state === "ok";
  const read = ok && costs.read_at ? readWords(costs.read_at) : null;
  const title = view === "savings" ? "Savings" : view === "budgets" ? "Budgets" : view === "overview" || !ok ? LEDGER_NAME : { where: "Where it goes", changed: "What changed", idle: "Not in use" }[view];
  const days = ok ? range(costs.from, costs.to) : "";
  const sub = view === "savings" ? savings?.under || "What your tools found that would lower your bill."
    : view === "budgets" ? "What the whole account and each project should cost at most in a month. A budget only warns. It stops nothing in AWS."
    : !ok ? "What this AWS account spends, and on what."
    : view === "overview" ? "What this AWS account spends, and on what. One account, in US dollars, before credits."
    : view === "where" ? `${days}${costs.before_to ? `, set against the same days in ${monthName(costs.before_to)}` : ""}. Press a name to see what is behind it.`
    : view === "changed" ? (changed.data && readChanged(changed.data.answer).line) || "This month against the month before."
    : "Things you pay for that nothing seems to use. The amounts are list prices for a month, not your bill.";
  // The card for the yes is asked for on Overview only; there the box says how it stands, everywhere else the tool's line under the title.
  const waits = costs.needs_yes && costs.may.daily, box = waits && view === "overview" && costs.state !== "refused";
  const { early, warns, itself } = more, over = view === "overview", old = early?.state === "old";
  // The box of a newer tool, in place of the older one for the yes and of the tool's note where it tells the same.
  const told = over && !(itself?.box?.kind === "wrong" && costs.state === "refused") ? itself?.box ?? null : null;
  const instead = !!told && ["stopped", "too_low", "wrong"].includes(told.kind);
  const line = over && itself && !more.onWay ? itself.line : waits ? "" : null;
  const opens = { daily: () => setPop({ card: "daily" }), settings: () => setPop({ card: "settings" }) };
  const showTags = () => toSteps("tags"), hide2 = (on: boolean) => { remember(HIDE_KEY, on); setHidden(on); };
  const notSplit = (what: string) => <NotSplit by={what} name={info.name} show={showTags} hide={() => hide2(true)} />;
  const p: Part = { early, costs, color, setPop, to };
  const segments = <Segments<Dim | "pair"> items={[...ORDER.filter((d) => d === "tool" || !away).map((d) => ({ key: d, label: DIMS[d].tab })), ...(hasPair && !away ? [{ key: "pair" as const, label: "Project and owner" }] : [])]} value={pair ? "pair" : dim} set={setDim} />;
  const ask = (words: string) => <Button variant={box ? undefined : "primary"} onClick={() => setPop({ card: "again" })}>{words}</Button>;
  const seenId = early?.seen ? early.box?.id : undefined, gotItButton = seenId && <Button disabled={!!going} onClick={() => gotIt(seenId)}>{going === "seen" && <Spinner />}Got it</Button>;
  const blue = first ? "default" : "primary";   // the one blue button is the first row's
  // The box of a month over its budget is a row of Needs you for whoever may act on it; anybody else keeps the box.
  const asRow = !!first && !!early?.seen && (early.state === "likely" || early.state === "passed"), warnBox = ok && over && !asRow ? early?.box : null;
  const boxes = (
    <>
      {told && (
        <ToneBox tone={told.tone} title={told.title} testId="costs-itself" buttons={told.button && (told.button.opens === "connection"
          // Made-up data is connected to nothing: that Costs has no such page, and the button would lead to "Costs has no settings."
          ? (info.setup_page || info.settings) && <Button asChild variant={blue}><Link to={toolPage(info.id)}>{told.button.label}</Link></Button>
          : <Button variant={blue} onClick={opens[told.button.opens]}>{told.button.label}</Button>)}>{told.text}{instead && old && early?.stopped && ` ${early.stopped}`}</ToneBox>
      )}
      {box && more.asked && !itself && <AskBox changed={costs.daily_most !== null} open={() => setPop({ card: "daily" })} />}
      {/* The long lists say it themselves, in their box for old numbers. */}
      {ok && costs.note && !instead && !pair && !["changed", "savings", "budgets"].includes(view) && <Problem error={new Error([costs.note, over && early?.stopped].filter(Boolean).join(" "))} tone="warn" />}
      {warnBox && (
        <ToneBox tone="warning" title={warnBox.title} testId="costs-early" buttons={<>
          {costs.before_to && <Button variant={blue} onClick={to("changed") || (() => setPop({ card: "change" }))}>See what changed</Button>}
          <Button onClick={() => setPop({ card: "budget" })}>See the budget</Button>
          {gotItButton}
        </>}>{warnBox.words}</ToneBox>
      )}
      {over && itself?.meter && <UsedBar meter={itself.meter} />}
    </>
  );
  // With numbers to show, what stands in these boxes comes after the four numbers.
  const after = !!first && ok && over;
  if (steps) return <CostSteps key={steps} which={steps} name={info.name} plugin={info.id} close={() => toSteps(null)} go={toSteps}
    tryAgain={costs.may.ask ? () => { toSteps(null); setCard({ card: "again" }); } : undefined} />;
  return (
    <div className="flex flex-col gap-5" data-testid="costs">
      <PageHead title={title} pills={false} sub={<>{sub}{line && <span className="block">{line}</span>}{line === null && costs.daily_words && <span className="block"><DailyWords costs={costs} open={(read) => setPop({ card: "daily", read })} /></span>}</>} extra={(
        <>
          {mark && <Pill tone="warn"><span aria-hidden className="size-2 rounded-full bg-warn" />{mark}</Pill>}
          {ok && costs.counted_to && <Tag dot old={old}>Counted up to {dayName(costs.counted_to)}</Tag>}
          {costs.example && <Tag dashed>Example data</Tag>}
          <button type="button" className={link} onClick={() => setPop({ card: "how" })}>How it works</button>
          <button type="button" className={link} onClick={() => setPop({ card: "settings" })}>Settings</button>
        </>
      )} actions={ok ? (
        <div className="flex flex-wrap items-center gap-2.5 text-[12.5px] text-muted">
          {read && <span>Read <time dateTime={costs.read_at} title={stampTitle(new Date(costs.read_at!).getTime())}>{read}</time></span>}
          {costs.may.ask && <Button onClick={() => setPop({ card: "again" })}>Read again</Button>}
        </div>
      ) : undefined} />
      {trouble && <div ref={trouble_at}><Problem error={trouble} tone={failedTone(trouble)} details={trouble instanceof ApiError ? trouble.details : undefined} /></div>}
      {first && (down ? <NotAnswering info={info} at={down} /> : <ToolNeeds info={info} first={first} look={!!warnBox || (!!told && told.tone !== "info") || old}
        more={(n) => (n.plugin === info.id && ("kind" in n ? n.key.startsWith(`${ANY_BUDGET}/`) : BUDGET_ITEM.test(n.id)) ? gotItButton : null)} />)}
      {!after && boxes}
      {view === "budgets" && info.id === LEDGER && <BudgetOnTab />}
      {/* What the tools found does not wait for AWS's numbers. */}
      {view === "savings" ? <SavingsView plugin={info.id} plugins={plugins} without={costs.without_key} send={send} />
        : costs.state === "getting_ready" ? <GettingReady daily={costs.by_itself === "day"} how={() => toSteps("explorer")} />
        : costs.state === "refused" ? <Refused how={() => toSteps("linked")} retry={costs.may.ask ? () => setPop({ card: "again" }) : undefined} said={costs.note} />
        : costs.state === "never" ? <Blank title="The costs have not been read yet" buttons={costs.may.ask && ask("Read the costs")}><p>AWS has not been asked what this account spends.{costs.by_itself === "day" && ` Tidewater asks every morning${costs.may.ask ? ", or now if you want" : ""}.`}</p></Blank>
        : costs.state === "limit" || costs.state === "cut_short" || costs.state === "other" ? <Blank title="No costs to show" buttons={costs.state !== "other" && costs.may.ask && ask("Read the costs")}><p>{costs.note || "The tool has no numbers yet."}</p></Blank>
        : view === "overview" ? <Overview {...p} faded={!!down} after={after ? boxes : undefined} unused={more.unused} toUnused={toUnused || undefined} report={month && <MonthReport plugin={info.id} name={info.name} source={month} again={costs.may.ask ? () => setPop({ card: "again" }) : undefined} />} />
        : view === "changed" ? <ChangedView plugin={info.id} plugins={plugins} costs={costs} toOverview={to("overview")} openTool={openTool} ask={send} />
        : view === "budgets" ? <BudgetsView plugin={info.id} send={send} showTags={showTags} readAgain={() => setPop({ card: "again" })} />
        : pair ? <PairView plugin={info.id} costs={costs} setPop={setPop} segments={segments} off={notSplit(costs.tags.project ? "owner" : "project")} />
        : view === "where" ? <Where key={dim} {...p} plugin={info.id} dim={dim} off={notSplit(DIMS[dim].one)} segments={away ? <>{segments}<button type="button" className={link} onClick={() => hide2(false)}>Show “By project” and “By owner”</button></> : segments} />
        : <Idle {...p} plugins={plugins} openTool={openTool} hide={hide} showHidden={showHidden} going={going} />}
      {pop?.card === "budget" ? <BudgetCard plugin={info.id} budget={costs.settings.budget} warns={warns || []} may={costs.may.settings} save={saveBudget} close={() => setPop(null)} />
        : pop?.card === "daily" && itself?.card ? <ItselfYes card={itself.card} start={pop.read} yes={sayItself} reread={reread} close={() => setPop(null)} />
        : <CostCards budgetRow={warns && <BudgetRow costs={costs} warns={warns} open={() => setPop({ card: "budget" })} />} asksNewYes={!!itself?.card} plugin={info.id} costs={costs} pop={pop} setPop={setPop} color={color} openTool={openTool} busy={going === "again"} readAgain={readAgain} save={save} planDaily={planDaily} sayYes={sayYes} />}
    </div>
  );
}

interface Part {
  /** Only for Overview; null from an older tool. */
  early?: Early | null; costs: Costs; color: (tool: string | undefined) => string; setPop: (p: Pop) => void;
  to: (v: View, d?: Dim) => (() => void) | undefined;
}

/** Whether AWS splits by this at all; by tool it always does. */
const splits = (costs: Costs, dim: Dim) => dim === "tool" || costs.tags[dim];

/** In the tool's sentence on a raised limit, what is a link to the card for the new yes. */
const NEW_YES = "yes to the new amount";
/** The tool's own line on the reading by itself. With a limit raised above the old yes it ends in a sentence on that, and for who may say it the
 *  words for the new yes open its card. */
function DailyWords({ costs: { daily_words = "", new_yes, may }, open }: { costs: Costs; open: (read: "day" | "week") => void }) {
  if (!new_yes || !may.daily) return <>{daily_words}</>;
  const at = daily_words.lastIndexOf(NEW_YES), end = at < 0 ? daily_words.length : at + NEW_YES.length;
  const press = <button type="button" className={link} onClick={() => open(new_yes.read)}>{at < 0 ? `Say ${NEW_YES}` : NEW_YES}</button>;
  return at < 0 ? <>{daily_words} {press}.</> : <>{daily_words.slice(0, at)}{press}{daily_words.slice(end)}</>;
}

/** Nothing is read by itself until someone says how often. `changed`: there was a yes, for less often than the settings say now. */
function AskBox({ changed, open }: { changed: boolean; open: () => void }) {
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-3 bg-info-soft" data-testid="costs-ask">
      <div className="min-w-0 flex-[1_1_340px]">
        <b className="mb-0.5 block text-[15px] font-semibold">{changed ? "Reading every morning needs your yes" : "Costs are not read by themselves yet"}</b>
        {changed ? "The earlier yes was for once a week. Until there is a new one, nothing is read by itself." : "Choose how often Tidewater may ask AWS. You see the price first."}
      </div>
      <Button variant="primary" className="max-md:flex-[1_1_100%]" onClick={open}>{changed ? "See the price" : "Choose how often"}</Button>
    </Card>
  );
}

/** In the place of a page with nothing to show: why, and what can be done. */
export function Blank({ title, children, buttons }: { title: string; children: ReactNode; buttons?: ReactNode }) {
  return (
    <Card className="px-5 py-12 text-center sm:py-[52px]">
      <h2 className="page-title text-[22px] leading-tight">{title}</h2>
      <div className="mx-auto mt-2 flex max-w-[460px] flex-col gap-2 text-muted">{children}</div>
      {buttons && <div className="mt-3.5 flex flex-wrap justify-center gap-2">{buttons}</div>}
    </Card>
  );
}
/** AWS was asked and has no numbers yet. */
const GettingReady = ({ daily, how }: { daily: boolean; how: () => void }) => (
  <Blank title="AWS is getting your numbers ready" buttons={<Button onClick={how}>Open Cost Explorer once</Button>}>
    <p>AWS needs about a day the first time. This month comes first, and the past year a few days later.{daily && " Tidewater looks again tomorrow morning, so there is nothing for you to do."}</p>
    <p>“Not in use” takes longer: AWS watches for 14 days or more before it calls something idle.</p>
  </Blank>
);
/** AWS does not let this account see its costs: who can change that, and how. */
const Refused = ({ how, retry, said }: { how: () => void; retry?: () => void; said?: string }) => (
  <Blank title="AWS won’t show this account its costs" buttons={<><Button variant="primary" onClick={how}>Show me how</Button>{retry && <Button onClick={retry}>Try again</Button>}</>}>
    <p>Either Tidewater may not read costs in AWS yet, or this account belongs to an organization and its main account has switched off cost pages for the others. Only someone who can sign in to the main account can change the second.</p>
    {said && <p className="text-caption">{said}</p>}
  </Blank>
);

// ---------------------------------------------------------------- Overview

/** One of the numbers on top, with a bar where it has a whole; a button when it leads somewhere. */
function Tile({ label, value, said, small, amber, meter, children, go, press }: {
  label: string; value?: string; /** Words in place of the number. */ said?: string; small?: string; amber?: boolean; meter?: { value: number; of: number }; children: ReactNode; go: string; press?: () => void;
}) {
  const over = !!meter && meter.value > meter.of;
  const inner = (
    <>
      <span className="card-label">{label}</span>
      {said ? <b className="mt-1 text-[15px] font-semibold [overflow-wrap:anywhere]">{said}</b> : <span className="readout mt-1 text-[27px] leading-tight md:text-[32px]">
        <b className={cn("font-medium", amber && "text-warn")}>{value}</b>{small && <small className="font-sans text-[13px] font-normal text-muted max-md:block md:ms-1.5"> {small}</small>}
      </span>}
      {meter && <span className="my-1 block"><Bar value={meter.value} of={meter.of} color={over ? "rgb(var(--warn-solid))" : ACCENT} /></span>}
      <span className="flex-1 text-[13px] text-muted">{over && <span className="text-warn">{usd(meter!.value - meter!.of, 0)} over. </span>}{children}</span>
      {press && <span className="mt-2 text-[13px] font-medium text-accent">{go}</span>}
    </>
  );
  const box = "flex min-w-0 flex-col gap-0.5 rounded-card border border-line bg-panel p-3.5 text-start shadow-[var(--shadow)] md:px-[18px] md:py-4";
  return press ? <button type="button" onClick={press} className={cn(box, "hover:border-accent/50")}>{inner}</button> : <div className={box}>{inner}</div>;
}

/** The first box when the tool gives an early warning: how the month stands against the budget, and the way to the budget's own card. */
function MonthTile({ costs, early, month, setPop }: { costs: Costs; early: Early; month: string; setPop: Part["setPop"] }) {
  const { likely, settings: { budget } } = costs, own = `AWS’s own guess for all of ${month}.`, press = () => setPop({ card: "budget" }), label = "Likely this month";
  if (!budget) return <Tile label={label} value={usd(likely, 0)} go={costs.may.settings ? "Set a budget" : "See how it adds up"} press={press}>{likely === null ? "AWS gave no guess this time." : own} There is no budget to compare it with.</Tile>;
  const small = `of your ${usd(budget, 0)} budget`, go = "See the budget";
  if (early.state === "old") return <Tile label={label} value="?" small={small} go={go} press={press}>Not known while the numbers are old.</Tile>;
  const sure = likely !== null && early.state !== "too_early" && early.state !== "no_figures";
  return <Tile label={label} value={usd(likely, 0)} small={small} meter={sure ? { value: likely, of: budget } : undefined} go={go} press={press}>
    {likely === null ? "AWS gave no guess this time." : `${sure && likely <= budget ? `${usd(budget - likely, 0)} under. ` : ""}${own}`}
  </Tile>;
}

/** The box Not in use from a tool with Savings: the same sum and words as there. The tool's longer words are in the card further down. */
const UnusedTile = ({ unused: { amount, count, text, box, empty }, press }: { unused: Unused; press?: () => void }) => (
  <Tile label="Not in use" said={empty?.title} value={amount === null ? "?" : usd(amount)} small={amount === null ? undefined : "a month"} amber={count > 0 && amount !== null} go={count > 0 ? "See them" : "Open Savings"} press={press}>
    {!empty && text}{box && <span className="block text-warn">{box.title}</span>}
  </Tile>
);
/** The first few things not in use, with what each costs. */
const Things = ({ things }: { things: IdleThing[] }) => (
  <div>{things.slice(0, 4).map((i) => (
    <div key={i.key} className="flex items-center gap-3 border-t border-line py-[11px] first:border-t-0">
      <div className="min-w-0 flex-1"><b className="font-semibold [overflow-wrap:anywhere]">{i.name}</b><span className="block text-muted">{i.why}</span></div>
      <span className="font-mono text-[12.5px]">{usd(i.month)}</span>
    </div>
  ))}</div>
);
/** The card Not in use from a tool with Savings, in the tool's own words. */
const UnusedCard = ({ unused: { amount, count, first, not_shown, box, empty }, press }: { unused: Unused; press?: () => void }) => (
  <Card data-testid="costs-unused">
    <Head title="Not in use">{count > 0 && amount !== null && <span className="font-mono text-[12.5px] text-warn">{usd(amount)} a month</span>}</Head>
    {box && <p className="mb-2"><b className="block font-semibold text-warn">{box.title}</b>{box.text}</p>}
    {empty ? <p><b className="block font-semibold">{empty.title}</b>{empty.text}</p> : <Things things={first} />}
    {not_shown && <p className="mt-2 text-[12.5px] text-muted">{not_shown}</p>}
    {press && <Button className="mt-3.5" onClick={press}>{count > 0 ? `See all ${count.toLocaleString("en-US")}` : "Open Savings"}</Button>}
  </Card>
);

/** The first page: four numbers, the days, what is not in use, the largest of each kind and the months. */
function Overview({ early, costs, color, setPop, to, report, unused, toUnused, after, faded }: Part & { /** Under the four numbers, with the note on tags: the page has Needs you first. */ after?: ReactNode; faded?: boolean; report?: ReactNode; unused: Unused | null; toUnused?: () => void }) {
  const [split, setSplit] = useState<"tool" | "tag">("tool");
  const { budget } = costs.settings, last = costs.before_to && monthName(costs.before_to);
  // The guess is for the month the charts end in, which in its first days is not yet the month of the numbers.
  const now = costs.months[costs.months.length - 1]?.month || costs.to.slice(0, 7), month = monthName(now);
  const idleSum = atLeast(costs.idle_sum, costs.idle_unknown), untagged = costs.untagged;
  const series: CostSeries[] = costs.tools.map((t) => ({ name: t.name, color: color(t.key) }));
  const stack = (parts?: Record<string, Money> | null) => (parts ? costs.tools.map((t) => parts[t.key] ?? 0) : null);
  const name = (key: string) => costs.tools.find((t) => t.key === key)?.name || key;
  const openOne = (dim: Dim, key: string) => { const group = costs.groups[dim].find((g) => g.key === key); if (group) setPop({ card: "one", dim, group }); };
  const known = costs.days.filter((d) => d.parts);
  const big = costs.biggest, bigProject = big?.project && costs.tags.project ? costs.groups.project.find((g) => g.key === big.project) : undefined;
  const narrow = typeof window !== "undefined" && window.innerWidth < 600;
  return (
    <div className={cn("flex flex-col gap-5", faded && "opacity-50")} data-old={faded ? "" : undefined}>
      <div className="grid grid-cols-2 gap-2.5 md:gap-4 min-[1100px]:grid-cols-4">
        {early ? <MonthTile costs={costs} early={early} month={month} setPop={setPop} /> : <Tile label="Likely this month" value={usd(costs.likely, 0)} small={budget ? `of your ${usd(budget, 0)} budget` : undefined}
          meter={budget && costs.likely !== null ? { value: costs.likely, of: budget } : undefined} go="See how it adds up" press={() => setPop({ card: "month" })}>
          {costs.likely === null ? "AWS gave no guess this time." : `AWS’s own guess for all of ${month}.`}
        </Tile>}
        <Tile label={`So far, ${range(costs.from, costs.to)}`} value={usd(costs.so_far)} go="See what changed" press={last ? to("changed") || (() => setPop({ card: "change" })) : undefined}>
          {last ? `${plus(less(costs.so_far, costs.before))} against the same days in ${last}.` : "There is no month before it to compare with."}
        </Tile>
        {unused ? <UnusedTile unused={unused} press={toUnused} /> : costs.idle.length ? (
          <Tile label="Not in use" value={idleSum} small="a month" amber go="See them" press={to("idle")}>
            {costs.idle.length === 1 ? "1 thing you pay for and nothing uses." : `${costs.idle.length} things you pay for and nothing uses.`}
          </Tile>
        ) : !costs.looked.length ? <Tile label="Not in use" value="?" go="See why" press={to("idle")}>{costs.not_shown || "Nothing has been checked yet."}</Tile>
          : <Tile label="Not in use" value="$0" go="See what is checked" press={to("idle")}>{costs.not_shown || "Nothing found that you pay for and don’t use."}</Tile>}
        {costs.tags.project && (
          <Tile label="No project tag" value={usd(untagged.amount)} go="See what it is" press={() => setPop({ card: "untagged" })}>
            {!untagged.fixable ? "Only tax and fees, which can never have a tag."
              : `${untagged.amount !== null && costs.so_far ? `${Math.round((untagged.amount / costs.so_far) * 100)}% of the spend so far. ` : ""}It can’t be counted to a project.`}
          </Tile>
        )}
      </div>
      {after}
      {report}
      <div className="grid gap-4 min-[1100px]:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
        <Card>
          <Head title="Day by day">{costs.usual_day !== null && <span className="text-muted">{usd(costs.usual_day)} on a usual day {costs.to.startsWith(now) ? "this month" : `in ${monthName(costs.to)}`}</span>}</Head>
          <CostChart series={series} room={64} label={known.length ? `Cost of each day from ${dayName(known[0].day)} to ${dayName(known[known.length - 1].day)}, split by tool` : "Cost of each day, split by tool"}
            columns={costs.days.map((d) => ({ key: d.day, label: dayName(d.day), full: dayName(d.day), parts: stack(d.parts) }))} />
          <Legend series={series} />
          {big && big.amount !== null && last && (
            <p className="mt-3.5">Biggest change: <button type="button" className={link} onClick={() => openOne("tool", big.tool)}>{name(big.tool)}</button>
              {bigProject && <> for <button type="button" className={link} onClick={() => openOne("project", bigProject.key)}>{bigProject.name}</button></>}
              , <span className="font-mono text-[12.5px]">{plus(big.amount)}</span> against the same days in {last}.</p>
          )}
        </Card>
        {unused ? <UnusedCard unused={unused} press={toUnused} /> : <Card>
          <Head title="Not in use">{costs.idle.length > 0 && <span className="font-mono text-[12.5px] text-warn">{idleSum} a month</span>}</Head>
          {costs.idle.length ? (
            <>
              <Things things={costs.idle} />
              {costs.not_shown && <p className="mt-2 text-[12.5px] text-muted">{costs.not_shown}</p>}
              {to("idle") && <Button className="mt-3.5" onClick={to("idle")}>See all {costs.idle.length}</Button>}
            </>
          ) : costs.not_shown ? <p className="text-muted">{costs.not_shown}</p>
            : !costs.looked.length ? <p className="text-muted">Nothing has been checked yet.</p> : <p>Nothing.{costs.by_itself === "day" && " Tidewater looks again every morning."}</p>}
        </Card>}
      </div>
      <div className="grid gap-4 min-[1100px]:grid-cols-3">{ORDER.filter((d) => splits(costs, d)).map((d) => <Ranked key={d} dim={d} costs={costs} color={color} setPop={setPop} to={to} />)}</div>
      <Card>
        <Head title={`The last ${costs.months.length || 13} months`}><Segments items={[{ key: "tool", label: "All costs by tool" }, { key: "tag", label: "What has a project tag" }]} value={split} set={setSplit} /></Head>
        <CostChart room={1} label={`Cost of each of the last ${costs.months.length || 13} months`} series={split === "tool" ? series : TAGGED}
          columns={costs.months.map((m, i) => {
            const all = stack(m.parts), sum = all ? all.reduce((t, v) => t + v, 0) : 0, with_tag = Math.min(m.tagged ?? 0, sum), guess = Math.max(0, m.guess ?? 0);
            return { key: m.month, label: narrow ? shortMonth(m.month)[0] : shortMonth(m.month),
              full: `${shortMonth(m.month)} ${m.month.slice(0, 4)}${costs.to.startsWith(m.month) && m.month === now ? `, up to ${dayName(costs.to)}` : ""}`,
              parts: all && (split === "tool" ? all : [with_tag, sum - with_tag]), guess, top: all && !(narrow && i % 4) ? usd(sum + guess, 0) : undefined };
          })} />
        <Legend series={split === "tool" ? series : TAGGED} />
        <p className="mt-2 text-caption text-muted">
          {split === "tool" ? costs.guess.amount !== null && `The pale top of ${month} is AWS’s guess for the days still to come.`
            : !costs.tags.project ? "AWS has no split yet. It starts when the tags are switched on."
            : costs.tags_since ? `The tags were switched on in ${monthName(costs.tags_since)}. For earlier months, AWS has to fill them in: see “Backfill tags”.` : ""}
        </p>
      </Card>
      <Note flat>These numbers are a day or two behind and AWS can still change them until the bill is final, early next month. Your bill may differ a little because of credits, refunds and rounding.</Note>
    </div>
  );
}
/** A sum in which some amounts are not known. */
const atLeast = (sum: Money, unknown: number) => (sum !== null && unknown > 0 ? `at least ${usd(sum)}` : usd(sum));
const TAGGED: CostSeries[] = [{ name: "Has a project tag", color: ACCENT }, { name: "No project tag", color: GREY }];

/** The line over a card: its title, and what stands at the other end. */
const Head = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5"><h2 className="card-label">{title}</h2>{children}</div>
);

/** The six largest by tool, project or owner; a press shows what is behind one. */
function Ranked({ dim, costs, color, setPop, to }: Part & { dim: Dim }) {
  const rows = costs.groups[dim].slice(0, 6), max = Math.max(...rows.map((g) => g.amount || 0));
  return (
    <Card>
      <Head title={DIMS[dim].tab}>{to("where", dim) && <button type="button" className={link} aria-label={`See all, ${DIMS[dim].tab.toLowerCase()}`} onClick={to("where", dim)}>See all</button>}</Head>
      {rows.map((g) => (
        <button key={g.key} type="button" onClick={() => setPop({ card: "one", dim, group: g })}
          className="group grid w-full grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-1 border-t border-line py-2 text-start first-of-type:border-t-0">
          <span className="font-medium [overflow-wrap:anywhere] group-hover:text-accent group-hover:underline"><bdi>{g.name}</bdi></span>
          <span className="font-mono text-[12.5px]">{usd(g.amount)}</span>
          <span className="col-span-2"><Bar value={g.amount} of={max} color={inkOf(dim, g, color)} /></span>
        </button>
      ))}
    </Card>
  );
}
const inkOf = (dim: Dim, g: CostGroup, color: Part["color"]) => (dim === "tool" ? color(g.key) : g.none ? GREY : ACCENT);

// ---------------------------------------------------------------- Where it goes

/** Every tool, project or owner in a table. The whole list is here already, so the search and the sorting ask nothing. */
function Where({ plugin, costs, color, setPop, off: notSplit, dim, segments }: Part & { plugin: string; dim: Dim; /** In place of the list, while AWS does not split by this. */ off: ReactNode; segments: ReactNode }) {
  const [words, setWords] = useState("");
  const [from, setFrom] = useState(0);
  const heads = [DIMS[dim].head, "So far", "Share", `Same days ${costs.before_to ? `in ${shortMonth(costs.before_to)}` : "before"}`, "Change"];
  const [sort, setSort] = useState<SortState | null>({ col: 1, label: "So far", dir: "desc" });
  const off = !splits(costs, dim), page = useScreen(plugin, off ? null : whereSource(dim)), find = words.trim().toLowerCase();
  const all = useMemo(() => (page.data && readRows(page.data.answer)) || [], [page.data]);
  const found = useMemo(() => {
    const rows = all.filter((g) => g.name.toLowerCase().includes(find));
    const value = (g: CostGroup, col: number) => (col === 0 ? g.name : (col === 3 ? g.before : col === 4 ? less(g.amount, g.before) : g.amount) ?? "");
    return sort ? sortRows(rows, value, sort.col, sort.dir) : rows;
  }, [all, find, sort]);
  const start = from < found.length ? from : 0, shown = found.slice(start, start + PAGE_ROWS);
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {segments}
        {!off && (
          <SearchField value={words} onChange={(v) => { setWords(v); setFrom(0); }} placeholder={`Search for ${dim === "owner" ? "an" : "a"} ${DIMS[dim].one}`} className="flex-[1_1_220px]" />
        )}
      </div>
      {!off && page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {off ? notSplit : !page.data ? !page.error && <Waiting what="Where it goes" tool={LEDGER_NAME} /> : !found.length && find ? (
        <Blank title="Nothing matches" buttons={<Button onClick={() => setWords("")}>Clear the search</Button>}><p>No {DIMS[dim].one} fits this search.</p></Blank>
      ) : (
        <>
          <Card className="overflow-hidden p-0 sm:p-0">
            <Table label="Where it goes" fold head={heads} sorting={{ sort, setSort: (s) => { setSort(s); setFrom(0); } }} cols={["text-start", "text-end", "text-start", "text-end", "text-end"]}>
              {shown.map((g) => {
                const change = less(g.amount, g.before), share = g.amount !== null && costs.so_far ? (g.amount / costs.so_far) * 100 : null;
                return (
                  <tr key={g.key}>
                    <td>
                      <span className="inline-flex items-center gap-2">
                        {dim === "tool" && <Swatch color={color(g.key)} />}
                        <button type="button" onClick={() => setPop({ card: "one", dim, group: g })} className="touch-44 text-start font-semibold [overflow-wrap:anywhere] hover:text-accent hover:underline"><bdi>{g.name}</bdi></button>
                      </span>
                    </td>
                    <td data-label={heads[1]} className="whitespace-nowrap text-end font-mono text-[12.5px]">{usd(g.amount)}</td>
                    <td data-label={heads[2]} className="lg:min-w-[160px]">
                      <span className="flex flex-1 items-center gap-2.5"><Bar value={g.amount} of={costs.so_far || 0} color={g.none ? GREY : ACCENT} />
                        <span className="w-9 shrink-0 text-end font-mono text-[12px]">{share === null ? "—" : `${Math.round(share)}%`}</span></span>
                    </td>
                    <td data-label={heads[3]} className="whitespace-nowrap text-end font-mono text-[12.5px]">{usd(g.before)}</td>
                    <td data-label={heads[4]} className="whitespace-nowrap text-end font-mono text-[12.5px] max-lg:!col-[1/-1] max-lg:!row-auto">
                      {change !== null && Math.abs(change) < 0.05 ? <span className="text-muted">same</span> : <span className={cn(jumped(g.amount, g.before) && "text-warn")}>{plus(change)}</span>}
                    </td>
                  </tr>
                );
              })}
            </Table>
          </Card>
          <ListPages words={`Showing ${shown.length} of ${all.length}. ${PAGE_ROWS} on a page.`} after={`Together ${usd(total(found.map((g) => g.amount)))}`} one={found.length <= PAGE_ROWS}
            previous={start ? () => setFrom(start - PAGE_ROWS) : undefined} next={start + PAGE_ROWS < found.length ? () => setFrom(start + PAGE_ROWS) : undefined} />
        </>
      )}
      <Note flat>{dim === "tool"
        ? "“Amazon EC2” counts servers with their disks, backups, NAT gateways and data traffic. Services Tidewater has no tool for are under “Other AWS services”."
        : `The names come from the ${DIMS[dim].tag} tag that Tidewater puts on what it makes. A changed tag counts from that day on. Older costs keep the old name.`}</Note>
    </>
  );
}

// ---------------------------------------------------------------- Not in use

/** A tool's own page for a thing, as the tool sent it: only a page of a tool this person has in their menu; nothing for any other address. */
export function toolLink(url: string | undefined, plugins: PluginInfo[] | undefined): string | null {
  const m = /^(?:\/app)?(\/p\/([a-z0-9-]+)\/[^/?#\\\s]+(?:[?#][^\\\s]*)?)$/.exec(url || "");
  return m && plugins?.some((p) => p.id === m[2] && p.tabs.length) ? m[1] : null;
}

/** What each tool looks at. */
const PLACES: Record<string, string[]> = { ec2: ["servers", "disks"], s3: ["buckets"], redshift: ["warehouses"] };
/** Who was asked, and only that: "Tidewater looked at your servers, disks and buckets." */
function lookedAt({ looked, asked_aws }: Costs): string {
  const all = Object.keys(PLACES).filter((k) => looked.includes(k)).flatMap((k) => PLACES[k]), last = all.pop();
  if (!last) return "Tidewater asked AWS what is not in use.";
  return `Tidewater looked at your ${all.length ? `${all.join(", ")} and ${last}` : last}${asked_aws ? ", and asked AWS about databases and the rest" : ""}.`;
}

/** Things that are paid for and not used. It only leads to the tool that can act; hiding one changes nothing in AWS. */
function Idle({ costs, setPop, plugins, openTool, hide, showHidden, going }: Part & {
  plugins: PluginInfo[] | undefined; openTool: (tool: string) => (() => void) | undefined; hide: (i: IdleThing) => void; showHidden: () => void; going: string | null;
}) {
  const [only, setOnly] = useState<string | null>(null);
  const name = (key: string) => costs.tools.find((t) => t.key === key)?.name || "Other AWS services";
  const tools = [...new Set(costs.idle.map((i) => i.tool))];
  const picked = only !== null && tools.includes(only) ? only : null;
  const rows = costs.idle.filter((i) => picked === null || i.tool === picked);
  const back = costs.may.unhide && costs.hidden > 0 ? `Show the ${costs.hidden} you hid` : null;
  const none = <span className="text-muted">None</span>;
  // Who only looks may have no button on any row: then there is no column for them.
  const acts = costs.may.hide || costs.idle.some((i) => toolLink(i.url, plugins) || openTool(i.tool) || awsConsoleUrl(i.url, { signIn: false }));
  const chip = (key: string | null, label: string, n: number) => (
    <RoundFilter key={key ?? ""} on={picked === key} press={() => setOnly(key)} count={n} commas={false} size="text-[12px]">{label}</RoundFilter>
  );
  return (
    <>
      {costs.idle_words.map((w) => <Problem key={w} error={new Error(w)} tone="warn" />)}
      {costs.idle.length ? (
        <>
          <div className="flex flex-wrap gap-2">{chip(null, "All", costs.idle.length)}{tools.map((t) => chip(t, name(t), costs.idle.filter((i) => i.tool === t).length))}</div>
          <Card className="overflow-hidden p-0 sm:p-0">
            <Table label="Not in use" fold head={["Name", "Why it is here", "Project", "Owner", "A month", ...(acts ? [""] : [])]} cols={["text-start", "text-start", "text-start", "text-start", "text-end"]}>
              {rows.map((i) => {
                const page = toolLink(i.url, plugins), go = page ? undefined : openTool(i.tool), url = page || go ? null : awsConsoleUrl(i.url, { signIn: false });
                const there = plugins?.find((p) => p.id === page?.split("/")[2])?.name, open = `Open in ${costs.tools.some((t) => t.key === i.tool) ? name(i.tool).replace(/^Amazon /, "") : there}`;
                return (
                  <tr key={i.key}>
                    <td data-sort={i.name}><div className="min-w-0"><b className="font-semibold [overflow-wrap:anywhere]"><bdi>{i.name}</bdi></b>{i.what && <span className="block text-caption text-muted">{i.what}</span>}</div></td>
                    <td data-label="Why">{i.why}</td>
                    <td data-label="Project" data-sort={i.project || ""}>{i.project || none}</td>
                    <td data-label="Owner" data-sort={i.owner || ""} className="lg:whitespace-nowrap">{i.owner || none}</td>
                    <td data-label="A month" data-sort={i.month ?? ""} className={cn("whitespace-nowrap text-end font-mono text-[12.5px]", !acts && "max-lg:!col-[1/-1] max-lg:!row-auto")}>{usd(i.month)}</td>
                    {acts && <td className="fold-acts">
                      <div className="flex gap-1.5 lg:justify-end max-lg:[&>*]:flex-1">
                        {page && <Button size="sm" asChild><Link to={page}>{open}</Link></Button>}
                        {go && <Button size="sm" onClick={go}>Open in {name(i.tool).replace(/^Amazon /, "")}</Button>}
                        {url && <Button size="sm" asChild><OutLink href={url}>Open in AWS</OutLink></Button>}
                        {costs.may.hide && <Button size="sm" aria-label={`Hide ${i.name}`} disabled={!!going} onClick={() => hide(i)}>{going === `hide ${i.key}` && <Spinner />}Hide</Button>}
                      </div>
                    </td>}
                  </tr>
                );
              })}
            </Table>
          </Card>
          <ListPages one words={`Showing ${rows.length} of ${costs.idle.length}`} after={`Together ${atLeast(total(rows.map((i) => i.month)), rows.filter((i) => i.month === null).length)} a month`} />
          {costs.asked_about && <p className="text-[12.5px] text-muted">{costs.asked_about}</p>}
          {back && <p><button type="button" className={link} disabled={!!going} onClick={showHidden}>{back}</button></p>}
        </>
      ) : costs.looked.length || costs.hidden || costs.not_shown ? (
        <Blank title={costs.not_shown ? "Nothing to show you here" : "Nothing is sitting unused"} buttons={back && <Button disabled={!!going} onClick={showHidden}>{back}</Button>}>
          {costs.looked.length > 0 && <p>{lookedAt(costs)}</p>}
          {costs.asked_about && <p>{costs.asked_about}</p>}
        </Blank>
      ) : (
        <Blank title="Nothing has been checked yet" buttons={costs.may.settings && !costs.settings.aws_idle && <Button onClick={() => setPop({ card: "settings" })}>Open the settings</Button>}>
          <p>No tool has looked for things you pay for and don’t use.{!costs.settings.aws_idle && " Tidewater can ask AWS, for free, once that is switched on in the settings."}</p>
        </Blank>
      )}
      {costs.without_key && <p className="text-[12.5px] text-muted">{costs.without_key}</p>}
      <Note flat>This page never stops or deletes anything. It takes you to the tool that can, and that tool asks you first. Quiet does not always mean useless: a spare copy may be quiet on purpose, so ask the owner.</Note>
    </>
  );
}
