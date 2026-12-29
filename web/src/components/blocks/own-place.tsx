import { createContext, useEffect, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Waiting } from "@/components/blocks/tool-read";
import { pagePlace, type CameFrom } from "@/lib/own-page";
import { useForgetCard } from "@/lib/places";
import { tabPath, usePlugins } from "@/lib/plugins";
import { useMe } from "@/lib/queries";

/** On a page without a tab: what a row or a button opens is asked for first, then shown as the next page or as a card. */
export const OpenFrom = createContext<((source: string, title: string) => void) | null>(null);

/** An answer opened in a card that is a page of its own: the card makes room for it. One that is a tab of the tool is shown there.
 *  `children` is the card as it was, for a tool with no tab to stand under. */
export function OwnPlace({ plugin, source, children }: { plugin: string; source: string; children: ReactNode }) {
  const list = usePlugins(useMe().data);
  const navigate = useNavigate(), forgetCard = useForgetCard();
  const { pathname, search } = useLocation();
  const tabs = list.data?.plugins.find((p) => p.id === plugin)?.tabs || [];
  const here = tabs.find((t) => pathname === tabPath(plugin, t.key) || pathname.startsWith(tabPath(plugin, t.key) + "/"));
  const to = pagePlace(plugin, tabs, source, (here || tabs[0])?.key);
  const waits = !list.data && !list.isError;
  useEffect(() => {
    const before = pathname === "/" ? "Home" : here && pathname === tabPath(plugin, here.key) ? here.label : undefined;
    if (!to) return;
    // Neither the kept card nor an address that opened it by itself (?open=) may open it again on Back.
    forgetCard();
    navigate(to, { state: { before } satisfies CameFrom, replace: new URLSearchParams(search).has("open") });
  }, [to]); // eslint-disable-line react-hooks/exhaustive-deps
  return to || waits ? <Waiting what="this page" /> : <>{children}</>;
}
