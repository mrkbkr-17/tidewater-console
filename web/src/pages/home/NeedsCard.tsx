import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { type OwnNeed } from "@/components/blocks/needs-count";
import { NeedPageButton, PluginNeedItem, SetupStepButton } from "@/components/blocks/plugin-kit";
import { ListCard } from "@/components/blocks/tiles";
import { mayWait, useNotNow } from "@/components/blocks/use-not-now";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Said } from "@/components/ui/said";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { awsExpects } from "@/lib/costs-budget";
import { fmt } from "@/lib/numbers";
import { needKey } from "@/lib/not-now";
import { setupPath, type PluginNeed } from "@/lib/plugins";
import { cn } from "@/lib/utils";
import type { SetupLeft } from "../first-run/state";
import { W } from "../first-run/words";
import { CHOICES_KEY } from "../setup/choices";
import { keepSetup } from "../setup/kept";
import { E, O } from "../setup/order/words";
import { keepPlace, skipAws, usePress } from "../sign-in/state";
import { useToast } from "@/shell/toast";

// Home's "Needs you": one row for each thing, the most serious first, and a card with everything an item has.

type Tone = "broken" | "attention";
const WORD: Record<Tone, string> = { broken: "Broken", attention: "Needs a look" };

/** The way back to one tool's own setup: setup opens by itself only once per browser session, and no menu entry leads to it. */
export const FinishSetup = ({ left, first = true }: { left: SetupLeft; first?: boolean }) => (
  <Button asChild variant={first ? "primary" : "default"} className="self-start"><Link to={left.to ?? (left.start ? (left.start === "none" ? "/first-run#start" : "/first-run") : setupPath(left.tool, left.step))} state={left.start === "none" ? { moved: true } : undefined}>{left.start === "none" ? O.choose : left.button ?? W.left.go}</Link></Button>
);

/** AWS sign-in is not wanted after all; or the budget's email address was confirmed, which only the person knows. */
function Beside({ what }: { what: "drop" | "mail" }) {
  const qc = useQueryClient(), toast = useToast(), { busy, press } = usePress();
  if (what === "mail") return <Button onClick={() => keepSetup({ budget: null })}>{E.home.mail[3]}</Button>;
  const drop = () => press(async () => {
    try { qc.setQueryData(["signin-choice"], await skipAws()); } catch (e) { toast(e instanceof Error ? e.message : String(e), "crit"); return; }
    keepPlace({ part: null, fits: null, page: "" });
    await qc.invalidateQueries({ queryKey: CHOICES_KEY });
    toast(E.home.drop[1], "info");
  });
  return <Button disabled={busy} onClick={() => void drop()}>{E.home.drop[0]}</Button>;
}

/** One row: a coloured dot, what it is, why, and its buttons. */
export function Row({ tone, title, why, testid, children }: { tone: Tone; title: ReactNode; why?: ReactNode; testid?: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[8px_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 border-t border-line px-[18px] py-[11px] sm:grid-cols-[8px_minmax(0,1fr)_auto]" data-testid={testid || "need-row"} data-tone={tone}>
      <span className={cn("mt-1.5 size-2 self-start rounded-full", tone === "broken" ? "bg-crit" : "bg-warn")}><span className="sr-only">{WORD[tone]}</span></span>
      <div className="min-w-0 [overflow-wrap:anywhere]"><p className="font-semibold">{title}</p>{why && <p className="text-[13px] text-muted">{why}</p>}</div>
      <div className="col-start-2 flex flex-wrap items-center gap-1 sm:col-start-3">{children}</div>
    </li>
  );
}

/** "Not now" on a row. */
const Wait = ({ what, onClick }: { what: string; onClick: () => void }) => <Button variant="ghost" aria-label={`Not now: ${what}`} onClick={onClick}>Not now</Button>;

/** What to do about a tool that does not answer. */
function DownCard({ need, close }: { need?: OwnNeed; close: () => void }) {
  const qc = useQueryClient();
  return (
    <Sheet open={!!need} onOpenChange={(o) => { if (!o) close(); }} title={need?.title || ""} whole footer={
      <ButtonRow end>
        <Button onClick={close}>Close</Button>
        <Button variant="primary" onClick={() => { void qc.invalidateQueries({ queryKey: ["plugins"] }); close(); }}>Ask again now</Button>
      </ButtonRow>}>
      <p>The console asks again every minute.</p>
      <ul className="mt-3 flex list-disc flex-col gap-1.5 ps-5">
        <li>Check that the {need?.from} tool is running on the server</li>
        <li>If it is, read its log for the reason</li>
      </ul>
    </Sheet>
  );
}

/** A setup step and nothing else to answer: its own button leads there, with no card between. */
const onlySetup = (n: PluginNeed) => !!n.setup_step && !n.choices?.length && !n.action && !n.own_words;
/** The same for one that only leads to a page of its tool; and one with nothing to press, as its page is not for this person. */
const onlyPage = (n: PluginNeed) => !!n.action?.page && !n.setup_step && !n.choices?.length && !n.own_words;
const noButton = (n: PluginNeed) => !n.setup_step && !n.choices?.length && !n.action && !n.own_words;

/** The card itself, on Home and on a tool's own page. */
export function NeedsCard({ items, own, setups, order, total, quiet, children, tool, more, onAnswered }: {
  items: PluginNeed[]; own: OwnNeed[]; setups: SetupLeft[]; /** The tools in the menu's order, by id. */ order: string[];
  total: number; /** The tools whose answer is missing. */ quiet: string[]; /** What stands under the title: still loading, could not be read. */ children?: ReactNode;
  /** On one tool's own page (home/ToolNeeds.tsx): its name. */ tool?: string; /** One more button in a row there. */ more?: (n: PluginNeed | OwnNeed) => ReactNode; onAnswered?: () => void;
}) {
  const [opened, setOpened] = useState("");
  const wait = useNotNow();
  const rows: { key: string; tone: Tone; bare?: boolean; draw: (first: boolean) => ReactNode }[] = [];
  const addOwn = (n: OwnNeed) => rows.push({ key: n.key, tone: n.tone, draw: (first) => (
    <Row key={n.key} tone={n.tone} title={n.title} why={n.why}>
      <Wait what={n.title} onClick={() => wait.own(n)} />
      {more?.(n)}
      {n.to ? <Button asChild variant={first ? "primary" : "default"}><Link to={n.to}>{n.button}</Link></Button>
        : <Button variant={first ? "primary" : "default"} onClick={() => setOpened(n.key)}>{n.button}</Button>}
    </Row>
  ) });
  own.filter((n) => n.kind !== "budget").forEach(addOwn);
  for (const s of setups) rows.push({ key: `setup/${s.tool}${s.beside ?? ""}`, tone: "attention", draw: (first) => (
    <Row key={`setup/${s.tool}${s.beside ?? ""}`} testid="setup-left" tone="attention" title={s.said ?? (s.start ? (s.start === "none" ? O.start : W.left.head) : W.left.need(s.menu, s.aws))} why={s.why}>{s.beside && <Beside what={s.beside} />}<FinishSetup left={s} first={first} /></Row>
  ) });
  // The budget stands where an item of Costs would.
  const budget = own.find((n) => n.kind === "budget"), at = (id = "") => order.indexOf(id);
  let put = !budget;
  for (const n of items) {
    if (!put && at(n.plugin) > at(budget!.plugin)) { addOwn(budget!); put = true; }
    const key = needKey(n), tone = n.tone || "attention", why = awsExpects(n.month_over) || n.why;
    rows.push({ key, tone, bare: noButton(n), draw: (first) => (
      <Row key={key} tone={tone} title={<Said text={n.title} />} why={why && <Said text={why} />}>
        {mayWait(n) && <Wait what={n.title} onClick={() => wait.tool(n)} />}
        {more?.(n)}
        {onlySetup(n) ? <SetupStepButton plugin={n.plugin} step={n.setup_step!} variant={first ? "primary" : "default"} />
          : onlyPage(n) ? <NeedPageButton need={n} label={n.button || n.action!.label} variant={first ? "primary" : "default"} />
          : !noButton(n) && <Button variant={first ? "primary" : "default"} aria-label={`${n.button || "Open"}: ${n.title}`} onClick={() => setOpened(key)}>{n.button || "Open"}</Button>}
      </Row>
    ) });
  }
  if (!put) addOwn(budget!);
  const sorted = [...rows.filter((r) => r.tone === "broken"), ...rows.filter((r) => r.tone !== "broken")];
  const blue = sorted.findIndex((r) => !r.bare);
  const item = items.find((n) => needKey(n) === opened);
  const sub = [quiet.length ? `Not answering just now: ${quiet.join(", ")}.` : "", sorted.length ? (tool ? `What is wrong in ${tool}, most serious first.` : "Everything that needs action, most serious first.") : ""].filter(Boolean).join(" ");
  return (
    <ListCard title="Needs you" id="needs-you" sub={sub || undefined}
      mark={total > 0 && <StatusPill tone={sorted[0]?.tone === "broken" ? "crit" : "warn"}>{fmt(total)}</StatusPill>}>
      {children}
      {sorted.length > 0 && <ul aria-label="Needs you">{sorted.map((r, i) => r.draw(i === blue))}</ul>}
      <Sheet open={!!item} onOpenChange={(o) => { if (!o) setOpened(""); }} title={item?.title || ""} whole>
        {item && <div className="-mx-[18px] -my-3"><PluginNeedItem key={opened} need={item} onAnswered={onAnswered} titled /></div>}
      </Sheet>
      <DownCard need={own.find((n) => n.key === opened)} close={() => setOpened("")} />
    </ListCard>
  );
}

/** Nothing asks, nothing is broken, nothing needs a look. */
export const AllClear = () => (
  <p className="flex items-center gap-2.5 font-medium text-ok"><Check className="size-4 shrink-0" aria-hidden /><span>All clear. <span className="font-normal text-muted">Nothing needs you.</span></span></p>
);
