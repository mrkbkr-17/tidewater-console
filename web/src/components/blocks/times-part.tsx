import type { ReactNode } from "react";
import { FoldedFact } from "@/components/blocks/folded-fact";
import { Wrong } from "@/components/blocks/form-kit";
import { choiceWords, timesNow, type TimesForm, type TimesPlanWords, type Week } from "@/lib/times";
import type { FieldDef } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// On and off times (lib/times.ts): the form's fields and its plan.

const NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hour = (h: number) => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
const said = (week: Week) => week.map((spans, n) => `${NAMES[n]} ${spans.map(([a, b]) => `${hour(a)} to ${hour(b)}`).join(" and ") || "off"}`).join(", ");

/** The week as seven bars, midnight to midnight: filled where it is on. Said whole to a screen reader. */
export function WeekPicture({ week }: { week: Week }) {
  return (
    <div role="img" aria-label={`When it is on: ${said(week)}`} data-testid="week" className="rounded-tile bg-panel-2 px-3.5 py-3">
      {week.map((spans, n) => (
        <div key={n} className="grid h-[17px] grid-cols-[34px_1fr] items-center gap-2 text-caption text-muted">
          {NAMES[n]}
          <div className="relative h-[9px] overflow-hidden rounded bg-line">
            {spans.map(([a, b]) => <i key={a} className="absolute inset-y-0 bg-accent" style={{ insetInlineStart: `${a / 0.24}%`, width: `${(b - a) / 0.24}%` }} />)}
          </div>
        </div>
      ))}
      <div className="ms-[42px] flex justify-between font-mono text-[11px] text-muted">{["00", "06", "12", "18", "24"].map((h) => <span key={h}>{h}</span>)}</div>
    </div>
  );
}

/** One answer as a card: its title, the mark Suggested and its sentence, read from the choice's label. */
export function PickCard({ name, value, label, on, pick }: { name: string; value: string; label: string; on: boolean; pick: () => void }) {
  const w = choiceWords(label);
  return (
    <label className={cn("grid cursor-pointer grid-cols-[18px_1fr] gap-x-2.5 gap-y-0.5 rounded-tile border px-3 py-2.5 focus-within:ring-2 focus-within:ring-accent",
      on ? "border-accent bg-accent/10" : "border-line hover:border-accent/50")}>
      <input type="radio" name={name} value={value} checked={on} onChange={pick} className="mt-1 accent-accent-solid" />
      <span className="font-medium">{w.title}{w.suggested && <> <span className="ms-1 rounded-full bg-ok-soft px-2 py-px text-[11px] font-semibold text-ok">Suggested</span></>}</span>
      {w.line && <span className="col-start-2 text-[13px] text-muted">{w.line}</span>}
    </label>
  );
}

/** The form for on and off times: a card for each answer, the own times under theirs, and what comes out of it as a picture of the week. */
export function TimesFields({ form, values, set, errorOf, input, among }: {
  form: TimesForm; values: Record<string, unknown>; set: (key: string, v: unknown) => void; errorOf: (f: FieldDef) => string | undefined;
  /** A field drawn as on every form. */ input: (f: FieldDef) => ReactNode;
  /** One section of a larger form, which has its own first line. */ among?: boolean;
}) {
  const kind = String(values.times ?? "");
  const own = [form.days, form.on, form.off];
  const pick = (v: string) => {
    set("times", v);
    // A reason beside a field that goes out of sight goes with it.
    for (const f of own) if (errorOf(f)) set(f.key, values[f.key]);
  };
  const now = timesNow(form, values);
  // Each counts here, so none of them is called optional.
  const asked = (f: FieldDef) => input({ ...f, required: true });
  const wrong = errorOf(form.times);
  return (
    <div className="flex flex-col gap-3">
      {!among && <p className="text-caption text-muted">Step 1 of 2</p>}
      <div id="pf-times" role="radiogroup" aria-label={form.times.label} aria-invalid={!!wrong || undefined} aria-describedby={wrong ? "pf-times-err" : undefined} className="flex flex-col gap-2">
        {form.times.choices!.map((c) => {
          const v = String(c.value), on = v === kind;
          return (
            <div key={v} className="flex flex-col gap-2">
              <PickCard name="pf-times" value={v} label={c.label} on={on} pick={() => pick(v)} />
              {v === "own" && on && (
                <div className="flex flex-col gap-3 rounded-tile border border-line p-3" data-testid="own-times">
                  {asked(form.days)}
                  <div className="grid grid-cols-1 gap-x-4 gap-y-2.5 sm:grid-cols-2">{asked(form.on)}{asked(form.off)}</div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {wrong && <Wrong id="pf-times-err" text={wrong} />}
      {kind !== "never" && asked(form.time_zone)}
      {form.replace && kind !== "never" && (
        <label className="flex cursor-pointer items-start gap-2.5">
          <input id="pf-replace" type="checkbox" checked={!!values.replace} onChange={(e) => set("replace", e.target.checked)} aria-describedby={form.replace.help ? "pf-replace-help" : undefined}
            className="mt-0.5 size-[18px] shrink-0 accent-accent-solid" />
          <span>{form.replace.label}{form.replace.help && <span id="pf-replace-help" className="block text-[13px] text-muted">{form.replace.help}</span>}</span>
        </label>
      )}
      <div aria-live="polite">
        {now.bad ? !own.some(errorOf) && <Wrong id="times-bad" text={now.bad} />
          : now.week ? <WeekPicture week={now.week} />
          : now.byHand && <p className="rounded-tile bg-panel-2 px-3.5 py-3 text-[13px]">It stops at {now.byHand} and stays off until you press Start. How much that saves depends on when you start it.</p>}
      </div>
    </div>
  );
}

const Box = ({ title, lines }: { title: string; lines: string[] }) => (
  <section className="rounded-tile border border-line px-3.5 py-2.5" aria-label={title}>
    <h3 className="mb-1 text-[13px] font-semibold text-muted">{title}</h3>
    {lines.length > 1 ? <ul className="list-disc ps-5 [overflow-wrap:anywhere]">{lines.map((l, n) => <li key={n}>{l}</li>)}</ul> : <p className="[overflow-wrap:anywhere]">{lines[0]}</p>}
  </section>
);

/** The plan of on and off times in plain words: what will happen, what will not change and how to undo it. */
export function TimesPlan({ plan, notes, first, who, stepped = true }: { plan: TimesPlanWords; notes?: string[];
  /** Above all of it. */ first?: ReactNode; /** For several: who is in it, and who is left out. */ who?: ReactNode; /** Its form says "Step 1 of 2". */ stepped?: boolean }) {
  return (
    <div className="flex flex-col gap-2.5" data-testid="times-plan">
      {stepped && <p className="text-caption text-muted">Step 2 of 2: check it</p>}
      {first}
      <Box title="What will happen" lines={plan.will} />
      {who}
      <Box title="What will not change" lines={plan.wont} />
      {plan.undo && <Box title="To undo" lines={[plan.undo]} />}
      {!!notes?.length && <ul className="list-disc ps-5 text-caption text-muted [overflow-wrap:anywhere]" aria-label="Notes">{notes.map((n, i) => <li key={i}>{n}</li>)}</ul>}
      {plan.technical && <div className="rounded-tile border border-line"><FoldedFact f={{ label: "Technical details", value: plan.technical, fold: true }} /></div>}
    </div>
  );
}
