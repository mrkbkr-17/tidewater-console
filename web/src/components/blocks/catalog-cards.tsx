import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { save } from "@/lib/save";
import { EXPORT } from "@/components/blocks/catalog-parts";
import { option, tick, withFields, failedTone } from "@/components/blocks/costs-cards";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { ButtonRow } from "@/components/ui/button-row";
import { ApiError, postJson } from "@/lib/api";
import { count, listSource, MARKS, ofGlue, oneSource, readData, readList, readThing, type Column, type Advice, type Thing, type Written } from "@/lib/catalog";
import { usePressing } from "@/lib/once";
import { ownSentence } from "@/lib/own-words";
import { getPage } from "@/lib/page-shape";
import { pageApi } from "@/lib/plugins";
import { sendTabEvent } from "@/lib/tabs";
import { useTyped } from "@/lib/typed-search";
import { useFresh, useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// The pop-up cards of the Catalog: a description, a mark, the export and the one setting. What is
// written here stays in Tidewater: nothing changes in AWS, so a press is planned and saved at once, and can be undone.

/** Which card is open over a page of the Catalog. */
export type CatalogPop = { card: "describe"; column?: Column } | { card: "mark" } | { card: "export" } | { card: "settings" };

interface Saved { status: string; message?: string; version?: number; undo?: boolean }
const NO_PLAN = "The tool sent a plan the console cannot read; nothing was changed.";

/** The two halves of one change: what the tool would do, and the plan exactly as it came sent back to do it. A file is planned by `lookAt` (lib/catalog-missing.ts). */
export function useChange(plugin: string) {
  const qc = useQueryClient(), api = `/api/v1/plugins/${encodeURIComponent(plugin)}`;
  const ask = async (body: Record<string, unknown>): Promise<{ plan: object; line: unknown }> => {
    const planned = await postJson<{ status?: unknown; plan?: unknown; line?: unknown; message?: unknown }>(`${api}/plan`, body);
    if (planned?.status === "refused") throw new ApiError(409, ownSentence(planned.message as string) || "The tool declined this change.");
    if (!planned?.plan || typeof planned.plan !== "object" || Array.isArray(planned.plan)) throw new Error(NO_PLAN);
    return { plan: planned.plan, line: planned.line };
  };
  const apply = async (plan: object): Promise<Saved> => {
    try {
      const done = await postJson<Saved>(`${api}/apply`, { plan });
      if (done?.status !== "done") throw new Error(ownSentence(done?.message) || "The tool did not say that it saved this. Look at the page before you try again.");
      return done;
    } finally {
      sendTabEvent({ kind: "changed", plugin });
      await qc.invalidateQueries({ queryKey: ["plugins", plugin] });
    }
  };
  return { ask, apply };
}
/** Sends one change: planned, then saved at once. */
export function useSave(plugin: string) {
  const { ask, apply } = useChange(plugin);
  return async (body: Record<string, unknown>): Promise<Saved> => apply((await ask(body)).plan);
}

/** The look of a text box in the Catalog's cards. */
export const box = "w-full rounded-control border bg-panel px-3 py-2 placeholder:text-faint";
export { option, tick };
/** The border of a choice that is on, or is not. */
export const picked = (on: boolean) => (on ? "border-accent bg-accent-soft" : "border-line hover:border-accent");
/** A quiet line under a field or at the end of a card. */
export const Small = ({ children }: { children: ReactNode }) => <p className="mt-3 text-caption text-muted">{children}</p>;

/** left: a button that takes something away, apart from the two that end the card. */
export function Card({ title, close, go, going, children, off, left }: { title: string; close: () => void; go: { words: string; press: () => void; danger?: boolean }; going: boolean; off?: boolean; left?: ReactNode; children: ReactNode }) {
  return (
    <Sheet open whole onOpenChange={(o) => { if (!o) close(); }} title={title} footer={(
      <ButtonRow end phone="card">
        {left && <span className="me-auto flex max-sm:[&>*]:flex-auto">{left}</span>}
        <Button onClick={close}>Cancel</Button>
        <Button variant={go.danger ? "danger" : "primary"} disabled={going || off} aria-busy={going || undefined} onClick={go.press}>{going && <Spinner />}{go.words}</Button>
      </ButtonRow>
    )}>
      <div>{children}</div>
    </Sheet>
  );
}

/** One save of a card at a time, and what stood in the way of the last one. `newer`: somebody else saved first (the tool answers 409), so what is there
 *  now is read; what was typed stays, and the next press is about what was read. */
export function useSaving() {
  const { busy: going, problem, setProblem, press } = usePressing();
  const failed = !problem ? null : problem instanceof Error ? problem : new Error("This could not be saved.");
  const run = (work: () => Promise<unknown>, newer?: () => Promise<unknown>) => void press(async () => {
    try {
      await work();
    } catch (e) {
      setProblem(e);   // said at once, not only after the reading
      if (e instanceof ApiError && e.status === 409) await newer?.();
      throw e;
    }
  });
  return { run, going, failed, fields: (failed instanceof ApiError ? failed.fields : {}) as Record<string, string>, clear: () => setProblem(null) };
}

/** What a card that writes about one thing needs: `useSaving`, with the version the next save is about, and Undo after it. */
export function useWriting(plugin: string, thing: Thing, version: number, close: () => void) {
  const [at, setAt] = useState(version), { run, ...saving } = useSaving();
  const save = useSave(plugin), toast = useToast(), fresh = useFresh(plugin);
  const send = (body: Record<string, unknown>, undo: Record<string, unknown>, newest: (t: Thing) => number | undefined) => run(async () => {
    const done = await save({ ...body, id: thing.id, version: at });
    close();
    toast(ownSentence(done.message) || "Saved.", "ok", done.undo && typeof done.version === "number"
      ? { undo: () => save({ action: "undo", id: thing.id, version: done.version, ...undo }) } : undefined);
  }, async () => {
    const there = readThing(await fresh(oneSource(thing.id)))?.data;
    if (there) setAt(newest(there) ?? at);
  });
  return { send, ...saving };
}

/** What stands in the way, above the fields; one the tool names by a field drawn here stands at that field. */
export function Trouble({ failed, own, now }: { failed: Error | null; own: string[]; now?: ReactNode }) {
  if (!failed || (failed instanceof ApiError && Object.keys(failed.fields).some((f) => own.includes(f)))) return null;
  return (
    <div className="mb-3.5">
      <Problem error={withFields(failed, "This could not be saved.")} tone={failedTone(failed)} />
      {failed instanceof ApiError && failed.status === 409 && now && <p className="mt-2 rounded-control border border-line px-3.5 py-2.5"><span className="card-label mb-1 block">There now</span>{now}</p>}
    </div>
  );
}
/** What is wrong with a field, right under it and read out; nothing while nothing is wrong. */
export const Wrong = ({ id, children }: { id: string; children?: string }) => (children ? <span id={id} role="alert" className="mt-1.5 block text-[12.5px] text-crit">{children}</span> : null);

const FROM: Partial<Record<NonNullable<Written["from"]>, string>> = {
  comment: "The comment in Redshift stays as it is. Yours is shown in its place.",
  tag: "The bucket's tag stays as it is. Yours is shown in its place.",
};

/** The description of a table, a bucket or one column. `thing` is the newest read, so what somebody else saved shows here too. */
export function DescribeCard({ plugin, thing, column, close }: { plugin: string; thing: Thing; column?: Column; close: () => void }) {
  const was = column ? column.means : thing.description, find = (t: Thing) => (column ? t.columns.find((c) => c.name === column.name)?.means : t.description);
  const [words, setWords] = useState(was.text ?? "");
  const [empty, setEmpty] = useState(false);
  const { send, going, failed, fields, clear } = useWriting(plugin, thing, was.version, close);
  const what = column ? "column" : "description", more = column ? { column: column.name } : {};
  const go = () => {
    setEmpty(!words.trim());
    if (!words.trim()) { clear(); return document.getElementById("catalog-words")?.focus(); }
    send({ action: what, text: words.trim(), ...more }, { what, ...more }, (t) => find(t)?.version);
  };
  const wrong = empty ? "Write a few words first." : fields.text;
  return (
    <Card title={`Describe ${column ? column.name : thing.name}`} close={close} go={{ words: "Save", press: go }} going={going}>
      <Trouble failed={failed} own={["text"]} now={find(thing)?.text} />
      <label htmlFor="catalog-words" className="mb-1.5 block font-medium">{column ? "What does this column mean?" : "What is it, in a sentence or two?"}</label>
      <textarea id="catalog-words" value={words} maxLength={column ? 300 : 500} onChange={(e) => { setWords(e.target.value); setEmpty(false); }}
        aria-invalid={!!wrong || undefined} aria-describedby={wrong ? "catalog-words-wrong" : undefined} className={cn(box, "min-h-[110px] resize-y", wrong ? "border-crit" : "border-line")} />
      <Wrong id="catalog-words-wrong">{wrong}</Wrong>
      {!column && <p className="mt-1.5 text-[12.5px] text-muted">Say what {thing.kind === "database" ? "is in it" : `one ${thing.kind === "bucket" ? "file" : "row"} is`}, and anything a new person would get wrong.</p>}
      {was.from && FROM[was.from] && <Small>{was.from === "comment" && ofGlue(thing.id) ? `The ${column ? "comment" : "description"} in Glue stays as it is. Yours is shown in its place.` : FROM[was.from]}</Small>}
      <Small>Everyone who can open the console sees this, with your name and the date. It is saved in Tidewater. Nothing changes in AWS.</Small>
    </Card>
  );
}

const CHOICES: [Advice, string][] = [["checked", "Somebody looked, and the numbers are right."], ["good", "A good place to start."], ["care", "It works, but there is something to know first."], ["bad", "It is old or wrong. People see a red message."]];

/** checks: this Catalog knows the mark Checked, which takes the place of Recommended: that one stays where it is and is given to
 *  no other. An older Catalog would refuse Checked. */
export function MarkCard({ plugin, thing, checks, close }: { plugin: string; thing: Thing; checks: boolean; close: () => void }) {
  const was = thing.mark;
  const [mark, setMark] = useState<Advice | null>(was.mark ?? (checks ? "checked" : "good"));
  const [why, setWhy] = useState(was.why ?? "");
  const [instead, setInstead] = useState(was.instead);
  const [empty, setEmpty] = useState(false);
  const { send, going, failed, fields, clear } = useWriting(plugin, thing, was.version, close);
  const names = mark === "bad" && thing.kind !== "bucket" && thing.kind !== "database";
  const go = () => {
    const none = !!mark && !why.trim();
    setEmpty(none);
    if (none) { clear(); return document.getElementById("catalog-why")?.focus(); }
    send(mark ? { action: "mark", mark, why: why.trim(), ...(names && instead ? { instead: instead.id } : {}) } : { action: "mark", mark: null }, { what: "mark" }, (t) => t.mark.version);
  };
  // Another mark needs a reason of its own: the old one is emptied, and is there again with the old mark. What was typed since stays.
  const choose = (value: Advice | null) => {
    if (value !== was.mark && why === (was.why ?? "")) setWhy("");
    else if (value === was.mark && !why.trim()) setWhy(was.why ?? "");
    setMark(value);
    setEmpty(false);
  };
  const wrong = empty ? "Write a short reason, so people know why." : fields.why;
  const choice = (value: Advice | null, title: string, text: string) => (
    <label key={title} className={cn(option, picked(mark === value))}>
      <input type="radio" name="catalog-mark" className={tick} checked={mark === value} onChange={() => choose(value)} />
      <span><span className="font-medium">{title}</span><span className="block text-[12.5px] text-muted">{text}</span></span>
    </label>
  );
  return (
    <Card title={`A mark for ${thing.name}`} close={close} go={{ words: mark ? "Save the mark" : "Take the mark away", press: go }} going={going}>
      <Trouble failed={failed} own={["why", "instead"]} now={was.mark && `${MARKS[was.mark]}. ${was.why ?? ""}`} />
      <div role="radiogroup" aria-label="Which mark" className="flex flex-col gap-2">
        {CHOICES.filter(([value]) => (value === "checked" ? checks : value !== "good" || !checks || was.mark === "good"))
          .map(([value, text]) => choice(value, MARKS[value], value === "good" && checks ? `${text} Can stay on this ${thing.kind}, but is not given to others any more.` : text))}
        {was.mark && choice(null, "No mark", "Take the mark away.")}
      </div>
      {mark && (
        <div className="mt-3.5">
          <label htmlFor="catalog-why" className="mb-1.5 block font-medium">Why?</label>
          <input id="catalog-why" value={why} maxLength={160} placeholder="One short reason" autoComplete="off" onChange={(e) => { setWhy(e.target.value); setEmpty(false); }}
            aria-invalid={!!wrong || undefined} aria-describedby={wrong ? "catalog-why-wrong" : undefined} className={cn(box, wrong ? "border-crit" : "border-line")} />
          <Wrong id="catalog-why-wrong">{wrong}</Wrong>
        </div>
      )}
      {names && <Instead plugin={plugin} not={thing.id} value={instead} set={setInstead} wrong={fields.instead} />}
      <Small>A mark is advice. It does not stop anyone from using the {thing.kind}. People see your name, your reason and the date.</Small>
    </Card>
  );
}

/** At most this many tables to pick from; more words find the others. */
const PICKS = 5;
/** The table to use instead, looked for as the person types: a catalog can hold thousands. */
function Instead({ plugin, not, value, set, wrong }: { plugin: string; not: string; value: Thing["mark"]["instead"]; set: (v: Thing["mark"]["instead"]) => void; wrong?: string }) {
  const [words, setWords, q] = useTyped("");
  const found = useScreen(plugin, listSource({ q, show: "table", owner: "", sort: "use", page: 1 }), { keep: true });
  const rows = (found.data && readList(found.data.answer)?.data.rows) || [];
  const others = rows.filter((r) => r.id !== not && r.id !== value?.id && r.mark !== "bad" && r.kind !== "database").slice(0, PICKS);
  const choice = (v: Thing["mark"]["instead"], place?: string) => (
    <label key={v?.id ?? ""} className="flex cursor-pointer items-start gap-2.5 border-t border-line px-3 py-2 first:border-t-0">
      <input type="radio" name="catalog-instead" className={tick} checked={(value?.id ?? null) === (v?.id ?? null)} onChange={() => set(v)} />
      <span className="min-w-0 [overflow-wrap:anywhere]"><bdi>{v ? v.name : "Nothing to suggest"}</bdi>{place && <span className="block text-caption text-muted"><bdi>{place}</bdi></span>}</span>
    </label>
  );
  return (
    <fieldset className="mt-3.5 min-w-0">
      <legend className="mb-1.5 font-medium">What should people use instead?</legend>
      <input type="search" value={words} maxLength={200} onChange={(e) => setWords(e.target.value)} placeholder="Search for a table" aria-label="Search for a table" className={cn(box, "border-line")} />
      <div className="mt-2 rounded-control border border-line">
        {choice(null)}
        {value && choice(value)}
        {others.map((r) => choice({ id: r.id, name: r.name }, r.place))}
        {q && found.data && !found.isPlaceholderData && !others.length && !rows.some((r) => r.id === value?.id) && <p className="border-t border-line px-3 py-2 text-muted">No table fits this search.</p>}
      </div>
      {found.error && <div className="mt-2"><ReadProblem error={found.error} again={found.refetch} asking={found.isFetching} /></div>}
      <Wrong id="catalog-instead-wrong">{wrong}</Wrong>
    </fieldset>
  );
}

/** Parts of the export read at most: far more than the largest catalog has. */
const PARTS_MAX = 5_000;

/** The whole file, part by part, as the contract writes it. Not lib/list-file.ts, readParts: that puts lines of text together, asked by where the last
 *  part ended; here each part is data and names the address of the next. */
async function wholeFile(plugin: string, first: unknown): Promise<{ made_at: unknown; format: unknown; entries: unknown[] }> {
  const entries: unknown[] = [], seen = new Set<string>();
  let next = first, made_at: unknown = null, format: unknown = null;
  while (next) {
    const url = pageApi(plugin, String(next));
    if (!url || seen.has(url) || seen.size >= PARTS_MAX) throw new Error("The tool sent a file the console cannot read.");
    seen.add(url);
    const answer = (await getPage(url)).answer, part = readData(answer);
    if (!Array.isArray(part.entries)) throw new Error("The tool sent a file the console cannot read.");
    if (seen.size === 1) { made_at = answer?.now; format = part.format; }
    for (const one of part.entries) entries.push(one);
    next = part.next;
  }
  return { format, made_at, entries };
}

/** Downloads the whole catalog as one file. The tool sends it in parts, which are joined here. */
export function ExportCard({ plugin, close }: { plugin: string; close: () => void }) {
  const page = useScreen(plugin, EXPORT);
  const { run, going, failed } = useSaving(), toast = useToast();
  const { entries, file } = readData(page.data?.answer), n = typeof entries === "number" ? entries : null, words = `${n === null ? "" : `${count(n)} `}${n === 1 ? "entry" : "entries"}`;
  const go = () => run(async () => {
    const doc = await wholeFile(plugin, file);
    save.text(JSON.stringify(doc, null, 1), `tidewater-catalog-${/^\d{4}-\d{2}-\d{2}/.exec(String(doc.made_at))?.[0] ?? "export"}.json`);
    close();
    toast("Your browser saves the file now.", "ok");
  });
  const half = (label: string, text: string) => <div><p className="card-label">{label}</p><p className="mt-1.5">{text}</p></div>;
  return (
    <Card title="Export the catalog" close={close} go={{ words: `Export ${words}`, press: go }} going={going} off={!file}>
      {failed && <div className="mb-3.5"><Problem error={failed} /></div>}
      {page.error && <div className="mb-3.5"><ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /></div>}
      <p>You get one file with everything in this catalog, in an open format (JSON) that other catalogs can read.</p>
      <div className="mt-3.5 grid gap-4 sm:grid-cols-2">
        {half("In the file", "Names, columns, descriptions, marks, owners and how many queries read each table.")}
        {half("Not in the file", "Your data, the text of anyone's queries, and the names of the people who ran them.")}
      </div>
    </Card>
  );
}

/** The Catalog's own setting: whether people's names are kept. Switching it off deletes them, so the card says that before the save. */
export function SettingsCard({ plugin, close }: { plugin: string; close: () => void }) {
  const page = useScreen(plugin, "/v1/pages/settings");
  const data = readData(page.data?.answer), values = data.values as { names?: unknown } | undefined, was = typeof values?.names === "boolean" ? values.names : null;
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { run, going, failed } = useSaving(), save = useSave(plugin), toast = useToast(), names = chosen ?? was;
  // What the change does, in the tool's words, before it is saved. Names off deletes them, so the tool wants to hear that this was shown.
  const told = names === null || names === was ? null : ownSentence((data.says as { on?: unknown; off?: unknown } | undefined)?.[names ? "on" : "off"]);
  const go = () => run(async () => {
    if (names === was) return close();
    const done = await save({ action: "settings", values: { names }, ...(names === false && told ? { confirm: true } : {}) });
    close();
    toast(ownSentence(done.message) || "Saved.", "ok");
  });
  return (
    <Card title="Catalog settings" close={close} go={{ words: "Save", press: go }} going={going} off={was === null}>
      {failed && <div className="mb-3.5"><Problem error={withFields(failed, "")} tone={failedTone(failed)} /></div>}
      {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {names === null ? !page.error && <Waiting what="the settings" tool="Catalog" /> : (
        <label className={cn(option, picked(names))}>
          <input type="checkbox" className={tick} checked={names} onChange={(e) => setChosen(e.target.checked)} />
          <span><span className="font-medium">Show the names of people who use a table</span>
            <span className="block text-[12.5px] text-muted">When this is off, everyone sees how many people use it, not who. Owners are still named.</span></span>
        </label>
      )}
      <div aria-live="polite">
        {told && <p className={cn("mt-3 rounded-tile px-4 py-3 [overflow-wrap:anywhere]", names ? "bg-panel-2" : "bg-warn-soft")} data-testid="catalog-names">{told}</p>}
      </div>
    </Card>
  );
}
