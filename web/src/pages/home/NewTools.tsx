import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { Link } from "react-router-dom";
import type { CatalogAnswer, CatalogTool } from "@/components/blocks/tool-catalog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { postJson } from "@/lib/api";
import { stayNear } from "@/lib/focus";
import { usePressing } from "@/lib/once";
import { listedId, toolPath } from "@/lib/tool-page";
import { fullName } from "@/lib/tool-program";

/** The card's name for screen readers and in Customize; on the page the card has no title. */
export const NEW_TOOLS = "New tools";

/** The listed tools that became ready to add, in the list's order. The server says which, to who may install one. */
export const newTools = (list?: CatalogAnswer): CatalogTool[] => (list?.tools ?? []).filter((t) => list?.new?.includes(t.id));

function Row({ tool }: { tool: CatalogTool }) {
  const client = useQueryClient();
  const { busy, problem, press } = usePressing();
  const button = useRef<HTMLButtonElement>(null);
  // The row goes when it is dismissed: the keyboard stays near where it was.
  useLayoutEffect(() => { const el = button.current; return () => { if (el) stayNear(el); }; }, []);
  const name = fullName(tool.id);
  const dismiss = () => press(async () => {
    await postJson("/api/v1/setup/tool-install/dismiss", { tool: tool.id });
    await client.cancelQueries({ queryKey: ["catalog"] });   // an answer from before the press would bring the row back
    client.setQueryData<CatalogAnswer>(["catalog"], (old) => old && { ...old, new: old.new?.filter((id) => id !== tool.id) });
  });
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-line py-2.5 first:border-t-0">
      <Plus className="size-4 shrink-0 text-accent" aria-hidden />
      <span className="min-w-0 flex-[1_1_240px] [overflow-wrap:anywhere]"><b className="font-semibold">{name}</b> is ready to add</span>
      <span className="ms-auto flex flex-wrap gap-2">
        <Button ref={button} variant="ghost" aria-label={`Dismiss: ${name}`} aria-disabled={busy || undefined} onClick={dismiss}>Dismiss</Button>
        <Button asChild><Link to={toolPath(listedId(tool))} aria-label={`See the tool: ${name}`}>See the tool</Link></Button>
      </span>
      {!!problem && <p role="alert" className="basis-full text-caption text-warn">{problem instanceof Error ? problem.message : "This could not be saved."}</p>}
    </li>
  );
}

/** One row for each tool that became ready to add since the first setup. It is news, so it is counted nowhere. */
export function NewTools({ tools }: { tools: CatalogTool[] }) {
  return <Card aria-label={NEW_TOOLS} className="py-1.5 sm:py-1.5"><ul>{tools.map((t) => <Row key={t.id} tool={t} />)}</ul></Card>;
}
