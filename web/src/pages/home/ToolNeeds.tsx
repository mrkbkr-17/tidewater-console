import { useQueryClient } from "@tanstack/react-query";
import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { LOOK } from "@/components/blocks/header-pills";
import { useNeedsCount, type OwnNeed } from "@/components/blocks/needs-count";
import { ListCard } from "@/components/blocks/tiles";
import { because, CardFailed, CardWaiting, useFailure } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Said } from "@/components/ui/said";
import { clock, day, when } from "@/lib/format";
import { needKey, useHiddenOf } from "@/lib/not-now";
import { fmt } from "@/lib/numbers";
import { useOnce } from "@/lib/once";
import { usePluginNeeds, type NeedsFirst, type PluginInfo, type PluginList, type PluginNeed } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { programOf } from "@/lib/tool-program";
import { useToast } from "@/shell/toast";
import { useSetupLeft } from "../first-run/state";
import { NeedsCard, Row } from "./NeedsCard";

// Needs you at the top of a tool's own page: Home's rows, count and "Not now", with only this tool's things.

const nameOf = (info: PluginInfo) => info.section?.label || info.name;

/** What this tool needs from the person, or that all is well. */
export function ToolNeeds({ info, first, look = false, more, onAnswered }: {
  info: PluginInfo; first: NeedsFirst; /** Something on the page is amber, though nobody is asked: then it is not all well. */ look?: boolean;
  more?: (n: PluginNeed | OwnNeed) => ReactNode; onAnswered?: () => void;
}) {
  const me = useMe().data, needs = usePluginNeeds(me), failure = useFailure("needs", needs);
  const count = useNeedsCount(), setups = useSetupLeft(me).filter((s) => s.tool === info.id);
  const items = (needs.data?.items || []).filter((n) => n.plugin === info.id), own = count.own.filter((n) => n.plugin === info.id && n.kind !== "down");
  const hidden = useHiddenOf(info.id, items.map(needKey));
  const quiet = !!needs.data?.not_answering?.includes(info.name), starting = needs.data?.starting || [];
  const total = items.length + own.length, rows = total + setups.length;
  // Another tool that is still starting says nothing about this one.
  const reading = !failure && (!needs.data || starting.includes(info.name) || (count.reading && !starting.length));
  if (!rows && !failure && !reading && !quiet) return (
    <Card className="px-[18px] py-3.5" data-testid="needs-clear">
      {look && !hidden ? <p className="font-medium text-warn">{LOOK}.</p> : (
        <p className="flex items-start gap-2.5 font-medium text-ok"><Check className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span className="min-w-0 [overflow-wrap:anywhere]">Nothing needs you.{(hidden > 0 || first.clear) && <span className="font-normal text-muted"> {hidden ? `${fmt(hidden)} hidden until tomorrow.` : <Said text={first.clear} />}</span>}</span></p>
      )}
    </Card>
  );
  return (
    <NeedsCard items={items} own={own} setups={setups} order={[info.id]} total={total} quiet={quiet ? [nameOf(info)] : []} tool={nameOf(info)} more={more} onAnswered={onAnswered}>
      {reading && !rows && <CardWaiting what="what needs you" first="Loading…" className="px-[18px] pb-4" />}
      {!!failure && (
        <CardFailed what="Needs you" again={needs.refetch} asking={needs.isFetching} className="px-[18px] pb-4">
          <p className="text-caption text-warn" role="status">Needs you could not be read just now.{because(failure)}</p>
        </CardFailed>
      )}
    </NeedsCard>
  );
}

/** In place of Needs you while the tool does not answer. `at`: when the numbers under it were read; without it there are none. */
export function NotAnswering({ info, at }: { info: PluginInfo; at?: number }) {
  const qc = useQueryClient(), toast = useToast(), once = useOnce();
  const again = () => once(async () => {
    await qc.invalidateQueries({ queryKey: ["plugins"] });
    if (qc.getQueryData<PluginList>(["plugins"])?.plugins.find((p) => p.id === info.id)?.answering === false) toast("Still no answer. The console keeps trying.", "warn");
  });
  return (
    <div data-testid="tool-down">
      <ListCard title={`${programOf(info)} is not answering`}
        sub={at ? `The last answer was at ${day(at) === day(Date.now()) ? clock(at) : when(at)}. The numbers below are from then, so new problems may be missing.` : undefined}>
        <ul><Row tone="broken" title="Check that the tool is running" why="The console asks again every minute."><Button variant="primary" onClick={() => void again()}>Ask again now</Button></Row></ul>
      </ListCard>
    </div>
  );
}
