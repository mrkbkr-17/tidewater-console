import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight, Eye, Workflow } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ActivityCard } from "@/components/blocks/dashboard";
import { NoData } from "@/components/blocks/no-data";
import { Loading, PageHead } from "@/components/blocks/page-head";
import { ReadProblem, TooLong, useFailure, useFailures, Waiting } from "@/components/blocks/tool-read";
import { NotHere } from "@/components/blocks/not-here";
import { PeekSheet } from "@/components/blocks/peek";
import { SummaryView, usePluginActions } from "@/components/blocks/plugin-kit";
import { ListCard } from "@/components/blocks/tiles";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { arrowKeys } from "@/lib/focus";
import { getPage } from "@/lib/page-shape";
import { Time } from "@/components/ui/time";
import { useKeptCard } from "@/lib/places";
import { TONE_DOT as DOT, NOT_SET_UP, pageApi, tabPath, TONE, usePluginAgents, usePlugins, type PageDoc, type PageRun, type PluginTone } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";

// The agent page template: every
// agent a tool reports gets the same page: its health, last and next run, Peek at a running run, and the tabs
// Summary, the agent's own tabs of its tool, How it works (numbered steps and what it never does) and Activity.
// Everything on it is the tool's own (its /v1/agents row and, when it names one, its agent page).
// How it works, the tab and its button, is there only when the tool's page for the agent has steps: a tool that sends none got a tab that said only "has not described". Until the
// page has been read the steps are not known, so the tab is not shown then either.

const WORD: Record<PluginTone, string> = { ok: "Fine", attention: "Needs a look", broken: "Failed", idle: "Not run yet" };

/** Runs drawn on the Activity tab, the latest first; the rest are counted (2,000 runs drew 2,000 rows). */
export const RUNS_MAX = 50;

function RunRows({ runs: all, onPeek }: { runs: PageRun[]; onPeek: (r: PageRun) => void }) {
  const runs = all.slice(0, RUNS_MAX);
  const more = all.length - runs.length;
  return (
    <ListCard title="Runs" sub={runs.some((r) => r.running) ? "One is running now: the eye shows what it is doing." : "The latest first."}>
      <ul aria-label="Runs">
        {runs.map((r) => (
          <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line px-[18px] py-2.5">
            <span className={cn("size-2 shrink-0 rounded-full", DOT[r.tone] || "bg-muted", r.running && "motion-safe:animate-pulse")} aria-hidden />
            <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{r.title}</span>
            <StatusPill tone={TONE[r.tone] || "muted"}>{r.status}</StatusPill>
            {r.at && <Time at={r.at} className="font-mono text-[12px] text-muted" />}
            {r.peek && (
              <Button size="icon" variant="ghost" className="ms-auto" aria-label={`Peek at ${r.title}${r.running ? ", running now" : ""}`} onClick={() => onPeek(r)}>
                <Eye className={r.running ? "text-accent" : undefined} />
              </Button>
            )}
          </li>
        ))}
      </ul>
      {more > 0 && <p className="border-t border-line px-[18px] py-2.5 text-caption text-muted">{more.toLocaleString("en-US")} more runs not shown.</p>}
    </ListCard>
  );
}

/** The page of one agent of one tool, by the two in the address. */
export function AgentPage() {
  const { plugin = "", agent = "" } = useParams();
  const [search, setSearch] = useSearchParams();
  const me = useMe();
  const list = usePlugins(me.data);
  const agents = usePluginAgents(me.data);
  const info = list.data?.plugins.find((p) => p.id === plugin);
  const row = agents.data?.rows.find((r) => r.plugin === plugin && r.key === agent);
  const url = row?.page ? pageApi(plugin, row.page) : null;
  const qc = useQueryClient();
  const page = useQuery({ queryKey: ["plugins", plugin, "page", row?.page], enabled: !!url, retry: false, refetchInterval: 30_000,
    queryFn: () => getPage(url!) });
  const actions = usePluginActions(plugin, () => qc.invalidateQueries({ queryKey: ["plugins", plugin] }));
  const [peek, show] = useState<PageRun | null>(null);
  // Peek left open is open again after Back, Forward and a reload while that run is still going: the run's key is kept with
  // the visit, and the card waits for the agent's page to say the run is running. A run that has ended meanwhile, or is no
  // longer reported, is not opened again and is forgotten.
  const [keptPeek, keepPeek] = useKeptCard<string | null>("peek", null, (v) => typeof v === "string");
  const back = useRef(keptPeek);
  const setPeek = (r: PageRun | null) => { back.current = null; show(r); keepPeek(r ? r.key : null); };
  const read = page.data;
  useEffect(() => {
    const key = back.current;
    if (!key || !read) return;
    back.current = null;
    const run = (read.runs || []).find((r) => r.key === key);
    if (run?.running && run.peek) show(run);
    else keepPeek(null);
  }, [read, keepPeek]);
  const failure = useFailure(row?.page || "", page);
  const [listFailure, agentsFailure] = useFailures([{ key: "list", error: list.error, data: list.data }, { key: "agents", error: agents.error, data: agents.data }]);
  const cameAt = useRef(0); // when the tool came while this page was open; Infinity while it is not here

  const failed = !!listFailure && !list.data ? list : !!agentsFailure && !agents.data ? agents : null;
  if (failed) {
    return (
      <Card>
        <h1 className="page-title text-title">Could not be read</h1>
        <p className="mt-2 text-muted">{failed === list ? "The tool list" : "The agent list"} could not be read just now, so this agent cannot be shown. It is read again every 30 seconds.</p>
        <div className="mt-3"><ReadProblem error={failed === list ? listFailure : agentsFailure} again={failed.refetch} asking={failed.isFetching} tone="warn" /></div>
      </Card>
    );
  }
  if (me.isLoading || list.isLoading || agents.isLoading) return <Loading what="the agent" />;
  if (!info || !row) {
    // The tool this page waited for has come: its agents are being read (Shell asks for them when a tool comes), so
    // nothing is said about this one until that read has ended, either way.
    if (!info) cameAt.current = Infinity;
    else {
      if (cameAt.current === Infinity) cameAt.current = Date.now();
      if (Math.max(agents.dataUpdatedAt, agents.errorUpdatedAt) <= cameAt.current) return <Loading what="the agent" />;
    }
    return <NotHere list={list.data} plugin={info ? "" : plugin} tool={info}
      gone="This agent is not reported by a plugged-in tool." />;
  }
  const doc = page.data;
  const ownTabs = (row.tabs || []).map((k) => info.tabs.find((t) => t.key === k)).filter((t): t is NonNullable<typeof t> => !!t);
  const hasHow = !!doc?.how?.steps?.length;
  const tabs: [string, string][] = [["summary", "Summary"], ...(hasHow ? [["how", "How it works"] as [string, string]] : []), ["activity", "Activity"]];
  const tab = tabs.some(([k]) => k === search.get("tab")) ? search.get("tab")! : "summary";
  // The tab one is on, pressed again, is no step of its own: Back then seemed to do nothing.
  const toTab = (k: string) => { if (k !== tab) setSearch({ tab: k }); };
  /** One of the page's own tabs. */
  const tabButton = ([k, l]: [string, string]) => (
    <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => toTab(k)}
      className={cn("rounded-full border px-3 py-1 text-[13px]", tab === k ? "border-accent bg-accent-soft font-medium text-accent" : "border-line text-muted")}>{l}</button>
  );
  const runs = doc?.runs || [];
  // Its page has not been read (yet): nothing is said about its steps or runs, rather than "none".
  const unread = !!url && !doc;
  // Running now is any running run; Peek only when the tool offers one (a run without a Peek read "Nothing").
  const live = runs.find((r) => r.running);
  const summaryDoc: PageDoc | undefined = doc && { ...doc, activity: undefined, runs: undefined, how: undefined, line: undefined };

  return (
    <div className="flex flex-col gap-5" data-unread={failure ? "" : undefined}>
      <PageHead title={row.label}
        sub={<span className="inline-flex flex-wrap items-center gap-2">
          <StatusPill tone={TONE[row.tone]}>{row.setup_step ? NOT_SET_UP : WORD[row.tone]}</StatusPill>
          <span>{row.line || doc?.line || ""}</span>
          <span className="min-w-0 text-caption text-muted [overflow-wrap:anywhere]">From {info.name}</span>
        </span>}
        actions={(live?.peek || hasHow) && <>
          {live?.peek && <Button onClick={() => setPeek(live)} aria-label={`Peek at ${row.label}, running now`}><Eye aria-hidden />Peek</Button>}
          {hasHow && <Button onClick={() => toTab("how")} aria-label={`How it works: ${row.label}`}><Workflow aria-hidden />How it works</Button>}
        </>} />

      <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={`${row.label} pages`} onKeyDown={arrowKeys("tab")}>
        {tabs.slice(0, 1).map(tabButton)}
        {ownTabs.map((t) => (
          <Link key={t.key} to={tabPath(plugin, t.key)} className="touch-44 inline-flex items-center gap-1 rounded-full border border-line px-3 py-1 text-[13px] text-muted hover:text-fg">
            {t.label}<ArrowRight className="rtl:-scale-x-100 size-3" aria-hidden />
          </Link>
        ))}
        {tabs.slice(1).map(tabButton)}
      </div>

      {!!failure && <ReadProblem error={failure} again={page.refetch} asking={page.isFetching} />}
      {doc && <TooLong doc={doc} />}
      {unread && !failure && <Waiting key={row.page} what={row.label} tool={info.name} />}

      {tab === "summary" && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <Card className="flex flex-col gap-1 p-4"><span className="card-label">Last run</span><span className="font-mono text-[15px]">{row.last_run ? <Time at={row.last_run} /> : "Not run yet"}</span>
              {!row.last_run && <span className="text-caption text-muted">Its first run shows here by itself.</span>}</Card>
            <Card className="flex flex-col gap-1 p-4"><span className="card-label">Next run</span><span className="font-mono text-[15px]">{row.next_run ? <Time at={row.next_run} /> : "Not planned"}</span>
              {!row.next_run && <span className="text-caption text-muted">Nothing to do: a planned run shows here.</span>}</Card>
            <Card className="flex min-w-0 flex-col gap-1 p-4"><span className="card-label">Running now</span><span className="font-mono text-[15px] [overflow-wrap:anywhere]">{live ? live.title : unread ? "Not known" : "Nothing"}</span>
              {!live && !unread && <span className="text-caption text-muted">A run shows here while it goes on.</span>}</Card>
          </div>
          {summaryDoc && <SummaryView doc={summaryDoc} plugin={plugin} pluginName={info.name} run={actions.run}
            none={{ why: `${info.name} sends no figures of its own for this agent.`, next: hasHow ? "Its runs are under Activity, and its steps under How it works." : "Its runs are under Activity." }} />}
          {!url && <NoData box why={`${info.name} sends no page of its own for this agent.`} next="Its health, line and runs above come from the tool's agent list. Nothing to do here." />}
        </>
      )}

      {tab === "how" && doc?.how && (
          <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Card className="p-5">
              <h2 className="card-label mb-3">Step by step</h2>
              <ol className="flex flex-col gap-4" aria-label="How it works">
                {doc.how.steps.map((s, i) => (
                  <li key={i} className="flex gap-4">
                    <span className="readout flex size-8 shrink-0 items-center justify-center rounded-full border border-line text-[17px]">{i + 1}</span>
                    <div className="min-w-0 pt-1 [overflow-wrap:anywhere]"><div className="font-medium">{s.title}</div>{s.line && <div className="text-caption text-muted">{s.line}</div>}</div>
                  </li>
                ))}
              </ol>
            </Card>
            {(doc.how.never || []).length > 0 && (
              <ListCard title="What it never does">
                <ul aria-label="What it never does" className="px-[18px] pb-4">
                  {doc.how.never!.map((n) => <li key={n} className="border-t border-line py-2 text-[13.5px] first:border-t-0">{n}</li>)}
                </ul>
              </ListCard>
            )}
          </div>
      )}

      {tab === "activity" && !unread && (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          {runs.length > 0 ? <RunRows runs={runs} onPeek={setPeek} /> : <NoData box why="No runs reported." next={row.next_run ? <>The next run is planned for <Time at={row.next_run} />; it shows here once it starts.</> : "Nothing to do: a run shows here once it starts. None is planned."} />}
          {(doc?.activity || []).length > 0 && <ActivityCard events={doc!.activity!} />}
        </div>
      )}

      {peek?.peek && <PeekSheet plugin={plugin} source={peek.peek} title={peek.title} open={!!peek} onOpenChange={(o) => !o && setPeek(null)} />}
      {actions.panel}
    </div>
  );
}
