import { useQuery } from "@tanstack/react-query";
import { Eye } from "lucide-react";
import { useEffect, useRef } from "react";
import { NoData } from "@/components/blocks/no-data";
import { CardProblem, LeftOut, leftOutOf, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { Time } from "@/components/ui/time";
import { toMs } from "@/lib/format";
import { getPage } from "@/lib/page-shape";
import { pageApi, TONE, type PageDoc } from "@/lib/plugins";

// Peek: what one run is doing right now,
// in a pop-up card. The run's page (a detail page with a "log") is read every 2 seconds while it says "running", and
// no more once it ends. Read only: Peek never changes anything.

/** Milliseconds between two reads of a run that is going on. */
export const PEEK_EVERY = 2000;
/** Log lines drawn: the last ones; the earlier ones are counted (20,000 lines take seconds to draw, every 2 seconds). */
export const LOG_MAX = 500;

/** The Peek card of one run: its state and its last log lines, kept up to date while it runs. `source` is the run's page at the tool. */
export function PeekSheet({ plugin, source, title, open, onOpenChange }: {
  plugin: string; source: string; title: string; open: boolean; onOpenChange: (o: boolean) => void;
}) {
  const url = pageApi(plugin, source);
  const q = useQuery({
    queryKey: ["plugins", plugin, "peek", source], enabled: open && !!url, retry: false, gcTime: 0,
    queryFn: () => getPage(url!),
    refetchInterval: (query) => (open && (query.state.data as PageDoc | undefined)?.running ? PEEK_EVERY : false),
  });
  const failure = useFailure(source, q);
  const doc = q.data;
  const log = doc?.log || [];
  const shown = log.slice(-LOG_MAX);
  const end = useRef<HTMLLIElement>(null);
  useEffect(() => { end.current?.scrollIntoView?.({ block: "nearest" }); }, [log.length]);
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title={`Peek · ${title}`} icon={<Eye className="size-4 text-muted" aria-hidden />}
      description="What this run is doing right now, read only.">
      <div className="flex flex-col gap-3">
        {!!failure && <CardProblem error={failure} again={q.refetch} asking={q.isFetching} back={() => onOpenChange(false)} to="the agent" />}
        {!doc && !failure && <Waiting what="what it is doing" />}
        {doc && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              {doc.status && <StatusPill tone={TONE[doc.tone || "idle"]}>{doc.status}</StatusPill>}
              <span className="text-caption text-muted" role="status">
                {q.isError ? "Could not be read just now: this is what it said last."
                  : doc.running ? "Live: read again every 2 seconds." : "Finished: this is the whole run."}
              </span>
            </div>
            <LeftOut doc={{ leftOut: leftOutOf(doc, ["log"]) }} of="what this run wrote" />
            {log.length > shown.length && <p className="text-caption text-muted">{(log.length - shown.length).toLocaleString("en-US")} earlier lines not shown.</p>}
            {log.length === 0 ? (doc.running
              ? <NoData why="Nothing written yet." next="Nothing to do: new lines show here by themselves while it runs." />
              : <NoData why="This run wrote nothing down." next="Nothing to do. A run that is still going shows its lines here live." />) : (
              <ol aria-label="What it is doing" className="max-h-[50vh] overflow-y-auto rounded-tile bg-panel-2/70 p-3 font-mono text-[12.5px] leading-relaxed">
                {shown.map((l, i) => (
                  <li key={i} ref={i === shown.length - 1 ? end : undefined} className="flex gap-3">
                    {toMs(l.at) !== null && <Time at={l.at} look="seconds" className="shrink-0 text-muted" />}
                    <span className="min-w-0 break-words">{l.text}</span>
                  </li>
                ))}
              </ol>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
