import { LEDGER_NAME } from "@/lib/ledger";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Spinner } from "@/components/blocks/plugin-kit";
import { Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import type { CostStep } from "@/components/blocks/costs-steps";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { ApiError } from "@/lib/api";
import { cents, less, monthName, plus, range, total, usd, type CostGroup, type CostLine, type CostPart, type Costs, type Dim, type Money, type ReadHow } from "@/lib/costs";
import { readAgain, readChange, readOne, readUntagged } from "@/lib/costs-read";
import { readTyped } from "@/lib/numbers";
import { usePressing } from "@/lib/once";
import { type PlanAnswer } from "@/lib/plugins";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// The pop-up cards of the Costs pages.

/** Which card is open over the Costs pages. */
export type Pop = { card: "month" | "change" | "untagged" | "again" | "settings" | "how" } | { card: "one"; dim: Dim; group: CostGroup }
  /** `read`: what was just chosen in Settings. */
  | { card: "daily"; read?: ReadHow }
  /** Only with a tool that gives an early warning (costs-budget.tsx). */
  | { card: "budget" }
  /** A page with steps on AWS, in the place of the costs (costs-steps.tsx). */
  | { card: "steps"; which: CostStep };

/** What the cards are given by the page: the costs, which card is open, and what their buttons do. */
export interface CardProps {
  plugin: string; costs: Costs; pop: Pop | null; setPop: (p: Pop | null) => void;
  color: (tool: string | undefined) => string;
  /** Opens a tool that is plugged in; nothing for one that is not. */
  openTool: (tool: string) => (() => void) | undefined;
  busy: boolean;
  readAgain: () => void;
  /** Sends only what was changed. */
  save: (values: Record<string, unknown>) => Promise<unknown>;
  /** The yes to reading by itself: what it would mean, in the tool's words; then that same plan, sent back as it came. */
  planDaily: (read: ByItself) => Promise<DailyPlan>;
  sayYes: (plan: DailyPlan) => Promise<unknown>;
  /** In Settings, in place of the field for the budget: it has a card of its own. */
  budgetRow?: ReactNode;
  /** Whether a raised limit asks for a new yes in a card. */
  asksNewYes?: boolean;
}
/** How often the costs can be read by themselves. */
export type ByItself = "day" | "week";
/** The planned yes to that: the tool's sentence with the price, and the plan a yes to it sends. */
export interface DailyPlan { line: string; answer: PlanAnswer }

/** What stands in the way, which the tool says by field: for where there is no box to put it at. */
export const withFields = (e: unknown, otherwise: string): Error => {
  const why = e instanceof ApiError ? Object.values(e.fields).filter((w) => typeof w === "string").join(" ") : "";
  return why ? new ApiError((e as ApiError).status, why) : e instanceof Error ? e : new Error(otherwise);
};

/** Amber for what the tool refused, red for what broke: the colour of a failed press in the cards of Costs and the Catalog. */
export const failedTone = (e: unknown): "warn" | "crit" => (e instanceof ApiError && e.status < 500 ? "warn" : "crit");

/** The heading of a part of a card. */
export const Heading = ({ children }: { children: ReactNode }) => <h3 className="mb-1 mt-4 text-[12.5px] font-semibold uppercase tracking-[0.05em] text-muted first:mt-0">{children}</h3>;
/** A round button with a word or an amount to pick, in as many lines as it needs. `on`: picked. Not RoundFilter, which narrows a list and keeps one line. */
export const roundWord = (on = false) => cn("touch-44 inline-flex min-h-8 max-w-full items-center rounded-full border px-3 py-1 text-start text-[12.5px] font-medium [overflow-wrap:anywhere]", on ? "border-accent bg-accent-soft text-accent" : "border-line bg-panel hover:bg-panel-2/70");
/** A quiet remark, with a line at its side. `flat`: on a page, where the gaps between its parts are set already; without it at the end of a card. */
export const Note = ({ flat, children }: { flat?: boolean; children: ReactNode }) => <p className={cn(!flat && "mt-3.5", "border-s-[3px] border-line ps-3.5 text-[13px] text-muted")}>{children}</p>;
/** An amount, in letters of one width, so amounts stand under each other. */
const Mono = ({ children }: { children: ReactNode }) => <span className="shrink-0 font-mono text-[12.5px]">{children}</span>;

/** A name and an amount on one line. */
export function Line({ label, sub, value, strong }: { label: string; sub?: string; value: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-baseline justify-between gap-3 border-t border-line py-2 first:border-t-0", strong && "font-semibold")}>
      <span className="min-w-0 [overflow-wrap:anywhere]"><bdi>{label}</bdi>{sub && <span className="block text-caption text-muted"><bdi>{sub}</bdi></span>}</span>
      <Mono>{value}</Mono>
    </div>
  );
}

/** A thin bar under a name, against the longest. */
export function Bar({ value, of, color }: { value: Money; of: number; color: string }) {
  return (
    <span aria-hidden className="block h-[7px] w-full overflow-hidden rounded bg-panel-2">
      <span className="block h-full rounded" style={{ width: `${of > 0 && value !== null ? Math.min(100, Math.max(0, (value / of) * 100)) : 0}%`, background: color }} />
    </span>
  );
}

/** More than this many lines in a card are one line at its end. */
const PARTS = 25;
/** What an amount is made of, a bar each; what is left of a long list is one line. */
function Parts({ title, parts, color }: { title: string; parts?: CostPart[]; color: (p: CostPart) => string }) {
  if (!parts?.length) return null;
  const max = Math.max(...parts.map((p) => p.amount || 0)), rest = parts.slice(PARTS);
  return (
    <>
      <Heading>{title}</Heading>
      {parts.slice(0, PARTS).map((p, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2.5 gap-y-1 py-[7px]">
          <span className="[overflow-wrap:anywhere]"><bdi>{p.name}</bdi></span><Mono>{usd(p.amount)}</Mono>
          <span className="col-span-2"><Bar value={p.amount} of={max} color={color(p)} /></span>
        </div>
      ))}
      {rest.length > 0 && <Line label={`${rest.length} more`} value={usd(total(rest.map((p) => p.amount)))} />}
    </>
  );
}

const ACCENT = "rgb(var(--cat-1))", GREY = "rgb(var(--cat-7))";

/** A card whose numbers are a screen of their own at the tool: read when it opens. */
function Read<T>({ plugin, source, read, children }: { plugin: string; source: string; read: (answer: unknown) => T; children: (v: T) => ReactNode }) {
  const page = useScreen(plugin, source);
  return (
    <>
      {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {page.data ? children(read(page.data.answer)) : !page.error && <Waiting what="the numbers" tool={LEDGER_NAME} />}
    </>
  );
}

/** One of the three numbers at the top of a card, with its words under it. */
export const figure = (value: string, words: string) => <div><b className="readout block text-[20px] font-medium sm:text-[24px]">{value}</b><span className="text-caption text-muted">{words}</span></div>;

/** What is behind one tool, project or owner: its amounts, and what they are made of. */
function OneCard({ plugin, costs, dim, group, color }: { plugin: string; costs: Costs; dim: Dim; group: CostGroup; color: CardProps["color"] }) {
  const { amount: bare, fixable } = costs.untagged, never = less(bare, fixable);
  const plain = (p: CostPart) => (p.none ? GREY : ACCENT);
  return (
    <>
      <div className="mb-1.5 grid grid-cols-3 gap-2 sm:gap-3">
        {figure(usd(group.amount), range(costs.from, costs.to))}
        {costs.before_to && figure(usd(group.before), `same days in ${monthName(costs.before_to)}`)}
        {costs.before_to && figure(plus(less(group.amount, group.before)), "change")}
      </div>
      {group.open && (
        <Read plugin={plugin} source={group.open} read={readOne}>{({ by, idle, idle_not_shown }) => (
          <>
            <Parts title="By tool" parts={by.tool} color={(p) => color(p.tool)} />
            <Parts title="By AWS service" parts={by.service} color={() => GREY} />
            <Parts title="By project" parts={by.project} color={plain} />
            <Parts title="By owner" parts={by.owner} color={plain} />
            {!(costs.tags.project && costs.tags.owner) && <p className="mt-3.5 text-caption text-muted">The split by project and owner comes when AWS has the tags switched on.</p>}
            {(idle.length > 0 || idle_not_shown) && <><Heading>Not in use</Heading><div>{idle.map((i) => <Line key={i.key} label={i.name} sub={i.why} value={`${usd(i.month)} a month`} />)}</div></>}
            {idle_not_shown && <p className="mt-2 text-caption text-muted">{idle_not_shown}</p>}
          </>
        )}</Read>
      )}
      {dim === "project" && group.none && !!fixable && <Note>{usd(fixable)} of this can get a tag. In Amazon S3 and Amazon EC2, choose “Tags missing” to find the things.{never !== null && never > 0 && ` The other ${usd(never)} is tax and fees.`}</Note>}
    </>
  );
}

/** Numbered steps, as in "How it works". */
function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="mt-3.5 first:mt-0">
      {items.map((it, i) => (
        <li key={i} className="flex gap-3 border-t border-line py-2.5 first:border-t-0">
          <span aria-hidden className="grid size-[25px] shrink-0 place-items-center rounded-full bg-accent-soft text-[13px] font-semibold text-accent">{i + 1}</span>
          <div className="min-w-0 pt-0.5 [&_b]:font-semibold">{it}</div>
        </li>
      ))}
    </ol>
  );
}

/** What each tool's list for Costs holds, as the tools make it today. */
const TELLS: [string, string][] = [["ec2", "Amazon EC2 tells it about stopped servers, loose disks and unused addresses."], ["redshift", "Amazon Redshift tells it about unused warehouses."],
  ["s3", "Amazon S3 tells it about unused buckets."]];
/** Only the tools whose list Costs has now, and AWS as the settings say. */
const whoTells = ({ looked, settings }: Costs) => [...TELLS.filter(([key]) => looked.includes(key)).map(([, words]) => words),
  settings.aws_idle ? "It asks AWS about databases and more, for free." : "It can ask AWS about databases and more, for free, once that is switched on in the settings."].join(" ");

/** Draws the card that is open, if any. */
export function CostCards(p: CardProps) {
  const { costs, pop, setPop } = p;
  const close = () => setPop(null);
  if (!pop) return null;
  const card = (title: string, body: ReactNode, buttons?: ReactNode) => (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }} title={title}
      footer={<ButtonRow end phone="even">{buttons || <Button onClick={close}>Close</Button>}</ButtonRow>}>
      <div>{body}</div>
    </Sheet>
  );
  const shut = <Button onClick={close}>Close</Button>;
  const opener = (tool: string) => {
    const go = p.openTool(tool), name = costs.tools.find((t) => t.key === tool)?.name;
    return go && name ? <Button key={tool} onClick={go}>Open {name}</Button> : null;
  };
  const reads: ReadHow = costs.by_itself || "hand";
  const days = costs.state === "ok" ? range(costs.from, costs.to) : "", before = costs.before_to;

  if (pop.card === "one") {
    const { dim, group } = pop;
    return card(group.name, <OneCard plugin={p.plugin} costs={costs} dim={dim} group={group} color={p.color} />, <>{dim === "tool" && opener(group.key)}{shut}</>);
  }
  if (pop.card === "month") {
    const { amount, from, to, missing } = costs.guess, now = costs.months[costs.months.length - 1]?.month || costs.to.slice(0, 7), same = costs.to.startsWith(now);
    return card("Likely this month", (
      <>
        {same && <Line label={`So far, ${days}`} value={usd(costs.so_far)} />}
        {missing.length > 0 && <Line label={range(missing[0], missing[missing.length - 1])} sub="AWS has not counted this yet, so it is in neither number." value="—" />}
        {amount !== null && <Line label={`AWS’s guess for ${from && to ? range(from, to) : "the days to come"}`} value={usd(amount)} />}
        <Line strong label={`Likely for ${monthName(now)}`} sub={costs.likely === null ? "AWS gave no guess this time." : undefined} value={usd(costs.likely)} />
        {!!costs.settings.budget && <Line label="Your budget" value={usd(costs.settings.budget)} />}
        <Note>The budget is only a line to compare with. Going over it stops nothing and blocks no one. A big change late in the month can make the guess wrong.</Note>
      </>
    ), <>{costs.may.settings && <Button onClick={() => setPop({ card: "settings" })}>Change the budget</Button>}{shut}</>);
  }
  if (pop.card === "change") return card(before ? `What changed since ${monthName(before)}` : "What changed", (
    <>
      {before && <p className="text-muted">{days} against {range(costs.before_from || before, before)}.</p>}
      <Read plugin={p.plugin} source="/v1/pages/change" read={readChange}>{({ rows, smaller, total: all }) => (
        <div>
          {rows.map((r, i) => <Line key={i} label={r.label} sub={r.sub} value={plus(r.amount)} />)}
          {smaller !== null && <Line label="All smaller changes" value={plus(smaller)} />}
          <Line strong label="Together" value={plus(all)} />
        </div>
      )}</Read>
    </>
  ));
  if (pop.card === "untagged") {
    const sum = (l: CostLine[]) => usd(total(l.map((x) => x.amount)));
    const list = (l: CostLine[]) => <div>{l.map((x, i) => <Line key={i} label={x.label} sub={x.sub} value={usd(x.amount)} />)}</div>;
    return card(`No project tag, ${usd(costs.untagged.amount)}`, (
      <Read plugin={p.plugin} source="/v1/pages/untagged" read={readUntagged}>{({ can, never }) => (
        <>
          {can.length > 0 && (
            <>
              <Heading>You can fix these, {sum(can)}</Heading>
              {list(can)}
              <p className="mt-2 text-caption text-muted">AWS names the service here, not the single server or bucket. In Amazon S3 and Amazon EC2, choose “Tags missing” to find them. Costs from before you add the tag stay here.</p>
            </>
          )}
          {never.length > 0 && <><Heading>These can never have a tag, {sum(never)}</Heading>{list(never)}</>}
        </>
      )}</Read>
    ), <>{["ec2", "s3"].map((t) => opener(t))}{shut}</>);
  }
  if (pop.card === "again") return <AgainCard {...p} close={close} />;
  if (pop.card === "daily") return <DailyCard {...p} chosen={pop.read ?? costs.settings.read} close={close} />;
  if (pop.card === "settings" && !costs.may.settings) {
    const { read, limit, budget, aws_idle } = costs.settings;
    return card(`${LEDGER_NAME} settings`, (
      <>
        <Line label="How often to read the costs" sub={read !== "hand" ? costs.daily_words : undefined} value={{ day: "Every morning", week: "Once a week", hand: "Only when someone presses Read again" }[read]} />
        <Line label="Most to pay AWS for reading, a month" value={usd(limit)} />
        <Line label="Monthly budget" value={budget === null ? "None" : usd(budget)} />
        <Line label="Also ask AWS what is not in use" value={aws_idle ? "Yes" : "No"} />
      </>
    ));
  }
  if (pop.card === "settings") return <SettingsCard {...p} close={close} />;
  return card(`How ${LEDGER_NAME} works`, (
    <>
      <Steps items={[
        <><b>{{ day: "Each morning", week: "Once a week", hand: "When you press Read again," }[reads]} it asks AWS what you spent.</b><br />That is 5 questions at 1 cent each, about {cents(costs.settings.prices[reads] ?? 0.05)} {reads === "hand" ? "each time" : "a month"}. A very large account needs more.</>,
        <><b>It adds the numbers up by tool, project and owner.</b><br />Project and owner come from the tags on your things. AWS must have those two tags switched on.</>,
        <><b>It looks for unused things.</b><br />{whoTells(costs)}</>,
        <><b>It keeps the numbers on this computer.</b><br />Opening a page asks AWS nothing and costs nothing.</>,
      ]} />
      <Heading>What it can’t do</Heading>
      <p>It can only look. It can’t stop, delete, buy or change anything in AWS.</p>
      <Heading>What to know about the numbers</Heading>
      <p>They are a day or two behind. The past goes back 13 months. AWS shows only this one account, and can’t name single servers or buckets here. A budget here stops nothing.</p>
    </>
  ));
}

/** Asks before the costs are read again, with what AWS charges for it. */
function AgainCard({ plugin, busy, readAgain: go, close }: CardProps & { close: () => void }) {
  const page = useScreen(plugin, "/v1/pages/again");
  const now = page.data && readAgain(page.data.answer), price = cents(now?.cost);
  return (
    <Sheet open onOpenChange={(open) => { if (!open) close(); }} title="Read the costs again?" footer={(
      <ButtonRow end phone="card">
        <Button onClick={close}>Not now</Button>
        <Button variant="primary" disabled={busy || !now?.may} aria-busy={busy || undefined} onClick={go}>{busy && <Spinner />}{now ? `Read again for about ${price}` : "Read again"}</Button>
      </ButtonRow>
    )}>
      <div>
        {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
        {!now ? !page.error && <Waiting what="the price" tool={LEDGER_NAME} /> : (
          <>
            {!now.may && <div className="mb-3"><Problem error={new Error(now.words || "The tool cannot ask AWS just now.")} tone="warn" /></div>}
            <p>AWS charges <b className="font-semibold">1 cent for each question</b> about costs. Reading everything takes {now.questions ?? "a few"} questions, so about <b className="font-semibold">{price}</b>.
              {now.at_most_cost !== null && <> AWS charges more for long answers: at most <b className="font-semibold">{cents(now.at_most_cost)}</b>, and there it stops.</>}</p>
            <p className="mt-2">AWS adds new numbers about once a day.{now.asked_today && " You already have today’s, so you will most likely see the same ones."}</p>
          </>
        )}
      </div>
    </Sheet>
  );
}

const HOW: [ReadHow, string, (price: Money | undefined) => string][] = [
  ["day", "Every morning (suggested)", (v) => `${v == null ? "" : `About ${cents(v)} a month. `}AWS has new numbers about once a day.`],
  ["week", "Once a week", (v) => (v == null ? "" : `About ${cents(v)} a month.`)],
  ["hand", "Only when I press Read again", (v) => (v == null ? "" : `About ${cents(v)} each time.`)],
];
/** The look of one choice in a card (Costs, Savings and the Catalog). */
export const option = "flex cursor-pointer items-start gap-2.5 rounded-control border px-3 py-2.5";
/** The look of its round or square box. */
export const tick = "mt-[3px] size-4 shrink-0 accent-accent-solid";
/** The look of a text box in a card of Costs. */
export const input = "h-[34px] w-full rounded-control border bg-panel px-3 [@media(pointer:coarse)]:h-[44px]";

/** The choice how often to read the costs, each with its price. */
function HowOften({ read, set, prices }: { read: ReadHow; set: (r: ReadHow) => void; prices: Costs["settings"]["prices"] }) {
  return HOW.map(([value, label, hint]) => (
    <label key={value} className={cn(option, value === read ? "border-accent bg-accent-soft" : "border-line hover:border-accent")}>
      <input type="radio" name="costs-read" className={tick} checked={value === read} onChange={() => set(value)} />
      <span><span className="font-medium">{label}</span><span className="block text-[12.5px] text-muted">{hint(prices[value])}</span></span>
    </label>
  ));
}

const YES: Record<ReadHow, string> = { day: "Yes, every morning", week: "Yes, once a week", hand: "Only when I press" };

/** The one yes to reading with nobody pressing. The tool's line says what it means, and the yes sends back the very plan that line came with. */
function DailyCard({ plugin, costs, chosen, setPop, planDaily, sayYes, save, close }: CardProps & { chosen: ReadHow; close: () => void }) {
  // Once a week when the settings say so, so that nobody says yes to more than was chosen; every morning otherwise.
  const [read, setRead] = useState<ReadHow>(chosen === "week" ? "week" : "day");
  const [tries, setTries] = useState(0);
  const { busy: going, problem, setProblem, press } = usePressing(), failed = problem ? withFields(problem, "This could not be saved.") : null;
  const hand = read === "hand";
  // A plan is good once: one for each choice, never kept, and a new one after a yes that did not go through.
  const plan = useQuery({ queryKey: ["costs-daily-plan", plugin, read, tries], enabled: !hand, retry: false, gcTime: 0, staleTime: Infinity,
    refetchOnWindowFocus: false, refetchOnReconnect: false, queryFn: () => planDaily(read as ByItself) });
  const refused = plan.error instanceof ApiError && Object.keys(plan.error.fields).length > 0 ? plan.error : null;
  const yes = () => {
    if (hand || plan.data) void press(() => (hand ? save({ read }) : sayYes(plan.data!)).catch((e) => { setTries((n) => n + 1); throw e; }));
  };
  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }} title="Read the costs by itself?" footer={(
      <ButtonRow end phone="card">
        <Button onClick={close}>Not now</Button>
        <Button variant="primary" disabled={going || (!hand && !plan.data)} aria-busy={going || undefined} onClick={yes}>{going && <Spinner />}{YES[read]}</Button>
      </ButtonRow>
    )}>
      <div>
        {failed && <div className="mb-3.5"><Problem error={failed} tone={failedTone(failed)} /></div>}
        {costs.needs_yes && costs.daily_most !== null && <p className="mb-3.5">You chose every morning in Settings. The earlier yes was for once a week, so this needs a new one. Until then nothing is read by itself.</p>}
        <div role="radiogroup" aria-label="How often to read the costs" className="flex flex-col gap-2">
          <HowOften read={read} set={(r) => { setRead(r); setProblem(null); }} prices={costs.settings.prices} />
        </div>
        <div className="mt-3.5" aria-live="polite">
          {!hand && refused ? (
            <>
              <Problem error={withFields(refused, "")} tone="warn" />
              {refused.fields.limit && <Button className="mt-2.5" onClick={() => setPop({ card: "settings" })}>Open the settings</Button>}
            </>
          ) : !hand && plan.error ? <ReadProblem error={plan.error} again={plan.refetch} asking={plan.isFetching} /> : (
            <div className="rounded-control border border-line bg-panel-2/50 px-3.5 py-3">
              <span className="card-label mb-1 block">{hand ? "What happens" : "What you say yes to"}</span>
              {hand ? "Nothing is read by itself. Each time you press Read again, you see the price first."
                : plan.data ? plan.data.line : <Waiting what="the price" tool={LEDGER_NAME} />}
            </div>
          )}
        </div>
        <p className="mt-3 text-caption text-muted">You can change this in Settings at any time.</p>
      </div>
    </Sheet>
  );
}

/** The settings of Costs. Wrong amounts are said under their fields, and nothing is sent until all are right. */
function SettingsCard({ costs, save, close, setPop, budgetRow, asksNewYes }: CardProps & { close: () => void }) {
  const was = costs.settings;
  const [read, setRead] = useState(was.read);
  const [cap, setCap] = useState(was.limit === null ? "" : String(was.limit));
  const [budget, setBudget] = useState(was.budget === null ? "" : String(was.budget));
  const [ask, setAsk] = useState(was.aws_idle);
  const [wrong, setWrong] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Error | null>(null);
  const [going, setGoing] = useState(false);
  const dollars = (typed: string, empty: boolean): { value: Money } | { problem: string } => {
    if (empty && !typed.trim()) return { value: null };
    const n = readTyped(typed.trim().replace(/^\$\s*/, ""));
    return "problem" in n ? n : n.value < 0 ? { problem: "enter 0 or more" } : n;
  };
  const send = async () => {
    const most = dollars(cap, false), line = dollars(budget, true);
    const no = { ...("problem" in most ? { limit: most.problem } : {}), ...("problem" in line ? { budget: line.problem } : {}) };
    setWrong(no);
    setFailed(null);
    if ("problem" in most || "problem" in line) return document.getElementById(`costs-${"limit" in no ? "limit" : "budget"}`)?.focus();
    setGoing(true);
    try {
      // Only what was changed, amounts as text: that is what the tool takes.
      const say = (v: Money) => (v === null ? null : String(v));
      const values = { ...(read !== was.read ? { read } : {}), ...(most.value !== was.limit ? { limit: say(most.value) } : {}),
        ...(line.value !== was.budget ? { budget: say(line.value) } : {}), ...(ask !== was.aws_idle ? { aws_idle: ask } : {}) };
      if (!Object.keys(values).length) return close();
      await save(values);
    } catch (e) {
      if (e instanceof ApiError) setWrong(e.fields);
      setFailed(e instanceof Error ? e : new Error("The settings could not be saved."));
    } finally {
      setGoing(false);
    }
  };
  const box = (key: "limit" | "budget", label: string, help: string, value: string, set: (v: string) => void) => (
    <div>
      <label htmlFor={`costs-${key}`} className="mb-1.5 block font-medium">{label}</label>
      <input id={`costs-${key}`} value={value} onChange={(e) => set(e.target.value)} inputMode="decimal" maxLength={20} autoComplete="off"
        aria-invalid={!!wrong[key] || undefined} aria-describedby={`costs-${key}-help`} className={cn(input, wrong[key] ? "border-crit" : "border-line")} />
      <p id={`costs-${key}-help`} className="mt-1.5 text-[12.5px] text-muted">{wrong[key] && <span className="block text-crit">{wrong[key]}</span>}{help}</p>
    </div>
  );
  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }} title={`${LEDGER_NAME} settings`} footer={(
      <ButtonRow end phone="even">
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={going} aria-busy={going || undefined} onClick={() => void send()}>{going && <Spinner />}Save</Button>
      </ButtonRow>
    )}>
      <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (!going) void send(); }}>
        {failed && <Problem error={failed} tone={failedTone(failed)} />}
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-1.5 font-medium">How often to read the costs</legend>
          <HowOften read={read} set={setRead} prices={was.prices} />
        </fieldset>
        <div className={cn("grid gap-4", !budgetRow && "sm:grid-cols-2")}>
          {box("limit", "Most to pay AWS for reading, a month", `In dollars. Tidewater stops asking when it gets there and shows the last numbers it has.${asksNewYes ? " If you raise it, you are asked for a new yes." : ""}`, cap, setCap)}
          {budgetRow || box("budget", "Monthly budget", "In dollars. Only a line to compare with. Leave it empty for none.", budget, setBudget)}
        </div>
        <label className={cn(option, ask ? "border-accent bg-accent-soft" : "border-line hover:border-accent")}>
          <input type="checkbox" className={tick} checked={ask} onChange={(e) => setAsk(e.target.checked)} />
          <span><span className="font-medium">Also ask AWS what is not in use</span>
            <span className="block text-[12.5px] text-muted">Finds unused databases, NAT gateways and more. Free. AWS Compute Optimizer must be switched on in your account.</span></span>
        </label>
        <button type="button" className="touch-44 self-start text-[13px] font-medium text-accent hover:underline" onClick={() => setPop({ card: "steps", which: "optimizer" })}>Turn on AWS Compute Optimizer</button>
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Sheet>
  );
}
