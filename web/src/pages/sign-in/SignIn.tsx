import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Field, inputClass } from "@/components/blocks/form-kit";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { FoldedText } from "@/components/ui/folded";
import { Labels } from "@/components/ui/labels";
import { StatusPill } from "@/components/ui/status-pill";
import { Time } from "@/components/ui/time";
import { ApiError, getJson, postJson } from "@/lib/api";
import { useGroupNames } from "@/lib/group-names";
import { isTeam, useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";
import { Acts, BackToPassword } from "./parts";
import { carryOn, CHOICE, IC, PEOPLE_PAGE, placeNow, useIdentityCenter, usePress, useSignInChoice, type IdentityCenter, type SignInChoice } from "./state";
import { fill, P, S } from "./words";

// Settings > Sign-in (docs/first-run.md): how people sign in now, the owner's password, the way to change it, and the authenticator
// app. AWS sign-in itself is set up on pages of its own (Setup.tsx).

const T = P.settings;

// ---------------------------------------------------------------- the authenticator app

/** Turns on the six digits beside the admin password. Only the admin account may; the key is on this page alone until it is confirmed. */
function Authenticator({ on, owner }: { on: boolean; owner: boolean }) {
  const [key, setKey] = useState<{ key: string; grouped: string; link: string; qr: string } | null>(null);   // on this page only, never in the page's store of answers
  const [digits, setDigits] = useState("");
  const { busy, problem, setProblem, press } = usePress();
  const box = useRef<HTMLInputElement>(null);
  const qc = useQueryClient();
  const toast = useToast();
  const start = () => press(async () => setKey(await getJson("/api/v1/setup/authenticator")));
  const confirm = () => press(async () => {
    await postJson("/signin/setup/authenticator", { digits: digits.trim() });
    setKey(null);
    setDigits("");
    toast(S.app.saved, "ok");
    await qc.invalidateQueries({ queryKey: ["setup"] });
  });
  const cancel = () => { setKey(null); setDigits(""); setProblem(null); };
  const wrong = key && problem instanceof ApiError && problem.status === 422 ? problem.message : undefined;
  useEffect(() => { if (wrong) box.current?.focus(); }, [wrong, problem]);
  return (
    <Card data-setting="authenticator-app" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2"><h2 className="text-[15px] font-medium">{S.app.title}</h2>
        <StatusPill tone={on ? "ok" : "muted"}>{on ? S.app.on : S.app.off}</StatusPill></div>
      <p className="text-muted">{on ? S.app.onLine : S.app.offLine}</p>
      {on && <><p className="text-muted">{S.app.lost}</p><CopyBox text={S.app.lostCommand} /></>}
      {!on && !owner && <p>{S.app.ownerOnly}</p>}
      {!on && owner && !key && <Button className="self-start" disabled={busy} onClick={() => void start()}>{S.app.start}</Button>}
      {!on && key && (
        <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); void confirm(); }}>
          <p>{S.app.scan}</p>
          <img src={key.qr} alt={S.app.qr} width={220} height={220} className="self-start rounded-tile" />
          <a className="hidden self-start text-accent [@media(hover:none)_and_(pointer:coarse)]:block" href={key.link}>{S.app.open}</a>
          <FoldedText short title={S.app.cantScan} body="flex flex-col gap-3 pt-3">
            <p>{S.app.keyLead}</p>
              <p className="font-mono" dir="ltr">{key.grouped}</p>
              <CopyBox text={key.key} label={S.app.keyName} />
              <p className="text-muted">{S.app.keySigns}</p>
          </FoldedText>
          <Field label={S.app.digits} id="si-digits" error={wrong}>
            <input ref={box} id="si-digits" inputMode="numeric" autoComplete="one-time-code" maxLength={7} autoFocus value={digits} aria-invalid={!!wrong || undefined}
              aria-describedby={wrong ? "si-digits-err" : undefined} onChange={(e) => setDigits(e.target.value)} className={cn(inputClass(!!wrong), "max-w-[12rem]")} />
          </Field>
          <ButtonRow>
            <Button type="submit" variant="primary" disabled={busy}>{S.app.confirm}</Button>
            <Button type="button" onClick={cancel}>{S.app.cancel}</Button>
          </ButtonRow>
        </form>
      )}
      {problem != null && !wrong && <Problem error={problem} />}
    </Card>
  );
}

// ---------------------------------------------------------------- how people sign in

/** A part's title, with how it stands. */
const Title = ({ children, pill, tone }: { children: string; pill?: string; tone?: "ok" | "muted" }) => (
  <div className="flex flex-wrap items-center gap-2"><h2 className="text-[13.5px] font-medium">{children}</h2>{pill && <StatusPill tone={tone ?? "ok"}>{pill}</StatusPill>}</div>
);

/** Labels with their values. */
const Facts = ({ rows }: { rows: [string, ReactNode][] }) => <Labels look="wrap" rows={rows} />;

/** Sign-in with AWS: whether it is on, who gets in, and the buttons to test, change or turn it off. */
function AwsCard({ v, choice, owner }: { v: IdentityCenter; choice: SignInChoice; owner: boolean }) {
  const [asking, setAsking] = useState(false);
  const { busy, problem, press } = usePress();
  const go = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const groups = choice.on ? v.groups ?? [] : [];
  const { asking: naming, nameOf } = useGroupNames(groups.map((g) => g.aws_group));
  const called = (id: string) => { const g = groups.find((x) => x.id === id); return g && (naming ? "…" : fill(T.group, { name: nameOf(g.aws_group) === g.aws_group && g.name ? g.name : nameOf(g.aws_group) })); };
  const on = choice.on, begun = v.file_saved || (!on && !!placeNow().page);   // on: a tab left on a setup page is nothing to carry on with
  const test = () => press(async () => { window.location.assign((await postJson<{ go: string }>(`${IC}/test?what=active`, {})).go); });
  const turnOn = () => press(async () => {
    qc.setQueryData(["signin-choice"], await postJson<SignInChoice>(CHOICE, { choice: "aws" }));
    toast(T.isOn, "ok");
  });
  return (
    <Card className="flex flex-col gap-3">
      <Title pill={on ? T.first : T.off} tone={on ? "ok" : "muted"}>{T.aws}</Title>
      {choice.problem && <Problem tone="warn" error={new Error(choice.problem)} />}
      {on ? <Facts rows={[[T.admins, called("admins")],
        [T.last, v.last_test ? <>{v.last_test.worked ? T.worked : P.beyond.failed} <Time at={v.last_test.at * 1000} look="ago" /></> : P.beyond.notTested]]} /> : <p>{T.offLine}</p>}
      {on && !v.has_admin && <p>{P.beyond.noAdmin}</p>}
      {problem != null && <Problem error={problem} />}
      <Acts>
        {on && <><Button disabled={busy} onClick={() => void test()}>{T.again}</Button><Button variant="danger" onClick={() => setAsking(true)}>{T.back}</Button></>}
        {!on && choice.aws_ready && <Button variant="primary" disabled={busy} onClick={() => void turnOn()}>{T.turnOn}</Button>}
        {begun && <Button variant={on || choice.aws_ready ? "default" : "primary"} onClick={() => go(carryOn(v))}>{P.beyond.carryOn}</Button>}
        {!on && !choice.aws_ready && !begun && <Button variant="primary" onClick={() => go("/sign-in/once")}>{P.once.button}</Button>}
      </Acts>
      <BackToPassword open={asking} onOpenChange={setAsking} owner={owner} done={() => toast(T.isOff, "ok")} />
    </Card>
  );
}

/** Named in the console's settings file: shown, never changed here. */
function InFile({ v, provider }: { v?: IdentityCenter; provider: string }) {
  return (
    <Card className="flex flex-col gap-3">
      <Title pill={T.on}>{T.aws}</Title>
      <p>{provider === "entra" ? P.beyond.entraOn : P.beyond.onLine}</p><p className="text-muted">{P.beyond.fileSettings}</p>
      {v && <Facts rows={[[P.beyond.adminGroup, v.admin_group || "–"], [P.beyond.consoleAddress, <span dir="ltr" className="break-all">{v.base || "–"}</span>]]} />}
    </Card>
  );
}

/** A console with no owner's sign-in (Docker, by hand) has none of these addresses: its settings name the provider. */
const byHand = (e: unknown) => e instanceof ApiError && e.status === 404;

/** The whole page, once it is known who looks at it and how people sign in. */
function Team({ owner, provider }: { owner: boolean; provider: string }) {
  const setup = useQuery({ queryKey: ["setup"], queryFn: () => getJson<{ authenticator: boolean | null }>("/api/v1/setup") });
  const ic = useIdentityCenter(), choice = useSignInChoice();
  const go = useNavigate();
  if (byHand(ic.error)) return <InFile provider={provider} />;
  if (setup.isPending || ic.isPending || choice.isPending) return <Loading what={P.beyond.loading} />;
  const failed = [ic, choice].find((q) => !q.data);
  const inFile = !!ic.data?.from_settings;
  return (
    <>
      {failed ? <ReadProblem error={failed.error} again={failed.refetch} asking={failed.isFetching} />
        : inFile ? <InFile v={ic.data} provider={ic.data!.provider} /> : <AwsCard v={ic.data!} choice={choice.data!} owner={owner} />}
      <Card className="flex flex-col gap-3"><Title pill={choice.data?.on ? T.backup : T.on}>{T.own}</Title><p>{T.ownLine}</p>
        {owner && <Acts><Button asChild><a href="/signin/setup">{T.change}</a></Button></Acts>}</Card>
      {!failed && !inFile && <Card className="flex flex-col gap-3"><Title>{T.how}</Title><p>{T.howLine}</p>
        <Acts><Button onClick={() => go("/sign-in/choose")}>{T.choices}</Button><Button onClick={() => go(PEOPLE_PAGE)}>{T.people}</Button></Acts></Card>}
      {setup.data ? <Authenticator on={!!setup.data.authenticator} owner={owner} /> : <ReadProblem error={setup.error} again={setup.refetch} asking={setup.isFetching} />}
    </>
  );
}

/** Settings > Sign-in (console team). */
export function SignInPage() {
  const me = useMe();
  if (!me.data) return <Loading />;
  return (
    <div className="flex flex-col gap-5">
      <PageHead title={T.title} pills={false} sub={T.sub} />
      <div className="flex max-w-[700px] flex-col gap-4">
        {!isTeam(me.data) || me.data.sample ? <Card><p>{P.beyond.teamOnly}</p></Card>
          : <Team owner={me.data.identity === "owner"} provider={me.data.identity} />}
      </div>
    </div>
  );
}
