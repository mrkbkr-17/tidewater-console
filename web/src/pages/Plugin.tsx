import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Said } from "@/components/ui/said";
import { Loading, PageHead, Problem } from "@/components/blocks/page-head";
import { LeftOut, ReadProblem, TooLong, useFailure, Waiting } from "@/components/blocks/tool-read";
import { NotHere } from "@/components/blocks/not-here";
import { offTools, toolPath, useToolStates } from "@/lib/tool-page";
import { SlowLink } from "@/pages/slow/SlowLink";
import { WeekSection } from "@/pages/busy-hours/WeekSection";
import { tally } from "@/components/blocks/dashboard";
import { HeaderPills, OwnPills } from "@/components/blocks/header-pills";
import { overviewTab } from "@/components/blocks/needs-count";
import { QuestionsSheet } from "@/components/blocks/queue-parts";
import { ChatView } from "@/components/blocks/chat";
import { DetailLoader, FormView, ListView, opensPages, SummaryView, DetailView, PageLinks, PluginNeedItem, SetupStepButton, usePluginActions } from "@/components/blocks/plugin-kit";
import { ItemPage } from "@/components/blocks/item-page";
import { listRows } from "@/components/blocks/list-search";
import { CatalogView } from "@/components/blocks/catalog-view";
import { CostsView } from "@/components/blocks/costs-view";
import { MonthReport } from "@/components/blocks/month-report";
import { OwnLists } from "@/components/blocks/own-lists";
import { QueryView } from "@/components/blocks/query-view";
import { useRefresh } from "@/components/blocks/refresh";
import { PageWays, useInPlace, usePageAsk } from "@/components/blocks/page-ways";
import { PageViews } from "@/components/blocks/page-views";
import { PERIOD_PARAM, PeriodSwitch, withPeriod } from "@/components/blocks/period-switch";
import { TimesTab } from "@/components/blocks/times-tab";
import { useToolOff } from "@/components/blocks/tool-off";
import { DisplayPage } from "@/components/blocks/display-page";
import { DISPLAY_PARAM, DISPLAY_POLL, isDisplay } from "@/lib/display";
import { focusPage, nowhere } from "@/lib/focus";
import { headActions } from "@/lib/own-page";
import { getPage } from "@/lib/page-shape";
import { askedAt, inAddress, knownTo, pathOf, settled as settledAt, UNDER_PARAM } from "@/lib/paged";
import { apart } from "@/lib/own-lists";
import { withoutOldNeeds } from "@/lib/needs-first";
import { NotAnswering, ToolNeeds } from "@/pages/home/ToolNeeds";
import { ApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { UnderPage } from "@/pages/under-page";
import { PART, partPath, partSource } from "@/lib/page-part";
import { hasDays } from "@/lib/day-timeline";
import { askOf } from "@/lib/long-list";
import { viewsOf } from "@/lib/page-views";
import { useTabsNow } from "@/lib/tabs-now";
import { timesLink } from "@/lib/times";
import { withExample } from "@/lib/why-slow";
import { actionVariant, pageApi, tabPath, usePluginNeeds, usePlugins, type ChatDoc, type PageDoc, type PageViews as Views } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { useItemName } from "@/shell/item-name";
import { busyWords } from "@/lib/busy";
import { pagePoll } from "@/lib/running";
import { Spinner } from "@/components/blocks/plugin-kit";

/**
 * A plug-in's tab (console plug-ins contract v1): its page comes as data of one kind (PageKind in lib/plugins.ts) and is drawn with
 * the console's own parts, so it looks like every other page. Changes go plan, confirm, apply in the pop-up card.
 */
export function PluginPage() {
  const { plugin = "", tab = "" } = useParams();
  const under = useSearchParams()[0].get(UNDER_PARAM), me = useMe(), list = usePlugins(me.data);
  const info = list.data?.plugins.find((p) => p.id === plugin), t = info?.tabs.find((x) => x.key === tab);
  // A list under a row of this tab's list is a page of its own (under-page.tsx); an address of a tab that is not there is the tab's to answer.
  if (under && (list.isLoading || me.isLoading)) return <Loading what="the page" />;
  return under && info && t ? <UnderPage key={`${plugin} ${t.key} ${under}`} info={info} tab={t} under={under} /> : <TabPage />;
}

function TabPage() {
  const { plugin = "", tab = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const asked = params.get(DISPLAY_PARAM) === "1";
  const me = useMe();
  const list = usePlugins(me.data);
  const info = list.data?.plugins.find((p) => p.id === plugin);
  // A tool that is off is asked for none of its pages (contract section 5, "Off"); one that did not say is asked as before.
  const states = useToolStates(me.data, list.data);
  const settled = !info?.setup_page || !states.isPending || states.fetchStatus === "idle";
  const isOff = !!info?.setup_page && offTools(states.data).has(info.id);
  const period = params.get(PERIOD_PARAM);
  const ownTab = info?.tabs.find((x) => x.key === tab);
  // A tab may hold more than one page (contract section 4, "Several pages in one tab"): the address says which one is drawn.
  const part = params.get(PART);
  const shownTab = useMemo(() => ownTab && { ...ownTab, source: partSource(ownTab.source, part) }, [ownTab, part]);
  // The page asked for one period is a page of its own: its address is what it is kept under, read again and changed by.
  const t = useMemo(() => shownTab && { ...shownTab, source: withPeriod(shownTab.source, period) }, [shownTab, period]);
  // A list in pages keeps what is asked in the address (lib/paged.ts); every other page is asked as its tab says.
  const at = t && withExample(askedAt(t.source, params), info, params);
  // A long list is asked for with the words of this page's address (contract section 4, "Long lists").
  const ask = usePageAsk(plugin, at);
  const url = ask.source ? pageApi(plugin, ask.source) : null;
  const qc = useQueryClient();
  const keyOf = (source?: string) => ["plugins", plugin, "page", source];
  const queryKey = keyOf(ask.source);
  const page = useQuery<PageDoc, Error, PageDoc, readonly unknown[]>({ queryKey, enabled: !!url && settled && !isOff, retry: false,
    // Another period of the same page, or another part of the same list (`paged` or `long`): the one before stays on the screen until it is there.
    placeholderData: (before, was) => (shownTab && was?.queryKey[1] === plugin && before?.periods && before.periods.some((p) => withPeriod(shownTab.source, p) === was.queryKey[3])
      || (shownTab && was?.queryKey[1] === plugin && was.queryKey[3] === shownTab.source && before?.periods)
      || ((before?.paged || ask.long) && was?.queryKey[1] === plugin && pathOf(String(was.queryKey[3])) === pathOf(ask.source || "")) ? before : undefined),
    queryFn: () => getPage(url!), refetchInterval: (q) => {
      const soon = pagePoll(q);
      return isDisplay(q.state.data, asked) ? Math.min(soon || DISPLAY_POLL, DISPLAY_POLL) : soon;
    } });
  // A page with no title goes by its tab's name everywhere on it: a list's card and search box had none.
  const label = t?.label;
  const last = useRef<{ of: string; doc: PageDoc } | null>(null), of = `${plugin} ${t?.source}`;
  if (page.data) last.current = { of, doc: page.data };
  // A page of a long list that could not be read leaves the one before, with the reason over it.
  const read = page.data ?? (ask.long && last.current?.of === of ? last.current.doc : undefined);
  const doc = useMemo(() => read && (read.title || !label ? read : { ...read, title: label }), [read, label]);
  useEffect(() => { if (page.data && !page.isPlaceholderData) ask.learn(page.data); }); // says so only when there is a new word
  // A link of Needs you or the search has the list's words as the tool wrote them: they go where this list reads them.
  const paged = page.isPlaceholderData ? undefined : page.data?.paged;
  useEffect(() => {
    const next = paged && settledAt(paged, params);
    if (next) setParams(next, { replace: true });
  }, [paged, params, setParams]);
  const ways = useInPlace(plugin, ask, keyOf);
  // The second row of tabs stays while the page picked in it is on its way.
  const rowOf = `${plugin} ${tab}`, rowWas = useRef<{ of: string; views: Views }>({ of: rowOf, views: { items: [] } });
  if (doc) rowWas.current = { of: rowOf, views: { label: doc.views?.label, items: viewsOf(doc, ask.source || "", info?.tabs || []) } };
  const views = rowWas.current.of === rowOf ? rowWas.current.views : undefined;
  // A page with no tab of its own is named after the tab in the breadcrumb.
  useItemName(doc && ownTab && pathOf(ask.source || "") !== pathOf(ownTab.source) ? doc.title : "");
  /** A button of a list in pages that asks this same list another question puts it in the address; with no question of its own it reads again. */
  const inPlace = (open: string) => {
    const paged = page.data?.paged, known = paged && pathOf(open) === pathOf(ask.source || "") ? knownTo(paged, open) : false;
    if (!known) {
      // A word of its own (?fresh=1) goes with the search and the page shown now.
      if (!paged || pathOf(open) !== pathOf(ask.source || "")) return ways.inPlace(open);
      const all = askOf(ask.source!);
      askOf(open).forEach((v, k) => all.set(k, v));
      return ways.inPlace(`${pathOf(open)}?${all}`);
    }
    if (known === "again") return void page.refetch();
    setParams(inAddress(open, new URLSearchParams(window.location.search)));
    const rows = document.querySelector("main .list-cards");
    if (rows && rows.getBoundingClientRect().top > window.innerHeight * 0.6) rows.scrollIntoView?.({ block: "start" });
  };
  useTabsNow(info, page.isPlaceholderData ? undefined : page.data);
  const actions = usePluginActions(plugin, () => qc.invalidateQueries({ queryKey: ["plugins", plugin] }));
  const refresh = useRefresh(plugin, queryKey, doc);
  const off = useToolOff(info, doc);
  const failure = useFailure(at || "", page);
  const listFailure = useFailure("list", list);
  // "N needs you" beside the title opens what it counts: the page's own count this tool's items, the
  // console's count every tool's. A tool that lists none counts something on the page itself, so its count opens nothing.
  const needs = usePluginNeeds(me.data);
  const [asking, setAsking] = useState(false);
  const listed = !needs.data || !!needs.error || needs.data.not_answering?.includes(info?.name || "") || needs.data.starting?.includes(info?.name || "") || needs.data.items?.some((n) => n.plugin === plugin);
  const openNeeds = () => { setAsking(true); void needs.refetch(); };

  // A page that cannot be read may be a tool that has just been removed: the list is read again at once, not in a minute.
  const failedAt = page.errorUpdateCount;
  useEffect(() => { if (failedAt) void qc.invalidateQueries({ queryKey: ["plugins"], exact: true }); }, [failedAt, qc]);

  const place = useLocation();
  const drawn = !!doc;
  // The button that led to another page of the tab went with the page before.
  const partWas = useRef(part);
  useEffect(() => {
    if (!drawn || partWas.current === part) return;
    partWas.current = part;
    if (nowhere()) focusPage({ preventScroll: true });
  }, [drawn, part]);

  // Out of display mode the pressed button goes away: the keyboard then starts at the page.
  const display = isDisplay(page.data, asked);
  const pressed = useRef(false);
  useEffect(() => {
    if (pressed.current && nowhere()) focusPage();
    pressed.current = false;
  }, [display]);

  // A row of a list that asks for it is a page of its own, in the list's place (contract section 4, "One row as a page of its own").
  const openKey = params.get("open");
  const main = useMemo(() => doc && apart(doc, openKey), [doc, openKey]);
  const shown = useMemo(() => doc && withoutOldNeeds(doc), [doc]);
  const item = useMemo(() => (openKey && opensPages(doc) ? listRows(doc).find((r) => r.key === openKey && r.open) : undefined), [doc, openKey]);
  // Back in the list the pressed button is gone: the keyboard then starts at the page.
  const wasItem = useRef(false);
  useEffect(() => {
    if (wasItem.current && !item && nowhere()) focusPage({ preventScroll: true });
    wasItem.current = !!item;
  }, [item]);

  // The tool list could not be read: say so, rather than "not plugged in".
  if (!!listFailure && !list.data) return <ReadProblem error={listFailure} again={list.refetch} asking={list.isFetching} />;
  if (list.isLoading || me.isLoading) return <Loading what="the page" />;
  // The tab has another key now: the old address leads to it, with what stood behind it.
  const moved = info && !t ? info.tabs.find((x) => Array.isArray(x.was) && x.was.includes(tab)) : undefined;
  if (info && moved) return <Navigate to={`${tabPath(info.id, moved.key)}${place.search}${place.hash}`} replace />;
  if (!info || !t) {
    return <NotHere list={list.data} plugin={info ? "" : plugin} tool={info}
      gone={info ? `${info.name} has no such page (it may have been removed).`
        : "This tool's page is not plugged in (it may have been removed)."} />;
  }
  // A tool with a page of its own that is not on has nothing on its tabs yet: its own page instead.
  if (!settled) return <Loading what="the page" />;
  if (isOff) return <Navigate to={toolPath(info.id)} replace />;
  if (doc && display) {
    // A page that always asks for display mode has no other view to go back to: leaving it goes Home.
    const leave = () => {
      if (doc.layout === "display") return navigate("/");
      pressed.current = true;
      setParams((old) => { const p = new URLSearchParams(old); p.delete(DISPLAY_PARAM); return p; }, { replace: true });
    };
    return (
      <DisplayPage title={doc.title} from={`${info.name}${info.answering ? "" : " (not answering just now)"}`} updatedAt={page.dataUpdatedAt} onLeave={leave}>
        {!!failure && <ReadProblem error={failure} again={page.refetch} asking={page.isFetching} />}
        <TooLong doc={doc} />
        <div data-unread={failure ? "" : undefined}>
          <SummaryView doc={{ ...doc, layout: "display" }} plugin={plugin} pluginName={info.name} run={actions.run} />
        </div>
        {actions.panel}
      </DisplayPage>
    );
  }
  // Off: the same on every tab. What was read before stays while it is off for now, and its page has some.
  if (off?.box && (doc || failure)) return (
    <div className="flex flex-col gap-5">
      <PageHead title={doc?.title || t.label} pills={false} extra={<HeaderPills openNeeds={openNeeds} />} sub={off.line} actions={off.button} />
      {off.problem}
      {doc && <PageLinks plugin={plugin} links={doc.links} omittedLinks={doc.omittedLinks} run={actions.run} />}
      {off.box}
      {actions.panel}
      <QuestionsSheet open={asking} onOpenChange={setAsking} title="Needs you" pluginName={info.name}
        renderNeed={(n) => <PluginNeedItem need={n} onAnswered={() => void qc.invalidateQueries({ queryKey: ["plugins", plugin] })} />} />
    </div>
  );
  // The Costs pages have a header of their own, and read more than one of the tool's screens (contract costs-1): they say themselves what could not be read.
  if (doc?.kind === "costs") return (
    <div className="flex flex-col gap-5" data-unread={failure ? "" : undefined}>
      <CostsView info={info} source={t.source} showPlan={actions.showPlan} />
      {actions.panel}
    </div>
  );
  // The Catalog's page has its own header too, and reads its list and each thing itself (contract catalog-1).
  if (doc?.kind === "catalog") return <CatalogView info={info} />;
  if (doc && item) return (
    <div className="flex flex-col gap-5" data-unread={failure ? "" : undefined}>
      {!!failure && <ReadProblem error={failure} again={page.refetch} asking={page.isFetching} />}
      <ItemPage key={item.key} plugin={plugin} list={doc} r={item} run={actions.run} source={t.source} />
      {actions.panel}
    </div>
  );
  const month = doc?.month_report && !off && <MonthReport plugin={plugin} name={info.name} source={doc.month_report.source} />;
  // Its page of on and off times is drawn on the tab itself, unless the address opens a row of the tab's own list.
  const times = off ? undefined : timesLink(doc);
  if (doc && times && !(openKey && listRows(doc).some((r) => r.key === openKey))) return (
    <TimesTab key={t.source} plugin={plugin} name={info.name} source={t.source} tab={doc} link={times} run={actions.run} openNeeds={listed ? openNeeds : undefined}
      problem={!!failure && <ReadProblem error={failure} again={page.refetch} asking={page.isFetching} />}>
      {actions.panel}
      <QuestionsSheet open={asking} onOpenChange={setAsking} title="Needs you" plugin={doc.head ? plugin : undefined} pluginName={info.name}
        renderNeed={(n) => <PluginNeedItem need={n} onAnswered={() => void qc.invalidateQueries({ queryKey: ["plugins", plugin] })} />} />
    </TimesTab>
  );
  // Needs you at the top (contract section 4, "Needs you first"). A tool that does not answer has no list to trust: a card says so, over what was read before.
  // With nothing read before, nobody knows whether the tool sends the word, so its overview says it the same way. A refusal is an answer.
  const first = doc?.kind === "summary" && !off ? doc.needs_first : undefined;
  const refused = failure instanceof ApiError && failure.status >= 400 && failure.status < 500;
  const down = info.answering === false && !off && (doc ? !!first : !!failure && !refused && t.key === overviewTab(info)?.key);
  const busy = busyWords(doc);
  const looks = tally(doc?.checks || []).bad;
  const by = <span className="text-caption text-muted">{doc?.line && " · "}<bdi>{doc?.line ? "from " : "From "}{info.name}{info.answering ? "" : " (not answering just now)"}</bdi></span>;
  const to = (open: string) => partPath(plugin, ownTab!, t.source, open);
  const own = { ask: ways.ask, inPlace, to, asking: ways.asking, reading: page.isPlaceholderData || ask.typing };
  // The pages a long list sends as buttons for a console that cannot page it.
  // Nor the links to the pages that stand in the second row of tabs.
  const inViews = new Set((doc?.views?.items || []).map((v) => v.open));
  // And the links to the other days, where the timeline has its own switch for them.
  const days = hasDays(doc);
  const links = doc?.links?.filter((l) => !(doc.long && l.key?.startsWith("long-")) && !(days && l.key?.startsWith("day-")) && !l.key?.startsWith("view-") && !(l.in_place && l.open && inViews.has(l.open)));
  const week = off ? null : <WeekSection info={info} tab={tab} actions={actions} />;
  return (
    <PageWays.Provider value={own}>
    <div className="flex flex-col gap-5" data-unread={failure ? "" : undefined}>
      {views && !off && <PageViews plugin={plugin} tab={tab} tabs={info.tabs} views={views} at={ask.source!} />}
      <PageHead title={doc?.title || t.label} pills={false} beside={doc?.kind === "list"} extra={doc?.head ? <OwnPills head={doc.head} run={actions.run} refresh={refresh.button} look={looks} openNeeds={listed ? openNeeds : undefined} listed={!!first} /> : <HeaderPills look={looks > 0} openNeeds={openNeeds} listed={!!first} />} sub={off ? off.line : doc?.headline ? <span className="text-caption text-muted">From {info.name}{info.answering ? "" : " (not answering just now)"}</span> : <><Said text={doc?.line} />{by}</>}
        actions={off ? off.button : doc && doc.kind !== "detail" && headActions(doc).length ? <>{headActions(doc).map((a) => (
          <Button key={a.key} variant={actionVariant(a, a.primary ? "primary" : "default")} disabled={!!busy} aria-busy={!!busy || undefined}
            title={busy ? `${busy}: waits until it settles` : undefined} onClick={() => actions.run(a, { source: at! })}>{busy && <Spinner />}{a.label}</Button>
        ))}</> : undefined} />
      {!url && <Problem error={new Error("This tab opens an address the console does not follow.")} />}
      {off?.problem}
      {refresh.failed}
      {ways.failed}
      {down ? <NotAnswering info={info} at={doc && page.dataUpdatedAt} /> : !!failure && <ReadProblem error={failure} again={page.refetch} asking={page.isFetching} />}
      {first && !down && <ToolNeeds info={info} first={first} look={looks > 0 || ["attention", "broken"].includes(doc?.head?.check?.tone || "")} onAnswered={() => void qc.invalidateQueries({ queryKey: ["plugins", plugin] })} />}
      {url && !doc && !failure && <Waiting key={t.source} what={t.label} tool={info.name} />}
      {doc && doc.kind !== "detail" && <TooLong doc={doc} />}
      {/* A summary and a detail say it themselves, where they know whether anything is left to draw. */}
      {doc && doc.kind !== "detail" && doc.kind !== "summary" && <LeftOut doc={doc} />}
      {doc?.setup_step && doc.kind !== "detail" && <SetupStepButton plugin={plugin} step={doc.setup_step} />}
      {doc && doc.kind !== "detail" && <PageLinks plugin={plugin} links={links} omittedLinks={doc.omittedLinks} run={actions.run} />}
      {doc && <PeriodSwitch doc={doc} asked={period} pick={(p) => setParams((old) => { const q = new URLSearchParams(old); q.set(PERIOD_PARAM, p); return q; }, { replace: true })} />}
      {doc && !off && <SlowLink info={info} tab={tab} />}
      {doc?.kind === "chat" && <ChatView doc={doc as unknown as ChatDoc} plugin={plugin} tab={tab} pluginName={info.name} />}
      {doc?.kind === "summary" && <div className={cn(down && "opacity-50")} data-old={down ? "" : undefined}><SummaryView doc={shown!} plugin={plugin} pluginName={info.name} run={actions.run} ranked={week} /></div>}
      {/* After what a page shows; before a list, which can be long. */}
      {month}
      {doc?.kind === "list" && <ListView key={shownTab!.source} plugin={plugin} doc={main!} run={actions.run} source={at} reading={page.isPlaceholderData}
        ask={(address) => setParams(inAddress(address, new URLSearchParams(window.location.search)), { replace: true })} />}
      {doc && !off && <OwnLists plugin={plugin} lists={doc.own_lists} run={actions.run} />}
      {doc?.kind === "detail" && <Card className="p-5"><DetailView doc={doc} run={actions.run} plugin={plugin} source={t.source} /></Card>}
      {doc?.kind === "files" && <Card className="p-5"><DetailLoader plugin={plugin} source={t.source} run={actions.run} back={() => navigate("/")} to="Home" /></Card>}
      {doc?.kind === "query" && !off && <QueryView key={`${plugin} ${tab}`} doc={doc} plugin={plugin} tab={tab} source={t.source} run={actions.run} />}
      {doc?.kind === "form" && (
        <Card className="max-w-[640px] p-5">
          <FormView doc={{ ...doc, line: undefined }} busy={actions.planning} problems={actions.problems}
            // A refusal that names no field stays in the open card, not here.
            refused={Object.keys(actions.problems).length ? actions.refused : 0}
            draft={`page ${plugin} ${t.source}`}
            onSubmit={(fields) => actions.planFor(doc.title, { ...(doc.submit?.plan || {}), fields }, `page ${plugin} ${t.source}`)} />
        </Card>
      )}
      {doc && doc.kind !== "summary" && week}
      {actions.panel}
      <QuestionsSheet open={asking} onOpenChange={setAsking} title="Needs you" plugin={doc?.head ? plugin : undefined} pluginName={info.name}
        renderNeed={(n) => <PluginNeedItem need={n} onAnswered={() => void qc.invalidateQueries({ queryKey: ["plugins", plugin] })} />} />
    </div>
    </PageWays.Provider>
  );
}
