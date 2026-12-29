import { Check, ExternalLink } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { AccountNumber, inFours } from "@/components/ui/account-number";
import { Loading, Problem } from "@/components/blocks/page-head";
import { Labels } from "@/components/ui/labels";
import { OutLink } from "@/components/ui/out-link";
import { UNREADABLE, postJson } from "@/lib/api";
import { save } from "@/lib/save";
import { useWaits } from "@/lib/one-window";
import { cn } from "@/lib/utils";
import { HelpPair } from "@/pages/setup/HelpPair";
import { NumberField, NotThisPage, OtherAccountPage, YesPage, badValue, twelve, type Told } from "@/pages/setup/tools/account";
import { AccountPage, MayPage } from "@/pages/setup/tools/before";
import { ConfirmPage, RegionPage, ShortFrame } from "@/pages/setup/tools/pages";
import { onePress, Title } from "@/pages/setup/tools/parts";
import { T } from "@/pages/setup/tools/words";
import { inNew, start, switchRole, useNewAccount } from "@/pages/sign-in/new-account";
import { OpenStack } from "@/pages/setup/aws/AwsSteps";
import { lookIn, M, ManageCard, openIn, valueIn } from "@/pages/setup/aws/manage";
import { InTurn } from "@/pages/setup/aws/turn";
import { SIGN_UP } from "@/pages/sign-in/setup-words";
import { stackIn, useAwsWay } from "@/pages/setup/aws/way";
import { ACCOUNT, isAccount, keepPlace, placeNow, useAwsAccount, useIdentityCenter } from "@/pages/sign-in/state";
import { connectApi, type Action, type ConnectReply } from "./connect-api";
import { Box, BoxTitle, BTN, Btn, PRIMARY, Todo, Buttons, HelpDialog, LinkBtn, Note, Rich, Rows } from "./connect-parts";
import { C, HELP, OLD_STACK, OWN, STACK, exactHelp, explainHelp, regionName, type Help, type Page, type Path } from "./connect-words";
import { useSameAccount } from "@/pages/setup/choices";
import { FinishLater } from "@/pages/setup/order/later";
import { ToConsole } from "./Nudge";
import type { Step } from "./state";

// Connect AWS in one visit: the eight pages, their help dialogs and Explain with AI. One trip: this page, AWS's own pages in a window of their own (lib/aws-window.ts; the steps stay in view), and AWS sends
// that window back with the answer. Nothing here talks to AWS; the step on the server does (connect-api.ts). The region, "Confirm on
// AWS", the pages about the account and what is on are short pages (setup/tools/pages.tsx, account.tsx). No page moves on by itself, but for two presses made for the person: the
// account check when its number was entered earlier, and the end once every test passed. Two tabs: the one left on "Confirm on AWS" stays as it was until AWS has brought the person back in the other.
// It looks every few seconds while it is in sight (and when it gets focus, or a button is pressed), then says "You're back from AWS", and
// keeps saying only that, wherever setup has got to since, until it is refreshed. A refresh makes it a tab like any other.

/** How often the tab left on "Confirm on AWS" looks whether AWS has brought the person back in another one. */
export const follow = { every: 4000 };

export { save };
/** Which answers the downloaded file was made with, kept for this browser tab: with AWS opened in this same window, Back
 *  from there must not ask for the download again. Other answers make another file, and so does another account number or none:
 *  the file is for the account whose number was kept when it was made. */
const GOT_FILE = "tw_connect_file";
const fileFor = (s: { path: string; region: string }, number: string | null) => [s.path, s.region, number ?? ""].join("|");
/** The name for a new stack, as the tool's own address on AWS says it. One that says none is an older tool, whose stack was named tidewater. */
const newName = (s?: ConnectReply["state"]) => stackIn(s?.upload)?.stack ?? OLD_STACK;
const gotFile = () => { try { return sessionStorage.getItem(GOT_FILE) ?? ""; } catch { return ""; } };
const forgetFile = () => { try { sessionStorage.removeItem(GOT_FILE); } catch { /* kept for this page only */ } };

/** AWS's answer has arrived, in whichever tab: the step is on the question or past it, or finished. */
const arrived = (r: ConnectReply) =>
  r.step.state === "done" || (!!r.state.returned && (r.state.page === "confirm" || r.state.page === "done"));

/** Every test that could be tried said yes, the sign-in among them: as the step itself asks before it is finished. */
const passed = (s: ConnectReply["state"]) => s.page === "done" && s.checks?.[0]?.ok === true && !s.checks.some((c) => c.ok === false);
/** For "Amazon S3 is on": the account, and the number of buckets in the tool's own sentence ("There are 6."). */
export const told = ({ state: s, leftStack }: ConnectReply): Told => {
  const n = /^There (?:is|are) ([\d,]+|one|none)\b/.exec(s.checks?.[1]?.words ?? "")?.[1];
  return { account: s.returned?.account || undefined, found: n === "one" ? "1" : n === "none" ? "0" : n, checks: s.checks ?? undefined, left: leftStack };
};

/** "Open the new account" was passed, by the account's number, kept for this browser tab: Back from AWS's page in this same window must not
 *  start there again. */
const OPENED = "tw_new_account_open";
const openedBefore = () => { try { return sessionStorage.getItem(OPENED) ?? ""; } catch { return ""; } };
/** The pages in the list at the side, for the kind of account that was picked. */
const pagesOf = (path: Path, page: Page, apart: boolean): Page[] =>
  ["intro", ...(path === "none" ? ["signup" as const] : []), "details", ...(apart ? ["open" as const] : []), "aws", page === "paste" ? "paste" : "confirm", "done"];

const about = (id: string, bad: boolean) => ({ id, "aria-invalid": bad || undefined, "aria-describedby": bad ? `${id}-err` : `${id}-help` });

/** The list of pages at the side, with the one that is open. */
function Rail({ pages, page }: { pages: Page[]; page: Page }) {
  const at = pages.indexOf(page);
  return (
    <aside className="flex flex-col border-line bg-panel px-[18px] py-[22px] max-[860px]:border-b max-[860px]:py-3.5 min-[861px]:border-r">
      <div className="mb-4 max-[860px]:mb-1"><ToConsole /></div>
      <div className="mb-7 flex items-center gap-3 font-semibold leading-tight max-[860px]:mb-3">
        <img src="/app/brand/tidewater-icon-light.svg" alt="" width={38} height={38} className="brand-light size-[38px]" />
        <img src="/app/brand/tidewater-icon-dark.svg" alt="" width={38} height={38} className="brand-dark size-[38px]" />
        <div>{C.brand}<small className="block text-[14px] font-normal text-muted">{C.setup}</small></div>
      </div>
      <ol aria-label={C.steps} className="grid gap-1 max-[860px]:flex max-[860px]:gap-1.5">
        {pages.map((p, n) => {
          const done = n < at, now = n === at;
          return (
            <li key={p} aria-current={now ? "step" : undefined}
              className={cn("flex items-center gap-3 rounded-[9px] p-2.5 max-[860px]:h-[5px] max-[860px]:flex-1 max-[860px]:p-0",
                now ? "bg-accent-soft font-medium text-accent max-[860px]:bg-accent" : done ? "text-fg max-[860px]:bg-ok" : "text-muted max-[860px]:bg-line-2")}>
              <span aria-hidden className={cn("grid size-[26px] flex-none place-items-center rounded-full border text-[13px] max-[860px]:hidden",
                done ? "border-ok bg-ok-soft text-ok" : now ? "border-accent" : "border-line-2")}>
                {done ? <Check className="size-3.5" strokeWidth={2.6} /> : n + 1}
              </span>
              <span className="max-[860px]:sr-only">{C.names[p]}</span>
            </li>
          );
        })}
      </ol>
      <p className="mt-auto pt-6 text-[14px] text-muted max-[860px]:hidden">{C.saved}</p>
    </aside>
  );
}

/** Drawn as the first setup's short pages, in its frame. */
const Short = createContext(false);

/** A page's title and the line under it; the setup's own title in the short way. The large title of the long way is this visit's alone, so not PageTitle. */
function Head({ title, lead, help }: { title: string; lead?: string; help?: ReactNode }) {
  if (useContext(Short)) return <Title title={title} lead={lead} beside={help} />;
  return (
    <>
      <div className={cn(help && "flex items-start justify-between gap-3")}>
        <h1 tabIndex={-1} className="page-title mb-2.5 text-[38px] leading-[1.1] outline-none [text-wrap:balance] max-[860px]:text-[32px]">{title}</h1>{help}</div>
      {lead !== undefined ? <p className="mb-7 max-w-[58ch] text-[17px] text-muted">{lead}</p> : <div className="mb-4" />}
    </>
  );
}

/** The parts of a page under each other, without a box. */
const Plain = ({ children }: { children: ReactNode }) => <div className="flex flex-col gap-4">{children}</div>;
/** The sign beside "ask an assistant". */
const ChatIcon = () => (
  <svg width="17" height="17" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden className="flex-none">
    <path d="M2 3h12v8H7.5L4.5 13.6V11H2z" /></svg>
);

/** In the first setup (setup/tools/ToolsPart.tsx) the pages are in its frame. */
export interface ShortWay { /** Back from the first page: "Which tools do you want?". */ back: () => void; /** The region was chosen and confirmed before: "Confirm on AWS" is the first page. */ chosen?: boolean }

/** The pages of the step that connects AWS, one after the other. The server keeps where the person is, so a reload or AWS's link carries on there. */
export function ConnectAws({ step, onStep, short }: { step: Step; /** The step is finished: on to what is next. */ onStep: (r: ConnectReply, told: Told) => void; short?: ShortWay }) {
  const nav = useNavigate();
  const qc = useQueryClient();
  const [reply, setReply] = useState<ConnectReply | null>(null);
  const last = useRef<ConnectReply | null>(null);
  last.current = reply;
  const api = useMemo(() => connectApi(step, () => last.current), [step.tool, step.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [failed, setFailed] = useState<unknown>(null);
  const [path, setPath] = useState<Path>("have");
  const [region, setRegion] = useState("us-east-1");
  const [value, setValue] = useState("");
  const [beside, setBeside] = useState(""); // the account number typed beside a pasted value: the step compares
  const [wrong, setWrong] = useState<Record<string, string>>({}); // what is wrong with a field, under it
  const [problem, setProblem] = useState<unknown>(null);          // a refusal that belongs to no field
  const [busy, setBusy] = useState(false);
  const under = useRef(false);   // an answer is on its way: a second press does nothing
  const [help, setHelp] = useState<Help | null>(null);
  const [why, setWhy] = useState(""); // why AWS's link brought the person to the paste box (C.paste.why)
  const [got, setGot] = useState(gotFile); // the answers the setup file was downloaded with
  // AWS brought the person back in another tab while this one was on "Confirm on AWS": this one says so, and nothing else,
  // until it is refreshed. It is never set back: no look and no press of this tab's takes it off that line.
  const [elsewhere, setElsewhere] = useState(false);
  const [asks, setAsks] = useState(false);     // the test pressed for the person was refused: the page with its button
  const turned = useRef(false);                // past the page setup opened at: from then on the keyboard goes to each new heading
  // A link that is not this setup's opened the paste box while "This is a different AWS account" is there: the box is this tab's alone, so
  // that page, which any request to the step takes away, is behind its Back.
  const [boxed, setBoxed] = useState(false);
  // A separate account for Tidewater (sign-in/new-account.ts): made before this step or from here, and opened on AWS before the setup file.
  const apartQ = useNewAccount(), apart = apartQ.data;
  const [opened, setOpened] = useState(openedBefore);
  const passOpen = (number: string) => { try { sessionStorage.setItem(OPENED, number); } catch { /* kept for this page only */ } setOpened(number); };
  const [notThis, setNotThis] = useState(false);   // "No, use another account" was pressed: what happens next, and nothing has changed yet
  const otherTool = useSameAccount(step.tool);
  const [inMain, setInMain] = useState(false);     // the setup was done in another account than the new one: a page of its own
  const [root, setRoot] = useState(0);
  const stale = useRef(false);
  const carryOnThere = () => { stale.current = true; setElsewhere(true); setHelp(null); setProblem(null); setWrong({}); };
  const col = useRef<HTMLDivElement>(null);
  const seen = useRef<Page | null>(null);

  /** Reads the step and shows it, with what AWS's link brought: `mark` is the end of the address it leads to, "" without one. */
  const arrive = async (mark: string, here: () => boolean) => {
    let r = await api.read();
    // Back from AWS's link and the value was not kept: the console sends the browser to the paste box, with the reason
    // (#paste-signed-out, #paste-old, #paste-unusable), which the page says in words. The step opens it only when the answers so far allow it; else the page stays where it was.
    // Any website can send the browser here, so "This is a different AWS account" is not given up for it.
    const other = mark === "#paste-other-account";
    const paste = !other && (mark === "#paste" || mark.startsWith("#paste-"));
    const box = paste && !!r.otherAccount && r.step.state !== "done";
    if (paste && !box && r.state.page !== "paste" && r.step.state !== "done") {
      last.current = r;
      const to = await api.act("go", { page: "paste" }).catch(() => null);
      if (to && !to.error) r = to;
    }
    if (!here()) return;
    if (paste) setWhy(mark.slice("#paste-".length));
    setBoxed(box);
    if (other) setInMain(true);
    if (window.location.hash && (paste || other || mark === "#confirm" || mark === "#other-account")) window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    setReply(r);
    setPath(r.state.path);
    if (r.state.region) setRegion(r.state.region);
  };
  useEffect(() => {
    let here = true;
    arrive(window.location.hash, () => here).catch((e) => { if (here) setFailed(e); });
    return () => { here = false; };
  }, [api]); // eslint-disable-line react-hooks/exhaustive-deps

  /** One action of the step. A refusal stays on the page, in the server's own words; null then. */
  const act = async (action: Action, input?: Record<string, string>): Promise<ConnectReply | null> => {
    if (stale.current) return null; // the step is the other tab's now: nothing of this one's acts on it
    if (under.current) return null;
    under.current = true;
    setBusy(true);
    setProblem(null);
    setWrong({});
    try {
      // A tab left on "Confirm on AWS" that was never told it is looked at again (no focus event) must not act on a step
      // that AWS's answer has moved on in another tab: it looks first, and then says "You're back from AWS" instead.
      if (last.current?.state.page === "aws" && last.current.step.state !== "done") {
        const seenNow = await api.read().catch(() => null);
        if (stale.current) return null;
        if (seenNow && arrived(seenNow)) { carryOnThere(); return null; }
      }
      const r = await api.act(action, input);
      if (stale.current) return null;
      setReply(r);
      if (r.inMain) { setInMain(true); return null; }
      if (!r.error && !Object.keys(r.fieldErrors).length) {
        setBoxed(false);
        if (r.state.region) setRegion(r.state.region); // AWS's answer says where the stack is
        return r;
      }
      setWrong(r.fieldErrors);
      if (r.error) setProblem(new Error(r.error));
      return null;
    } catch (e) {
      setProblem(e);
      return null;
    } finally {
      under.current = false;
      setBusy(false);
    }
  };
  const acting = useRef(act);
  acting.current = act;
  const passing = useRef((_past: boolean) => {});
  passing.current = (past) => passOpen(past ? apart?.account ?? "" : "");

  // The browser's own Back and Forward move between the pages, as the page's Back does: the step opens the page (it
  // is saved there) or refuses, and then the page that is open stays.
  useEffect(() => {
    const popped = (e: PopStateEvent) => {
      const to = (e.state as { twConnect?: Page } | null)?.twConnect;
      if (!to || !(to in C.names)) return;
      if (to === "open" || to === "aws") passing.current(to === "aws");
      if ((to === "open" ? "aws" : to) === last.current?.state.page) return;
      void acting.current("go", { page: to === "open" ? "aws" : to }).then((r) => {
        const at = last.current?.state.page;
        if (!r && at) window.history.replaceState({ ...window.history.state, twConnect: at }, "");
      });
    };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, []);
  // Two tabs. When this one gets focus again, and every few seconds while it waits on "Confirm on AWS", the step is read. A tab on "Confirm on AWS" takes one thing only from it:
  // AWS's answer arrived in another tab (this one says "You're back from AWS", whatever page the other has reached since,
  // and stays on that until refreshed). A tab on a later page takes that the connection was tested or the step finished
  // in the other one (it shows that, not a refusal at the next press). Anything else stays as it was: a look changes
  // nothing on the server, and a failed one nothing here.
  const now = useRef({ busy, onStep });
  now.current = { busy, onStep };
  useEffect(() => {
    let here = true, looking = false;
    const look = async () => {
      const was = last.current;
      if (looking || stale.current || !was || now.current.busy || document.visibilityState === "hidden" || was.step.state === "done") return;
      looking = true;
      try {
        const r = await api.read();
        if (!here || stale.current || now.current.busy || last.current !== was) return;
        if (was.state.page === "aws") { if (arrived(r)) carryOnThere(); return; }
        const take = () => { setProblem(null); setWrong({}); setReply(r); if (r.state.region) setRegion(r.state.region); };
        const connected = (s: ConnectReply["state"]) => s.page === "done" && !!s.checks && !s.checks.some((c) => c.ok === false);
        if (r.step.state === "done") { setReply(r); now.current.onStep(r, told(r)); return; }
        if (connected(r.state) && !connected(was.state)) take();
      } catch { /* this tab stays as it was */ } finally { looking = false; }
    };
    const seenAgain = () => void look();
    window.addEventListener("focus", seenAgain);
    document.addEventListener("visibilitychange", seenAgain);
    const timer = setInterval(() => { if (last.current?.state.page === "aws") seenAgain(); }, follow.every);
    return () => { here = false; clearInterval(timer); window.removeEventListener("focus", seenAgain); document.removeEventListener("visibilitychange", seenAgain); };
  }, [api]);
  useEffect(() => {
    if (!elsewhere) return;
    window.scrollTo?.(0, 0);
    col.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [elsewhere]);
  // The step says which page is open. A new page is one more entry in the browser's history, starts at its top, and has
  // the keyboard at its heading.
  const there = apart?.state === "made" && reply?.state.path === "new";   // the setup goes on in the new account
  const at = boxed ? "paste" : reply?.state.page === "aws" && there && opened !== apart.account ? "open" : reply?.state.page;
  useEffect(() => {
    if (!at) return;
    if (at !== "confirm") { setAsks(false); setNotThis(false); }
    if (at !== "paste") setWhy("");
    if (seen.current === null) {
      seen.current = at;
      window.history.replaceState({ ...window.history.state, twConnect: at }, "");
      return;
    }
    if (seen.current === at) return;
    seen.current = at;
    if (window.history.state?.twConnect !== at) window.history.pushState({ ...window.history.state, twConnect: at }, "");
    turned.current = true;   // a page that waits first gets the keyboard once it is drawn, below
    window.scrollTo?.(0, 0);
    col.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [at]);

  // The first page and "Use another account" are about the number itself, whatever kind of account was picked before.
  const front = at === "intro" || at === "which";
  const typed = useAwsAccount(!!reply);   // the account typed earlier in the setup. None typed, or it can't be read: as none
  const number = there ? apart.account : !typed.isError && isAccount(typed.data?.number) ? typed.data.number : null;
  // The account AWS sign-in seems to come from, when it is another one than the number: the server's hint. Only with that sign-in on.
  const ic = useIdentityCenter(at === "which").data;
  const signInAccount = ic?.on && isAccount(ic.other_account) ? ic.other_account : null;

  // The account another tool is on in: shown beside the steps and in the message. AWS's value is compared by the server, as without it.
  const same = short && !there && otherTool && (!number || number === otherTool.number) ? otherTool : undefined, given = number ?? same?.number ?? null;   // the server compares AWS's value with it: no page asks for one then

  // Pressed for the person, once each and never after a refusal: the test, when the step has the account matched by its number, and the
  // end once every test passed. Anything else waits for the person's yes, or for the number beside a pasted value.
  const pressed = useRef("");
  const known = !!reply?.state.account_checked;
  const open = !!reply && !elsewhere && !inMain && !reply.otherAccount && reply.step.state !== "done";
  const checks = open && at === "confirm" && !!reply.state.returned && known && !asks;
  const ends = open && passed(reply.state);
  // AWS brought the person back: this window goes on, from "Confirm on AWS" and from the paste box, also with a value there whose account did not
  // match yet. What is typed in the box stays when AWS's link did not finish the connection.
  const boxOpen = at === "paste" || (at === "confirm" && !!reply?.state.returned && !reply.state.returned.account && !checks);
  useWaits(step.tool, !!reply && reply.step.state !== "done" && (reply.state.page === "aws" || boxOpen), (mark) => {
    if (!boxOpen || !(value.trim() || beside.trim())) return false;
    void arrive(mark, () => !stale.current).catch(setProblem);
    return true;
  });
  useEffect(() => {
    if (!reply || busy) return;
    if (at !== "confirm" && pressed.current === "test") pressed.current = "";   // tried: coming back here tries it once more
    if (checks && pressed.current !== "test") {
      pressed.current = "test";
      void acting.current("test").then((r) => { if (!r) setAsks(true); });
    } else if (ends && pressed.current !== "finish") {
      pressed.current = "finish";
      void ending.current();
    }
  }, [reply, busy, checks, ends]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Only a finished step leads on: with the number changed since the test the step refuses, and the page says so. */
  const finish = async () => {
    const was = reply && told(reply);
    const r = await act("finish") ?? await api.read().catch(() => null);   // refused, as another tab was first: it is done all the same
    if (r?.step.state === "done") { forgetFile(); onStep(r, { ...was, left: r.leftStack }); }
  };
  const ending = useRef(finish);
  ending.current = finish;
  // "This is a different AWS account" and the longer page come without another page of the step: the keyboard is at their heading too.
  const other = !!reply?.otherAccount && !boxed;
  // The AWS page and the paste box ask for the account's number or show it, so they wait until it is known.
  const pausing = !other && ((at === "aws" && typed.isPending) || (at === "paste" && typed.isPending));
  useEffect(() => {
    if (pausing || (!turned.current && !other)) return;
    turned.current = true;
    window.scrollTo?.(0, 0);
    col.current?.querySelector<HTMLElement>("h1")?.focus();
  }, [other, pausing]);

  // Made from these pages: the answer to "which account" is the new one, whatever was picked before.
  const chosen = useRef(false);
  const answered = !!reply && !!apart && reply.step.state !== "done" && reply.state.path !== "new" && ["which", "signup", "details"].includes(reply.state.page)
    && inNew(apart) && placeNow().apart === "tools";
  useEffect(() => { if (answered && !chosen.current) { chosen.current = true; setPath("new"); void acting.current("choose", { path: "new" }); } }, [answered]);

  // The page of a stack that is there: for a value to paste, and for a sign-in that AWS refused.
  const sent = reply?.state.returned, stackRegion = sent?.region || reply?.state.region || region;
  const stackWay = useAwsWay(at === "paste" || at === "done" || at === "confirm" ? { page: "stacks", region: stackRegion, stack: sent?.stack ?? newName(reply?.state), account: at === "done" ? sent?.account : sent?.account ?? given } : null);

  // isFetched, not isPending: no answer about a new account, asked for again by the page inside, is no reason to take that page away.
  const loads = !reply || !apartQ.isFetched || (answered && busy);
  if (short && failed) return <Problem error={failed} />;
  if (short && loads) return <Loading what={C.loading} />;
  if (failed) return <main className="p-6"><ToConsole /><Problem error={failed} /></main>;
  if (!reply || loads) return <main className="p-6"><ToConsole /><Loading what={C.loading} /></main>;

  const s = reply.state;
  const back = s.returned;
  /** The name of a stack to be made is the step's own; of one that is there, what AWS sent back. */
  const newStack = newName(s);
  const stack = back?.stack ?? newStack;
  const hasFile = typed.isPending ? got.startsWith(fileFor(s, null)) : got === fileFor(s, number);
  // The result page without a result is the page before it. A pasted value whose account did not match yet is pasted again, with its number.
  // A new account that was picked and is not there yet: the question again, which leads to its own pages.
  const before: Page = s.page === "done" && !s.checks ? "confirm" : s.page === "details" && s.path === "new" && !there ? "which" : at === "open" ? "open" : s.page;
  const shown: Page = boxed ? "paste" : before === "confirm" && back && !back.account && !checks ? "paste" : before;
  const pages = pagesOf(path, shown, there);
  const name = apart?.name ?? "";
  /** A separate account can still be made from the region's page: none is there, and no number was entered. */
  const none = !there && !!apart?.offered && !typed.isPending && !isAccount(typed.data?.number);
  const makeOne = () => {   // to the new account's own pages, or straight on in the account that is there
    const to = start(apart!);
    if (apart!.state === "made") { setPath("new"); void act("choose", { path: "new" }); } else nav(to);
  };
  // A failed test. The "couldn't sign in" page is for a sign-in AWS refused, and for a test with nothing readable in it; any
  // other reason (the role is too wide, the list was refused, AWS was not reached) is said in the tool's own words.
  const nos = (s.checks ?? []).filter((c) => c.ok === false);
  const refusedSignIn = s.checks?.[0]?.ok === false && s.checks[0].words === C.done.signInRefused;
  const toolsReason = !refusedSignIn && nos[0] && (nos[0].title || nos[0].words) ? nos[0] : null;
  const go = (page: Page) => void act("go", { page });
  const choose = async (to: Path) => { if (await act("choose", { path: to })) setPath(to); };
  /** The number kept takes this one's place (null: none is kept), then the page `to`. */
  const keepNumber = async (n: string | null, to: Page) => {
    if (under.current) return;
    under.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await postJson(ACCOUNT, { number: n });
      qc.setQueryData(["aws-account"], { number: n });
      void qc.invalidateQueries({ queryKey: ["identity-center"] });
      keepPlace({ apart: null });   // picked over the new account
    } catch (e) {
      setProblem(e);
      return;
    } finally {
      under.current = false;
      setBusy(false);
    }
    await act("go", { page: to });
  };
  /** Out of the paste box a link opened: the page behind it, in the same place of the browser's history. */
  const unbox = () => {
    seen.current = s.page;
    window.history.replaceState({ ...window.history.state, twConnect: s.page }, "");
    setProblem(null);
    setWrong({});
    setWhy("");
    setBoxed(false);
  };
  // From a failed test whose account was checked by itself, the page before would only test again: AWS's page is the way back.
  const BackBtn = <Btn onClick={() => { if (boxed) unbox(); else if (known && s.page === "done") go("aws"); else void act("back"); }} disabled={busy}>{C.back}</Btn>;
  const account = (
    <>{there ? name + " " : path === "none" ? C.newAccount + " " : ""}
      {back?.account && <AccountNumber number={back.account} />}</>
  );
  const goesIn = regionName(back?.region || s.region || region);

  /** AWS's page for this setup: its address, or null with the reason on the page. */
  const linkToAws = async (): Promise<string | null> => {
    const r = await act("link");
    if (!r) return null;
    const to = r.open ?? "";
    if (/^https:\/\//.test(to)) return to;
    setProblem(new Error(UNREADABLE));
    return null;
  };
  const download = async () => {
    if (under.current) return;
    under.current = true;
    setBusy(true);
    setProblem(null);
    try {
      await save.file(api.fileUrl, C.aws.fileName);
      const made = fileFor(s, number);
      try { sessionStorage.setItem(GOT_FILE, made); } catch { /* kept for this page only */ }
      setGot(made);
    } catch (e) {
      setProblem(e);
    } finally {
      under.current = false;
      setBusy(false);
    }
  };
  /** The region, then the page with the steps in AWS: it has the button that downloads the file. */
  const regionThenAws = async () => { await act("details", { region }); };
  /** From "This is a different AWS account" to AWS's page again. The return key stays, so the stack that is made next leads back here, and the
   *  setup file is still good unless the number was corrected: then the page there offers the new one. */
  const retry = async () => {
    if (reply?.otherAccount?.fixed) { forgetFile(); setGot(""); }   // the server made a new key: the file used in the wrong account is no good
    const r = await act("go", { page: "aws" });
    if (!r) return;
    pressed.current = "";
    setAsks(false);
  };
  // Another account gets a new return key, so the setup file is made again: the one downloaded before no longer leads back.
  const useOther = async (): Promise<boolean> => {
    if (!(await act("other"))) return false;
    setValue("");
    passOpen("");
    pressed.current = "";
    forgetFile();
    setGot("");
    setAsks(false);
    return true;
  };
  /** After "No, use another account": on to the steps in AWS, with a new setup file to download, for the region that was chosen. */
  const anew = async () => {
    const to = s.region || region;
    if (!(await useOther())) return;
    await act("details", { region: to });
  };
  /** A value typed in by hand, with its account's number unless that was entered earlier. A key is never sent anywhere; anything else that is
   *  not the value is not sent either. */
  const sendValue = async (v: string, account: string) => {
    const bad = badValue(v), number = twelve(account), asked = !given;
    if (bad || (asked && !number)) { setProblem(null); setWrong({ ...(bad ? { value: bad } : {}), ...(asked && !number ? { account: T.number.wrong } : {}) }); return; }
    await act("returned", { value: v, ...(asked ? { account: number } : {}) });
  };
  const submitPaste = (e: FormEvent) => {
    e.preventDefault();
    if (badValue(value.trim()) === C.paste.key) setValue("");
    void sendValue(value.trim(), beside);
  };

  // The short pages. Everything else (AWS's sign-up, the paste box, a failed test) is drawn as before, below.
  const region1 = shown === "details", confirm1 = shown === "aws";
  const yes1 = shown === "confirm" && !!back?.account;
  const waits = ((checks || ends) && problem == null) || pausing || (shown === "intro" && typed.isPending);
  const Frame = short ? Plain : ShortFrame;
  const later = short && <FinishLater at={`/first-run?step=${step.tool}/${step.id}`} />;
  if (!inMain && (front || region1 || confirm1 || yes1 || other || waits)) {
    return (
      <div ref={col} onClickCapture={onePress} className="flex-1">
        <Frame>
          {elsewhere ? <><Title title={C.firstTab.title} lead={C.firstTab.lead} /><p className="max-w-[58ch] text-muted">{C.firstTab.closed}</p></>
            : other && reply.otherAccount ? <OtherAccountPage tool={step.tool} other={reply.otherAccount} left={reply.leftStack} kept={number} busy={busy} again={retry}
                choose={async () => { await act("go", { page: "details" }); }} paste={async () => { await act("go", { page: "paste" }); }} />
              : waits ? <Loading what={C.loading} />
                : shown === "intro" ? <MayPage number={number} problem={problem} busy={busy} back={short?.back} press={{ next: () => void choose(inNew(apart) ? "new" : "have"),
                  another: () => go("which"), none: () => void choose("none"), rules: () => setHelp(HELP.rules) }} />
                : shown === "which" ? <AccountPage signIn={signInAccount} problem={problem} busy={busy} press={{ use: (n) => void keepNumber(n, "intro"), back: () => go("intro"),
                  fresh: () => void choose("none"), unknown: () => void keepNumber(null, "intro") }} />
                : region1 ? <RegionPage said={s.region} made={there ? { name, number: apart!.account } : undefined}
                  separate={none ? makeOne : undefined} region={region} pick={setRegion} wrong={wrong.region} busy={busy} next={() => void regionThenAws()} back={() => go(path === "none" ? "signup" : "intro")} />
                : yes1 && notThis ? <NotThisPage name={step.menu ?? step.tool_name} account={back.account} left={{ account: back.account, region: back.region ?? stackRegion, stack }} s3 problem={problem} busy={busy} next={() => void anew()} after={() => void act("test", { account: back.account })} />
                : yes1 ? <YesPage account={back.account} main problem={problem} busy={busy} yes={() => void act("test", { account: back.account })} no={() => { setProblem(null); setNotThis(true); }} />
                  : <ConfirmPage region={s.region || region} stack={newStack} same={same?.name} later={later} fresh={short && !there && !given ? () => { if (none) makeOne(); else void choose("none"); } : undefined} made={there ? name : undefined} hasFile={hasFile} number={given} link={async () => (await linkToAws()) ?? ""} problem={problem} busy={busy} press={{
                    download: () => void download(), back: () => { if (there) passOpen(""); else if (short?.chosen) short.back(); else go("details"); },
                    noReturn: () => go("paste") }} />}
          {problem != null && !elsewhere && (other || !(front || confirm1 || yes1)) && <Problem error={problem} />}
        </Frame>
        <HelpDialog help={help} onClose={() => setHelp(null)} />
      </div>
    );
  }

  let body: ReactNode;
  if (elsewhere) {
    // These words and nothing else, as a button here would act on a step that the other window has. A refresh opens the page setup has reached here.
    body = <><Head title={C.firstTab.title} lead={C.firstTab.lead} /><p className="max-w-[58ch] text-muted">{C.firstTab.closed}</p></>;
  } else if (inMain) {
    const M = C.apart.main;
    body = (
      <>
        <Head title={M.title} help={stack === STACK && <HelpPair page="main-account" />} />
        <div role="alert" className="mb-4 rounded-[12px] bg-warn-soft px-4 py-3.5 text-[15px] text-warn"><b className="block font-semibold">{M.warn[0]}</b>{M.warn[1]}{name}.</div>
        <Box><p>{M.text[0]}<span className="font-mono">{stack}</span>{M.text[1]}</p></Box>
        <Buttons><Btn primary disabled={busy} onClick={() => { passOpen(""); setValue(""); if (s.page === "aws") setInMain(false); else void act("go", { page: "aws" }).then((r) => { if (r) setInMain(false); }); }}>{M.again(name)}</Btn></Buttons>
        <div className="mt-3.5"><OpenStack place={{ page: "stacks", region: s.region || region, stack }} words={M.stack} /></div>
      </>
    );
  } else if (shown === "open") {
    const O = C.apart;
    body = (
      <>
        <Head title={O.title} lead={O.lead(name)} help={<HelpPair page="open-account" show={{ part: 1, n: root }} />} />
        <Box><BoxTitle>{O.onAws}</BoxTitle><Todo rows={O.steps(name, inFours(apart!.account))} />
          <div className="mt-2"><LinkBtn onClick={() => setRoot(root + 1)}>{O.root}</LinkBtn></div></Box>
        <Buttons>
          <InTurn>{(t) => <OutLink {...t.at} className={cn(BTN, t.main && PRIMARY)} href={switchRole(apart!)} onClick={t.press} onAuxClick={t.press}>{O.open}<ExternalLink className="ml-2 size-3.5" aria-hidden /></OutLink>}</InTurn>
          <InTurn last>{(t) => <Btn {...t.at} primary={t.main} disabled={busy} onClick={() => { setRoot(0); passOpen(apart!.account); }}>{O.next}</Btn>}</InTurn>{BackBtn}
        </Buttons>
      </>
    );
  } else if (shown === "signup") {
    body = (
      <>
        <Head title={C.signup.title} lead={C.signup.lead} />
        <Box><Labels look="side" rows={C.signup.four.map(([k, v]) => [k, <Rich key={k} text={v} strong="font-semibold" />] as const)} />
          <Buttons><InTurn>{(t) => <OutLink {...t.at} className={cn(BTN, t.main && PRIMARY)} href={SIGN_UP} onClick={t.press} onAuxClick={t.press}>{C.signup.open}<ExternalLink className="ml-2 size-3.5" aria-hidden /></OutLink>}</InTurn></Buttons></Box>
        <Note className="mt-4">{C.signup.note}</Note>
        <Buttons>{/* A new account has another number than one entered before: that one goes, or it would be compared with the new one. */}
          <InTurn last>{(t) => <Btn {...t.at} primary={t.main} disabled={busy} onClick={() => { if (number) void keepNumber(null, "details"); else go("details"); }}>{C.next}</Btn>}</InTurn><Btn disabled={busy} onClick={() => go("intro")}>{C.back}</Btn></Buttons>
      </>
    );
  } else if (shown === "confirm") {
    body = <><Head title={C.confirm.waitTitle} lead={C.confirm.waitLead} /><Buttons>{BackBtn}</Buttons></>;
  } else if (shown === "paste") {
    body = (
      <>
        <Head title={M.paste.title} lead={M.paste.lead} />
        {Object.hasOwn(C.paste.why, why) && <Note warn className="mb-5"><Rich text={C.paste.why[why]} strong="font-semibold" /></Note>}
        <form noValidate onSubmit={submitPaste} className="flex flex-col gap-4">
          <ManageCard shows account={given} name={there ? name : ""} steps={[...openIn(stackWay, { page: "stacks", account: given, region: stackRegion }), ...valueIn(stack, stackRegion, C.paste.label, <>
            <label htmlFor="tw-value" className="mb-1.5 block font-medium">{C.paste.label}</label>
            <textarea {...about("tw-value", !!wrong.value)} spellCheck={false} autoComplete="off" dir="ltr" value={value} onChange={(e) => setValue(e.target.value)}
              className={cn("min-h-[92px] w-full resize-y rounded-[9px] border bg-panel px-[13px] py-2.5 font-mono text-[14px] leading-[1.5]", wrong.value ? "border-crit" : "border-line-2")} />
            {wrong.value ? <p id="tw-value-err" role="alert" className="mt-1 text-crit">{wrong.value}</p> : <p id="tw-value-help" className="mt-1 text-[13px] text-muted">{given ? <>{M.paste.from[0]}<AccountNumber number={given} />{M.paste.from[1]}</> : M.paste.both}</p>}
            {!given && <div className="mt-4"><NumberField id="tw-beside" value={beside} set={setBeside} error={wrong.account} /></div>}</>)]} />
          <Buttons className="mt-0"><InTurn last proves={!!value.trim()}>{(t) => <Btn {...t.at} primary={t.main} type="submit" disabled={busy}>{M.paste.test}</Btn>}</InTurn>{BackBtn}</Buttons>
        </form>
      </>
    );
  } else if (toolsReason) {
    // The tool's own words, as plain text: the first test that said no, then any other it tried.
    const more = s.checks![0].ok === false ? [] : nos.slice(1).filter((c) => c.title && c.words);
    body = (
      <>
        <Head title={toolsReason.title ?? (s.checks![0].ok === false ? C.done.failTitle : OWN.testFailed)} lead={toolsReason.words ?? ""} />
        <Box>{more.length > 0 && <div className="mb-[18px]"><Rows label="" rows={more.map((c) => ({ ok: false, title: c.title!, text: c.words }))} /></div>}
          <p>{OWN.notConnected}</p>
          <Buttons><Btn primary disabled={busy} onClick={() => void act("test")}>{C.done.again}</Btn>{BackBtn}</Buttons>
          {s.aws_answer && <div><LinkBtn onClick={() => setHelp(exactHelp(s.aws_answer))}>{C.done.exact}</LinkBtn></div>}</Box>
      </>
    );
  } else if (nos.length > 0) {
    body = (
      <>
        <Head title={M.failed.title} lead={M.failed.lead} />
        <ManageCard shows account={back?.account ?? null} name={there ? name : ""} steps={[...openIn(stackWay, { page: "stacks", account: back?.account ?? null, region: stackRegion }), ...lookIn(stack, stackRegion)]} />
        <Box className="mt-4"><Buttons className="mt-0"><InTurn last>{(t) => <Btn {...t.at} primary={t.main} disabled={busy} onClick={() => void act("test")}>{C.done.again}</Btn>}</InTurn>{BackBtn}</Buttons>
          {s.aws_answer && <div><LinkBtn onClick={() => setHelp(exactHelp(s.aws_answer))}>{C.done.exact}</LinkBtn></div>}</Box>
      </>
    );
  } else {
    body = (
      <>
        <Head title={C.done.title} lead={C.done.lead} />
        <Box><Rows label={C.done.lead} rows={C.done.checks.map(([title, text], n) => {
          const c = s.checks![n]; // one that could not be tried yet is not drawn as passed
          return c?.ok === true ? { ok: true, title, text: c.words ?? text } : { ok: null, title: OWN.notTried[n] ?? title, text: c?.words };
        })} /></Box>
        <Box><Labels look="side" rows={[[C.done.account, account], [C.done.as, <Rich key="a" text={C.done.asText} />], [C.done.region, goesIn], [C.done.undo, <Rich key="u" text={C.done.undoText} />]]} /></Box>
        <Buttons><Btn primary disabled={busy} onClick={() => void finish()}>{C.done.go}</Btn>
          <Btn disabled={busy} onClick={() => void useOther()}>{C.done.other}</Btn>{BackBtn}</Buttons>
      </>
    );
  }
  if (short) {
    return (
      <Short.Provider value>
        <div ref={col} onClickCapture={onePress} className="flex flex-col gap-4">
          {body}
          {problem != null && !elsewhere && !inMain && <Problem error={problem} />}
          {!elsewhere && !inMain && (shown === "paste" || (shown === "done" && nos.length > 0)) && later}
        </div>
        <HelpDialog help={help} onClose={() => setHelp(null)} />
      </Short.Provider>
    );
  }
  const failedTest = shown === "done" && nos.length > 0;
  return (
    <div className="grid flex-1 grid-cols-[270px_minmax(0,1fr)] bg-bg text-[16px] leading-[1.5] max-[860px]:flex-none max-[860px]:grid-cols-1">
      <Rail pages={pages} page={shown} />
      <main className="px-10 pb-[72px] pt-14 max-[860px]:px-[18px] max-[860px]:pb-14 max-[860px]:pt-[30px]">
        <div ref={col} onClickCapture={onePress} className="mx-auto max-w-[660px]">
          {body}
          {problem != null && !elsewhere && !inMain && <div className="mt-4"><Problem error={problem} /></div>}
          {!failedTest && !elsewhere && !inMain && shown !== "open" && shown !== "details" && shown !== "aws" && <div className="mt-[18px]"><LinkBtn className="inline-flex items-center gap-2" onClick={() => setHelp(explainHelp(shown, s.upload ? newStack : undefined))}><ChatIcon />{C.explain}</LinkBtn></div>}
        </div>
      </main>
      <HelpDialog help={help} onClose={() => setHelp(null)} />
    </div>
  );
}
