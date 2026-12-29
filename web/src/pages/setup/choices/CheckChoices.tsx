import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { LEDGER } from "@/lib/ledger";
import { REGIONS } from "@/pages/first-run/connect-words";
import { useToolInstall } from "@/pages/setup/install/state";
import { names, programs } from "@/pages/setup/install/words";
import { FactRows } from "@/pages/setup/look";
import { nameOf, sameTool, startRegion, type Fact } from "@/pages/setup/order/state";
import { Title } from "@/pages/setup/tools/parts";
import { Acts } from "@/pages/sign-in/parts";
import { isAccount, keepPlace, placeNow, useAwsAccount, usePress, useSignInChoice } from "@/pages/sign-in/state";
import { AnswerLines } from "./LevelAsks";
import { RegionCard } from "./RegionCard";
import { CHOICES_KEY, confirmChoices, freeOf, useChoices, useSaveChoices, useToolFacts, type Choices, type Each, type What } from "./state";
import { getText, lineOf, twoWants } from "./ToolLevels";
import { Y } from "./words";

// "Check your choices": the last page before anything happens, for the first setup and for one tool added later.

/** One line of the list; does: its button. */
export type CheckRow = { name: ReactNode; value: ReactNode; note?: ReactNode; does?: ReactNode };

/** The page itself, for the first setup and for one tool that is added later (pages/tool-page/). */
export function CheckPage({ one, lead = Y.lead, rows, then, busy, problem, onConfirm, onBack }: { /** One tool that is added later. */ one?: boolean; lead?: string; rows: CheckRow[]; /** "What happens when you confirm". */ then?: string[]; busy: boolean; problem?: ReactNode; onConfirm: () => void; onBack: () => void }) {
  return (
    <div className="flex flex-col gap-[18px]">
      <Title title={one ? Y.titleOne : Y.title} lead={lead} />
      <Card><FactRows rows={rows} /></Card>
      {!!then?.length && <Card><h2 className="mb-1.5 text-[17px] font-semibold">{Y.happens.title}</h2><ol className="flex list-decimal flex-col gap-1 ps-5">{then.map((t) => <li key={t}>{t}</li>)}</ol></Card>}
      {problem}
      <Acts><Button variant="primary" disabled={busy} onClick={onConfirm}>{Y.confirm}</Button><Button disabled={busy} onClick={onBack}>{Y.back}</Button></Acts>
    </div>
  );
}

/** What a tool may do, in a line: its level's name and what that means, or what was asked of Ledger. */
export function MayText({ fact, each }: { fact?: Fact; each?: Pick<Each, "level" | "make" | "budget" | "answers"> }) {
  const level = fact?.levels.find((l) => l.value === each?.level);
  if (!each?.level) return <>{Y.open}</>;
  if (fact && twoWants(fact)) return <>{getText(each.level, each.budget)}</>;
  return <><b className="font-semibold">{level?.title ?? each.level}.</b>{level && " " + lineOf(level)}{fact?.makes && <span className="block text-[14px] text-muted">{each.make ? Y.make.yes : Y.make.no}</span>}{fact && <AnswerLines levels={fact.levels} level={each.level} answers={each.answers} />}</>;
}
/** A region's name and its code. */
export const regionWords = (r: string) => (REGIONS[r] ? <>{REGIONS[r]}, <span className="whitespace-nowrap">{r}</span></> : r);
/** An account's number, large. */
const Big = ({ number }: { number: string }) => <span className="text-[22px] font-bold"><AccountNumber number={number} size="own" /></span>;

/** The rows for one tool that is added later: its region, account and sign-in are facts. shared: another tool is on in that account. change: to the account, for the first tool. */
export function oneRows({ fact, name, each, region, number, shared, aws, change }: { fact?: Fact; name: string; each?: Pick<Each, "level" | "make" | "budget" | "answers">; region: string; number: string | null; shared: boolean; /** AWS sign-in is on. */ aws: boolean; change?: ReactNode }): CheckRow[] {
  const R = Y.rows;
  return [{ name: R.tool, value: name }, { name: fact && twoWants(fact) ? R.getOne : R.mayOne, value: <MayText fact={fact} each={each} /> }, { name: R.region[0], value: regionWords(region), note: R.regionOne },
    ...(number ? [shared ? { name: R.account[0], value: <AccountNumber number={number} size="own" />, note: R.accountOne } : { name: R.account[0], value: <Big number={number} />, note: R.account[1], does: change }] : []),
    { name: R.signin.name, value: aws ? R.signin.aws : R.signin.admin, note: R.signinOne }];
}

/** Everything that was chosen, once more, before anything happens. The mark that goes along is that of the list on the screen: when the choices
 *  changed since (another tab, another admin), nothing is confirmed and the new list is shown. */
export function CheckChoices({ onConfirmed, onChange, onBack }: { onConfirmed: () => void; /** To the page where it is chosen. The region has a card here. */ onChange: (what: Exclude<What, "region">) => void; /** Without it, the browser's own. */ onBack?: () => void }) {
  const go = useNavigate(), qc = useQueryClient(), q = useChoices(), c = q.data, facts = useToolFacts(), sign = useSignInChoice(), account = useAwsAccount(), save = useSaveChoices(), install = useToolInstall();
  const { busy, problem, press } = usePress(), card = usePress(), [region, setRegion] = useState(false);
  if (q.isPending || facts.isPending || sign.isPending || account.isPending || (!install.now && !install.failing)) return <Loading />;
  if (!c) return <Problem error={q.error} />;
  const wrong = problem instanceof ApiError ? problem.fields : {}, on = !!sign.data?.on || !!sign.data?.from_settings, number = isAccount(account.data?.number) ? account.data.number : null;
  const confirm = () => press(async () => {
    try {
      qc.setQueryData(CHOICES_KEY, await confirmChoices(c.mark));
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) await q.refetch();
      throw e;
    }
    onConfirmed();
  });
  const bad = (...keys: string[]) => keys.flatMap((k) => (wrong[k] ? [<span key={k} role="alert" className="block text-crit">{wrong[k]}</span>] : []));
  const does = (what: What, name: string) => <Button disabled={busy} aria-label={`${Y.change}: ${name}`} onClick={() => { if (what === "region") setRegion(true); else onChange(what); }}>{Y.change}</Button>;
  const at = startRegion(c, c.tools.find((id) => !c.each[id]?.on)), left = c.tools.filter((id) => !c.each[id]?.on), said = (id: string) => nameOf(id, facts.data), fact = (id: string) => facts.data?.find((f) => f.id === id);
  const here = (id: string) => !!install.now?.tools.some((t) => t.state === "installed" && sameTool(t.id, id));   // not known: it counts as still to install
  const page = { busy, problem: problem != null && !Object.keys(wrong).length && <Problem error={problem} />, onConfirm: () => void confirm(), onBack: onBack ?? (() => go(-1)) };
  if (c.later) {
    const id = left[0] ?? c.tools[0] ?? "", shared = c.tools.some((t) => c.each[t]?.on && c.each[t].account);
    const all = Object.keys(wrong);
    return <CheckPage {...page} one rows={[...oneRows({ fact: fact(id), name: said(id), each: c.each[id], region: at, number, shared, aws: on, change: does("account", Y.rows.account[0]) }), ...(all.length ? [{ name: "", value: bad(...all) }] : [])]} />;
  }
  return <>
    {region && <RegionCard now={at} busy={card.busy} problem={card.problem} close={() => setRegion(false)} done={(r) => void card.press(async () => {
      if (freeOf(c).length) await save({ each: Object.fromEntries(freeOf(c).map((id) => [id, { region: r }])) });
      keepPlace({ region: r });
      setRegion(false);
    })} />}
    <CheckPage {...page} lead={on || placeNow().part === "now" ? Y.leadSignIn : Y.lead} then={thenOf(c, left.map(said), left.filter((id) => !here(id)).map(said))} rows={rowsOf()} /></>;

  function rowsOf(): CheckRow[] {
    const R = Y.rows, aws = c!.signin === "aws";
    return [
      { name: R.admin[0], value: c!.admin, note: R.admin[1] },
      { name: R.tools[0], value: <>{c!.tools.length ? names(c!.tools.map(said)) : R.tools[1]}{bad("tools")}</>, note: c!.tools.length ? undefined : R.tools[2], does: does("tools", R.tools[0]) },
      ...c!.tools.map((id): CheckRow => {
        const name = id === LEDGER ? R.get(said(id)) : R.may(said(id)), free = !c!.each[id]?.on && !c!.each[id]?.account;
        return { name, value: <><MayText fact={fact(id)} each={c!.each[id]} />{bad(...Object.keys(wrong).filter((k) => k.startsWith(`each.${id}.`)))}</>, does: free && does("tools", name) };
      }),
      { name: R.signin.name, value: <>{aws ? R.signin.aws : R.signin.admin}{bad("signin")}</>, note: aws ? (on ? R.signin.on : R.signin.later) : undefined, does: !c!.signin_fixed && !on && does("signin", R.signin.name) },
      { name: R.region[0], value: regionWords(at), note: R.region[1], does: (!c!.tools.length || freeOf(c!).length > 0) && does("region", R.region[0]) },
      ...(number ? [{ name: R.account[0], value: <Big number={number} />, note: R.account[1], does: !c!.tools.some((id) => c!.each[id]?.on) && does("account", R.account[0]) }] : []),
    ];
  }
}

/** What follows once the choices are confirmed, one line each. left: the tools that are not on yet. missing: those of them that are not on this computer yet. */
export function thenOf(c: Choices, left: string[], missing: string[]): string[] {
  const H = Y.happens;
  return [...(left.length ? [...(missing.length ? [H.installs(programs(missing))] : []), left.length > 1 ? H.each(left.length) : H.one(left[0])] : c.tools.length ? [] : [H.none]), H.once];
}
