import type { ReactNode } from "react";
import { Said } from "@/components/ui/said";
import { OPERATE_PLACE } from "@/lib/menu-places";
import { cn } from "@/lib/utils";

// What a page or a card says when it has nothing to show: why, in plain
// words, then what to do next. A tool's own `empty` words take the place of the console's reason; a tool that sends
// two sentences or more has said what to do too, so the console adds nothing after them.

/** For a part that fills in by itself. */
export const FILLS = "Nothing to do: it fills in by itself once the tool has something to show.";
/** For a whole page or list, where a person may have expected something. */
export const EXPECTED = `It fills in by itself. If you expected something here, look at the tool under ${OPERATE_PLACE}.`;

/** A full stop that ends no sentence: "St. Ives", "approx. ten", "the U.S. rooms". */
const SHORT = /(?:^|[\s("'“])(?:st|mr|mrs|ms|dr|vs|approx|incl|(?:[a-z]\.)+[a-z])\.$/i;

/** Two sentences or more: the tool's words say what to do as well. */
export function saysNext(s: string): boolean {
  const t = s.trim();
  if (/[。！？]\s*\S/.test(t)) return true;
  return [...t.matchAll(/[.!?…]["'”’)\]]*\s+(?=\S)/g)].some((m) => m[0][0] !== "." || !SHORT.test(t.slice(0, m.index! + 1)));
}

/** The words in place of data that is not there. `why` is the console's reason, used when the tool gave none; `next` is what to do. */
export function NoData({ said, why, next = FILLS, box, className }: {
  /** The tool's own words (a page's or a panel's `empty`). */
  said?: string;
  why: ReactNode; next?: ReactNode;
  /** In a dashed frame, for a whole page or list; else plain lines inside a card that has its own frame. */
  box?: boolean; className?: string;
}) {
  const own = said?.trim();
  return (
    <div data-testid="no-data" className={cn(box ? "rounded-tile border border-dashed border-line px-4 py-6 text-center" : "py-2", className)}>
      <p className={box ? "font-medium" : "text-[13.5px]"}>{own ? <Said text={own} /> : why}</p>
      {!(own && saysNext(own)) && next && <p className={`text-caption text-muted${box ? " mt-1" : ""}`}>{next}</p>}
    </div>
  );
}

/** A plan with no lines in it: what would change is not known, which is not the same as nothing. */
export const NO_PLAN = { why: "The tool did not list what it would change.", next: `If you are not sure, close this and look at the tool under ${OPERATE_PLACE} before going on.` };

/** Under a dash on a card whose tool sent no value and no words about it. */
export function NoValue({ className = "" }: { className?: string }) {
  return <span className={`text-caption text-muted ${className}`} data-testid="no-value">No value yet. It shows here once the tool has one.</span>;
}
