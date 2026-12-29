import { useNavigate } from "react-router-dom";
import { ListDownload } from "@/components/blocks/list-download";
import { Loading } from "@/components/blocks/page-head";
import { ReadProblem, useFailure } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { manyPath, useManyNotes, type NoteRow } from "@/lib/manage-many";
import { NOTHING, tick, type Across } from "@/lib/pick-across";
import { settingsPath } from "@/lib/plugins";
import { olderTool } from "@/lib/tool-settings";
import { SearchBox, useListAsk } from "@/pages/slow/list-parts";
import { Head, Page, Pages, Quiet } from "./parts";
import { M, many } from "./words";

// Buckets to know about: those that aren't managed, and those whose owner or project doesn't follow the naming rule, each with its reason.

interface Props { plugin: string; setPicked: (a: Across) => void }
/** Up to this many rows are seen at a glance, so there is no search box. */
const FEW = 5;
const yesNo = (r: NoteRow) => (r.managed ? M.yes : M.no);

/** The page of its own, from Settings. */
export function NotesPage({ plugin, setPicked }: Props) {
  const navigate = useNavigate();
  return (
    <Page title={M.notes} sub={M.notesLine}>
      <NotesCard plugin={plugin} setPicked={setPicked} />
      <div><Button onClick={() => navigate(settingsPath(plugin))}>{M.back}</Button></div>
    </Page>
  );
}

/** The table in its card. `withResult`: below the result of a run, where the card has the title itself and is there only when it has rows. */
export function NotesCard({ plugin, setPicked, withResult = false }: Props & { withResult?: boolean }) {
  const { at, typed, setTyped, go } = useListAsk();
  const navigate = useNavigate();
  const q = useManyNotes(plugin, at.search, at.page, true);
  const failure = useFailure(`manage-many notes ${plugin}`, q);
  const d = q.data, older = olderTool(failure);
  if (withResult && (d ? !d.all : !failure || older)) return null;

  // As the list does it with one tick, so the bucket gets the form of its own.
  const chooseAlone = (bucket: string) => { setPicked(tick(NOTHING, [{ id: bucket, text: bucket }], "", true)); navigate(manyPath(plugin, "form")); };
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-1 basis-60 flex-col gap-1">{withResult ? <><Head>{M.notes}</Head><Quiet>{M.notesLine}</Quiet></> : d && d.all > 0 && <Head>{many(d.all)}</Head>}</div>
        {/* The file always holds every row, so a search that finds nothing doesn't switch the button off. */}
        {d?.file && d.all > 0 && <ListDownload plugin={plugin} file={d.file} noun={{ one: "bucket", many: "buckets" }} found={d.all} all={d.all} q={at.search} />}
      </div>
      {d && (d.all > FEW || at.search) && <SearchBox typed={typed} setTyped={setTyped} placeholder={M.searchNotes} label={M.searchNotes} />}
      {!!failure && !older && <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />}
      {!d && !failure && <Loading what="the list" />}
      {d && d.rows.length > 0 && <NotesTable rows={d.rows} waits={q.isPlaceholderData} chooseAlone={chooseAlone} />}
      {(d ? !d.rows.length : older) && <p role="status" className="text-muted">{d && d.state !== "ok" ? M.never : at.search && d ? M.noMatch(at.search) : M.empty}</p>}
      {d && <Pages p={d} waits={q.isPlaceholderData} go={go} />}
    </Card>
  );
}

/** One page of the rows. On a phone, the region and whether it is managed stand under the name. */
function NotesTable({ rows, waits, chooseAlone }: { rows: NoteRow[]; waits: boolean; chooseAlone: (bucket: string) => void }) {
  return (
    <table className="w-full table-fixed border-collapse" aria-busy={waits || undefined}>
      <thead>
        <tr className="text-start text-caption text-muted">
          <th className="pb-2 text-start font-medium">{M.bucket}</th>
          <th className="hidden w-28 pb-2 text-start font-medium sm:table-cell">{M.region}</th>
          <th className="hidden w-24 pb-2 text-start font-medium sm:table-cell">{M.isManaged}</th>
          <th className="w-1/2 pb-2 text-start font-medium sm:w-[45%]">{M.reason}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.bucket} className="border-t border-line align-top">
            <td className="py-2.5 pe-3 [overflow-wrap:anywhere]">
              <span className="font-medium">{r.bucket}</span>
              <span className="block text-caption text-muted sm:hidden">{[r.region, `${M.isManaged}: ${yesNo(r)}`].filter(Boolean).join(", ")}</span>
            </td>
            <td className="hidden py-2.5 text-[13px] text-muted sm:table-cell">{r.region}</td>
            <td className="hidden py-2.5 text-[13px] sm:table-cell">{yesNo(r)}</td>
            <td className="py-2.5 text-[13px] [overflow-wrap:anywhere]">{r.reason}
              {r.alone && <span className="block"><button type="button" className="touch-44 font-medium text-accent hover:underline" aria-label={`${M.onItsOwn}: ${r.bucket}`} onClick={() => chooseAlone(r.bucket)}>{M.onItsOwn}</button></span>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
