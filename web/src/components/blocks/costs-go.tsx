import { LEDGER_NAME } from "@/lib/ledger";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { DetailLoader, usePluginActions } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { PATH, weekWay } from "@/lib/busy-hours";
import type { ToolGo } from "@/lib/costs-savings";
import { pageApi, type PluginInfo } from "@/lib/plugins";
import { tabOf } from "@/lib/tool-places";
import { slowTab } from "@/lib/why-slow";

// A button of Costs that leads to an address of another tool ("What S3 and Redshift worked out"): a page the console has in that tool's tabs
// opens there, any other opens as a card over this page. Either way the tool is asked for this person, as if they had pressed it there.

type Way = { to: string } | { card: string } | null;
/** Null for a tool this person does not have, or an address the console does not follow. */
export function goWay(go: ToolGo | null, plugins: PluginInfo[] | undefined): Way {
  const info = go ? plugins?.find((p) => p.id === go.tool && p.tabs.length) : undefined;
  if (!go || !info) return null;
  const queries = slowTab(info)?.key, week = go.open.split("?")[0].startsWith(PATH);
  // The week stands far down on its tab: #week scrolls to it.
  const to = week ? queries && weekWay(go.open, info, queries, new URLSearchParams()) : tabOf(go.open, info);
  if (to) return { to: go.open === PATH ? `${to}#week` : to };
  return !week && pageApi(info.id, go.open) ? { card: go.open } : null;
}

/** The button that leads from a find to the tool that can act on it; nothing when this person has no such way. */
export function GoButton({ go, name, plugins, look }: { go: ToolGo; name: string; plugins: PluginInfo[] | undefined; /** The main button of a card, or a small link. */ look?: "primary" | "link" }) {
  const way = goWay(go, plugins), [card, setCard] = useState<"open" | "shut" | null>(null);
  if (!way) return null;
  const said = `${go.label}, ${name}`, link = "touch-44 text-[13px] text-accent underline underline-offset-2 hover:no-underline", looks = { variant: look === "primary" ? "primary" as const : undefined, size: look ? undefined : "sm" as const };
  if ("to" in way) return look === "link" ? <Link to={way.to} aria-label={said} className={link}>{go.label}</Link> : <Button asChild {...looks}><Link to={way.to} aria-label={said}>{go.label}</Link></Button>;
  return (
    <>
      {look === "link" ? <button type="button" aria-label={said} className={link} onClick={() => setCard("open")}>{go.label}</button> : <Button {...looks} aria-label={said} onClick={() => setCard("open")}>{go.label}</Button>}
      {card && <ToolCard tool={go.tool} source={way.card} title={go.label} open={card === "open"} close={() => setCard("shut")} />}
    </>
  );
}

/** The tool's own card, over Costs. A change pressed in it goes through that tool's plan, as on its own pages; so this stays when the card closes. */
function ToolCard({ tool, source, title, open, close }: { tool: string; source: string; title: string; open: boolean; close: () => void }) {
  const qc = useQueryClient(), actions = usePluginActions(tool, () => qc.invalidateQueries({ queryKey: ["plugins", tool] }));
  return (
    <>
      <Sheet wide open={open} onOpenChange={(o) => { if (!o) close(); }} title={title}>
        {open && <DetailLoader plugin={tool} source={source} run={(a, f) => { close(); actions.run(a, f); }} back={close} to={LEDGER_NAME} />}
      </Sheet>
      {actions.panel}
    </>
  );
}
