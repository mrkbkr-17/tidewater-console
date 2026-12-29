import { useEffect, useState } from "react";
import { onWake } from "@/lib/wake";
import { ago, clock, day, isDay, stampTitle, toMs, when } from "@/lib/format";

/** How a time reads: "Dec 17 09:05", "09:05", "09:05:07", "Dec 17", or "4m ago" (kept up to date while it is shown). */
export type TimeLook = "stamp" | "clock" | "seconds" | "day" | "ago";

/** A moment, in the person's own zone, with the person's zone and UTC on hover.
 *  Every time on a page is one of these. A plain date has no hour, so no UTC;
 *  words that are no time are shown as sent. */
export function Time({ at, look = "stamp", className }: { at: string | number | null | undefined; look?: TimeLook; className?: string }) {
  const [, tick] = useState(0);
  const live = look === "ago";
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    const awake = onWake(() => tick((n) => n + 1));
    return () => { clearInterval(t); awake(); };
  }, [live]);
  const t = toMs(at);
  if (t === null) return at ? <span className={className}>{at}</span> : null;
  const plain = isDay(at);
  const text = live ? ago(at) : plain || look === "day" ? day(at) : look === "stamp" ? when(at) : clock(t, look === "seconds");
  const title = plain ? undefined : stampTitle(t, look === "seconds");
  return <time dateTime={plain ? at : new Date(t).toISOString()} title={title} className={className}>{text}</time>;
}
