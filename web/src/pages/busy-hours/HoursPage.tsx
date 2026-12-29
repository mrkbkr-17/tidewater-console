import { useMemo, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { NOT_PLUGGED_IN, NotHere } from "@/components/blocks/not-here";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { olderTool } from "@/lib/tool-settings";
import { cn } from "@/lib/utils";
import { HOURS, useWeekHours, type WeekCard } from "@/lib/busy-hours";
import { kept, slowTab } from "@/lib/why-slow";
import { Chips, Pager, SearchBox, useListAsk } from "@/pages/slow/list-parts";
import { W as SLOW } from "@/pages/slow/parts";
import { useItemName } from "@/shell/item-name";
import { CardSheet, Note, press, W, type Ways } from "./parts";

/** A tool's Queries tab > every hour of the last 92 days, newest first. The tool searches and pages it; the address keeps what is asked. */
export function HoursPage() {
  const { plugin = "", tab = "" } = useParams();
  const [params] = useSearchParams();
  const me = useMe(), list = usePlugins(me.data);
  const info = list.data?.plugins.find((p) => p.id === plugin), here = slowTab(info)?.key === tab;
  const ask = kept(params).toString(), keep = useMemo(() => new URLSearchParams(ask), [ask]);
  const { at, typed, setTyped, go } = useListAsk();
  const q = useWeekHours(plugin, keep, at, here), d = q.data;
  const failure = useFailure(`week ${plugin}`, q);
  const [card, setCard] = useState<WeekCard | null>(null);
  useItemName(W.hours);
  if (me.isLoading || list.isLoading) return <Loading what="the page" />;
  if (!list.data && list.error) return <Problem error={list.error} />;
  if (!info || !here || (!d && olderTool(failure))) return <NotHere list={list.data} plugin={info ? "" : plugin} tool={info} gone={info ? SLOW.gone(info.section?.label || info.name) : NOT_PLUGGED_IN} />;
  const ways: Ways = { info, tab, keep, own: HOURS, again: () => void q.refetch(), looking: q.isFetching, show: setCard };
  const listed = d?.state === "list", waits = q.isPlaceholderData, [when = "", how = "", cost = ""] = d?.columns ?? [];
  const row = "lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_118px] lg:items-center lg:gap-3.5";
  return (
    <div className="flex flex-col gap-4" data-unread={failure ? "" : undefined}>
      <PageHead title={d?.title || W.hours} pills={false} beside actions={d && d.buttons.length > 0 ? <>{d.buttons.map((b) => press(b, ways))}</> : undefined}
        sub={d?.name ? <><b className="font-semibold text-fg">{d.name}</b> {d.size && <span className="ms-1.5 font-mono text-[12.5px]">{d.size}</span>}</> : undefined} />
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {!d && !failure && <Waiting what={W.hours} tool={info.name} />}
      {d?.note && <Note note={d.note} ways={ways} />}
      {d && !listed && d.empty && (
        <Card className="flex flex-col items-center px-4 py-9 text-center"><p className="page-title text-[20px]">{d.empty.title}</p><p className="mt-1.5 max-w-[460px] text-muted">{d.empty.line}</p></Card>
      )}
      {d && listed && (
        <Card aria-busy={waits || undefined}>
          <h2 className="card-label">{d.heading}</h2>
          <SearchBox typed={typed} setTyped={setTyped} placeholder={d.placeholder} label={W.hours} />
          <Chips filters={d.filters} show={d.show} go={go} />
          {d.rows.length > 0 ? (
            <>
              <div aria-hidden className={cn("hidden py-2 text-[13px] font-medium text-muted", row)}><span>{when}</span><span>{how}</span><span>{cost}</span><span /></div>
              <ul aria-label={d.heading || W.hours} className="max-lg:mt-2 [&>li]:border-t [&>li]:border-line">
                {d.rows.map((r) => (
                  <li key={r.id} className={cn("flex items-start justify-between gap-3 py-3 [overflow-wrap:anywhere]", row)}>
                    <div className="flex min-w-0 flex-col gap-1 lg:contents">
                      <div className="min-w-0"><b className="block font-semibold">{r.day}</b><span className="block font-mono text-[12.5px] text-muted">{r.time}</span></div>
                      <div className="min-w-0">{r.pill && <StatusPill tone={r.pill.tone}>{r.pill.text}</StatusPill>}{r.line && <span className="mt-0.5 block text-[13px] text-muted">{r.line}</span>}</div>
                      <div className="min-w-0 font-mono"><span className="sr-only">{cost}: </span>{r.cost}</div>
                    </div>
                    <div className="shrink-0 text-end">{r.button && press(r.button, ways, `${r.day}, ${r.time}`)}</div>
                  </li>
                ))}
              </ul>
            </>
          ) : d.empty && (
            <div role="status" className="border-t border-line py-8 text-center"><b className="font-semibold">{d.empty.title}</b>{d.empty.line && <p className="text-muted">{d.empty.line}</p>}
              {d.empty.button && <div className="mt-3">{press({ ...d.empty.button, card: null }, { ...ways, own: "" })}</div>}</div>
          )}
          {d.rows.length > 0 && d.pager && <Pager p={d.pager} waits={waits} go={go} />}
        </Card>
      )}
      {card && <CardSheet card={card} ways={ways} close={() => setCard(null)} />}
    </div>
  );
}
