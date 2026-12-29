import { ChevronRight } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const LOOK = {
  /** A row with a line under it, as on a plan card. */
  row: { mark: "text-muted", frame: "border-b border-line", button: "flex min-h-10 w-full items-center gap-1.5 text-start text-[13px] font-medium", body: "min-w-0 pb-4 ps-[22px]" },
  /** A box of its own. */
  tile: { mark: "text-muted", frame: "rounded-tile border border-line", button: "flex w-full min-w-0 items-center gap-1.5 px-3 py-2.5 text-start text-[13px] font-medium", body: "border-t border-line" },
  /** Quiet words that open a box under them; the arrow has their colour, also under the pointer. */
  box: { mark: "", frame: "", button: "inline-flex items-center gap-1.5 text-start text-[13px] text-muted hover:text-fg", body: "mt-2 flex flex-col gap-4 rounded-tile border border-line p-4" },
  /** Only a link in a row of others; what it opens takes the next line of that row. */
  link: { mark: "", frame: "contents", button: "text-caption font-medium text-accent hover:underline", body: "basis-full" },
};

/** A part that is closed at first, under its title. What is in it is drawn only while it is open. `label`: a longer name for a screen reader. */
export function Folded({ title, label, look = "row", children }: { title: ReactNode; label?: string; look?: keyof typeof LOOK; children: ReactNode }) {
  const [open, setOpen] = useState(false), id = useId(), { mark, frame, button, body } = LOOK[look];
  return (
    <div className={frame || undefined}>
      <button type="button" aria-label={label} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)} className={`touch-44 ${button}`}>
        {look !== "link" && <ChevronRight className={cn("size-4 shrink-0 transition-transform", mark, open ? "rotate-90" : "rtl:rotate-180")} aria-hidden />}
        {look === "link" ? title : <span className="min-w-0 break-words">{title}</span>}
      </button>
      {/* Its look only while it is open: a class that sets a display would show the empty box in spite of `hidden`. */}
      <div id={id} hidden={!open} className={open ? body : undefined}>{open && children}</div>
    </div>
  );
}

/** More words under a line that opens them: the browser's own fold, so its search finds them and they are there without a script.
 *  `summary` and `body`: the looks of the line and of what it opens (not through `cn`, which takes
 *  `text-caption` for a colour and drops it beside another). `short`: the line stays as low as its words on a touch screen too. */
export const FoldedText = ({ title, summary, body, short, open, children }: { title: ReactNode; summary?: string; body?: string; short?: boolean; open?: boolean; children: ReactNode }) => (
  <details open={open}><summary className={`${short ? "" : "touch-44 "}cursor-pointer ${summary ?? ""}`}>{title}</summary>{body ? <div className={body}>{children}</div> : children}</details>
);
