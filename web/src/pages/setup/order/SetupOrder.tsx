import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { ApiError, getJson, postJson } from "@/lib/api";
import { LEFT } from "@/pages/first-run/Nudge";
import { W } from "@/pages/first-run/words";
import { CheckChoices } from "@/pages/setup/choices/CheckChoices";
import { aboutAnswers, answersFor, AnswerLines, answersWrong } from "@/pages/setup/choices/LevelAsks";
import { CHOICES_KEY, confirmChoices, leaveOut } from "@/pages/setup/choices/state";
import { Y } from "@/pages/setup/choices/words";
import { AddTool, ChooseTools, InstallTools } from "@/pages/setup/install";
import { InstallCard, UnderTitle } from "@/pages/setup/install/InstallCard";
import { useInstalling } from "@/pages/setup/install/progress";
import { I } from "@/pages/setup/install/words";
import { M } from "@/pages/setup/aws/manage";
import type { JustOn } from "@/pages/setup/tools/ToolsPart";
import { FinishLater } from "./later";
import { useOpenTidewater } from "@/pages/setup/end";
import { AccountPage } from "@/pages/setup/AccountPage";
import type { PathPage } from "@/pages/setup/path";
import { SetupFrame, useWayOut } from "@/pages/setup/SetupFrame";
import { onePress, Title } from "@/pages/setup/tools/parts";
import { saveTools, TOOLS_KEY, type SetupTools } from "@/pages/setup/tools/state";
import { ON_PAGE, ToolsPart } from "@/pages/setup/tools/ToolsPart";
import { T } from "@/pages/setup/tools/words";
import { LEDGER } from "@/lib/ledger";
import { LINK } from "@/pages/sign-in/setup-parts";
import { Acts, Labelled, Said } from "@/pages/sign-in/parts";
import { LevelText, upTo } from "@/pages/tool-page/level-list";
import { Ready } from "./LastPart";
import { carryOn, CHOICE, IC, keepPlace, skipAws, usePress, type IdentityCenter, type SignInChoice } from "@/pages/sign-in/state";
import type { Pick } from "@/pages/setup/choices/ToolLevels";
import { CanAndCant, May } from "./May";
import { addressOf, before, change, choosing, following, nameOf, nextWords, placeOf, putOff, sameTool, startRegion, useFacts, useOrder, useReread, type Change, type Choices, type Order, type Place } from "./state";

// /first-run in the new order (state.ts). Each page where something is chosen has an address of its own (#start, #check, #install; #may-s3 for a tool that is added later), so
// the browser's Back works; /first-run alone leads to where the setup stands. The sign-in question is at /sign-in/choose (sign-in/Choose.tsx),
// and from "connect" on the tools' own pages follow (setup/tools/ToolsPart.tsx). Nothing is installed, made or switched on before "check" is confirmed.

/** Router state. change: from "Check your choices", and back there after one answer. */
interface Went { moved?: boolean; change?: boolean; /** The page that waited for the next tool to be installed: on to its steps, as it said. */ waited?: boolean }
const BACK = /^#(confirm$|other-account$|paste)/;   // from AWS's link

/** /first-run: draws the page where the first setup stands, or the page the address asks for when the person has come that far. today: the pages for
 *  a server that keeps no choices. */
export function SetupOrder({ today }: { today: ReactNode }) {
  const o = useOrder(), go = useNavigate(), here = useLocation(), went = (here.state ?? {}) as Went;
  const open = useRef("");   // the tool page that is open: what is read again meanwhile takes it from nobody
  if (!o.ready) return <main className="p-6"><Loading what={W.loading} /></main>;
  if (o.error) return <main className="p-6"><ReadProblem error={o.error} again={o.again} asking={false} /></main>;
  const c = o.choices;
  if (!c || o.place === "before") return <ToolsPart today={today} />;
  const mark = here.hash.slice(1), pages = [...choosing(c), "install"];
  // "#start" is also where the server's own links lead: only a press here means the first page itself.
  const asked = mark === "start" ? (went.moved || o.place === "tools" ? "tools" : undefined) : pages.find((p) => p === mark) as Place | undefined;
  const at = ["connect", "settle"].includes(o.place) ? pages.length : o.place === "aws" ? pages.indexOf("account") : pages.indexOf(o.place);   // AWS sign-in is between the account and the tools
  // "Next: set up sign-in with AWS" on the page before it, and "Set it up" on Home.
  if (here.hash === "#sign-in" && o.signin && !o.signin.on && (o.place === "aws" || putOff(o.signin))) return <Frame at="how"><SignInNow aws /></Frame>;
  // No tool was chosen, and one was installed by hand since: "Connect" and "Finish setup" lead to its own pages, not to "No tools yet".
  const step = new URLSearchParams(here.search).get("step"), byHand = o.all.some((t) => t.on || step === `${t.id}/${t.step}`);
  if (!asked && !c.tools.length && o.place === "connect" && byHand) return <ToolsPart today={today} />;
  if (!asked && !c.tools.length && o.place === "connect") return <Frame at="ready"><OnlyConsole /></Frame>;
  if (BACK.test(here.hash) && c.confirmed) return <Connect o={o} c={c} today={today} />;
  // A tool is on, or was just turned on, while the next one is still being installed.
  if (o.place === "install" && c.confirmed && ((here.hash === ON_PAGE && c.tools.some((id) => c.each[id]?.on || o.all.some((t) => t.on && sameTool(t.id, id)))) || (!mark && here.search && open.current === here.search)))
    return <Connect o={o} c={c} today={today} />;
  if (!asked && o.place === "connect") open.current = here.search;
  if (!asked && o.place === "connect") return mark === "start" ? <Navigate to="/first-run" replace state={here.state} /> : <Connect o={o} c={c} today={today} />;
  if (!asked && (o.place === "aws" || o.place === "settle")) return <Frame at={o.place === "aws" ? "how" : "manage"}><SignInNow aws={o.place === "aws"} /></Frame>;
  // With AWS sign-in before the tools (the order of before) there are no steps to go on with: that page stays until its button is pressed.
  const signInNext = !!c.confirmed && placeOf({ choices: c, signin: o.signin, tools: o.said, all: o.all, install: { here: true, running: false, tools: c.tools.map((id) => ({ id, state: "installed" })) } }) === "aws";
  const stays = signInNext && asked === "install" && !!c.confirmed && c.tools.some((id) => !c.each[id]?.on);
  if (asked === "install" && o.place === "connect" && !stays) return <Navigate to="/first-run" replace state={{ waited: true }} />;
  if (!asked || pages.indexOf(asked) > at || (asked === "install" && o.place !== "install" && !stays)) return <Navigate to={addressOf(o.place)} replace state={here.state} />;
  if (asked === "install" && !signInNext) return <Connect o={o} c={c} today={today} />;
  if (asked === "check" && c.again?.length) return <Frame at="check"><Again key={c.again[0]} id={c.again[0]} c={c} /></Frame>;
  if (asked === "account") return <Frame at="account"><AccountPage c={c} next={() => go("/first-run", { state: { moved: true } })} back={() => go(addressOf(before(c, "account")), { state: { moved: true } })} change={!!went.change} /></Frame>;
  return <Frame at={asked === "check" ? "check" : asked === "install" ? "manage" : "tools"}><Asked key={asked} page={asked} c={c} went={went} signInNext={signInNext} inAws={o.signin?.on === true || c.tools.some((id) => c.each[id]?.on)} /></Frame>;
}

/** Out of the setup, to Home. */
const useOpenHome = () => { const go = useNavigate(); return () => go("/" + LEFT); };

/** A page of this setup in the setup's frame. The second click of a double click presses nothing on it. */
const Frame = ({ at, children }: { at: PathPage; children: ReactNode }) => <SetupFrame at={at} home={"/" + LEFT}><div onClickCapture={onePress}>{children}</div></SetupFrame>;

/** One page where something is chosen or installed. It keeps the answer on the server, then leads to the next page, or back to "Check your choices"
 *  after a change. */
function Asked({ page, c, went, signInNext, inAws }: { /** Something is set up in AWS already. */ inAws: boolean; page: Place; c: Choices; went: Went; /** AWS sign-in is set up after the installation. */ signInNext: boolean }) {
  const go = useNavigate(), qc = useQueryClient(), reread = useReread();
  const { busy, problem, press } = usePress();
  const facts = useFacts(page !== "install"), out = useOpenHome();
  const to = (p: Place, more: Went = {}) => go(addressOf(p), { state: { moved: true, ...more } });
  /** Keeps an answer, then the next page, or where the setup stands after a change from "Check your choices". */
  const keep = (what: Change) => press(async () => {
    const now = await change(qc, what) ?? c;
    const next = following(now, page);
    if (went.change || !next) go("/first-run", { state: { moved: true } }); else to(next);
  });
  const back = () => (went.change ? to("check") : to(before(c, page)));
  const wrong = problem != null && !aboutAnswers(problem) && <Problem error={problem} />;
  /** The server's no to what is on the page, or else the tool's no when it made the setup file. */
  const problems = (id: string) => (aboutAnswers(problem) ? answersWrong(problem, id) : c.each[id]?.problems ?? {});
  const pick = (id: string, p: Pick) => ({ level: p.level, ...answersFor(facts.data?.find((f) => sameTool(f.id, id))?.levels ?? [], p.level, p.answers), ...(p.budget ? { budget: p.budget } : {}), ...(facts.data?.find((f) => sameTool(f.id, id))?.makes ? { make: !!p.make } : {}), region: startRegion(c, id) });
  if (page === "tools" && c.later) return <div className="flex flex-col gap-4">{wrong}<AddTool busy={busy} off={c.tools.filter((id) => c.each[id]?.on).map((id) => (sameTool(id, "s3") ? "s3" : id))} onBack={out}
    onAdd={(id) => void press(async () => { const now = await change(qc, { tools: [...c.tools.filter((t) => c.each[t]?.on || c.each[t]?.account), id] }) ?? c; to(following(now, page) || "check"); })} /></div>;
  if (page === "tools" && facts.isPending) return <Loading what={W.loading} />;
  if (page === "tools" && !facts.data) return <ReadProblem error={facts.error ?? new Error(W.loading)} again={facts.refetch} asking={facts.isFetching} />;
  if (page === "tools") return <div className="flex flex-col gap-4">{wrong}<ChooseTools facts={facts.data!} each={c.each} busy={busy} problems={problems} onBack={back} picked={c.tools.map((id) => (sameTool(id, "s3") ? "s3" : id))}
    onNext={(tools, picks) => void keep({ tools, ...(Object.keys(picks).length ? { each: Object.fromEntries(Object.entries(picks).map(([id, p]) => [id, pick(id, p)])) } : {}) })} onSkip={() => void keep({ tools: [] })} /></div>;
  if (page === "check") return <CheckChoices onConfirmed={() => { void reread().then(() => go("/first-run", { state: { moved: true } })); }} onChange={(what) => to(what, { change: true })} onBack={() => to(before(c, page))} />;
  if (page === "install") {
    const ids = c.tools.filter((id) => !c.each[id]?.on);
    return <div className="flex flex-col gap-4">{wrong}<InstallTools ids={ids} awsSignIn={signInNext} inAws={inAws} onDone={(done) => void press(async () => {
      // "Continue without ...": the tool that was left out is taken out of the choice.
      if (ids.some((id) => !done.includes(id))) qc.setQueryData(CHOICES_KEY, await leaveOut(ids.filter((id) => !done.includes(id))));
      await reread();
      go("/first-run", { state: { moved: true } });
    })} /></div>;
  }
  const id = page.slice(page.indexOf("-") + 1), fact = facts.data?.find((f) => sameTool(f.id, id));
  if (facts.isPending) return <Loading what={W.loading} />;
  if (!fact) return <ReadProblem error={facts.error ?? new Error(W.loading)} again={facts.refetch} asking={facts.isFetching} />;
  return <May fact={fact} now={c.each[id]} busy={busy} problem={aboutAnswers(problem) ? null : problem} problems={problems(id)} back={back} keep={(p) => void keep({ each: { [id]: pick(id, p) } })} next={nextWords(c, page, facts.data, went.change)} />;
}

/** An installed tool that says it may do something else than was shown before it was installed: its own list, to be confirmed once more. */
function Again({ id, c }: { id: string; c: Choices }) {
  const go = useNavigate(), qc = useQueryClient(), facts = useFacts(true, true), reread = useReread(), { busy, problem, press } = usePress();
  const fact = facts.error ? undefined : facts.data?.find((f) => sameTool(f.id, id)), name = nameOf(id, facts.data);
  const on = () => go("/first-run", { state: { moved: true } });
  // The list from before the installation is never the one that is confirmed here.
  if (!facts.isFetchedAfterMount) return <Loading what={W.loading} />;
  if (!fact) return <ReadProblem error={facts.error ?? new Error(W.loading)} again={facts.refetch} asking={facts.isFetching} />;
  const confirm = () => press(async () => {
    try { qc.setQueryData(CHOICES_KEY, await confirmChoices(c.mark, id)); } catch (e) { if (e instanceof ApiError && e.status === 409) await reread(); throw e; }   // it changed once more: the new list is shown
    on();
  });
  const level = fact.levels.find((l) => l.value === c.each[id]?.level);
  return (
    <div className="flex flex-col gap-4">
      <Title title={Y.again.title(name)} lead={Y.again.lead} />
      {level && (level.list?.length && id !== LEDGER ? upTo(fact.levels, level.value) : [level]).map((l) => <Labelled key={l.value} label={l.title}><div><LevelText level={l} /></div>
        {!fact.aws?.length && l.allows && <p className="mt-3 text-caption text-muted">{l.allows}</p>}</Labelled>)}
      {fact.makes && c.each[id]?.make && <p>{Y.make.yes}</p>}
      <AnswerLines levels={fact.levels} level={c.each[id]?.level} answers={c.each[id]?.answers} />
      <CanAndCant fact={fact} />
      {problem != null && <Problem error={problem} />}
      <Acts><Button variant="primary" disabled={busy} onClick={() => void confirm()}>{Y.again.confirm(name)}</Button></Acts>
      <p className="text-caption"><button type="button" className={LINK} disabled={busy} onClick={() => void press(async () => { qc.setQueryData(CHOICES_KEY, await leaveOut([id])); on(); })}>{Y.again.skip}</button></p>
    </div>
  );
}

/** The last page when only the console was set up. */
function OnlyConsole() {
  const open = useOpenTidewater();
  useWayOut(open, true);
  return <Ready on={[]} />;
}

/** After the choices are confirmed and the tools installed: the way to sign in, as it was confirmed. "With AWS" leads to its first page, or
 *  the one the person was on, and switches nothing on by itself; "the admin account only" is kept. */
function SignInNow({ aws }: { aws: boolean }) {
  const go = useNavigate(), qc = useQueryClient(), { problem, press } = usePress(), asked = useRef(false);
  const run = () => press(async () => {
    if (!aws) { keepPlace({ part: null }); qc.setQueryData(["signin-choice"], await skipAws()); return; }
    const now = await getJson<SignInChoice>(CHOICE);
    if (now.choice !== "aws" || (now.aws_ready && !now.on)) qc.setQueryData(["signin-choice"], await postJson<SignInChoice>(CHOICE, { choice: "aws" }));
    if (qc.getQueryData<SignInChoice>(["signin-choice"])?.on) return;
    keepPlace({ part: "now" });   // from here on it is on its way, over a closed page too
    void qc.invalidateQueries({ queryKey: CHOICES_KEY });
    const v = await getJson<IdentityCenter>(IC);
    qc.setQueryData(["identity-center"], v);
    go(carryOn(v), { replace: true, state: { moved: true } });
  });
  useEffect(() => { if (!asked.current) { asked.current = true; void run(); } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return problem == null ? <Loading what={W.loading} /> : <ReadProblem error={problem} again={run} asking={false} />;
}

const LOOKS = 20;
/** The tools' own pages, for the tools that were confirmed: the choice is told to the part of the server that keeps which one is next. The tools are installed
 *  meanwhile, one after the other as they were chosen: the first one's steps show as soon as it is there, as its setup file comes from the tool itself. */
function Connect({ o, c, today }: { o: Order; c: Choices; today: ReactNode }) {
  const qc = useQueryClient(), go = useNavigate(), here = useLocation(), reread = useReread(), { busy, problem, press } = usePress(), leaving = usePress();
  const at = (id: string) => o.all.find((t) => sameTool(t.id, id));
  const ids = c.tools.map((id) => at(id)?.id ?? id), coming = c.tools.filter((id) => !at(id));
  const left = c.tools.flatMap((id) => { const t = at(id); return t && !t.on ? [t] : []; }), anyOn = c.tools.some((id) => at(id)?.on);
  const off = c.tools.filter((id) => !c.each[id]?.on && !at(id)?.on);
  const install = useInstalling(off);
  // Installed a moment ago, and not heard from yet.
  const silent = coming.filter((id) => !install.now || install.none || install.has.some((t) => sameTool(t.id, id))).join(" ");
  const [looks, setLooks] = useState(0);
  useEffect(() => { setLooks(0); }, [silent]);
  useEffect(() => {
    if (!silent || looks >= LOOKS) return;
    const t = setTimeout(() => { for (const key of [["plugins"], TOOLS_KEY, ["first-run"]]) void qc.invalidateQueries({ queryKey: key }); setLooks(looks + 1); }, 2000);
    return () => clearTimeout(t);
  }, [silent, looks]); // eslint-disable-line react-hooks/exhaustive-deps
  // A tool that just arrived says itself what it may do. Where that is not what was confirmed, the server says so with the choices, and hands out no setup file.
  const arrived = coming.join(" ");
  useEffect(() => { void qc.invalidateQueries({ queryKey: CHOICES_KEY }); }, [arrived]); // eslint-disable-line react-hooks/exhaustive-deps
  const waited = useRef(!!(here.state as Went | null)?.waited);
  const shown = useRef(false);   // a tool's page is open: it stays while another tool arrives
  const tell = left.length > 0 && ids.join() !== (o.said?.picked ?? []).join();
  const run = () => press(async () => {
    const next = left.find((t) => t.id === o.said?.next) ?? left[0];
    const kept = await saveTools({ picked: ids, next: next?.id ?? null });
    qc.setQueryData<SetupTools>(TOOLS_KEY, (old) => ({ ...old, ...kept }));
  });
  const told = ids.join();
  useEffect(() => { if (tell && !busy) void run(); }, [tell, told]); // eslint-disable-line react-hooks/exhaustive-deps
  /** "Continue without ...": taken out of the choice. The page that is open stays, unless it only waited. */
  const without = (which: string[]) => void leaving.press(async () => {
    const out = c.tools.filter((id) => which.some((w) => sameTool(w, id)));
    qc.setQueryData(CHOICES_KEY, await leaveOut(out));
    await reread();
    if (!left.length || out.length === c.tools.length) go("/first-run" + (anyOn ? ON_PAGE : ""), { state: { moved: true } });
  });
  const wrong = leaving.problem != null && <Problem error={leaving.problem} />;
  const back = () => go(addressOf("check"), { state: { moved: true } });
  // AWS's link came back for a tool that isn't there yet, or none is there: how far they are.
  const just = (here.state as { justOn?: JustOn } | null)?.justOn;
  const step = new URLSearchParams(here.search).get("step")?.split("/")[0] ?? "", returned = BACK.test(here.hash) && !!step && coming.some((id) => sameTool(id, step));
  const want = (id: string) => { const e = c.each[c.tools.find((t) => sameTool(t, id)) ?? ""]; return e?.level && e.region ? { level: e.level, region: e.region } : undefined; };
  // On the first tool's page also when everything is installed; later only while something is missing.
  const card = (install.kind !== "done" || !anyOn || c.later) && <><InstallCard go={install} steps busy={leaving.busy} without={without} />{wrong}</>;
  const own = (under: ReactNode) => <UnderTitle value={under}><ToolsPart today={today} chosen={{ want, back, first: !c.later, coming: coming.map((id) => nameOf(id)), toCome: (justOn) => go(addressOf("install"), { state: { moved: true, justOn } }) }} /></UnderTitle>;
  const waits = returned || (!left.length && coming.length > 0 && here.hash !== ON_PAGE && !(shown.current && here.search));
  if (waits && !(silent && looks >= LOOKS)) {
    waited.current = !returned;
    const name = nameOf(returned ? step : coming[0]), card = <InstallCard go={install} steps={false} busy={leaving.busy} without={without} />;
    return <Frame at="manage"><div className="flex flex-col gap-4">
      {returned ? <Title title={T.yes.title} /> : <Title title={T.confirm.of(name)} lead={M.submit} />}
      {!returned && just && <Said tone="ok" title={T.on.title(nameOf(just.id))}>{just.lines?.[just.id]} {M.then(name)}</Said>}
      {returned && <p role="status">{I.card.back(name)}</p>}
      {card}{wrong}
      {!returned && <><p className="text-muted">{I.card.soon(name)}</p><ButtonRow><Button onClick={back}>{I.back}</Button><FinishLater ends={!c.later && o.all.length > 0} at={"/first-run" + ON_PAGE} /></ButtonRow></>}
    </div></Frame>;
  }
  if (problem != null && !shown.current) return <Frame at="manage"><ReadProblem error={problem} again={run} asking={false} /></Frame>;
  if (tell && !shown.current) return <Frame at="manage"><Loading what={W.loading} /></Frame>;
  if (waited.current && left.length && !here.search && here.hash !== ON_PAGE) {
    waited.current = false;
    const t = left.find((x) => x.id === o.said?.next) ?? left[0];
    return <Navigate to={`/first-run?step=${encodeURIComponent(t.id)}/${t.step}`} replace />;
  }
  shown.current = true;
  return own((install.kind !== "done" || !anyOn) && card);
}
