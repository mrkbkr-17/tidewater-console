import { useRef, useState, type ReactNode } from "react";
import { failedTone } from "@/components/blocks/costs-cards";
import { useChange } from "@/components/blocks/catalog-cards";
import { EXPORT } from "@/components/blocks/catalog-parts";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import { ListPages } from "@/components/ui/list-pages";
import { Sheet } from "@/components/ui/sheet";
import { ApiError } from "@/lib/api";
import { count, onDay, readData } from "@/lib/catalog";
import { BadFile, brings, lookAt, MISSING_ALL, missingSource, readBrought, readFile, readMissing, type Brought, type Change, type Look } from "@/lib/catalog-missing";
import { counted, rowsShown } from "@/lib/format";
import { useOnce } from "@/lib/once";
import { useFresh } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// A filled-in file, brought back into the Catalog: choose it, see every change, say yes, and Undo. Nothing is saved before the yes, and all of it or
// nothing is. What is in the file is text from outside, drawn as text.

type Plan = Record<string, unknown>;
type Step = { at: "pick" } | { at: "bad"; problems: [string | null, string][] } | { at: "look"; name: string; text: string; plan: Plan | null; line: string | null; look: Look }
  | { at: "done"; total: number; filled: number | null; left: number | null; version: number | null } | { at: "undo"; plan: object; back: number; name: string } | { at: "undone"; back: number };
/** Changes drawn at once. */
const PAGE = 50;

/** Bringing descriptions in from a file, in one card: pick a file, see every change, say yes. Nothing is saved before the yes, and the last file can be taken back the same way. */
export function BringCard({ plugin, last, now, any, named, name, close }: {
  plugin: string; /** The last file brought in. */ last: Brought | null; now: string | null; /** How many entries lack something, before the file. */ any: number | null;
  named: { version: number; name: string } | null; name: (n: { version: number; name: string }) => void; close: () => void;
}) {
  const [step, setStep] = useState<Step>({ at: "pick" }), [going, setGoing] = useState<string | null>(null), [failed, setFailed] = useState<Error | null>(null);
  const picker = useRef<HTMLInputElement>(null), { ask, apply } = useChange(plugin), once = useOnce(), fresh = useFresh(plugin);
  /** One thing at a time; what goes wrong stands in the card, and nothing that was read is lost. */
  const run = (words: string, what: () => Promise<Step>) => once(async () => {
    setGoing(words);
    setFailed(null);
    try {
      setStep(await what());
    } catch (e) {
      if (e instanceof BadFile) setStep({ at: "bad", problems: e.problems });
      else setFailed(e instanceof Error ? e : new Error("This did not work."));
    } finally {
      setGoing(null);
    }
  });
  const look = (file: string, text: string): Promise<Step> => lookAt(plugin, text).then((seen) => ({ at: "look", name: file, text, ...seen }));
  const choose = (file: File | undefined) => { if (file) void run("Reading the file…", async () => look(file.name, await readFile(file))); };
  const bring = (s: Extract<Step, { at: "look" }>) => run("Saving…", async () => {
    await apply(s.plan!);
    const [after, about] = await Promise.all([fresh(missingSource(MISSING_ALL)), fresh(EXPORT)]);
    const left = readMissing(after)?.data.numbers.any ?? null, brought = readBrought(readData(about).brought);
    if (brought) name({ version: brought.version, name: s.name });
    return { at: "done", total: s.look.total, filled: left === null || any === null ? null : any - left, left, version: brought?.undo ? brought.version : null };
  });
  const nameOf = (version: number) => (named?.version === version ? named.name : "the last file");
  const undo = (version: number) => run("Looking…", async () => {
    const { plan } = await ask({ action: "undo", what: "file", version }), there = readBrought(readData(await fresh(EXPORT)).brought);
    if (there?.version !== version) throw new Error("Catalog did not say what the last file changed. Nothing has changed. Try again.");
    return { at: "undo", plan, back: there.back, name: nameOf(version) };
  });
  const undoNow = (s: Extract<Step, { at: "undo" }>) => run("Undoing…", async () => {
    await apply(s.plan);
    return { at: "undone", back: s.back };
  });

  const stale = failed instanceof ApiError && failed.status === 409;
  const button = (words: string, press: () => void, main = false) => <Button variant={main ? "primary" : undefined} disabled={!!going} onClick={press}>{words}</Button>;
  const pick = (words: string) => button(words, () => picker.current?.click(), true);
  const shut = (words = "Close", main = false) => button(words, close, main);
  let title: string, body: ReactNode, foot: ReactNode;
  if (step.at === "pick") {
    title = "Bring a file back";
    body = (
      <>
        <p>Pick the CSV file you filled in. You see every change before anything is saved.</p>
        <ul className="mt-3 list-disc ps-[18px] text-muted"><li>An empty cell changes nothing.</li><li>A file never takes anything away.</li><li>At most 5,000 rows in one file.</li></ul>
        {last?.undo && (
          <Note className="flex flex-wrap items-center gap-3">
            <span className="min-w-0 flex-[1_1_200px] [overflow-wrap:anywhere]">Last file: {[named?.version === last.version && named.name, counted(last.back + last.stay, "change"), last.by && `by ${last.by}`, onDay(last.at, now)].filter(Boolean).join(", ")}.</span>
            {button("Undo", () => void undo(last.version))}
          </Note>
        )}
      </>
    );
    foot = <>{shut("Cancel")}{pick("Choose a file")}</>;
  } else if (step.at === "bad") {
    const rows = step.problems.some(([place]) => place);
    title = "This file can’t be used";
    body = (
      <>
        <p>Nothing has changed.{rows && " Fix these rows in the file, then choose it again."}</p>
        <Note tone="crit"><ul className={cn("flex flex-col gap-1 [overflow-wrap:anywhere]", rows && "list-disc ps-[17px]")} role="alert">{step.problems.map(([place, words], i) => <li key={i}>{place && <b className="font-semibold">{place}:</b>} {words}</li>)}</ul></Note>
      </>
    );
    foot = <>{shut()}{pick("Choose another file")}</>;
  } else if (step.at === "look") {
    const { total } = step.look;
    title = total ? `Bring in ${counted(total, "change")}?` : "This file changes nothing";
    body = <Changes file={step.name} line={step.line} look={step.look} now={now} />;
    foot = !step.plan || !total ? <>{shut()}{pick("Choose another file")}</>
      : <>{shut("Cancel")}{stale ? button("Look again", () => void run("Reading the file…", () => look(step.name, step.text)), true) : button(`Bring in ${counted(total, "change")}`, () => void bring(step), true)}</>;
  } else if (step.at === "done") {
    const { filled, left, version } = step;
    title = `Brought in: ${counted(step.total, "change")}`;
    body = <p>{!!filled && filled > 0 && `${counted(filled, "entry has", "entries have")} everything now. `}{left === null ? "The changes are saved." : left ? `${counted(left, "still has", "still have")} something missing.` : "Nothing is missing any more."}</p>;
    foot = <>{version !== null && button("Undo", () => void undo(version))}{shut("Close", true)}</>;
  } else if (step.at === "undo") {
    title = `Undo ${step.name}?`;
    body = <p>{step.back ? `${counted(step.back, "change goes", "changes go")} back to what was there before. What somebody changed since stays as it is now.` : "Somebody changed all of it since, so nothing goes back."}</p>;
    foot = step.back ? <>{shut("Cancel")}{button(`Undo ${counted(step.back, "change")}`, () => void undoNow(step), true)}</> : shut("Close", true);
  } else {
    title = "Undone";
    body = <p>{counted(step.back, "change")} went back.</p>;
    foot = shut("Close", true);
  }
  // Its foot is no ButtonRow: words stand beside the buttons here, and only the buttons grow on a phone.
  return (
    <Sheet open whole title={title} onOpenChange={(o) => { if (!o && !going) close(); }} footer={(
      <div className="flex flex-wrap items-center justify-end gap-2 max-sm:[&>button]:flex-auto">
        <span role="status" className="flex items-center gap-2 text-caption text-muted max-sm:w-full sm:me-auto">{going && <><Spinner />{going}</>}</span>{foot}
      </div>
    )}>
      <div data-testid="catalog-bring">
        <input ref={picker} type="file" accept=".csv,text/csv" hidden aria-label="The CSV file" onChange={(e) => { choose(e.target.files?.[0]); e.target.value = ""; }} />
        {failed && <div className="mb-3.5"><Problem error={failed} tone={failedTone(failed)} /></div>}
        {body}
      </div>
    </Sheet>
  );
}

/** A box of words inside the card, in the colour of its tone. */
const Note = ({ tone, className, children }: { tone?: "warn" | "crit"; className?: string; children: ReactNode }) =>
  <div className={cn("mt-3.5 rounded-tile px-3.5 py-[11px] text-[13.5px]", tone === "crit" ? "bg-crit-soft" : tone === "warn" ? "bg-warn-soft" : "bg-panel-2", className)}>{children}</div>;
const lower = (t: string) => t.slice(0, 1).toLowerCase() + t.slice(1);

/** Every change, those that replace a person's words first, as the tool sends them. */
function Changes({ file, line, look, now }: { file: string; line: string | null; look: Look; now: string | null }) {
  const [q, setQ] = useState(""), [page, setPage] = useState(0);
  const words = q.trim().toLowerCase(), found = words ? look.changes.filter((c) => `${c.name}\n${c.column ?? ""}\n${c.after}`.toLowerCase().includes(words)) : look.changes;
  const from = page * PAGE, here = found.slice(from, from + PAGE), over = here.filter((c) => c.replaces), rest = here.filter((c) => !c.replaces), what = brings(look);
  return (
    <>
      <p className="[overflow-wrap:anywhere]">{!look.total ? "Everything in it is in the catalog already, or its cells are empty." : what ? `${file} brings in ${what}. Nothing changes in AWS.` : line}</p>
      {look.changes.length > PAGE && <input type="search" value={q} maxLength={200} onChange={(e) => { setQ(e.target.value); setPage(0); }} placeholder="Search the changes" aria-label="Search the changes" className="mt-3 w-full rounded-control border border-line bg-panel px-3 py-2 placeholder:text-faint" />}
      {over.length > 0 && <Note tone="warn"><h3 className="font-semibold">{look.replaces === 1 ? "1 change replaces what a person wrote" : `${count(look.replaces)} changes replace what a person wrote`}</h3>{over.map((c, i) => <One key={i} c={c} now={now} />)}</Note>}
      {rest.length > 0 && <div className="mt-2.5">{rest.map((c, i) => <One key={i} c={c} now={now} />)}</div>}
      {words && !found.length && <p className="mt-3 text-muted">No change has this in it.</p>}
      {found.length > PAGE && (
        <ListPages words={`${rowsShown(from + 1, from + here.length, found.length)}.`} says="polite" className="mt-2 gap-2 border-t border-line pt-3"
          previous={page ? () => setPage(page - 1) : undefined} next={from + PAGE < found.length ? () => setPage(page + 1) : undefined} />
      )}
      {look.more > 0 && <Note tone="warn">{counted(look.more, "more change does", "more changes do")} not fit here, and would be brought in too. To see every change, bring in a smaller file.</Note>}
      {look.missing_total > 0 && (
        <Note>
          <h3 className="font-semibold">Left out, {count(look.missing_total)}</h3>
          <ul>{look.missing.slice(0, PAGE).map((m, i) => <li key={i} className="[overflow-wrap:anywhere]">{m.row !== null && `Row ${count(m.row)}, `}<bdi>{m.name}</bdi>{m.column && <>, column <bdi>{m.column}</bdi></>}: {lower(m.why)}</li>)}</ul>
          {look.missing_total > Math.min(PAGE, look.missing.length) && <p>And {counted(look.missing_total - Math.min(PAGE, look.missing.length), "more row")}.</p>}
        </Note>
      )}
      {look.owners_left_out > 0 && <Note>Show names is off, so {counted(look.owners_left_out, "owner in the file is", "owners in the file are")} left out.</Note>}
    </>
  );
}

/** One change: what stands there now and who wrote it, and what will. */
function One({ c, now }: { c: Change; now: string | null }) {
  const who = c.replaces && [c.replaces.by, onDay(c.replaces.at, now)].filter(Boolean).join(", ");
  return (
    <div className="border-t border-line py-2.5 first:border-t-0 [overflow-wrap:anywhere]">
      <b className="font-medium"><bdi>{c.name}</bdi></b> <span className="text-muted">{c.what === "column" && c.column ? <>column <bdi>{c.column}</bdi></> : c.what}</span>
      {c.before && <div className="text-caption text-muted">Now: {c.before}{who && ` (${who})`}</div>}
      <div>{c.before && "New: "}{c.after}</div>
      {c.with.length > 0 && <div className="text-caption text-muted">Goes with {c.with.join("; ")}</div>}
    </div>
  );
}
