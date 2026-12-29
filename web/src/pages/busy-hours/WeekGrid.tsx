import { useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import type { Cell, HourState, Week, WeekCard } from "@/lib/busy-hours";

// A usual week as 168 buttons: days down and hours across, and on a phone or a narrow window hours down and days across. One Tab stop: the arrow
// keys go the way they point, Home and End to the first and last hour of the day. Each button says its hour in words, so the colours are never alone.

const LOOK: Record<HourState, string> = {
  idle: "border-line bg-panel text-fg", little: "border-accent/30 bg-accent/30 text-fg", busy: "border-accent bg-accent text-on-accent", wait: "border-warn bg-warn-deep text-panel",
  unread: "border-dashed border-line-2 bg-panel-2 text-muted",
};
/** Below this width the days are the columns. */
const NARROW = "(max-width: 1023px)";
const at = (vars: Record<string, number>) => vars as CSSProperties;

/** The week as a grid of 7 days and 24 hours. One hour can be reached with Tab, the others with the arrow keys; a press opens its card. */
export function WeekGrid({ d, open }: { d: Week; open: (c: WeekCard) => void }) {
  const [stop, setStop] = useState<[number, number]>([0, 9]);
  const [told, setTold] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const here = d.cells.some((c) => c.day === stop[0] && c.hour === stop[1]) ? stop : [d.cells[0].day, d.cells[0].hour];
  const move = (e: KeyboardEvent, c: Cell) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const across = getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1;
    const way = { ArrowRight: [0, across], ArrowLeft: [0, -across], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key];
    const [day, hour] = !way ? [0, { Home: -24, End: 24 }[e.key] ?? 0] : window.matchMedia?.(NARROW).matches ? [way[1], way[0]] : way;
    if (!day && !hour) return;
    e.preventDefault();
    const to: [number, number] = [Math.min(6, Math.max(0, c.day + day)), Math.min(23, Math.max(0, c.hour + hour))];
    const next = box.current?.querySelector<HTMLElement>(`[data-hour="${to.join("-")}"]`);
    if (next) { setStop(to); next.focus(); }
  };
  const name = "self-center font-mono text-[12px] text-muted";
  return (
    <>
      <div ref={box} role="group" aria-label="The hours of a week. Move with the arrow keys." onMouseLeave={() => setTold("")} onBlur={() => setTold("")}
        className="mt-3 grid grid-cols-[46px_repeat(7,minmax(0,1fr))] gap-[3px] lg:grid-cols-[40px_repeat(24,minmax(0,1fr))]">
        {d.hours.map((h, i) => i % 3 === 0 && <span key={h} aria-hidden style={at({ "--h": i })} className={cn(name, "col-start-1 row-start-[calc(var(--h)+2)] lg:col-start-[calc(var(--h)+2)] lg:row-start-1")}>{h.slice(0, 2)}</span>)}
        {d.days.map((n, i) => <span key={n} aria-hidden style={at({ "--d": i })} className={cn(name, "col-start-[calc(var(--d)+2)] row-start-1 text-center lg:col-start-1 lg:row-start-[calc(var(--d)+2)] lg:text-start")}>{n}</span>)}
        {d.cells.map((c) => (
          <button key={`${c.day}-${c.hour}`} type="button" data-hour={`${c.day}-${c.hour}`} data-state={c.state} aria-label={c.said || c.card.title} aria-haspopup="dialog" tabIndex={c.day === here[0] && c.hour === here[1] ? 0 : -1}
            style={at({ "--d": c.day, "--h": c.hour })} onKeyDown={(e) => move(e, c)} onMouseEnter={() => setTold(c.said)} onFocus={() => { setStop([c.day, c.hour]); setTold(c.said); }} onClick={() => open(c.card)}
            className={cn("tap-own col-start-[calc(var(--d)+2)] row-start-[calc(var(--h)+2)] h-7 min-w-0 rounded-[5px] border p-0 font-mono text-[11px] font-semibold hover:outline hover:outline-2 hover:outline-offset-1 hover:outline-fg lg:col-start-[calc(var(--h)+2)] lg:row-start-[calc(var(--d)+2)] lg:h-8", LOOK[c.state])}>{c.mark}</button>
        ))}
      </div>
      {/* For the eye: a screen reader hears the button itself. */}
      <p aria-hidden data-testid="week-told" className="mt-3 min-h-[21px] text-muted max-lg:min-h-[42px]">{told || d.hint}</p>
      <ul aria-label="What the colors mean" className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted">
        {d.legend.map((l) => (
          <li key={l.label} className="inline-flex items-center gap-1.5"><span aria-hidden className={cn("grid size-[18px] shrink-0 place-items-center rounded-[5px] border font-mono text-[11px] font-semibold", l.state && l.state !== "idle" ? LOOK[l.state] : "border-line-2 bg-panel text-fg")}>{l.mark}</span>{l.label}</li>
        ))}
      </ul>
    </>
  );
}
