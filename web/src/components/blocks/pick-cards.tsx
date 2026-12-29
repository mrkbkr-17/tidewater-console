import { useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ExternalLink } from "lucide-react";
import { Help, Wrong, CONTROL_H, inputClass } from "@/components/blocks/form-kit";
import { RegionButton } from "@/components/blocks/region-button";
import { Button } from "@/components/ui/button";
import { SubHead } from "@/components/ui/heading";
import { OutLink } from "@/components/ui/out-link";
import { Said } from "@/components/ui/said";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError } from "@/lib/api";
import { linkUrl, type FieldDef, type NoteLink, type PageNote, type PageStep, type PlanAnswer, type PluginTone } from "@/lib/plugins";
import { REGION } from "@/lib/region-place";
import { toolSetupPath, usePress, useToolView } from "@/lib/tool-page";
import { cn } from "@/lib/utils";

// The parts of a question in a pop-up card (contract section 4, "A question with cards"; first user the Redshift
// tool): picks drawn as boxes, a coloured note, what will and will not happen, and numbered steps with their state.

/** A `choice` field its tool asks to have drawn as boxes. One to search in, or with words of one's own, stays as it was. */
export const isCards = (f: FieldDef) => f.kind === "choice" && f.drawn === "cards" && !f.search && !f.allow_other && !!f.choices?.length;

/** The fields drawn inside a box, by the value of that box. Each once, in the first box that names it and can be picked. */
export function fieldsInside(fields: FieldDef[]): Map<FieldDef, Map<string, FieldDef>> {
  const taken = new Set<string>();
  const out = new Map<FieldDef, Map<string, FieldDef>>();
  for (const f of fields) {
    if (!isCards(f)) continue;
    const mine = new Map<string, FieldDef>();
    for (const c of f.choices!) {
      const inner = c.disabled ? undefined : fields.find((x) => x.key === c.with);
      if (!inner || inner === f || inner.kind === "hidden" || isCards(inner) || taken.has(inner.key)) continue;
      taken.add(inner.key);
      mine.set(String(c.value), inner);
    }
    out.set(f, mine);
  }
  return out;
}

/** A choice drawn as boxes in one frame, one of which can be picked. Apart from ChoiceBoxes (ui/choice-boxes.tsx), as a box here can hold a field of its own. `inner` draws the field that belongs inside a box, for the box's value. */
export function PickCards({ f, value, set, error, inner }: {
  f: FieldDef; value: unknown; set: (v: string) => void; error?: string; inner: (choice: string) => ReactNode;
}) {
  const id = `pf-${f.key}`;
  // Help that only says a box's own line again is for a console that draws no boxes.
  const help = f.help && !f.choices!.some((c) => c.line && (c.line === f.help || f.help!.includes(c.line))) ? f.help : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      {f.heading && <SubHead className="font-semibold [overflow-wrap:anywhere]">{f.heading}</SubHead>}
      <div id={id} role="radiogroup" aria-label={f.label} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : help ? `${id}-help` : undefined}
        className="divide-y divide-line overflow-hidden rounded-tile border border-line">
        {f.choices!.map((c, n) => {
          const v = String(c.value), on = !c.disabled && String(value ?? "") === v, inside = c.disabled ? null : inner(v);
          return (
            <div key={v} data-choice={v} className={cn("px-4 py-3", on && "bg-panel-2")}>
              <label className={cn("flex items-start gap-3", c.disabled ? "cursor-not-allowed text-muted" : "cursor-pointer")}>
                {/* In a span of its own: a label right around a switched-off input gets a grey patch (index.css), which the box is here. */}
                <span className="mt-0.5 flex shrink-0"><input type="radio" name={id} value={v} checked={on} disabled={c.disabled} onChange={() => set(v)} aria-describedby={c.line ? `${id}-${n}-line` : undefined}
                  className="size-4 accent-accent-solid" /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                    <span className="font-medium [overflow-wrap:anywhere]">{c.label}</span>
                    {c.suggested && !c.disabled && <StatusPill tone="info">Suggested</StatusPill>}
                  </span>
                  {c.line && <span id={`${id}-${n}-line`} className="mt-0.5 block text-[13px] text-muted [overflow-wrap:anywhere]"><Said text={c.line} /></span>}
                </span>
              </label>
              {inside && <div className="ms-7 mt-2">{inside}</div>}
            </div>
          );
        })}
      </div>
      {error ? <Wrong id={`${id}-err`} text={error} /> : help && <Help id={`${id}-help`} text={help} lines={2} />}
    </div>
  );
}

/** A pick inside a box: a short pull-down. Its label is for a screen reader, as the box's own line says it. */
export function InsidePick({ f, value, set, error }: { f: FieldDef; value: unknown; set: (v: string) => void; error?: string }) {
  const id = `pf-${f.key}`;
  const listed = f.choices!.some((c) => String(c.value) === String(value ?? ""));
  return (
    <div className="flex flex-col items-start gap-1">
      <select id={id} aria-label={f.label} aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : f.help ? `${id}-help` : undefined}
        className={cn(inputClass(!!error), CONTROL_H, "w-auto max-w-full")} value={String(value ?? "")} onChange={(e) => set(e.target.value)}>
        {!listed && <option value="">Pick one</option>}
        {f.choices!.map((c) => <option key={String(c.value)} value={String(c.value)} disabled={c.disabled}>{c.label}</option>)}
      </select>
      {error ? <Wrong id={`${id}-err`} text={error} /> : f.help && <Help id={`${id}-help`} text={f.help} lines={2} />}
    </div>
  );
}

const NOTE: Record<PluginTone, string> = { ok: "bg-ok-soft", attention: "bg-warn-soft", broken: "bg-crit-soft", idle: "bg-panel-2" };

/** A coloured note: a sentence in bold, a line under it, and its links. */
export function NoteBox({ note, plugin, live }: { note: PageNote; plugin?: string; /** Read out when it changes: how something goes. */ live?: boolean }) {
  return (
    <div className={cn("rounded-tile px-4 py-3 [overflow-wrap:anywhere]", NOTE[note.tone || "idle"])} data-tone={note.tone || "idle"} data-testid="page-note" role={live ? "status" : undefined}>
      {note.title && <p className="font-semibold"><Said text={note.title} /></p>}
      {note.line && <p className={cn(note.title && "mt-0.5")}><Said text={note.line} /></p>}
      {!!note.links?.length && <ul className="mt-2.5 flex flex-wrap gap-2 empty:hidden" aria-label="Links">{note.links.map((l, n) => <NoteLinkButton key={l.key || n} link={l} plugin={plugin} />)}</ul>}
    </div>
  );
}

function NoteLinkButton({ link, plugin }: { link: NoteLink; plugin?: string }) {
  if (link.go === "level") return plugin ? <LevelButton plugin={plugin} label={link.label} /> : null;
  if (link.go === REGION) return plugin ? <li className="empty:hidden"><RegionButton plugin={plugin} label={link.label} /></li> : null;
  const href = link.go === undefined ? linkUrl(link.url) : null;
  return href ? (
    <li><Button asChild><OutLink href={href}>{link.label}<ExternalLink aria-hidden /><span className="sr-only"> (opens in a new window)</span></OutLink></Button></li>
  ) : null;
}

/** To the console's own steps for changing what Tidewater may do. Only for who can run them, and only when there is another level to pick. */
function LevelButton({ plugin, label }: { plugin: string; label: string }) {
  const view = useToolView(plugin), press = usePress(plugin), go = useNavigate();
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const page = view.data?.page;
  if (!view.data?.runs || !page?.on || !(page.levels?.length > 1)) return null;
  const change = async () => {
    setBusy(true); setWrong("");
    try { await press("change"); go(toolSetupPath(plugin)); } catch (e) { setWrong(e instanceof ApiError ? e.message : "That did not work. Try again."); setBusy(false); }
  };
  return <li><Button type="button" variant="primary" disabled={busy} onClick={() => void change()}>{label}</Button>{wrong && <p role="alert" className="mt-1 text-caption text-crit">{wrong}</p>}</li>;
}

const Lines = ({ title, lines }: { title: string; lines?: string[] }) => (lines?.length ? (
  <section aria-label={title}>
    <SubHead className="card-label mb-1">{title}</SubHead>
    <ul className="flex list-disc flex-col gap-0.5 ps-5 [overflow-wrap:anywhere]">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
  </section>
) : null);

/** The second step of a question: what will happen, what will not change, and how to undo it. */
export function WillWont({ a, undo }: { a: PlanAnswer; /** The words of the button that was pressed, when the plan has none. */ undo?: string }) {
  const back = a.undo || undo;
  return (
    <>
      <Lines title="What will happen" lines={a.will} />
      <Lines title="What will not change" lines={a.wont} />
      {back && <section aria-label="To undo"><SubHead className="card-label mb-1">To undo</SubHead><p className="[overflow-wrap:anywhere]">{back}</p></section>}
    </>
  );
}

const MARK: Record<PageStep["state"], [look: string, words: string]> = {
  done: ["bg-ok-soft text-ok", "Done"], now: ["bg-accent text-on-accent", "At work"], bad: ["bg-crit-soft text-crit", "Needs a look"],
  skip: ["bg-panel-2 text-faint", "Left out"], wait: ["bg-panel-2 text-muted", "Not yet"],
};

/** Numbered steps, each with its state (a mark and words for a screen reader, never colour alone) and a few words at its right. */
export function StepList({ steps }: { steps: PageStep[] }) {
  if (!steps.length) return null;
  return (
    <ol aria-label="Steps" className="divide-y divide-line rounded-tile border border-line">
      {steps.map((s, n) => {
        const [look, words] = MARK[s.state];
        return (
          <li key={s.key || n} data-state={s.state} aria-current={s.state === "now" ? "step" : undefined} className="flex items-center gap-3 px-4 py-2.5">
            <span aria-hidden className={cn("grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold", look)}>{s.state === "done" ? "✓" : s.state === "bad" ? "!" : n + 1}</span>
            <span className={cn("min-w-0 flex-1 [overflow-wrap:anywhere]", s.state === "now" && "font-medium", (s.state === "wait" || s.state === "skip") && "text-muted")}>{s.label}<span className="sr-only">: {words}</span></span>
            {s.text && <span className="text-end text-[13px] text-muted">{s.text}</span>}
          </li>
        );
      })}
    </ol>
  );
}
