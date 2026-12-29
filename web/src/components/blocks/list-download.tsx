import { Download } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { save } from "@/lib/save";
import { Spinner } from "@/components/blocks/plugin-kit";
import { AmberBox } from "@/components/ui/amber-box";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { Progress } from "@/components/ui/progress";
import { Sheet } from "@/components/ui/sheet";
import { askFor, captionOf, fileApi, fileName, joined, PART_ROWS, readParts, type FilePart } from "@/lib/list-file";
import { LIST_PARTS_MAX } from "@/lib/limits";
import type { ListFile } from "@/lib/plugins";
import { useToast } from "@/shell/toast";

// Download as CSV, top right on every list whose tool hands out a file. Under the button stands
// what the file will hold. Up to 5,000 rows are saved at once; more are asked about first, then put together part by part.

const num = (n: number) => n.toLocaleString("en-US");

interface Job { asked: [string, string][]; want: number; parts: FilePart[]; step: "first" | "ask" | "run" | "fail" | "done"; error?: string; name?: string }

/** The Download button of a list, the line under it that says what the file holds, and the card that asks, shows how far it is and says how it went. */
export function ListDownload({ plugin, file, noun, found, all, q = "", picked = {}, now, everything = "The whole list" }: {
  plugin: string; file: ListFile; noun: { one: string; many: string };
  /** The rows the page has now, and without its search and filters. */ found: number; all: number;
  q?: string; picked?: Record<string, string[]>; /** What stands picked on a list the tool cuts into pages, also when nobody picked it. */ now?: Record<string, string>;
  /** What the file holds when it cannot be narrowed: "The whole catalog". */ everything?: string;
}) {
  const [job, setJob] = useState<Job | null>(null);
  const stop = useRef<AbortController | null>(null);
  const toast = useToast();
  useEffect(() => () => stop.current?.abort(), []);
  const url = fileApi(plugin, file.source);
  if (!url) return null;

  const cnt = (n: number) => `${num(n)} ${n === 1 ? noun.one : noun.many}`;
  const asked = askFor(file, q, picked), caption = captionOf(file, noun, everything, { found, q, picked, now });

  const rowsOf = (j: Job) => j.parts.reduce((n, p) => n + p.rows, 0);
  /** How many parts there will be; null when the tool does not say how many rows it has. */
  const partsOf = (j: Job) => {
    const first = j.parts[0];
    if (!first) return Math.ceil(j.want / PART_ROWS);
    return first.total === null ? null : Math.max(j.parts.length + (j.parts[j.parts.length - 1].after === null ? 0 : 1), Math.ceil(first.total / Math.max(1, first.rows)));
  };
  /** What the file holds: the tool's own count, or the page's where the tool gives none. */
  const holds = (j: Job) => j.parts[0]?.total ?? j.want;

  /** Reads on from the parts there are. `ask`: stops after the first when there is more, and asks. */
  const go = async (from: Job, ask: boolean) => {
    const left = new AbortController();
    stop.current?.abort();
    stop.current = left;
    let now: Job = { ...from, step: ask ? "first" : "run", error: undefined };
    setJob(now);
    try {
      const parts = await readParts({ url, asked: now.asked, signal: left.signal, most: LIST_PARTS_MAX, have: now.parts, each: (got) => {
        const stop = ask && got[got.length - 1].after !== null;
        now = { ...now, parts: got };
        setJob(stop ? { ...now, step: "ask" } : now);
        return !stop;
      } });
      if (!parts) return;
      const name = fileName(file, now.parts[0].read_at);
      save.csv(joined(parts), name);
      if (ask && !now.parts[0].unread) {
        setJob(null);
        toast(`Downloaded ${name}, ${cnt(holds(now))}.`, "ok");
      } else setJob({ ...now, step: "done", name });
    } catch (e) {
      if (left.signal.aborted) return;
      setJob({ ...now, step: "fail", error: e instanceof Error && e.message ? e.message : "The tool did not answer." });
    }
  };
  const press = () => {
    if (job) return;
    const want = asked === null ? all : found, next: Job = { asked: asked ?? [], want, parts: [], step: "ask" };
    if (want > PART_ROWS || file.ask) setJob(next); else void go(next, true);
  };
  const close = () => { stop.current?.abort(); setJob(null); };

  const total = job && partsOf(job), at = job ? job.parts.length + 1 : 1;
  // The tool's own card before a file (`ask`): a short file is then made as one without it is.
  const own = file.ask, long = !!job && (job.want > PART_ROWS || job.parts.length > 0);
  const title = !job ? "" : job.step === "ask" && own ? own.title : job.step === "ask" ? `Download ${cnt(holds(job))}?` : job.step === "run" ? "Making the file" : job.step === "fail" ? "The file could not be made" : "The file is ready";
  const unread = job?.parts.find((p) => p.unread)?.unread;
  return (
    <div className="no-print flex max-w-[210px] shrink-0 flex-col items-end text-end" data-testid="list-download">
      <Button disabled={!found || job?.step === "first"} aria-busy={job?.step === "first" || undefined} onClick={press}>
        {job?.step === "first" ? <Spinner /> : <Download aria-hidden />}Download as CSV
      </Button>
      <p className="mt-1 text-caption text-muted">{caption}</p>
      <Sheet open={!!job && job.step !== "first"} onOpenChange={(o) => { if (!o) close(); }} title={title} whole footer={job && (
        <ButtonRow end className="max-sm:[&>*]:flex-auto">
          {job.step === "ask" && <><Button onClick={close}>Cancel</Button><Button variant="primary" onClick={() => void go(job, !long)}><Download aria-hidden />{own?.button || "Download as CSV"}</Button></>}
          {job.step === "run" && <Button onClick={close}>Stop</Button>}
          {job.step === "fail" && <><Button onClick={close}>Close</Button><Button variant="primary" onClick={() => void go(job, false)}>Try again</Button></>}
          {job.step === "done" && <Button variant="primary" onClick={close}>Close</Button>}
        </ButtonRow>
      )}>
        {job?.step === "ask" && (
          <div className="flex flex-col gap-3">
            {own && <p>{cnt(holds(job))}, as the list shows them.</p>}
            {own?.note && <div className="rounded-tile bg-accent-soft px-4 py-3" role="note"><b className="block font-semibold">{own.note.title}</b>{own.note.line}</div>}
            {own?.holds && <div><b className="font-semibold">What is in it</b><p className="text-muted">{own.holds}</p></div>}
            {own?.where && <div><b className="font-semibold">Where it goes</b><p className="text-muted">{own.where}</p></div>}
            {(!own || long) && <p>They come as one file. It is put together from {total === null ? "several" : num(total)} parts, so keep this page open until it is ready.</p>}
            {file.slow && holds(job) > file.slow.over && <p className="rounded-tile bg-warn-soft px-4 py-3">{file.slow.line}</p>}
            {!file.whole && (!own || long) && <p className="text-muted">Need less? Close this and search{file.filters && Object.keys(file.filters).length ? " or filter" : ""} first.</p>}
          </div>
        )}
        {job?.step === "run" && (
          <div>
            <div className="mb-2"><Progress label="Making the file" done={job.parts.length} of={total} /></div>
            <p role="status">Part {num(total === null ? at : Math.min(at, total))}{total !== null && <> of {num(total)}</>}. <span className="text-muted">{num(rowsOf(job))}{total !== null && <> of {num(holds(job))}</>} rows.</span></p>
          </div>
        )}
        {job?.step === "fail" && (
          <div className="flex flex-col gap-2" role="alert">
            <p>{at > 1 || (total ?? 2) > 1 ? `It stopped at part ${num(at)}${total === null ? "" : ` of ${num(total)}`}. ` : ""}Nothing was saved on your computer.</p>
            <p className="text-muted [overflow-wrap:anywhere]">{job.error}</p>
          </div>
        )}
        {job?.step === "done" && (
          <div className="flex flex-col gap-2" role="status">
            <p className="font-mono text-[13px] [overflow-wrap:anywhere]">{job.name}</p>
            <p className="text-muted">{cnt(holds(job))}.</p>
            {unread && <AmberBox title="A part is missing">{unread}</AmberBox>}
          </div>
        )}
      </Sheet>
    </div>
  );
}
