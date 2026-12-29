import { useId, useState, type CSSProperties, type ReactNode } from "react";
import { markInk } from "@/lib/inks";
import { linePath, linePoints, readings, type LineBox } from "@/lib/scale";
import { cn, rem } from "@/lib/utils";

// The small parts every chart is made of: a dot for one reading, a trend line, and the words for a chart with too little to draw or one reading far from the rest.

type ToneName = "accent" | "ok" | "warn" | "crit" | "info";

/** One reading as a round dot, whatever the picture is stretched to (a circle would become an egg). */
export function Dot({ x, y, colour, size = 5 }: { x: number; y: number; colour: string; size?: number }) {
  return <path d={`M${x.toFixed(1)},${y.toFixed(1)}h0.01`} fill="none" stroke={colour} strokeWidth={size} strokeLinecap="round"
    vectorEffect="non-scaling-stroke" data-testid="chart-dot" />;
}

/** In the place of a small trend line with fewer than two readings. */
export function NoTrend({ className }: { className?: string }) {
  return <span className={cn("block text-caption text-muted", className)} data-testid="no-trend">No trend yet: the line starts with the second reading.</span>;
}

/** Under a chart where one reading is far from the rest: why most of it looks flat. `still`: a chart that cannot be pointed at. */
export function FarOff({ value, still, className }: { value: string; still?: boolean; className?: string }) {
  return (
    <p className={cn("text-caption text-muted", className)} data-testid="far-off">
      A reading of {value} is far from the rest and sets the height, so most others look flat.{!still && <span className="no-print"> Point at them or tap them to read them.</span>}
    </p>
  );
}

/**
 * A small trend line, in the look each place has: gaps stay gaps, a reading alone between them is a dot, and fewer than two readings are words.
 * `box`: how the line lies in its picture (lib/scale.ts), which is stretched to the room it gets. `line` and `dot`: how thick they are.
 * `round`: its corners. `fill`: a ground under it that fades to nothing, this strong at its top. `last`: a dot on the newest reading.
 * `box.level` draws a dashed amber line where a warning comes.
 * Two lines are drawn on their own: TrendLine (board.tsx), with a grid and a forecast, and the one of What changed (costs-changed.tsx), which starts at zero.
 */
export function SmallTrend({ data, colour, label, box, line = 2, dot = 5, round, fill, last, className, none }: {
  data: (number | null)[]; colour: string; label?: string; box: LineBox; line?: number; dot?: number; round?: boolean; fill?: number; last?: boolean;
  className?: string; /** The look of the words in its place. */ none?: string;
}) {
  const id = useId().replace(/:/g, "");
  if (readings(data) < 2) return <NoTrend className={none} />;
  const { width: w, height: h, level } = box, { runs, y } = linePoints(data, box);
  const lines = runs.filter((r) => r.length > 1), end = runs[runs.length - 1], newest = end[end.length - 1];
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className={cn("block w-full overflow-visible", className)} style={{ height: rem(h) }}
      role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {fill !== undefined && (
        <defs><linearGradient id={`f${id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={colour} stopOpacity={fill} /><stop offset="1" stopColor={colour} stopOpacity="0" /></linearGradient></defs>
      )}
      {level !== undefined && <line x1={0} x2={w} y1={y(level)} y2={y(level)} stroke="rgb(var(--warn-solid))" strokeDasharray="3 3" strokeWidth={1} vectorEffect="non-scaling-stroke" data-testid="kpi-warn" />}
      {fill !== undefined && lines.map((r, i) => <path key={i} d={`${linePath(r)} L${r[r.length - 1][0].toFixed(1)},${h} L${r[0][0].toFixed(1)},${h} Z`} fill={`url(#f${id})`} />)}
      {lines.length > 0 && <path d={lines.map(linePath).join(" ")} fill="none" stroke={colour} strokeWidth={line} strokeLinejoin={round ? "round" : undefined} vectorEffect="non-scaling-stroke" />}
      {runs.filter((r) => r.length === 1 && !(last && r[0] === newest)).map(([[px, py]]) => <Dot key={px} x={px} y={py} colour={colour} size={dot} />)}
      {last && <Dot x={newest[0]} y={newest[1]} colour={colour} />}
    </svg>
  );
}

/** A stat card's trend: a thin line over a fill that fades from 28% to 0, and a dot on the latest reading. */
export const Spark = ({ data, tone = "accent", label }: { data: (number | null)[]; tone?: ToneName; label?: string }) =>
  <SmallTrend data={data} label={label} colour={markInk(tone)} box={{ width: 160, height: 34, foot: 3, free: 8, flat: 0 }} line={1.5} dot={4} fill={0.28} last />;

// ---------------------------------------------------------------- a chart that is pointed at: columns side by side, a scale at the left

/** Which of a chart's columns is pointed at or tapped. `left`: the room the scale takes before the first one; `width`: of the whole picture.
 *  `over` goes on the box around the chart, and `beside` on the words about the column, which stand on the side with more room. */
export function usePointed(count: number, left: number, width: number) {
  const [at, setAt] = useState<number | null>(null);
  const wide = (width - left) / Math.max(1, count);
  const point = (e: { clientX: number; currentTarget: HTMLElement }) => {
    const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - left) / wide);
    setAt(i >= 0 && i < count ? i : null);
  };
  /** `turn`: which part of the column has to pass the middle of the picture before the words change sides. */
  const beside = (turn: "start" | "middle" = "start"): CSSProperties => {
    if (at === null) return {};
    const from = left + at * wide;
    return from + (turn === "middle" ? wide / 2 : 0) > width / 2 ? { right: Math.max(0, width - from) } : { left: from + wide };
  };
  return { at, wide, beside, over: { onPointerMove: point, onPointerDown: point, onPointerLeave: () => setAt(null) } };
}

/** The dark box with the words about the column pointed at. A screen reader has the same numbers in the chart's table. */
export const PointedWords = ({ title, style, children }: { title: string; style: CSSProperties; children?: ReactNode }) => (
  <div aria-hidden className="pointer-events-none absolute top-0 z-10 w-max max-w-full rounded-control bg-fg px-3 py-2 text-[12.5px] text-bg" style={style}><b className="block font-semibold">{title}</b>{children}</div>
);

/** The level lines of a chart from zero up, one at each `step`, with their numbers at the left. */
export const AxisLines = ({ max, step, left, width, y, say }: { max: number; step: number; left: number; width: number; y: (v: number) => number; say: (v: number) => string }) => (
  <>
    {Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step).map((v) => (
      <g key={v}>
        <line x1={left} x2={width} y1={y(v)} y2={y(v)} stroke="rgb(var(--line))" />
        <text x={left - 7} y={y(v) + 4} textAnchor="end" className="fill-muted font-mono text-[11.5px]">{say(v)}</text>
      </g>
    ))}
  </>
);
