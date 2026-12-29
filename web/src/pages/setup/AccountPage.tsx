import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { AccountNames } from "@/components/ui/account-names";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { W as F } from "@/pages/first-run/words";
import { Acts } from "@/pages/sign-in/parts";
import { start, useNewAccount } from "@/pages/sign-in/new-account";
import { inFours, isAccount, keepPlace, placeNow, signInAddress, useAwsAccount, usePress } from "@/pages/sign-in/state";
import { SIGN_UP } from "@/pages/sign-in/setup-words";
import { OpenPage } from "./aws/AwsSteps";
import { twelve } from "./account-input";
import { AddressField, NumberField, RegionField } from "./account-parts";
import { ADDRESS, N, numberWrong } from "./account-words";
import type { Choices } from "./choices/state";
import { Y } from "./choices/words";
import { Fold, OptionCards, StepCards, type SetupStep, type Where } from "./look";
import { Title, useKeepAccount } from "./tools/parts";

// "Which AWS account should Tidewater manage?", a page of the first setup. The words are in account-words.ts.

type Way = "have" | "new" | "none";
const AWS = "https://console.aws.amazon.com/";

/** Which AWS account Tidewater manages, its region and the address of the AWS sign-in page: asked here, once, for every tool and every button that opens AWS.
 *  change: from "Check your choices", for the number and the address alone. */
export function AccountPage({ c, next, back, change }: { c: Choices; next: () => void; back: () => void; change: boolean }) {
  const go = useNavigate(), kept = useAwsAccount(), made = useNewAccount(), keep = useKeepAccount(), at = placeNow();
  const [way, setWay] = useState<Way | null>(change ? "have" : at.way ?? null);
  const [number, setNumber] = useState(""), [region, setRegion] = useState(at.region ?? "us-east-1"), [address, setAddress] = useState(at.link ?? at.signin ?? "");
  const [typed, setTyped] = useState(false), [taken, setTaken] = useState(false), [wrong, setWrong] = useState({ number: "", address: "" });
  const { busy, problem, press } = usePress();
  // The new account's number, once AWS's link brought it back; or the one that was given before.
  const known = way === "new" && made.data?.state === "made" ? made.data.account : kept.data?.number;
  useEffect(() => { if (!typed && isAccount(known)) setNumber(inFours(known)); }, [known, typed]);
  if (kept.isPending) return <Loading />;
  const typeAddress = (v: string) => {
    setAddress(v); setWrong({ ...wrong, address: "" });
    const a = signInAddress(v);
    if (a.kind === "account" && a.number && !number.trim()) { setNumber(inFours(a.number)); setTyped(true); setTaken(true); }
  };
  const onward = () => press(async () => {
    const a = signInAddress(address), bad = { number: numberWrong(number), address: a.kind === "bad" ? ADDRESS.bad : "" };
    setWrong(bad);
    if (bad.number || bad.address) { document.getElementById(bad.number ? "acc-number" : "acc-address")?.focus(); return; }
    const digits = twelve(number);
    if (digits !== kept.data?.number) await keep(digits);
    keepPlace({ way, link: a.kind === "portal" ? a.link : null, signin: a.kind === "account" ? a.signin : null, ...(change ? {} : { region }), ...(a.kind === "portal" && !at.fits ? { fits: "have" as const } : {}) });
    next();
  });
  const make = () => { keepPlace({ way: "new" }); go(start(made.data!), { state: { moved: true } }); };
  const S = N.signIn, U = N.signUp, M = N.make;
  const paste: SetupStep = { where: "here", title: N.paste.title, why: N.paste.why, line: <span className="text-muted">{N.paste.line}</span>, does: <NumberField id="acc-number" label={N.paste.label} value={number} help={taken ? N.paste.taken : N.paste.help} wrong={wrong.number}
    onChange={(v) => { setNumber(v); setTyped(true); setTaken(false); setWrong({ ...wrong, number: "" }); }} /> };
  const copy: SetupStep = { title: N.copy.title, line: <span className="text-muted">{N.copy.line}</span>, lines: N.copy.lines, see: N.copy.see };
  const tail: SetupStep[] = [...(change ? [] : [{ where: "here" as const, title: N.region.title, line: <span className="text-muted">{N.region.line}</span>, does: <RegionField value={region} onChange={setRegion} /> }]),
    { where: "here", title: <>{N.address.title} <span className="text-[12px] font-normal text-muted">{N.address.optional}</span></>, line: <span className="text-muted">{N.address.line}</span>, does: <AddressField value={address} onChange={typeAddress} wrong={wrong.address} /> }];
  const cards: Record<Way, { where: Where; steps: SetupStep[]; undo: string }> = {
    have: { where: "tidewater", undo: N.nothing + N.undo, steps: [{ title: S.title, line: <span className="text-muted">{S.line}</span>, lines: [<><OpenPage href={AWS} words={S.open} aside /> {S.opens}</>, S.way],
      more: <Fold title={S.list[0]}>{S.list[1]}</Fold>, see: S.see }, copy, paste, ...tail] },
    new: { where: "main", undo: N.undo, steps: [{ title: M.title, line: <span className="text-muted">{M.line}</span>, does: <Button disabled={!made.data?.offered} onClick={make}>{M.button}</Button>, see: M.see }, paste, ...tail] },
    none: { where: "aws", undo: N.undo, steps: [{ title: U.title, lines: [<><OpenPage href={SIGN_UP} words={U.open} aside /> {U.opens}</>, ...U.lines], see: U.see }, copy, paste, ...tail] },
  };
  const card = way && cards[way];
  return (
    <div className="flex flex-col gap-[18px]">
      <Title title={N.title} lead={N.lead[0] + (change ? N.leadAgain : N.lead[1])} />
      {!change && <OptionCards<Way> name="acc-way" label="Which account" picked={way ? [way] : []} onPick={(w) => { setWay(w); setTyped(false); }} options={(["have", "new", "none"] as const).map((w) => ({ value: w, title: N.ways[w][0], text: N.ways[w][1] }))} />}
      {card && <Card className="flex flex-col gap-3.5"><div><h2 className="text-[17px] font-semibold">{N.cards[way][0]}</h2><p className="mt-1 text-muted"><AccountNames>{N.cards[way][1]}</AccountNames></p></div><StepCards steps={card.steps} where={card.where} /><p className="text-[13px] text-muted">{card.undo}</p></Card>}
      {way === "have" && !change && <p className="text-[14px] text-muted">{N.company}</p>}
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={!way || busy} onClick={() => void onward()}>{change ? N.save : c.signin === "aws" && at.part !== "later" ? Y.next.signinAws : Y.next.tools}</Button><Button disabled={busy} onClick={back}>{F.back}</Button></Acts>
    </div>
  );
}
