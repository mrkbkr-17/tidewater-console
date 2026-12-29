import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { Button } from "@/components/ui/button";
import { useOnce } from "@/lib/once";
import { getPage } from "@/lib/page-shape";
import { pageApi, type PageDoc } from "@/lib/plugins";

// The Refresh button beside a page's "As of" pill (contract section 4, "Refresh"). One press asks
// the tool for `head.refresh.source` and puts the answer in the page's place: no card, no question, no words when it worked, as the
// pill's new time says it. A press that fails leaves the page as it was and says so in one line.

/** `button` for the page's header and `failed`, the line under it; both null when the page has no Refresh. `queryKey` is where the
 *  page is kept, so a press still under way when the person opens another tab lands on the page it was made for. */
export function useRefresh(plugin: string, queryKey: readonly unknown[], doc?: PageDoc): { button: ReactNode; failed: ReactNode } {
  const qc = useQueryClient();
  const once = useOnce();
  const at = JSON.stringify(queryKey);
  const [asking, setAsking] = useState<string[]>([]);
  const [failure, setFailure] = useState<{ at: string; asOf?: string; why: string } | null>(null);
  const refresh = doc?.head?.refresh;
  const url = refresh ? pageApi(plugin, refresh.source) : null;   // the same tool's pages only
  if (!refresh || !url) return { button: null, failed: null };

  const asOf = doc?.head?.fresh?.text;
  const busy = asking.includes(at);
  const press = () => once(async () => {
    setFailure(null);
    setAsking((a) => [...a, at]);
    try {
      const page = await getPage(url);
      // A usual read still on its way began before this answer: it must not take its place.
      await qc.cancelQueries({ queryKey, exact: true });
      qc.setQueryData(queryKey, page);
    } catch (e) {
      setFailure({ at, asOf, why: e instanceof Error ? e.message : "" });
    } finally {
      setAsking((a) => a.filter((x) => x !== at));
    }
  }, at);
  // The line goes with the next press, or once the page is from another time: it is then no longer the old one.
  const failed = failure && failure.at === at && failure.asOf === asOf
    ? <Problem tone="warn" error={new Error(`Refresh did not work. This is still the earlier page. ${failure.why}`.trim())} /> : null;
  return {
    failed,
    // Never `disabled` while it asks: that would take the keyboard's place away. A press meanwhile does nothing (useOnce).
    button: <Button type="button" size="sm" data-testid="refresh" onClick={press} aria-disabled={busy || undefined} aria-busy={busy || undefined}>
      {busy && <Spinner />}{refresh.label}</Button>,
  };
}
