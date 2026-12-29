import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A title and a line, as a tool sends them. */
export interface Said { title: string; line: string }

/** Something to know, in a box: amber for what needs a look. */
export function SaidBox({ note, tone = "muted", children }: { note: Said; tone?: "ok" | "warn" | "crit" | "muted"; children?: ReactNode }) {
  const look = { ok: "border-ok/40 bg-ok-soft", warn: "border-warn/40 bg-warn-soft", crit: "border-crit/40 bg-crit-soft", muted: "border-line bg-panel-2" }[tone];
  return (
    <div role={tone === "warn" || tone === "crit" ? "alert" : "status"} className={cn("flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border px-[18px] py-3.5", look)}>
      <div className="min-w-0 flex-[1_1_300px] [overflow-wrap:anywhere]"><b className="block font-semibold">{note.title}</b>{note.line}</div>
      {children}
    </div>
  );
}
