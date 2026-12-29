import { Card } from "@/components/ui/card";
import { LEDGER } from "@/lib/ledger";
import { useToolView } from "@/lib/tool-page";
import { OpenStack } from "@/pages/setup/aws/AwsSteps";
import { IN_AWS } from "@/pages/setup/budget/state";
import type { Offer } from "@/pages/setup/tools/state";
import { Acts } from "@/pages/sign-in/parts";
import { wantsOf } from "./state";
import { L } from "./words";

/** Whether Ledger, when it is on, reads costs: its own page says so. undefined: not on, or not known. */
export function useLedgerCosts(all: Offer[], isOn: (o: Offer) => boolean): boolean | undefined {
  const page = useToolView(LEDGER, all.some((o) => o.id === LEDGER && isOn(o))).data?.page;
  return page?.on && page.level ? wantsOf(page.level).costs : undefined;
}

/** The last page: why there may be no costs yet. */
export const NoCostsYet = ({ account }: { account: string | null }) => (
  <Card><h2 className="mb-1.5 font-semibold">{L.explorer.title}</h2><p>{L.explorer.text}</p>
    <div className="mt-3.5"><Acts><OpenStack place={{ page: "budgets", account, plain: IN_AWS }} words={L.explorer.button} /></Acts></div></Card>
);
