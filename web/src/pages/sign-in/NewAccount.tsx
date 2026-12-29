import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Field, inputClass } from "@/components/blocks/form-kit";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError, postJson } from "@/lib/api";
import { useWaits } from "@/lib/one-window";
import { cn } from "@/lib/utils";
import { save } from "@/pages/first-run/ConnectAws";
import { AwsAccount, AwsSteps, createSteps, Download, openSteps } from "@/pages/setup/aws/AwsSteps";
import { stackIn, useAwsWay } from "@/pages/setup/aws/way";
import { ASKED, EMAIL, FILE_NAME, NEW_ACCOUNT, readNew, start, useNewAccount, type NewAccount, type NewPage } from "./new-account";
import { Acts, Said } from "./parts";
import { LINK, SetupPage } from "./setup-parts";
import { W } from "./setup-words";
import { keepPlace, usePress } from "./state";
import { fill, P } from "./words";

// A separate AWS account for Tidewater, one question a page: its name, its email address, and the file for AWS. The person makes the
// account in AWS; its link brings them back to /sign-in/new-account. Nothing here talks to AWS (tool_steps/new_account.py).

const N = W.apart;
/** What AWS takes as a name, as the server checks it. */
const goodName = (n: string) => n.length <= 50 && /^[ -~]+$/.test(n) && !n.includes("{{");
/** What one of these pages hands to the next (router state). */
interface Moved { moved?: boolean; name?: string; why?: string }
/** What each of the three pages gets. keep: takes the server's answer into the page's store. */
interface Here { now: NewAccount; go: (to: string, more?: Moved) => void; keep: (raw: unknown) => NewAccount }

const at = (page: NewPage) => "/first-run/" + page;

/** First page: what to call the new account. */
function Name({ now, go }: Here) {
  const known = (useLocation().state as Moved | null)?.name;
  const [name, setName] = useState(known ?? now.name);
  const [wrong, setWrong] = useState("");
  const next = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim(), bad = !n ? N.name.empty : goodName(n) ? "" : N.name.wrong;
    setWrong(bad);
    if (bad) document.getElementById("na-name")?.focus(); else go(at("new-account-email"), { name: n });
  };
  const leave = () => { keepPlace({ apart: null }); go(ASKED); };
  return (
    <SetupPage title={N.name.title} lead={N.name.lead}>
      <div id="na-name-plan"><Said tone="warn" title={N.name.plan[0]}>{N.name.plan[1]}</Said></div>
      <form className="flex flex-col gap-4" noValidate onSubmit={next}>
        <Card><Field label={N.name.label} id="na-name" error={wrong || undefined}>
          <input id="na-name" type="text" autoComplete="off" maxLength={50} value={name} aria-invalid={!!wrong || undefined}
            aria-describedby={wrong ? "na-name-err na-name-more na-name-plan" : "na-name-more na-name-plan"} className={inputClass(!!wrong)} onChange={(e) => { setName(e.target.value); setWrong(""); }} />
        </Field><p id="na-name-more" className="mt-2 text-caption text-muted">{N.name.help}</p></Card>
        <Acts><Button type="submit" variant="primary">{N.name.next}</Button><Button type="button" onClick={leave}>{P.common.back}</Button></Acts>
      </form>
      <p className="text-caption"><button type="button" className={LINK} onClick={leave}>{N.name.old}</button></p>
    </SetupPage>
  );
}

/** Second page: the email address the new account gets. */
function Email({ now, go, keep }: Here) {
  const name = (useLocation().state as Moved | null)?.name ?? now.name;
  const [email, setEmail] = useState(now.email);
  const [wrong, setWrong] = useState("");
  const [maybe, setMaybe] = useState(false);   // other answers, and AWS may have made the account with the first ones
  const { busy, problem, setProblem, press } = usePress();
  if (!name) return <Navigate to={at("new-account-name")} replace />;
  const send = (notMade = false) => press(async () => {
    const mail = email.trim();
    if (!EMAIL.test(mail)) { setWrong(N.email.wrong); document.getElementById("na-email")?.focus(); return; }
    // Once the file was handed out the answers are fixed: the same ones get the same file again, so no second account can be made.
    if (notMade || now.state !== "started" || mail !== now.email || name !== now.name) {
      if (notMade) keep(await postJson(NEW_ACCOUNT, { action: "not_made", input: {} }));
      let raw: unknown;
      try { raw = await postJson(NEW_ACCOUNT, { action: "save", input: { name, email: mail } }); } catch (e) {
        if (e instanceof ApiError && e.status === 409 && now.state === "started" && !notMade) setMaybe(true);
        throw e;
      }
      const said = (raw as { field_errors?: { name?: string; email?: string } }).field_errors;
      if (said?.email) { setWrong(said.email); return; }
      if (said?.name) throw new Error(said.name);
      keep(raw);
    }
    go(at("new-account-make"));
  });
  return (
    <SetupPage title={N.email.title} lead={N.email.lead}>
      <form className="flex flex-col gap-4" noValidate onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <Card><Field label={fill(N.email.label, { name })} id="na-email" error={wrong || undefined}>
          <input id="na-email" type="text" inputMode="email" autoComplete="off" value={email} aria-invalid={!!wrong || undefined}
            aria-describedby={wrong ? "na-email-err na-email-more" : "na-email-more"} className={inputClass(!!wrong)}
            onChange={(e) => { setEmail(e.target.value); setWrong(""); setMaybe(false); setProblem(null); }} />
        </Field><p id="na-email-more" className="mt-2 text-caption text-muted">{N.email.help}</p></Card>
        {problem != null && <Problem error={problem} />}
        <Acts>
          {maybe ? <Button type="button" disabled={busy} onClick={() => void send(true)}>{N.email.notMade}</Button> : <Button type="submit" variant="primary" disabled={busy}>{N.email.next}</Button>}
          <Button type="button" onClick={() => go(at("new-account-name"), { name })}>{P.common.back}</Button>
        </Acts>
      </form>
    </SetupPage>
  );
}

/** Third page: the file for AWS, and the account's number when AWS's link did not bring it. */
function Make({ now, go, keep }: Here) {
  const M = N.make;
  const why = (useLocation().state as Moved | null)?.why ?? "";
  const said = Object.hasOwn(M.why, why) ? M.why[why] : null;
  const [typing, setTyping] = useState(why === "unusable");
  const [number, setNumber] = useState("");
  const [wrong, setWrong] = useState("");
  const { busy, problem, press } = usePress();
  const qc = useQueryClient(), has = now.state === "started";   // once the file was handed out
  useWaits("new-account", has);   // AWS brought the person back: this window goes on
  const get = () => press(async () => { await save.file(NEW_ACCOUNT + "/file", FILE_NAME); await qc.invalidateQueries({ queryKey: ["new-account"] }); });
  const at1 = stackIn(now.upload) ?? { region: "us-east-1", stack: "tidewater-new-account" };
  const way = useAwsWay({ page: "create-stack", ...at1, plain: now.upload });
  const use = (e: FormEvent) => {
    e.preventDefault();
    void press(async () => {
      const raw = await postJson(NEW_ACCOUNT, { action: "have", input: { account: number } });
      const bad = (raw as { field_errors?: { account?: string } }).field_errors?.account;
      if (bad) { setWrong(bad); document.getElementById("na-number")?.focus(); return; }
      const made = readNew(raw);
      go(start(made));   // away first: this page says something else once the account is there
      keep(raw);
    });
  };
  return (
    <SetupPage title={M.title} lead={M.lead} help="new-account"
      above={said && <Said tone="warn" alert title={said[0]}>{said[1]}</Said>}>
      <AwsSteps account={<AwsAccount number={null} main />} undo={M.note}
        steps={[...openSteps(way, { page: "create-stack", account: null, mainAccount: true }), ...createSteps({ ...at1, tick: false, row: "BackToTidewater", wait: "a few minutes",
          file: <Download words={M.download} again={M.again} has={has} busy={busy} get={() => void get()} /> })]} />
      <Acts>
        <Button onClick={() => go(at("new-account-email"))}>{P.common.back}</Button>
      </Acts>
      <p className="flex flex-wrap gap-x-5 gap-y-2 text-caption">
        {!typing && <button type="button" className={LINK} onClick={() => setTyping(true)}>{M.stuck}</button>}
      </p>
      {typing && (
        <form noValidate onSubmit={use}><Card>
          <Field label={W.account.label} id="na-number" error={wrong || undefined}>
            <input id="na-number" type="text" inputMode="numeric" autoComplete="off" dir="ltr" placeholder="7777 8888 9999" value={number} aria-invalid={!!wrong || undefined}
              aria-describedby={wrong ? "na-number-err na-number-more" : "na-number-more"} className={cn(inputClass(!!wrong), "font-mono")}
              onChange={(e) => { setNumber(e.target.value); setWrong(""); }} />
          </Field><p id="na-number-more" className="mb-3 mt-2 text-caption text-muted">{M.number}</p>
          <Button type="submit" disabled={busy}>{M.use}</Button></Card></form>)}
      {problem != null && <Problem error={problem} />}
    </SetupPage>
  );
}

/** One of the three pages. */
export function NewAccountPage({ page }: { page: NewPage }) {
  const q = useNewAccount();
  const qc = useQueryClient();
  const nav = useNavigate();
  if (!q.data) return q.error ? <ReadProblem error={q.error} again={q.refetch} asking={q.isFetching} /> : <Loading what={P.beyond.loading} />;
  const now = q.data;
  const here: Here = { now, go: (to, more) => nav(to, { state: { moved: true, ...more } }),
    keep: (raw) => { const n = readNew(raw); qc.setQueryData(["new-account"], (was?: NewAccount) => ({ ...n, upload: n.upload || was?.upload || "" })); void qc.invalidateQueries({ queryKey: ["new-account"] }); return n; } };
  if (now.state === "made") return <Navigate to={start(now)} replace />;
  if (!now.offered) return <Navigate to={ASKED} replace />;
  if (page === "new-account-name") return <Name {...here} />;
  if (page === "new-account-email" || (now.state !== "started" && now.state !== "named")) return page === "new-account-email" ? <Email {...here} /> : <Navigate to={at("new-account-email")} replace />;
  return <Make {...here} />;
}

/** /sign-in/new-account: where AWS's link comes back to. On to the page that asked for the account, or back to the one with the way out; the end of
 *  the address says why a number was not kept. */
export function BackFromNewAccount() {
  const q = useNewAccount();
  const [why] = useState(() => window.location.hash.slice(1));
  const asked = useRef(false);
  useEffect(() => { if (!asked.current) { asked.current = true; void q.refetch(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.isFetching || !asked.current) return <Loading what={P.beyond.loading} />;
  if (q.data?.state === "made") return <Navigate to={start(q.data)} replace />;
  if (!q.data?.offered) return <Navigate to={ASKED} replace />;
  keepPlace({ apart: "tools" });
  return <Navigate to={at("new-account-make")} state={{ moved: true, why }} replace />;
}
