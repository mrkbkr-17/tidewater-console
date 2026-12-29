// Operate > Services: which tools are plugged in and how each one is, the agents they run, and the versions in use.
import type { Me } from "@/lib/types";
import { Boxes, LayoutGrid, PlugZap, Puzzle, TriangleAlert } from "lucide-react";
import { Link } from "react-router-dom";
import { NoData } from "@/components/blocks/no-data";
import { FitDetails } from "@/components/blocks/not-here";
import { Loading, PageHead } from "@/components/blocks/page-head";
import { because, CardFailed, CardWaiting, ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Kpi, ListCard } from "@/components/blocks/tiles";
import { StatusPill, type Tone } from "@/components/ui/status-pill";
import { ToolCatalog } from "@/components/blocks/tool-catalog";
import { Time } from "@/components/ui/time";
import { TONE_DOT as DOT, agentPath, NOT_SET_UP, TONE, usePluginAgents, usePluginNow, usePlugins, type PluginList, type Registration } from "@/lib/plugins";
import { cn } from "@/lib/utils";
import { useMe } from "@/lib/queries";

/** The one word beside "Tools plugged into this console": the worst that is true of any of them. */
export function pluginsWord(list: PluginList): { tone: Tone; word: string } {
  const regs = list.registered || [];
  const refused = regs.filter((r) => r.state === "refused").length;
  const down = regs.filter((r) => r.state === "down").length;
  const starting = regs.filter((r) => r.state === "starting").length;
  if (list.folder_problem) return { tone: "crit", word: "Folder cannot be read" };
  return { tone: refused ? "crit" : down ? "warn" : starting ? "info" : regs.length ? "ok" : "muted",
    word: refused ? `${refused} refused` : down ? `${down} not answering` : starting ? `${starting} starting` : regs.length ? `${regs.length} plugged in` : "None" };
}

/** A tool's pill by its state. */
const PLUGIN_STATE: Record<string, [Tone, string]> = { ok: ["ok", "Plugged in"], down: ["warn", "Not answering"], starting: ["info", "Starting"], refused: ["crit", "Refused"] };
// A state this page does not know (a newer console's word): shown as such, not a blank page.
const stateOf = (s: string): [Tone, string] => PLUGIN_STATE[s] || ["warn", "Unknown state"];

// A refused tool that breaks no rule but is made for another console.
const FIT_WORD: Record<string, string> = { newer: "Needs a newer console", older: "Needs an update", unknown: "Does not fit" };
const pillOf = (r: Registration): [Tone, string] => (r.state === "refused" && r.fit ? ["crit", FIT_WORD[r.fit.which] || "Does not fit"] : stateOf(r.state));

/** Operate > Services: numbers across the tools, every registration file the console read (its state, its Now line,
 *  and why when refused), every agent the tools run with its last and next run, and the tools that can be added. */
export function ServicesPage() {
  const me = useMe();
  const list = usePlugins(me.data);
  const now = usePluginNow(me.data);
  const agents = usePluginAgents(me.data);
  const failure = useFailure("list", list);
  const agentsFailure = useFailure("agents", agents);
  if (!list.data) return failure ? <ReadProblem error={failure} again={list.refetch} asking={list.isFetching} /> : <Loading what="the tools" />;
  const regs = list.data.registered || [];
  const p = pluginsWord(list.data);
  const ok = regs.filter((r) => r.state === "ok").length;
  const down = regs.filter((r) => r.state === "down").length;
  const refused = regs.filter((r) => r.state === "refused").length;
  const misfits = regs.filter((r) => r.state === "refused" && r.fit).length;
  const tabs = regs.reduce((a, r) => a + (r.tabs || 0), 0);
  // A tool plugged in with something said (its token file) or a folder that cannot be read also needs a look.
  const look = ok < regs.length || regs.some((r) => r.reasons.length > 0) || !!list.data.folder_problem;
  const rows = agents.data?.rows || [];
  const bad = rows.filter((r) => r.tone === "broken" || r.tone === "attention").length;
  const nowFor = (id: string) => now.data?.lines.find((l) => l.plugin === id);
  return (
    <div className="flex flex-col gap-5">
      <PageHead title="Services" sub={<span className="inline-flex items-center gap-2"><Puzzle className="size-4" aria-hidden />Tools plugged into this console <StatusPill tone={p.tone}>{p.word}</StatusPill></span>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Kpi label="Plugged in" value={ok} unit={`of ${regs.length}`} icon={PlugZap} tone={look ? "warn" : "accent"}
          context={look ? "Some need a look below" : regs.length ? "All answering" : "None yet"} />
        <Kpi label="Not answering" value={down} icon={TriangleAlert} tone={down ? "warn" : "ok"} context={down ? "Asked again every few seconds" : "None"} />
        <Kpi label="Refused" value={refused} icon={Puzzle} tone={refused ? "crit" : "ok"} context={!refused ? "None" : misfits === refused ? "Made for another console" : misfits ? "Each says why below" : "Its file breaks a rule"} />
        <Kpi label="Agents" value={agentsFailure || !agents.data ? "—" : rows.length} icon={Boxes} tone={bad ? "warn" : "accent"} context={`${tabs} ${tabs === 1 ? "tab" : "tabs"} across the tools`} />
      </div>
      <ListCard title="Registered tools" sub={<>Each tool gets its own menu entry; its questions, Now lines and agents join Home's. Read from <span className="font-mono">{list.data.folder || "no folder (switched off)"}</span> every 30 seconds.</>}>
        {list.data.folder_problem && <p role="alert" className="px-[18px] pb-3 text-[13px] text-crit">{list.data.folder_problem}. The tools registered there cannot be shown until the console can read it.</p>}
        {regs.length === 0 && !list.data.folder_problem && <div className="px-[18px] pb-4"><NoData box why="No tool is plugged in." next="Add one from Tools you can add, below; its installer registers it here." /></div>}
        {regs.map((r) => (
          <div key={r.id} className="flex flex-col gap-1 border-t border-line px-[18px] py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{r.name}</span>
              {r.version && <span className="min-w-0 break-all font-mono text-[12px] text-muted">{r.version}</span>}
              <StatusPill tone={pillOf(r)[0]}>{pillOf(r)[1]}</StatusPill>
              <span className="ms-auto text-caption text-muted">{r.state === "starting" ? "no answer yet" : <>{r.tabs} {r.tabs === 1 ? "tab" : "tabs"}</>}{r.checked_at && <> · checked <Time at={r.checked_at} look="ago" /></>}</span>
            </div>
            {nowFor(r.id) && <span className={cn("text-[13px]", nowFor(r.id)!.tone === "broken" ? "text-crit" : nowFor(r.id)!.tone === "attention" ? "text-warn" : "")}>{nowFor(r.id)!.line}</span>}
            {r.address && <span className="font-mono text-[12px] text-muted">{r.address}</span>}
            {r.fit && <div data-testid="tool-fit" className="text-[13px]">
              <p className={r.state === "refused" ? "text-crit" : "text-warn"}>{r.fit.line}</p>
              <p className="text-muted">{r.fit.next}</p>
            </div>}
            {/* A refused tool's reasons in red; a plugged-in or not-answering tool's (its token file, not answering) in
                amber. Keyed by place: a tool can send the same words twice. */}
            {r.reasons.length > 0 && (r.fit && r.state === "refused" ? <FitDetails reasons={r.reasons} />
              : <ul className={cn("list-disc ps-5 text-caption", r.state === "refused" ? "text-crit" : "text-warn")}>{r.reasons.map((x, i) => <li key={i}>{x}</li>)}</ul>)}
          </div>
        ))}
      </ListCard>
      <ListCard title="Agents" sub="What each tool runs on its own, with its last and next run." right={<LayoutGrid className="size-4 text-muted" aria-hidden />}>
        {!!agentsFailure && (
          <CardFailed what="Agents" again={agents.refetch} asking={agents.isFetching} className="px-[18px] pb-4">
            <p className="text-caption text-warn" role="status">The agents could not be read just now. They are asked again every 30 seconds.{because(agentsFailure)}</p>
          </CardFailed>
        )}
        {!agentsFailure && rows.length === 0 && <div className="px-[18px] pb-4">{!agents.data ? <CardWaiting what="the agents" />
          : <NoData box why="No tool reports an agent yet." next={regs.length ? "Nothing to do: a tool with agents lists them here by itself." : "Plug in a tool first; its agents then show here."} />}</div>}
        {rows.length > 0 && (
          <ul aria-label="Agents">
            {rows.map((a) => (
              <li key={a.plugin + a.key} className="border-t border-line">
                <Link to={agentPath(a.plugin, a.key)} className="touch-44 flex flex-wrap items-center gap-x-3 gap-y-1 px-[18px] py-2.5 hover:bg-panel-2/60 focus-visible:-outline-offset-2 [li:last-child_&]:focus-visible:rounded-b-[calc(var(--radius-card)-1px)]">
                  <span className={cn("size-2 shrink-0 rounded-full", DOT[a.tone])} aria-hidden />
                  <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{a.label}</span>
                  <StatusPill tone={TONE[a.tone]}>{a.tone === "ok" ? "Fine" : a.tone === "attention" ? "Needs a look" : a.tone === "broken" ? "Failed" : a.setup_step ? NOT_SET_UP : "Not run yet"}</StatusPill>
                  {a.line && <span className="text-caption text-muted">{a.line}</span>}
                  <span className="ms-auto font-mono text-[12px] text-muted">
                    {a.last_run ? <>last <Time at={a.last_run} /></> : "not run yet"}{a.next_run && <> · next <Time at={a.next_run} /></>}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </ListCard>
      <ToolCatalog me={me.data} />
      {me.data?.about && <About info={me.data.about} />}
    </div>
  );
}

/** Which set of releases this console runs, and the versions in it. */
export function About({ info }: { info: NonNullable<Me["about"]> }) {
  return (
    <ListCard title="About" sub={<>Running console {info.console}</>}>
      <div className="px-[18px] pb-4 text-sm">
        {info.problem ? <p role="alert">{info.problem}</p> : !info.set ? <><p>No release set selected.</p>
          <p className="mt-1 text-caption text-muted">Nothing to do: the console works without one. Settings &gt; Updates says when a set is out.</p></> : <>
          <p>Tidewater {info.set} · {info.channel === "edge" ? "Edge: newest fixes, less tested" : "Stable"}</p>
          <p className="my-2 text-muted">Versions in this set. Registered tools above report their live versions.</p>
          <dl>{Object.entries(info.parts ?? {}).map(([name, pin]) => (
            <div key={name} className="flex flex-wrap justify-between gap-2 border-t border-line py-1 font-mono break-all">
              <dt>{name}</dt><dd>{pin}</dd>
            </div>
          ))}</dl>
        </>}
      </div>
    </ListCard>
  );
}
