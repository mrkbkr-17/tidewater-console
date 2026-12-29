import { createContext, useContext, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { REGIONS, regionName } from "@/pages/first-run/connect-words";
import { useAccounts } from "@/pages/setup/accounts";
import { InstallPlace } from "@/pages/setup/install/InstallCard";
import { Fold, StepCards, UseAccount, type SetupStep } from "@/pages/setup/look";
import { Title } from "@/pages/setup/tools/parts";
import { Said } from "@/pages/sign-in/parts";
import { AwsAccount, AwsButton, OpenPage } from "./AwsSteps";
import type { AwsPage, Way } from "./way";
import { A } from "./words";

// "Let Tidewater manage <tool>": the page of steps on AWS that every tool has, with the tool's own setup file and stack, and the pages beside it. One action a line; the button stands in the line it belongs to.

/** The words of these pages. Some say what words.ts says for the short cards in other words: both were agreed as they are, so neither takes the other's. */
export const M = {
  title: (name: string) => `Let Tidewater manage ${name}`, place: (n: number, of: number) => `Tool ${n} of ${of}`,
  lead: ["You do it by building the stack ", " on AWS. "], first: "A stack is AWS’s name for a set of things made from one file. ", same: (before: string, name: string) => `The same steps as for ${before}, with ${name}’s own setup file. `, submit: "Nothing is created until you choose the Submit button.",
  what: "What to do on AWS",
  account: { given: "It’s the number you gave. AWS shows it at the top right.", known: "The same account as your other tools. AWS shows the number at the top right.", none: "AWS shows its number at the top right.", shows: "AWS shows the number at the top right." },
  open: { title: "Open AWS in account ", any: "Open AWS in the account you want Tidewater to manage", stacks: "Open the list of stacks in AWS",
    portal: "It opens your AWS sign-in page with this account chosen.", role: "If AWS asks for a role, choose an administrator role.", sign: "If AWS asks you to sign in, sign in to ", that: "that account", acc: "account ",
    see: "AWS’s page “Create stack”, with ", number: "the account number ", and: " and ", region: (r: string) => `the region ${r}`, top: " at the top right.",
    another: ["Does AWS show another account?", "Sign out of AWS, then use this button again."], access: ["Does AWS say you have no access to this account?", "Then your AWS sign-in page can’t open it. Sign in to account ", " the way you normally do, then use this button."] },
  upload: { title: "Upload the setup file", saved: (file: string) => `It’s saved as ${file}.`, lines: (file: string) => ["On AWS’s page “Create stack”, choose “Upload a template file”.", `Choose the “Choose file” button, and pick ${file} from your Downloads folder.`, "Choose the Next button."],
    refuses: ["AWS says “This is another AWS account”?", "Then AWS is signed in to a different account, and it has made nothing there."],
    other: ["Is AWS signed in to another account?", (name: string, stack: string) => `Then Tidewater doesn’t connect ${name}. If you already chose Submit there, delete the stack ${stack} in that account.`],
    then: [" Sign out of AWS, sign in to account ", ", and use the button in step 1 again."], wrong: ["Is ", " the wrong number?"], change: "Change the account number", see: "AWS’s page “Specify stack details”." },
  name: { title: "Check the stack name", lines: (stack: string) => [`Look at the box “Stack name”. It must say ${stack}. If the box is empty, paste the name.`, "Leave everything else as it is.", "Choose the Next button."] },
  tick: { title: "Tick the box that starts “I acknowledge”", line: "You’re on AWS’s page “Configure stack options”.", lines: ["Scroll to the bottom of the page.", "Tick the box that starts “I acknowledge”.", "Choose the Next button."] },
  done: { title: "Choose the Submit button", line: "You’re on AWS’s page “Review and create”. The Submit button is at the bottom. Nothing is created before you choose it." },
  wait: { title: "Wait, then use AWS’s link back", line: "AWS opens the page of your stack.", lines: (row: string) => ["Wait about 2 minutes, until AWS says CREATE_COMPLETE.", "Open the tab Outputs.", `Open the link in the row ${row}.`], see: "This window shows the next step by itself.",
    closed: ["Closed that page?", (region: string, stack: string) => `Open CloudFormation in AWS, choose the region ${region} at the top right, then the stack ${stack}, then the tab Outputs.`] },
  /** A tool whose stack has no link back. */ here: { title: "Wait, then come back here", lines: ["Wait about 2 minutes, until AWS says CREATE_COMPLETE.", "Come back here and go on."] },
  undo: (stack: string, others: boolean, more = "") => `To undo it, delete the stack named ${stack} in AWS.${more}${others ? " Your other tools keep working." : ""} What you already have in AWS stays.`,
  links: { fresh: "I need a new AWS account", paste: "The link on AWS didn’t bring me back" },
  look: { choose: "Choose the stack ", complete: "CREATE_COMPLETE beside its name.", list: (region: string) => `Not in the list? At the top right, choose the region ${region}.`, again: "Come back here and choose “Test again”" },
  failed: { title: "This computer couldn’t sign in", lead: "AWS answered, but it didn’t accept this computer. Nothing was changed, and nothing is broken. Usually the stack was made for a different computer, or it was deleted." },
  paste: { title: "Paste the value from AWS", lead: "You need this page only when the link on AWS didn’t bring you back. Normally that link hands Tidewater one value from the stack, which tells it the role it may use. Here you copy that value yourself.",
    outputs: "Open the stack’s outputs", open: "Open the tab Outputs.", copy: (row: string) => `Copy the value in the row ${row}`, secret: "It isn’t a password.", here: "Back here, paste it",
    from: ["Tidewater checks that it comes from account ", "."], both: "Tidewater checks that the two belong together.", test: "Test the connection" },
  track: { label: "Your tools", on: "On", now: "Now", next: "Next", later: "Later" }, on: (name: string) => `${name} is on`, then: (name: string) => `Next: ${name}.`,
} as const;

/** What the first setup knows around a tool's page: the chosen tools, which one this is, and which was just turned on. */
export interface Around { /** In their order. */ tools: { id: string; name: string; on: boolean }[]; id: string; /** The tool that was just turned on, and what it found. */ just?: { name: string; found?: ReactNode; more?: ReactNode }; /** The first setup, not a tool that is added later. */ first: boolean }
/** What the pages know of the other tools; null outside the setup. */
const Manage = createContext<Around | null>(null);
/** Put around a tool's page by the setup. */
export const ManageProvider = Manage.Provider;
/** null: the page stands alone. */
export const useAround = () => useContext(Manage);

/** The page's title, which tool it is, the tool before it, all of them in a row, and how far their installation is. */
export function ManageHead({ name, stack }: { name: string; stack: string }) {
  const a = useAround(), all = a?.tools ?? [], at = all.findIndex((t) => t.id === a?.id), before = all.find((t) => t.on && t.id !== a?.id), many = !!a?.first && all.length > 1 && at >= 0;
  const next = all.find((t) => !t.on && t.id !== a?.id);
  return (
    <>
      <div>{many && <p className="mb-1 text-[13px] font-medium text-muted">{M.place(at + 1, all.length)}</p>}
        <Title title={M.title(name)} lead={<>{M.lead[0]}<b>{stack}</b>{M.lead[1]}{!a?.first ? "" : before ? M.same(before.name, name) : M.first}{M.submit}</>} /></div>
      {a?.just && <Said tone="ok" title={M.on(a.just.name)}>{a.just.found} {M.then(name)}{a.just.more}</Said>}
      {many && <ul aria-label={M.track.label} className="flex flex-wrap gap-x-5 gap-y-2">{all.map((t) => { const s = t.on ? "on" : t.id === a!.id ? "now" : t === next ? "next" : "later"; return (
        <li key={t.id} aria-current={s === "now" ? "step" : undefined} className="flex items-center gap-2"><span className={s === "now" ? "font-semibold" : ""}>{t.name}</span><StatusPill tone={s === "on" ? "ok" : s === "now" ? "info" : "muted"}>{M.track[s]}</StatusPill></li>); })}</ul>}
      <InstallPlace />
    </>
  );
}

/** An account's number in a sentence. */
const Num = ({ n }: { n: string }) => <AccountNumber number={n} />;
const short = (region: string) => /\((.+)\)/.exec(REGIONS[region] ?? "")?.[1] ?? REGIONS[region] ?? region;

/** Into the account, on AWS's page. Where only the sign-in page is known, the account is chosen there first. */
export function openIn(way: Way | undefined, { page, account, region, busy, before }: { page: AwsPage; account: string | null; region: string; busy?: boolean; before?: () => Promise<string> }): SetupStep[] {
  const O = M.open, button = <AwsButton way={way} page={page} busy={busy} before={before} />, by = way?.kind === "both" && !!account, list = page === "stacks";
  const step: SetupStep = { title: list ? O.stacks : account ? <>{O.title}<Num n={account} /></> : O.any,
    lines: [by ? <>{button} {O.portal}</> : button, by ? O.role : <>{O.sign}{account ? <>{O.acc}<Num n={account} /></> : O.that}.</>],
    see: <>{list ? (account ? "The account number " : "The region " + short(region)) : O.see}{account ? <>{!list && O.number}<Num n={account} />{O.and}{O.region(short(region))}</> : !list && O.region(short(region))}{O.top}</>,
    different: [by ? [O.access[0], <><span>{O.access[1]}<Num n={account!} />{O.access[2]}</span><AwsButton way={way} page={page} busy={busy} before={before} direct instead /></>] : O.another] };
  return way?.kind === "portal" ? [{ title: account ? A.portal.known : A.portal.title, line: A.portal.line, does: <OpenPage href={way.portal} words={A.portal.open} /> }, { ...step, lines: [button] }] : [step];
}

/** From AWS's page "Create stack" to the link back. */
export function buildSteps({ name, region, stack, file, download, account, refuses, row = "FinishInTidewater", change }: { name: string; region: string; stack: string; /** Its name in the Downloads folder. */ file: string; download: ReactNode; account: string | null; /** AWS itself refuses this very file in another account. */ refuses?: boolean; /** "": there is no link back. */ row?: string; /** The wrong number can still be changed. */ change?: boolean }): SetupStep[] {
  const U = M.upload, W = M.wait, closed = <Fold title={W.closed[0]}>{W.closed[1](regionName(region), stack)}</Fold>;
  return [
    { title: U.title, why: A.why.upload, lines: [<>{download} {U.saved(file)}</>, ...U.lines(file)], see: U.see, more: account ? <Fold title={refuses ? U.refuses[0] : U.other[0]}><span>{refuses ? U.refuses[1] : U.other[1](name, stack)}{U.then[0]}<Num n={account} />{U.then[1]}</span>
      {change && <span className="flex flex-wrap items-center gap-2"><span>{U.wrong[0]}<Num n={account} />{U.wrong[1]}</span><Button asChild><Link to="/first-run#account" state={{ moved: true, change: true }}>{U.change}</Link></Button></span>}</Fold> : undefined },
    { title: M.name.title, why: A.why.name, lines: M.name.lines(stack), copy: stack },
    { ...M.tick, why: A.why.tick }, { ...M.done, why: A.why.submit },
    row ? { title: W.title, why: A.why.end, line: W.line, lines: W.lines(row), more: closed, see: W.see } : { ...M.here, line: W.line, more: closed },
  ];
}
/** The stack in AWS's list: is it well? The page has the button "Test again". */
export const lookIn = (stack: string, region: string): SetupStep[] => [{ title: <>{M.look.choose}{stack}</>, see: M.look.complete, after: M.look.list(regionName(region)) }, { title: M.look.again, where: "here" }];
/** The value of its outputs, and the box for it. */
export const valueIn = (stack: string, region: string, row: string, box: ReactNode): SetupStep[] => [{ title: M.paste.outputs, lines: [<>{M.look.choose}<b className="font-semibold">{stack}</b>.</>, M.paste.open], after: M.look.list(regionName(region)) },
  { title: M.paste.copy(row), line: M.paste.secret }, { title: M.paste.here, where: "here", does: box }];

/** The account, the steps and how to undo it, in one card. */
export function ManageCard({ account, name, known, shows, steps, undo }: { account: string | null; /** Of the account made for Tidewater. */ name?: string; /** Another tool is on there. */ known?: boolean; /** The page is about a stack that is there. */ shows?: boolean; steps: readonly SetupStep[]; undo?: ReactNode }) {
  const mine = useAccounts().tidewater, line = shows && account ? M.account.shows : known ? M.account.known : account ? M.account.given : M.account.none;
  return (
    <Card className="flex flex-col gap-3.5">
      <h2 className="text-[17px] font-semibold">{M.what}</h2>
      {account === mine ? <UseAccount where="tidewater">{line}</UseAccount> : <AwsAccount number={account} name={name} line={line} />}
      <StepCards steps={steps} where="tidewater" />
      {undo && <p className="text-[13px] text-muted">{undo}</p>}
    </Card>
  );
}
/** The soft buttons under a page, for other cases. */
export const Others = ({ children }: { children: ReactNode }) => <ButtonRow className="max-md:[&>*]:min-h-[44px]">{children}</ButtonRow>;
