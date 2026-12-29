import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Coded } from "@/components/blocks/help-card";
import { Loading, Problem } from "@/components/blocks/page-head";
import { AccountBox, AccountNumber } from "@/components/ui/account-number";
import { CopyBox } from "@/components/ui/copy-box";
import { getJson } from "@/lib/api";
import { getPage } from "@/lib/page-shape";
import { awsConsoleUrl, pageApi, type AwsStepsDoc, type AwsToolStep, type PageDoc } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { AskStar } from "@/pages/setup/HelpPair";
import { PlainSteps } from "@/pages/setup/look";
import { isAccount } from "@/pages/sign-in/state";
import { AwsSteps, OpenPage, type AwsStep } from "./AwsSteps";
import { StepButton } from "./turn";
import { TW } from "./tool-words";
import { AWS_PAGES, useAwsWay, type StepPage, type Way } from "./way";
import { A } from "./words";

// Steps to do on AWS, inside the tools: drawn by the setup's own part (AwsSteps.tsx), with the account named on top. The console's own pages
// use `useSteps`; a tool sends `aws_steps` on a detail page (docs/console-plugins.md, "Steps on AWS").

/** Whose account a step is done in. sign-in: the one that has IAM Identity Center. */
export type Whose = "managed" | "main" | "sign-in";
/** The account numbers; null: not known. */
export interface Accounts { /** Of the tool the page is about, else the one Tidewater manages. */ managed: string | null; signIn: string | null }

/** Which accounts there are, by the server, for steps inside the tools; as typed in the setup they are in setup/accounts.ts. Only an admin is told the numbers; for anybody else, and when it can't be read, the page says it in words. undefined: still asked for. */
export function useAccounts(plugin = ""): Accounts | undefined {
  const me = useMe(), may = isTeam(me.data) && !me.data?.sample;
  const q = useQuery({ queryKey: ["aws-accounts"], enabled: may, retry: false, staleTime: 60_000,
    queryFn: () => getJson<{ managed?: string | null; tools?: Record<string, string>; sign_in?: string | null }>("/api/v1/setup/aws-accounts") });
  if (me.isPending || (may && q.isPending)) return undefined;
  const known = (n: string | null | undefined) => (isAccount(n) ? n : null);
  return { managed: known(q.data?.tools?.[plugin]) ?? known(q.data?.managed), signIn: known(q.data?.sign_in) };
}

/** The account to be in, on top of the steps, with a line that helps to find it. The same box as AwsAccount (AwsSteps.tsx), with this part's own agreed
 *  sentences for each of three accounts. */
export function WhichAccount({ whose, at, label, line }: { whose: Whose; at: Accounts; label?: string; line?: ReactNode }) {
  const { managed, signIn } = at, n = whose === "managed" ? managed : signIn;
  const words = whose === "managed" ? TW.managed.none : whose === "main" ? A.account.main : TW.signIn.none;
  const usual = whose === "managed" ? (n ? A.account.shows : A.account.anyShows)
    : whose === "sign-in" ? (n ? TW.signIn.known : TW.signIn.usually)
    : !n ? TW.main.none : <>{TW.main.known}{managed && managed !== n && <> {TW.main.not[0]}<AccountNumber number={managed} />{TW.main.not[1]}</>}</>;
  return <AccountBox className="mb-2.5" label={label ?? (whose === "main" && n ? TW.main.use : TW.managed.use)} number={n} words={words}>{line ?? usual}</AccountBox>;
}

/** One button to a page of AWS. direct: the page itself, for whoever can't come through the sign-in page (the root user). */
export function Go({ page = "tool", to, account, words, direct, instead }: { page?: StepPage; to?: string; account: string | null; words: string; direct?: boolean; /** Folded, another way for the step's own button. */ instead?: boolean }) {
  const plain = page === "tool" ? to ?? "" : AWS_PAGES[page];
  const way = useAwsWay(direct ? null : { page, to, account, plain });
  return <OpenPage href={(direct ? plain : way?.open) ?? ""} words={words} instead={instead} />;
}

/** Where only the sign-in page is known, the account is chosen there first: one step more, before the one with the button. */
const portalStep = (way: Way | undefined, whose: Whose): AwsStep[] => way?.kind !== "portal" ? []
  : [{ title: whose === "main" ? A.main.portal : A.portal.title, line: TW.portal, does: <OpenPage href={way.portal} words={A.portal.open} /> }];

/** What to do when AWS says "Access denied" on a billing page. */
const Denied = () => (
  <div className="flex flex-col gap-2">
    <p className="font-semibold">{TW.denied.first}</p><p className="text-caption text-muted">{TW.denied.why}</p>
    <AwsStepsPlain steps={TW.denied.steps.map(([title, line], n) => ({ title, line, does: n === 0 && <Go to="https://console.aws.amazon.com/billing/home#/account" account={null} words={TW.denied.open} direct /> }))} />
    <p className="font-semibold">{TW.denied.other}</p><p className="text-caption text-muted">{TW.denied.otherLine}</p>
  </div>
);
/** Steps inside a fold, without a card or a blue button of their own. */
const AwsStepsPlain = ({ steps }: { steps: AwsStep[] }) => <PlainSteps low steps={steps} />;

/** The first step of a page of the console's own: into the right account, on AWS's page. */
export function useOpen({ whose, at, page, words }: { whose: Whose; at: Accounts | undefined; page: StepPage; words: string }): AwsStep[] {
  const account = (whose === "managed" ? at?.managed : at?.signIn) ?? null;
  const way = useAwsWay(at ? { page, account, plain: page === "tool" ? "" : AWS_PAGES[page] } : null);
  return [...portalStep(way, whose), { title: words, line: whose === "main" ? (way?.kind === "both" ? TW.role.asks : TW.role.other) : undefined, does: <Go page={page} account={account} words={words} />,
    fold: whose === "main" ? [TW.denied.title, <Denied key="d" />] : way?.kind === "both" && account
      ? [A.notShown.title, <div key="n"><p className="mb-2.5">{A.notShown.text[0]}<AccountNumber number={account} />{A.notShown.text[1]}</p><Go page={page} account={account} words={words} direct instead /></div>] : undefined }];
}

/** The card: the account, the steps and how to undo it. */
export const StepsCard = ({ whose, at, label, line, steps, undo, more }: { whose: Whose; at: Accounts; label?: string; line?: ReactNode; steps: readonly AwsStep[]; undo?: ReactNode; more?: ReactNode }) => (
  <AwsSteps account={<WhichAccount whose={whose} at={at} label={label} line={line} />} steps={steps} undo={undo}
    more={more && <div className="mt-3 flex flex-col gap-2.5">{more}</div>} />
);

/** What a tool sent. `plugin` and `source`: whose page it is, for "Come back here". On the first page of the main account the console knows more than
 *  the tool: whether AWS asks for a role, and "Access denied?" with its button, in place of the tool's own words for both.
 *  denied: what stands under "Access denied?" instead; last: a button of the console's own in the last step. */
export function ToolSteps({ doc, plugin, source, denied, last }: { doc: AwsStepsDoc; plugin: string; source?: string; denied?: ReactNode; last?: ReactNode }) {
  const at = useAccounts(plugin), whose = doc.account;
  const mine = at && (whose === "managed" ? { ...at, managed: at.managed ?? (isAccount(doc.number) ? doc.number : null) } : at);
  const account = (whose === "managed" ? mine?.managed : mine?.signIn) ?? null;
  const urls = doc.steps.map((s) => (s.button ? awsConsoleUrl(s.button.url) : null)), first = doc.steps.findIndex((s, n) => urls[n] && !s.button!.direct);
  const way = useAwsWay(mine && first >= 0 ? { page: "tool", to: urls[first]!, account, plain: urls[first]! } : null);
  if (!mine) return <Loading what="the steps" />;
  const main = (n: number) => whose === "main" && n === first;
  const role = (s: AwsToolStep) => (!s.line || s.line === TW.role.other ? (way?.kind === "both" ? TW.role.asks : TW.role.other) : <Coded text={s.line} />);
  const foldOf = (s: AwsToolStep, n: number): AwsStep["fold"] => {
    const told = s.fold?.title === TW.denied.title, ours = told && denied ? denied : main(n) && (told || !s.fold) ? <Denied /> : null;
    return ours ? [TW.denied.title, <div key="d">{ours}</div>] : s.fold && [s.fold.title, <Coded key="f" text={s.fold.text} />];
  };
  const one = (s: AwsToolStep, n: number): AwsStep => ({
    title: <Coded text={s.title} title />, why: s.why && <Coded text={s.why} />, line: main(n) ? role(s) : s.line && <Coded text={s.line} />, after: s.after && <Coded text={s.after} />,
    does: (s.copy || s.button || s.check || (last && n === doc.steps.length - 1)) && <div className="flex flex-col items-start gap-2.5">
      {s.copy?.map((c, i) => <div key={i} className="w-full"><CopyBox text={c.text} label={c.label} /></div>)}
      {s.button && (urls[n] ? <Go to={urls[n]!} account={account} words={s.button.label} direct={s.button.direct} /> : <p className="text-muted">{s.button.label}</p>)}
      {s.check && <Check check={s.check} plugin={plugin} source={source} />}
      {n === doc.steps.length - 1 && last}</div>,
    fold: foldOf(s, n),
  });
  return (
    <section className="flex flex-col gap-4" data-testid="aws-steps">
      {(doc.line || doc.prompt) && <div className="flex items-start justify-between gap-3"><p className="min-w-0 text-muted">{doc.line && <Coded text={doc.line} />}</p>{doc.prompt && <AskStar task={doc.task || "Steps on AWS"} prompt={doc.prompt} />}</div>}
      <StepsCard whose={whose} at={mine} line={doc.account_line} undo={doc.undo && <Coded text={doc.undo} />}
        steps={doc.steps.flatMap((s, n) => [...(n === first ? portalStep(way, whose) : []), one(s, n)])} />
    </section>
  );
}

/** "Come back here": the tool looks again, and its answer takes the place of this page. */
function Check({ check, plugin, source }: { check: NonNullable<AwsToolStep["check"]>; plugin: string; source?: string }) {
  const qc = useQueryClient(), url = pageApi(plugin, check.open || source || "");
  const look = useMutation({ mutationFn: () => getPage(url!), onSuccess: (d: PageDoc) => { qc.setQueryData(["plugins", plugin, "page", source], d); } });
  return (
    <>
      <StepButton disabled={!url || look.isPending} aria-busy={look.isPending || undefined} onClick={() => look.mutate()}>{check.label}</StepButton>
      <p role="status" className="text-caption text-muted empty:hidden">{!look.isPending && check.said}</p>
      {look.error && <Problem error={look.error} />}
    </>
  );
}
