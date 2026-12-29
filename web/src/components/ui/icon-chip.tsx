import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Tone } from "./status-pill";

const TONES: Record<Tone | "accent", string> = {
  accent: "text-accent bg-accent-soft",
  ok: "text-ok bg-panel-2",
  warn: "text-warn bg-panel-2",
  crit: "text-crit bg-panel-2",
  info: "text-info bg-panel-2",
  muted: "text-muted bg-panel-2",
};

/** 32 px rounded square, the icon in its tone colour on a quiet ground. */
export function IconChip({ icon: Icon, tone = "accent", label }: { icon: LucideIcon; tone?: keyof typeof TONES; label?: string }) {
  return (
    <span
      className={cn("inline-grid size-8 place-items-center rounded-[10px]", TONES[tone])}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <Icon className="size-4" strokeWidth={1.5} />
    </span>
  );
}
