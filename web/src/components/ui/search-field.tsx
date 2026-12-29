import { Search, X } from "lucide-react";
import { SEARCH_MAX } from "@/lib/limits";
import { cn } from "@/lib/utils";

const FRAME = "flex min-w-0 items-center gap-2 rounded-control border border-line px-3 focus-within:border-accent focus-within:ring-1 focus-within:ring-accent [@media(pointer:coarse)]:h-[46px]";
const GROUND = { plain: "h-[38px] bg-panel", soft: "h-10 bg-panel-2/50" };

/**
 * The search box over a list: a frame with a picture and what is typed. When the search starts is the page's own (lib/typed-search.ts).
 * `clear`: a button, and Escape, that empty the box; Escape then does not also close the card around it.
 * `id`: a label elsewhere on the page names the box, so it gets no name of its own. `className`: its width, such as `flex-[1_1_220px]`.
 */
export function SearchField({ value, onChange, placeholder, label = placeholder, max = SEARCH_MAX, picture = true, clear = false, ground = "plain", id, className }: {
  value: string; onChange: (v: string) => void; placeholder: string | undefined; label?: string; max?: number; picture?: boolean; clear?: boolean;
  ground?: keyof typeof GROUND; id?: string; className?: string;
}) {
  // A label around the box makes the whole frame a place to press; with a label elsewhere it would be a second one.
  const Frame = id ? "div" : "label", full = clear && !!value;
  return (
    <Frame className={cn(FRAME, GROUND[ground], className)}>
      {picture && <Search className="size-4 shrink-0 text-muted" aria-hidden />}
      <input id={id} type="search" value={value} maxLength={max} placeholder={placeholder} aria-label={id ? undefined : label} data-own-escape={full ? "" : undefined}
        className={cn("min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint", clear && "[&::-webkit-search-cancel-button]:hidden")}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Escape" && full) { e.preventDefault(); e.stopPropagation(); onChange(""); } }} />
      {full && (
        <button type="button" aria-label="Clear the words" onClick={() => onChange("")}
          className="touch-44 grid size-6 place-items-center rounded-full text-muted hover:bg-panel-2 hover:text-fg"><X className="size-3.5" aria-hidden /></button>
      )}
    </Frame>
  );
}
