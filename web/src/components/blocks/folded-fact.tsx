import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { CopyBox } from "@/components/ui/copy-box";
import { shorten } from "@/lib/limits";
import { digits, noReading } from "@/lib/numbers";
import type { Fact } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// A fact that is long or rarely needed: one row until it is pressed. Also how any value from a tool is written as text.

/** A tool's value as text. */
export function show(v: unknown): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "object") return shorten(JSON.stringify(v));
  if (typeof v === "boolean") return String(v);
  return noReading(v) ? "—" : typeof v === "number" ? digits(v) : shorten(String(v));
}

/** A folded fact (contract: `fold: true`): closed at first, one row with its label and what it is for; pressed, its value
 *  opens under it (a copy box when `copy`). A button with aria-expanded, so a keyboard and a screen reader can use it. */
export function FoldedFact({ f }: { f: Fact }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const copy = f.copy && (typeof f.value === "object" ? f.value !== null : show(f.value) !== "—");
  const text = typeof f.value === "string" ? f.value : typeof f.value === "object" ? JSON.stringify(f.value) : show(f.value);
  return (
    <div className="px-3 py-1.5" data-fold={open ? "open" : "closed"}>
      <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
        className="touch-44 flex w-full min-w-0 items-start gap-1.5 py-1 text-start">
        <ChevronRight className={cn("mt-0.5 size-4 shrink-0 text-muted transition-transform", open ? "rotate-90" : "rtl:rotate-180")} aria-hidden />
        <span className="min-w-0">
          <span className="block text-[13px] font-medium">{f.label}</span>
          {f.details && <span className="block break-words text-caption text-muted">{f.details}</span>}
        </span>
      </button>
      <div id={id} hidden={!open} className="mb-1 mt-1 min-w-0 ps-[22px]">
        {open && (copy ? <CopyBox text={text} label={f.label} wrap /> : <p className="break-words">{show(f.value)}</p>)}
      </div>
    </div>
  );
}
