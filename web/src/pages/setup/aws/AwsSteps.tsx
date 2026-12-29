import { ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { useState, type ReactNode } from "react";
import { AccountNames } from "@/components/ui/account-names";
import { AccountBox, AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { AwsAddress, OutLink } from "@/components/ui/out-link";
import { leave } from "@/lib/aws-window";
import { REGIONS } from "@/pages/first-run/connect-words";
import { Folded } from "@/pages/setup/tools/parts";
import { Labelled } from "@/pages/sign-in/parts";
import { Steps } from "@/pages/sign-in/setup-parts";
import { W as S } from "@/pages/sign-in/setup-words";
import { useTurn } from "./turn";
import { useAwsWay, type AwsPage, type Place, type Way } from "./way";
import { A } from "./words";

// The one drawing of steps to do in AWS: the account first, then numbered steps, each with everything it needs inside it (the AWS button, the
// download, a name to copy, what is folded). Under the card a page has only Back, Next and links for other cases.
// Which button is blue is said in turn.tsx alone.

/** One step to do in AWS. */
export interface AwsStep { title: ReactNode; /** Why it is there, in one sentence (look.tsx, StepWhy). */ why?: ReactNode; line?: ReactNode; /** Its button. */ does?: ReactNode; copy?: string; /** Under the button or the name. */ after?: ReactNode; fold?: readonly [string, ReactNode] }

/** The card: the account, the steps, how to undo them. */
export function AwsSteps({ label = S.onAws, account, steps, undo, more }: { label?: string; /** The blue line. */ account?: ReactNode; steps: readonly AwsStep[]; undo?: ReactNode; /** Folded parts, at the end of the card. */ more?: ReactNode }) {
  return (
    <Labelled label={label}>{account}
      <AwsList steps={steps} />
      {undo && <p className="mt-3 text-caption text-muted"><AccountNames>{undo}</AccountNames></p>}{more}</Labelled>
  );
}

/** The steps alone, for a page that has a card around them already. */
export const AwsList = ({ steps }: { steps: readonly AwsStep[] }) => (
  <Steps rows={steps.map((s) => [s.title, <>{s.line}
    {s.does && <div className="mt-2.5">{s.does}</div>}</>, s.copy, <>{s.after && <p className="mt-2">{s.after}</p>}
    {s.fold && <div className="mt-2.5"><Folded title={s.fold[0]}>{s.fold[1]}</Folded></div>}</>, s.why] as const)} />
);

/** The account to be in, large. */
export const AwsAccount = ({ number, name, main, line }: { /** Said in place of where AWS shows the number. */ line?: string; number: string | null; /** Of the account made for Tidewater. */ name?: string; /** The person's main account. */ main?: boolean }) => (
  <AccountBox className="mb-2.5" label={A.account.use} number={main ? null : number} name={name} words={main ? A.account.main : name || A.account.any}>
    {line ?? (main ? A.account.admin : number ? A.account.shows : A.account.anyShows)}</AccountBox>
);

/** A step's button to AWS wraps when its words are wider than the step, as on a 320 px phone: the page never scrolls sideways. */
const FITS = "h-auto min-h-[34px] max-w-full whitespace-normal py-1.5";

/** A button that opens a page outside Tidewater, as part of a step. href "": not known yet. aside: not one of the steps, so never the blue one.
 *  instead: folded, another way for the step's own button. */
export function OpenPage({ href, words, aside, instead, className }: { href: string; words: string; aside?: boolean; instead?: boolean; className?: string }) {
  const t = useTurn({ what: href, instead }), text = <>{words}<ExternalLink aria-hidden /></>, look = { ...(aside ? {} : t.at), className: cn(FITS, className), variant: t.main ? "primary" : "default" } as const;
  return href ? <Button asChild {...look}><OutLink href={href} onClick={t.press} onAuxClick={t.press}>{text}</OutLink></Button> : <Button {...look} disabled>{text}</Button>;
}

/** A button that opens AWS. direct: AWS's page itself, for who signs in another way. before: what the server has to know first; it gives the
 *  address of AWS's page, or "" when nothing is to be opened. */
export function AwsButton({ way, page, words = A.button[page], direct, busy, before, aside, instead }: { way?: Way; page: AwsPage; words?: string; direct?: boolean; busy?: boolean; before?: () => Promise<string>; aside?: boolean; instead?: boolean }) {
  const [address, setAddress] = useState("");   // when the browser opened no window for it
  const to = (direct ? way?.page : way?.open) ?? "", t = useTurn({ what: page, instead });
  if (!before) return <OpenPage href={to} words={words} aside={aside} instead={instead} />;
  const press = async () => {
    const tab = leave.tab();   // while the press still counts as the person's own
    setAddress("");
    const plain = await before(), url = plain && (to || plain);
    if (!url) { tab?.shut(); return; }
    t.press();
    if (tab) tab.to(url); else setAddress(url);
  };
  return <><Button {...(aside ? {} : t.at)} className={FITS} variant={t.main ? "primary" : "default"} disabled={busy} onClick={() => void press()}>{words}<ExternalLink aria-hidden /></Button>{address && <AwsAddress url={address} />}</>;
}

/** Which page of AWS the first steps open, and for which account. */
export interface Opens { page: AwsPage; account: string | null; words?: string; /** The page is about the person's main account. */ mainAccount?: boolean; busy?: boolean; before?: () => Promise<string> }
/** The first step or two: into the account, and on to AWS's page. */
export function openSteps(way: Way | undefined, { account, mainAccount, ...o }: Opens): AwsStep[] {
  const n = account && <AccountNumber number={account} />, title = A.both.title[o.page], shows = A.shows[o.page], button = <AwsButton way={way} {...o} />;
  if (way?.kind === "portal") {
    return [{ title: n ? A.portal.known : mainAccount ? A.main.portal : A.portal.title, line: A.portal.line, does: <OpenPage href={way.portal} words={A.portal.open} /> },
      { title: o.page === "budgets" ? A.portal.budgets : A.portal.then, line: shows, does: button }];
  }
  if (!n) return [{ title: mainAccount ? A.main.none : A.none.title, line: A.none.signIn + shows, does: button, after: A.another }];
  if (way?.kind !== "both") return [{ title, line: A.signIn + shows, does: button, after: A.another }];
  return [{ title, line: A.both.role + shows, does: button,
    fold: [A.notShown.title, <><p className="mb-2.5">{A.notShown.text[0]}{n}{A.notShown.text[1]}</p><AwsButton way={way} {...o} direct instead /></>] }];
}

/** The only thing that saves a file: a button that says so. has: this very file was saved. */
export function Download({ words, again, has, busy, get }: { words: string; again: string; has: boolean; busy?: boolean; get: () => void }) {
  const t = useTurn({ done: has });
  return <><Button {...t.at} variant={t.main ? "primary" : "default"} disabled={busy} onClick={get}>{has ? again : words}</Button>
    <p role="status" className="mt-2 text-caption text-muted empty:hidden">{has && A.saved}</p></>;
}

const closed = (region: string, stack: string) => [A.closed[0], <p key="c">{A.closed[1](REGIONS[region] ?? region, stack)}</p>] as const;
/** From AWS's page "Create stack" to the link back. why: of the steps where it is true (words.ts, A.why); none without it. tick: the file makes a role, so AWS asks for it. row: the link's name, on a page that waits for it (useWaits); "": there is none. */
export const createSteps = ({ region, stack, file, tick = true, row = "FinishInTidewater", wait = "about 2 minutes", why = {} }: { why?: Partial<typeof A.why>; region: string; stack: string; file: ReactNode; tick?: boolean; row?: string; wait?: string }): AwsStep[] => {
  const options = tick ? A.tick : A.noTick;
  return [{ title: A.upload.title, why: why.upload, line: A.upload.line, does: file }, { title: A.name.title, why: why.name, line: A.name.line, copy: stack, after: A.name.rest },
    { title: options[0], why: why.tick, line: options[1] }, { title: A.submit[0], why: why.submit, line: A.submit[1] },
    row ? { title: A.end.title, why: why.end, line: A.end.line(row, wait), fold: closed(region, stack) } : { title: A.here[0], line: A.here[1], fold: closed(region, stack) }];
};
/** From the list of stacks: a new file for a stack that is there. */
export const updateSteps = ({ region, stack, file, row = "FinishInTidewater" }: { region: string; stack: string; file: ReactNode; row?: string }): AwsStep[] => [
  { title: <>{A.update.pick[0]}<span className="font-mono">{stack}</span>{A.update.pick[1]}</> }, { title: A.update.replace, line: A.update.replaceLine, does: file },
  { title: A.update.next[0], line: A.update.next[1] }, { title: A.update.end, line: A.update.endLine(row), fold: closed(region, stack) }];

/** A name from AWS, in the letters for code. */
const Name = ({ children }: { children: string }) => <span className="font-mono">{children}</span>;
/** From the list of stacks: delete this one. */
export const removeSteps = (stack: string): AwsStep[] => [{ title: <>{A.look.choose[0]}<Name>{stack}</Name>{A.look.choose[1]}</> }, { title: A.remove[0], line: A.remove[1] }];

/** One button to a stack that is there, for a page without steps. */
export function OpenStack({ place, words }: { place: Place; words: string }) {
  return <AwsButton way={useAwsWay(place)} page={place.page as AwsPage} words={words} aside />;
}
