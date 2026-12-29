import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { Field, inputClass, Wrong } from "@/components/blocks/form-kit";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { AccountNames } from "@/components/ui/account-names";
import { AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { FoldedText } from "@/components/ui/folded";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError, postFile, postJson } from "@/lib/api";
import { isLongId, useGroupNames } from "@/lib/group-names";
import { isTeam, useMe } from "@/lib/queries";
import { leave } from "@/lib/aws-window";
import { useWaits } from "@/lib/one-window";
import { cn } from "@/lib/utils";
import { Rich } from "@/pages/first-run/connect-parts";
import type { HelpPage } from "@/pages/setup/help-texts";
import { SetupFrame } from "@/pages/setup/SetupFrame";
import { AddressField, NumberField } from "@/pages/setup/account-parts";
import { ADDRESS, N, numberWrong } from "@/pages/setup/account-words";
import { useAccounts } from "@/pages/setup/accounts";
import { FactRows, Fold, numbered, OptionCards, StepCards, WhyBox, type SetupStep } from "@/pages/setup/look";
import { CHOICES_KEY } from "@/pages/setup/order/state";
import { OpenPage } from "@/pages/setup/aws/AwsSteps";
import { NextButton, StepButton, useTurn } from "@/pages/setup/aws/turn";
import { idcLine, idcStep, MainCard, OpenIdc, outAllStep, outStep, useIdc, type Idc } from "./idc";
import { I } from "./idc-words";
import { Acts, Labelled, Options, Said } from "./parts";
import { ASKED } from "./new-account";
import { Go, Pairs, SetupPage, Skip, Steps } from "./setup-parts";
import { SIGN_UP, W } from "./setup-words";
import { afterOn, FITS, forgetPlace, IC, inApp, inFours, inSetup, isPage, keepPlace, LAST, OWN_FILE, placeNow, saveConsoleFile, signInAddress, useIdentityCenter, usePortal, usePress, useSignInChoice, whoOf,
  type Fits, type IdentityCenter, type SignInChoice } from "./state";
import { fill, P } from "./words";

// AWS sign-in set up, one page at a time (docs/first-run.md). Each page has an address of
// its own, so the browser's Back works. Nothing changes for anyone before "Turn on AWS sign-in"; the server checks every step again.

const MAX_FILE = 256 * 1024;   // as the server's (firstrun/identity_center.py)
/** What each page of AWS sign-in gets. v: how far it is. fits: how the person signs in to AWS today. */
interface Here {
  v: IdentityCenter; choice: SignInChoice; fits: Fits | null; reread: () => Promise<unknown>; go: (to: string) => void;
  /** Set once AWS sign-in is switched on from here. */ switched: RefObject<boolean>;
}
/** Grey words beside a step. */
const Quiet = ({ children }: { children: ReactNode }) => <span className="text-muted"><AccountNames>{children}</AccountNames></span>;
/** A grey line of its own. */
const Small = ({ children }: { children: ReactNode }) => <p className="text-[13px] text-muted [overflow-wrap:anywhere]"><AccountNames>{children}</AccountNames></p>;
/** The two buttons at the end of a page: on, and back. */
const Onward = ({ next, to, back, go }: { next: string; to: string; back: string; go: Here["go"] }) =>
  <Acts><NextButton type="button" onClick={() => go(to)}>{next}</NextButton><Go to={back} go={go}>{P.common.back}</Go></Acts>;

// ---------------------------------------------------------------- your AWS

/** For who has no AWS account: a page beside the way. */
function NewAccount({ go }: Here) {
  const N = W.new, [sign, ...rest] = N.steps;
  return (
    <SetupPage title={N.title} lead={N.lead} help="new">
      <Labelled label={W.onAws}><StepCards where="aws" steps={[{ title: sign[0], does: <OpenPage href={SIGN_UP} words={N.open} /> }, ...rest.map(([title, line]) => ({ title, line }))]} /></Labelled>
      <Acts><NextButton onClick={() => go(ASKED)}>{N.next}</NextButton></Acts>
    </SetupPage>
  );
}

/** How the person signs in to AWS today, which decides the pages that follow. */
function How({ choice, fits: before, go }: Here) {
  const H = W.how, at = placeNow(), [fits, setFits] = useState<Fits | "">(before ?? (at.link ? "have" : ""));
  const next = () => { if (!fits) return; keepPlace({ fits }); go("/sign-in/main"); };
  return (
    <SetupPage at="how" title={H.title} lead={H.lead}>
      <OptionCards<Fits> name="si-fits" label={H.title} picked={fits ? [fits] : []} onPick={setFits} options={FITS.map((f) => ({ value: f, title: H.options[f][0], text: H.options[f][1] }))} />
      {at.link && fits === "have" && <Small>{H.from}</Small>}
      <Acts><Button variant="primary" disabled={!fits} onClick={next}>{fits ? H.next : H.nextOpen}</Button><Button onClick={() => go(inSetup(choice) ? ASKED : "/sign-in/choose")}>{P.common.back}</Button></Acts>
      <Skip choice={choice} />
    </SetupPage>
  );
}

/** The account that has IAM Identity Center: asked here, once, for every step of this part. */
function Main({ choice, fits, go }: Here) {
  const M = W.main, a = useAccounts(), at = placeNow(), way = fits ?? "have", asks = !inSetup(choice) && !at.link && !at.signin;   // in the first setup the page before had the address
  const [number, setNumber] = useState(a.main ? inFours(a.main) : ""), [address, setAddress] = useState(""), [wrong, setWrong] = useState({ number: "", address: "" });
  const next = () => {
    const s = signInAddress(address), bad = { number: numberWrong(number), address: s.kind === "bad" ? ADDRESS.bad : "" };
    setWrong(bad);
    if (bad.number || bad.address) { document.getElementById(bad.number ? "si-main" : "acc-address")?.focus(); return; }
    keepPlace({ main: number.replace(/[\s-]/g, ""), ...(asks && { link: s.kind === "portal" ? s.link : null, signin: s.kind === "account" ? s.signin : null }) });
    go(way === "alone" ? "/sign-in/turn-on" : "/sign-in/add");
  };
  const cell = "flex min-w-0 flex-col gap-1.5 rounded-area border border-line bg-panel-2 px-4 py-3.5", label = "text-[13px] font-medium text-muted", big = "text-[20px] leading-snug";
  return (
    <SetupPage at="main" title={M.title} lead={M.lead[way] + M.only}>
      <Card className="flex flex-col gap-3.5"><h2 className="text-[17px] font-semibold">{M.two}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={cell}><span className={label}>{M.tidewater}</span>{a.tidewater ? <AccountNumber number={a.tidewater} size="box" /> : <span className={cn(big, "font-semibold")}>{M.none}</span>}<span className="text-[13px] text-muted">{M.yours[a.tidewater ? 0 : 1]}</span></div>
          <div className={cell}><span className={label}>{M.mainLabel}</span>{a.main && <AccountNumber number={a.main} size="box" />}<span className="text-[13px] text-muted"><Rich text={M.mainLine} strong="font-semibold" /></span>
            <NumberField id="si-main" label={M.label} value={number} help={M.help} wrong={wrong.number} onChange={(v) => { setNumber(v); setWrong({ ...wrong, number: "" }); }} />
            {a.tidewater && <Button className="self-start" onClick={() => { setNumber(inFours(a.tidewater!)); setWrong({ ...wrong, number: "" }); document.getElementById("si-main")?.focus(); }}>{M.same}{inFours(a.tidewater)}</Button>}</div>
        </div>
        <Fold title={M.where[0]}><p>{M.where[1]}</p><p>{M.where[2]}</p></Fold>
        <Fold title={M.second[0]}><p>{M.second[1]}</p></Fold>
        <Small>{M.nothing}</Small></Card>
      {asks && <Card className="flex flex-col gap-3"><h2 className="text-[17px] font-semibold">{N.address.title} <span className="text-[12px] font-normal text-muted">{N.address.optional}</span></h2><p className="text-muted">{N.address.line}</p>
        <AddressField value={address} onChange={(v) => { setAddress(v); setWrong({ ...wrong, address: "" }); }} wrong={wrong.address} /></Card>}
      <Acts><Button variant="primary" onClick={next}>{M.next[way]}</Button><Go to="/sign-in/how" go={go}>{P.common.back}</Go></Acts>
      <Skip choice={choice} />
    </SetupPage>
  );
}

/** For someone without IAM Identity Center: turn it on. */
function TurnOn({ choice, go }: Here) {
  const T = W.turnOn, i = useIdc();
  return (
    <SetupPage at="turn-on" title={T.title} lead={T.lead} help="turn-on">
      <Said tone="warn" title={T.warn[0]}>{T.warn[1]}</Said>
      <MainCard i={i} undo={T.note} steps={[...outStep(i), idcStep(i), ...T.steps.map(([title, line], n) => ({ title, why: T.why[n], line: <Quiet>{line}</Quiet> }))]} />
      <Onward next={T.next} to="/sign-in/user" back="/sign-in/main" go={go} />
      <Skip choice={choice} />
    </SetupPage>
  );
}

/** For someone without IAM Identity Center: add yourself as a user. */
function AddUser({ choice, go }: Here) {
  const U = W.user, i = useIdc();
  return (
    <SetupPage at="user" title={U.title} lead={U.lead} help="user">
      <MainCard i={i} steps={[{ title: I.open, line: <Quiet>{W.idc.already}</Quiet>, does: <OpenIdc idc={i} aside /> }, { title: U.add[0], why: U.why.add, lines: U.add.slice(1) },
        { title: U.fill[0], line: <Quiet>{U.fill[1]}</Quiet> }, { title: U.finish[0], lines: U.finish.slice(1) }, { where: "email", title: U.mail[0], why: U.why.mail, lines: U.mail.slice(1) }]} />
      <Onward next={U.next} to="/sign-in/add" back="/sign-in/turn-on" go={go} />
      <Skip choice={choice} />
    </SetupPage>
  );
}

/** The page is open on plain http: how to get the console on https. */
const OnHttp = () => (
  <div className="flex flex-col gap-3">
    <p className="rounded-tile bg-warn-soft px-4 py-3 text-warn">{P.beyond.http.line}</p>
    <ol className="flex flex-col gap-3">
      {P.beyond.http.steps.map((s, n) => (
        <li key={s.line} className="flex gap-2.5"><span aria-hidden className="w-5 shrink-0 font-mono text-accent">{n + 1}</span>
          <div className="flex min-w-0 flex-1 flex-col gap-2 [overflow-wrap:anywhere]"><p>{s.line}</p>{s.copy.map((c) => <CopyBox key={c} text={c} />)}</div></li>))}
    </ol>
  </div>
);

/** The console's file for AWS as a button. The address in it: while AWS sign-in is not on, the one this page is open on. */
function OwnFile({ v, reread, words, again = words, step }: { v: IdentityCenter; reread: Here["reread"]; words: string; again?: string; /** It is one of the steps in AWS. */ step?: boolean }) {
  const { busy, problem, press } = usePress();
  const [got, setGot] = useState(false), turn = useTurn({ done: got });
  const qc = useQueryClient();
  if (!v.address) return <OnHttp />;
  const get = () => press(async () => {
    await saveConsoleFile();
    setGot(true);
    void qc.invalidateQueries({ queryKey: ["signin-choice"] });   // a new address drops a setup made for the old one
    await reread();
  });
  return (
    <>
      <Button {...(step ? turn.at : {})} variant={turn.main ? "primary" : "default"} disabled={busy} onClick={() => void get()}>{got ? again : words}</Button>
      <p role="status" className="mt-2 text-[13px] text-muted empty:hidden">{got && <>{W.add.saved}<span className="font-mono">{OWN_FILE}</span>.</>}</p>
      {problem != null && <div className="mt-3"><Problem error={problem} /></div>}
    </>
  );
}

// ---------------------------------------------------------------- Tidewater in AWS

/** AWS's file, given with one press. "It is in" is what the server says. */
function GiveFile({ v, reread }: { v: IdentityCenter; reread: Here["reread"] }) {
  const F = W.file, input = useRef<HTMLInputElement>(null), turn = useTurn({ done: v.file_saved, proves: v.file_saved });   // with AWS's file here, the steps before it are done
  const { busy, problem, press } = usePress();
  const send = (file?: File) => press(async () => {
    if (!file) return;
    await postFile(`${IC}/file`, file.slice(0, MAX_FILE + 1));   // one too large is refused by the server, in its words
    await reread();
  });
  return (
    <div className="flex flex-col items-start gap-2">
      <p role="status" className="empty:hidden">{v.file_saved && <StatusPill tone="ok">{F.isIn}</StatusPill>}</p>
      <input ref={input} type="file" aria-label={F.label} tabIndex={-1} className="sr-only" accept=".xml,text/xml,application/xml,application/samlmetadata+xml"
        onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; void send(file); }} />
      <Button {...turn.at} id="si-file" type="button" variant={turn.main ? "primary" : "default"} disabled={busy} onClick={() => input.current?.click()}>{v.file_saved ? F.another : F.choose}</Button>
      {problem != null && <Problem error={problem} />}
    </div>
  );
}

/** Add Tidewater in AWS: the console's file goes there, and AWS's file comes back. */
function Add({ v, choice, fits, go, reread }: Here) {
  const A = W.add, i = useIdc(), own = <span className="font-mono text-[13px]">{OWN_FILE}</span>;
  return (
    <SetupPage at="add" title={A.title} lead={A.lead} help="add">
      <WhyBox text={A.why.page} />
      <MainCard i={i} undo={A.undo} steps={numbered<"submit">((numberOf) => [...outStep(i), { ...idcStep(i, [[A.enable[0], A.enable[1]]]), why: A.why.open }, { title: A.apps[0], why: A.why.apps, line: <Quiet>{A.apps[1]}</Quiet> }, { title: A.start, why: A.why.start },
        { title: A.kind[0], why: A.why.kind, lines: A.kind.slice(1), see: A.kindSee }, { title: A.name[0], why: A.why.name, line: <Quiet>{A.name[1]}</Quiet>, copy: "Tidewater" },
        { title: A.get[0], why: A.why.get, lines: [A.get[1], A.get[2], A.get[3](numberOf("submit"))], see: A.getSee },
        { where: "here", title: A.give[0], why: A.why.give, lines: A.give.slice(1), does: <GiveFile v={v} reread={reread} /> },
        { title: A.upload[0], why: A.why.upload, lines: [<OwnFile key="f" v={v} reread={reread} words={A.download} again={A.again} step />, A.upload[1], <>{A.upload[2]}{own}.</>] },
        { key: "submit", title: A.submit[0], why: A.why.submit, line: <Quiet>{A.submit[1]}</Quiet>, see: A.submitSee }])} />
      {v.address && <><Small>{A.address[0]}<span dir="ltr" className="font-mono">{v.address}</span>{v.address === window.location.origin ? A.address[1] : "."}</Small><Fold title={A.other[0]}><p>{A.other[1]}</p></Fold></>}
      <Acts><NextButton waits={!v.file_saved} disabled={!v.file_saved} onClick={() => go("/sign-in/maps")}>{A.next}</NextButton><Go to={fits === "alone" ? "/sign-in/user" : "/sign-in/main"} go={go}>{P.common.back}</Go></Acts>
      <Skip choice={choice} />
    </SetupPage>
  );
}

const MAX_NAME = 256;   // as the server's (people.py)
const isName = (name: string) => !!name && name.length <= MAX_NAME && !isLongId(name);
/** The group in the test's list that is the person's own; the server keeps the ID in small letters. */
const ownIn = (v: IdentityCenter) => v.own_group?.id ? v.tested?.groups.find((g) => g.toLowerCase() === v.own_group!.id) : undefined;

/** A box with its line under it, for the group's ID and its name. */
function Box({ id, label, value, wrong, more, mono, onType }: { id: string; label: string; value: string; wrong?: string; more?: string; mono?: boolean; onType: (v: string) => void }) {
  return (
    <div><Field label={label} id={id} error={wrong}>
      <input id={id} type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} dir={mono ? "ltr" : undefined} value={value} aria-invalid={!!wrong || undefined}
        aria-describedby={[wrong && id + "-err", more && id + "-more"].filter(Boolean).join(" ") || undefined} className={cn(inputClass(!!wrong), mono && "font-mono")}
        onChange={(e) => onType(e.target.value)} />
    </Field>{more && <p id={id + "-more"} className="mt-2 text-caption text-muted">{more}</p>}</div>
  );
}

/** The step to the page of the application Tidewater in AWS. see: what of that page the next step needs. */
const openApp = (i: Idc, see: string): SetupStep => ({ title: W.openApp[0], lines: [idcLine(i), ...W.openApp.slice(1)], see });

/** Which name and email address AWS sends along. */
function Maps({ choice, go }: Here) {
  const M = W.maps, i = useIdc();
  return (
    <SetupPage at="maps" title={M.title} lead={M.lead} help="maps">
      <MainCard i={i} steps={[openApp(i, M.see),
        { title: M.edit[0], lines: M.edit.slice(1), see: M.editSee }, { title: M.subject[0], why: M.why.subject, line: <Quiet>{M.subject[1]}</Quiet>, copy: M.subject[2] },
        { title: M.add[0], why: M.why.add, line: <Quiet>{M.add[1]}</Quiet>, does: <Pairs rows={M.addRows} /> }, { title: M.save }]} />
      <Onward next={M.next} to="/sign-in/group" back="/sign-in/add" go={go} />
      <Skip choice={choice} />
    </SetupPage>
  );
}

/** The group for admins: made in AWS, and its ID given here. The one for other people is made later, in Settings, People. */
function Group({ v, choice, go, reread }: Here) {
  const G = W.group, kept = v.own_group, i = useIdc();
  const [id, setId] = useState(kept?.id ?? ""), [name, setName] = useState<string>(kept?.name ?? G.name), [wrong, setWrong] = useState<{ id?: string; name?: string }>({});
  const { busy, problem, setProblem, press } = usePress();
  const next = () => press(async () => {
    const now = { id: id.trim(), name: name.trim() }, bad = { id: !now.id ? G.empty : isLongId(now.id) ? undefined : G.wrong, name: isName(now.name) ? undefined : G.wrongName };
    setWrong(bad);
    if (bad.id || bad.name) { document.getElementById(bad.id ? "si-group-id" : "si-group-name")?.focus(); return; }
    if (!kept || now.id.toLowerCase() !== kept.id || now.name !== kept.name) {
      // The other group's ID, or one that AWS gives the other group's name: the server's sentence, at the ID.
      try { await postJson(`${IC}/group`, { for: "admins", ...now }); } catch (e) { if (e instanceof ApiError && e.status === 422) { setWrong({ id: e.message }); return; } throw e; }
      await reread();
    }
    go(v.tested?.groups.some((g) => g.toLowerCase() === now.id.toLowerCase()) ? "/sign-in/admins" : "/sign-in/assign");   // named in the test's answer: nothing in AWS is left to do for it
  });
  const type = (set: (v: string) => void) => (text: string) => { set(text); setWrong({}); setProblem(null); };
  const called = <b className="font-semibold">{G.name}</b>;
  return (
    <SetupPage at="group" title={G.title} lead={G.lead} help="group">
      <form className="flex flex-col gap-[18px]" noValidate onSubmit={(e) => { e.preventDefault(); void next(); }}>
        <MainCard i={i} steps={[{ title: G.open[0], why: G.why.open, lines: [idcLine(i), ...G.open.slice(1)], see: G.openSee }, { title: G.call[0], line: G.call[1], copy: G.name },
          { title: G.you[0], why: G.why.you, lines: G.you.slice(1), see: <>{G.inList[0]}{called}{G.inList[1]}</> }, { title: G.copy[0], why: G.why.copy, lines: [<>{G.copy[1]}{called}{G.copy[2]}</>, G.copy[3]] },
          { where: "here", title: G.paste[0], line: <Quiet>{G.paste[1]}</Quiet>, does: <Box id="si-group-id" label={G.idLabel + (name.trim() || G.name)} value={id} wrong={wrong.id} mono onType={type(setId)} /> }]} />
        <FoldedText open={!!wrong.name || (!!kept && kept.name !== G.name) || undefined} title={G.have[0]} summary="w-fit text-[14px] font-medium text-accent" body="mt-2 flex flex-col gap-3 text-[14px]">
          <p>{G.have[1]}</p><Box id="si-group-name" label={G.nameLabel} value={name} wrong={wrong.name} onType={type(setName)} /></FoldedText>
        {problem != null && <Problem error={problem} />}
        <Acts><NextButton type="submit" ready={!!id.trim()} disabled={busy}>{G.next}</NextButton><Go to="/sign-in/maps" go={go}>{P.common.back}</Go></Acts>
      </form>
      <Skip choice={choice} />
    </SetupPage>
  );
}

/** Let the group for admins use Tidewater in AWS. */
function Assign({ v, choice, go }: Here) {
  const A = W.assign, i = useIdc(), group = v.own_group?.name ?? W.group.name;
  return (
    <SetupPage at="assign" title={A.title} lead={A.lead[0] + group + A.lead[1]} help="assign-admins">
      <MainCard i={i} undo={A.undo} steps={[openApp(i, A.openSee), { title: A.pick[0], line: <Quiet>{A.pick[1]}</Quiet> },
        { title: A.group[0] + group, why: A.why, lines: [A.group[1], A.group[2]], copy: group, see: <><b className="font-semibold">{group}</b>{A.groupSee}</> }]} />
      <Small>{A.more[0]}{group}{A.more[1]}</Small>
      <Onward next={A.next} to="/sign-in/test" back="/sign-in/group" go={go} />
      <Skip choice={choice} />
    </SetupPage>
  );
}

// ---------------------------------------------------------------- the test, and who may sign in

/** Off to AWS for one test sign-in, in AWS's window; this one goes on after it. The browser opened none: in this window. */
function useTest() {
  const { busy, problem, press } = usePress();
  const [asked, setAsked] = useState(false);
  useWaits("sign-in", asked);
  return { busy, problem, test: () => press(async () => {
    const tab = leave.tab();
    try {
      const { go } = await postJson<{ go: string }>(`${IC}/test`, {});
      if (tab) { setAsked(true); tab.to(go); } else window.location.assign(go);
    } catch (e) { tab?.shut(); throw e; }
  }) };
}

/** Test the sign-in: it goes to AWS and comes back. */
function Test({ v, choice, go }: Here) {
  const T = W.test, portal = usePortal(), { busy, problem, test } = useTest();
  return (
    <SetupPage at="test" title={T.title} lead={T.lead}>
      <Labelled label={T.todo}><StepCards steps={[outAllStep(portal), { where: "here", title: T.press[0], why: T.why, line: <Quiet>{T.press[1]}</Quiet>, does: <StepButton disabled={busy} onClick={() => void test()}>{T.button}</StepButton>,
        more: <Fold title={T.errors[0]}><p>{fill(T.errors[1], { group: v.own_group?.name ?? W.group.name })}</p></Fold> }]} /></Labelled>
      {problem != null && <Problem error={problem} />}
      <Acts><Go to="/sign-in/assign" go={go}>{P.common.back}</Go></Acts>
      <Skip choice={choice} />
    </SetupPage>
  );
}

const FAILED = P.failed;
/** What is said for each way the test can fail. */
interface Why {
  box: string; why: string; /** A step, or a step and the line under it. */ steps: (string | string[])[]; /** Under which step `copy` stands. */ at: number; copy: string[][];
  /** To be put right on AWS's pages. */ aws: boolean; help: string;
}

/** The test failed: why, in one of the server's fixed ways, and what to do. The server says which way; the address of this page says nothing. */
function Failed({ v, choice, go }: Here) {
  const f = v.failed!, R: Why = FAILED.reasons[f.reason], other = f.reason === "other", outside = f.reason === "not_in_group", i = useIdc();
  const { busy, problem, press } = usePress();
  const { asking: naming, nameOf } = useGroupNames(outside ? [v.group] : []);
  const group = naming ? "…" : nameOf(v.group);
  const say = (text: string) => fill(text, { acs: f.acs, audience: f.audience, group });
  const test = () => press(async () => { window.location.assign((await postJson<{ go: string }>(`${IC}/test${f.again ? "?what=active" : ""}`, {})).go); });
  const values = f.reason === "groups" ? <Pairs rows={R.copy} /> : <ul className="mt-2 flex flex-col gap-3">{R.copy.map(([name, value]) => (
    <li key={name}><span className="mb-1 block text-muted">{name}</span><CopyBox text={say(value)} label={name} wrap /></li>))}</ul>;
  const steps = R.steps.map((s, n) => { const [step, line] = [s].flat();
    return [say(step), <>{line && <p className="text-muted">{line}</p>}{R.aws && n === (other ? 1 : 0) && <p className="mt-2.5"><OpenIdc idc={i} /></p>}{n === R.at && values}</>] as const;
  });
  return (
    <SetupPage at={f.again || outside ? null : "test"} title={FAILED.title} lead={FAILED.lead} help={R.help ? R.help as HelpPage : undefined}>
      <Said tone="warn" alert title={R.box}>{say(R.why)}</Said>
      <Labelled label={R.aws && !other ? FAILED.fix : FAILED.todo}>
        <Steps rows={steps} />
        {outside && isLongId(group) && <p className="mt-2 text-caption text-muted">{P.beyond.ids}</p>}
        <div className="mt-3"><Fold title={FAILED.exact}><p className="text-muted [overflow-wrap:anywhere]">{f.said}</p></Fold></div></Labelled>
      {problem != null && <Problem error={problem} />}
      <Acts>
        {f.reason === "file" ? <NextButton type="button" onClick={() => go("/sign-in/add")}>{W.file.again}</NextButton> : <NextButton disabled={busy} onClick={() => void test()}>{FAILED.again}</NextButton>}
        {f.again ? <Button onClick={() => go("/settings/sign-in")}>{FAILED.settings}</Button> : <Go to="/sign-in/test" go={go}>{P.common.back}</Go>}
      </Acts>
      {!f.again && <Skip choice={choice} />}
    </SetupPage>
  );
}

/** The last page: the group for admins by its name; or it is not in AWS's list; or no Group ID was given and one is picked. */
function Admins({ v, choice, go, reread, switched }: Here) {
  const A = W.admins, M = W.miss, own = v.own_group, mine = ownIn(v), missing = !!own?.id && !mine, i = useIdc();
  const groups = v.tested!.groups;
  const [group, setGroup] = useState(mine ?? ""), [typed, setTyped] = useState(own?.id ? "" : own?.name ?? ""), [badName, setBadName] = useState(false);
  const { busy, problem, setProblem, press } = usePress();
  const again = useTest(), qc = useQueryClient(), nav = useNavigate(), portal = usePortal();
  const { nameOf: awsName } = useGroupNames(groups);
  // AWS's own name for a group comes before the one typed here.
  const nameOf = (g: string) => (!isLongId(awsName(g)) ? awsName(g) : g === mine ? own!.name : g);
  const toName = !!group && isLongId(nameOf(group));   // shown by its ID: the person can say what it is called
  const save = () => press(async () => {
    if (!group) throw new Error(P.beyond.noGroup);
    const name = toName ? typed.trim() : nameOf(group);
    if (toName && name && !isName(name)) { setBadName(true); return; }
    await postJson(`${IC}/activate`, { admins: group, ...(isName(name) && { admins_name: name }) });
    const after = afterOn(choice);
    forgetPlace(after.here);
    switched.current = true;
    await qc.refetchQueries({ queryKey: ["signin-choice"] });   // before the next page, which is another one once this part is over
    if (after.here) await qc.refetchQueries({ queryKey: CHOICES_KEY });
    nav(after.here ? LAST : inApp(qc.getQueryData<SignInChoice>(["signin-choice"])!.next), { state: after.state });
    await reread();   // after it: with the test spent, this page has nothing left to ask
  });
  const wrong = problem instanceof Error ? problem.message : undefined, who = whoOf(v.tested!);
  const number = String(groups.length), byId = groups.some((g) => isLongId(nameOf(g)));
  const pick = (
    <>
      {byId && <p className="mb-2 text-muted">{A.onlyIds}</p>}
      <Options name="si-group" label={A.which} value={group} bad={!!wrong} describedBy={wrong ? "si-group-err" : undefined}
        onPick={(g) => { setGroup(g); setProblem(null); setBadName(false); }} options={groups.map((g) => ({ value: g, title: nameOf(g), body: A.inIt }))} />
    </>
  );
  const nameBox = toName && <div className="mt-3"><Box id="si-picked-name" label={A.nameLabel} value={typed} wrong={badName ? W.group.wrongName : undefined} more={A.nameMore}
    onType={(t) => { setTyped(t); setBadName(false); }} /></div>;
  const refused = wrong && <p className="mt-2" role="alert"><Wrong id="si-group-err" text={wrong} /></p>;
  const note = <p className="mt-3 text-caption text-muted">{A.note}</p>;
  const on = <Button variant={missing ? "default" : "primary"} disabled={busy} onClick={() => void save()}>{A.button}</Button>;
  if (missing) {
    const called = <b className="font-semibold">{own.name}</b>;
    return (
      <SetupPage at="admins" title={A.title}>
        <Said tone="warn" alert title={fill(M.box[0], { name: own.name })}>{M.box[1]}</Said>
        <MainCard i={i} steps={[outAllStep(portal, I.all.likely), { where: "here", title: M.test[0], lines: [<StepButton key="t" disabled={again.busy} onClick={() => void again.test()}>{M.again}</StepButton>, <>{M.test[1]}<b className="font-semibold">{who}</b>{M.test[2]}</>], see: M.testSee },
          { title: M.still[0] + own.name, lines: [<OpenIdc key="o" idc={i} aside />, M.still[1], <>{M.still[2]}{called}{M.still[3]}</>], more: <Fold title={M.noName[0]}><p>{M.noName[1]}</p></Fold> },
          { title: M.check[0], line: <Quiet>{M.check[1]}{own.name}.</Quiet>, see: [<><b className="font-semibold">{v.tested!.name}</b>{M.under}</>, <>{M.id}<span className="mt-1.5 block"><CopyBox text={own.id} wrap /></span></>], different: [[M.notThere[0], M.notThere[1]], [M.differs[0], M.differs[1]]] }]} />
        {again.problem != null && <Problem error={again.problem} />}
        <Acts><Go to="/sign-in/group" go={go}>{M.change}</Go><Go to="/sign-in/test" go={go}>{P.common.back}</Go></Acts>
        {groups.length > 0 && <Card><Fold title={fill(M.other, { number })}><h2 className="font-semibold">{A.which}</h2>{pick}{refused}{nameBox}{note}<div>{on}</div></Fold></Card>}
      </SetupPage>
    );
  }
  return (
    <SetupPage at="admins" title={A.title} lead={A.lead}>
      <Said tone="ok" title={A.worked}>{fill(A.as, { name: who })}</Said>
      <Card>{mine ? <FactRows rows={[{ name: A.admins, value: nameOf(mine), note: A.adminsLine }]} /> : <><h2 className="mb-2 font-semibold">{A.which}</h2>{pick}
        {byId && <div className="mt-3"><Fold title={A.mine[0]}><p>{A.mine[1]}</p></Fold></div>}{nameBox}{note}</>}{refused}</Card>
      <Small>{A.keeps}</Small>
      {again.problem != null && <Problem error={again.problem} />}
      <Acts>{on}<Button disabled={again.busy} onClick={() => void again.test()}>{A.again}</Button><Go to={mine && wrong ? "/sign-in/group" : "/sign-in/test"} go={go}>{mine && wrong ? M.change : P.common.back}</Go></Acts>
      <Skip choice={choice} />
    </SetupPage>
  );
}

// ---------------------------------------------------------------- which page

/** One page of AWS sign-in by its address, or on to where the person got to. */
function Page(here: Omit<Here, "fits" | "switched">) {
  const { page = "" } = useParams(), { v, choice } = here, switched = useRef(false), at = placeNow();
  const known = isPage(page), fits: Fits | null = page === "turn-on" || page === "user" ? "alone" : page === "add" ? at.fits ?? "have" : at.fits;
  useEffect(() => { if (known) keepPlace({ page, fits }); }, [known, page, fits]);
  const all: Here = { ...here, fits, switched };
  const to = (where: string, state?: object) => <Navigate to={where} state={state} replace />;
  // A page that needs what an earlier one gives leads back to that one.
  if ((page === "maps" || page === "group" || page === "assign" || page === "test") && !v.file_saved) return to("/sign-in/add");
  switch (page) {
    case "new": return <NewAccount {...all} />;
    case "how": return <How {...all} />;
    case "main": return <Main {...all} />;
    case "turn-on": return <TurnOn {...all} />;
    case "user": return <AddUser {...all} />;
    case "add": return <Add {...all} />;
    case "maps": return <Maps {...all} />;
    case "group": return <Group {...all} />;
    case "assign": return <Assign {...all} />;
    case "test": return <Test {...all} />;
    case "test-failed": return v.failed ? <Failed {...all} /> : to(v.file_saved ? "/sign-in/test" : "/settings/sign-in");
    case "admins":
      if (v.tested?.groups.length) return <Admins {...all} />;
      // Just switched on: the test is spent, and this page may be drawn once more before the next one.
      if (switched.current) return to(inApp(choice.next), { awsOn: true });
      if (choice.on && !v.file_saved) return to("/");
      return to(v.file_saved ? "/sign-in/test" : "/sign-in/add");
    case "on": return to("/");
    default: return to("/settings/sign-in");
  }
}

/** /sign-in/<page>: set up AWS sign-in (console team). */
export function SignInSetupPage() {
  const me = useMe();
  const team = isTeam(me.data) && !me.data?.sample;
  const ic = useIdentityCenter(team), choice = useSignInChoice(team);
  const go = useNavigate();
  const failed = [ic, choice].find((q) => q.error && !q.data);
  if (ic.data?.from_settings) return <Navigate to="/settings/sign-in" replace />;
  if (team && ic.data && choice.data) return <Page v={ic.data} choice={choice.data} reread={() => ic.refetch()} go={(to) => go(to, { state: { moved: true } })} />;
  return (
    <SetupFrame>
      {!me.data ? <Loading /> : !team ? <Card><p>{P.beyond.teamOnly}</p></Card>
        : failed ? <ReadProblem error={failed.error} again={failed.refetch} asking={failed.isFetching} /> : <Loading what={P.beyond.loading} />}
    </SetupFrame>
  );
}
