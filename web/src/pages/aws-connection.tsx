import { LEDGER, LEDGER_NAME } from "@/lib/ledger";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { Loading, Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Card, CardTitle } from "@/components/ui/card";
import { Confirm } from "@/components/ui/confirm";
import { StatusPill, type Tone } from "@/components/ui/status-pill";
import { getJson, postJson } from "@/lib/api";
import { listed } from "@/lib/format";
import { unsure } from "@/lib/lost";
import { useOnce } from "@/lib/once";
import { awsStacksUrl, settingsPath, setupPath, usePlugins } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { AccountBox, AccountNumber } from "@/components/ui/account-number";
import { isAccount } from "@/pages/sign-in/state";
import { AwsAccount, AwsList, openSteps, OpenStack, removeSteps } from "@/pages/setup/aws/AwsSteps";
import { NextButton } from "@/pages/setup/aws/turn";
import { MayDo } from "@/pages/tool-page/MayDo";
import { useAwsWay } from "@/pages/setup/aws/way";
import { useBudget } from "@/pages/setup/budget/state";
import { B } from "@/pages/setup/budget/words";
import { RemoveTool } from "@/pages/tool-remove/RemoveTool";
import { useToast } from "@/shell/toast";

// Each tool's connection to AWS, with Turn off for now and Disconnect for that tool alone. Off for now: the tool sends nothing to AWS and keeps its key and stack, so Connect again is one button.
// Drawn in two places: the list in Settings > AWS connection (AwsConnection.tsx) and the cards on a tool's own settings page
// (ToolConnection, below). The console deletes nothing in AWS: the stack's owner does, on AWS's page. It cannot see whether
// that was done, so after a disconnect the stack and its link stay until the person says it is deleted.

/** The list is read here; a change goes to <this>/<tool>/<what>. */
const TOOLS_PATH = "/api/v1/settings/aws/tools";
/** The list's key among the queries, for pages that must read it again. */
export const AWS_TOOLS_KEY = ["settings-aws-tools"];
const KEY = AWS_TOOLS_KEY;
/** The part of a tool's settings page with these cards, for a link from the list. */
export const PART = "aws-connection";
/** The setup steps that connect a tool to AWS (aws_disconnect.py, CONNECTS). */
const CONNECTS = ["aws-connect", "turn-on"];
/** Whether a tool has a setup step that connects it to AWS, by its list of steps. */
export const connectsToAws = (steps?: { id: string }[]) => !!steps?.some((s) => CONNECTS.includes(s.id));

/** What a tool read from AWS and keeps on this computer, by tool. Said only when the tool itself says that its Disconnect deletes it (`deletes_read`,
 *  docs/tool-steps.md); for any other tool the page says what it said before. */
const READ: Record<string, string> = {
  buckets: "the names, sizes, costs and settings of your buckets, and the names of people and groups",
  ec2: "the names, sizes, costs and checks of your servers, and the names of people and groups",
  redshift: "your warehouses and their costs, the queries and who ran them, and the names of tables, people and groups",
};

interface Words { name: string; full: string; stops: string; stays: string; /** While it is off for now. */ kept: string; things?: string; /** The name its stack gets, for someone who disconnected it elsewhere. */ stack?: string; /** The other name it can have: S3's in an earlier version. */ older?: string;
  /** What else its Disconnect deletes or switches off here, what stays here, and what the page after it says; only for a tool that says it deletes
   *  what it read. */ deletedToo?: string; staysHere?: string; readGone?: string }
const KNOWN: Record<string, Words> = {
  buckets: { name: "S3", full: "Amazon S3", things: "buckets", stack: "tidewater-s3", older: "tidewater",
    kept: "Your buckets and files stay as they are.",
    stops: "Tidewater can no longer show or change your buckets.",
    stays: "Your buckets and files, and what you set on them. Request numbers cost about $4.80 a month for each bucket, so turn off what you don’t want first. The encryption key stays too, about $1 a month.",
    staysHere: "Your settings for S3, and the history of changes made with Tidewater. They can still name some of your buckets and files.",
    readGone: "This computer’s key and what Tidewater read from AWS for S3 are deleted. Your settings for S3 and the history of changes are still here." },
  ec2: { name: "EC2", full: "Amazon EC2", things: "servers", stack: "tidewater-ec2",
    kept: "Your servers stay as they are, running or stopped.",
    stops: "Tidewater can no longer show, start or stop your servers. On and off times and idle stops run by this computer end.",
    stays: "Your servers, running or stopped as they are now. AWS bills them as before. A schedule you set up in AWS keeps running.",
    deletedToo: "On and off times you made in Tidewater are deleted too. So is your list of sign-in groups. Closing ports and removing unused disks are switched off.",
    staysHere: "Your other settings for Amazon EC2, and the history of changes made with Tidewater." },
  redshift: { name: "Redshift", full: "Amazon Redshift", things: "warehouses", stack: "tidewater-redshift",
    kept: "Your warehouses stay as they are, running or paused.",
    stops: "Tidewater can no longer show, pause or start your warehouses. Idle pauses run by this computer end.",
    stays: "Your warehouses and data, running or paused as they are now. AWS bills them as before. An idle pause you set up in AWS keeps running. Tidewater’s user in the database stays too.",
    deletedToo: "Your list of sign-in groups is deleted too.",
    staysHere: "Your settings for Amazon Redshift, and the history of changes made with Tidewater." },
  [LEDGER]: { name: LEDGER_NAME, full: LEDGER_NAME, things: "costs", stack: "tidewater-ledger",
    kept: "Nothing changes in your AWS account.",
    stops: "Tidewater can no longer read what your account spends, or ask AWS what is not in use.",
    stays: `Everything in your account, as it is now. ${LEDGER_NAME} only reads it. AWS bills it as before.` },
};
/** A tool without words of its own here: its name, and only what is true of any tool. */
export const wordsOf = (t: { tool: string; name: string }): Words => (Object.hasOwn(KNOWN, t.tool) ? KNOWN[t.tool] : { name: t.name, full: t.name, kept: `Everything ${t.name} works with in AWS stays as it is.`,
  stops: `${t.name} can no longer show or change anything in AWS.`, stays: `Everything ${t.name} works with in AWS, as it is now.` });

/** The state of a tool that was turned off for now, the same words everywhere in the console. */
export const OFF_FOR_NOW = "Off for now";
/** What a person asked of one tool. */
export type Did = "disconnect" | "pause" | "resume";

/** The words of the connection, for the list, the cards and the questions. */
export const W = {
  title: "AWS connection",
  what: "the AWS connection",
  on: "Connected", failed: "Still connected", left: "Disconnected", off: "Not connected", paused: OFF_FOR_NOW, silent: "No answer",
  stay: (n: string[]) => (n.length ? `${listed(n)} ${n.length > 1 ? "stay" : "stays"} connected. Nothing changes there.` : ""),
  account: "AWS account", region: "Region", stack: "Stack",
  notAccepted: (n: string) => `Does ${n} say AWS no longer accepts this computer?`,
  connectAgain: "Connect it again",
  head: (n: string) => `Disconnect ${n} from AWS`,
  newStack: "To connect again later, you make a new stack in AWS.",
  what1: (n: string, reads = false): string => `For when you are done with it here. This deletes this computer’s key for ${n}${reads ? ", and what Tidewater read from AWS with it" : ""}. ${W.newStack}`,
  stopsWorking: "Stops working", staysInAws: "Stays in AWS",
  go: (n: string) => `Disconnect ${n}`,
  ask: (n: string) => `Disconnect ${n} from AWS?`,
  stops: "Stops", others: "Your other tools",
  // A tool whose Disconnect also deletes what it read.
  deletedHere: "Deleted from this computer",
  deletedHereText: (n: string, read?: string) => `This computer’s key for ${n}. What Tidewater read from AWS for ${n}${read ? `: ${read}` : ""}. Also the numbers behind the charts, so the charts start again when you connect again.`,
  staysHere: "Stays on this computer",
  staysHereText: "The history of changes made with Tidewater.",
  readGone: (n: string) => `This computer’s key and what Tidewater read from AWS for ${n} are deleted. The history of changes is still here.`,
  notAll: (n: string) => `${n} is disconnected, but not everything was deleted.`,
  notAllText: "This computer’s key is deleted. Some of what Tidewater read from AWS is still on this computer.",
  rest: "Delete the rest",
  later: "To connect again later",
  laterText: (s3: boolean) => (s3 ? "You’ll delete this stack in AWS and make a new one. Each new stack makes a new encryption key. The old key stays in AWS and costs about $1 a month until you delete it there."
    : "You’ll delete this stack in AWS and make a new one."),
  instead: "Turn off for now instead",
  // Turn off for now, and Connect again.
  pauseHead: (n: string) => `Turn off ${n} for now`,
  pauseText: (n: string) => `Tidewater stops using AWS for ${n}, also after a restart and for commands. This computer keeps its key, so you connect again with one button.`,
  pause: "Turn off for now", pausing: "Turning off…",
  pauseAsk: (n: string) => `Turn off ${n} for now?`,
  until: "Until you connect again",
  keyStays: "The key stays on this computer",
  keyStaysText: "Whoever takes over this computer could use it until you delete the stack in AWS.",
  isPaused: (n: string) => `${n} is off for now`,
  nothingSent: (n: string) => `Tidewater sends nothing to AWS for ${n}.`,
  resume: "Connect again", resuming: "Connecting…",
  noAws: "You don’t need to go to AWS for this.",
  resumed: (n: string) => `${n} is connected again, with the same stack.`,
  hasKey: "This computer still has the key",
  hasKeyText: "Anyone who takes over this computer could use it to reach AWS as Tidewater, until you delete the stack in AWS. If this computer is lost or goes to someone else, delete the stack.",
  notAgain: (n: string) => `${n} could not connect again.`,
  notAgainText: (stack: string) => `AWS did not accept this computer. The stack ${stack} may have been deleted or changed.`,
  canDo: "What you can do",
  canDoText: (n: string) => `Look at the stack in AWS. If it is there, try again. If it is gone, set up ${n} again: AWS makes a new stack.`,
  setUp: "Set up again",
  notPaused: (n: string) => `${n} is not turned off.`,
  notPausedText: (n: string) => `This computer could not save that ${n} is off, so ${n} still works with AWS. Nothing has changed.`,
  stillPaused: (n: string) => `${n} is still off for now.`,
  notResumedText: (n: string) => `${n} did not connect again. Try again in a minute.`,
  keyLeft: (n: string) => `This computer could not delete ${n}’s sign-in key. Nothing has changed.`,
  stillOn: (n: string) => `${n} is still connected to AWS.`,
  why: (n: string) => `This computer could not delete ${n}’s sign-in key, so ${n} still works with AWS. Nothing has changed.`,
  tryText: "Try again. If it fails again, restart this computer and try once more.",
  again: "Try again",
  gone: (n: string) => `${n} is disconnected from AWS.`,
  next: (n: string) => `Next: delete ${n}’s stack in AWS`,
  made: ["Connecting made a stack named ", " in account ", ". Its role is still there, but this computer can’t use it."],
  open: "Open the stack in AWS",
  deleted: "I’ve deleted the stack",
  how: "Tidewater can’t see whether it is deleted, so this stays here until you say it is.",
  noLink: "Open CloudFormation in AWS, in that region, choose the stack with that name, then choose the Delete button. Tidewater can’t see whether it is deleted, so this stays here until you say it is.",
  still: "What is still in AWS",
  reconnect: (n: string) => `Connect ${n} again`,
  oldFirst: "Delete the old stack first. AWS refuses a new one while the old one is there.",
  connect: (n: string) => `Connect ${n}`,
  not: (n: string) => `${n} isn’t connected to AWS.`,
  notText: (things?: string) => `${things ? `Connect it to see your ${things}.` : "Connect it to use it."} You sign in to AWS once for this tool.`,
  before: "Were you connected before?",
  beforeText: ["A stack named ", " or ", " may still be in AWS. If it is, delete it before you connect: open CloudFormation in AWS, in the region you chose."],
  unsure: (n: string, did: Did = "disconnect") => `The console did not answer, so it is not known whether ${n} was ${did === "pause" ? "turned off" : did === "resume" ? "connected again" : "disconnected"}. This page shows where it stands now.`,
} as const;

/** A tool's stack in AWS and the link to it. */
export interface Stack { account: string; region: string; link: string; stack: string }
/** One tool and how its connection stands. gone: AWS did not accept it when it was to connect again. left: disconnected, its stack not said to be deleted. silent: not known. */
export interface Tool {
  tool: string; name: string; state: "on" | "failed" | "paused" | "gone" | "left" | "off" | "silent";
  /** It can be turned off for now; a tool from before that never says so. */ canPause: boolean;
  /** What was asked last and did not happen, while it stands as it did (on or off for now). */ trouble: Did | "";
  /** Its setup step that connects it. */ step: string;
  /** The stack in use, or the one it was disconnected from. */ stack: Stack | null;
  /** Why the last disconnect failed, or why it is not known where it stands, in the tool's or the console's own sentence. */ error: string;
  /** Not connected by its stack, but signing in to AWS another way: the tool's sentence. */ anotherWay: string;
  /** Its Disconnect also deletes what it read from AWS, and, after one, whether it did; undefined: it did not say. */ deletesRead: boolean; readDeleted?: boolean;
}

const text = (v: unknown, max = 128) => (typeof v === "string" && v.length <= max ? v : "");
/** AWS's own page, and nothing else, is ever a link here. */
export const awsPage = (v: unknown) => awsStacksUrl(v) ?? "";
const stackOf = (raw: unknown): Stack | null => {
  const r = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  return text(r.account) && text(r.region) && text(r.stack) ? { account: text(r.account), region: text(r.region), link: awsPage(r.link), stack: text(r.stack) } : null;
};

/** One tool as the server sends it; null for something that is not one. */
export function cleanTool(raw: unknown, did: Did = "disconnect"): Tool | null {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== "object" || typeof r.tool !== "string") return null;
  const left = stackOf(r.left);
  const tried = r.result === "failed" || r.result === "no-answer";
  const state = r.state === "connected" ? (tried && did === "disconnect" ? "failed" : "on") : r.state === "paused" ? (r.result === "gone" ? "gone" : "paused") : r.state !== "not-connected" ? "silent" : left ? "left" : "off";
  return { tool: r.tool, name: text(r.name, 80) || r.tool, state, step: CONNECTS.includes(r.step as string) ? r.step as string : "",
    canPause: r.can_pause === true, trouble: tried && (state === "on" || state === "paused") ? did : "",
    stack: r.state === "connected" || r.state === "paused" ? stackOf(r) : left, error: text(r.error, 500), anotherWay: text(r.another_way, 500),
    deletesRead: r.deletes_read === true, readDeleted: typeof r.read_deleted === "boolean" ? r.read_deleted : undefined };
}

const cleanTools = (raw: unknown): Tool[] => {
  const tools = raw && typeof raw === "object" ? (raw as Record<string, unknown>).tools : null;
  if (!Array.isArray(tools)) throw new Error("The console’s answer could not be read.");
  return tools.map((t) => cleanTool(t)).filter((t): t is Tool => !!t);
};

const isPaused = (t: Tool) => t.state === "paused" || t.state === "gone";

/** The same stack in the same place, as far as both say one: a tool that was set up again since then has another. */
const samePlace = (a: Stack | null, b: Stack | null) => !a || !b || (a.account === b.account && a.region === b.region && a.stack === b.stack);

/** The tools that connect to AWS. What failed is remembered while the tool still stands as it did then, also when the list is read again. */
export function useAwsTools(enabled: boolean, /** Beside a page about something else: read once a minute. */ aside = false) {
  const qc = useQueryClient();
  return useQuery({ queryKey: KEY, enabled, staleTime: aside ? 30_000 : 0, refetchInterval: aside ? 60_000 : false, queryFn: async () => {
    const now = cleanTools(await getJson<unknown>(TOOLS_PATH));
    const failed = qc.getQueryData<Tool[]>(KEY)?.filter((t) => t.state === "failed" || t.state === "gone" || t.trouble || t.readDeleted) ?? [];
    return now.map((t) => failed.find((f) => f.tool === t.tool && samePlace(f.stack, t.stack) && ((isOn(f) && isOn(t)) || (isPaused(f) && isPaused(t)) || (f.readDeleted && f.state === t.state))) ?? t);
  } });
}

/** Puts the server's answer about one tool in the list that was read, and gives it back. */
export const putAwsTool = (qc: QueryClient, raw: unknown, did?: Did) => {
  const t = cleanTool(raw, did);
  if (t) qc.setQueryData<Tool[]>(KEY, (all) => all?.map((x) => (x.tool === t.tool ? t : x)));
  return t;
};

/** Sends one change of a tool's connection. Every page that turns a tool off, connects it again or disconnects it sends it here, so the call is one. */
export const sendAwsChange = (tool: string, what: Did | "stack-deleted", input: Record<string, string> = {}) => postJson<unknown>(`${TOOLS_PATH}/${encodeURIComponent(tool)}/${what}`, input);
/** What a page says of a change that failed: with no answer it may have gone through, so that is never said to have failed. */
export const awsChangeProblem = (e: unknown, tool: Tool, did: Did): unknown => (unsure(e) ? new Error(W.unsure(wordsOf(tool).name, did)) : e);

/** Turn one tool off for now, connect it again, disconnect it, or say its stack is deleted. onDone: after the console answered,
 *  whatever it said, with the tool as it now stands. Apart from useTurn (setup-screens/account-card.tsx), as these pages show by the tool itself what
 *  did not happen, and the monthly budget beside it is read again. */
export function useAwsChange(onDone: (tool: Tool) => void = () => undefined) {
  const qc = useQueryClient();
  const toast = useToast();
  const once = useOnce();
  const [problem, setProblem] = useState<unknown>(null);
  const change = useMutation({
    mutationFn: ({ tool, did, deleted }: { tool: Tool; did: Did; deleted?: Stack }) =>
      (deleted ? sendAwsChange(tool.tool, "stack-deleted", { account: deleted.account, region: deleted.region, stack: deleted.stack }) : sendAwsChange(tool.tool, did)),
    onMutate: async () => { setProblem(null); await qc.cancelQueries({ queryKey: KEY }); },
    onSuccess: (raw, { tool, did }) => {
      const now = putAwsTool(qc, raw, did) ?? tool;
      if (did === "resume" && now.state === "on") toast(W.resumed(wordsOf(now).name), "ok");
      // Its setup step may be to do again, and its own pages say something else now.
      void qc.invalidateQueries({ queryKey: ["first-run"] });
      void qc.invalidateQueries({ queryKey: ["plugins"] });
      qc.removeQueries({ queryKey: ["budget-now"] });
      void qc.invalidateQueries({ queryKey: ["budget"] });
      onDone(now);
    },
    // No answer: it may have gone through. The page reads where things stand, and says so.
    onError: (e, { tool, did, deleted }) => { setProblem(deleted ? e : awsChangeProblem(e, tool, did)); void qc.invalidateQueries({ queryKey: KEY }); },
  });
  const send = (tool: Tool, did: Did, deleted?: Stack) => once(() => change.mutateAsync({ tool, did, deleted }).catch(() => undefined), tool.tool);
  return { problem, busy: change.isPending ? change.variables.tool.tool : "", doing: change.isPending && !change.variables.deleted ? change.variables.did : "" as const,
    ask: (t: Tool, did: Did) => send(t, did), deleted: (t: Tool, s: Stack) => send(t, "disconnect", s) };
}

/** Connected, also when the last try to disconnect failed. */
export const isOn = (t: Tool) => t.state === "on" || t.state === "failed";
const stay = (t: Tool, all: Tool[]) => W.stay(all.filter((o) => o.tool !== t.tool && isOn(o)).map((o) => wordsOf(o).name));

const PILL: Record<Tool["state"], [Tone, string]> = { on: ["ok", W.on], failed: ["crit", W.failed], paused: ["muted", W.paused], gone: ["muted", W.paused], left: ["muted", W.left], off: ["muted", W.off], silent: ["warn", W.silent] };
/** How the connection stands, as a pill. */
export const StatePill = ({ tool }: { tool: Tool }) => { const [tone, words] = PILL[tool.state]; return <StatusPill tone={tone}>{words}</StatusPill>; };
/** A name from AWS, in the letters for code. */
export const Mono = ({ children }: { children: ReactNode }) => <span className="font-mono [overflow-wrap:anywhere]">{children}</span>;

/** The way to the tool's own setup step. */
export function ConnectButton({ tool, short, className }: { tool: Tool; /** The list's button, named by its row. */ short?: boolean; className?: string }) {
  const name = wordsOf(tool).name;
  return <Button asChild className={className}><Link to={tool.step ? setupPath(tool.tool, tool.step) : "/first-run"} aria-label={short ? W.connect(name) : undefined}>{short ? "Connect" : W.connect(name)}</Link></Button>;
}
/** The address of the connection part on a tool's own settings page. */
export const toolPage = (tool: string) => `${settingsPath(tool)}#${PART}`;

/** What to know of the monthly budget before Amazon S3 is disconnected. "" for every other tool; Ledger's own is in Ledger's stack, and its words say so. */
function useBudgetLine(tool?: Tool): string {
  const here = !!tool && tool.step === "aws-connect" && tool.state !== "off" && tool.state !== "left", d = useBudget(here).data;
  return here && d?.state === "on" && !d.ledger ? B.stays : "";
}

/** What the question is about; null: nothing is asked. */
export type Asked = { tool: Tool; did: "disconnect" | "pause" } | null;
/** The question before one tool is disconnected or turned off for now. The first offers the second, where the tool can. */
export function Question({ asked, all, onAsk, onYes }: { asked: Asked; all: Tool[]; onAsk: (a: Asked) => void; onYes: (t: Tool, did: Did) => void }) {
  const budget = useBudgetLine(asked?.did === "disconnect" ? asked.tool : undefined);
  if (!asked) return null;
  const { tool, did } = asked, pause = did === "pause";
  const w = wordsOf(tool), others = stay(tool, all);
  const parts = [...(pause ? [[W.until, w.stops.replace("can no longer", "can’t")], [W.staysInAws, w.stays], [W.keyStays, W.keyStaysText]]
    : [[W.stops, w.stops], ...(tool.deletesRead ? [[W.deletedHere, [W.deletedHereText(w.name, Object.hasOwn(READ, tool.tool) ? READ[tool.tool] : undefined), w.deletedToo].filter(Boolean).join(" ")], [W.staysHere, w.staysHere ?? W.staysHereText]] : []), [W.staysInAws, budget ? `${w.stays} ${budget}` : w.stays], [W.later, W.laterText(tool.tool === "buckets")]]), ...(others ? [[W.others, others]] : [])];
  return (
    <Confirm key={did} open onOpenChange={(o) => { if (!o) onAsk(null); }} title={pause ? W.pauseAsk(w.name) : W.ask(w.name)} tone="crit"
      action={pause ? W.pause : W.go(w.name)} danger={!pause} onConfirm={() => onYes(tool, did)}
      other={!pause && tool.state === "on" && tool.canPause ? { label: W.instead, onClick: () => onAsk({ tool, did: "pause" }) } : undefined}
      body={(
        <div className="divide-y divide-line text-fg">
          {parts.map(([head, words]) => <div key={head} className="py-3 first:pt-0 last:pb-0"><p className="mb-0.5 font-semibold">{head}</p><p>{words}</p></div>)}
        </div>
      )} />
  );
}

/** A card's heading. status: a screen reader says it when it changes. */
const Head = ({ children, status }: { children: ReactNode; status?: boolean }) => <h2 className="font-medium">{status ? <span role="status">{children}</span> : children}</h2>;
/** A row of buttons under a card. */
const Buttons = ({ children }: { children: ReactNode }) => <ButtonRow className="mt-3.5">{children}</ButtonRow>;

/** A red box for what went wrong. */
const Alert = ({ head, children }: { head: string; children: ReactNode }) => (
  <div className="rounded-tile bg-crit-soft px-4 py-3 text-crit" role="alert"><p className="font-semibold">{head}</p><p>{children}</p></div>
);
/** What was asked last and did not happen; the tool stands as it did. */
function Trouble({ t }: { t: Tool }) {
  const n = wordsOf(t).name;
  if (!t.trouble) return null;
  return t.state === "on" ? <Alert head={W.notPaused(n)}>{t.error || W.notPausedText(n)}</Alert>
    : <Alert head={W.stillPaused(n)}>{t.error || (t.trouble === "resume" ? W.notResumedText(n) : W.keyLeft(n))}</Alert>;
}

/** The account, the region and the stack. */
const Facts = ({ s }: { s: Stack }) => (
  <><AccountBox className="mt-3.5" label={W.account} number={s.account} />
  <p className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
    <span><span className="text-muted">{W.region}</span> {s.region}</span>
    <span><span className="text-muted">{W.stack}</span> <Mono>{s.stack}</Mono></span>
  </p></>
);
/** The way to remove the tool from this computer, under its connection. */
export function RemoveCard({ t, onDisconnect }: { t: Tool; onDisconnect: () => void }) {
  const w = wordsOf(t), can = isOn(t) || isPaused(t);
  return <RemoveTool plugin={t.tool} about={{ ...w, stack: t.stack?.stack ?? w.stack }} connected={can || t.state === "silent"} onDisconnect={can ? onDisconnect : undefined} />;
}
const placeOf = (s: Stack) => ({ page: "stacks" as const, region: s.region, stack: s.stack, account: s.account, plain: s.link });

interface Part { t: Tool; all: Tool[]; /** The tool's own cards, under how it is connected and above how to turn it off. */ middle?: ReactNode; /** What to know about its account. */ line?: string; /** What is under way, for any tool. */ doing: Did | ""; busy: boolean; ask: (did: "disconnect" | "pause") => void; send: (did: Did) => void }

/** What Disconnect stops and what stays, before its button. */
function DisconnectCard({ t, all, busy, ask }: Part) {
  const w = wordsOf(t), budget = useBudgetLine(t);
  return (
    <Card>
      <Head>{W.head(w.name)}</Head>
      <p className="mt-2">{W.what1(w.name, t.deletesRead)} {stay(t, all)}</p>
      <dl className="mt-3.5 grid gap-x-8 gap-y-4 md:grid-cols-2">
        <div><dt className="mb-0.5 text-muted">{W.stopsWorking}</dt><dd>{w.stops}</dd></div>
        <div><dt className="mb-0.5 text-muted">{W.staysInAws}</dt><dd>{w.stays}</dd></div>
      </dl>
      <Buttons><Button variant="danger" disabled={busy} onClick={() => ask("disconnect")}>{W.go(w.name)}</Button></Buttons>
      {budget && <p className="mt-4">{budget}</p>}
    </Card>
  );
}

/** The cards of a tool that is off for now. */
function Paused(p: Part) {
  const { t, all, busy, doing, send } = p, w = wordsOf(t);
  return (
    <>
      <Trouble t={t} />
      <Card>
        <div className="flex flex-wrap items-center gap-2"><Head status>{W.isPaused(w.name)}</Head><StatePill tool={t} /></div>
        <p className="mt-2">{[W.nothingSent(w.name), w.kept, stay(t, all)].filter(Boolean).join(" ")}</p>
        {t.stack && <Facts s={t.stack} />}
        <Buttons><Button variant="primary" disabled={busy} onClick={() => send("resume")}>{doing === "resume" ? W.resuming : W.resume}</Button></Buttons>
        <p className="mt-3.5 text-caption text-muted">{W.noAws}</p>
      </Card>
      {p.middle}
      <Card>
        <Head>{W.hasKey}</Head>
        <p className="mt-2">{W.hasKeyText}</p>
        {t.stack?.link && <Buttons><OpenStack place={placeOf(t.stack)} words={W.open} /></Buttons>}
      </Card>
      <DisconnectCard {...p} />
    </>
  );
}

/** Connect again, and AWS refused the key that was kept. */
function Gone({ t, busy, doing, send }: Part) {
  const n = wordsOf(t).name;
  return (
    <>
      <Alert head={W.notAgain(n)}>{W.notAgainText(t.stack?.stack ?? "")}</Alert>
      <Card>
        <Head>{W.canDo}</Head>
        <p className="mt-2">{W.canDoText(n)}</p>
        <Buttons>
          <Button disabled={busy} onClick={() => send("resume")}>{doing === "resume" ? W.resuming : W.again}</Button>
          {t.stack?.link && <OpenStack place={placeOf(t.stack)} words={W.open} />}
          <Button asChild><Link to={t.step ? setupPath(t.tool, t.step) : "/first-run"}>{W.setUp}</Link></Button>
        </Buttons>
      </Card>
    </>
  );
}

/** The cards of a tool that is connected. */
function Connected(p: Part) {
  const { t, all, busy, doing, ask } = p, w = wordsOf(t);
  return (
    <>
      <Trouble t={t} />
      <Card>
        <div className="flex flex-wrap items-center gap-2"><CardTitle>{W.title}</CardTitle><StatePill tool={t} /></div>
        {t.stack && <Facts s={t.stack} />}
        <p className="mt-2 text-caption text-muted">{W.notAccepted(w.name)} <Link className="text-accent underline" to={t.step ? setupPath(t.tool, t.step) : "/first-run"}>{W.connectAgain}</Link>.</p>
        {p.line && <p className="mt-2 text-caption text-muted">{p.line}</p>}
      </Card>
      {p.middle}
      {t.canPause && (
        <Card>
          <Head>{W.pauseHead(w.name)}</Head>
          <p className="mt-2">{W.pauseText(w.name)} {stay(t, all)}</p>
          <Buttons><Button disabled={busy} onClick={() => ask("pause")}>{doing === "pause" ? W.pausing : W.pause}</Button></Buttons>
        </Card>
      )}
      <DisconnectCard {...p} />
    </>
  );
}

/** The cards after a Disconnect that failed: the tool still works with AWS. */
function Failed({ t, all, busy, send }: Part) {
  const w = wordsOf(t), others = stay(t, all);
  return (
    <>
      <Alert head={W.stillOn(w.name)}>{t.error || W.why(w.name)}</Alert>
      <Card>
        <Head>{W.head(w.name)}</Head>
        <p className="mt-2">{W.tryText}</p>
        {others && <p className="mt-2 text-muted">{others}</p>}
        <Buttons><Button variant="danger" disabled={busy} onClick={() => send("disconnect")}>{W.again}</Button></Buttons>
      </Card>
    </>
  );
}

/** Disconnected, and the tool could not delete all it read: the same call once more deletes the rest. */
function Rest({ t, busy, send }: Part) {
  return (
    <>
      <Alert head={W.notAll(wordsOf(t).name)}>{W.notAllText}</Alert>
      <Card><Head>{W.rest}</Head><p className="mt-2">{W.tryText}</p><Buttons><Button disabled={busy} onClick={() => send("disconnect")}>{W.again}</Button></Buttons></Card>
    </>
  );
}

/** The stack a tool was disconnected from: the way to it on AWS, and the button that says it is deleted. */
function NextStack({ t, stack: s, busy, deleted }: { t: Tool; stack: Stack; busy: boolean; deleted: (s: Stack) => void }) {
  const way = useAwsWay(s.link ? placeOf(s) : null);
  return (
    <Card>
      <Head>{W.next(wordsOf(t).name)}</Head>
      <p className="mt-2">{W.made[0]}<Mono>{s.stack}</Mono>{W.made[1]}<AccountNumber number={s.account} />, {s.region}{W.made[2]}</p>
      {s.link && <div className="mt-3.5"><AwsAccount number={s.account} /><AwsList steps={[...openSteps(way, { page: "stacks", account: s.account, words: W.open }), ...removeSteps(s.stack)]} /></div>}
      <Buttons>{s.link ? <NextButton disabled={busy} onClick={() => deleted(s)}>{W.deleted}</NextButton> : <Button disabled={busy} onClick={() => deleted(s)}>{W.deleted}</Button>}</Buttons>
      <p className="mt-3.5 text-caption text-muted">{s.link ? W.how : W.noLink}</p>
    </Card>
  );
}

/** The connection cards of one tool, for its own settings page. Nothing for a tool that does not connect to AWS. */
export function ToolConnection({ tool, middle = <MayDo tool={tool} />, line }: { tool: string } & Pick<Part, "middle" | "line">) {
  const q = useAwsTools(true);
  const box = useRef<HTMLDivElement>(null);
  const toHere = () => box.current?.scrollIntoView?.({ block: "start" });
  const change = useAwsChange(() => setTimeout(toHere));   // once the new cards are drawn
  const [asked, setAsked] = useState<Asked>(null);
  const wanted = useLocation().hash === `#${PART}`;
  const read = !q.isPending;
  useEffect(() => { if (wanted && read) toHere(); }, [wanted, read]);
  const t = q.data?.find((x) => x.tool === tool);
  const busy = !!change.busy;
  const w = t && wordsOf(t);
  let cards: ReactNode = null;
  if (!q.data) cards = q.isError ? <Problem error={q.error} /> : <Loading what={W.what} />;
  else if (t && w) {
    const all = q.data;
    const p: Part = { t, all, middle, line, busy, doing: change.doing, ask: (did) => setAsked({ tool: t, did }), send: (did) => void change.ask(t, did) };
    if (t.state === "on") cards = <Connected {...p} />;
    else if (t.state === "failed") cards = <Failed {...p} />;
    else if (t.state === "paused") cards = <Paused {...p} />;
    else if (t.state === "gone") cards = <Gone {...p} />;
    else {
      const next = t.stack && <NextStack t={t} stack={t.stack} busy={busy} deleted={(s) => change.deleted(t, s)} />;
      const still = <Card><Head>{W.still}</Head><p className="mt-2">{w.stays}</p></Card>;
      cards = t.state === "silent" ? (
        <>
          <Card>
            <div className="flex flex-wrap items-center gap-2"><CardTitle>{W.title}</CardTitle><StatePill tool={t} /></div>
            <p className="mt-2">{t.error}</p>
            <Buttons><Button disabled={q.isFetching} onClick={() => void q.refetch()}>{W.again}</Button></Buttons>
          </Card>
          {next}
        </>
      ) : t.state === "left" ? (
        <>
          {t.readDeleted === false && <Rest {...p} />}
          <Card><Head status>{W.gone(w.name)}</Head>{t.readDeleted && <p className="mt-2">{w.readGone ?? W.readGone(w.name)}</p>}{stay(t, all) && <p className="mt-2">{stay(t, all)}</p>}</Card>
          {next}{still}
          <Card><Head>{W.reconnect(w.name)}</Head><p className="mt-2">{W.oldFirst}</p><Buttons><ConnectButton tool={t} /></Buttons></Card>
        </>
      ) : (
        <>
          {t.readDeleted === false && <Rest {...p} />}
          <Card>
            <Head status>{W.not(w.name)}</Head>
            <p className="mt-2">{t.anotherWay || [W.notText(w.things), stay(t, all)].filter(Boolean).join(" ")}</p>
            {!t.anotherWay && <Buttons><ConnectButton tool={t} /></Buttons>}
          </Card>
          {w.stack && !t.anotherWay && <Card><Head>{W.before}</Head><p className="mt-2">{W.beforeText[0]}<Mono>{w.stack}</Mono>{w.older && <>{W.beforeText[1]}<Mono>{w.older}</Mono></>}{W.beforeText[2]}</p></Card>}
        </>
      );
    }
  }
  if (!cards) return middle;
  return (
    <div id={PART} ref={box} className="flex scroll-mt-20 flex-col gap-5">
      {change.problem != null && <Problem error={change.problem} />}
      {cards}
      {/* Not placed among the cards above: it is not known, or not working. */}
      {t?.state !== "on" && t?.state !== "paused" && middle}
      {t && <RemoveCard t={t} onDisconnect={() => setAsked({ tool: t, did: "disconnect" })} />}
      {t && <Question asked={asked} all={q.data ?? []} onAsk={setAsked} onYes={change.ask} />}
    </div>
  );
}

/** Whether this person sees the connection at all: the console team, unless the console's setting switches it off. */
export function useAwsShown(): boolean {
  const me = useMe().data;
  return isTeam(me) && me?.aws_disconnect_page === true;
}

/** Where the tools stand, beside a page about something else. They are asked only for someone who sees their connection, and only when
 *  one of them connects to AWS. */
function useToolsAside(): Tool[] | undefined {
  const shown = useAwsShown();
  const list = usePlugins(useMe().data).data;
  const { data } = useAwsTools(shown && !!list?.plugins.some((p) => p.setup_page || connectsToAws(p.setup_steps)), true);
  return shown ? data : undefined;
}

/** The tools that are off for now, for the menu and Home. */
export function usePaused(): ReadonlySet<string> {
  const data = useToolsAside();
  return useMemo(() => new Set(data?.filter(isPaused).map((t) => t.tool)), [data]);
}

/** The AWS account each tool is connected to, also while it is off for now, for Home. Not the two accounts of the setup (setup/accounts.ts), nor those the steps
 *  on AWS name (setup/aws/ToolSteps.tsx), which the server tells. The server tells it to the console team
 *  only. A disconnected tool has none: the account of the stack it left is not where it works. */
export function useAccounts(): ReadonlyMap<string, string> {
  const data = useToolsAside();
  return useMemo(() => new Map(data?.filter((t) => (isOn(t) || isPaused(t)) && isAccount(t.stack?.account)).map((t) => [t.tool, t.stack!.account])), [data]);
}
