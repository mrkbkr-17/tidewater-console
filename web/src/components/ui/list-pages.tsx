import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * The foot of a list: which rows these are (`rowsShown` in lib/format.ts writes the usual words), and the ways to the page before and after.
 * A way that is not given is a switched-off button. `one`: there is only one page, so no buttons.
 * `size` stands outside `cn`, which takes a size of the theme such as `text-caption` for a colour and would drop the grey.
 * `says`: how a screen reader hears of new words, as a "status", as "polite" news, or not by itself. `after`: words behind the buttons, such as a sum.
 */
export function ListPages({ words, previous, next, one = false, says, after, size = "text-[12.5px]", buttons = "sm", previousLabel = "Previous", nextLabel = "Next", className, testId }: {
  words: ReactNode; previous?: () => void; next?: () => void; one?: boolean; says?: "status" | "polite"; after?: ReactNode;
  /** The size of the words, as a class. */ size?: string; buttons?: "sm" | "default"; previousLabel?: string; nextLabel?: string; className?: string; testId?: string;
}) {
  return (
    <div className={`${cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2", className)} text-muted ${size}`} data-testid={testId}>
      <span role={says === "status" ? "status" : undefined} aria-live={says === "polite" ? "polite" : undefined}>{words}</span>
      {!one && (
        <span className="flex gap-2">
          <Button size={buttons} disabled={!previous} onClick={previous}>{previousLabel}</Button>
          <Button size={buttons} disabled={!next} onClick={next}>{nextLabel}</Button>
        </span>
      )}
      {after !== undefined && <span>{after}</span>}
    </div>
  );
}
