import type { AwsStep } from "@/pages/setup/aws/AwsSteps";
import { AwsButton } from "@/pages/setup/aws/AwsSteps";
import { useAwsWay } from "@/pages/setup/aws/way";
import { IN_AWS } from "./state";
import { B } from "./words";

/** What to do with AWS's email, on the page after the setup and in Ledger, Budgets. to: whom AWS writes. The button is only for an email that
 *  didn't come, so it is not the next one to press. */
export function useConfirmSteps(to: string[], account: string | null): AwsStep[] {
  const C = B.confirm, way = useAwsWay({ page: "budgets", account, plain: IN_AWS });
  return [{ title: C.open, line: to.length ? C.goes(to.join(", ")) : undefined }, { title: C.choose, why: C.why, line: `${C.signIn} ${C.only}` },
    { title: C.late[0], line: C.late[1], does: <AwsButton way={way} page="budgets" aside /> }];
}

/** How to change the amount in AWS. last: what the person does here afterwards. */
export function useChangeSteps(account: string | null, last: AwsStep): AwsStep[] {
  const way = useAwsWay({ page: "budgets", account, plain: IN_AWS }), S = B.manage.steps;
  return [{ title: B.confirm.budgets, does: <AwsButton way={way} page="budgets" /> }, { title: S.choose }, { title: S.type[0], line: S.type[1] }, last];
}
