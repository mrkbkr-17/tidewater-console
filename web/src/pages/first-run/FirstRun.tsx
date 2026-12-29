import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { ApiError, getJson, postJson } from "@/lib/api";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { useWindowTitle } from "@/lib/title";
import { toolPath, useToolView } from "@/lib/tool-page";
import { cn } from "@/lib/utils";
import { createSteps, Download, OpenPage, openSteps } from "@/pages/setup/aws/AwsSteps";
import { NextButton } from "@/pages/setup/aws/turn";
import { stackIn, useAwsWay } from "@/pages/setup/aws/way";
import { useSameAccount } from "@/pages/setup/choices";
import { AwsOnBox } from "@/pages/setup/AwsOnBox";
import { useOpenTidewater } from "@/pages/setup/end";
import { AwsBack, pickedFor, useSetupFile, type Picked } from "@/pages/setup/tools/AwsBack";
import { OtherAccountPage, ToolOnPage, type Told } from "@/pages/setup/tools/account";
import { onePress, useToolsAccount } from "@/pages/setup/tools/parts";
import { CONFIRM, REGION } from "@/pages/setup/tools/modes";
import { keepSaved, ownFile, savedFile, type OwnFile } from "@/pages/setup/tools/own-file";
import { isShort } from "@/pages/setup/tools/ShortStep";
import { readOther, type OtherAccount } from "@/pages/setup/tools/state";
import { useSignInChoice } from "@/pages/sign-in/state";
import { T } from "@/pages/setup/tools/words";
import { FinishLater } from "@/pages/setup/order/later";
import { AiHelp } from "./AiHelp";
import { ConnectAws, follow, save } from "./ConnectAws";
import { CONNECT_STEP } from "./connect-api";
import { C, OLD_STACK } from "./connect-words";
import { ToConsole } from "./Nudge";
import { StepView, type Answer, type Values, type View } from "./StepView";
import { nextOf, setupOver, stepUrl, useFirstRun, waits, type FirstRunState, type Step } from "./state";
import { W } from "./words";

// The first run (docs/tool-steps.md): a progress list on the left (the console's own two steps, then each installed tool's),
// the current step on the right, with Back, Skip and Continue. Where it stands is kept on the server, so a closed page
// carries on where it was.

/** The server's answer to a step that was opened or sent. back: the step to go to first, such as a sign-in that ran out. */
export interface StepReply { step: { tool: string; id: string; state: Step["state"]; made: string[] }; answer?: Answer;
  back?: { tool: string; id: string }; other_account?: unknown; other_stack?: unknown }

/** Screens whose Back goes one screen back on the server (docs/tool-steps.md): a tool's short pages after the first. */
const SERVER_BACK = new Set<string>([REGION, CONFIRM]);

const same = (a?: { tool: string; id: string } | null, b?: { tool: string; id: string } | null) => !!a && !!b && a.tool === b.tool && a.id === b.id;
/** The step an address names, "?step=<tool>/<step id>" (docs/tool-steps.md). Only looked up in the list, never followed. */
const named = (search: string) => {
  const [tool, id, more] = (new URLSearchParams(search).get("step") ?? "").split("/");
  return tool && id && more === undefined ? { tool, id } : null;
};
const isOver = (s: Step) => s.state === "done" || s.state === "skipped";
/** A step that can be on the page: one that was done, skipped or begun, or whose own tool's steps before it are done or skipped,
 *  whatever waits in another tool (the server's rule too, tool_steps/api.py). The same for an address and the list on the left. */
const mayOpen = (s: Step, run: FirstRunState) => {
  const steps = run.steps ?? [];
  return s.state !== "pending" || steps.slice(0, steps.indexOf(s)).every((b) => b.tool !== s.tool || isOver(b));
};
/** The tool being set up. `alone`: the person came for this one (an address that names its step), so its end is the end. */
interface Mine { tool: string; alone: boolean }

/** The browser's own Back does what the page's Back does. `held`: a page in the middle of something, where there is no way
 *  back yet, stays. */
function useBrowserBack(back: (() => void) | null, held: boolean) {
  const now = useRef({ back, held });
  now.current = { back, held };
  useEffect(() => {
    const guard = () => window.history.pushState({ ...window.history.state, twSetup: true }, "");
    if (!window.history.state?.twSetup) guard();
    const popped = () => {
      const { back: go, held: stay } = now.current;
      if (go) { guard(); go(); } else if (stay) guard(); else window.history.back();
    };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, []);
}

/** The round mark before a step in the list. */
export function Dot({ state, n }: { state: string; n: number }) {
  const done = state === "done" || state === "skipped";
  return (
    // Only a look: the list is numbered by itself, and a step's button is named by its title, not "3".
    <span aria-hidden className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-full border text-caption",
      done ? "border-accent bg-accent text-on-accent" : state === "now" ? "border-accent text-accent" : "border-line text-muted")}>
      {done ? <Check className="size-3.5" aria-hidden /> : n}
    </span>
  );
}

/** The list of steps at the side: the console's own two, then those of each tool, each a way to it. The one of Connect AWS (ConnectAws.tsx) only shows how far its pages are. */
function Rail({ run, at, pick }: { run: FirstRunState; at: { tool: string; id: string } | null; pick: (s: Step) => void }) {
  const own = run.console_steps ?? [];
  const steps = run.steps ?? [];
  return (
    <aside className="flex flex-col gap-4 border-line p-5 md:w-72 md:border-r">
      <ToConsole />
      <p className="font-medium">{W.brand}</p>
      <ol className="flex flex-col gap-2" aria-label="Setup steps">
        {own.map((s, n) => (
          <li key={s.id} className="flex items-center gap-2 text-muted"><Dot state={s.state} n={n + 1} />{W.console[s.id] ?? s.id}</li>
        ))}
        {steps.map((s, n) => {
          const now = same(s, at);
          const open = mayOpen(s, run);
          return (
            <li key={`${s.tool}/${s.id}`} aria-current={now ? "step" : undefined}>
              <button type="button" disabled={!open} onClick={() => pick(s)}
                className={cn("flex w-full items-center gap-2 text-left", now ? "font-medium text-fg" : "text-muted")}>
                <Dot state={now ? "now" : s.state} n={own.length + n + 1} />
                <span className="flex flex-col"><span>{s.title}</span>
                  {(run.steps ?? []).some((o) => o.tool !== s.tool) && <span className="text-caption">{s.tool_name}</span>}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {(run.waiting ?? []).map((w) => (
        <p key={w.tool} className="text-caption text-muted">{w.why === "refused" ? W.refusedTool(w.name) : W.waitingTool(w.name)}</p>
      ))}
      <p className="mt-auto text-caption text-muted">{W.saved}</p>
    </aside>
  );
}

/** `only`: one tool's own end, while another tool's setup still waits. */
function Done({ run, only }: { run: FirstRunState; only?: string }) {
  const go = useNavigate(), open = useOpenTidewater();
  const steps = (run.steps ?? []).filter((s) => !only || s.tool === only);
  const name = steps[0]?.menu ?? steps[0]?.tool_name ?? "";
  const later = !!only && steps.some((s) => s.state === "skipped");
  const made = steps.filter((s) => s.state === "done" && s.made.length);
  const none = !(run.steps ?? []).length && !(run.waiting ?? []).length;
  return (
    <Card>
      <h1 className="page-title text-title">{!only ? W.doneTitle : later ? W.toolLater(name) : W.toolDone(name)}</h1>
      {later && <p className="mt-2 text-muted">{W.toolLaterLead}</p>}
      {made.length > 0 && <>
        <p className="mt-2 text-muted">{W.doneLead}</p>
        <ul className="mt-4 flex flex-col gap-3" aria-label={W.doneLead}>{made.map((s) => (
          <li key={`${s.tool}/${s.id}`}><span className="font-medium">{s.title}</span>
            <ul className="text-muted">{s.made.map((m) => <li key={m}>{m}</li>)}</ul></li>
        ))}</ul>
      </>}
      {none && <div className="mt-4 flex flex-col gap-2"><p>{W.noTools}</p><CopyBox text={W.noToolsCommand} /><p className="text-muted">{W.noToolsAfter}</p></div>}
      {!none && <p className="mt-4">{W.doneNext([...new Set(steps.map((s) => s.menu ?? s.tool_name))])}</p>}
      <div className="mt-4"><Button variant="primary" onClick={() => { if (only) go("/"); else open(); }}>{W.openConsole}</Button></div>
    </Card>
  );
}

/** What the person typed wins over what the tool last said, but only in the fields on the page: any other value is the
 * tool's own (the name of the list it shows now, say) and is sent back as it last was. */
function merged(view: Answer["view"] | undefined, typed: Values): Values {
  const said = view?.values ?? {};
  const drawn = new Set((view?.fields ?? []).map((f) => f.key));
  return { ...said, ...typed, ...Object.fromEntries(Object.entries(said).filter(([k]) => !drawn.has(k))) };
}

/** After a press: the server's values, but a refused form loses nothing the person typed. An empty value for a field the
 * answer does not complain about is no answer to it; one it does complain about was cleared on purpose (a pasted key). */
function afterSend(view: Answer["view"] | undefined, typed: Values): Values {
  const wrong = view?.field_errors ?? {};
  const refused = !!view?.error || Object.keys(wrong).length > 0;
  const drawn = new Set((view?.fields ?? []).map((f) => f.key));
  const said = Object.entries(view?.values ?? {}).filter(([k, v]) => v || !refused || !drawn.has(k) || wrong[k]);
  return { ...typed, ...Object.fromEntries(said) };
}

/** A step without a page to draw: no short page, nothing to fill in and nothing to follow. */
const onlySays = (view: View) => !view.mode && !view.fields?.length && !view.items?.length && !view.link;

/** One tool's step: reads its view, sends what was filled in and leads on. */
export function StepPanel({ step, wanted, back, onward, after, again, setup, linked, before, ownPage }: { /** Shown when the step only says whether the tool is on (the toolkit's shared setup): its own page then does the asking. */ ownPage?: ReactNode; /** Its level and region were confirmed before: the way back from "Confirm on AWS". */ before?: () => void; /** And its setup file has a link that leads back (setup/tools/AwsBack.tsx). */ linked?: boolean; /** In the first setup's tools part (setup/tools/ToolsPart.tsx): it has its own way to stop. */ setup?: boolean; step: Step; /** The address named it: the person came to do it. */ wanted: boolean; /** null: no step to go back to. */ back: (() => void) | null; onward: () => void; after: (r: StepReply, stay?: boolean) => void;
  again: (to: { tool: string; id: string }) => void }) {
  const url = stepUrl(step);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [values, setValues] = useState<Values>({});
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [sent, setSent] = useState(false);
  const [presses, setPresses] = useState(0);
  const form = useRef<HTMLDivElement>(null);
  const [goTo, setGoTo] = useState<{ tool: string; id: string } | null>(null); // an earlier step the tool needs again
  const [other, setOther] = useState<OtherAccount | undefined>();   // another account than the one entered: nothing was connected
  const seen = useRef(false);   // "Try again" was pressed on that page: a look that says the same once more does not bring it back; the next press may
  const under = useRef(false);  // an answer is on its way: a second press does nothing
  const [got, setGot] = useState(() => savedFile(step.tool));       // the setup file as it was last saved
  const download = (f: OwnFile) => { save.text(f.text, f.name); keepSaved(step.tool, f.text); setGot(f.text); };
  const picked = linked ? pickedFor(answer?.view) : null;
  const byLink = useToolView(step.tool, !!picked, follow.every), getFile = useSetupFile(step.tool, byLink);
  const poll = !!answer?.view?.poll;
  // A page that showed work being done stays when it is finished, so the person can read what was made.
  const worked = useRef<View["items"] | null>(null);
  if (answer?.status === "working") worked.current = answer.view.items ?? [];
  const look = useQuery({ queryKey: ["first-run-step", step.tool, step.id], queryFn: () => getJson<StepReply>(url),
    refetchInterval: poll ? 2000 : false });
  const taken = useRef<StepReply | undefined>(undefined);
  const take = (got: StepReply | undefined) => {
    if (!got?.answer || got === taken.current) return;
    taken.current = got;
    setAnswer(got.answer);
    setOther(seen.current ? undefined : readOther(got.other_account, got.other_stack));
    setGoTo(got.back ?? null);
    setValues((v) => merged(got.answer?.view, v));
    if (got.back || got.step.state !== step.state) after(got, !!worked.current);
  };
  // Done while the page waits for AWS: whether it was done here or in the page AWS's link opened is AwsBack's to say.
  useEffect(() => { if (!picked || look.data?.step.state !== "done") take(look.data); }, [look.data]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the page shows is what is sent: a field nobody touched goes with the starting value it shows.
  const shown = Object.fromEntries((answer?.view?.fields ?? []).filter((f) => f.default).map((f) => [f.key, f.default as string]));

  const send = async (path: string, body?: unknown, keep?: Values) => {
    if (under.current) return;
    under.current = true;
    seen.current = false;
    setBusy(true);
    setProblem(null);
    try {
      const r = await postJson<StepReply>(path, body ?? {});
      setSent(true);
      setOther(readOther(r.other_account, r.other_stack));
      if (r.answer) {
        setAnswer(r.answer);
        setGoTo(r.back ?? null);
        setValues({ ...afterSend(r.answer.view, values), ...keep });
      }
      after(r, !!worked.current);
    } catch (e) {
      setProblem(e);
    } finally {
      under.current = false;
      setBusy(false);
      setPresses((n) => n + 1);
    }
  };
  // After a press that was refused, the cursor is in the first field that has something wrong.
  useEffect(() => { if (presses) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus(); }, [presses]);
  const mode = answer?.view?.mode;
  // A new short page starts at its top, with the keyboard at its title.
  const page = other ? "other" : isShort(mode) ? mode : undefined, last = useRef(page);
  useEffect(() => {
    if (page !== last.current && last.current !== undefined) { window.scrollTo?.(0, 0); form.current?.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true }); }
    last.current = page;
  }, [page]);
  const over = step.state === "done" || step.state === "skipped";
  // Back from "Confirm on AWS" the region stays the one the file was made for, whatever the tool says it starts with.
  const press = (a: string) => void send(url, { action: a, input: {} }, picked && byLink.data?.state?.first ? { region: byLink.data.state.region } : undefined);
  const goBackNow: (() => void) | null = !answer || busy ? null
    : before && mode === CONFIRM ? before
    : mode && SERVER_BACK.has(mode) ? () => press("back")
    : answer.status !== "working" ? back : null;
  useBrowserBack(goBackNow, busy || answer?.status === "working");
  const action = step.state === "partly-done" && !mode ? "retry" : !sent && step.state === "pending" && !mode ? "start" : "continue";
  const label = step.state === "partly-done" ? answer?.view?.continue_label ?? W.tryAgain
    : mode === REGION ? T.region.next : answer?.view?.continue_label ?? W.continue;
  const fieldErrors = problem instanceof ApiError ? problem.fields : {};
  const toAws = mode === CONFIRM ? answer?.view?.link : undefined;   // one main button: AWS's page first, then going on here
  const file = over || goTo ? null : ownFile(answer?.view, step.tool), hasFile = !!file && got === file.text;   // and the file before both
  // Every tool's steps, when AWS's page is the one that takes a file; else the tool's own, with its link in them.
  const at = file ? stackIn(toAws?.url) : null, into = useToolsAccount(), sameTool = useSameAccount(step.tool), number = sameTool?.number ?? into.number;
  const way = useAwsWay(at && { page: "create-stack", ...at, account: number, plain: toAws?.url });
  const steps = at && file && [...openSteps(way, { page: "create-stack", account: number }), ...createSteps({ ...at, row: "",
    file: <Download words={C.aws.download} again={T.confirm.again} has={hasFile} get={() => download(file)} /> })];
  const open = toAws && !over && !goTo && <><OpenPage href={toAws.url} words={toAws.label} />
    {file && <div className="mt-2.5"><Download words={C.aws.download} again={T.confirm.again} has={hasFile} get={() => download(file)} /></div>}</>;
  if (ownPage && !sent && answer?.status === "waiting" && onlySays(answer.view)) return <>{ownPage}</>;
  if (picked) {
    const fetch = async (of: Picked | null) => {
      if (under.current) return;
      under.current = true;
      setBusy(true);
      setProblem(null);
      try { await getFile(of); } catch (e) { setProblem(e); } finally { under.current = false; setBusy(false); }
    };
    return (
      <div ref={form} onClickCapture={onePress} className="flex flex-col gap-4">
        <AwsBack tool={step.tool} picked={picked} read={byLink} busy={busy} download={(of) => void fetch(of)} back={before ?? (() => press("back"))}
          onward={async () => { const r = await look.refetch(); if (r.error) throw r.error; take(r.data); }} />
        {problem != null && <Problem error={problem} />}
      </div>
    );
  }
  if (other) {
    const stack = /[?&]stackName=([A-Za-z][A-Za-z0-9-]*)/.exec(answer?.view?.link?.url ?? "")?.[1]
      ?? (step.id === "turn-on" ? `tidewater-${step.tool}` : OLD_STACK);   // each of these tools has a stack of its own name; a step that says none is an older S3's
    return <div ref={form} onClickCapture={onePress}><OtherAccountPage tool={step.tool} other={other} stack={stack} again={async () => {
      // The page itself is asked for again: a refusal by the console comes without one.
      seen.current = true;
      const r = await look.refetch();
      if (r.error) { seen.current = false; throw r.error; }
      const now = r.data?.answer;
      if (now) {
        setAnswer({ ...now, view: { ...now.view, error: undefined } });
        setValues((v) => merged(now.view, v));
      }
      setOther(undefined);
    }} /></div>;
  }
  return (
    <div ref={form} onClickCapture={onePress} className="flex flex-col gap-4">
      {!answer && look.isPending && <Loading what={step.title} />}
      {!answer && look.isError && <Problem error={look.error} />}
      {answer && <StepView step={step} steps={steps || undefined} open={open} answer={over && worked.current?.length ? { ...answer, view: { ...answer.view,
        items: worked.current.map((i) => ({ ...i, state: "made" })) } } : answer} values={values} onValues={setValues} errors={fieldErrors} />}
      {over && step.state === "done" && <p className="text-muted">{answer?.made.length || !step.made.length ? W.stepDone : step.made.join(" ")}</p>}
      {step.state === "skipped" && <p className="text-muted">{W.stepSkipped}</p>}
      {problem != null && <Problem error={problem} details={problem instanceof ApiError ? problem.details : undefined} />}
      <ButtonRow className="max-md:[&>*]:min-h-[44px]">
        {goTo ? (
          <Button variant="primary" onClick={() => again(goTo)}>{answer?.view?.continue_label ?? W.goBackTo}</Button>
        ) : over ? (
          <>
            <Button variant={wanted && step.state === "skipped" ? "default" : "primary"} onClick={onward}>{W.continue}</Button>
            {step.state === "skipped" && <Button variant={wanted ? "primary" : "default"} disabled={busy || !answer} onClick={() => void send(url, { action, input: { ...shown, ...values } })}>{W.doNow}</Button>}
          </>
        ) : answer?.status !== "working" && (
          <NextButton disabled={busy || !answer} onClick={() => void send(url, { action, input: { ...shown, ...values } })}>{label}</NextButton>
        )}
        {!setup && step.skippable && step.state !== "done" && step.state !== "skipped" && (
          <Button disabled={busy} onClick={() => void send(`${url}/skip`)}>{W.skip}</Button>
        )}
        {goBackNow && <Button variant={setup ? "default" : "ghost"} onClick={goBackNow}>{W.back}</Button>}
      </ButtonRow>
      {setup && mode === CONFIRM && !over && !goTo && <FinishLater at={`/first-run?step=${step.tool}/${step.id}`} />}
      {answer?.view?.help_topic && <AiHelp topic={answer.view.help_topic} tool={step.tool} error={answer.view.details} />}
    </div>
  );
}

/** /first-run: the step shell. */
export function FirstRunPage() {
  // Read a moment ago by the page around this one. Asked again at once, the answer could already name an earlier step that the tool opened
  // again meanwhile, and that step was drawn without the reason why.
  const run = useFirstRun(true, 2000);
  const qc = useQueryClient();
  const [at, setAt] = useState<{ tool: string; id: string } | null>(null);
  // An address that names a step opens it at once, also after Skip for now and while another tool's step still waits; one
  // that waits for its own tool's steps before it opens the first of those, and one that is not there changes nothing.
  const { search, hash, state: sent } = useLocation();
  const [fresh] = useState(() => hash === "#start");
  const [wanted] = useState(() => named(search));
  // A tool with a page of its own is turned on there (docs/console-plugins.md section 5), whatever link led here.
  const me = useMe().data, plugins = usePlugins(me).data?.plugins;
  const ownPage = plugins?.some((p) => p.setup_page && p.id === wanted?.tool);
  const [came, setCame] = useState(false);
  const [mine, setMine] = useState<Mine | null>(null);
  const there = !came ? run.data?.steps?.find((s) => same(s, wanted)) : undefined;
  if (there) {
    setCame(true);
    setMine({ tool: there.tool, alone: true });
    if (mayOpen(there, run.data!)) setAt(wanted);
  }
  // What is next: the same tool's own next step, whatever waits in another; then, unless the person came for that tool
  // alone, the first step that waits in any.
  const own = mine && nextOf(run.data?.steps, mine.tool);
  const next = own ? { tool: own.tool, id: own.id } : mine?.alone ? null : run.data?.current ?? null;
  const shown = at ?? next;
  const working = (tool: string) => setMine((m) => ({ tool, alone: !!m?.alone }));
  // Connect AWS, once it is on the page, stays on the page until this tab itself is done with it. Setup may be moved on
  // in another tab (AWS brings the person back in a new one), and what is read here again when the window gets focus
  // then names a later step: this tab must not draw that by itself. Its own pages say what happened (ConnectAws.tsx).
  const held = useRef<{ step: Step; open: boolean } | null>(null);
  const asked = there ? undefined : run.data?.steps?.find((s) => same(s, shown)); // not before the step named is on the page: the one to do now would be held
  if (asked?.id === CONNECT_STEP && !same(held.current?.step, asked)) held.current = { step: asked, open: true };
  const [on, setOn] = useState<Told | null>(null);   // Amazon S3 was turned on just now: said once, before what comes next
  const kept = held.current?.open ? held.current.step : null;
  // The window says which step this is, so a title from the page before (the example's) never stays.
  const titled = kept ?? asked;
  useWindowTitle(!run.data ? null : titled ? `${titled.title} · ${W.brand}` : run.data.current ? W.brand : W.doneTitle);
  // What comes next is the server's to say, read again once the step is done: a step, or nothing.
  const [nextKnown, setNextKnown] = useState(false);
  const open = useOpenTidewater();
  const last = setupOver(run.data), aws = useSignInChoice(!!on).data?.on === true;
  if (ownPage) return <Navigate to={toolPath(wanted!.tool)} replace />;
  if (on) return <ToolOnPage told={on} next={!nextKnown ? null : last ? "end" : "more"} aws={aws} onward={() => { if (last) open(); else setOn(null); }} />;
  if (run.isPending) return <main className="p-6"><Loading what={W.loading} /></main>;
  if (run.isError) return <main className="p-6"><Problem error={run.error} /></main>;
  const state = run.data;
  if (state.phase === "setup-code" || state.phase === "owner") {
    return (
      <main className="mx-auto max-w-[480px] p-6"><Card><p>{W.notReady}</p>
        <div className="mt-4"><Button variant="primary" onClick={() => window.location.assign(state.setup || "/signin/setup")}>{W.toSetup}</Button></div></Card></main>
    );
  }
  const steps = state.steps ?? [];
  // A new setup with no step here: each tool is turned on from its own page, and Home lists them.
  if (fresh && !steps.length && !(state.waiting ?? []).length) return <Navigate to="/" replace state={sent} />;   // with "AWS is now your normal sign-in", if that was sent along
  const index = steps.findIndex((s) => same(s, shown));
  const step = index >= 0 ? steps[index] : null;
  // Back is the step before, but not another tool's that still waits: the person did not come from there.
  const before = index > 0 && (steps[index - 1].tool === steps[index].tool || isOver(steps[index - 1])) ? steps[index - 1] : null;
  /** Takes a step's answer; done once the server has said again where setup stands. */
  const after = (r: StepReply, stay = false): Promise<unknown> => {
    working(r.step.tool);
    // The tool needs an earlier step again: this step stays on the page, with the reason, until the person goes there.
    if (r.back) setAt({ tool: r.step.tool, id: r.step.id });
    const read = Promise.all([["first-run"], ["budget"]].map((queryKey) => qc.invalidateQueries({ queryKey })));
    if (stay && r.step.state === "done") setAt({ tool: r.step.tool, id: r.step.id });
    else if (r.step.state === "done" || r.step.state === "skipped") {
      setAt(null);
      void qc.removeQueries({ queryKey: ["first-run-step", r.step.tool, r.step.id] });
    }
    return read;
  };
  const onward = () => { // to the step that is next (this tool's own first); the last one is followed by "done"
    if (step) qc.removeQueries({ queryKey: ["first-run-step", step.tool, step.id] });
    setAt(null);
  };
  const again = (to: { tool: string; id: string }) => {
    // Both steps are asked for afresh: what they last said is over.
    if (step) qc.removeQueries({ queryKey: ["first-run-step", step.tool, step.id] });
    qc.removeQueries({ queryKey: ["first-run-step", to.tool, to.id] });
    void qc.invalidateQueries({ queryKey: ["first-run"] });
    working(to.tool);
    setAt(to);
  };
  // Connect AWS in one visit draws its own pages and its own list of them (connect-words.ts).
  const connect = kept ?? (step?.id === CONNECT_STEP ? step : null);
  if (connect) return <ConnectAws key={`${connect.tool}/${connect.id}`} step={connect} onStep={(r, told) => { if (held.current) held.current.open = false; setNextKnown(false); setOn(told); void after(r).then(() => setNextKnown(true)); }} />;
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <Rail run={state} at={step} pick={(s) => { if (s.state !== "done") working(s.tool); setAt({ tool: s.tool, id: s.id }); }} />
      <main className="min-w-0 flex-1 p-6">
        <div className="mx-auto flex max-w-[640px] flex-col gap-4">
          <AwsOnBox />
          {step ? <StepPanel key={`${step.tool}/${step.id}`} step={step} wanted={same(step, wanted)} after={after} again={again} onward={onward}
            back={before && (() => setAt({ tool: before.tool, id: before.id }))} /> : state.phase === "done" ? <Done run={state} /> : <Done run={state} only={mine?.alone && steps.some(waits) ? mine.tool : undefined} />}
        </div>
      </main>
    </div>
  );
}
