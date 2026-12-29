import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getJson, postJson } from "@/lib/api";
import { isTeam, useMe } from "@/lib/queries";
import { W as F } from "@/pages/first-run/words";
import { Y } from "@/pages/setup/choices/words";
import { addressOf, change, nextWords as orderWords, useFacts, useOrder, type Order } from "@/pages/setup/order/state";
import { useToast } from "@/shell/toast";
import { Acts, BackToPassword, Options } from "./parts";
import { SetupPage } from "./setup-parts";
import { W } from "./setup-words";
import { carryOn, CHOICE, IC, inApp, keepPlace, skipAws, useAwsAccount, useIdentityCenter, usePress, useSignInChoice, type IdentityCenter, type SignInChoice } from "./state";
import { P } from "./words";

const C = W.choose;
/** How people are to sign in: with AWS, or the admin account only. */
type Way = "aws" | "password";

/** The button says what comes next: the tools, AWS sign-in on again, the first page about AWS, or the page a half-done setup is at. */
function nextWords(way: Way, now: SignInChoice, v?: IdentityCenter): string {
  if (way === "password") return W.tools;
  if (now.aws_ready && !now.on) return C.again;
  return v && carryOn(v) !== "/sign-in/how" ? P.beyond.carryOn : C.next;
}

/** order: in the first setup this only chooses; what was picked is done after "Check your choices" (setup/order/). */
function Ask({ now, owner, order }: { now: SignInChoice; owner: boolean; order?: Order }) {
  const kept = order?.choices ?? null, went = useLocation().state as { change?: boolean } | null;
  const [way, setWay] = useState<Way>((kept?.signin ?? now.choice) === "aws" ? "aws" : "password");
  const facts = useFacts(!!kept).data;
  const [asking, setAsking] = useState(false);
  const { busy, problem, press } = usePress();
  const ic = useIdentityCenter(), number = useAwsAccount().data?.number;
  const go = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const keep = async (choice: Way) => { const kept = await postJson<SignInChoice>(CHOICE, { choice }); qc.setQueryData(["signin-choice"], kept); return kept; };
  const chosen = async (signin: "admin" | "aws") => {
    await change(qc, { signin });
    keepPlace({ part: null });   // it was put off before: chosen again
    go("/first-run", { state: { moved: true } });   // where the setup stands says which page is next
  };
  const onward = () => press(async () => {
    if (kept && !(way === "password" && now.on)) { await chosen(way === "password" ? "admin" : "aws"); return; }
    if (way === "password") {
      if (now.on) { setAsking(true); return; }
      const kept = await skipAws();
      qc.setQueryData(["signin-choice"], kept);
      go(inApp(kept.next), kept.on ? { state: { awsOn: true } } : undefined);
      return;
    }
    if (now.aws_ready && !now.on) {   // it was set up and tested before: on again, with nothing to do over
      await keep("aws");
      toast(P.settings.isOn, "ok");
      go("/settings/sign-in");
      return;
    }
    if (!now.on) await keep("aws");   // nothing is switched on by it: the test comes first
    const v = await getJson<IdentityCenter>(IC);
    qc.setQueryData(["identity-center"], v);
    go(carryOn(v), { state: { moved: true } });
  });
  return (
    <SetupPage at="signin" title={C.title} lead={C.lead}>
        <Options<Way> name="si-way" label={C.title} value={way} onPick={setWay} options={(["password", "aws"] as const).map((w) => ({ value: w, title: C[w][0], body: C[w][1] }))} />
      {now.problem && <Problem tone="warn" error={new Error(now.problem)} />}
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={busy} onClick={() => void onward()}>{!kept ? nextWords(way, now, ic.data) : went?.change || (number && way === "password") ? orderWords(kept, number ? "account" : "signin", facts, went?.change) : number ? Y.next.signinAws : Y.next.account}</Button>
        {went?.change && <Button disabled={busy} onClick={() => go(addressOf("check"), { state: { moved: true } })}>{F.back}</Button>}</Acts>
      <BackToPassword open={asking} onOpenChange={setAsking} owner={owner} done={(c) => { if (kept) void press(() => chosen("admin")); else go(inApp(c.next)); }} />
    </SetupPage>
  );
}

/** How people sign in from now on: asked right after the admin account is made, and from Settings > Sign-in. */
export function ChoosePage() {
  const me = useMe();
  const team = isTeam(me.data) && !me.data?.sample;
  const choice = useSignInChoice(team), order = useOrder(team);
  if (choice.data?.from_settings) return <Navigate to="/settings/sign-in" replace />;
  if (team && choice.data && order.ready) return <Ask now={choice.data} owner={me.data?.identity === "owner"} order={order.open && !order.choices?.signin_fixed ? order : undefined} />;   // settled before: only Settings changes it, and that is this page then
  return (
    <SetupPage at="signin" title={C.title} lead={C.lead}>
      {me.error || choice.error ? <Problem error={me.error || choice.error} />
        : me.data && !team ? <Card><p>{P.beyond.teamOnly}</p></Card> : <Loading what={P.beyond.loading} />}
    </SetupPage>
  );
}
