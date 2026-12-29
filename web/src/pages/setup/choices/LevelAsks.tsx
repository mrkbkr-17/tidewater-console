import { useEffect, useRef, useState } from "react";
import { Field, inputClass, Wrong } from "@/components/blocks/form-kit";
import { ApiError } from "@/lib/api";
import type { Answers, Ask, Level } from "@/lib/tool-page";
import { cn } from "@/lib/utils";
import { Tick } from "./Tick";
import { Y } from "./words";

// The few answers a level asks for, such as folders (docs/console-plugins.md, "A level that asks for answers"). Drawn once, from what the tool says,
// under the picked level wherever a level is picked. What is wrong with an answer is the server's or the tool's to say; it stands at the answer's field.

/** Before an answer's key among the fields of a refusal. In the choices of the setup the tool's name stands before it. */
const FIELD = "answers.", inChoices = (tool: string) => `each.${tool}.${FIELD}`;
type Problems = Record<string, string>;
const under = (start: string, fields: Problems): Problems => Object.fromEntries(Object.entries(fields).flatMap(([k, v]) => (k.startsWith(start) ? [[k.slice(start.length), v]] : [])));
const fieldsOf = (e: unknown): Problems => (e instanceof ApiError ? e.fields : {});

/** What a refusal says of a tool's answers, by key. */
export const answersWrong = (e: unknown, tool?: string) => under(tool ? inChoices(tool) : FIELD, fieldsOf(e));
/** A refusal that is about answers, so it is said at their fields. */
export const aboutAnswers = (e: unknown) => Object.keys(fieldsOf(e)).some((k) => k.startsWith(FIELD) || (k.startsWith("each.") && k.includes("." + FIELD)));

const asksOf = (levels: Level[], level?: string | null) => levels.find((l) => l.value === level)?.asks ?? [];
/** What is sent: an answer to each thing the picked level asks for, and nothing for a level that asks for nothing. */
export function answersFor(levels: Level[], level: string | null | undefined, now: Answers = {}): { answers?: Answers } {
  const asks = asksOf(levels, level);
  return asks.length ? { answers: Object.fromEntries(asks.map((a) => [a.key, a.kind === "toggle" ? now[a.key] === true : Array.isArray(now[a.key]) ? now[a.key] : []])) } : {};
}

const linesOf = (text: string) => text.split("\n").map((x) => x.trim()).filter(Boolean);

/** The fields. A sentence about a wrong answer goes away once that answer is changed. */
export function LevelAsks({ tool, asks, now = {}, set, problems = {}, busy }: { tool: string; asks: Ask[]; now?: Answers; set: (all: Answers) => void; problems?: Problems; busy?: boolean }) {
  const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(now).flatMap(([k, v]) => (Array.isArray(v) ? [[k, v.join("\n")]] : []))));   // a list as it is typed, one on each line
  const [changed, setChanged] = useState<string[]>([]);   // since the last no
  const box = useRef<HTMLDivElement>(null), said = JSON.stringify(problems);
  useEffect(() => {
    setChanged([]);
    if (said !== "{}") box.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [said]);
  const put = (key: string, v: string[] | boolean) => { setChanged((all) => (all.includes(key) ? all : [...all, key])); set({ ...now, [key]: v }); };
  return (
    <div ref={box} className="flex flex-col gap-4">
      {asks.map((a) => {
        const id = `ask-${tool}-${a.key}`, error = changed.includes(a.key) ? undefined : problems[a.key];
        return a.kind === "toggle" ? (
          <Tick key={a.key} id={id} title={a.label} text={a.line} on={now[a.key] === true} set={(on) => put(a.key, on)} busy={busy} bad={!!error}>{error && <Wrong id={`${id}-err`} text={error} calm />}</Tick>
        ) : (
          <Field key={a.key} id={id} label={a.label + (a.required ? "" : Y.asks.optional)} help={a.line} wholeHelp error={error}>
            <textarea id={id} data-paste="lines" rows={3} dir="ltr" autoComplete="off" autoCapitalize="none" spellCheck={false} disabled={busy} placeholder={a.placeholder || undefined} value={typed[a.key] ?? ""}
              onChange={(e) => { setTyped({ ...typed, [a.key]: e.target.value }); put(a.key, linesOf(e.target.value)); }} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : `${id}-help`} className={cn(inputClass(!!error), "py-2 font-mono")} />
          </Field>
        );
      })}
    </div>
  );
}

/** What was answered, a line each, where a choice is shown once more. An empty list that may be empty is left out. */
export function AnswerLines({ levels, level, answers = {} }: { levels: Level[]; level?: string | null; answers?: Answers }) {
  return <>{asksOf(levels, level).map((a) => {
    const v = answers[a.key], text = a.kind === "toggle" ? (v === true ? Y.asks.yes : Y.asks.no) : Array.isArray(v) ? v.join(", ") : "";
    return text && <span key={a.key} className="block text-[14px] text-muted [overflow-wrap:anywhere]">{a.label}: {text}</span>;
  })}</>;
}
