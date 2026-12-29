import { createContext } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Button, type ButtonProps } from "@/components/ui/button";
import { usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { kept, slowPath, slowTab } from "@/lib/why-slow";

/** The tool whose board is being drawn (board.tsx); "" outside one. */
export const BoardOf = createContext("");

/** A board's button that opens `/v1/slow` leads to the page "Why is it slow today?" (contract section 5), not to a card. Nothing for
 *  somebody without the tab that page belongs to. The tool is not asked for its answer here: that would ask the warehouse. */
export function SlowWay({ plugin, words, ...look }: { plugin: string; words: string } & Pick<ButtonProps, "variant" | "size" | "className" | "aria-label">) {
  const [params] = useSearchParams();
  const tab = slowTab(usePlugins(useMe().data).data?.plugins.find((p) => p.id === plugin));
  return tab ? <Button asChild {...look}><Link to={slowPath(plugin, tab.key, kept(params))}>{words}</Link></Button> : null;
}
