import { useEffect, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Waiting } from "@/components/blocks/tool-read";
import { pathOf } from "@/lib/paged";
import { placeOf, viewPath, type Tab } from "@/lib/page-views";
import { tabPath, usePlugins, type PageDoc, type PageViews as Views } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { cn } from "@/lib/utils";

/** The second row of tabs, over a page: "List, Chains, All runs" (contract section 4, "Several pages in one tab"). One that the console cannot
 *  follow is left out; with fewer than two there is nothing to pick. */
export function PageViews({ plugin, tab, tabs, views, at }: { plugin: string; tab: string; tabs: Tab[]; views: Views; at: string }) {
  const all = views.items.map((v) => ({ v, on: pathOf(v.open) === pathOf(at), to: viewPath(plugin, tabs, tab, v.open) })).filter((x) => x.to !== null);
  if (all.length < 2) return null;
  return (
    <nav aria-label={views.label || "Views"} className="no-print -mb-1 flex gap-5 overflow-x-auto border-b border-line" data-testid="page-views">
      {all.map(({ v, on, to }) => (
        <Link key={v.key} to={to!} aria-current={on ? "page" : undefined}
          className={cn("touch-44 inline-flex shrink-0 items-center whitespace-nowrap border-b-2 px-0.5 py-2 font-medium",
            on ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}>{v.label}</Link>
      ))}
    </nav>
  );
}

/** A list opened in a card that has a place on a tab is shown there, with what was asked; any other stays in the card. */
export function ListPlace({ plugin, source, doc, children }: { plugin: string; source: string; doc: PageDoc; children: ReactNode }) {
  const me = useMe();
  const list = usePlugins(me.data);
  const navigate = useNavigate();
  const to = placeOf(doc, source, list.data?.plugins.find((p) => p.id === plugin)?.tabs || []);
  const at = to && `${tabPath(plugin, to.tab)}?${to.search}`;
  const waits = !list.data && !list.isError;
  useEffect(() => { if (at) navigate(at); }, [at]); // eslint-disable-line react-hooks/exhaustive-deps
  return at || waits ? <Waiting what="the list" /> : <>{children}</>;
}
