import { Fragment, type CSSProperties, type ReactNode } from "react";
import { Time } from "@/components/ui/time";
import { fmt } from "@/lib/numbers";
import { splitTimes } from "@/lib/said-times";

/** Figures joined by hyphens that are no part of a name: a date ("2026-12-24"), a range ("22-02"). */
const JOINED = /(?<![\w-])\d{1,8}(?:[-–]\d{1,8}){1,3}(?![\w-])/g;

/** Words as sent, with each date and range in one piece: to the browser a line may end at the hyphens inside them, and half a date
 *  reads as another number. */
export function Whole({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let from = 0;
  for (const m of text.matchAll(JOINED)) {
    if (m[0] === text) break;
    out.push(text.slice(from, m.index), <span key={m.index} className="whitespace-nowrap">{m[0]}</span>);
    from = m.index! + m[0].length;
  }
  return out.length ? <>{out}{text.slice(from)}</> : <>{text}</>;
}

/** A tool's own words, with each full time in them in the person's zone and the exact UTC time on hover. Not for commands,
 *  names or Details, which stay as sent. */
export function Said({ text }: { text?: string }) {
  if (!text) return null;
  return <>{splitTimes(text).map((p, i) => <Fragment key={i}>{typeof p === "string" ? <Whole text={p} /> : <Time at={p.ms} />}</Fragment>)}</>;
}

/** A card's big number, never broken in two: where its card is too narrow for it, it is drawn smaller (styles/index.css, .whole-num).
 *  The box whose width counts has the class num-room. Words, and what no size would fit, wrap as before. */
export function BigNumber({ value }: { value: unknown }) {
  const text = fmt(value as Parameters<typeof fmt>[0]);
  if (text.length < 4 || text.length > 20 || /\s/.test(text)) return <>{text}</>;
  return <span className="whole-num" style={{ "--letters": text.length } as CSSProperties}>{text}</span>;
}
