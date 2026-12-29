import { Said } from "@/components/ui/said";
import { StatusPill } from "@/components/ui/status-pill";
import { TONE, type RowDay } from "@/lib/plugins";

// A list by day (contract section 4, "A list by day"): a heading over the first row of each day, and the one row the person
// came from. The words are the tool's; the console only puts them there.

/** The row the person came from: a script and the keyboard can go to it. */
export const FROM_ROW = { "data-from": "", tabIndex: -1 } as const;

/** The heading over a day's rows, with a mark when the day needs one. */
export function DayHead({ day }: { day: RowDay }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line bg-panel-2/60 px-[18px] py-2 text-caption" data-testid="day-head">
      <b className="font-semibold text-fg"><Said text={day.label} /></b>
      {day.line && <span className="text-muted"><Said text={day.line} /></span>}
      {day.flag && <StatusPill tone={TONE[day.flag.tone]}>{day.flag.label}</StatusPill>}
    </li>
  );
}

/** Brings the row the person came from into sight, and the keyboard with it; false when it is not on the page. */
export function goToFrom(): boolean {
  const row = document.querySelector<HTMLElement>("[data-from]");
  row?.scrollIntoView?.({ block: "center" });
  row?.focus({ preventScroll: true });
  return !!row;
}
