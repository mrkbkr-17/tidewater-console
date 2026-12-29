import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { AccountNames } from "@/components/ui/account-names";
import { AccountNumber } from "@/components/ui/account-number";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";
import { ConnectAws } from "@/pages/first-run/ConnectAws";
import { Rows } from "@/pages/first-run/connect-parts";
import { StepPanel, type StepReply } from "@/pages/first-run/FirstRun";
import { LEFT, SkipForNow } from "@/pages/first-run/Nudge";
import { asksSetup, CONNECT_STEP, useFirstRun, type FirstRunState, type Step } from "@/pages/first-run/state";
import { W } from "@/pages/first-run/words";
import { CHOICES_KEY } from "@/pages/setup/choices/state";
import { ManageProvider } from "@/pages/setup/aws/manage";
import { keepSetup } from "@/pages/setup/kept";
import { Ready } from "@/pages/setup/order/LastPart";
import { prepare, type Want } from "@/pages/setup/order/prepare";
import { AwsOnBox } from "@/pages/setup/AwsOnBox";
import { act, LAST_PAGE as ON, PAGES } from "@/pages/setup/budget/state";
import { useEndWords, useOpenTidewater } from "@/pages/setup/end";
import { SetupFrame, useStep, useWayOut } from "@/pages/setup/SetupFrame";
import { Acts, Labelled, Said } from "@/pages/sign-in/parts";
import { OldStack } from "@/pages/tool-page/OldStack";
import { LINK } from "@/pages/sign-in/setup-parts";
import { W as S } from "@/pages/sign-in/setup-words";
import { isAccount, useAwsAccount, usePress } from "@/pages/sign-in/state";
import { RemoveStack, testRows, type Told } from "./account";
import { OwnPage } from "./OwnPage";
import { onePress, Title } from "./parts";
import { offers, saveTools, stepOf, TOOLS_KEY, useSetupTools, type Chosen, type Offer, type SetupTools } from "./state";
import { LEDGER } from "@/lib/ledger";
import { NoCostsYet, useLedgerCosts } from "@/pages/setup/ledger/LastPage";
import { L } from "@/pages/setup/ledger/words";
import { T } from "./words";

// The tools part of the first setup: choose your tools, three short pages for each, and what is on. It lives at /first-run:
//   #start                    which tools (where the sign-in part leads)
//   ?step=<next>/<its step>   turning that one on
//   #on, or no more           what is on, and the next one
// Any other address, a tool that is not the next one (Settings, Connect again), and a server that keeps no choice: the pages of before.

const START = "/first-run#start";
/** The mark of the page that says what is on. */
export const ON_PAGE = "#on";
const stepAt = (o: Offer, hash = "") => `/first-run?step=${encodeURIComponent(o.id)}/${o.step}${hash}`;
/** The tool that was just turned on, for the page after (router state). */
export interface JustOn extends Told { id: string; line?: string; /** What each tool that was turned on in this setup found, by id. */ lines?: Record<string, string>; /** In the first setup, not later. */ first?: boolean }

/** In the new order (setup/order/): what was confirmed for a tool, and the way back to "Check your choices". */
export interface ChosenFirst { want: (tool: string) => Want | undefined; back: () => void; /** The first setup, not a tool that is added later. */ first: boolean; /** The chosen tools that are still being installed, by name, and the page where that is seen. */ coming?: string[]; toCome?: (just?: JustOn) => void }

/** The tools part of the first setup: which tool is turned on now, or what is on. today: the pages of before, where this part does not apply. */
export function ToolsPart({ today, chosen }: { today: ReactNode; chosen?: ChosenFirst }) {
  const me = useMe();
  const here = useLocation();
  const asks = asksSetup(me.data);
  const said = useSetupTools(asks);
  const plugins = usePlugins(me.data);
  const run = useFirstRun(asks);
  const chooses = useRef(false);   // the person came to choose, also when that part was over before
  const open = useRef<string | null>(null);   // the tool being turned on: its page stays until it leads on, also when the choice kept here moves first
  // Waited for once only: a page below asks again for what could not be read, and "Loading" in its place would start it all over, for ever.
  const ready = useRef(false);
  const knows = said.data?.picked !== undefined;
  if (!said.isPending && !(knows && (plugins.isPending || run.isPending))) ready.current = true;
  if (asks && !ready.current) return <main className="p-6"><Loading what={W.loading} /></main>;
  if (!asks || !said.data || !knows || !plugins.data || run.data?.phase === "setup-code" || run.data?.phase === "owner") return today;
  const all = offers(plugins.data.plugins, said.data, run.data);
  // Over, and a chosen tool was disconnected since: it is connected again on the pages of before, as every other tool is.
  if (here.hash === "#start" || chosen) chooses.current = true;
  const next = said.data.first_setup !== false || chooses.current ? all.find((o) => o.id === said.data.next) : undefined;
  const named = new URLSearchParams(here.search).get("step");
  const back = here.hash === "#confirm" || here.hash === "#other-account" || here.hash.startsWith("#paste");   // from AWS's link
  // Back by AWS's link the tool it is for goes on here, also when the choice moved on since.
  const came = back ? all.find((o) => !o.on && named === `${o.id}/${o.step}`) : undefined;
  if (named && (came || (next && named === `${next.id}/${next.step}`))) open.current = named;
  else if (named !== open.current) open.current = null;
  const only = all.length === 1 && plugins.data.registered?.length === 1;   // no other tool is installed, also not one that is starting or not answering
  let page: ReactNode;
  if (!all.length) return today;
  if (here.hash === "#start") page = all.every((o) => o.on) ? <Navigate to="/" replace state={here.state} /> : <PickTools all={all} said={said.data} only={only} />;
  else if (here.hash === "#on") page = <WhatIsOn all={all} said={said.data} full={!!chosen} coming={chosen?.coming} toCome={chosen?.toCome} />;
  else if (named) {
    const tool = all.find((o) => open.current === `${o.id}/${o.step}`);
    // Skipped before anything was picked, and "Finish setup" on Home: the question comes before any tool's pages.
    if (!tool && !back && said.data.picked === null && said.data.first_setup !== false && all.some((o) => !o.on && named === `${o.id}/${o.step}`) && !all.some((o) => o.on))
      return <Navigate to={START} replace state={here.state} />;
    if (!tool) return today;
    const want = back ? undefined : chosen?.want(tool.id), just = (here.state as { justOn?: JustOn } | null)?.justOn, was = just && all.find((o) => o.id === just.id), picks = (said.data.picked ?? []).flatMap((id) => all.filter((o) => o.id === id));
    const tools = said.data.tools, on = <ManageProvider key={named} value={{ first: said.data.first_setup !== false && chosen?.first !== false, id: tool.id, tools: [...picks.map((o) => ({ id: o.id, name: o.name, on: o.on || o.id === just?.id })), ...(chosen?.coming ?? []).map((name) => ({ id: name, name, on: false }))],
      just: just && was && was.id !== tool.id ? { name: was.name, found: just.lines?.[was.id], more: <>{<OldStack stack={tools?.[was.id]?.old_stack} name={was.name} />}{just.left && <RemoveStack left={just.left} last />}</> } : undefined }}>
      <TurnOn tool={tool} said={said.data} run={run.data} chosen={chosen} want={want} /></ManageProvider>;
    page = want && !tool.own ? <Prepared key={named} tool={tool} want={want}>{on}</Prepared> : on;
  } else if (!next) {
    // Never asked, and nothing is on yet: the question, also when the person comes back later.
    if (said.data.picked !== null || said.data.first_setup === false || back || all.some((o) => o.on)) return today;
    page = <Navigate to={START} replace state={here.state} />;   // its own address, so the browser's Back from a tool leads to it
  }
  else page = back || !all.some((o) => o.on) ? <Navigate to={stepAt(next, here.hash)} replace /> : <WhatIsOn all={all} said={said.data} full={!!chosen} coming={chosen?.coming} toCome={chosen?.toCome} />;
  return <SetupFrame at={here.hash === "#start" ? "tools" : "manage"} home={"/" + LEFT} above={<AwsOnBox />}><div onClickCapture={onePress}>{page}</div></SetupFrame>;
}

/** Keeps the choice on the server, and here. */
function useChoose() {
  const qc = useQueryClient();
  return async (chosen: Chosen, on?: string) => {
    const kept = await saveTools(chosen);
    qc.setQueryData<SetupTools>(TOOLS_KEY, (old) => ({ ...old, ...chosen, ...(Array.isArray(kept?.picked) ? kept : {}),
      tools: { ...old?.tools, ...(on ? { [on]: { ...old?.tools?.[on], on: true } } : {}) } }));
  };
}

/** Nothing is ticked beforehand. The tools follow in the order they were ticked, and the button names the first. "Skip for now" sends
 *  nothing: the question stays, Home says that setup is not finished, and "Finish setup" opens this page again. */
function PickTools({ all, said, only }: { all: Offer[]; said: SetupTools; only: boolean }) {
  const go = useNavigate();
  const choose = useChoose();
  const { busy, problem, press } = usePress();
  const free = all.filter((o) => !o.on);
  const [picks, setPicks] = useState(() => (said.picked ?? []).filter((id) => free.some((o) => o.id === id)));   // Back from a tool: as they were ticked
  const first = free.find((o) => o.id === picks[0]);
  const next = () => press(async () => {
    await choose({ picked: [...(said.picked ?? []).filter((id) => all.some((o) => o.on && o.id === id)), ...picks], next: first!.id });
    go(stepAt(first!), { state: { moved: true } });
  });
  return (
    <div className="flex flex-col gap-4">
      <Title title={T.pick.title} lead={only ? T.pick.only(all[0].name) : all.length > 1 ? T.pick.lead : undefined} />
      <Card><div role="group" aria-label={T.pick.title} className="flex flex-col gap-2">
        {all.map((o) => {
          const on = o.on || picks.includes(o.id);
          return (
            <label key={o.id} className={cn("flex gap-2.5 rounded-tile border px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent",
              o.on ? "border-line" : on ? "cursor-pointer border-accent bg-accent-soft" : "cursor-pointer border-line hover:border-accent/50")}>
              <input type="checkbox" checked={on} disabled={o.on || busy} aria-label={o.name} aria-describedby={o.line ? `tool-${o.id}` : undefined}
                onChange={(e) => setPicks((p) => (e.target.checked ? [...p, o.id] : p.filter((x) => x !== o.id)))} className="mt-0.5 size-4 shrink-0 accent-accent-solid outline-none" />
              <span className="min-w-0 flex-1"><b className="block font-semibold">{o.name}</b>{o.line && <span id={`tool-${o.id}`} className="block text-[12.5px] text-muted">{o.line}</span>}</span>
              {o.on && <span className="self-center"><StatusPill tone="ok">{T.on.pills.on}</StatusPill></span>}
            </label>
          );
        })}
      </div></Card>
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={busy || !first} onClick={() => void next()}>{first ? T.next(first.name) : S.tools}</Button></Acts>
      <p className="text-caption"><SkipForNow className={LINK} /></p>
    </div>
  );
}

/** What was confirmed is told to the tool's step first, once; its pages then start at "Confirm on AWS". */
function Prepared({ tool, want, children }: { tool: Offer; want: Want; children: ReactNode }) {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const { problem, press } = usePress();
  const run = () => press(async () => {
    await prepare(tool, want);
    qc.removeQueries({ queryKey: ["first-run-step", tool.id, tool.step] });
    setReady(true);
  });
  const asked = useRef(false);
  useEffect(() => { if (!asked.current) { asked.current = true; void run(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return ready ? <>{children}</> : problem != null ? <ReadProblem error={problem} again={run} asking={false} /> : <Loading what={W.loading} />;
}

/** What each tool found and what S3's test showed, for the last page: the tools are turned on one after the other. Kept for this window, as AWS's
 *  link back loads the page anew each time (lib/one-window.ts). */
const FOUND = "tw_setup_found";
/** What the tools found so far, by tool id, and S3's test results. */
type Found = { lines: Record<string, string>; checks?: JustOn["checks"] };
/** Reads that back; nothing kept, or something unreadable, is an empty one. */
function foundSoFar(): Found {
  try {
    const d = JSON.parse(sessionStorage.getItem(FOUND) ?? "null") as Partial<Found> | null;
    return { lines: d?.lines && typeof d.lines === "object" ? d.lines : {}, ...(Array.isArray(d?.checks) ? { checks: d.checks } : {}) };
  } catch { return { lines: {} }; }
}
const keepFound = (f: Found) => { try { sessionStorage.setItem(FOUND, JSON.stringify(f)); } catch { /* the last page then names the tools alone */ } };
/** A tool's own summary, cut to its first sentence: the rest is on the tool's page. */
const firstSentence = (s?: string) => s?.match(/^.*?[.!](?=\s|$)/s)?.[0] ?? s;

/** Turns one tool on, by its own step or page. Once it is on, the next tool is kept as the one to do and the page leads there. */
function TurnOn({ tool, said, run, chosen, want }: { tool: Offer; said: SetupTools; run?: FirstRunState; chosen?: ChosenFirst; want?: Want }) {
  const go = useNavigate();
  const qc = useQueryClient();
  const choose = useChoose();
  const account = useAwsAccount();
  const [state, setState] = useState<Step["state"]>("pending");
  const [step] = useState(() => stepOf(tool, run));   // as it was when this page opened: a list read again moves nobody
  const [first] = useState(() => said.first_setup !== false || !!chosen?.first);   // likewise: with the last tool on, the server says it is over. With AWS sign-in still to come `said` has not begun, so the choices say it
  const { problem, press } = usePress();
  const told = useRef(false);
  const back = chosen?.back ?? (() => go(START, { state: { moved: true } }));
  const done = (on: JustOn) => press(async () => {
    for (const key of [["first-run"], ["plugins"], ["tool-states"], ["budget"], ["signin-choice"], CHOICES_KEY]) void qc.invalidateQueries({ queryKey: key });
    const before = foundSoFar(), line = on.found ? T.on.found(on.found) : on.line, lines = { ...before.lines, ...(line ? { [tool.id]: line } : {}) }, checks = on.checks ?? before.checks;
    keepFound({ lines, checks });
    on = { ...on, lines, ...(first ? { checks } : {}) };
    const picked = said.picked ?? [];
    await choose({ picked, next: picked.find((id) => id !== tool.id && said.tools?.[id]?.on !== true) ?? null }, tool.id);
    // Ledger with budget warnings: whether AWS has the budget is looked up now, and its email is to be confirmed. The setup goes on after that.
    const budget = tool.id === LEDGER ? await act(qc, "check").catch(() => null) : null;
    if (budget?.ledger && budget.emails.length) keepSetup({ budget: "mail" });   // Home reminds of the email until it is confirmed
    if (budget?.ledger && budget.look === "not_found") go(PAGES + (budget.own_file ? "/aws" : "/missing"), { state: { moved: true, after: { id: tool.id, end: { ...on, first } } } });
    else go(ON, { state: { moved: true, justOn: { ...on, first } } });
  });
  if (account.isPending) return <Loading what={W.loading} />;
  const kept = account.data?.number;
  const number = isAccount(kept) ? kept : null;
  const after = (r: StepReply) => {
    if (r.step.state === "done") {
      if (told.current) return;   // the step, forgotten below and read again by the page that is still there, says so once more: without this, round and round
      told.current = true;
      qc.removeQueries({ queryKey: ["first-run-step", tool.id, tool.step] });
      void done({ id: tool.id, account: r.answer?.view.values?.account, line: firstSentence(r.answer?.view.lead) });
    } else setState(r.step.state);
  };
  // Its page and its step can both say that it is on: whichever is first leads on.
  const byPage = <OwnPage tool={tool.id} want={want} back={back} onward={async (id) => { if (told.current) return; told.current = true; await done({ id: tool.id, account: id }); }} />;
  return (
    <div className="flex flex-col gap-4">
      {problem != null && <Problem error={problem} />}
      {tool.step === CONNECT_STEP
        ? <ConnectAws step={step} short={{ back, chosen: !!chosen }} onStep={(_, t) => void done({ ...t, id: tool.id, account: t.account ?? number ?? undefined })} />
        : tool.own ? byPage
        : <StepPanel setup before={chosen?.back} linked={tool.page} ownPage={tool.page ? byPage : undefined} step={{ ...step, state }} wanted={false} back={back} onward={() => go(ON)} again={() => {}} after={after} />}
    </div>
  );
}

/** What is on after a tool was connected: straight on to the next one, or the setup's last page. */
function WhatIsOn({ all, said, full, coming = [], toCome }: { all: Offer[]; said: SetupTools; /** The last page shows everything that was chosen. */ full: boolean; coming?: string[]; toCome?: (just?: JustOn) => void }) {
  const go = useNavigate();
  const { justOn: just, later } = (useLocation().state ?? {}) as { justOn?: JustOn; /** "Finish later" was pressed. */ later?: boolean };
  const it = all.find((o) => o.id === just?.id);
  const isOn = (o: Offer) => o.on || o === it;
  const picked = (o: Offer) => !!said.picked?.includes(o.id);
  const waiting = (said.picked ?? []).flatMap((id) => all.filter((o) => o.id === id && !isOn(o)));   // as they were ticked
  const ready = waiting.find((o) => o.id === said.next) ?? waiting[0];
  const next = ready ?? (coming.length ? { id: "", name: coming[0] } : undefined);   // the next one is still being installed: its page says how far
  const choose = useChoose();
  const open = useOpenTidewater();
  const ended = full && (later || (!next && just?.first !== false)), last = !next || !!later;   // a tool that is added later has its own last page
  useStep("ready", last);
  useWayOut(open, last);
  const { busy, problem, press } = usePress();
  const on = () => press(async () => {
    if (!ready) { toCome?.(just); return; }
    if (said.next !== ready.id) await choose({ picked: said.picked ?? [], next: ready.id });
    go(stepAt(ready), { replace: true, state: { moved: true, justOn: just } });
  });
  // Right on to the next tool: its page says which one was just turned on.
  const onward = !!next && !later, led = useRef(false);
  useEffect(() => { if (onward && !led.current) { led.current = true; void on(); } }, [onward]); // eslint-disable-line react-hooks/exhaustive-deps
  const P = T.on.pills;
  const costs = useLedgerCosts(all, isOn);
  const end = useEndWords(!next);
  const what = just?.line && <span className="block">{just.line}</span>, where = it && <>{full && what}{isAccount(just?.account) && <>{it.id === LEDGER && costs !== undefined ? costs ? L.on.costs : L.on.budget : full && all.some((o) => o.on && o !== it) ? <AccountNames>{T.on.like}</AccountNames> : T.on.account[0]}<AccountNumber number={just.account} size="box" /></>}{just?.found && T.on.found(just.found)}{!full && what}</>;
  const told = isAccount(just?.account) || !!just?.found || !!just?.line;
  if (ended) {
    const on = all.filter(isOn), old = it && <OldStack stack={said.tools?.[it.id]?.old_stack} name={it.name} />, left = just?.left && <RemoveStack left={just.left} last />;
    return <Ready on={on} just={just} waits={[...waiting.map((o) => o.name), ...coming]}>{old}{!!just?.checks?.length && <Labelled label={T.on.showed}><Rows label={T.on.showed} rows={testRows(just.checks)} /></Labelled>}
      <p className="text-caption text-muted">{T.on.undo}</p>{costs && <NoCostsYet account={isAccount(just?.account) && it?.id === LEDGER ? just.account : null} />}{left}</Ready>;
  }
  if (next) return problem != null ? <ReadProblem error={problem} again={() => void on()} asking={busy} /> : <Loading what={W.loading} />;
  return (
    <div className="flex flex-col gap-[18px]">
      <Title title={it ? T.on.title(it.name) : W.doneTitle} />
      {it && told && <div role="status" className="rounded-tile bg-ok-soft px-4 py-3 text-ok">{where}</div>}
      {it && <OldStack stack={said.tools?.[it.id]?.old_stack} name={it.name} />}
      {!full && <Card><ul className="flex flex-col">{all.map((o) => (
        <li key={o.id} className="flex items-center justify-between gap-3 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0"><b className="font-semibold">{o.name}</b>
          <StatusPill tone={isOn(o) ? "ok" : "muted"}>{isOn(o) ? P.on : picked(o) ? P.later : P.no}</StatusPill></li>))}</ul></Card>}
      {!!just?.checks?.length && <><Labelled label={T.on.showed}><Rows label={T.on.showed} rows={testRows(just.checks)} /></Labelled>
        <p className="text-caption text-muted">{T.on.undo}</p></>}
      {/* A tool that is added later has its own page, and nothing of the others on it. */}
      {costs && (!full || !it || it.id === LEDGER) && <NoCostsYet account={isAccount(just?.account) && it?.id === LEDGER ? just.account : null} />}
      {(!full || (end.above && !it)) && <Said tone="ok" title={T.on.ready}>{end.above}</Said>}
      <Acts><Button variant="primary" onClick={open}>{end.button}</Button></Acts>{end.under && <p className="text-caption text-muted">{end.under}</p>}
      {just?.left && <RemoveStack left={just.left} last />}
    </div>
  );
}
