import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { LEDGER } from "@/lib/ledger";
import { toolSetupPath, usePress as useToolPress, useToolView } from "@/lib/tool-page";
import { AwsAccount, AwsSteps } from "@/pages/setup/aws/AwsSteps";
import { StepButton } from "@/pages/setup/aws/turn";
import { BudgetCard } from "@/pages/setup/budget/BudgetCard";
import { useChangeSteps, useConfirmSteps } from "@/pages/setup/budget/ConfirmSteps";
import { act, useBudget, useBudgetNow, type Budget } from "@/pages/setup/budget/state";
import { B, cantRead } from "@/pages/setup/budget/words";
import { Acts, Said } from "@/pages/sign-in/parts";
import { usePress } from "@/pages/sign-in/state";
import { wantsOf } from "./state";
import { L } from "./words";

// The budget AWS has, on top of Ledger's tab Budgets, for an admin whose Ledger was turned on with budget warnings. Nobody else is shown or asked anything.

/** The budget as AWS has it now, or why it is not shown. */
export function BudgetOnTab() {
  const kept = useBudget().data, here = kept?.ledger === true, now = useBudgetNow(here), qc = useQueryClient();
  const { busy, problem, press } = usePress();
  if (!here) return null;
  const d = now.data ?? kept;
  if (now.isPending) return null;
  const again = () => void press(async () => { qc.setQueryData(["budget-now"], await act(qc, "check")); });
  const wrong = problem ?? (now.data ? null : now.error);
  return (
    <div className="flex max-w-[700px] flex-col gap-4" data-testid="budget-in-aws">
      {d.budget ? <There d={d} busy={busy} again={again} /> : (now.data || !now.error) && <>
        {d.look === "not_found" ? <Said tone="warn" title={B.missing.title} alert>{B.missing.line}</Said>
          : <Said tone="warn" title={cantRead(d).title} alert>{cantRead(d).text} {B.settings.itself}</Said>}
        <Acts><Button disabled={busy} onClick={again}>{L.tab.check}</Button></Acts></>}
      {wrong != null && <Problem error={wrong} />}
    </div>
  );
}

/** A budget that is there: its card, and the steps to change it in AWS. */
function There({ d, busy, again }: { d: Budget; busy: boolean; again: () => void }) {
  const [shown, setShown] = useState<"change" | "mail" | null>(null);
  const go = useNavigate(), change = useToolPress(LEDGER), { busy: going, problem, press } = usePress();
  const both = wantsOf(useToolView(LEDGER).data?.page.level).costs;   // with warnings alone, turning them off is disconnecting Ledger
  const mail = useConfirmSteps(d.budget!.emails, d.account), changes = useChangeSteps(d.account, { title: L.tab.steps.back, does: <StepButton disabled={busy} onClick={again}>{L.tab.check}</StepButton> });
  const steps = shown === "mail" ? mail : changes;
  const off = () => void press(async () => { await change("change"); go(toolSetupPath(LEDGER)); });
  return <>
    <BudgetCard b={d.budget!} now={d.budget!} title={L.tab.whole} acts={<Acts>
      {(["change", "mail"] as const).map((k) => <Button key={k} aria-expanded={shown === k} onClick={() => setShown(shown === k ? null : k)}>{L.tab[k]}</Button>)}
      {both && <Button disabled={going} onClick={off}>{L.tab.off}</Button>}</Acts>} />
    {problem != null && <Problem error={problem} />}
    {shown && <AwsSteps label={L.tab.todo(L.tab[shown])} account={<AwsAccount number={d.account} name={d.account_name} />} steps={steps} />}
  </>;
}
