import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { NOT_PLUGGED_IN, NotHere } from "@/components/blocks/not-here";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { usePluginActions } from "@/components/blocks/plugin-kit";
import { ReadProblem, useFailure, Waiting, type Again } from "@/components/blocks/tool-read";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { useOnce } from "@/lib/once";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { olderTool } from "@/lib/tool-settings";
import { cn } from "@/lib/utils";
import { kept, readSlow, slowKey, slowTab, useSlowDoc, useSlowList, type Check, type Message, type SlowDoc, type SlowList } from "@/lib/why-slow";
import { Chips, Pager, SearchBox, useListAsk } from "./list-parts";
import { HourBars, LegendLine, MessageSheet, Note, press, Pressed, QuerySheet, Rows, W, type Ways } from "./parts";
import { useItemName } from "@/shell/item-name";

// A tool's Queries tab > Why is it slow today, and the queries that took longest. For any tool that answers
// GET /v1/slow; the words are the tool's, and so is what each person sees. Every button that changes something shows its plan first.

/** The tool and its tab, and what the buttons on these two pages do. */
function useSlowPage(name: string) {
  const { plugin = "", tab = "" } = useParams();
  const [params] = useSearchParams();
  const me = useMe(), list = usePlugins(me.data), qc = useQueryClient(), once = useOnce();
  const info = list.data?.plugins.find((p) => p.id === plugin), here = slowTab(info)?.key === tab;
  const ask = kept(params).toString(), keep = useMemo(() => new URLSearchParams(ask), [ask]);
  const actions = usePluginActions(plugin);
  const [looking, setLooking] = useState(false);
  const [trouble, setTrouble] = useState<unknown>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [one, setOne] = useState("");
  useItemName(name);
  const again = () => once(async () => {
    setLooking(true); setTrouble(null);
    try {
      const doc = await readSlow(plugin, keep, true);
      await qc.cancelQueries({ queryKey: slowKey(plugin, keep) });
      qc.setQueryData(slowKey(plugin, keep), doc);
      void qc.invalidateQueries({ queryKey: ["plugins", plugin, "slow-list"] });
    } catch (e) { setTrouble(e); } finally { setLooking(false); }
  });
  const ways: Ways | null = info ? { info, tab, keep, actions, again, looking, one: setOne, write: setMessage } : null;
  const cards = ways && <>{message && <MessageSheet m={message} close={() => setMessage(null)} />}{one && <QuerySheet key={one} id={one} ways={ways} close={() => setOne("")} />}{actions.panel}</>;
  return { plugin, info, here, keep, ways, cards, trouble, list: list.data, waiting: me.isLoading || list.isLoading, listProblem: list.error };
}
/** What useSlowPage gives both pages. */
type Page = ReturnType<typeof useSlowPage>;

/** Head, failures and note: the same on both pages. */
function Frame({ page, d, q, actions, children }: { page: Page; d?: SlowDoc | SlowList; q: { error: unknown; data: unknown; refetch: Again; isFetching: boolean }; actions?: ReactNode; children: ReactNode }) {
  const failure = useFailure(`slow ${page.plugin}`, q), { info, ways } = page;
  if (page.waiting) return <Loading what="the page" />;
  if (!page.list && page.listProblem) return <Problem error={page.listProblem} />;
  const older = !d && olderTool(failure);
  if (!info || !page.here || older || !ways) return <NotHere list={page.list} plugin={info ? "" : page.plugin} tool={info} gone={info ? W.gone(info.section?.label || info.name) : NOT_PLUGGED_IN} />;
  return (
    <div className="flex flex-col gap-4" data-unread={failure ? "" : undefined}>
      <PageHead title={d?.title || W.what} pills={false} beside extra={d?.pill ? <StatusPill tone={d.pill.tone}>{d.pill.text}</StatusPill> : undefined} actions={actions}
        sub={d?.name ? <><b className="font-semibold text-fg">{d.name}</b> {d.size && <span className="ms-1.5 font-mono text-[12.5px]">{d.size}</span>}</> : undefined} />
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {!!page.trouble && <Problem error={page.trouble} />}
      {!d && !failure && <Waiting what={W.what} tool={info.name} />}
      {d?.note && <Note note={d.note} ways={ways} />}
      {children}
      {page.cards}
    </div>
  );
}

const EDGE = { ok: "border-s-ok", warn: "border-s-warn", crit: "border-s-crit", muted: "border-s-line" } as const;

/** One thing that was looked at, and whether it is the cause. */
const CheckCard = ({ c }: { c: Check }) => (
  <section aria-label={c.title} className={cn("rounded-card border px-[18px] py-3.5 [overflow-wrap:anywhere]", c.yes ? "border-warn bg-warn-soft" : "border-line bg-panel")}>
    <div className="flex items-center justify-between gap-2"><h2 className="font-semibold">{c.title}</h2>{c.pill && <StatusPill tone={c.pill.tone} className={c.yes ? "bg-panel" : undefined}>{c.pill.text}</StatusPill>}</div>
    <p className="mt-1.5"><span className="readout text-[26px] leading-tight">{c.value}</span>{c.unit && <span className="ms-1.5 text-[13px] text-muted">{c.unit}</span>}</p>
    {c.line && <p className="text-[13px] text-muted">{c.line}</p>}
  </section>
);

/** "Why is it slow today": the answer, what was checked, what helps, and the queries that took longest. */
export function WhySlowPage() {
  const page = useSlowPage(W.what), { ways } = page;
  const q = useSlowDoc(page.plugin, page.keep, page.here), d = q.data;
  return (
    <Frame page={page} d={d} q={q} actions={d && ways && !d.note ? <Pressed buttons={d.buttons} ways={ways} /> : undefined}>
      {d?.answer && (
        <Card className={cn("border-s-4", EDGE[d.answer.tone])}>
          <p className="readout text-[21px] leading-snug sm:text-[24px]">{d.answer.title}</p>
          {d.answer.line && <p className="mt-1 max-w-[760px]">{d.answer.line}</p>}
        </Card>
      )}
      {!!d?.checks.length && <div className="grid gap-3 lg:grid-cols-3">{d.checks.map((c) => <CheckCard key={c.key} c={c} />)}</div>}
      {d && ways && (d.helps || d.missing.length > 0) && (
        <Card>
          {d.helps && <h2 className="card-label">{d.helps.title}</h2>}
          {d.helps && (
            <ul aria-label={d.helps.title} className="mt-1 [&>li+li]:border-t [&>li]:border-line">
              {d.helps.rows.map((h) => (
                <li key={h.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                  <div className="min-w-0 flex-[1_1_300px] [overflow-wrap:anywhere]">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1"><b className="font-semibold">{h.title}</b>{h.suggested && <StatusPill tone="ok">{W.suggested}</StatusPill>}{h.button && h.pill && <StatusPill tone={h.pill.tone}>{h.pill.text}</StatusPill>}</span>
                    {h.line && <span className="block text-[13px] text-muted">{h.line}</span>}
                    {h.price && <span className="mt-0.5 block text-[13px] font-semibold">{h.price}</span>}
                  </div>
                  {h.button ? press(h.button, ways, h.title) : h.pill && <StatusPill tone={h.pill.tone}>{h.pill.text}</StatusPill>}
                </li>
              ))}
            </ul>
          )}
          {d.helps?.line && <p className="text-[13px] text-muted">{d.helps.line}</p>}
          {d.missing.map((m) => <p key={m} className="mt-1 text-[13px] text-muted">{m}</p>)}
        </Card>
      )}
      {d?.longest && ways && (
        <Card>
          <h2 className="card-label">{d.longest.title}</h2>
          {d.longest.rows.length > 0 && <Rows rows={d.longest.rows} label={d.longest.title} ways={ways} />}
          {d.longest.closed && <p className="mt-2 text-muted">{d.longest.closed}</p>}
          {(d.longest.line || d.longest.button) && (
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[13px] text-muted">
              <span>{d.longest.line}</span>{d.longest.button && press(d.longest.button, ways)}
            </div>
          )}
        </Card>
      )}
      {d?.hours && (
        <Card>
          <h2 className="card-label">{d.hours.title}</h2>
          <HourBars rows={d.hours.rows} legend={d.hours.legend} />
          <LegendLine of={d.hours.legend} />
          {d.hours.line && <p className="mt-1 text-[13px] text-muted">{d.hours.line}</p>}
        </Card>
      )}
    </Frame>
  );
}

/** The queries that took longest, to search, narrow and page through. */
export function SlowQueriesPage() {
  const page = useSlowPage(W.list), { ways } = page;
  const { at, typed, setTyped, go } = useListAsk();
  const q = useSlowList(page.plugin, page.keep, at, page.here), d = q.data;
  const buttons = d && ways && <Pressed buttons={d.buttons} ways={ways} />;
  const listed = d?.state === "list", waits = q.isPlaceholderData;
  return (
    <Frame page={page} d={d} q={q}>
      {d && !listed && d.empty && (
        <Card className="flex flex-col items-center px-4 py-9 text-center">
          <p className="page-title text-[20px]">{d.empty.title}</p><p className="mb-3.5 mt-1.5 max-w-[460px] text-muted">{d.empty.line}</p>{buttons}
        </Card>
      )}
      {d && !listed && !d.empty && buttons}
      {d && listed && <Card className="flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 flex-[1_1_300px]">{d.summary}</p>{buttons}</Card>}
      {d && listed && ways && (
        <Card aria-busy={waits || undefined}>
          <h2 className="card-label">{d.heading}</h2>
          <SearchBox typed={typed} setTyped={setTyped} placeholder={d.placeholder} label={W.list} />
          <Chips filters={d.filters} show={d.show} go={go} />
          {d.rows.length > 0 ? <Rows rows={d.rows} label={d.heading || W.list} ways={ways} />
            : d.empty && <div role="status" className="border-t border-line py-8 text-center"><b className="font-semibold">{d.empty.title}</b><p className="text-muted">{d.empty.line}</p></div>}
          {d.rows.length > 0 && d.pager && <Pager p={d.pager} waits={waits} go={go} />}
          {d.rows.length > 0 && <LegendLine of={d.legend} />}
        </Card>
      )}
    </Frame>
  );
}
