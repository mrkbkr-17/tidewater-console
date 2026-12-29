import { useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { AccountNames } from "@/components/ui/account-names";
import { withNumbers } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { CopyBox } from "@/components/ui/copy-box";
import { PageTitle } from "@/components/ui/page-title";
import { HelpPair } from "@/pages/setup/HelpPair";
import type { HelpPage } from "@/pages/setup/help-texts";
import { StepCards, UseAccount } from "@/pages/setup/look";
import type { PathPage } from "@/pages/setup/path";
import { SetupFrame } from "@/pages/setup/SetupFrame";
import { CHOICES_KEY } from "@/pages/setup/order/state";
import { W } from "./setup-words";
import { inApp, inSetup, keepPlace, LAST, skipAws, usePress, type SignInChoice } from "./state";

/** The parts of the AWS sign-in pages of the first setup. */

/** A small button in the soft accent fill: no page has an underlined text link for one. */
export const LINK = "touch-44 inline-flex min-h-[30px] max-w-full items-center gap-1.5 rounded-control border border-accent/35 bg-accent-soft px-3 py-1 text-start text-[13.5px] font-medium text-accent hover:border-accent disabled:opacity-60";

/** One page: which one of the way it is (setup/path.ts), its title with its help, and what is on it. above: said before both. */
export function SetupPage({ at = null, title, lead, help, above, children }: {
  at?: PathPage | null; title: string; lead?: ReactNode; help?: HelpPage; above?: ReactNode; children: ReactNode;
}) {
  return (
    <SetupFrame at={at} above={above}>
      <PageTitle title={title} shown={withNumbers(title)} lead={lead && <AccountNames>{lead}</AccountNames>} beside={help && <HelpPair page={help} />} />
      {children}
    </SetupFrame>
  );
}

/** Things to do on AWS, in order: the step, a line under it, and what is typed there, in a copy box under both. why: one sentence, right under the title. */
export const Steps = ({ rows }: { rows: readonly (readonly [title: ReactNode, line?: ReactNode, copy?: string, after?: ReactNode, why?: ReactNode])[] }) =>
  <StepCards steps={rows.map(([title, line, copy, after, why]) => ({ title, line, copy, after, why }))} />;

/** Rows to add in AWS, as AWS shows its two fields: the name left, the value right; one under the other on a phone. */
export const Pairs = ({ rows }: { rows: readonly (readonly string[])[] }) => (
  <ul className="mt-2 flex flex-col gap-4 md:gap-2">
    {rows.map(([name, value]) => <li key={name} className="grid gap-2 md:grid-cols-2"><CopyBox text={name} label={name} /><CopyBox text={value} /></li>)}
  </ul>
);

/** Which account to be in on AWS's page: the one people's sign-in is in, with its number when it is known. */
export const InAccount = () => <div className="mb-2.5"><UseAccount where="main" /></div>;

/** "Do this later": the tools stay on, and so does what was done on AWS; Home has the way back. On to the setup's last page. */
export function usePutOff() {
  const p = usePress(), go = useNavigate(), qc = useQueryClient();
  return { ...p, putOff: () => p.press(async () => {
    const kept = await skipAws();
    qc.setQueryData(["signin-choice"], kept);
    keepPlace({ part: kept.on ? null : "later" });
    if (kept.on) { go(inApp(kept.next), { state: { awsOn: true } }); return; }   // turned on in another tab meanwhile
    await qc.invalidateQueries({ queryKey: CHOICES_KEY });
    go(LAST, { state: { moved: true } });
  }) };
}

/** Only in the first setup: someone who came from Settings has nothing to put off. */
export function Skip({ choice }: { choice: SignInChoice }) {
  const { busy, problem, putOff } = usePutOff();
  if (!inSetup(choice)) return null;
  return (
    <div className="flex flex-col gap-3">
      <p className="text-caption"><button type="button" className={LINK} disabled={busy} onClick={() => void putOff()}>{W.later}</button></p>
      {problem != null && <Problem error={problem} />}
    </div>
  );
}

/** A plain button to another page of the setup. */
export const Go = ({ to, go, children }: { to: string; go: (to: string) => void; children: string }) =>
  <Button type="button" onClick={() => go(to)}>{children}</Button>;
