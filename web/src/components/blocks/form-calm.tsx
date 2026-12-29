import { CircleAlert, Lock as LockIcon } from "lucide-react";
import { useCallback, useId, useRef, useState, type FocusEvent as ReactFocusEvent, type ReactNode } from "react";
import { asSaid, CONTROL_H, Field, fits, inputClass, inSentence, ownAnswer, SearchChoice } from "@/components/blocks/form-kit";
import { Button } from "@/components/ui/button";
import { onceLeft, useOnRelease } from "@/lib/focus";
import type { FieldDef, FormPromise, FormWhen } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// The parts of a form with `look: "calm"` (contract section 4, "A calmer form"). Only such a form uses them.

/** What is wrong with an answer: the sentence under the field. `bare`: it does not name the field, so the box on top does. */
export interface Trouble { say: string; bare?: boolean }

/** One line of the box on top. Without `go` there is no field to lead to. */
export interface Fix { key: string; say: string; go?: () => void }

/** The id of the box on top, so a form that was refused can put the keyboard there. */
export const FIX_AT = "form-fix";

const NOTHING: Trouble = { say: "fill this in", bare: true };

/** What is missing in an empty required field. */
export const missingIn = (f: FieldDef): Trouble => (f.missing ? { say: f.missing } : NOTHING);

/** What is wrong with the words in a field's open Add box. */
export function ownTrouble(f: FieldDef, text: string): Trouble | undefined {
  if (!text.trim()) return missingIn(f);
  const options = (f.choices || []).map((c) => ({ value: String(c.value), label: c.label }));
  return ownAnswer(options, f.pattern, text) ? undefined : { say: f.other?.wrong || f.wrong || `That cannot be used as a ${inSentence(f.label)}.` };
}

const listed = (f: FieldDef, v: unknown) => (f.choices || []).some((c) => String(c.value) === String(v));

/** Whether the plain box for an own answer stands under the list (`other.inline`): its entry is picked, with or without words yet. */
export const ownOpen = (f: FieldDef, v: unknown) => !!f.allow_other && !!f.other?.inline && v !== undefined && v !== null && v !== "" && !listed(f, v);

/** What is said when typed words break the field's `pattern`, asked only where the tool sent the sentence for it. A choice from the list never does. */
export function misfit(f: FieldDef, v: unknown): string | undefined {
  const said = (ownOpen(f, v) && f.other?.wrong) || f.wrong;
  if (!said || !f.pattern || (typeof v !== "string" && typeof v !== "number") || listed(f, v)) return undefined;
  return fits(f.pattern, String(v).trim()) ? undefined : said;
}

/** What is said under a pull-down: about the picked choice, or the own answer, then the field's help. */
export function pickedHelp(f: FieldDef, v: unknown): string | undefined {
  const line = ownOpen(f, v) ? f.other?.help : (f.choices || []).find((c) => String(c.value) === String(v))?.line;
  return [line, f.help].filter(Boolean).join(" ") || undefined;
}

/** The same sentence in the box on top, where no label stands beside it. */
export const onTop = (t: Trouble, label: string) => asSaid(t.bare ? `${label}: ${t.say.charAt(0).toLowerCase()}${t.say.slice(1)}` : t.say);

/** Everything to put right, at the top of the form: each line leads to its field. It gets the keyboard, so it is read out. */
export function FixBox({ fixes }: { fixes: Fix[] }) {
  if (!fixes.length) return null;
  return (
    <div id={FIX_AT} role="group" aria-labelledby={`${FIX_AT}-title`} aria-describedby={`${FIX_AT}-list`} tabIndex={-1}
      className="rounded-tile border-2 border-crit px-4 py-3 outline-none focus-visible:ring-2 focus-visible:ring-accent" data-testid="form-fix">
      <p id={`${FIX_AT}-title`} className="flex items-center gap-1.5 font-medium">
        <CircleAlert className="size-4 shrink-0 text-crit" aria-hidden />{fixes.length === 1 ? "One answer to fix" : `${fixes.length} answers to fix`}
      </p>
      <ul id={`${FIX_AT}-list`} className="mt-1 list-disc ps-5">
        {fixes.map((x) => (
          <li key={x.key} className="[overflow-wrap:anywhere]">
            {x.go ? <button type="button" onClick={x.go} className="touch-44 min-h-6 text-start text-[13px] font-medium text-accent hover:underline">{x.say}</button>
              : <span className="text-[13px]">{x.say}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The onBlur of a field's whole part, buttons and rows included, for what changes the page once the part is left. */
export function useLeaving() {
  const onRelease = useOnRelease();
  return useCallback((run: () => void) => (e: ReactFocusEvent<HTMLElement>) => {
    const part = e.currentTarget;
    onceLeft(() => { if (!part.contains(document.activeElement)) onRelease(run); })(e);
  }, [onRelease]);
}

type Values = Record<string, unknown>;

/** Whether another field has one of the answers this depends on. An empty answer counts as "". */
export const holds = (w: FormWhen, values: Values) => w.values.some((v) => String(v) === String(values[w.field] ?? ""));

/** The lines of "Already set for you" that another answer turns off now, with the words they show. */
export function rowsOff(fields: FieldDef[], values: Values): Map<string, string> {
  return new Map(fields.flatMap((f) => (f.row?.off && holds(f.row.off, values) ? [[f.row.key, f.row.off.line] as const] : [])));
}

/** The fields that are not asked now: their `only_when` does not hold (or is a field's that is not asked either), or their row is off. */
export function awayNow(fields: FieldDef[], values: Values): Set<string> {
  const off = rowsOff(fields, values), byKey = new Map(fields.map((f) => [f.key, f]));
  const away = (f: FieldDef | undefined, past: string[]): boolean => !!f && !past.includes(f.key) && ((!!f.row && off.has(f.row.key))
    || (!!f.only_when && (!holds(f.only_when, values) || away(byKey.get(f.only_when.field), [...past, f.key]))));
  return new Set(fields.filter((f) => away(f, [])).map((f) => f.key));
}

const LINK = "touch-44 min-h-6 rounded-[4px] text-[13px] font-medium text-accent hover:underline";

/** A required tag that starts empty, asked on top. */
export interface AskedTag { key: string; id: string; label: string; value: string; choices?: { value: string; label: string }[]; error?: string;
  /** A tag from the one list (blocks/tag-part.tsx): a pull-down with a search, and the line about the tag. `wrong`: its value can't be used. */
  tag?: { anyValue: boolean; none: (words: string) => ReactNode; help?: string; wrong: boolean } }

/** The answers nobody can guess, first of all. Once they are there the box turns quiet and stays, so nothing jumps. */
export function AskFirst({ asks, hint, set, leave }: { asks: AskedTag[]; hint?: string; set: (a: AskedTag, value: string) => void; leave: (a: AskedTag) => (e: ReactFocusEvent<HTMLElement>) => void }) {
  const title = useId();
  const left = asks.filter((a) => !a.value.trim() || a.tag?.wrong).length;
  return (
    <section aria-labelledby={title} data-testid="ask-first" data-missing={left || undefined}
      className={cn("flex flex-col gap-3 rounded-tile border px-4 py-3", left ? "border-warn/40 bg-warn-soft [&_.text-crit]:text-fg" : "border-line")}>
      <p id={title} className={cn("font-medium", !left && "text-muted")}>
        {left ? (left === 1 ? "One answer is missing" : `${left} answers are missing`) : asks.length === 1 ? "Your answer" : "Your answers"}
      </p>
      {asks.map((a) => {
        const said = { id: a.id, "aria-invalid": !!a.error || undefined, "aria-describedby": a.error ? `${a.id}-err` : hint ? `${title}-hint` : undefined, className: inputClass(!!a.error), value: a.value };
        return (
          <div key={a.key} onBlur={leave(a)}>
            <Field label={a.label} mark="Required" id={a.id} error={a.error} help={a.tag?.help}>
              {a.tag ? (
                <SearchChoice id={a.id} label={a.label} options={a.choices || []} value={a.value} onPick={(v) => { if (v !== a.value) set(a, v); }} allowOther={a.tag.anyValue} keepWords none={a.tag.none}
                  placeholder={a.tag.anyValue ? "Type or pick one" : "Pick one"} bad={!!a.error} describedBy={a.error ? `${a.id}-err` : a.tag.help ? `${a.id}-help` : undefined} />
              ) : a.choices?.length ? (
                <select {...said} onChange={(e) => set(a, e.target.value)}>
                  <option value="">Choose…</option>
                  {a.choices.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              ) : <input {...said} type="text" autoComplete="off" onChange={(e) => set(a, e.target.value)} />}
            </Field>
          </div>
        );
      })}
      {hint && <p id={`${title}-hint`} className={cn("text-caption leading-snug", left ? "text-fg" : "text-muted")}>{hint}</p>}
    </section>
  );
}

/** What every one of them gets, in a quiet line; its link opens the points. */
export function PromiseLine({ promise, values }: { promise: FormPromise; values: Values }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const now = promise.when?.values[String(values[promise.when.field] ?? "")];
  const points = now?.points || promise.points || [];
  return (
    <div className="text-[13px] text-muted">
      <p className="flex flex-wrap items-center gap-x-2">
        <span>{now?.line || promise.line}</span>
        {points.length > 0 && <button type="button" className={LINK} aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)}>{open ? "Hide" : promise.more || "What does that mean?"}</button>}
      </p>
      {open && <ul id={id} className="mt-1.5 list-disc ps-5">{points.map((p, n) => <li key={n}>{p}</li>)}</ul>}
    </div>
  );
}

/** The name on a calm form: no tile and no chips, its box behind Edit. */
export function CalmName({ label, open, toggle, name, ending, empty, own, children }: { /** The person's own name stands in place of the suggestion: what is said of it, and the way back. */ own?: { line?: string; back: () => void }; label: string; /** What AWS or the tool adds to the name; not part of the answer. */ ending?: string; open: boolean; toggle: () => void; name: ReactNode; empty: boolean; /** The box, while it is open. */ children: ReactNode }) {
  const what = `the ${inSentence(label)}`;
  const edit = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid="name-preview">
      <span className="text-caption font-medium text-fg">{label}</span>
      <div className="flex flex-wrap items-baseline gap-x-3">
        <span className={cn("min-w-0 break-all font-mono text-[19px] leading-snug", empty ? "text-muted" : "text-fg")} aria-live="polite">{name}{ending && <span className="text-muted" data-testid="name-ending">{ending}</span>}</span>
        <button ref={edit} type="button" className={LINK} aria-expanded={open} aria-label={open ? `Done with ${what}` : `Edit ${what}`} onClick={toggle}>{open ? "Done" : "Edit"}</button>
      </div>
      {children}
      {own && <p className="flex flex-wrap items-center gap-x-2 text-[13px] text-muted" data-testid="own-name">{own.line && <span>{own.line}</span>}
        {/* The button goes with the press, so the keyboard moves to Edit. */}
        <button type="button" className={LINK} onClick={() => { own.back(); edit.current?.focus(); }}>Use the suggested name</button></p>}
    </div>
  );
}

/** One line of "Already set for you": what it is, its answers, and Change. `need`: something in it still needs an answer. */
export function SettledRow({ label, words, need, off, open, toggle, children }: {
  label: string; words: string; need?: boolean; off?: boolean; open: boolean; toggle: () => void; children: ReactNode;
}) {
  const what = inSentence(label);
  return (
    <li className="border-b border-line py-3" data-testid="settled-row">
      <div className="flex flex-wrap items-baseline gap-x-3.5 gap-y-1">
        <span className="min-w-[120px] text-[13px] font-medium">{label}</span>
        <span className="order-3 min-w-0 basis-full text-[13px] text-muted [overflow-wrap:anywhere] sm:order-none sm:flex-1 sm:basis-0">
          {need ? <span className="rounded-md bg-warn-soft px-2 py-0.5 text-warn">{words}</span> : words}
        </span>
        {!off && <button type="button" className={cn(LINK, "ms-auto")} aria-expanded={open} aria-label={`${open ? "Done with" : "Change"} ${what}`} onClick={toggle}>{open ? "Done" : "Change"}</button>}
      </div>
      {open && !off && <div className="mt-3 flex flex-col gap-4">{children}</div>}
    </li>
  );
}

/** A locked group inside its row (contract section 4, "Locked groups"): the tool's sentence, the tick box and the button that opens it. */
export function RowLock({ lock, unlock }: { lock: { line: string; warning?: string; confirm: string; button: string }; unlock: () => void }) {
  const [ticked, setTicked] = useState(false);
  return (
    <div className="flex flex-col items-start gap-2" data-testid="group-lock" data-locked>
      <p className="flex items-start gap-1.5 text-caption leading-snug text-muted"><LockIcon className="mt-px size-3.5 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{lock.line}</span></p>
      {lock.warning && <p className="text-caption leading-snug text-warn [overflow-wrap:anywhere]">{lock.warning}</p>}
      <label className={cn("flex items-start gap-2.5", CONTROL_H)}>
        <input type="checkbox" checked={ticked} onChange={(e) => setTicked(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-accent-solid" />
        <span className="min-w-0 [overflow-wrap:anywhere]">{lock.confirm}</span>
      </label>
      <Button type="button" disabled={!ticked} onClick={unlock}>{lock.button}</Button>
    </div>
  );
}
