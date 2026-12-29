import { AxisLines, PointedWords, usePointed } from "@/components/blocks/charts";
import { useWidth } from "@/lib/use-width";
import { usd } from "@/lib/costs";

// The stacked bars of the Costs pages: a day or a month each, one colour per tool. Drawn at the width it has, so its letters keep their size.

/** One colour of the bars, and what it stands for. */
export interface CostSeries { name: string; color: string }
/** One bar: a day or a month. */
export interface CostColumn {
  key: string; label: string; full: string;
  /** One amount for each series, from the foot up; null: AWS has not counted it yet. */
  parts: number[] | null;
  /** Pale on top: still to come, a guess. */
  guess?: number;
  /** Words above the bar. */
  top?: string;
}

const LEFT = 42, FOOT = 22, HEAD = 20, H = 230;

/** The step between the lines: 1, 2 or 5 of some size, at most four lines. */
export function stepOf(max: number, least = 0.01): number {
  for (let size = least; ; size *= 10) for (const n of [1, 2, 5]) if (max / (n * size) <= 4.2) return n * size;
}

/** Bars in parts, such as what each day cost by tool. Pointing at a bar, tapping it or moving with the arrow keys reads it out. */
export function CostChart({ columns, series, label, room }: {
  columns: CostColumn[]; series: CostSeries[]; label: string;
  /** The width a label under a bar needs; those with no room are left out, the last one stays. */
  room: number;
}) {
  const [box, w] = useWidth(640);
  const sum = (c: CostColumn) => (c.parts || []).reduce((t, v) => t + Math.max(0, v), 0);
  const max = Math.max(...columns.map((c) => sum(c) + (c.guess || 0)), 0.01) * 1.04;
  const step = stepOf(max), { at, wide, beside, over } = usePointed(columns.length, LEFT, w), gap = Math.min(6, wide * 0.25), bar = Math.max(1, wide - gap);
  const y = (v: number) => HEAD + (H - HEAD - FOOT) * (1 - v / max);
  const every = Math.max(1, Math.ceil(room / wide));
  const lastCounted = columns.reduce((last, c, i) => (c.parts ? i : last), -1);
  const on = at === null ? undefined : columns[at];
  return (
    <div>
      <div ref={box} dir="ltr" className="relative" data-testid="cost-chart" {...over}>
        <svg viewBox={`0 0 ${w} ${H}`} width="100%" height={H} role="img" aria-label={label} className="block overflow-visible">
          <AxisLines max={max} step={step} left={LEFT} width={w} y={y} say={(v) => usd(v, step < 1 ? 2 : 0)} />
          {columns.map((c, i) => {
            const x = LEFT + i * wide + gap / 2, all = sum(c);
            let from = 0;
            return (
              <g key={c.key} data-column={c.key}>
                {!c.parts && <rect x={x} y={HEAD} width={bar} height={H - HEAD - FOOT} rx={3} fill="rgb(var(--panel-2))" />}
                {c.parts?.map((v, j) => {
                  if (!(v > 0)) return null;
                  const top = y(from + v), high = y(from) - top;
                  from += v;
                  return <rect key={j} x={x} y={top} width={bar} height={Math.max(0.5, high - 1.5)} rx={1.5} fill={series[j]?.color} />;
                })}
                {!!c.guess && c.guess > 0 && <rect x={x} y={y(all + c.guess)} width={bar} height={Math.max(0.5, y(all) - y(all + c.guess) - 1.5)} rx={1.5} fill="rgb(var(--cat-1))" opacity={0.25} />}
                {c.parts && (lastCounted - i) % every === 0 && (
                  <text x={x + bar / 2} y={H - 5} textAnchor="middle" className="fill-muted font-mono text-[11.5px]">{c.label}</text>
                )}
                {c.top && <text x={x + bar / 2} y={y(all + (c.guess || 0)) - 6} textAnchor="middle" className="fill-fg font-mono text-[11.5px]">{c.top}</text>}
              </g>
            );
          })}
        </svg>
        {on && (
          <PointedWords title={on.full} style={beside()}>
            {!on.parts ? "AWS has not counted this day yet" : (
              <>
                {series.map((s, j) => ({ s, v: on.parts![j] })).filter((l) => l.v > 0).reverse().map((l) => <TipLine key={l.s.name} name={l.s.name} value={l.v} />)}
                <TipLine name="Together" value={sum(on)} />
                {!!on.guess && on.guess > 0 && <TipLine name="Still to come, a guess" value={on.guess} />}
              </>
            )}
          </PointedWords>
        )}
      </div>
      {/* The same numbers for a screen reader. */}
      <table className="sr-only" aria-label={label}>
        <tbody>
          {columns.map((c) => <tr key={c.key}><th scope="row">{c.full}</th><td>{c.parts ? usd(sum(c)) : "AWS has not counted this day yet"}</td></tr>)}
        </tbody>
      </table>
    </div>
  );
}

/** One line of the words beside a bar. */
const TipLine = ({ name, value }: { name: string; value: number }) => (
  <span className="flex justify-between gap-3.5"><span>{name}</span><span className="font-mono">{usd(value)}</span></span>
);

/** What each colour stands for. */
export function Legend({ series }: { series: CostSeries[] }) {
  return (
    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
      {series.map((s) => <span key={s.name} className="inline-flex items-center gap-1.5"><Swatch color={s.color} />{s.name}</span>)}
    </div>
  );
}
/** A small square in a colour of the chart. */
export const Swatch = ({ color }: { color: string }) => <span aria-hidden className="inline-block size-2.5 shrink-0 rounded-[3px]" style={{ background: color }} />;
