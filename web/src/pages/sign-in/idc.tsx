import { useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useNavigate } from "react-router-dom";
import { AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { OutLink } from "@/components/ui/out-link";
import { Sheet } from "@/components/ui/sheet";
import { AddressField } from "@/pages/setup/account-parts";
import { ADDRESS } from "@/pages/setup/account-words";
import { useAccounts, type Accounts } from "@/pages/setup/accounts";
import { OpenPage } from "@/pages/setup/aws/AwsSteps";
import { AWS_PAGES, useAwsWay, type Way } from "@/pages/setup/aws/way";
import { Fold, StepCards, UseAccount, type SetupStep, type WhatIf } from "@/pages/setup/look";
import { I } from "./idc-words";
import { LINK } from "./setup-parts";
import { keepPlace, placeNow, signInAddress, usePortal } from "./state";

// The steps on AWS's side of the sign-in part: into IAM Identity Center in the main AWS account, out of the account before, and out of everything before a test.

const N = ({ n }: { n: string }) => <AccountNumber number={n} />;

/** "Your AWS sign-in page": its address, kept once for every button that opens AWS. */
export function PortalCard({ close }: { close: () => void }) {
  const at = placeNow(), [typed, setTyped] = useState(at.link ?? at.signin ?? ""), [wrong, setWrong] = useState(""), C = I.portal;
  const save = () => {
    const a = signInAddress(typed);
    if (a.kind === "bad") { setWrong(ADDRESS.bad); document.getElementById("acc-address")?.focus(); return; }
    keepPlace({ link: a.kind === "portal" ? a.link : null, signin: a.kind === "account" ? a.signin : null });
    close();
  };
  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }} title={C.title} footer={<ButtonRow end><Dialog.Close asChild><Button>{C.cancel}</Button></Dialog.Close><Button variant="primary" onClick={save}>{C.save}</Button></ButtonRow>}>
      <div className="flex flex-col gap-3.5"><p className="text-muted">{C.what}</p>
        <AddressField value={typed} onChange={(v) => { setTyped(v); setWrong(""); }} help={C.help} wrong={wrong} />
        <Fold title={C.where[0]}><p>{C.where[1]}</p><p>{C.where[2]}</p></Fold></div>
    </Sheet>
  );
}

/** The way into IAM Identity Center, for the steps that start there. ask and card: the pop-up for the address of the person's AWS sign-in page.
 *  change: to the page with the account number. */
export interface Idc { a: Accounts; way?: Way; portal?: string; /** The way in goes through the sign-in page, with the account chosen. */ straight: boolean; ask: () => void; card: ReactNode; change: () => void }
/** Works out that way from the account and the address that are kept. */
export function useIdc(): Idc {
  const a = useAccounts(), portal = usePortal(), way = useAwsWay({ page: "identity-center", account: a.main, plain: AWS_PAGES["identity-center"] }), go = useNavigate(), [open, setOpen] = useState(false);
  return { a, way, portal, straight: way?.kind === "both", ask: () => setOpen(true), card: open && <PortalCard close={() => setOpen(false)} />, change: () => go("/sign-in/main", { state: { moved: true } }) };
}

/** The button that opens IAM Identity Center. direct: without going through the person's AWS sign-in page. */
export const OpenIdc = ({ idc, aside, direct, words = I.open }: { idc: Idc; aside?: boolean; direct?: boolean; words?: string }) => <OpenPage href={(direct ? idc.way?.page : idc.way?.open) ?? ""} words={words} aside={aside} />;

/** The same way in as a link inside a sentence; plain words while its address isn't known. */
const IdcLink = ({ idc, words }: { idc: Idc; words: string }) => idc.way?.open ? <OutLink href={idc.way.open} className="touch-44 font-medium text-accent underline underline-offset-2">{words}</OutLink> : <>{words}</>;
/** The first line of a step that starts in IAM Identity Center, on the pages after the first: nobody has to find the page again by themselves. */
export const idcLine = (i: Idc) => <>{I.line[0]}<IdcLink idc={i} words={I.line[1]} />{I.line[2]}</>;

/** What may be otherwise when IAM Identity Center opens. */
function otherwise(i: Idc, more: readonly WhatIf[] = []): WhatIf[] {
  const n = i.a.main;
  return [...more, ...(n ? [[<>{I.wrong[0]}<N n={n} />{I.wrong[1]}</>, <button type="button" className={LINK} onClick={i.change}>{I.change}</button>] as const] : []),
    ...(n ? [[i.portal ? I.yours : I.own, <>{i.portal && <span className="font-mono text-[13px] [overflow-wrap:anywhere]">{i.portal}</span>}<button type="button" className={LINK} onClick={i.ask}>{i.portal ? I.changeIt : I.addIt}</button></>] as const] : []),
    ...(n && i.straight ? [[I.noAccess[0], <><p>{I.noAccess[1]}<N n={n} />{I.noAccess[2]}</p><OpenIdc idc={i} aside direct words={I.asSignedIn} /></>] as const] : [])];
}
/** The step that opens it. again: the person may have it open already, so its button is never the blue one. */
export function idcStep(i: Idc, more?: readonly WhatIf[]): SetupStep {
  const n = i.a.main, see = n ? <>{I.see[0]}<N n={n} />{I.see[1]}</> : I.seeAny, different = otherwise(i, more);
  if (i.straight) return { title: I.open, line: <span className="text-muted">{I.through}{!i.a.one && i.a.tidewater && " " + I.noOut}</span>, lines: [<OpenIdc key="o" idc={i} />, I.role], see, different };
  return { title: I.open, lines: [<OpenIdc key="o" idc={i} />, n ? <>{I.signIn}{I.toAccount}<N n={n} />.</> : I.signIn + I.toAny], see, different };
}

/** The steps before were in the other account: out of it first. None where both are one, or where the button itself changes the account. */
export function outStep(i: Idc): SetupStep[] {
  const { main, tidewater, one } = i.a;
  if (!main || !tidewater || one || i.straight) return [];
  const own = signInAddress(placeNow().signin ?? ""), page = own.kind === "account" && own.number === main ? own.signin : "";
  return [{ where: "tidewater", title: I.out.title, line: <span className="text-muted">{I.out.line[0]}<N n={tidewater} />{I.out.line[1]}<N n={main} />.</span>,
    lines: [...I.out.lines, ...(page ? [<OpenPage key="p" href={page} words={I.out.page(main)} />] : [])], see: page ? <>{I.out.seePage}<N n={main} />.</> : I.out.see,
    more: <Fold title={I.out.many[0]}><p>{I.out.many[1]}<N n={main} />{I.out.many[2]}</p></Fold> }];
}

/** Before a test: AWS tells the groups only at a sign-in. line: why, on the page after a failed one. */
export const outAllStep = (portal?: string, line: string = I.all.line): SetupStep => ({ where: "portal", title: I.all.title, line: <span className="text-muted">{line}</span>,
  lines: [<>{portal ? I.all.open : I.all.openAny}{portal && <span className="mt-2 flex flex-col items-start gap-1"><OpenPage href={portal} words={I.all.button} /><span className="font-mono text-[13px] text-muted [overflow-wrap:anywhere]">{portal}</span></span>}</>, ...I.all.lines], see: I.all.see });

/** The card with the steps on AWS, in the main AWS account. */
export function MainCard({ i, steps, undo, children }: { i: Idc; steps: readonly SetupStep[]; undo?: string; children?: ReactNode }) {
  const { main, tidewater, one } = i.a;
  return (
    <Card className="flex flex-col gap-3.5"><h2 className="text-[17px] font-semibold">{I.what}</h2>
      <UseAccount where="main">{main && <>{I.here[0]}{one ? " " + I.here[1] : tidewater ? <> {I.here[2]}<N n={tidewater} />.</> : null}</>}</UseAccount>
      <StepCards steps={steps} where="main" />{children}
      {undo && <p className="text-[13px] text-muted">{undo}</p>}{i.card}</Card>
  );
}
