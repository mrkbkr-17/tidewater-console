import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { failedTone } from "@/components/blocks/costs-cards";
import { box, Card as Writes, Small, Trouble, useChange, useSave, useSaving, Wrong } from "@/components/blocks/catalog-cards";
import { Chip, PagesFoot } from "@/components/blocks/catalog-parts";
import { Blank } from "@/components/blocks/costs-view";
import { Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { AmberBox } from "@/components/ui/amber-box";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { SearchField } from "@/components/ui/search-field";
import { ApiError } from "@/lib/api";
import { onDay, type Thing } from "@/lib/catalog";
import { questionsSource, readQuestions, type Question } from "@/lib/catalog-questions";
import { counted } from "@/lib/format";
import { ownSentence } from "@/lib/own-words";
import { UNREADABLE } from "@/lib/page-shape";
import { useTyped } from "@/lib/typed-search";
import { useScreen } from "@/lib/use-screen";
import { isObj } from "@/lib/shape";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// The tab Questions on one thing's page. Everyone who can open Catalog may ask and answer, so its buttons do
// not go by may_change or may_edit; the tool checks who may take back what, and says where an admin may delete. Every question and answer is text from outside, drawn as text.

/** How many questions wait, beside a name in the list. */
export const Waits = ({ n }: { n: number }) => (n > 0 ? <Chip tone="quiet">{counted(n, "question")}</Chip> : null);

/** The console adds to every failed save that it may still go through. Where the tool itself says that it is not saved, that is not so. */
const LOOK = / The change may still go through: .*$/;
const isUnsaved = (e: Error | null) => !!e && /could not be saved\./.test(e.message);
const plainer = (e: unknown): Error => {
  if (!(e instanceof Error)) return new Error("This could not be saved.");
  if (isUnsaved(e)) e.message = e.message.replace(LOOK, "");
  return e;
};

/** One change to the questions at a time: saved, said, and with the tool's own way back. */
function useAsking(plugin: string, saved?: () => void) {
  const { run: start, going, failed, clear } = useSaving(), save = useSave(plugin), { apply } = useChange(plugin), toast = useToast(), qc = useQueryClient();
  // After a 409 the page behind shows what is there now.
  const run = (change: () => Promise<unknown>) => start(async () => {
    const done = await change().catch((e) => { throw plainer(e); }) as { message?: string; undo_with?: unknown }, back = done.undo_with;
    saved?.();
    toast(ownSentence(done.message) || "Saved.", "ok", isObj(back) ? { undo: () => save(back) } : undefined);
  }, () => qc.invalidateQueries({ queryKey: ["plugins", plugin] }));
  /** send: planned and saved in one press; yes: a plan that was read first. */
  const send = (body: Record<string, unknown>) => run(() => save(body)), yes = (plan: object) => run(() => apply(plan));
  return { send, yes, going, failed, clear };
}

/** The questions people asked about a table and their answers, with a search and pages. */
export function QuestionsTab({ plugin, thing }: { plugin: string; thing: Thing }) {
  const [typed, setTyped, q] = useTyped(""), [at, setAt] = useState({ q: "", page: 1 }), number = at.q === q ? at.page : 1;
  // Another search, or none again, starts at its first page.
  useEffect(() => setAt({ q, page: 1 }), [q]);
  const page = useScreen(plugin, questionsSource(thing.id, q, number), { keep: true }), all = page.data && readQuestions(page.data.answer), data = all?.data;
  const [pop, setPop] = useState<"ask" | Question | null>(null), [cut, setCut] = useState<Cut | null>(null), close = () => setPop(null), back = useAsking(plugin);
  const by = (name: string | null, when: string | null, more = "") => `${name ?? "Somebody"}${more}${onDay(when, all!.now) ? `, ${onDay(when, all!.now)}` : ""}`;
  /** Small, beside who wrote it: on the question, and on the answer alone. */
  const del = (x: Question, what: Cut["what"], text: string) => <Button size="sm" aria-label={`Delete the ${what}: ${text}`} onClick={() => { back.clear(); setCut({ x, what, text }); }}>Delete</Button>;
  const ask = <Button variant="primary" onClick={() => setPop("ask")}>Ask a question</Button>;
  const go = (to: number) => { setAt({ q, page: to }); window.scrollTo?.({ top: 0, behavior: "instant" }); };
  return (
    <div className="flex flex-col gap-4" data-testid="catalog-questions">
      {page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {all === null && <Problem error={new Error(UNREADABLE)} />}
      {!page.data && !page.error && <Waiting what="the questions" tool="Catalog" />}
      {back.failed && <Problem error={back.failed} tone={failedTone(back.failed)} />}
      {data?.box && <AmberBox title={data.box.title} testId="catalog-long-wait">{data.box.text}</AmberBox>}
      {/* A few questions need no search; it stays while something is typed in it. */}
      {data && (data.pages > 1 || typed || q) && (
        <SearchField value={typed} onChange={setTyped} placeholder="Search questions and answers" label="Search the questions" />
      )}
      {data && !data.rows.length && (
        <Blank title={data.empty?.title ?? (data.total ? "Nothing found" : "No questions yet")} buttons={data.total ? <Button onClick={() => setTyped("")}>Clear the search</Button> : ask}>
          {data.empty && <p>{data.empty.text}</p>}
        </Blank>
      )}
      {data && data.rows.length > 0 && (
        <>
          <Card className="py-1 sm:py-1">
            <ul aria-label="Questions">
              {data.rows.map((x) => (
                <li key={x.number} className="border-t border-line py-3.5 first:border-t-0 [overflow-wrap:anywhere]">
                  <p className="max-w-[70ch] text-[15px] leading-normal">{x.text}</p>
                  <div className={line}><p className="text-caption text-muted">{by(x.by, x.at)}{!x.answer && <> · <span className="inline-flex whitespace-nowrap rounded-md bg-warn-soft px-[7px] py-0.5 text-[11.5px] font-medium text-warn">No answer yet</span></>}</p>{x.may_delete && del(x, "question", x.text)}</div>
                  {x.answer ? (
                    <div className="mt-2.5 border-s-[3px] border-line ps-3.5">
                      <p className="max-w-[70ch] leading-normal">{x.answer.text}</p>
                      <div className={line}><p className="text-caption text-muted">{by(x.answer.by, x.answer.at, x.answer.owner ? ", the owner" : "")}</p>{x.answer.may_delete && del(x, "answer", x.answer.text)}</div>
                    </div>
                  ) : (
                    <div className="mt-2.5 flex flex-wrap gap-2">
                      <Button aria-label={`Answer: ${x.text}`} onClick={() => { back.clear(); setPop(x); }}>Answer</Button>
                      {x.may_take_back && <Button aria-label={`Take it back: ${x.text}`} disabled={back.going} onClick={() => back.send({ action: "take-back", number: x.number, version: x.version })}>Take it back</Button>}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </Card>
          {data.pages > 1 && <PagesFoot data={data} go={go} />}
          <div>{ask}</div>
        </>
      )}
      {/* The newest question stands first, so whoever asked sees their own. */}
      {pop === "ask" && <AskCard plugin={plugin} thing={thing} close={close} saved={() => { setTyped(""); setAt({ q: "", page: 1 }); close(); }} />}
      {pop && pop !== "ask" && <AnswerCard plugin={plugin} was={pop} now={data?.rows.find((x) => x.number === pop.number) ?? pop} close={close} />}
      {cut && <DeleteCard plugin={plugin} cut={cut} close={() => setCut(null)} />}
    </div>
  );
}

const line = "mt-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5";
/** What an admin is about to delete: a question with its answer, or the answer alone; text: its words, as they were read. */
interface Cut { x: Question; what: "question" | "answer"; text: string }
/** The yes before it: the tool says what goes, and only that plan is sent. After a no from the tool it has to be opened anew, on what is there now. */
function DeleteCard({ plugin, cut: { x, what, text }, close }: { plugin: string; cut: Cut; close: () => void }) {
  const { ask } = useChange(plugin), qc = useQueryClient(), { yes, going, failed } = useAsking(plugin, close);
  const [ready, setReady] = useState<{ plan: object; line: string } | null>(null), [no, setNo] = useState<Error | null>(null), wrong = no ?? failed;
  useEffect(() => {
    let here = true;
    ask({ action: `delete-${what}`, number: x.number, version: x.version }).then(({ plan, line: says }) => {
      if (!here) return;
      if (typeof says === "string" && says.trim()) setReady({ plan, line: says.trim() });
      else setNo(new Error("The tool did not say what would be deleted, so nothing was deleted."));
    }).catch((e) => {
      if (here) setNo(e instanceof Error ? e : new Error("This could not be deleted."));
      if (e instanceof ApiError && e.status < 500) void qc.invalidateQueries({ queryKey: ["plugins", plugin] });
    });
    return () => { here = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- asked once, about what was pressed
  return (
    <Writes title={`Delete this ${what}?`} close={close} go={{ words: "Delete", danger: true, press: () => ready && yes(ready.plan) }} going={going} off={!ready || !!wrong}>
      <Trouble failed={wrong} own={[]} />
      <p className="mb-3.5 [overflow-wrap:anywhere]">“{text}”</p>
      {ready ? <p className="[overflow-wrap:anywhere]" data-testid="catalog-delete">{ready.line}</p> : !wrong && <Waiting what="what will be deleted" tool="Catalog" />}
    </Writes>
  );
}

/** What both cards are: a few lines to write, what stands in the way, and who will see it. */
function WriteCard({ title, words, label, need, small, before, there, off, asking: { going, failed, clear }, send, close }: {
  title: string; words: string; label: string; need: string; small: string; before?: ReactNode; there?: string; off?: boolean; asking: ReturnType<typeof useAsking>; send: (text: string) => void; close: () => void;
}) {
  const [text, setText] = useState(""), [empty, setEmpty] = useState(false);
  const wrong = empty ? need : failed instanceof ApiError ? failed.fields.text : undefined;
  const go = () => {
    setEmpty(!text.trim());
    if (!text.trim()) { clear(); return document.getElementById("catalog-question")?.focus(); }
    send(text.trim());
  };
  return (
    <Writes title={title} close={close} go={{ words, press: go }} going={going} off={off}>
      {isUnsaved(failed) ? <div className="mb-3.5"><Problem error={failed} tone="warn" /></div> : <Trouble failed={failed} own={["text"]} now={there} />}
      {before}
      <label htmlFor="catalog-question" className="mb-1.5 block font-medium">{label}</label>
      <textarea id="catalog-question" value={text} maxLength={500} onChange={(e) => { setText(e.target.value); setEmpty(false); }}
        aria-invalid={!!wrong || undefined} aria-describedby={wrong ? "catalog-question-wrong" : undefined} className={cn(box, "min-h-[110px] resize-y", wrong ? "border-crit" : "border-line")} />
      <Wrong id="catalog-question-wrong">{wrong}</Wrong>
      <Small>{small}</Small>
    </Writes>
  );
}

/** Asks a new question. It says first that everyone in Catalog can read it. */
function AskCard({ plugin, thing, close, saved }: { plugin: string; thing: Thing; close: () => void; saved: () => void }) {
  const asking = useAsking(plugin, saved);
  return <WriteCard title={`Ask about ${thing.name}`} words="Ask" label="What do you want to know?" need="Type your question first." asking={asking} close={close} send={(text) => asking.send({ action: "ask", id: thing.id, text })}
    small="Everyone who can open Catalog sees the question, with your name and the date. No one gets a message. Leave out passwords and private data." />;
}

/** was: the question as it was opened; now: as the page has it since. Once somebody else answered, theirs stays and shows here. */
function AnswerCard({ plugin, was, now, close }: { plugin: string; was: Question; now: Question; close: () => void }) {
  const asking = useAsking(plugin, close), other = asking.failed ? now.answer?.text : undefined;
  return <WriteCard title="Answer a question" words="Save the answer" label="Your answer" need="Type your answer first." asking={asking} close={close} there={other} off={!!other}
    before={<p className="mb-3.5 [overflow-wrap:anywhere]">“{was.text}”</p>} send={(text) => asking.send({ action: "answer", number: was.number, version: now.version, text })}
    small="Everyone who can open Catalog sees it, with your name and the date." />;
}
