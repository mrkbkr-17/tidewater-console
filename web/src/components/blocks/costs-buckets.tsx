import { LEDGER_NAME } from "@/lib/ledger";
import { useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { ToneBox } from "@/components/blocks/costs-budget";
import { Swatch } from "@/components/blocks/costs-chart";
import { GoButton } from "@/components/blocks/costs-go";
import { Chips, ListFoot, SearchBox } from "@/components/blocks/costs-lists";
import { Pill } from "@/components/blocks/costs-press";
import { ASKED_AGAIN, ListsAgainFailed, useListsAgain } from "@/components/blocks/costs-savings";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { BUCKET_ASKS, bucketsSource, readBuckets, type PartKind } from "@/lib/costs-lists";
import { UNREADABLE } from "@/lib/page-shape";
import { type PluginInfo } from "@/lib/plugins";
import { useTypedSearch } from "@/lib/typed-search";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// The buckets behind the row of Amazon S3 on What changed. Costs searches, narrows and pages them; what is
// asked stays in the page's address, so a reload or a link opens the same part. AWS is asked nothing.

const INK: Record<PartKind, string> = { files: "rgb(var(--cat-1))", class: "rgb(var(--cat-2))", old: "rgb(var(--cat-3))", uploads: "rgb(var(--cat-4))" };
const line = "lg:grid lg:grid-cols-[minmax(0,1.1fr)_130px_minmax(0,1.5fr)_84px] lg:items-center lg:gap-3.5";

/** `readAgain`: the page around it, once the tools were asked anew. */
export function Buckets({ plugin, plugins, readAgain, hide }: { plugin: string; plugins: PluginInfo[] | undefined; readAgain: () => Promise<unknown>; hide: () => void }) {
  const [params, setParams] = useSearchParams(), source = bucketsSource(params), q = params.get("q") || "";
  const page = useScreen(plugin, source, { keep: true });
  const list = page.data && readBuckets(page.data.answer), top = useRef<HTMLDivElement>(null);
  const again = useListsAgain(plugin, () => Promise.all([page.refetch(), readAgain()])), asking = again.state === "asking";
  const ask = (next: Partial<Record<(typeof BUCKET_ASKS)[number], string>>) => setParams((old) => {
    const p = new URLSearchParams(old);
    p.delete("skip");
    for (const [k, v] of Object.entries(next)) if (v) p.set(k, v); else p.delete(k);
    return p;
  }, { replace: true });
  const [words, setWords] = useTypedSearch(q, (next) => ask({ q: next }));
  const shut = <Button size="sm" onClick={hide}>{list?.hide || "Hide the buckets"}</Button>;
  if (page.error) return <div className="flex flex-col items-start gap-3"><ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />{shut}</div>;
  if (!list) return list === null ? <Problem error={new Error(UNREADABLE)} /> : <Waiting what="the buckets" tool={LEDGER_NAME} />;
  const { box, heads, empty } = list;
  return (
    <section ref={top} aria-label={list.title} data-testid="costs-buckets" className="flex min-w-0 scroll-mt-20 flex-col gap-3 rounded-control bg-panel-2/50 px-3.5 py-3.5 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-[1_1_340px]"><h3 className="font-semibold">{list.title}</h3><p className="mt-0.5 max-w-[820px] text-[13px] text-muted">{list.words}</p></div>
        {shut}
      </div>
      {box && (
        <ToneBox tone={box.tone === "crit" ? "error" : "warning"} title={box.title} testId="buckets-old" buttons={box.button?.does === "answers" && <Button disabled={asking} aria-busy={asking || undefined} onClick={again.ask}>{asking && <Spinner />}{box.button.label}</Button>}>
          {box.text}<span role="status" className="mt-1 block empty:hidden">{ASKED_AGAIN(again.state)}</span>
        </ToneBox>
      )}
      <ListsAgainFailed state={again.state} />
      {list.periods.length > 0 && (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label={list.periods_label || undefined}>
          <span className="text-[13px] text-muted">{list.periods_label}</span>
          <Chips asked={{ show: String(list.days), setShow: (days) => ask({ days }) }} items={list.periods.map((p) => [String(p.key), p.label])} />
        </div>
      )}
      {(list.filters.length > 1 || list.rows.length > 0 || !!q) && (
        <>
          <div className="flex"><SearchBox asked={{ words, setWords }} label={list.search} /></div>
          <div className="flex flex-wrap gap-2"><Chips asked={{ show: list.show, setShow: (show) => ask({ show: show === "all" ? "" : show }) }} items={list.filters.map((f) => [f.key, f.label, f.count])} /></div>
        </>
      )}
      {empty || !list.rows.length ? <div className="py-4 text-center"><p className="font-semibold">{empty?.title || "Nothing to show."}</p>{empty?.text && <p className="text-muted">{empty.text}</p>}</div> : (
        <>
          {list.legend.length > 0 && <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">{list.legend.map((k) => <span key={k.kind} className="inline-flex items-center gap-1.5"><Swatch color={INK[k.kind]} />{k.label}</span>)}</div>}
          <div className={cn(page.isPlaceholderData && "opacity-60")} aria-busy={page.isPlaceholderData || undefined}>
            <div aria-hidden className={cn("hidden pb-1.5 text-[13px] font-medium text-muted", line)}><span>{heads.name}</span><span className="text-end">{heads.amount}</span><span>{heads.why}</span><span /></div>
            <ul aria-label={list.title}>
              {list.rows.map((r) => (
                <li key={r.id} className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 border-t border-line py-2.5", line)}>
                  <div className="min-w-0"><b className="font-semibold"><bdi>{r.name}</bdi></b> {r.pill && <Pill tone={r.pill.tone}>{r.pill.label}</Pill>}<span className="block text-[13px] text-muted">{r.small}</span></div>
                  <div className="text-end"><span className="font-mono text-[13.5px]">{r.amount_words}</span><span className="block text-[12.5px] text-muted">{r.under}</span></div>
                  <div className="min-w-0 max-lg:col-span-2">
                    {r.bar.length > 0 && <div aria-hidden className="mb-1 flex h-2 max-w-[320px] gap-0.5 overflow-hidden rounded-full" data-testid="bucket-bar">{r.bar.map((b) => <span key={b.kind} className="min-w-0.5" style={{ flex: `${Math.max(0, b.share)} 1 0`, background: INK[b.kind] }} />)}</div>}
                    <span className="text-[13px]">{r.why}</span>
                  </div>
                  <div className="text-end max-lg:col-span-2 max-lg:text-start">{r.button && <GoButton go={r.button} name={r.name} plugins={plugins} />}</div>
                </li>
              ))}
            </ul>
          </div>
          <ListFoot page={list} asked={{ go: (skip) => { ask({ skip: skip ? String(skip) : "" }); top.current?.scrollIntoView?.({ block: "start" }); } }} together="" />
        </>
      )}
    </section>
  );
}
