import { useRef, useState } from "react";
import { Problem } from "@/components/blocks/page-head";
import { AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { Acts, Labelled, Options } from "@/pages/sign-in/parts";
import { LINK } from "@/pages/sign-in/setup-parts";
import { W as S } from "@/pages/sign-in/setup-words";
import { MadeList, Note, Rich, Rows } from "@/pages/first-run/connect-parts";
import { C } from "@/pages/first-run/connect-words";
import { SkipForNow } from "@/pages/first-run/Nudge";
import { NumberField, twelve } from "./account";
import { AtTitle, Folded, Title } from "./parts";
import { T } from "./words";

// What comes before a tool's own trip to AWS: "What Tidewater may do with Amazon
// S3" and, only after "Use another account", "Which AWS account is for your buckets?". They only draw: first-run/ConnectAws.tsx has the
// step and every press.

/** What it may do with Amazon S3, short; the full texts are folded under it, word for word. On its page, and on the card of the first setup. */
export function S3Lists({ busy, rules }: { busy: boolean; rules: () => void }) {
  const M = T.may, I = C.intro;
  const row = (ok: boolean) => (title: string) => ({ ok, title });
  return <>
    <Labelled label={I.can}><Rows label={I.can} rows={M.can.map(row(true))} /></Labelled>
    <Labelled label={I.cant}><Rows label={I.cant} rows={M.cant.map(row(false))} /></Labelled>
    <Note warn>{M.view}</Note>
    <div className="flex flex-col gap-1"><p>{M.cost}</p><p>{M.undo}</p></div>
    <Folded title={M.details}><div className="flex flex-col gap-4">
      <Labelled label={M.allCan}><Rows label={M.allCan} rows={I.canRows.map(([title, text]) => ({ ok: true, title, text }))} /></Labelled>
      <Labelled label={M.allCant}><Rows label={M.allCant} rows={I.cantRows.map(([title, text]) => ({ ok: false, title, text }))} />
        <p className="mt-3"><button type="button" className={LINK} disabled={busy} onClick={rules}>{I.rules}</button></p></Labelled>
      <Labelled label={I.madeTitle}><MadeList rows={C.made} />
        <div className="mt-3 flex items-baseline justify-between gap-4 border-t border-line pt-3"><span>{I.total}</span><strong className="font-semibold">{I.totalCost}</strong></div>
        <p className="mt-2 text-caption text-muted">{I.plus}</p></Labelled>
      <Labelled label={I.undo}><p><Rich text={I.undoText} /></p><p className="mt-2 text-muted"><Rich text={I.undoMore} /></p></Labelled>
    </div></Folded>
  </>;
}

/** What it may do, on a page of its own. */
export function MayPage({ number, problem, busy, back, press }: {
  /** The account entered earlier, null when there is none. */ number: string | null; problem: unknown; busy: boolean; /** To the choice of tools, where these pages come after it. */ back?: () => void;
  press: Record<"next" | "another" | "none" | "rules", () => void> }) {
  const M = T.may;
  const link = (words: string, on: () => void) => <button type="button" className={LINK} disabled={busy} onClick={on}>{words}</button>;
  return (
    <AtTitle>
      <Title title={M.title} lead={M.lead} />
      {number ? <p>{M.inAccount[0]}<AccountNumber number={number} />{M.inAccount[1]}{link(M.another, press.another)}</p>
        : <p>{M.noNumber} {link(M.noAccount, press.none)}</p>}
      <S3Lists busy={busy} rules={press.rules} />
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={busy} onClick={press.next}>{M.next}</Button>{back && <Button disabled={busy} onClick={back}>{C.back}</Button>}</Acts>
      <p className="text-caption"><SkipForNow className={LINK} /></p>
    </AtTitle>
  );
}

/** Another account than the number entered. What is picked here takes the number's place; nothing is asked of AWS. */
export function AccountPage({ signIn, problem, busy, press }: {
  /** The account AWS sign-in seems to come from (a hint, account_in), null when it is not known or AWS sign-in is off. */ signIn: string | null;
  problem: unknown; busy: boolean; press: { use: (number: string) => void } & Record<"back" | "fresh" | "unknown", () => void> }) {
  const A = T.account;
  const [pick, setPick] = useState<"signin" | "other">("other");
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const typing = !signIn || pick === "other";
  const use = () => {
    const digits = typing ? twelve(text) : signIn;
    if (digits) { press.use(digits); return; }
    setWrong(true);
    box.current?.querySelector("input")?.focus();
  };
  return (
    <AtTitle>
      <Title title={A.title} lead={A.lead} />
      <form className="flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); use(); }}>
        <Card>
          {signIn && <Options<"signin" | "other"> name="tw-for" label={A.title} value={pick} onPick={(p) => { setPick(p); setWrong(false); }} options={[
            { value: "signin", title: A.signIn, body: <><AccountNumber number={signIn} />{A.main}</> }, { value: "other", title: A.other, body: null }]} />}
          {typing && <div ref={box} className={cn(signIn && "mt-3")}><NumberField label={signIn ? S.account.label : A.other} id="tw-account" placeholder="4444 5555 6666" value={text}
            error={wrong ? A.wrong : undefined} set={(v) => { setText(v); setWrong(false); }} /></div>}
        </Card>
        {problem != null && <Problem error={problem} />}
        <Acts><Button type="submit" variant="primary" disabled={busy}>{A.use}</Button><Button type="button" disabled={busy} onClick={press.back}>{C.back}</Button></Acts>
      </form>
      <p className="flex flex-wrap gap-x-5 gap-y-2 text-caption">
        <button type="button" className={LINK} disabled={busy} onClick={press.fresh}>{A.fresh}</button>
        <button type="button" className={LINK} disabled={busy} onClick={press.unknown}>{A.unknown}</button>
      </p>
    </AtTitle>
  );
}