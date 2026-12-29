import { RoundFilter } from "@/components/ui/round-filter";
import type { PageDoc } from "@/lib/plugins";

/** The address word a page's period is kept in, so a link or Back keeps it. */
export const PERIOD_PARAM = "period";
const WORD = /^[a-z][a-z0-9_-]{0,19}$/;

/** A page's address asked for one period; an odd word in the browser's address is passed over. */
export const withPeriod = (source: string, period: string | null): string =>
  (period && WORD.test(period) ? `${source}${source.includes("?") ? "&" : "?"}${PERIOD_PARAM}=${period}` : source);

/** A switch for the whole page (contract section 4, "A period for the whole page"). `asked`: the one on its way. */
export function PeriodSwitch({ doc, asked, pick }: { doc: Pick<PageDoc, "periods" | "period" | "period_words">; asked: string | null; pick: (p: string) => void }) {
  const all = [...new Set(doc.periods || [])].filter((p) => WORD.test(p)).slice(0, 8);
  if (all.length < 2) return null;
  const on = asked && all.includes(asked) ? asked : doc.period;
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
      {all.map((p) => (
        <RoundFilter key={p} on={p === on} press={() => pick(p)} look="quiet" size="text-[13px]" className="h-auto py-1">{doc.period_words?.[p] || p[0].toUpperCase() + p.slice(1)}</RoundFilter>
      ))}
    </div>
  );
}
