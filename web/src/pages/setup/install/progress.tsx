import { useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { FoldedText } from "@/components/ui/folded";
import { StatusPill, type Tone } from "@/components/ui/status-pill";
import { ApiError } from "@/lib/api";
import { programName } from "@/lib/tool-program";
import { INSTALL_KEY, mayRestart, readInstall, startInstall, useToolInstall, type InstallTool } from "./state";
import { I } from "./words";

// How the installation of the chosen tools goes, for the page that shows only that (InstallTools.tsx) and for the card on "Confirm on AWS" (InstallCard.tsx).

/** How a tool stands, as its pill says it. */
export type Shown = keyof typeof I.pills;
/** The pills' colours. */
const TONES: Record<Shown, Tone> = { waiting: "muted", installing: "muted", installed: "ok", failed: "crit" };
/** How long a start that was taken may stay unseen in what the server says. */
const UNSEEN_MS = 20_000;
/** A start that got no answer is sent again once the console answers, this often in a row. */
const STARTS = 3;

/** A start on its way. at: when the server took it. lost: when it got no answer, so the next read decides. was: how the tools stood before. */
interface Asked { ids: string[]; was: string; at: number; lost?: number }
const stand = (tools: InstallTool[], ids: string[]) => JSON.stringify(tools.filter((t) => ids.includes(t.id)));

/** Starts what is not installed yet, by itself, and follows it. Closed and opened again, or with the console restarting in between, it says how things stand. */
export function useInstalling(ids: string[], { alone, onRefused }: { alone?: boolean; onRefused?: (e: unknown) => void } = {}) {
  const qc = useQueryClient();
  const [asked, setAsked] = useState<Asked | null>(null);
  const [refused, setRefused] = useState<unknown>(null);
  const [checked, setChecked] = useState<"" | "asking" | "yes">("");
  const [watch, setWatch] = useState(true);
  const { now, at, failing, problem, read } = useToolInstall(watch);
  const sending = useRef(false), starts = useRef(0);

  const tools = now?.tools ?? [];
  const picks = ids.flatMap((id) => tools.filter((t) => t.id === id));
  const going = !!now?.running || picks.some((t) => ["waiting", "installing", "removing"].includes(t.state));
  const late = !!asked && at >= asked.at + UNSEEN_MS;
  const shown = (t: InstallTool): Shown => {
    if (alone && t.state === "installed") return "installing";
    if (t.state === "installed" || t.state === "installing") return t.state;
    if (asked?.ids.includes(t.id) && !late) return "waiting";
    if (t.state === "failed") return "failed";
    return !going && (late || refused) ? "failed" : "waiting";
  };
  const has = picks.filter((t) => shown(t) === "installed"), not = picks.filter((t) => shown(t) === "failed");
  const byHand = !!now && !now.here && !going && !asked && has.length < picks.length;
  const kind = !now ? "loading" : byHand ? "hand" : has.length === picks.length ? "done" : !going && has.length + not.length === picks.length ? "failed" : "installing";
  const wants = kind === "installing" && !going && !asked && !refused && !failing ? picks.filter((t) => t.state === "available").map((t) => t.id) : [];

  const start = async (which: string[]) => {
    if (sending.current) return;
    sending.current = true;
    starts.current++;
    setRefused(null);
    setAsked({ ids: which, was: stand(tools, which), at: Infinity });
    try {
      const said = readInstall(await startInstall(which));
      await qc.cancelQueries({ queryKey: INSTALL_KEY });
      if (said.tools.length) qc.setQueryData(INSTALL_KEY, said);
      setAsked((a) => a && { ...a, at: Date.now() });
    } catch (e) {
      const lost = mayRestart(e) && starts.current < STARTS;
      // Something is being installed already: that is shown, and what is still missing is started after it.
      const other = !lost && e instanceof ApiError && e.status === 409 && (await read()).data?.running;
      if (lost) setAsked((a) => a && { ...a, lost: Date.now() });
      else { setAsked(null); if (!other) { setRefused(e); onRefused?.(e); } }
    } finally { sending.current = false; }
  };

  // It was taken and is under way, or nobody knows and the server has answered since: what the server says stands from here.
  const seen = !!asked && !!now && (going || stand(tools, asked.ids) !== asked.was || (asked.lost !== undefined && at > asked.lost));
  useEffect(() => { if (seen) setAsked(null); }, [seen]);
  const first = wants.join(" ");
  useEffect(() => { if (first) void start(first.split(" ")); });
  useEffect(() => { if (going) starts.current = 0; }, [going]);
  useEffect(() => { setWatch(kind === "loading" || kind === "installing"); }, [kind]);

  const why = (t: InstallTool) => (t.reason === "no_connection" || t.reason === "failed_check" ? I.failed[t.reason] : I.failed.other);
  /** What went wrong, each reason once, with its tools and what this computer said. */
  const wrongs = refused ? [] : [...new Set(not.map(why))].map((line) => {
    const its = not.filter((t) => why(t) === line);
    return { line: line === I.failed.failed_check && its.length > 1 ? I.failed.failed_checks : line, names: its.map((t) => programName(t.name)), said: [...new Set(its.map((t) => t.detail).filter(Boolean))].join("\n\n") };
  });
  const again = () => { starts.current = 0; void start(not.map((t) => t.id)); };
  const check = async () => { setChecked("asking"); setChecked((await read()).isSuccess ? "yes" : ""); };
  const pill = (t: InstallTool): Shown => (byHand && t.state !== "installed" ? "failed" : shown(t));
  const left = picks.filter((t) => t.state !== "installed");
  /** Nothing to install, and so nothing to show. */
  const none = !ids.length || (!!now && !picks.length);
  return { now, picks, has, not, left, kind, going, none, wrongs, pill, again, check, checked, refused, problem } as const;
}

/** How one tool stands, with a turning mark while it is put in. tone: another colour than usual, as on the card, where a tool that failed only needs a look. */
export const ToolPill = ({ shown, tone = TONES[shown] }: { shown: Shown; tone?: Tone }) => (
  <>{shown === "installing" && <Loader2 aria-hidden className="size-4 shrink-0 animate-spin text-accent motion-reduce:hidden" />}
    <StatusPill tone={tone}>{I.pills[shown]}</StatusPill></>
);
/** The one line that is always there for a screen reader, which so says each change, and says it once. */
export const toldOf = (title: string, picks: InstallTool[], pill: (t: InstallTool) => Shown, wrongs: readonly { line: string }[]) =>
  [`${title}.`, ...picks.map((t) => `${programName(t.name)}: ${I.pills[pill(t)]}.`), ...wrongs.map((w) => w.line)].join(" ");
/** A button that was pressed is gone once `stands` changes: the keyboard then goes on from the title, at `head`. `press` marks the press. */
export function useFromTitle(stands: string) {
  const head = useRef<HTMLHeadingElement>(null), pressed = useRef(false);
  useEffect(() => { if (pressed.current) { pressed.current = false; head.current?.focus(); } }, [stands]);
  return { head, press: (what: () => unknown) => () => { pressed.current = true; void what(); } };
}

/** This computer's own lines, folded. */
export const ComputerSaid = ({ said }: { said: string }) => (
  <FoldedText title={I.failed.said} summary="text-accent">
    <pre tabIndex={0} dir="ltr" className="mt-2 max-h-[30vh] overflow-auto whitespace-pre-wrap rounded-tile bg-panel-2 p-3 font-mono text-[12px] [overflow-wrap:anywhere]">{said}</pre></FoldedText>
);
