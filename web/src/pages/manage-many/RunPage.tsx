import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { manyKey, runAgain, runKey, useManyRun } from "@/lib/manage-many";
import { usePressing } from "@/lib/once";
import type { Across } from "@/lib/pick-across";
import { settingsPath } from "@/lib/plugins";
import { olderTool } from "@/lib/tool-settings";
import { NotesCard } from "./Notes";
import { Buttons, Head, HowFar, Page, Pages, Pair, Quiet } from "./parts";
import { M, many } from "./words";

/** How far the tool is, and the result once it is there. The tool goes on without this page, which reads the same whenever it is opened. */
export function RunPage({ plugin, setPicked }: { plugin: string; setPicked: (a: Across) => void }) {
  const [page, setPage] = useState(1);
  const q = useManyRun(plugin, page, true);
  const failure = useFailure(`manage-many run ${plugin}`, q);
  const qc = useQueryClient(), navigate = useNavigate(), { busy, problem: wrong, press } = usePressing();
  const d = q.data, state = d?.state;
  // Once it has ended, every list and number of the tool may say something else.
  const went = useRef(false);
  useEffect(() => {
    if (state === "running") went.current = true;
    else if (state && went.current) {
      went.current = false;
      void qc.invalidateQueries({ queryKey: ["plugins"] });
      void qc.invalidateQueries({ queryKey: manyKey(plugin), predicate: (x) => x.queryKey[2] !== "run" });
    }
  }, [state, plugin, qc]);

  const leave = (main: boolean) => <Button variant={main ? "primary" : "default"} onClick={() => navigate(settingsPath(plugin))}>{M.back}</Button>;
  if (!d) return <Page title={M.working}>{!failure ? <Waiting what="how far it is" /> : olderTool(failure) ? <p>{M.noRun}</p> : <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
    {!!failure && <Buttons>{leave(true)}</Buttons>}</Page>;
  if (d.state === "running") return (
    <Page title={M.working} sub={M.workingLine}><HowFar label={M.working} done={d.done + d.failed} of={d.of} />
      {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}<Buttons>{leave(false)}</Buttons></Page>
  );

  const again = d.again ?? 0, waiting = d.waiting ?? 0, whole = !d.failed && !waiting && d.state === "done";
  const retry = () => press(async () => { const now = await runAgain(plugin, d.run); setPage(1); qc.setQueryData(runKey(plugin), now); });
  const out = d.left_out?.total ?? 0;
  const kept = <><p>{M.nothingElse}</p><Quiet>{M.tonight}</Quiet>{whole && d.all && d.later && <Quiet>{M.laterNow(d.later)}</Quiet>}</>;
  return (
    <Page title={whole && !out ? M.done(d.of) : M.part(d.done, d.of + out)}>
      {d.message && <Card role="status">{d.message}</Card>}
      {d.failed > 0 && (
        <Card className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><Head>{M.failed(d.failed)}</Head>{!d.unsure && <StatusPill tone="warn">{M.unchanged(d.failed)}</StatusPill>}</div>
          {d.problems && <><ul>{d.problems.rows.map((p) => <Pair key={p.bucket} left={p.bucket}>{p.why}{p.what && <span className="block text-[13px] text-muted">{p.what}</span>}</Pair>)}</ul>
            {d.problems.pages > 1 && <Pages p={d.problems} waits={q.isPlaceholderData} go={(to) => setPage(to.page ?? 1)} />}</>}
        </Card>
      )}
      {waiting > 0 && <Card><Head>{M.notStarted(waiting)}</Head></Card>}
      {wrong != null && <Problem error={wrong} />}
      {again > 0 && <Buttons><Button variant="primary" disabled={busy} onClick={retry}>{M.retry(again)}</Button></Buttons>}
      <Card className="flex flex-col gap-2">
        {d.done > 0 && <><div className="flex flex-wrap items-center justify-between gap-2"><Head>{whole ? M.saved(d.done) : M.rest(d.done)}</Head><StatusPill tone="ok">{whole ? many(d.done) : M.savedPill}</StatusPill></div>{kept}</>}
        <Buttons>{leave(!again)}</Buttons>
      </Card>
      <NotesCard plugin={plugin} setPicked={setPicked} withResult />
    </Page>
  );
}
