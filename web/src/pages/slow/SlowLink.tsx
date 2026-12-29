import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { StatusPill } from "@/components/ui/status-pill";
import { ApiError } from "@/lib/api";
import type { PluginInfo } from "@/lib/plugins";
import { kept, slowPath, slowTab, useSlowDoc } from "@/lib/why-slow";
import { W } from "./parts";

/** On a tool's Queries tab: the way to "Why is it slow today?", with its answer in one line. Nothing for a tool from before that page, or one that is off. */
export function SlowLink({ info, tab }: { info: PluginInfo; tab: string }) {
  const [params] = useSearchParams();
  const keep = kept(params), here = slowTab(info)?.key === tab;
  const q = useSlowDoc(info.id, keep, here), d = q.data;
  if (!here || (!d && !q.error) || (!d && q.error instanceof ApiError && [404, 409].includes(q.error.status))) return null;
  const line = d?.answer?.title || d?.note?.title;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0 flex-[1_1_260px] [overflow-wrap:anywhere]">
        <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><h2 className="font-semibold">{d?.title || W.what}</h2>{d?.pill && <StatusPill tone={d.pill.tone}>{d.pill.text}</StatusPill>}</span>
        {line && <p className="mt-0.5 text-muted">{line}</p>}
      </div>
      <Button asChild><Link to={slowPath(info.id, tab, keep)}>{W.what}</Link></Button>
    </Card>
  );
}
