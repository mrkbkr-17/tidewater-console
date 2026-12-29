import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { AccountNumber } from "@/components/ui/account-number";
import { LEDGER } from "@/lib/ledger";
import { tabPath } from "@/lib/plugins";
import { HelpPair } from "@/pages/setup/HelpPair";
import { On, SetUp } from "@/pages/setup/budget/OwnBudget";
import { BUDGET_TAB, useBudget } from "@/pages/setup/budget/state";
import { B } from "@/pages/setup/budget/words";

// Settings > Budget (the role Admin), with or without a tool. While Ledger has the budget it opens Ledger's own tab.

/** Settings > Budget. For whoever is offered none (no admin, or the sample), the address is no page and `notHere` is shown. */
export function BudgetPage({ notHere }: { /** What an address that is no page shows. */ notHere: ReactNode }) {
  const { data: d, isPending, isError, error, fetchStatus } = useBudget(), S = B.settings;
  if (isPending && fetchStatus !== "idle") return <Loading what="this page" />;
  if (isError && !d) return <Problem error={error} />;
  if (!d?.offered) return <>{notHere}</>;
  if (d.ledger) return <Navigate to={tabPath(LEDGER, BUDGET_TAB)} replace />;
  const on = d.state === "on";
  return (
    <div className="flex max-w-[700px] flex-col gap-4">
      <div><div className="flex items-start justify-between gap-3"><h1 className="page-title text-title">{S.title}</h1>{on && <HelpPair page="budget-manage" />}</div>
        <p className="mt-1.5 text-[14.5px] text-muted">{!on ? S.none : d.account ? <>{S.whole[0]}<AccountNumber number={d.account} />{S.whole[1]}</> : S.wholePlain}</p></div>
      {on ? <On d={d} /> : <SetUp d={d} />}
    </div>
  );
}
