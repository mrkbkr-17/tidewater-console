import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { LEDGER } from "@/lib/ledger";
import { leaveSetup } from "@/pages/first-run/Nudge";
import { fromSetup, SETTINGS, useBudget } from "@/pages/setup/budget/state";
import { B } from "@/pages/setup/budget/words";
import { useChoices } from "@/pages/setup/choices";
import { useEndWords, useOpenTidewater } from "@/pages/setup/end";
import { programs } from "@/pages/setup/install/words";
import { Title } from "@/pages/setup/tools/parts";
import type { JustOn } from "@/pages/setup/tools/ToolsPart";
import type { Offer } from "@/pages/setup/tools/state";
import { T } from "@/pages/setup/tools/words";
import { Acts, Said } from "@/pages/sign-in/parts";
import { isAccount, useSignInChoice } from "@/pages/sign-in/state";
import { putOff } from "./state";
import { E } from "./words";

// The end of the first setup: what "Tidewater is ready" says. Shown by setup/tools/ToolsPart.tsx, and
// by SetupOrder.tsx when no tool was picked.

/** The account, and a line for each tool. How much a tool found is known only for the one that was just turned on. */
function ToolsOn({ on, just }: { on: Offer[]; just?: JustOn }) {
  const each = useChoices().data?.each ?? {}, account = just?.account ?? Object.values(each).find((e) => e.on && e.account)?.account;
  return (
    <Said tone="ok" title={on.length === 1 ? T.on.title(on[0].name) : E.tools}>
      {isAccount(account) && <>{E.manages}<AccountNumber number={account} size="box" /></>}
      <ul className="mt-1.5 flex flex-col gap-0.5">{on.map((o) => { const more = just?.lines?.[o.id]; return <li key={o.id}><b className="font-semibold">{o.name}{(more || (o.id === just?.id && (just.found || just.line))) && "."}</b>{more ? " " + more : o.id === just?.id && <> {just.found && T.on.found(just.found)}{just.line}</>}</li>; })}</ul>
    </Said>
  );
}

/** How people sign in now, and what is left of it. */
function SignInBox() {
  const now = useSignInChoice().data;
  if (!now) return null;
  if (now.on) return <Said tone="ok" title={E.on[0]}>{now.person && E.on[1](now.person) + " "}{E.on[2]}</Said>;
  return putOff(now) ? <Said tone="warn" title={E.later[0]}>{E.later[1]}</Said> : <p>{T.on.password}</p>;
}

/** Whom AWS wrote to about Ledger's budget: the address waits for its owner. */
export function useMailTo(enabled = true): string {
  const d = useBudget(enabled).data;
  return d?.ledger && d.state !== "deleted" ? (d.budget?.emails ?? d.emails).join(", ") : "";
}

/** The way to a monthly budget, for an admin while there is none. Ledger, when it was chosen, has its own. */
function BudgetCard({ on, just }: { on: Offer[]; just?: JustOn }) {
  const d = useBudget().data, chosen = useChoices().data?.tools, go = useNavigate();
  if (!d?.offered || d.ledger || d.state === "on" || chosen?.includes(LEDGER) || on.some((o) => o.id === LEDGER)) return null;
  const open = () => { fromSetup.keep(just); leaveSetup(); go(SETTINGS); };
  return (
    <Card><h2 className="mb-1.5 font-semibold">{E.budget.title} <span className="text-caption font-normal text-muted">{E.budget.optional}</span></h2><p>{E.budget.text}</p>
      <div className="mt-3.5"><Acts><Button onClick={open}>{B.settings.setUp}</Button></Acts></div></Card>
  );
}

/** "Tidewater is ready". children: what the last tool's test showed. */
export function Ready({ on, just, waits = [], children }: { on: Offer[]; just?: JustOn; /** Chosen and not connected yet, by name. */ waits?: string[]; children?: ReactNode }) {
  const open = useOpenTidewater(), end = useEndWords(), to = useMailTo(on.length > 0), aws = useSignInChoice().data?.on === true;
  return (
    <div className="flex flex-col gap-4">
      <Title title={T.on.ready} />
      {on.length ? <ToolsOn on={on} just={just} /> : !waits.length && <Card><h2 className="mb-1.5 font-semibold">{E.none[0]}</h2><p className="text-muted">{E.none[1]}{!aws && " " + E.none[2]}</p></Card>}
      {waits.length > 0 && <Said tone="warn" title={on.length ? E.waits(programs(waits), waits.length > 1) : E.none1}>{E.finish(waits.length > 1)}</Said>}
      <SignInBox />
      {to && <Said tone="warn" title={E.mail[0]}>{E.mail[1](to)}</Said>}
      {children}
      <BudgetCard on={on} just={just} />
      <Acts><Button variant="primary" onClick={() => { fromSetup.forget(); open(); }}>{end.button}</Button></Acts>
    </div>
  );
}
