import { AxisLines, PointedWords, usePointed } from "@/components/blocks/charts";
import { useWidth } from "@/lib/use-width";
import { stepOf, Swatch } from "@/components/blocks/costs-chart";
import { dayName, monthName, usd, type Money } from "@/lib/costs";
import type { BudgetPoint } from "@/lib/costs-budget";

// Spend added up through a month: a full line for what is counted, a dashed one for what is likely to come, a level line for the budget, and a mark
// where they cross. Drawn at the width it has, so its letters keep their size.

const LEFT = 46, FOOT = 24, HEAD = 14, H = 230;
const INK = "rgb(var(--cat-1))", WARN = "rgb(var(--warn-solid))", FG = "rgb(var(--fg))";
const LABELS = [1, 8, 15, 22, 29];

/** `guess`: whose guess the dashed line is, "AWS’s guess" or "Guess". */
export function BudgetChart({ line, budget, passes, guess = "Guess" }: { line: BudgetPoint[]; budget: Money; passes: string | null; guess?: string }) {
  const [box, w] = useWidth(620);
  const { at, wide, over, beside } = usePointed(line.length, LEFT, w);
  if (!line.length) return null;
  const max = Math.max(...line.map((p) => p.spent ?? p.guess ?? 0), budget || 0, 0.01) * 1.1, step = stepOf(max);
  const x = (i: number) => LEFT + (i + 0.5) * wide, y = (v: number) => HEAD + (H - HEAD - FOOT) * (1 - v / max);
  const real = line.flatMap((p, i) => (p.spent !== null ? [{ i, v: p.spent }] : [])), ahead = line.flatMap((p, i) => (p.guess !== null ? [{ i, v: p.guess }] : []));
  const path = (all: { i: number; v: number }[]) => all.map((p) => `${x(p.i)},${y(p.v)}`).join(" ");
  const last = real[real.length - 1], end = ahead[ahead.length - 1], cross = line.findIndex((p) => p.day === passes), on = at === null ? undefined : line[at];
  const label = `Spend added up through ${monthName(line[0].day)}${end ? ", with the guess for the days to come" : ""}${budget ? " and the budget" : ""}`;
  const said = (p: BudgetPoint) => (p.spent !== null ? `Spent ${usd(p.spent)}` : p.guess !== null ? `${guess} ${usd(p.guess)}` : "AWS has not counted this day yet");
  return (
    <div>
      <div ref={box} dir="ltr" className="relative" data-testid="budget-chart" {...over}>
        <svg viewBox={`0 0 ${w} ${H}`} width="100%" height={H} role="img" aria-label={label} className="block overflow-visible">
          <AxisLines max={max} step={step} left={LEFT} width={w} y={y} say={(v) => usd(v, step < 1 ? 2 : 0)} />
          {last && <polygon points={`${x(real[0].i)},${y(0)} ${path(real)} ${x(last.i)},${y(0)}`} fill={INK} opacity={0.12} />}
          {last && <polyline points={path(real)} fill="none" stroke={INK} strokeWidth={2} />}
          {end && <polyline points={path(last ? [last, ...ahead] : ahead)} fill="none" stroke={INK} strokeWidth={2} strokeDasharray="4 4" data-testid="budget-guess" />}
          {end && <circle cx={x(end.i)} cy={y(end.v)} r={4} fill={INK} />}
          {!!budget && (
            <>
              <line x1={LEFT} x2={w} y1={y(budget)} y2={y(budget)} stroke={FG} strokeWidth={1.5} />
              <text x={LEFT + 6} y={y(budget) - 6} className="fill-fg font-mono text-[11.5px]">Budget {usd(budget, budget % 1 ? 2 : 0)}</text>
              {cross >= 0 && (
                <g data-testid="budget-cross">
                  <line x1={x(cross)} x2={x(cross)} y1={y(budget)} y2={y(0)} stroke={WARN} strokeDasharray="2 3" />
                  <circle cx={x(cross)} cy={y(budget)} r={5} fill={WARN} stroke="rgb(var(--panel))" strokeWidth={2} />
                </g>
              )}
            </>
          )}
          {LABELS.map((d) => line[d - 1] && <text key={d} x={x(d - 1)} y={H - 5} textAnchor="middle" className="fill-muted font-mono text-[11.5px]">{dayName(line[d - 1].day)}</text>)}
        </svg>
        {on && <PointedWords title={`Up to ${dayName(on.day)}`} style={beside("middle")}>{said(on)}</PointedWords>}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
        {last && <span className="inline-flex items-center gap-1.5"><Swatch color={INK} />Spent so far, added up</span>}
        {end && <span className="inline-flex items-center gap-1.5"><span aria-hidden>- -</span>{guess} for the days to come</span>}
      </div>
      {/* The same numbers for a screen reader. */}
      <table className="sr-only" aria-label={label}>
        <tbody>{line.map((p) => <tr key={p.day}><th scope="row">{dayName(p.day)}</th><td>{said(p)}</td></tr>)}</tbody>
      </table>
    </div>
  );
}
