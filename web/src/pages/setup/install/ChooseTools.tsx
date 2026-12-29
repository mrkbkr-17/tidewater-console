import { programName } from "@/lib/tool-program";
import { useState } from "react";
import { Loading, Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import type { Choices } from "@/pages/setup/choices/state";
import { askOf, budgetWrong, suggested, ToolLevels, twoWants, type Pick, type Wrong } from "@/pages/setup/choices/ToolLevels";
import { LEDGER } from "@/lib/ledger";
import { LevelBlock, OptionCards } from "@/pages/setup/look";
import type { Fact } from "@/pages/setup/order/state";
import { L } from "@/pages/setup/ledger/words";
import { Acts } from "@/pages/sign-in/parts";
import { Head } from "./parts";
import { useToolInstall } from "./state";
import { I } from "./words";

// The two pages where tools are picked: in the first setup, and later one at a time.

const NONE = "none";
/** "What do you want to set up?": only choosing, nothing is installed or sent here. Nothing is ticked at first. Under a ticked tool stands what it may do, with
 *  the level its maker suggests; Ledger starts with none, as it needs an answer. "Just the Tidewater console" is a choice like any other: an empty list is kept.
 *  picked: what was ticked before, for somebody who comes back. each: what was chosen for it. */
export function ChooseTools({ onNext, onSkip, onBack, picked = [], facts, each = {}, busy, problems }: { /** What is wrong with a tool's answers, by key. */ problems?: (id: string) => Record<string, string>; onNext: (ids: string[], picks: Record<string, Pick>) => void; onSkip: () => void; onBack?: () => void; busy?: boolean; facts: Fact[]; each?: Choices["each"]; picked?: string[] }) {
  const { now, problem } = useToolInstall();
  const [ticked, setTicked] = useState(picked), [none, setNone] = useState(false), [wrong, setWrong] = useState<Wrong | null>(null);
  const [picks, setPicks] = useState<Record<string, Pick>>(() => Object.fromEntries(Object.entries(each).flatMap(([id, e]) => (e.level ? [[id, { level: e.level, budget: e.budget, make: e.make, answers: e.answers }]] : []))));
  if (!now) return problem ? <Problem error={problem} /> : <Loading />;
  const ids = now.tools.map((t) => t.id).filter((id) => ticked.includes(id)), factOf = (id: string) => facts.find((f) => f.id === id);
  /** On AWS already: it is changed in its settings. */
  const set = (id: string) => !!each[id]?.on || !!each[id]?.account;
  /** What was picked, while the tool still offers it. */
  const pickOf = (id: string): Pick => { const f = factOf(id), p = picks[id]; return !f ? p ?? { level: "" } : p && f.levels.some((l) => l.value === p.level) ? p : suggested(f); };
  const ready = ids.length ? ids.every((id) => set(id) || !!pickOf(id).level) : none;
  const next = () => {
    if (!ids.length) { onSkip(); return; }
    const bad = ids.includes(LEDGER) && !set(LEDGER) ? budgetWrong(LEDGER, pickOf(LEDGER)) : null;
    setWrong(bad);
    if (bad) { document.getElementById(bad.amount ? "ledger-amount" : "ledger-emails")?.focus(); return; }
    onNext(ids, Object.fromEntries(ids.filter((id) => !set(id)).map((id) => [id, pickOf(id)])));
  };
  return (
    <div className="flex flex-col gap-[18px]">
      <Head title={I.choose.title} lead={I.choose.lead} />
      <OptionCards kind="checkbox" name="tool" label={I.choose.label} picked={ids} busy={busy} onPick={(id) => { setNone(false); setTicked(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]); }}
        options={now.tools.map((t) => {
          const fact = factOf(t.id), line = Object.hasOwn(I.choose.lines, t.id) ? I.choose.lines[t.id] : t.line;
          return { value: t.id, title: t.name, text: line?.replace(/\.?$/, "."), off: set(t.id), more: fact && !set(t.id) && <LevelBlock title={askOf(fact)} line={twoWants(fact) ? L.lead : undefined}>
            <ToolLevels fact={fact} now={pickOf(t.id)} set={(p) => { setPicks({ ...picks, [t.id]: p }); setWrong(null); }} busy={busy} wrong={t.id === LEDGER ? wrong : null} problems={problems?.(t.id)} /></LevelBlock> };
        })} />
      {!Object.keys(each).some(set) && <><p className="text-center text-[14px] text-muted">{I.choose.or}</p>
        <OptionCards kind="checkbox" name="only" label={I.choose.none[0]} picked={none && !ids.length ? [NONE] : []} busy={busy} onPick={() => { setNone(ids.length > 0 || !none); setTicked([]); }} options={[{ value: NONE, title: I.choose.none[0], text: I.choose.none[1] }]} /></>}
      <Acts><Button variant="primary" disabled={!ready || busy} onClick={next}>{I.choose.next}</Button>{onBack && <Button disabled={busy} onClick={onBack}>{I.back}</Button>}</Acts>
    </div>
  );
}

/** "Add a tool": one that is not on yet. What it may do is on the page after it. */
export function AddTool({ off, onAdd, onBack, busy }: { /** The tools that are on. */ off: string[]; onAdd: (id: string) => void; onBack: () => void; busy?: boolean }) {
  const { now, problem } = useToolInstall(), A = I.add;
  if (!now) return problem ? <Problem error={problem} /> : <Loading />;
  return (
    <div className="flex flex-col gap-[18px]">
      <Head title={A.title} lead={A.lead} />
      <ul className="flex flex-col gap-2.5">{now.tools.filter((t) => !off.includes(t.id)).map((t) => (
        <li key={t.id} className="flex items-center justify-between gap-3 rounded-area border border-line bg-panel px-[15px] py-[13px]"><div className="min-w-0"><b className="block text-[15px] font-semibold">{t.name}</b><span className="block text-[14px] text-muted">{Object.hasOwn(I.choose.lines, t.id) ? I.choose.lines[t.id] : t.line}</span></div>
          <Button disabled={busy} aria-label={`${A.add} ${programName(t.name)}`} onClick={() => onAdd(t.id)}>{A.add}</Button></li>))}</ul>
      <Acts><Button disabled={busy} onClick={onBack}>{A.back}</Button></Acts>
    </div>
  );
}
