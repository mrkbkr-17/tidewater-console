import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface Look { group: string; box: string; on: string; off: string; hover: string; input: string; title: string; text: string; /** The title alone names the choice; the line under it describes it. */ named: boolean }
const RING = "focus-within:ring-2 focus-within:ring-accent";
const LOOK: Record<"card" | "tile" | "row" | "plain", Look> = {
  /** The setup's large cards. */
  card: { group: "flex flex-col gap-2.5", box: `gap-3 rounded-area px-[15px] py-[13px] ${RING}`, on: "border-accent bg-accent-soft", off: "border-line bg-panel", hover: "hover:border-accent/50",
    input: "mt-0.5 size-[18px] outline-none", title: "block break-words text-[15px] font-semibold", text: "block text-[14px] text-muted", named: true },
  /** AWS sign-in's. */
  tile: { group: "flex flex-col gap-2", box: `gap-2.5 rounded-tile px-3 py-2.5 ${RING}`, on: "border-accent bg-accent-soft", off: "border-line", hover: "hover:border-accent/50",
    input: "mt-0.5 size-4 outline-none", title: "block break-words font-medium", text: "block text-[12.5px] text-muted", named: true },
  /** In a card with other boxes to fill in. */
  row: { group: "grid gap-2", box: "min-h-[44px] items-start gap-2.5 rounded-control px-3 py-2.5 text-[13px]", on: "border-accent bg-accent/10", off: "border-line bg-panel", hover: "hover:border-accent/50",
    input: "mt-0.5 size-4", title: "font-medium", text: "block text-caption text-muted", named: false },
  /** The first setup's questions of a tool. */
  plain: { group: "flex flex-col gap-2", box: "items-start gap-2.5 rounded-control px-3 py-2.5 [overflow-wrap:anywhere]", on: "border-accent bg-accent/10", off: "border-line", hover: "hover:border-accent",
    input: "mt-[3px] size-4", title: "block", text: "block text-caption text-muted", named: false },
};

/** One choice. off: it is there but cannot be picked. more: under its box while it is picked, such as a tool's levels. */
export interface Choice<T extends string> { value: T; title: ReactNode; text?: ReactNode; off?: boolean; more?: ReactNode }

/**
 * A few answers as boxes, each with a line under it: one to pick, or (`kind` checkbox) several to tick.
 * `wrong`: nothing sound was picked; true, or the id of the sentence that says so. `id`: for a page that puts the keyboard on what is wrong.
 * Not for boxes with a field inside (blocks/pick-cards.tsx) nor for levels side by side (setup/look.tsx, LevelCards): those are drawn another way.
 */
export function ChoiceBoxes<T extends string>({ name, label, kind = "radio", look = "card", picked, onPick, options, busy, wrong, id, describedBy }: {
  name: string; label: string; kind?: "radio" | "checkbox"; look?: keyof typeof LOOK; picked: readonly T[]; onPick: (v: T) => void; options: readonly Choice<T>[];
  busy?: boolean; wrong?: boolean | string; id?: string; describedBy?: string;
}) {
  const l = LOOK[look];
  return (
    <div id={id} role={kind === "radio" ? "radiogroup" : "group"} aria-label={label} tabIndex={id ? -1 : undefined} aria-invalid={!!wrong || undefined}
      aria-describedby={typeof wrong === "string" ? wrong : describedBy} className={l.group}>
      {options.map((o, n) => {   // numbered, as a value may hold spaces
        const on = picked.includes(o.value), own = `${name}-${n}`;
        return (
          <div key={o.value} className="flex flex-col gap-2.5">
            <label className={cn("flex border", l.box, !o.off && "cursor-pointer", on ? l.on : [l.off, wrong && look === "plain" && "border-crit"], !on && !o.off && !(wrong && look === "plain") && l.hover)}>
              <input type={kind} name={name} value={o.value} checked={on} disabled={busy || o.off} onChange={() => onPick(o.value)}
                aria-labelledby={l.named ? own : undefined} aria-describedby={l.named && o.text ? `${own}-more` : undefined} className={cn("shrink-0 accent-accent-solid", l.input)} />
              <span className="min-w-0"><span id={own} className={l.title}>{o.title}</span>{o.text && <span id={`${own}-more`} className={l.text}>{o.text}</span>}</span>
            </label>
            {on && o.more}
          </div>
        );
      })}
    </div>
  );
}
