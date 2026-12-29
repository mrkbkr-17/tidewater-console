import { useState, type FormEvent, type ReactNode } from "react";
import { Field } from "@/components/blocks/form-kit";
import { Problem } from "@/components/blocks/page-head";
import { AccountBox, AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { postJson } from "@/lib/api";
import { AccountInput, twelve } from "@/pages/setup/account-input";
import { AWS_ON } from "@/pages/setup/AwsOnBox";
import { B } from "@/pages/setup/budget/words";
import { HelpPair } from "@/pages/setup/HelpPair";
import { stackHelp } from "@/pages/setup/help-texts";
import { Acts, Labelled, Said } from "@/pages/sign-in/parts";
import { Steps } from "@/pages/sign-in/setup-parts";
import { SIGN_UP, W as S } from "@/pages/sign-in/setup-words";
import { isAccount, keepPlace, placeNow, usePress } from "@/pages/sign-in/state";
import type { Check } from "@/pages/first-run/connect-api";
import { Rows } from "@/pages/first-run/connect-parts";
import { C, OWN, STACK } from "@/pages/first-run/connect-words";
import { W } from "@/pages/first-run/words";
import { OptionCards } from "@/pages/setup/look";
import { ShortFrame } from "./pages";
import { AwsButton, AwsList, AwsSteps, OpenPage, openSteps, type AwsStep } from "@/pages/setup/aws/AwsSteps";
import { NextButton } from "@/pages/setup/aws/turn";
import { stackIn, useAwsWay } from "@/pages/setup/aws/way";
import { AtTitle, Folded, Title, useAccountChanged, useKeepAccount } from "./parts";
import { SETUP_TOOLS, type LeftStack, type OtherAccount } from "./state";
import { T } from "./words";

// The pages about which AWS account it is: the question, "This is a different AWS account" and "Amazon S3 is on".
// The server compares (tidewater_console/tool_steps/connect_step.py); these only draw, and never have the account of a pasted value that
// did not match.

export { twelve };

/** A box for an account number on a tool's own pages. Its help is a line under the box that stays when something is wrong; in the first setup's
 *  NumberField (setup/account-parts.tsx) what is wrong takes its place. */
export const NumberField = ({ id, value, set, error, help = S.account.help, label = T.number.label, placeholder }: { label?: string; placeholder?: string; id: string; value: string; set: (v: string) => void; error?: string; help?: string }) => (
  <div><Field label={label} id={id} error={error}>
    <AccountInput id={id} value={value} set={set} wrong={!!error} described={error ? `${id}-err ${id}-more` : `${id}-more`} placeholder={placeholder} />
  </Field><p id={`${id}-more`} className="mt-2 text-caption text-muted">{help}</p></div>
);

/** AWS's link brought the value and no number was entered: the one question. Only this yes lets the server test. */
export function YesPage({ account, main, problem, busy, yes, no }: { account: string; /** Whether to say the line about a company's main account. */ main: boolean;
  problem: unknown; busy: boolean; yes: () => void; no: () => void }) {
  const Y = T.yes;
  return (
    <>
      <Title title={Y.title} />
      <Card><AccountBox label={Y.account} number={account} /><p className="mt-2.5">{Y.check}</p>
        {main && <p className="mt-2 text-muted">{Y.main}</p>}</Card>
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={busy} onClick={yes}>{Y.yes}</Button><Button disabled={busy} onClick={no}>{Y.no}</Button></Acts>
    </>
  );
}

/** After its "No": what happens next. Nothing has changed yet, so the account can still be used after all. */
export function NotThisPage({ name, account, left, s3, problem, busy, next, after }: { name: string; account: string; /** The stack that is there now. */ left?: LeftStack; /** It is Amazon S3's. */ s3?: boolean; problem: unknown; busy: boolean; next: () => void; after: () => void }) {
  const N = T.notThis;
  return (
    <>
      <Title title={N.title} />
      <Said tone="warn" title={N.off(name)}>{N.used}<AccountNumber number={account} size="box" /></Said>
      <Labelled label="What happens next"><Steps rows={N.steps} /></Labelled>
      {left && <RemoveStack left={left} name={s3 ? undefined : name} />}
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={busy} onClick={next}>{N.next}</Button><Button disabled={busy} onClick={after}>{N.after}</Button></Acts>
    </>
  );
}

/** An AWS access key pasted by mistake, seen by how it begins. */
export const badKey = (v: string) => /^(AKIA|ASIA)/.test(v);
/** What is wrong with a value from AWS, in words, or "". Amazon S3's page asks before it sends anything, so a key stays in the browser there;
 *  another tool's page leaves the check to the console's server, which keeps none (tool_steps/tool_page.py). */
export const badValue = (v: string) => !v ? C.paste.empty : badKey(v) ? C.paste.key : !/^tidewater-connect:/.test(v) ? C.paste.wrong : "";

/** What to do in AWS's list of stacks to delete one. Amazon S3's leaves an encryption key behind; the others' leave nothing. */
function deleteSteps(stack: string, region?: string): AwsStep[] {
  const R = T.remove, H = T.notHere, name = <span className="font-mono">{stack}</span>;
  return region ? [{ title: <>{R.pick[0]}{name}</>, line: R.pick[1] }, { title: R.del[0], line: <>{R.del[1]}{name}{R.del[2]}</> }, { title: R.key[0], line: R.key[1](region) }]
    : [{ title: <>{H.pick[0]}{name}{H.pick[1]}</>, line: H.today }];
}

/** How to remove the stack nobody wants, folded. Tidewater removes nothing itself. */
export function RemoveStack({ left, last, name: tool }: { left: LeftStack; /** On the last page, with S3 on. */ last?: boolean; /** Another tool than Amazon S3. */ name?: string }) {
  const R = T.remove, help = stackHelp(left.stack)?.other;
  const account = left.account ?? null, way = useAwsWay({ page: "stacks", region: left.region, stack: left.stack, account, plain: left.link });
  const steps: AwsStep[] = [...openSteps(way, { page: "stacks", account }), ...deleteSteps(left.stack, tool ? undefined : left.region)];
  return (
    <Folded title={left.account ? <>{R.title}<AccountNumber number={left.account} plain /></> : R.titleOther}>
      <Card><div className="flex items-start justify-between gap-3"><p>{last ? R.unused : R.when(tool ?? T.s3)}</p>{help && <HelpPair page={help} />}</div>
        <AwsList steps={steps} /><p className="mt-3 text-caption text-muted">{R.file}</p></Card>
    </Folded>
  );
}

/** Labels with an account number under each. */
const Two = ({ rows }: { rows: readonly (readonly [string, ReactNode])[] }) => <dl className="flex flex-col gap-2">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>;
/** An account number in its box, or that it is not shown. */
const Box = ({ number }: { number?: string | null }) => (number ? <AccountNumber number={number} size="box" /> : <b className="font-semibold">{T.other.hidden}</b>);

/** A later tool, made in another account than the one Tidewater manages. The server connected nothing and kept nothing of it; here is the way back to
 *  the steps, which have a new setup file, and how to delete that stack. Never for the account of the AWS sign-in. */
function NotHerePage({ name, s3, other, stack, busy: held, again }: { name: string; s3: boolean; other: OtherAccount; stack: string; busy: boolean; again: () => Promise<void> }) {
  const N = T.notHere, { busy: pressed, problem, press } = usePress(), busy = held || pressed;
  const there = stackIn(other.link), account = other.connected ?? null, its = other.stack ?? stack;
  const way = useAwsWay(there ? { page: "stacks", ...there, account, plain: other.link } : null);
  // A pasted value's account is never said, so the page can't lead into it.
  const open: AwsStep[] = account ? openSteps(way, { page: "stacks", account }) : [{ title: N.open, does: there && <AwsButton way={way} page="stacks" direct /> }];
  return (
    <>
      <Title title={T.other.title} lead={N.lead(name)} />
      <Said tone="warn" alert title=""><Two rows={[...(other.entered ? [[N.yours, <Box key="a" number={other.entered} />] as const] : []), [T.other.used(name), <Box key="b" number={account} />]]} /></Said>
      <p>{N.one(name)}</p>
      <Folded title={account ? <>{T.remove.title}<AccountNumber number={account} plain /></> : T.remove.titleOther}><Card><AwsList steps={[...open, ...deleteSteps(its, s3 ? there?.region : undefined)]} /></Card></Folded>
      {problem != null && <Problem error={problem} />}
      <Acts><NextButton disabled={busy} onClick={() => void press(again)}>{T.other.right}</NextButton></Acts>
    </>
  );
}

/** Another account than the one wanted. Nothing is connected, and nothing here connects or deletes. */
export function OtherAccountPage(p: OtherProps) {
  const s3 = !p.stack;
  return p.other.fixed ? <NotHerePage name={p.name ?? T.tools[s3 ? "s3" : p.tool]?.[0] ?? p.tool} s3={s3} other={p.other} stack={p.stack ?? STACK} busy={!!p.busy} again={() => p.again()} /> : <Differs {...p} />;
}
/** What the pages about another account need to know, and where their buttons lead. */
interface OtherProps { tool: string; /** The tool's own name, where this console has none for it. */ name?: string; other: OtherAccount; left?: LeftStack; /** Another tool than Amazon S3: its stack's usual name. That tool's file does not have the number in it, and its key is not S3's. */ stack?: string;
  /** The number entered in the first setup; else `other.entered` was typed beside a value. */ kept?: string | null; busy?: boolean;
  /** Back to "Confirm on AWS", with a new setup file when the number was changed. They throw what went wrong. */ again: (corrected?: string) => Promise<void>;
  /** On to the region, where the new setup file is. */ choose?: () => Promise<void>; /** To the paste box, where the number was typed. */ paste?: () => Promise<void> }

/** The first tool answered from another account than the number entered: the person says which of the two is right. */
function Differs({ tool, name: its0, other, left, stack, kept = null, busy: held = false, again, choose, paste }: OtherProps) {
  const O = T.other, { entered, connected } = other, there = stackIn(other.link);
  const changed = useAccountChanged(), keep = useKeepAccount();
  const { busy: pressed, problem, setProblem, press } = usePress();
  const busy = held || pressed;
  const name = its0 ?? T.tools[stack ? tool : "s3"]?.[0] ?? tool;
  const [fixing, setFixing] = useState(false), [which, setWhich] = useState<"" | "mine" | "theirs">("");
  const [typed, setTyped] = useState("");
  const [bad, setBad] = useState("");
  /** The server takes only the account it refused last, and connects nothing: the stack's own link in AWS then does. */
  const use = async () => { await postJson(`${SETUP_TOOLS}/${encodeURIComponent(tool)}/use-account`, { account: connected }); if (placeNow().apart) keepPlace({ apart: null }); changed(connected!); await again(); };
  const correct = (e: FormEvent) => {
    e.preventDefault();
    const n = twelve(typed);
    setBad(n ? "" : T.number.wrong);
    if (n) void press(async () => { await keep(n); await again(n); });
  };
  const its = other.stack ?? stack ?? STACK, gone: LeftStack | undefined = left ?? (connected && there ? { account: connected, region: there.region, stack: its, link: other.link } : undefined);
  return (
    <>
      <Title title={O.title} lead={O.lead(name)} />
      <Said tone="warn" alert title=""><Two rows={[...(entered ? [[O.gave, <Box key="a" number={entered} />] as const] : []), [O.used(name), <Box key="b" number={connected} />]]} /></Said>
      {entered && <p className="text-muted">{O.old}</p>}
      {entered && connected && <Labelled label={O.which}><OptionCards name="which-account" label={O.which} picked={which ? [which] : []} onPick={setWhich} busy={busy}
        options={[{ value: "mine", title: <><AccountNumber number={entered} plain />{O.mine[1]}</>, text: O.mineText }, { value: "theirs", title: <><AccountNumber number={connected} plain />{O.theirs[1]}</>, text: O.theirsText }]} /></Labelled>}
      {fixing && <form className="flex flex-col gap-4" noValidate onSubmit={correct}>
        <Card><NumberField label={T.number.plain} id="tw-corrected" value={typed} set={(v) => { setTyped(v); setBad(""); setProblem(null); }} error={bad || undefined} /></Card>
        <Acts><Button type="submit" variant="primary" disabled={busy}>{T.region.next}</Button></Acts></form>}
      {problem != null && <Problem error={problem} />}
      <Acts>{entered && connected ? <Button variant="primary" disabled={busy || !which} onClick={() => void press(which === "theirs" ? use : () => again())}>{which === "theirs" ? O.change : which ? O.right : O.next}</Button>
        : <Button variant={fixing ? "default" : "primary"} disabled={busy} onClick={() => void press(entered || !choose ? () => again() : choose)}>{entered ? O.right : O.choose}</Button>}
        {entered && !connected && !fixing && paste && <Button disabled={busy} onClick={() => { if (kept) setFixing(true); else void press(paste); }}>{O.mistyped}</Button>}</Acts>
      {gone ? <RemoveStack left={gone} name={stack ? name : undefined} /> : connected && <Folded title={<>{T.remove.title}<AccountNumber number={connected} plain /></>}><Card><AwsList steps={[{ title: T.notHere.open }, ...deleteSteps(its)]} /></Card></Folded>}
    </>
  );
}

/** In place of the steps on AWS, for whoever has no account yet: AWS's own sign-up, then back to the steps. AWS sign-in's page about the same (sign-in/Setup.tsx)
 *  has its own frame, help and way on; the address is one. */
export function NewAccount({ back }: { back: () => void }) {
  const N = T.newAccount;
  return (
    <>
      <Title title={N.title} lead={N.lead} />
      <AwsSteps steps={[{ title: N.steps[0], does: <OpenPage href={SIGN_UP} words={N.open} /> }, { title: N.steps[1], line: N.plan }, { title: N.steps[2] }]} />
      <Acts><NextButton onClick={back}>{T.notThis.next}</NextButton></Acts>
    </>
  );
}

/** The test's results as rows. */
export const testRows = (checks: Check[]) => C.done.checks.map(([title, text], n) => {
  const c = checks[n];   // one that could not be tried yet is not drawn as passed
  return c?.ok === true ? { ok: true, title, text: c.words ?? text } : { ok: null, title: OWN.notTried[n] ?? title, text: c?.words };
});

/** What "Amazon S3 is on" says: the account, how many buckets the test saw, its results, and a stack left in another account. */
export interface Told { account?: string; found?: string; checks?: Check[]; left?: LeftStack }

/** After the step is done, once: the way on is the next step, the monthly budget or the end, as the server says. next: null while that is read,
 *  so the button never changes under a press. */
export function ToolOnPage({ told, next, aws, onward }: { told: Told; next: "more" | "end" | null; /** AWS sign-in is on: without it the line about it would not be true. */ aws: boolean;
  onward: () => void }) {
  const O = T.on, inIt = isAccount(told.account);
  return (
    <ShortFrame><AtTitle>
      <Title title={O.title(T.s3)} />
      {(inIt || told.found) && <p role="status" className="rounded-tile bg-ok-soft px-4 py-3 text-ok">
        {inIt && <>{O.account[0]}<AccountNumber number={told.account!} size="box" /></>}{told.found && O.found(told.found)}</p>}
      {!!told.checks?.length && <Labelled label={O.showed}><Rows label={O.showed} rows={testRows(told.checks)} /></Labelled>}
      <p className="text-caption text-muted">{O.undo}</p>
      {next === "end" && <Said tone="ok" title={O.ready}>{aws && AWS_ON.line}</Said>}
      {next && <Acts><Button variant="primary" onClick={onward}>{next === "end" ? B.confirm.done : W.continue}</Button></Acts>}
      {told.left && <RemoveStack left={told.left} last />}
    </AtTitle></ShortFrame>
  );
}
