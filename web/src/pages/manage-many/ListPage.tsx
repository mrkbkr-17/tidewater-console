import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { PickBar, PickBox } from "@/components/blocks/pick-across";
import { Loading } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { manyPath, useManyList, type Help, type ManyRow } from "@/lib/manage-many";
import { canTakeAll, countOf, isFull, isOn, NOTHING, takeAll, tick, type Across } from "@/lib/pick-across";
import { settingsPath } from "@/lib/plugins";
import { cn } from "@/lib/utils";
import { Chips, SearchBox, useListAsk } from "@/pages/slow/list-parts";
import { Page, Pages } from "./parts";
import { M } from "./words";

/** What the page knows of the words a search looks in; the tags are the tool's to know. */
const textOf = (r: ManyRow) => ({ id: r.bucket, text: `${r.bucket} ${r.region ?? ""}` });
const CANT = "cant";

/** The buckets that aren't managed, a page at a time. The ticks are kept by the page around this one, so they stay when the list changes. */
export function ListPage({ plugin, picked, setPicked }: { plugin: string; picked: Across; setPicked: (a: Across) => void }) {
  const { at, typed, setTyped, go } = useListAsk();
  const navigate = useNavigate();
  const cant = at.show === CANT;
  const q = useManyList(plugin, cant ? "cant" : "off", at.search, at.page, true);
  const failure = useFailure(`manage-many ${plugin}`, q);
  const [help, setHelp] = useState<Help | null>(null);
  const d = q.data, count = countOf(picked);
  const can = (d?.rows ?? []).filter((r) => !r.reason).map(textOf), full = isFull(picked);
  const on = (r: { id: string; text: string }) => isOn(picked, r.id, r.text, at.search);
  const allOn = can.length > 0 && can.every((r) => on(r) === true), unknown = can.some((r) => on(r) === undefined);
  const set = (rows: typeof can, to: boolean) => setPicked(tick(picked, rows, at.search, to));

  const table = d && d.rows.length > 0 && (
    <table className="w-full table-fixed border-collapse" aria-busy={q.isPlaceholderData || undefined}>
      <thead>
        <tr className="text-start text-caption text-muted">
          {!cant && <th className="w-9 pb-2 text-start"><PickBox on={allOn} disabled={!can.length || (!allOn && unknown)} label={M.pickPage} onPick={(to) => set(can, to)} /></th>}
          <th className="pb-2 text-start font-medium">{M.bucket}</th>
          <th className="hidden w-32 pb-2 text-start font-medium sm:table-cell">{M.region}</th>
          <th className="hidden w-36 pb-2 text-start font-medium sm:table-cell">{M.made}</th>
        </tr>
      </thead>
      <tbody>
        {d.rows.map((r) => {
          const row = textOf(r), ticked = r.reason ? false : on(row);
          return (
            <tr key={r.bucket} className={cn("border-t border-line align-top", ticked && "bg-accent-soft")}>
              {!cant && <td className="py-2.5">{!r.reason && <PickBox on={ticked} label={M.pick(r.bucket)} disabled={q.isPlaceholderData} onPick={(to) => set([row], to)} />}</td>}
              <td className="py-2.5 pe-3 [overflow-wrap:anywhere]">
                <span className="font-medium">{r.bucket}</span>
                <span className="block text-caption text-muted sm:hidden">{[r.region, r.made].filter(Boolean).join(", ")}</span>
                {r.why && <span className="block text-[13px] text-muted">{r.why}{r.help && <> <button type="button" className="touch-44 font-medium text-accent hover:underline" aria-label={`${M.help}: ${r.bucket}`} onClick={() => setHelp(r.help!)}>{M.help}</button></>}</span>}
              </td>
              <td className="hidden py-2.5 text-[13px] text-muted sm:table-cell">{r.region}</td>
              <td className="hidden py-2.5 text-[13px] text-muted sm:table-cell">{r.made}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  const others = picked.kind === "all" && !!picked.words && unknown;
  return (
    <Page title={M.title} sub={cant ? M.cantLine : M.tickLine}>
      <Card className="flex flex-col gap-3">
        <div>
          {d && <Chips show={at.show === CANT ? CANT : "all"} go={go} filters={[{ key: "all", label: M.not, count: d.counts.off }, { key: CANT, label: M.cannot, count: d.counts.cant }]} />}
          <SearchBox typed={typed} setTyped={setTyped} placeholder={M.search} label={M.search} />
        </div>
        {!!failure && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
        {!d && !failure && <Loading what="the list" />}
        {table}
        {d && !d.rows.length && <p role="status" className="text-muted">{d.state !== "ok" ? M.never : at.search ? M.noMatch(at.search) : M.empty}</p>}
        {d && <Pages p={d} waits={q.isPlaceholderData} go={go} />}
      </Card>
      <div><Button onClick={() => navigate(settingsPath(plugin))}>{M.back}</Button></div>
      {count > 0 && (
        <PickBar chosen={M.chosen(count)} clear={{ label: M.clear, onPick: () => setPicked(NOTHING) }} note={others ? M.allOf(picked.words) : full ? M.full : undefined}
          more={!cant && d && !q.isPlaceholderData && canTakeAll(picked, at.search, d.total) ? { label: M.chooseAll(d.total, at.search), onPick: () => setPicked(takeAll(at.search, d.total)) } : undefined}>
          <Button variant="primary" onClick={() => navigate(manyPath(plugin, "form"))}>{M.manage(count)}</Button>
        </PickBar>
      )}
      {help && (
        <Sheet open whole title={help.title} onOpenChange={(o) => { if (!o) setHelp(null); }} footer={<div className="flex justify-end"><Button variant="primary" onClick={() => setHelp(null)}>{M.close}</Button></div>}>
          <p>{help.line}</p>
          <h3 className="mt-4 font-semibold">{M.help}</h3>
          <ol className="mt-1.5 list-decimal ps-5">{help.steps.map((s) => <li key={s} className="my-1">{s}</li>)}</ol>
        </Sheet>
      )}
    </Page>
  );
}
