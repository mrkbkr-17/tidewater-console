import { useState } from "react";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Rows } from "@/pages/first-run/connect-parts";
import { C } from "@/pages/first-run/connect-words";
import { W } from "@/pages/first-run/words";
import { askOf, budgetWrong, suggested, ToolLevels, twoWants, type Pick, type Wrong } from "@/pages/setup/choices/ToolLevels";
import { Title } from "@/pages/setup/tools/parts";
import { T } from "@/pages/setup/tools/words";
import { Acts, Labelled } from "@/pages/sign-in/parts";
import { AwsAllows, NeverRows } from "@/pages/tool-page/level-list";
import { T as P } from "@/pages/tool-page/words";
import { nameOf, type Fact } from "./state";

// What a tool that is added later may do, on a page of its own: from Home (SetupOrder.tsx) and from the tool in the side menu (tool-page/ToolSetup.tsx).

/** A tool's own lists, for the page that asks for an OK once more. */
export function CanAndCant({ fact }: { fact: Fact }) {
  const rows = (ok: boolean, all: Fact["can"]) => all.map((l) => ({ ok, title: l.title, text: l.text }));
  // Where each level has its list, that says what it can do; a tool's "never" list says what it can't.
  return <>
    {!fact.levels.some((l) => l.list?.length) && <Labelled label={C.intro.can}><Rows label={C.intro.can} rows={rows(true, fact.can)} /></Labelled>}
    {fact.never?.length ? <Labelled label={P.level.never}><NeverRows never={fact.never} /></Labelled>
      : <Labelled label={C.intro.cant}><Rows label={C.intro.cant} rows={rows(false, fact.cant)} /></Labelled>}
    {!!fact.aws?.length && <AwsAllows aws={fact.aws} />}
  </>;
}

/** What Tidewater may do with one tool: its level, its ticks and its questions. It keeps nothing itself: the pick goes to `keep`. */
export function May({ fact, now, busy, problem, back, keep, next: words, boxes = true, problems }: { fact: Fact; now?: { level: string | null } & Omit<Pick, "level">; /** What is wrong with the answers, by key. */ problems?: Record<string, string>; busy: boolean; problem: unknown; back: () => void; keep: (one: Pick) => void; next: string; /** false: Ledger's budget is asked on its own page. */ boxes?: boolean }) {
  const [pick, setPick] = useState<Pick>(() => { const first = suggested(fact); return fact.levels.some((l) => l.value === now?.level) ? { level: now!.level!, budget: now!.budget, make: fact.makes ? !!now!.make : undefined, answers: now!.answers } : first; });
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const next = () => {
    const bad = boxes ? budgetWrong(fact.id, pick) : null;
    setWrong(bad);
    if (bad) document.getElementById(bad.amount ? "ledger-amount" : "ledger-emails")?.focus(); else keep(pick);
  };
  return (
    <div className="flex flex-col gap-[18px]">
      <Title title={askOf({ id: fact.id, name: nameOf(fact.id, [fact]), levels: fact.levels })} lead={T.may.lead} />
      <Card className="flex flex-col gap-3">{twoWants(fact) && <p className="text-[14px] text-muted">{T.may.both}</p>}<ToolLevels fact={fact} now={pick} set={(p) => { setPick(p); setWrong(null); }} busy={busy} wrong={wrong} boxes={boxes} problems={problems} /></Card>
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={busy || !pick.level} onClick={next}>{words}</Button><Button disabled={busy} onClick={back}>{W.back}</Button></Acts>
    </div>
  );
}
