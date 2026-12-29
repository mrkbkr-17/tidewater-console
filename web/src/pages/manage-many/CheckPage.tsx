import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FoldedText } from "@/components/ui/folded";
import { Sheet } from "@/components/ui/sheet";
import { forgetDraft } from "@/lib/drafts";
import { stayNear } from "@/lib/focus";
import { allPath, checkPath, leaveOut, manyKey, manyPath, planKey, runKey, startRun, useLeftOut, useManyPlan } from "@/lib/manage-many";
import { usePressing } from "@/lib/once";
import { SearchBox, useListAsk } from "@/pages/slow/list-parts";
import { useToast } from "@/shell/toast";
import { draftOf } from "./FormPage";
import { Buttons, Head, HowFar, LeftCard, Page, Pages, Pair, Quiet } from "./parts";
import { M } from "./words";

// Check: the third page of managing many buckets (ManageMany.tsx). Its button is the yes that starts the run.

/** More to read, closed at first. */
const Folded = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <FoldedText title={title} summary="text-[13px] text-muted" body="mt-2 flex flex-col gap-2 text-[13px]">{children}</FoldedText>
);

/** The plan, before anything is written: what is added, what stays, every bucket, and those that are left out. */
export function CheckPage({ plugin, id, started }: { plugin: string; id: string; /** The run has begun: the ticks have done their work. */ started: () => void }) {
  const { at, typed, setTyped, go } = useListAsk();
  const navigate = useNavigate(), place = useLocation(), qc = useQueryClient(), toast = useToast();
  const q = useManyPlan(plugin, id, at.search, at.page, true);
  const failure = useFailure(`manage-many plan ${plugin} ${id}`, q);
  const { busy, problem: wrong, press } = usePressing();
  const [seeLeft, setSeeLeft] = useState(false);
  // Once started, the button stays off until the next page is there: a second press must not send it again.
  const begun = useRef(false);
  const d = q.data, fromAll = (place.state as { all?: boolean } | null)?.all === true;
  const toForm = () => navigate(fromAll ? allPath(plugin) : manyPath(plugin, "form"), { state: { returned: true } });
  const back = <Button onClick={toForm}>{M.goBack}</Button>;

  if (!d) return <Page title={M.reading}>
    {failure ? <><ReadProblem error={failure} again={q.refetch} asking={q.isFetching} /><Buttons>{back}</Buttons></> : <Waiting what="the check" />}</Page>;
  if (d.state === "reading") return <Page title={M.reading} sub={M.readingLine}><HowFar label={M.reading} done={d.read.done} of={d.read.of} /><Buttons>{back}</Buttons></Page>;
  if (d.state === "stopped") return <Page title={M.notRead} sub={M.readingLine}>{d.message && <Card role="alert">{d.message}</Card>}<Buttons><Button variant="primary" onClick={toForm}>{M.again}</Button></Buttons></Page>;

  // The page before stays in sight while the next one is read; only the plan of this address can be started or changed.
  const mine = d.plan === id, n = d.count, one = n === 1;
  const drop = (bucket: string) => mine && press(async () => {
    const now = await leaveOut(plugin, id, bucket);
    if (now.state === "ready") qc.setQueryData(planKey(plugin, now.plan), now);
    toast(M.left(bucket), "ok");
    navigate(checkPath(plugin, now.plan, place.search), { replace: true, state: place.state });
  });
  const start = () => press(async () => {
    if (begun.current) return;
    const run = await startRun(plugin, id, n);
    begun.current = true;
    qc.setQueryData(runKey(plugin), run);
    void qc.invalidateQueries({ queryKey: manyKey(plugin, "cards") });
    forgetDraft(draftOf(plugin));
    started();
    navigate(manyPath(plugin, "run"), { replace: true });
  });
  const b = d.buckets;
  return (
    <Page title={n ? M.checkTitle(n) : M.nothingLeft} sub={n ? M.checkLine(n) : M.nothingLeftLine}>
      {d.left_out.total > 0 && (
        <LeftCard left={d.left_out} title={M.leftOut(d.left_out.total)} line={M.leftLine}>
          {d.left_out.groups.some((g) => g.count > g.buckets.length) && <div><Button onClick={() => setSeeLeft(true)}>{M.seeAll(d.left_out.total)}</Button></div>}
        </LeftCard>
      )}
      {n > 0 && <>
        <Card className="flex flex-col gap-3">
          <Head>{M.added}</Head>
          <dl className="divide-y divide-line">
            {d.tags.map((t) => (
              <div key={t.key} className="grid gap-x-4 gap-y-0.5 py-2.5 sm:grid-cols-[130px_minmax(0,1fr)]">
                <dt className="font-medium">{t.key}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{t.value}<span className="block text-[13px] text-muted">{M.addedTo(t.added, t.kept)}</span></dd>
              </div>
            ))}
          </dl>
          <Folded title={M.own}><p className="font-mono text-[12.5px]">{d.own_tags.map((t) => <span key={t.key} className="block [overflow-wrap:anywhere]">{t.key} = {t.value}</span>)}</p><p>{M.ownLine}</p></Folded>
        </Card>
        <Card className="flex flex-col gap-3">
          <Head>{M.same}</Head>
          <ul className="flex flex-col gap-1.5">{[...M.stays, ...(d.all ? [] : [M.others])].map((t) => <li key={t} className="flex gap-2"><Check className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />{t}</li>)}</ul>
          <Quiet>{d.cost?.text} {M.stop}</Quiet>
          <Folded title={M.tools}><p>{M.toolsLine}</p></Folded>
        </Card>
        <Card className="flex flex-col gap-3">
          <Head>{M.theBuckets(n)}</Head>
          {(n > b.rows.length || at.search) && <SearchBox typed={typed} setTyped={setTyped} placeholder={M.searchThese} label={M.searchThese} />}
          {b.rows.length ? (
            <table className="w-full table-fixed border-collapse" aria-busy={q.isPlaceholderData || undefined}>
              <thead><tr className="text-caption text-muted"><th className="pb-2 text-start font-medium">{M.bucket}</th><th className="pb-2 text-start font-medium">{M.newTags}</th>{!one && <th className="w-24 pb-2"><span className="sr-only">{M.leave}</span></th>}</tr></thead>
              <tbody>
                {b.rows.map((r) => (
                  <tr key={r.bucket} className="border-t border-line align-top">
                    <td className="py-2.5 pe-3 [overflow-wrap:anywhere]"><span className="font-medium">{r.bucket}</span><span className="block text-caption text-muted">{r.region}</span></td>
                    <td className="py-2.5 pe-3 [overflow-wrap:anywhere]">{r.adds.length ? r.adds.join(", ") : M.onlyOwn}
                      {r.keeps.length > 0 && <span className="block text-caption text-muted">{M.keeps(r.keeps.map((k) => `${k.key} ${k.value}`).join(", "))}</span>}</td>
                    {!one && <td className="py-2.5 text-end"><LeaveOut bucket={r.bucket} onPress={() => drop(r.bucket)} /></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p role="status" className="text-muted">{M.noMatch(at.search)}</p>}
          {b.pages > 1 && <Pages p={b} waits={q.isPlaceholderData} go={go} />}
        </Card>
      </>}
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {wrong != null && <Problem error={wrong} />}
      <Buttons>{back}{n > 0 && <Button variant="primary" disabled={busy || !mine} onClick={start}>{busy ? M.starting : M.manage(n)}</Button>}</Buttons>
      {seeLeft && <LeftSheet plugin={plugin} id={id} title={M.leftOut(d.left_out.total)} close={() => setSeeLeft(false)} />}
    </Page>
  );
}

/** Goes with its row once it has done its work; the keyboard then stays at the list. Never switched off meanwhile, as that would lose it. */
function LeaveOut({ bucket, onPress }: { bucket: string; onPress: () => void }) {
  const button = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { const el = button.current; return () => { if (el) stayNear(el); }; }, []);
  return <button ref={button} type="button" aria-label={M.leaveOne(bucket)} onClick={onPress} className="touch-44 font-medium text-accent hover:underline">{M.leave}</button>;
}

/** Every bucket that is left out, a page at a time. */
function LeftSheet({ plugin, id, title, close }: { plugin: string; id: string; title: string; close: () => void }) {
  const [page, setPage] = useState(1);
  const q = useLeftOut(plugin, id, page), d = q.data;
  return (
    <Sheet open whole wide title={title} onOpenChange={(o) => { if (!o) close(); }} footer={<div className="flex justify-end"><Button variant="primary" onClick={close}>{M.close}</Button></div>}>
      {q.error ? <ReadProblem error={q.error} again={q.refetch} asking={q.isFetching} /> : !d ? <Waiting what="the list" /> : <>
        <ul>{d.rows.map((r) => <Pair key={r.bucket} left={r.bucket}><span className="text-muted">{r.why}</span></Pair>)}</ul>
        <Pages p={d} waits={q.isPlaceholderData} go={(to) => setPage(to.page ?? 1)} /></>}
    </Sheet>
  );
}
