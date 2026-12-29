import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { many, usd } from "@/lib/week";
import { useBroke, useCost, useNeedsPart, useWeekTools } from "./use-week";
import { W } from "./words";

/** Home's card that opens the Weekly summary: under "Needs you", as what needs action comes first. */
export function HomeWeek() {
  const all = useWeekTools(), needs = useNeedsPart(all), broke = useBroke(all), cost = useCost(all);
  const reading = needs.reading || broke.state === "reading" || cost.state === "reading";
  const least = needs.quiet.length + needs.starting.length > 0, n = broke.state === "ok" ? broke.data.rows.length : 0;
  const says = [
    needs.failed || (!needs.total && least) ? "what needs somebody is not known" : needs.total ? `${least ? "at least " : ""}${many(needs.total, "thing still needs somebody", "things still need somebody")}` : "nothing needs anybody",
    n ? `${broke.least ? "at least " : ""}${many(n, "thing broke", "things broke")}` : broke.state === "ok" && !broke.least ? "no tool saw a problem" : "what broke is not known",
    cost.state !== "ok" || cost.data.old ? "what it cost is not known yet" : cost.data.change > 0 ? `it cost ${usd(cost.data.change)} more` : "it cost no more",
  ].join(", ");
  // Nothing needs anybody, and no tool has recorded anything yet: three "not known" in a row say less than this. A tool that did not answer is no
  // fresh start: then it is said what is not known.
  const fresh = !needs.failed && !needs.total && !least && !n && !broke.failed.length && !broke.seen && cost.state !== "ok" && cost.state !== "failed";
  return (
    <Card className="flex flex-wrap items-center gap-x-[18px] gap-y-3 px-[18px] py-4" aria-label={W.title}>
      <div className="min-w-0 flex-[1_1_300px]">
        <h2 className="font-semibold">{W.title}</h2>
        <p className="text-muted">{W.sub}</p>
        <p className="mt-1.5" data-testid="week-says">{reading ? "Loading…" : fresh ? W.fresh : `${says[0].toUpperCase()}${says.slice(1)}.`}</p>
      </div>
      <Button asChild><Link to="/week">{W.open}</Link></Button>
    </Card>
  );
}
