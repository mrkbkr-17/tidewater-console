import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Waiting } from "@/components/blocks/tool-read";
import { getPage } from "@/lib/page-shape";
import { pageApi, type HelpCardDef } from "@/lib/plugins";
import { ToolSteps } from "@/pages/setup/aws/ToolSteps";

// The page of steps on AWS that a field's "?" opens (contract section 4, "A calmer form", `help_card.open`).

/** The page's address, with the form's answer to `open_with` in it: a high-speed bucket's region, for its zones. */
export function stepsSource(card: HelpCardDef, values: Record<string, unknown>): string | undefined {
  if (!card.open) return undefined;
  const v = card.open_with ? values[card.open_with] : undefined;
  return (typeof v === "string" && v) || typeof v === "number" ? `${card.open}${card.open.includes("?") ? "&" : "?"}${encodeURIComponent(card.open_with!)}=${encodeURIComponent(v)}` : card.open;
}

/** children: the card as it was, for a page that is not there or has no steps. */
export function FieldSteps({ plugin, source, children }: { plugin: string; source: string; children: ReactNode }) {
  const url = pageApi(plugin, source);
  const q = useQuery({ queryKey: ["plugins", plugin, "page", source], enabled: !!url, retry: false, queryFn: () => getPage(url!) });
  if (url && q.isPending) return <Waiting what="the steps" />;
  return q.data?.aws_steps ? <ToolSteps doc={q.data.aws_steps} plugin={plugin} source={source} /> : <>{children}</>;
}
