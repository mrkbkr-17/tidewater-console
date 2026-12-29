import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useCallback, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { Board } from "@/components/blocks/board";
import { OwnPills } from "@/components/blocks/header-pills";
import { NotHere } from "@/components/blocks/not-here";
import { OpenFrom } from "@/components/blocks/own-place";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { PageWays, usePageAsk, type Ways } from "@/components/blocks/page-ways";
import { DetailLoader, DetailView, ListView, PageLinks, Spinner, SummaryView, usePluginActions } from "@/components/blocks/plugin-kit";
import { useRefresh } from "@/components/blocks/refresh";
import { LeftOut, ReadProblem, TooLong, useFailure, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Said } from "@/components/ui/said";
import { Sheet } from "@/components/ui/sheet";
import { StatusPill } from "@/components/ui/status-pill";
import { busyWords } from "@/lib/busy";
import { askOf } from "@/lib/long-list";
import { boxedNotes, headActions, isNextPage, ownPagePath, sourceAt, type CameFrom } from "@/lib/own-page";
import { getPage } from "@/lib/page-shape";
import { pathOf } from "@/lib/paged";
import { actionVariant, pageApi, tabPath, usePlugins, type PageDoc } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { pagePoll } from "@/lib/running";
import { useTabsNow } from "@/lib/tabs-now";
import { offTools, toolPath, useToolStates } from "@/lib/tool-page";
import { useItemName } from "@/shell/item-name";

// A tool's page that is no tab (contract section 4, "A page without a tab"). It stands under one of the tool's tabs in the
// menu, at an address of its own (lib/own-page.ts). What is asked of it, a search or a page of rows, is in that address too.

const PILL = { ok: "ok", attention: "warn", broken: "crit", idle: "muted" } as const;

/** Draws such a page, and decides what a button on it opens: the next page, or a card on top. */
export function OwnPage() {
  const { plugin = "", tab = "" } = useParams();
  const place = useLocation(), navigate = useNavigate(), qc = useQueryClient();
  const me = useMe(), list = usePlugins(me.data);
  const info = list.data?.plugins.find((p) => p.id === plugin), under = info?.tabs.find((t) => t.key === tab);
  const states = useToolStates(me.data, list.data);
  const settled = !info?.setup_page || !states.isPending || states.fetchStatus === "idle";
  const isOff = !!info?.setup_page && offTools(states.data).has(info.id);

  const asked = usePageAsk(plugin, sourceAt(place.pathname, place.search)), source = asked.source!;
  const url = pageApi(plugin, source);
  const keyOf = (at: string) => ["plugins", plugin, "page", at] as const;
  const page = useQuery<PageDoc, Error, PageDoc, readonly unknown[]>({ queryKey: keyOf(source), enabled: !!url && !!under && settled && !isOff, retry: false,
    queryFn: () => getPage(url!), refetchInterval: pagePoll,
    // Another search, page or pick of the same page: the one before stays on the screen until it is there.
    placeholderData: (before, was) => (was?.queryKey[1] === plugin && pathOf(String(was.queryKey[3])) === pathOf(source) ? before : undefined) });
  // One that could not be read leaves the one before, with the reason over it.
  const last = useRef<PageDoc>(undefined);
  if (page.data) last.current = page.data;
  const sent = page.data ?? last.current, doc = useMemo(() => sent && boxedNotes(sent), [sent]);
  const failure = useFailure(source, page);
  useTabsNow(info, page.isPlaceholderData ? undefined : page.data);
  const actions = usePluginActions(plugin, () => qc.invalidateQueries({ queryKey: ["plugins", plugin] }));
  const refresh = useRefresh(plugin, keyOf(source), doc);
  const title = doc?.title || under?.label || "";
  useItemName(title);

  const [card, setCard] = useState<{ source: string; title: string } | null>(null);
  const [asking, setAsking] = useState<string>();
  const [failed, setFailed] = useState("");
  const came = place.state as CameFrom | null;
  // The newest press wins, and none opens anything once the person has moved on.
  const press = useRef(0), now = useRef({ title, at: "" });
  now.current = { title, at: place.pathname };
  const open = useCallback(async (to: string, name: string) => {
    const mine = ++press.current, from = now.current.at, ask = pageApi(plugin, to);
    if (!ask) return setCard({ source: to, title: name });
    setAsking(to);
    // One that cannot be read says so in its card.
    const next = await qc.fetchQuery({ queryKey: keyOf(to), queryFn: () => getPage(ask), retry: false }).catch(() => null);
    if (mine !== press.current || now.current.at !== from) return;
    setAsking(undefined);
    if (next && isNextPage(next)) navigate(ownPagePath(plugin, tab, to)!, { state: { before: now.current.title } satisfies CameFrom });
    else setCard({ source: to, title: name });
  }, [plugin, tab, navigate, qc]); // eslint-disable-line react-hooks/exhaustive-deps

  const ways: Ways = {
    asking, reading: page.isPlaceholderData || asked.typing,
    ask: (change) => {
      const p = new URLSearchParams(window.location.search);
      change(p);
      navigate({ pathname: place.pathname, search: p.toString() }, { replace: true, state: place.state });
    },
    inPlace: (to) => {
      setFailed("");
      const at = ownPagePath(plugin, tab, to), ask = pageApi(plugin, to);
      if (!at || !ask) return setFailed("This button opens an address the console does not follow.");
      // Another place is this page's new address; "read again" (?fresh=1) is asked once and kept where the page is.
      if (!askOf(to).has("fresh")) return navigate(at, { replace: pathOf(to) === pathOf(source), state: place.state });
      setAsking(to);
      void getPage(ask).then((d) => { qc.setQueryData(keyOf(source), d); }, (e: unknown) => setFailed(e instanceof Error ? e.message : "")).finally(() => setAsking(undefined));
    },
  };

  if (list.isLoading || me.isLoading) return <Loading what="the page" />;
  if (list.error && !list.data) return <ReadProblem error={list.error} again={list.refetch} asking={list.isFetching} />;
  if (!info || !under) return <NotHere list={list.data} plugin={info ? "" : plugin} tool={info} gone="This tool's page is not here (it may have been removed)." />;
  if (!settled) return <Loading what="the page" />;
  if (isOff) return <Navigate to={toolPath(info.id)} replace />;

  const busy = busyWords(doc);
  // Opened by a link there is no step to go back to: the tool's own way back, or the tab.
  const own = doc?.links?.find((l) => l.key === "back" && l.open), up = own && ownPagePath(plugin, tab, own.open!);
  const back = came?.before ? { label: `Back to ${came.before}`, go: () => navigate(-1) }
    : own && up ? { label: own.label, go: () => navigate(up, { replace: true }) } : { label: `Back to ${under.label}`, go: () => navigate(tabPath(plugin, tab), { replace: true }) };
  const links = doc?.links?.filter((l) => l !== own && !(doc.long && l.key?.startsWith("long-")));
  // Two things side by side say what the facts say for an older console.
  const facts = doc?.board?.some((r) => r.panels.some((p) => p.kind === "compare")) ? [] : doc?.facts;
  const rest = doc?.kind === "detail" && (facts?.length || links?.length || doc.actions?.length || doc.charts?.length || doc.details || doc.omittedLinks || !doc.board?.length);
  const run = actions.run;
  return (
    <PageWays.Provider value={ways}>
    <OpenFrom.Provider value={open}>
    <div className="flex flex-col gap-5" data-unread={failure ? "" : undefined} aria-busy={!!asking || undefined} data-testid="own-page">
      <div className="flex flex-col gap-2">
        <PageHead title={title} pills={false} beside sub={doc && <><Said text={doc.line} /><span className="text-caption">{doc.line && " · "}<bdi>{doc.line ? "from " : "From "}{info.name}{info.answering ? "" : " (not answering just now)"}</bdi></span></>}
          extra={doc && <>
            {busy ? <StatusPill tone={PILL[doc.tone || "attention"]}>{busy}</StatusPill> : doc.kind === "detail" && doc.status && <StatusPill tone={PILL[doc.tone || "idle"]}>{doc.status}</StatusPill>}
            {doc.head && <OwnPills head={doc.head} run={run} refresh={refresh.button} />}
          </>}
          actions={doc && doc.kind !== "detail" && headActions(doc).length ? <>{headActions(doc).map((a) => (
            <Button key={a.key} variant={actionVariant(a, a.primary ? "primary" : "default")} disabled={!!busy} onClick={() => run(a, { source })}>{busy && <Spinner />}{a.label}</Button>
          ))}</> : undefined} />
        <button type="button" onClick={back.go} className="touch-44 inline-flex items-center gap-1 self-start font-medium text-accent hover:underline">
          <ChevronLeft className="rtl:-scale-x-100 size-4" aria-hidden />{back.label}
        </button>
      </div>
      {!url && <Problem error={new Error("This page has an address the console does not follow.")} />}
      {refresh.failed}
      {failed && <Problem tone="warn" error={new Error(`That did not work. This is still the page from before. ${failed}`)} />}
      {!!failure && <ReadProblem error={failure} again={page.refetch} asking={page.isFetching} />}
      {url && !doc && !failure && <Waiting what="the page" tool={info.name} />}
      {doc && <><TooLong doc={doc} /><LeftOut doc={doc} /></>}
      {doc && doc.kind !== "detail" && <PageLinks plugin={plugin} links={links} omittedLinks={doc.omittedLinks} run={run} />}
      {doc?.kind === "list" && <ListView plugin={plugin} doc={doc} run={run} source={source} reading={page.isPlaceholderData} />}
      {doc?.kind === "summary" && <SummaryView doc={doc} plugin={plugin} pluginName={info.name} run={run} />}
      {doc?.kind === "detail" && !!doc.board?.length && <Board rows={doc.board} plugin={plugin} run={(a) => run(a, { source })} onOpen={open} />}
      {rest && <Card className="p-5"><DetailView plugin={plugin} source={source} run={run}
        doc={{ ...doc, title, facts, links, board: undefined, history: doc.board?.length ? [] : doc.history, status: "", busy: undefined, example: false, leftOut: undefined, tooLong: undefined }} /></Card>}
      {doc && !["list", "summary", "detail"].includes(doc.kind) && <Card className="p-5"><DetailLoader plugin={plugin} source={source} run={run} back={back.go} to={under.label} /></Card>}
      <Sheet open={!!card} onOpenChange={(o) => !o && setCard(null)} title={card?.title || ""}>
        {card && <DetailLoader key={card.source} plugin={plugin} source={card.source} run={(a, f) => { setCard(null); run(a, f); }} back={() => setCard(null)} to={title} />}
      </Sheet>
      {actions.panel}
    </div>
    </OpenFrom.Provider>
    </PageWays.Provider>
  );
}
