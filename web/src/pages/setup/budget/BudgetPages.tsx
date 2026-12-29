import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { AccountNumber, inFours, withNumbers } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/components/ui/page-title";
import { useWaits } from "@/lib/one-window";
import { isTeam, useMe } from "@/lib/queries";
import { save } from "@/lib/save";
import { Acts, Said } from "@/pages/sign-in/parts";
import { AwsAccount, AwsSteps, createSteps, Download, openSteps } from "@/pages/setup/aws/AwsSteps";
import { NextButton } from "@/pages/setup/aws/turn";
import { stackIn, useAwsWay } from "@/pages/setup/aws/way";
import { usePress } from "@/pages/sign-in/state";
import { W } from "@/pages/first-run/words";
import { HelpPair, type HelpPage } from "@/pages/setup/HelpPair";
import { SetupFrame } from "@/pages/setup/SetupFrame";
import { useConfirmSteps } from "./ConfirmSteps";
import { act, amountOf, BUDGET, dollars, FILE_NAME, fromSetup, LAST_PAGE, linkBack, PAGES, SETTINGS, useBudget, type AfterTool, type Budget } from "./state";
import { B, cantRead } from "./words";

// The monthly budget's pages outside Settings. The console's own (Settings, Budget): create it on AWS, then confirm the email address. Nothing is
// looked up in AWS: the link back, or the person's press on Next, says that it is there.
// Ledger's: confirm the email address, and what is said when the budget is not there or can't be read. The amount and the addresses are chosen with
// everything else (setup/ledger/). A visit to AWS ("aws") is then only for a Ledger that says that its budget needs a file of its own.
// The addresses of the pages from before lead on to the end of the setup, or to Settings, Budget.

/** The one address of a page: /setup/budget/<page>. */
const pageOf = (path: string) => path.slice(PAGES.length).replace(/^\/+|\/+$/g, "");

interface Here { d: Budget; /** The first setup goes on after these pages. */ more: boolean; leave: () => void; go: (page: string) => void }

/** The frame of these pages, with the title and its help. */
const Page = ({ title, lead, help, above, children }: { title: string; lead?: ReactNode; help?: HelpPage; above?: ReactNode; children: ReactNode }) => (
  <SetupFrame at="manage" above={above}>
    <div className="flex flex-col gap-4">
      {/* The window is at its top already: `go` below sees to that. */}
      <PageTitle title={title} lead={lead} beside={help && <HelpPair page={help} />} top={false} />
      {children}
    </div>
  </SetupFrame>
);

/** The way out: to the end of the setup, or to Home. */
const Onward = ({ here, main }: { here: Here; main?: boolean }) => <Button variant={main ? "primary" : "default"} onClick={here.leave}>{here.more ? W.continue : B.confirm.done}</Button>;

/** The visit to AWS, for a budget with a file and a stack of its own. */
function OnAws({ here }: { here: Here }) {
  const { d, go } = here, nav = useNavigate();
  useWaits("budget", true);
  const { busy, problem, press } = usePress();
  const qc = useQueryClient();
  const [has, setHas] = useState(false);
  const at = stackIn(d.upload) ?? { region: "us-east-1", stack: d.stack };
  const way = useAwsWay({ page: "create-stack", ...at, account: d.account, plain: d.upload });
  const get = () => void press(async () => { await save.file(BUDGET + "/file", d.own_file || FILE_NAME); setHas(true); });
  const next = () => void press(async () => {
    if (d.ledger) go((await act(qc, "check")).look === "not_found" ? "missing" : "confirm");
    else { await act(qc, "made"); go("confirm"); }
  });
  return (
    <Page title={B.aws.title} lead={B.aws.lead} help="budget-make">
      <AwsSteps account={<AwsAccount number={d.account} name={d.account_name} />} undo={B.aws.note(at.stack)} steps={[...openSteps(way, { page: "create-stack", account: d.account }),
        ...createSteps({ ...at, tick: false, ...(d.ledger ? { row: "" } : { row: "BackToTidewater", wait: "about a minute" }), file: <Download words={B.aws.download} again={B.aws.again} has={has} busy={busy} get={get} /> })]} />
      {problem != null && <Problem error={problem} />}
      <Acts><NextButton waits={!has} disabled={busy || !has} onClick={next}>{B.aws.next}</NextButton>{!d.ledger && <Button disabled={busy} onClick={() => nav(SETTINGS)}>{W.back}</Button>}</Acts>
    </Page>
  );
}

/** Not found, or it can't be read: never one for the other. One that can't be read may well be there, so it is not created again. */
function Missing({ here }: { here: Here }) {
  const { d, go } = here;
  const { busy, problem, press } = usePress();
  const qc = useQueryClient();
  const N = B.missing, S = B.settings;
  const no = d.look !== "not_found";
  const check = () => press(async () => { if ((await act(qc, "check")).look === "found") go("confirm"); });
  return (
    <Page title={no ? S.title : N.title} help="budget-make">
      {no ? <Said tone="warn" title={cantRead(d).title} alert>{cantRead(d).text}</Said>
        : <Said tone="warn" title={withNumbers(N.box(d.account ? inFours(d.account) : ""))} alert>{N.line}</Said>}
      <Acts><Button variant="primary" disabled={busy} onClick={() => void check()}>{N.check}</Button>{!no && !!d.own_file && <Button onClick={() => go("aws")}>{N.create}</Button>}<Onward here={here} /></Acts>
      {problem != null && <Problem error={problem} />}
    </Page>
  );
}

/** With Ledger "The budget is on" is said only when AWS was read and has it. When it can't be read, the email still has to be confirmed. */
function ConfirmEmail({ here }: { here: Here }) {
  const { d } = here, C = B.confirm;
  const amount = d.budget?.amount ?? amountOf(d.amount), to = d.budget?.emails ?? d.emails, steps = useConfirmSteps(to, d.account);
  return (
    <Page title={C.title} lead={C.lead} help="budget-confirm" above={!d.ledger || d.look === "found"
      ? <Said tone="ok" title={C.on}>{amount > 0 && (d.account ? <>{C.onLine(dollars(amount))}<AccountNumber number={d.account} size="box" /></> : C.onPlain(dollars(amount)))}</Said>
      : <Said tone="warn" title={cantRead(d).title}>{d.look_problem} {B.settings.itself}</Said>}>
      <AwsSteps label={C.label} account={<AwsAccount number={d.account} name={d.account_name} />} steps={steps} />
      <Acts>{d.ledger ? <Onward here={here} main /> : <Ready />}</Acts>
    </Page>
  );
}

/** Out of the console's own budget: to Settings, Budget, or to the first setup's last page for whoever came from there. */
function Ready() {
  const nav = useNavigate();
  const done = () => { const from = fromSetup.now(); fromSetup.forget(); nav(from ? LAST_PAGE : SETTINGS, from ? { state: { moved: true, justOn: from.just } } : undefined); };
  return <Button variant="primary" onClick={done}>{B.confirm.ready}</Button>;
}

/** Back from AWS for someone who had to sign in first, with this budget's own key: AWS's link is opened once more. */
function LinkAgain({ k }: { k: string }) {
  useEffect(() => { linkBack.again(k); }, [k]);
  return <SetupFrame at="manage"><Loading what="the page" /></SetupFrame>;
}

/** The same with Ledger, whose link has no key: the look the link itself makes for everyone else. Once. */
function Back() {
  const qc = useQueryClient();
  const go = useNavigate();
  const asked = useRef(false);
  const { problem, press } = usePress();
  const look = () => press(async () => { go(PAGES + ((await act(qc, "check")).look === "found" ? "/confirm" : "/missing"), { replace: true }); });
  useEffect(() => { if (!asked.current) { asked.current = true; void look(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <SetupFrame at="manage">
      {problem == null ? <Loading what="the page" /> : <><Problem error={problem} /><Acts><Button variant="primary" onClick={() => void look()}>{B.missing.check}</Button></Acts></>}
    </SetupFrame>
  );
}

/** Picks the page for the address, or leads on when that page has nothing to say. */
export function BudgetPages() {
  const me = useMe();
  const q = useBudget();
  const { pathname, search, state } = useLocation();
  const page = pageOf(pathname);
  const nav = useNavigate();
  const d = q.data;
  const after = (state as { after?: AfterTool } | null)?.after;   // handed on from page to page
  const out = after?.end ? { to: LAST_PAGE, state: { moved: true, justOn: after.end } } : { to: "/" };
  if (me.isPending || (q.isPending && q.fetchStatus !== "idle")) return <SetupFrame at="manage"><Loading what="the page" /></SetupFrame>;
  if (q.isError && !d) return <SetupFrame at="manage"><Problem error={q.error} /></SetupFrame>;
  const k = new URLSearchParams(search).get("key");
  if (page === "back" && d && k) return <LinkAgain k={k} />;
  if (page === "back" && d?.ledger) return <Back />;   // the look itself says whether there is one
  const here: Here = { d: d!, more: !!after?.end, leave: () => nav(out.to, { state: out.state }), go: (to) => { window.scrollTo?.(0, 0); nav(`${PAGES}/${to}`, { state: { moved: true, after } }); } };
  const to = (p: string) => <Navigate to={`${PAGES}/${p}`} replace state={{ after }} />;
  const on = d?.state === "on";
  if (d?.offered && !d.ledger) {
    if (page === "confirm" && on) return <ConfirmEmail here={here} />;
    if (page === "aws" && d.state !== "off") return on ? to("confirm") : <OnAws here={here} />;
    return <Navigate to={SETTINGS} replace />;
  }
  if (d?.offered) switch (page) {
    case "missing": return on && d.look === "found" ? to("confirm") : <Missing here={here} />;
    case "confirm": return <ConfirmEmail here={here} />;
    case "aws": if (d.own_file) return on && d.look === "found" ? to("confirm") : <OnAws here={here} />; break;
  }
  // No budget was chosen, or the page is one from before: the setup goes on after them.
  return after?.end || !isTeam(me.data) ? <Navigate {...out} replace /> : <Navigate to={LAST_PAGE} replace />;
}
