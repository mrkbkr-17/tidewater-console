import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { usePressing } from "@/lib/once";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { toolSetupPath, usePress, useToolView } from "@/lib/tool-page";
import { Section } from "./parts";
import { T } from "./words";

/** In the settings of a tool that is on: what it may do, and the way to change it when there is more than one level. `off`: not while it doesn't work
 *  (another AWS account, say). `other`: what stands here for a tool whose setup says no level. */
export function MayDo({ tool, off, other = null }: { tool: string; off?: boolean; other?: ReactNode }) {
  const info = usePlugins(useMe().data).data?.plugins.find((p) => p.id === tool);
  const view = useToolView(tool, !!info?.setup_page);
  const send = usePress(tool), { busy, problem: wrong, press } = usePressing();
  const go = useNavigate();
  const page = view.data?.page;
  const level = page?.on ? page.levels.find((l) => l.value === page.level) : undefined;
  if (!page?.on || !level) return other;
  const change = () => press(async () => { await send("change"); go(toolSetupPath(tool)); }, { stays: true });
  return (
    <Section title={T.on.title}>
      <div className="flex flex-wrap items-center gap-3">
        <div className="min-w-0 flex-[1_1_240px]"><b className="font-semibold">{level.title}</b><p className="text-muted">{level.text}</p></div>
        {view.data!.runs && (page.levels.length > 1 || !!level.asks?.length) && <Button disabled={busy || off} onClick={() => void change()}>{T.on.change}</Button>}
      </div>
      {!!wrong && <div className="mt-3"><Problem error={wrong} /></div>}
    </Section>
  );
}
