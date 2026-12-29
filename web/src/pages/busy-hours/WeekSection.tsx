import { useEffect, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import type { usePluginActions } from "@/components/blocks/plugin-kit";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Card } from "@/components/ui/card";
import { FoldedText } from "@/components/ui/folded";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError } from "@/lib/api";
import type { PluginInfo } from "@/lib/plugins";
import { PATH, useWeek, weekWay, type WeekCard } from "@/lib/busy-hours";
import { kept, slowTab } from "@/lib/why-slow";
import { CardSheet, Note, press, W, type Ways } from "./parts";
import { WeekGrid } from "./WeekGrid";

/** On a tool's Queries tab, after its slowest queries, or last: the busy and empty hours of a usual week, and what helps. Nothing for a tool from before it, one that is off, or no warehouse. */
export function WeekSection({ info, tab, actions }: { info: PluginInfo; tab: string; actions: ReturnType<typeof usePluginActions> }) {
  const [params] = useSearchParams();
  const keep = kept(params), here = slowTab(info)?.key === tab;
  const q = useWeek(info.id, keep, here), d = q.data;
  const failure = useFailure(`week ${info.id}`, q);
  const [card, setCard] = useState<WeekCard | null>(null);
  // Costs' "Pick pause times" leads here with #week: the section stands far down, and is there only once it was read.
  const wanted = useLocation().hash === "#week", there = !!d;
  useEffect(() => { if (wanted && there) document.getElementById("week")?.scrollIntoView?.({ block: "start" }); }, [wanted, there]);
  if (!here || d?.state === "none" || (!d && (!q.error || (q.error instanceof ApiError && [404, 409].includes(q.error.status))))) return null;
  const ways: Ways = { info, tab, keep, own: PATH, again: () => void q.refetch(), looking: q.isFetching, show: setCard };
  const every = d?.link && weekWay(d.link.opens, info, tab, keep);
  const more = every && <Link to={every} className="touch-44 text-accent underline underline-offset-2">{d!.link!.label}</Link>;
  return (
    <>
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {d?.note && <Note note={d.note} ways={ways} />}
      {d && (
        <Card id="week" className="scroll-mt-20">
          <h2 className="card-label">{d.title || W.week}</h2>
          {d.empty ? (
            <div className="flex flex-col items-center px-4 py-8 text-center">
              <p className="page-title text-[20px]">{d.empty.title}</p><p className="mb-3 mt-1.5 max-w-[460px] text-muted">{d.empty.line}</p>{more}
            </div>
          ) : (
            <>
              {d.headline && <p className="page-title mt-2 text-[22px] leading-tight">{d.headline}</p>}
              {d.line && <p className="mt-1 max-w-[820px] text-muted">{d.line}</p>}
              {d.cells.length > 0 && <WeekGrid d={d} open={setCard} />}
              {(d.range || more) && <p className="mt-2.5 text-[13px] text-muted">{d.range} {more}</p>}
            </>
          )}
          {d.helps && (
            <>
              <h3 className="card-label mt-5">{d.helps.title}</h3>
              <ul className="[&>li]:border-t [&>li]:border-line [&>li:first-child]:border-t-0">
                {d.helps.rows.map((h) => (
                  <li key={h.key} className="flex flex-wrap items-center gap-3 py-3">
                    <div className="min-w-0 flex-[1_1_260px] [overflow-wrap:anywhere]">
                      <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="font-semibold">{h.title}</b>{h.suggested && <StatusPill tone="ok">{W.suggested}</StatusPill>}</span>
                      {h.line && <span className="block text-[13px] text-muted">{h.line}</span>}
                      {h.price && <span className="mt-0.5 block text-[13px] font-semibold">{h.price}</span>}
                    </div>
                    {h.button && press(h.button, ways, h.title)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {d.about && <div className="mt-2"><FoldedText title={d.about.title} summary="text-[13px] text-muted"><p className="mt-2 max-w-[820px] text-[13px] text-muted">{d.about.line}</p></FoldedText></div>}
        </Card>
      )}
      {card && <CardSheet card={card} ways={ways} actions={actions} close={() => setCard(null)} />}
    </>
  );
}
