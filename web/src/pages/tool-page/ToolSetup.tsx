import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { ReadProblem } from "@/components/blocks/tool-read";
import { AccountNames } from "@/components/ui/account-names";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/api";
import { pagePlace } from "@/lib/own-page";
import { settingsPath, usePlugins, type PluginInfo } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { leftToPick, pickPath, useToolScreen } from "@/lib/setup-screens";
import { usePressing } from "@/lib/once";
import { useWaits } from "@/lib/one-window";
import { toolApi, toolPath, usePress, useToolView, type PageWords, type Place, type ToolView } from "@/lib/tool-page";
import { cn } from "@/lib/utils";
import { follow, save } from "@/pages/first-run/ConnectAws";
import { AccountNumber } from "@/components/ui/account-number";
import { HelpDialog, Rows } from "@/pages/first-run/connect-parts";
import type { Help } from "@/pages/first-run/connect-words";
import { AwsAccount, AwsSteps, Download, openSteps, updateSteps } from "@/pages/setup/aws/AwsSteps";
import { buildSteps, lookIn, M, ManageCard, ManageHead, openIn, Others, useAround, valueIn } from "@/pages/setup/aws/manage";
import { NextButton } from "@/pages/setup/aws/turn";
import { useAwsWay } from "@/pages/setup/aws/way";
import { CheckPage, Y } from "@/pages/setup/choices";
import { oneRows } from "@/pages/setup/choices/CheckChoices";
import { aboutAnswers, answersFor, AnswerLines, answersWrong } from "@/pages/setup/choices/LevelAsks";
import type { Pick } from "@/pages/setup/choices/ToolLevels";
import { May } from "@/pages/setup/order/May";
import { type Fact } from "@/pages/setup/order/state";
import { badKey, NotThisPage, NumberField, OtherAccountPage, twelve, YesPage } from "@/pages/setup/tools/account";
import { onePress, Title, useToolsAccount } from "@/pages/setup/tools/parts";
import { LEDGER } from "@/lib/ledger";
import { wantsOf } from "@/pages/setup/ledger/state";
import { readOther } from "@/pages/setup/tools/state";
import { T as S3 } from "@/pages/setup/tools/words";
import { Labelled } from "@/pages/sign-in/parts";
import { placeNow, useAwsAccount, useSignInChoice } from "@/pages/sign-in/state";
import { useToast } from "@/shell/toast";
import { Elsewhere, useElsewhere } from "./elsewhere";
import { OldStack } from "./OldStack";
import { Acts, Fold, Lines, Pair, Section, Words } from "./parts";
import { firstTab } from "./ToolPage";
import { errorHelp, T } from "./words";

const FIELD = "min-h-[34px] w-full rounded-control border bg-panel px-[11px] py-1.5 max-md:min-h-[44px]";
const LINK = "touch-44 text-start text-accent underline";

/** /tools/<tool>/setup: a tool opened from the side menu is connected with the first setup's own pages, without its list of steps: what it may do,
 *  "Check your choices", "Confirm on AWS", and it is on. The same for a change of what it may do. The server keeps the place. */
export function ToolSetup() {
  const { tool = "" } = useParams();
  return <OneSetup key={tool} tool={tool} />;
}
/** One tool's setup: reads how far it is on the server, and starts it when it has not begun. */
function OneSetup({ tool }: { tool: string }) {
  const plugins = usePlugins(useMe().data);
  const info = plugins.data?.plugins.find((p) => p.id === tool);
  // AWS's link opens a second page: this one, left waiting for AWS, looks for it.
  const view = useToolView(tool, !!info?.setup_page, follow.every);
  const press = useRun(tool), there = useElsewhere(view.data, press.own);
  useWaits(tool, !!view.data?.state?.begun && view.data.state.step === 5 && view.data.state.got, () => {
    if (!isTyped(press.box)) return false;
    void view.refetch();
    return true;
  });
  if (!plugins.data) return plugins.error ? <ReadProblem error={plugins.error} again={plugins.refetch} asking={plugins.isFetching} /> : <Loading what="the page" />;
  if (!info?.setup_page) return <Navigate to={toolPath(tool)} replace />;
  if (!view.data) return view.error ? <ReadProblem error={view.error} again={view.refetch} asking={view.isFetching} /> : <Loading what="the page" />;
  if (there) return <Elsewhere />;
  const { runs, state, page } = view.data;
  if (!runs || !state?.begun) return <Navigate to={press.to.current || (page.on ? firstTab(info) : toolPath(tool))} replace />;
  return <Steps info={info} view={view.data} state={state} press={press} />;
}

/** What is typed in the box for AWS's value and not sent yet: kept by the page around it, so a link from AWS that brought nothing loses none of it. */
export interface Typed { value: string; /** The account's number beside it. */ account: string }
interface TypedBox { box: Typed; setBox: Dispatch<SetStateAction<Typed>> }
const NOTHING: Typed = { value: "", account: "" };
export const isTyped = (box: Typed) => !!(box.value.trim() || box.account.trim());

/** The presses of a tool's setup, one at a time, and what was wrong with the last one. */
export function useRun(tool: string) {
  const send = usePress(tool), { pressed: busy, problem: wrong, setProblem: setWrong, press } = usePressing();
  const to = useRef("");         // where this page leads once the setup has ended: its own end is seen before the press is answered
  const [box, setBox] = useState(NOTHING);
  const own = useRef(false);     // this page's own press may bring AWS's answer, or end the setup (useElsewhere)
  const run = async (action: string, input: Record<string, unknown> = {}) => await press(async () => {
    own.current = action === "returned" || action === "leave";
    try {
      const v = await send(action, input);
      if (v.state?.begun && v.state.step === 5) own.current = false;   // it brought nothing: another page's answer may still come
      return v;
    } catch (e) { own.current = false; throw e; }
  }, { key: action }) ?? null;
  const fields = wrong instanceof ApiError ? wrong.fields : {};
  /** Not said beside a box already. */
  const said = !!wrong && !Object.keys(fields).some((k) => ["level", "path", "region", "value", "account"].includes(k));
  return { busy, wrong, setWrong, run, fields, said, own, to, box, setBox };
}
/** AWS's page, once the step knows that it is opened. "": another page has AWS's answer already. */
export async function pageOnAws(run: Shared["run"], first = false): Promise<string> {
  const r = await run("open", first ? { first } : {});
  return r?.open?.startsWith("https://") && (r.state?.step ?? 5) === 5 ? r.open : "";
}

/** The page the setup is at. The server knows the step; only the box for pasting AWS's value is known here alone. */
function Steps({ info, view, state, press }: { info: PluginInfo; view: ToolView; state: Place; press: ReturnType<typeof useRun> }) {
  const { page, known } = view, tool = info.id;
  const { busy, wrong, setWrong, run, fields, said } = press;
  const go = useNavigate();
  const toast = useToast();
  const place = useLocation();
  const [help, setHelp] = useState<Help | null>(null);
  // Not on the server: the box to paste AWS's value in.
  const [aside, setAside] = useState<"" | "paste">(place.hash === "#paste" && state.step === 5 ? "paste" : "");
  const entered = useAwsAccount().data?.number ?? null;
  const aws = useSignInChoice().data, top = useRef<HTMLDivElement>(null);
  /** The server's steps 1 and 2 are one page, and so are 3 and 4: a setup left on an older page goes on at the one that has its answers. */
  const stage = state.step <= 2 ? "may" : state.step <= 4 ? "check" : String(state.step);
  const at = `${stage} ${aside}`;
  const was = useRef(at);
  useEffect(() => {
    if (was.current === at) return;
    was.current = at;
    setWrong(null);
    window.scrollTo?.(0, 0);
    (top.current?.querySelector<HTMLElement>("h1[tabindex]") ?? top.current)?.focus({ preventScroll: true });
  }, [at]);
  // AWS brought the value in another tab: the box is not needed any more.
  useEffect(() => { if (aside && stage !== "5") setAside(""); }, [aside, stage]);

  const to = (step: number) => void run("go", { step });
  const back = () => to(state.step === 7 ? 5 : state.step === 5 ? (state.change ? 2 : 4) : state.step - 1);   // the account is not asked about twice
  /** Changing what it may do starts in its settings, so leaving that leads back there. */
  const out = async (where = state.change && !state.done ? settingsPath(info.id) : firstTab(info)) => {
    if (state.change || state.done) { press.to.current = where; if (await run("leave")) go(where, { replace: true }); return; }
    toast(T.head.kept, "info");
    go(toolPath(tool));
  };
  // The tool's own last step ("Do you want a warehouse now?") opens as soon as it is connected. An old stack that is left has to be told first.
  const last = (state.done && !state.change && page.last && pagePlace(tool, info.tabs, page.last)) || "", led = useRef(false);
  useEffect(() => { if (last && !view.old_stack && !led.current) { led.current = true; void out(last); } }); // out is made anew at each drawing
  /** The level: the server keeps it, and knows that the page about it was read. */
  const level = async ({ level: value, make, answers }: Pick) => { if (state.change || state.step !== 1 || await run("read")) await run("level", { level: value, ...(make === undefined ? {} : { make }), ...answersFor(page.levels, value, answers) }); };
  /** The level picked in Settings, which has something to ask before it can be used. */
  const asked = state.change ? (place.state as { level?: string } | null)?.level : undefined;
  const region = state.region || known?.region || placeNow().region || "us-east-1";
  const confirm = async () => { if (state.path || await run("account", { path: "have" })) await run("region", { region }); };
  /** A new setup file, as the old one no longer leads here. */
  const anew = async () => { if (await run("other")) await run("go", { step: 5 }); };
  const Back = <Button type="button" disabled={!!busy} onClick={aside ? () => setAside("") : back}>{T.back}</Button>;
  const shared = { page, state, busy, run, fields, Back }, fact = factOf(tool, page);
  const other = readOther(view.other_account, view.other_stack);
  let body: ReactNode;
  if (other) body = <OtherAccountPage tool={tool} name={page.name} other={other} stack={page.stack} again={async () => { await run("go", { step: 5 }); }}
    choose={async () => { await run("go", { step: 4 }); }} paste={other.connected ? undefined : async () => { await run("go", { step: 5 }); setAside("paste"); }} kept={entered} />;
  else if (stage === "may") body = <May fact={fact} boxes={false} now={{ level: state.level || asked || page.level || null, make: state.make, answers: state.answers }} problems={aboutAnswers(wrong) ? answersWrong(wrong) : state.problems} busy={!!busy} problem={null} back={() => { if (state.change) void out(); else go(toolPath(tool)); }}
    keep={(one) => void level(one)} next={state.change ? S3.region.next : Y.next.checkOne} />;
  else if (stage === "check") body = <CheckPage one busy={!!busy} onConfirm={() => void confirm()} onBack={() => to(2)} problem={fields.level || fields.region ? <p role="alert" className="text-crit">{fields.level || fields.region}</p> : null}
    rows={oneRows({ fact, name: page.name, each: { level: state.level, make: state.make, answers: state.answers }, region, number: known?.account ?? entered, shared: !!known?.account, aws: aws?.on === true || !!aws?.from_settings })} />;
  else if (state.step === 5) body = aside === "paste" ? <Paste {...shared} box={press.box} setBox={press.setBox} known={known?.account} /> : <OnAws {...shared} tool={tool} known={known} show={setHelp} paste={() => setAside("paste")} say={setWrong} back={back} />;
  else if (state.step === 6) body = <Confirm {...shared} anew={state.change ? undefined : anew} />;
  else body = <Done {...shared} shared={!!known?.account} tool={tool} oldStack={view.old_stack} open={(where) => void out(where ?? (last || undefined))} />;
  return (
    <div ref={top} tabIndex={-1} onClickCapture={onePress} className="flex max-w-[700px] flex-col gap-4 outline-none">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="font-semibold">{state.change ? T.head.change : T.head.setUp(page.name)}</p>
        <Button disabled={!!busy} onClick={() => void out()}>{state.done ? T.head.close : state.change ? T.head.leaveIt : T.head.later}</Button>
      </div>
      {body}
      {said && !(stage === "may" && aboutAnswers(wrong)) && <Problem error={wrong} />}
      <HelpDialog help={help} onClose={() => setHelp(null)} />
    </div>
  );
}

/** What each page of the setup gets. */
export interface Shared { page: PageWords; state: Place; busy: string; run: (action: string, input?: Record<string, unknown>) => Promise<ToolView | null>; fields: Record<string, string>; Back: ReactNode; }
/** What is wrong with an answer, under its box. */
const Bad = ({ id, text }: { id: string; text?: string }) => (text ? <p id={id} role="alert" className="mt-2 text-crit">{text}</p> : null);

/** The tool as the setup's pages know one: its words are the ones it sends for its own page. */
const factOf = (tool: string, page: PageWords): Fact => ({ id: tool, name: page.name, levels: page.levels, can: page.does.can, cant: page.does.cannot, never: page.never, aws: page.aws, region: page.region, makes: page.makes });

/** The first tool's name as the setup says it: "Amazon S3". */
const nameOfKnown = (known: ToolView["known"]) => S3.tools[known?.tool ?? ""]?.[0] ?? known?.name ?? "";

/** What the page before AWS needs, for a first setup and for a change. */
interface AwsPageProps { tool: string; level: string; page: PageWords; change?: boolean; region: string; account: string | null; /** Of the account made for Tidewater. */ name?: string;
  /** The tool that is on in that account. */ same?: string; /** The file for these choices was downloaded. */ has: boolean; busy: boolean; /** What the step has to know first. */ before: () => Promise<string>; get: () => void; back: () => void; /** To the box for AWS's value. */ paste: () => void;
  /** Of a change. */ help?: ReactNode; /** To "I need a new AWS account", where no account is known. */ fresh?: () => void; /** "Finish later". */ later?: ReactNode }

/** "Let Tidewater manage <tool>": one page for the first setup (setup/tools/AwsBack.tsx) and for the tool's own. A change of what the tool may do has its own steps. */
export function ToAws(p: AwsPageProps) { return p.change ? <ToChange {...p} /> : <ToManage {...p} />; }
/** The first time: how to build the tool's stack on AWS. */
function ToManage({ tool, level, page, region, account, name, same, has, busy, before, get, back, paste, fresh, later }: AwsPageProps) {
  const way = useAwsWay({ page: "create-stack", region, stack: page.stack, account }), first = !!useAround()?.first;
  return (
    <>
      <ManageHead name={page.name} stack={page.stack} />
      <ManageCard account={account} name={name} known={!!same} undo={M.undo(page.stack, !!same, tool === LEDGER && wantsOf(level).budget ? " That deletes the budget too." : "")}
        steps={[...openIn(way, { page: "create-stack", account, region, busy, before }), ...buildSteps({ name: page.name, region, stack: page.stack, file: page.file, account, change: first && !same,
          download: <Download words={T.aws.download} again={T.aws.again} has={has} busy={busy} get={get} /> })]} />
      <Acts><Button disabled={busy} onClick={back}>{T.back}</Button></Acts>
      <Others>{fresh && <Button disabled={busy} onClick={fresh}>{M.links.fresh}</Button>}<Button disabled={busy || !has} onClick={paste}>{M.links.paste}</Button>{later}</Others>
    </>
  );
}
/** What it may do was changed: how to update the stack that is there. */
function ToChange({ page, region, account, has, busy, before, get, back, help }: AwsPageProps) {
  const way = useAwsWay({ page: "stacks", region, stack: page.stack, account });
  const at = { region, stack: page.stack, file: <Download words={T.aws.downloadNew} again={T.aws.againNew} has={has} busy={busy} get={get} /> };
  return (
    <>
      <Title title={T.aws.titleChange(page.name)} lead={T.aws.leadChange} />
      <AwsSteps account={<AwsAccount number={account} />} undo={T.aws.undoChange}
        steps={[...openSteps(way, { page: "stacks", account, words: T.aws.stack, busy, before }), ...updateSteps(at)]} />
      <Acts><Button disabled={busy} onClick={back}>{T.back}</Button></Acts>
      {help}
    </>
  );
}

/** The page before AWS, with the setup file to download. */
function OnAws({ page, state, busy, run, known, show, paste, say, tool, back }: Shared & { known: ToolView["known"]; tool: string; show: (h: Help) => void; paste: () => void; say: (e: unknown) => void; back: () => void }) {
  const [saving, setSaving] = useState(false);
  const [got, setGot] = useState(state.got);
  const has = got || state.got, into = useToolsAccount(), qc = useQueryClient();
  /** An answer the tool refuses: the server is back at step 2, where it is said. */
  const refused = (e: unknown) => { say(e); if (aboutAnswers(e)) void qc.invalidateQueries({ queryKey: ["tool-view", tool] }); };
  const download = async () => {
    setSaving(true); say(null);
    try { await save.file(`${toolApi(tool)}/file`, page.file); setGot(true); } catch (e) { refused(e); } finally { setSaving(false); }
  };
  const account = (state.change ? page.account : known?.account ?? into.number) || null, region = (state.change && page.region_now) || state.region;
  return <ToAws tool={tool} level={state.level} page={page} change={state.change} region={region} account={account} name={state.change || known?.account ? "" : into.name} same={(!state.change && known?.account && nameOfKnown(known)) || undefined}
    has={has} busy={saving || !!busy} before={() => pageOnAws(run)} get={() => void download()} back={back} paste={paste} help={<AwsHelp page={page} has={has} show={show} paste={paste} />} />;
}

/** Need help? on the page before AWS: the way to paste AWS's value is here. */
export function AwsHelp({ page, has, show, paste }: { page: PageWords; has: boolean; show: (h: Help) => void; paste: () => void }) {
  return (
    <Fold title={T.aws.help}>
      <div className="mt-1 flex flex-col items-start gap-2">
        <button type="button" className={LINK} onClick={() => show(errorHelp(page))}>{T.aws.error}</button>
        <button type="button" className={LINK} disabled={!has} onClick={paste}>{T.aws.noReturn}</button>
      </div>
    </Fold>
  );
}

/** For when AWS's link did not lead back: AWS's value is pasted here, and the server checks it. */
export function Paste({ page, state, busy, run, fields, Back, known, box, setBox }: Shared & TypedBox & { /** The account another tool is on in. */ known?: string }) {
  // No number was entered in the first setup: it is typed beside the value, and the server compares the two.
  const { value, account } = box;
  const [bad, setBad] = useState("");
  const beside = !!state.type_account || !!fields.account, label = T.paste.label;
  const entered = useAwsAccount().data?.number ?? null, account1 = (state.change ? page.account : known ?? entered) ?? null, region = (state.change && page.region_now) || state.region;
  const way = useAwsWay({ page: "stacks", region, stack: page.stack, account: account1 });
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const n = twelve(account);
    if (beside && !n && value.trim() && !badKey(value.trim())) { setBad(S3.number.wrong); return; }
    const taken = await run("returned", beside && n ? { value, account: n } : { value });
    setBox((b) => (taken ? NOTHING : /^(AKIA|ASIA)/.test(b.value.trim()) ? { ...b, value: "" } : b));   // an access key never stays on the page
  };
  return (
    <form noValidate onSubmit={(e) => void send(e)} className="flex flex-col gap-4">
      <Title title={M.paste.title} lead={M.paste.lead} />
      <ManageCard shows account={account1} steps={[...openIn(way, { page: "stacks", account: account1, region }), ...valueIn(page.stack, region, label, <>
        <label className="block"><span className="mb-1.5 block font-medium">{label}</span>
          <input value={value} onChange={(e) => { const typed = e.target.value; setBox((b) => ({ ...b, value: typed })); }} autoComplete="off" spellCheck={false} dir="ltr" aria-invalid={!!fields.value || undefined} aria-describedby={fields.value ? "value-bad" : "value-more"}
            className={cn(FIELD, "font-mono", fields.value ? "border-crit" : "border-line")} /></label>
        <Bad id="value-bad" text={fields.value} />
        {!fields.value && <p id="value-more" className="mt-1 text-[13px] text-muted">{account1 && !beside ? <>{M.paste.from[0]}<AccountNumber number={account1} />{M.paste.from[1]}</> : M.paste.both}</p>}
        {beside && <div className="mt-4"><NumberField id="value-account" value={account} set={(v) => { setBox((b) => ({ ...b, account: v })); setBad(""); }} error={bad || fields.account} /></div>}</>)]} />
      <Acts><NextButton type="submit" ready={!!value.trim()} disabled={!!busy}>{M.paste.test}</NextButton>{Back}</Acts>
    </form>
  );
}

/** AWS's value is here. An account that is known to be the right one goes on by itself, once; else the page asks, and only the yes tests. */
export function Confirm({ page, state, busy, run, Back, anew }: Shared & { /** In the first setup, "No, use another account": a new setup file, once the page has said what happens. */ anew?: () => Promise<void> }) {
  const [no, setNo] = useState(false);
  const known = !!state.account_checked, asked = useRef(false);
  const test = (input: Record<string, unknown> = {}) => { asked.current = true; void run("connect", input); };
  useEffect(() => { if (known && !asked.current) test(); }, [known]); // eslint-disable-line react-hooks/exhaustive-deps
  if (no && anew && !known && state.account) return <NotThisPage name={page.name} account={state.account} left={{ account: state.account, region: state.region, stack: state.stack ?? page.stack }} problem={null} busy={!!busy} next={() => void anew()} after={() => test({ account: state.account })} />;
  if (!known && state.account) return <YesPage account={state.account} main={!state.change} problem={null} busy={!!busy} yes={() => test({ account: state.account })} no={() => { if (anew) setNo(true); else void run("other"); }} />;
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); test(); }} className="flex flex-col gap-4">
      <Words title={T.confirm.title} lead={T.confirm.lead} />
      <Acts><Button type="submit" variant="primary" disabled={!!busy}>{busy === "connect" ? T.confirm.busy : T.confirm.go}</Button>{Back}</Acts>
    </form>
  );
}

/** The tool is connected: what the test showed, and what is left to pick or to clean up. */
export function Done({ page, state, busy, run, Back, tool, oldStack, open, shared }: Shared & { tool: string; /** Another tool is on in the same account. */ shared?: boolean; oldStack?: string; open: (to?: string) => void }) {
  // Several were found: which one to look at is setup's last question. With one, the tool has taken it by itself.
  const left = useToolScreen(tool, state.done);
  const pick = leftToPick(left.data);
  const checks = state.checks ?? [];
  // A connection that is there: the account and the stack's name that AWS sent back.
  const made = { region: (state.change && page.region_now) || state.region, stack: state.stack ?? page.stack }, account = state.account ?? page.account ?? null;
  const way = useAwsWay(state.done ? null : { page: "stacks", ...made, account });
  if (!state.done) {
    const no = checks.find((c) => c.ok === false);   // the tool's own words for what AWS refused
    const exact = checks.filter((c) => c.ok === false).map((c) => c.exact).filter(Boolean).join("\n\n");
    return (
      <>
        <Title title={M.failed.title} lead={M.failed.lead} />
        {no && <div role="alert" className="rounded-[12px] bg-crit-soft px-4 py-3 text-crit"><b className="block font-semibold">{no.title || T.done.no}</b>{no.text || T.done.noText}</div>}
        {state.tries.length > 0 && <Section title={T.done.can}><Lines rows={state.tries} /></Section>}
        <ManageCard shows account={account} steps={[...openIn(way, { page: "stacks", account, region: made.region }), ...lookIn(made.stack, made.region)]} />
        <Section>
          <Acts><NextButton disabled={!!busy} onClick={() => void run("connect")}>{busy === "connect" ? T.confirm.busy : T.done.again}</NextButton>{Back}</Acts>
          {exact && <div className="mt-3.5"><Fold title={T.done.exact}><pre className="mt-2 whitespace-pre-wrap font-mono text-[13px] [overflow-wrap:anywhere]">{exact}</pre></Fold></div>}
        </Section>
      </>
    );
  }
  const level = page.levels.find((l) => l.value === (page.level || state.level));
  return (
    <>
      <Title title={S3.on.title(page.name)} />
      {state.account && <p role="status" className="rounded-tile bg-ok-soft px-4 py-3 text-ok">{state.change ? S3.on.account[0] : shared ? <AccountNames>{S3.on.like}</AccountNames> : S3.on.account[0]}<AccountNumber number={state.account} size="box" /></p>}
      {checks.length > 0 && <Labelled label={S3.on.showed}><Rows label={S3.on.showed} rows={checks} /></Labelled>}
      {level && <Section><Pair name={T.done.may}>{level.title}{page.make && <span className="block text-caption text-muted">{Y.make.yes}</span>}<AnswerLines levels={page.levels} level={level.value} answers={page.answers_now ?? state.answers} /></Pair></Section>}
      <OldStack stack={oldStack} name={page.name} />
      {pick && <p className="rounded-[12px] bg-panel-2 px-4 py-3"><b className="font-semibold">{pick.label}</b> {pick.line}</p>}
      <Acts>{pick && <Button variant="primary" disabled={!!busy} onClick={() => open(pickPath(tool))}>{pick.button!.label}</Button>}
        <Button variant={pick ? "default" : "primary"} disabled={!!busy} onClick={() => open()}>{T.done.open(page.name)}</Button></Acts>
    </>
  );
}
