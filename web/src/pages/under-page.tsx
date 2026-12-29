import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useNavigationType, useSearchParams } from "react-router-dom";
import { WordRows } from "@/components/blocks/board-d";
import { goToFrom } from "@/components/blocks/day-rows";
import { OwnPills } from "@/components/blocks/header-pills";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { type Ways, PageWays } from "@/components/blocks/page-ways";
import { DetailLoader, ListView, PageLinks, usePluginActions } from "@/components/blocks/plugin-kit";
import { useRefresh } from "@/components/blocks/refresh";
import { CardProblem, LeftOut, ReadProblem, TooLong, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Card } from "@/components/ui/card";
import { Said } from "@/components/ui/said";
import { focusPage, nowhere } from "@/lib/focus";
import { useOnce } from "@/lib/once";
import { askedAt, inAddress, lasting, pathOf, placeOf } from "@/lib/paged";
import { getPage } from "@/lib/page-shape";
import { pageApi, tabPath, type PageDoc, type PluginInfo } from "@/lib/plugins";
import { pagePoll } from "@/lib/running";
import { useItemName } from "@/shell/item-name";

// A list under a row of a tab's list, as a page of its own (contract section 4, "A list under a row"): everything that happened to one thing, say. It stands at the tab's address with ?under=<what follows the tab's own address>, so
// the menu stays on the tab, and what is asked is kept beside it as on a tab.

/** Draws a page that belongs under a tool's tab, by the rest of its address. The tab stays the picked one. */
export function UnderPage({ info, tab, under }: { info: PluginInfo; tab: PluginInfo["tabs"][number]; under: string }) {
  const plugin = info.id, source = `${pathOf(tab.source)}/${under}`;
  const [params, setParams] = useSearchParams();
  const at = askedAt(source, params), url = pageApi(plugin, at);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const keyOf = (address: string) => ["plugins", plugin, "page", address];
  const page = useQuery<PageDoc, Error, PageDoc, readonly unknown[]>({ queryKey: keyOf(at), enabled: !!url, retry: false, queryFn: () => getPage(url!), refetchInterval: pagePoll,
    placeholderData: (before, was) => (before?.paged && was?.queryKey[1] === plugin && pathOf(String(was.queryKey[3])) === source ? before : undefined) });
  const doc = page.data, failure = useFailure(at, page);
  const actions = usePluginActions(plugin, () => qc.invalidateQueries({ queryKey: ["plugins", plugin] }));
  const refresh = useRefresh(plugin, keyOf(at), doc);
  const title = doc?.title || tab.label;
  useItemName(doc?.title || "");

  // Opened from a card, it starts at its top; Back and Forward return to their place by themselves (lib/places.ts).
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (how !== "POP") window.scrollTo?.({ top: 0, behavior: "instant" });
    if (nowhere()) focusPage({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const put = (address: string) => setParams(inAddress(address, new URLSearchParams(window.location.search)), { replace: true });
  // "Show it in the list" leads to the page with the row one came from: once that is there, to the row.
  const seek = useRef(false);
  const settled = !!doc && !page.isPlaceholderData;
  useEffect(() => { if (seek.current && settled) { seek.current = false; goToFrom(); } });

  const once = useOnce();
  const [asking, setAsking] = useState<string>();
  const [failed, setFailed] = useState<{ at: string; why: string } | null>(null);
  const inPlace = (open: string) => once(async () => {
    setFailed(null);
    const to = pageApi(plugin, open);
    if (!to) { setFailed({ at, why: "This button opens an address the console does not follow." }); return; }
    if (pathOf(open) !== source) {
      const place = placeOf(info.tabs, open);
      if (place) navigate({ pathname: tabPath(plugin, place.tab), search: place.search });
      else setFailed({ at, why: "This button opens a page that is not here." });
      return;
    }
    const kept = lasting(open, at, [doc?.paged]);
    if (!kept.once) {
      if (askedAt(source, inAddress(kept.address)) === at) { goToFrom(); return; }
      seek.current = true;
      put(kept.address);
      return;
    }
    // Asked once ("Stop", "Try again"): the answer takes the page's place, and the address keeps only what a reload may ask.
    setAsking(open);
    try {
      const got = await getPage(to), key = keyOf(askedAt(source, inAddress(kept.address)));
      // A usual read still on its way began before this answer: it must not take its place.
      await qc.cancelQueries({ queryKey: key, exact: true });
      qc.setQueryData(key, got);
      put(kept.address);
    } catch (e) {
      setFailed({ at, why: e instanceof Error ? e.message : "" });
    } finally {
      setAsking(undefined);
    }
  }, "in place");
  const ways: Ways = { ask: (change) => { const p = new URLSearchParams(window.location.search); change(p); setParams(p, { replace: true }); },
    inPlace, asking, reading: page.isPlaceholderData };

  // The tool's own way back to the tab is the one at the top, in its words.
  const home = tabPath(plugin, tab.key), isBack = useCallback((open?: string) => open === tab.source, [tab.source]);
  const back = doc?.links?.find((l) => isBack(l.open))?.label || `Back to ${tab.label}`;
  const links = useMemo(() => doc?.links?.filter((l) => !isBack(l.open)), [doc, isBack]);
  const toTab = <Link to={home} className="touch-44 inline-flex items-center gap-1 self-start font-medium text-accent hover:underline"><ChevronLeft className="rtl:-scale-x-100 size-4" aria-hidden />{back}</Link>;

  if (!url) return <div className="flex flex-col gap-5">{toTab}<Problem error={new Error("This link opens an address the console does not follow.")} /></div>;
  if (!doc) return (
    <div className="flex flex-col gap-5">
      {toTab}
      {failure ? <Card className="p-5"><CardProblem error={failure} again={page.refetch} asking={page.isFetching} back={() => navigate(home)} to={tab.label} /></Card>
        : <Waiting key={source} what="this page" tool={info.name} />}
    </div>
  );
  return (
    <PageWays.Provider value={ways}>
      <div className="flex flex-col gap-5" data-unread={failure ? "" : undefined} data-testid="under-page">
        <div className="flex flex-col gap-2">
          <PageHead title={title} pills={false} beside extra={doc.head && <OwnPills head={doc.head} run={actions.run} refresh={doc.head.refresh?.reading ? undefined : refresh.button} />}
            sub={<><Said text={doc.line} /><span className="text-caption text-muted">{doc.line && " · "}<bdi>{doc.line ? "from " : "From "}{info.name}{info.answering ? "" : " (not answering just now)"}</bdi></span></>} />
          {toTab}
        </div>
        {refresh.failed}
        {failed?.at === at && <Problem tone="warn" error={new Error(`That did not work. This is still the page from before. ${failed.why}`.trim())} />}
        {!!failure && <ReadProblem error={failure} again={page.refetch} asking={page.isFetching} />}
        <TooLong doc={doc} />
        <LeftOut doc={doc} />
        <PageLinks plugin={plugin} links={links} omittedLinks={doc.omittedLinks} run={actions.run} />
        {doc.kind === "list" ? <WordRows.Provider value><ListView plugin={plugin} doc={doc} run={actions.run} source={at} reading={page.isPlaceholderData} ask={put} boardFirst /></WordRows.Provider>
          : <Card className="p-5"><DetailLoader plugin={plugin} source={at} run={actions.run} back={() => navigate(home)} to={tab.label} /></Card>}
        {actions.panel}
      </div>
    </PageWays.Provider>
  );
}
