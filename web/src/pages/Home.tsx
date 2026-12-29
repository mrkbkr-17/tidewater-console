import { useQueries } from "@tanstack/react-query";
import { Bell, Boxes, HeartPulse, PlugZap, SlidersHorizontal } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { StatusPill } from "@/components/ui/status-pill";
import { NoData } from "@/components/blocks/no-data";
import { Empty, Loading, PageHead } from "@/components/blocks/page-head";
import { LOOK } from "@/components/blocks/header-pills";
import { overviewTab, useNeedsCount } from "@/components/blocks/needs-count";
import { Kpi } from "@/components/blocks/tiles";
import { onStored } from "@/lib/stored";
import { ActivityCard, ChecksCard, tally } from "@/components/blocks/dashboard";
import { StatusBox, useNowTone } from "@/components/blocks/status-box";
import { ADD_TOOLS, ToolCatalog, toolState, useCatalog, type CatalogTool } from "@/components/blocks/tool-catalog";
import { arrange, changeLayout, CustomizeHome, headOf, LAYOUT_KEY, loadLayout, type HomeCard, type Layout } from "@/components/blocks/home-layout";
import { because, type Again, CardFailed, CardWaiting, leftOutOf, useFailure, useFailures } from "@/components/blocks/tool-read";
import { Timeline24, type Lane } from "@/components/blocks/timeline";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ApiError } from "@/lib/api";
import { costsHome, IDLE_SCREEN } from "@/lib/costs-home";
import { getPage, UNREADABLE } from "@/lib/page-shape";
import {
  NOT_SET_UP, pageApi, waitingTools, usePluginAgents, usePluginNeeds, usePluginNow, usePlugins, toolCount,
  type PageDoc, type PluginInfo,
} from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { PartBoundary } from "@/shell/ErrorBoundary";
import { cn } from "@/lib/utils";
import { useWakes } from "@/lib/wake";
import { OFF_FOR_NOW, useAccounts, usePaused } from "./aws-connection";
import { useSetupLeft, type SetupLeft } from "./first-run/state";
import { W } from "./first-run/words";
import { programOf } from "@/lib/tool-program";
import { programs } from "./setup/install/words";
import { leftAt } from "./setup/order/later";
import { putOff, sameTool, useOrder } from "./setup/order/state";
import { useMailTo } from "./setup/order/LastPart";
import { useOpenTidewater } from "./setup/end";
import { keptNow } from "./setup/kept";
import { PAGES } from "./setup/budget/state";
import { E, O } from "./setup/order/words";
import { TO_SIGN_IN } from "./sign-in/state";
import { listedId, listedTools, offTools, toolPath, useToolStates } from "@/lib/tool-page";
import { T } from "./tool-page/words";
import { BeTold, NotTold } from "./tell-me/HomeTell";
import { HomeAccount, mainAccount } from "./home/HomeAccount";
import { AllClear, NeedsCard } from "./home/NeedsCard";
import { NEW_TOOLS, newTools, NewTools } from "./home/NewTools";
import { heroOf, ToolCard } from "./home/ToolCard";
import { HomeWeek } from "./week/HomeWeek";
import { firstName } from "@/lib/person";

/** The admin account is nobody's name, so it is only welcomed; people who sign in with AWS are greeted by first name, when AWS sent one. */
function greeting(name?: string, adminAccount = false) {
  if (adminAccount) return "Welcome";
  const h = new Date().getHours();
  const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  const first = firstName(name);
  return first ? `${part}, ${first}` : part;
}

/** Each plugged-in tool's overview: its first summary tab, read through the console like any page. */
export function useOverviews(plugins: PluginInfo[]) {
  // A tool that claims Home's lead names its overview tab (manifest home.lead); else its first summary tab.
  const tabs = plugins.map((p) => ({ p, tab: overviewTab(p) }));
  const results = useQueries({
    queries: tabs.map(({ p, tab }) => ({
      queryKey: ["plugins", p.id, "page", tab?.source],
      enabled: !!tab, retry: false, refetchInterval: 60_000,
      queryFn: ({ signal }) => getPage(pageApi(p.id, tab!.source)!, { left: signal }),
    })),
  });
  // A failure stays on the card while the tool is asked again, instead of going back to "Loading" every minute.
  const failures = useFailures(tabs.map(({ p, tab }, i) => ({ key: `${p.id} ${tab?.source}`, error: results[i]?.error, data: results[i]?.data })));
  return tabs.map(({ p, tab }, i) => ({ plugin: p, tab, doc: results[i]?.data as PageDoc | undefined, failed: failures[i] || undefined,
    again: ((how) => results[i]?.refetch(how)) as Again, asking: !!results[i]?.isFetching }));
}

/** Costs answers in its own contract: its card is made here from the screens the Costs pages read (lib/costs-home.ts). Who is refused by the tool
 *  sees no amount, not even one read before. */
function useCostsCards(overviews: ReturnType<typeof useOverviews>): ReturnType<typeof useOverviews> {
  const at = overviews.filter((o) => o.doc?.kind === "costs");
  const idle = useQueries({ queries: at.map(({ plugin }) => ({
    queryKey: ["plugins", plugin.id, "page", IDLE_SCREEN], retry: false, refetchInterval: 60_000,
    queryFn: ({ signal }: { signal: AbortSignal }) => getPage(pageApi(plugin.id, IDLE_SCREEN)!, { left: signal }),
  })) });
  return overviews.map((o) => {
    const i = at.indexOf(o);
    if (i < 0) return o;
    const refusal = [o.failed, idle[i]?.error].find((e) => e instanceof ApiError && (e.status === 401 || e.status === 403));
    if (refusal) return { ...o, doc: undefined, failed: refusal };
    const doc = costsHome(o.doc?.answer, (idle[i]?.data as PageDoc | undefined)?.answer,
      { idleFailed: !!idle[i]?.error, trouble: o.failed ? `Its numbers could not be read just now.${because(o.failed)}` : "" });
    return { ...o, doc, failed: doc ? undefined : o.failed || new Error(UNREADABLE) };
  });
}

/** Home the first time (nothing is set up yet): every tool with the way to its own page. */
function FirstHome({ name, tools, plugins }: { name?: string; tools: CatalogTool[]; plugins: PluginInfo[] }) {
  return (
    <div className="flex flex-col gap-5">
      <PageHead title={T.home.title(firstName(name))} pills={false} sub={T.home.sub} />
      <Card data-testid="first-tools">
        <h2 className="card-label mb-1">{T.home.tools}</h2>
        {tools.map((t) => {
          const id = listedId(t, plugins);
          const [tone, word] = plugins.some((p) => p.id === id) ? ["muted" as const, T.off] : t.state === "available" ? ["muted" as const, T.notInstalled] : toolState(t.state);
          return (
            <div key={t.id} className="flex flex-wrap items-center gap-3 border-t border-line py-3.5 first-of-type:border-t-0 last:pb-0">
              <div className="min-w-0 flex-[1_1_240px]"><b className="font-semibold">{t.page!.name}</b><p className="text-muted">{t.page!.line}</p></div>
              <StatusPill tone={tone}>{word}</StatusPill>
              <Button asChild><Link to={toolPath(id)} aria-label={`${T.home.open}: ${t.page!.name}`}>{T.home.open}</Link></Button>
            </div>
          );
        })}
      </Card>
    </div>
  );
}

/** How many of the six columns a card takes on a computer; on a phone each is as wide as the page. */
const SPAN: Record<HomeCard["size"], string> = { wide: "lg:col-span-6", half: "lg:col-span-3", third: "lg:col-span-2 lg:self-stretch" };

/** The first setup was left before any tool was installed, or went on without one. */
const START = (start: "open" | "none"): SetupLeft[] => [{ tool: "", menu: "", step: "", aws: false, start }];

/**
 * Home, problems first: Needs you with the Weekly summary, the Now box, a row of numbers across every tool, one
 * card per plugged-in tool (home/ToolCard.tsx), the last 24 hours, every tool's health checks in one list (worst first) and its recent activity.
 */
export function Home() {
  const me = useMe();
  useWakes(); // "Good evening" after a night asleep
  const team = isTeam(me.data);
  const needs = usePluginNeeds(me.data);
  const needsFailure = useFailure("needs", needs);
  const plugins = usePlugins(me.data);
  const pluginsFailure = useFailure("plugins", plugins);
  const now = usePluginNow(me.data);
  const agents = usePluginAgents(me.data);
  const agentsFailure = useFailure("agents", agents);
  // A tool that is not turned on yet has no numbers: it stands in the list of tools, with the way to its page.
  const states = useToolStates(me.data, plugins.data);
  const off = offTools(states.data);
  const catalog = useCatalog(me.data);
  const known = !states.isPending || states.fetchStatus === "idle";   // none of an off tool's pages is asked for
  const list = (plugins.data?.plugins || []).filter((p) => !off.has(p.id) && (known || !p.setup_page));
  const overviews = useCostsCards(useOverviews(list));
  const items = needs.data?.items || [];
  const { total, own, reading: counting } = useNeedsCount();
  const quiet = needs.data?.not_answering || [];
  const noTools = plugins.data && list.length === 0;
  // Registered but not heard from yet: said on Home, so a tool that starts late is not taken for one that is gone.
  const waiting = plugins.data?.waiting || 0;
  const late = waitingTools(plugins.data).map(programOf);
  const noCatalog = catalog.data?.source === "off";
  const steps = useSetupLeft(me.data), order = useOrder();
  // The tools that were confirmed and are not on yet: the next one is named, and its button opens the page that was left.
  const open = order.open && order.place === "connect" ? order.all.filter((o) => !o.on && order.choices!.tools.some((id) => sameTool(id, o.id))) : [];
  const next = open.find((o) => o.id === order.said?.next) ?? open[0];
  // What is left of the first setup, one at a time: the tools, AWS sign-in that was put off, the budget's email address.
  const last = !open.length && (order.place === "aws" || putOff(order.signin));
  const mailTo = useMailTo(keptNow()?.budget === "mail"), mail = keptNow()?.budget === "mail" && mailTo;
  const R = E.home, own1 = { tool: "", menu: "", step: "", aws: false };
  const left: SetupLeft[] = [...(next ? [{ tool: next.id, menu: next.name, step: next.step, aws: true, to: leftAt(next.id, next.step), said: W.left.head, why: R.tools(programs(open.map((o) => o.name)), open.length > 1) }] : []),
    ...steps.filter((s) => !open.some((o) => o.id === s.tool)),
    ...(last ? [{ ...own1, to: TO_SIGN_IN, said: R.signin[0], why: R.signin[1], button: R.signin[2], beside: "drop" as const }] : []),
    ...(mail && !next && !last ? [{ ...own1, to: PAGES + "/confirm", said: R.mail[0], why: R.mail[1](mail), button: R.mail[2], beside: "mail" as const }] : [])];
  // Installed by hand since, and not connected yet: it is in the list of tools, so "No tools yet" would be wrong.
  const onlyConsole = !!(noTools && !plugins.data?.plugins.length && order.choices?.confirmed && !order.choices.tools.length && !order.open);
  const setups = noTools && order.open && !left.length ? START("open") : onlyConsole ? [...left, ...START("none")] : left;
  const setup = setups.length > 0;
  // Everything is on and only the email address waits: that is what is said, as "Tidewater is ready" was said a moment ago.
  const leftLine = mail && !next && !last && setups.length === 1 ? `${R.mail[0]}.` : W.left.head;
  const asYourself = useOpenTidewater();
  const paused = usePaused(), accounts = useAccounts(), account = mainAccount(accounts);
  // The header pill's rule: with nothing asked, what is broken is said before an unfinished setup, and never "all clear".
  const nowTone = useNowTone(me.data);
  const broken = nowTone.broken.map((l) => {
    const p = list.find((x) => x.id === l.plugin);
    return p?.section?.label || p?.name || l.label;
  });
  const brokenLine = broken.length === 1 ? `${broken[0]} is broken.` : broken.length ? `${broken.length === 2 ? "Two" : broken.length} tools are broken.` : "";
  // Nothing asked and nothing broken, but a card here is amber: said, and never "all clear" beside it.
  // Only what this person's Home shows counts: checks, agents and Now are the console team's.
  const looks = nowTone.look || (team && (agents.data?.rows || []).some((r) => !paused.has(r.plugin) && (r.tone === "broken" || r.tone === "attention")))
    || overviews.some((o) => (team && tally(o.doc?.checks || []).bad > 0)
      || (!paused.has(o.plugin.id) && !now.data?.lines.find((l) => l.plugin === o.plugin.id)?.setup_step && ["broken", "attention"].includes(heroOf(o.doc)?.tone || "")));
  const lookLine = !brokenLine && !setup && looks ? `${LOOK}.` : "";
  const line = !needs.data || (counting && !total) ? "" : !total && brokenLine ? brokenLine : !total && onlyConsole ? "" : !total && setup ? leftLine : total ? `${total === 1 ? "One thing needs" : `${total} things need`} you.` : lookLine || "Nothing needs you right now.";

  const named = (o: (typeof overviews)[number]) => o.plugin.section?.label || o.plugin.name;
  const checks = overviews.flatMap((o) => (o.doc?.checks || []).map((c) => ({ ...c, label: `${named(o)} · ${c.label}` })));
  const activity = overviews.flatMap((o) => (o.doc?.activity || []).map((e) => ({ ...e, what: `${named(o)}: ${e.what}` })));
  const health = tally(checks);
  // What the cards shared by every tool could not draw, over all the tools: each card says its own.
  const lost = (part: string) => overviews.reduce((n, o) => n + leftOutOf(o.doc, [part]), 0);
  const checksLeft = lost("checks"), activityLeft = lost("activity"), timelineLeft = lost("timeline");
  // Not read yet is not "none": on a slow line Home said "All clear" and "None reported" before any answer had come.
  const reading = overviews.some((o) => o.tab && !o.doc && !o.failed);
  const { ok: answering, all: registered } = toolCount(plugins.data) ?? { ok: 0, all: 0 };
  const rows = agents.data?.rows || [];
  // A tool that is off for now runs nothing: its agents are neither fine nor in need of a look.
  const agentsPaused = rows.filter((r) => paused.has(r.plugin)).length;
  const running = rows.filter((r) => !paused.has(r.plugin));
  const agentsBroken = running.some((r) => r.tone === "broken");
  const agentsBad = running.filter((r) => r.tone === "broken" || r.tone === "attention").length;
  const agentsUnset = running.filter((r) => r.setup_step).length;
  // Never run is not fine either (the agents' own pages say "Not run yet").
  const agentsNew = running.filter((r) => !r.setup_step && !r.last_run).length;
  const nowReading = team && now.isLoading;
  const nowFor = (id: string) => now.data?.lines.find((l) => l.plugin === id);
  const asked = items.length + own.length > 0;
  const downNames = own.filter((n) => n.kind === "down").flatMap((n) => [n.from, list.find((p) => p.id === n.plugin)?.name]);
  const needsCard = (
    <NeedsCard items={items} own={own} setups={setups} order={list.map((p) => p.id)} total={needs.data ? total : 0} quiet={quiet.filter((n) => !downNames.includes(n))}>
      {needs.isLoading && !needsFailure && <CardWaiting what="what needs you" first="Loading…" className="px-[18px] pb-4" />}
      {!!needsFailure && (
        <CardFailed what="Needs you" again={needs.refetch} asking={needs.isFetching} className="px-[18px] pb-4">
          <p className="text-caption text-warn" role="status">Needs you could not be read just now.{because(needsFailure)}</p>
        </CardFailed>
      )}
      {needs.data && counting && (!total || !!needs.data.starting?.length) && <CardWaiting what="what needs you" first="Loading…" className="px-[18px] pb-4" />}
      {needs.data && !asked && !counting && !setup && (
        <div className="px-[18px] pb-4">
          {brokenLine ? <NoData box why={brokenLine} next="No question waits for you. Now says what is wrong." />
            : lookLine ? <NoData box why={lookLine} next="No question waits for you. The other cards on this page say what." />
            : !noTools ? <><AllClear /><BeTold /></>
            : waiting ? <NoData box why="No tool has answered yet." next="Nothing to do: questions from your tools show here once they have started." />
            : <Empty>{`No tool is plugged in yet. ${noCatalog ? "A tool's own guide says how to add it" : "Add one from the list below"}; its questions then show here.`}</Empty>}
        </div>
      )}
    </NeedsCard>
  );
  const [layout, setLayout] = useState<Layout>(loadLayout);
  const [customizing, setCustomizing] = useState(false);
  // Changed in another tab: this one follows, or its next change would put the old layout back.
  useEffect(() => onStored(LAYOUT_KEY, () => setLayout(loadLayout())), []);
  const change = (fn: (latest: Layout) => Layout | null) => setLayout(changeLayout(fn, layout));

  // Every tool's 24-hour lanes, each named after its tool when there are several tools.
  const lanes: Lane[] = overviews.flatMap((o) => (o.doc?.timeline?.lanes || []).map((l) => ({ ...l, tool: overviews.length > 1 ? named(o) : undefined })));
  const totals = overviews.flatMap((o) => (o.doc?.timeline?.totals || []).map((t) => ({ ...t, label: overviews.length > 1 ? `${named(o)} · ${t.label}` : t.label })));
  const tlTitle = overviews.length === 1 && overviews[0].doc?.timeline?.title ? overviews[0].doc.timeline.title : "Last 24 hours";

  const cards: (HomeCard & { node: ReactNode })[] = [];
  const add = (id: string, title: string, size: HomeCard["size"], node: ReactNode) => cards.push({ id, title, size, node });
  // Problems first. A Home somebody has changed keeps its own order.
  add("needs", "Needs you", "half", needsCard);
  if (list.length > 0) add("week", "Weekly summary", "wide", <HomeWeek />);
  if (team) add("now", "Now", "half", <StatusBox me={me.data} />);
  const fresh = newTools(catalog.data);
  if (fresh.length > 0) add("new-tools", NEW_TOOLS, "wide", <NewTools tools={fresh} />);
  if (team && list.length > 0) add("numbers", "Numbers across the tools", "wide", (
    <div className="grid grid-cols-2 gap-2.5 sm:gap-3.5 xl:grid-cols-4">
      <Kpi label="Tools plugged in" value={answering} unit={`of ${registered}`} icon={PlugZap}
        tone={answering < registered ? "warn" : "accent"} context={answering < registered ? `${registered - answering} not answering` : "All answering"} href="/services" />
      <Kpi label="Needs you" value={needsFailure || !needs.data || (counting && !total) ? "—" : total} icon={Bell} tone={brokenLine && needs.data && !needsFailure ? "crit" : total || needsFailure || setup || lookLine ? "warn" : "ok"}
        context={needsFailure ? "Could not be read" : !needs.data || (counting && !total) ? "Loading…" : total ? "Listed on this page" : brokenLine ? "Something is broken" : onlyConsole ? O.none : setup ? W.left.head : lookLine ? LOOK : "All clear"} href="#needs-you" />
      <Kpi label="Health checks passing" value={checks.length && !health.checked ? "—" : health.ok} unit={health.checked ? `of ${health.checked}` : undefined} icon={HeartPulse}
        tone={checks.some((c) => c.tone === "broken") ? "crit" : health.bad ? "warn" : health.checked ? "ok" : "muted"}
        context={checks.length ? health.words || "Everything healthy" : reading ? "Loading…" : checksLeft ? "Can’t be shown" : "No checks reported yet"} />
      <Kpi label="Agents" value={agents.data ? rows.length : "—"} icon={Boxes} tone={agentsBroken ? "crit" : agentsBad ? "warn" : "accent"}
        context={rows.length ? (agentsBad ? `${agentsBad} ${agentsBad === 1 ? "needs" : "need"} a look` : agentsUnset ? (agentsUnset === rows.length ? NOT_SET_UP : `${agentsUnset} not set up`) : agentsNew ? (agentsNew === rows.length ? "Not run yet" : `${agentsNew} not run yet`) : agentsPaused ? (agentsPaused === rows.length ? OFF_FOR_NOW : `${agentsPaused} off for now`) : "All fine") : agentsFailure ? "Could not be read" : !agents.data ? "Loading…" : "None reported"} />
    </div>
  ));
  for (const o of overviews) {
    // A tool with settings only (no pages) and nothing to say has no card: it would be a name and an Open that leads nowhere.
    if (o.plugin.answering && !o.plugin.tabs.length && !nowFor(o.plugin.id) && !paused.has(o.plugin.id) && !setups.some((s) => s.tool === o.plugin.id)) continue;
    add(`tool:${o.plugin.id}`, named(o), "third", <ToolCard plugin={o.plugin} tab={o.tab} doc={o.doc} failed={o.failed} again={o.again} asking={o.asking} now={nowFor(o.plugin.id)} setup={setups.find((s) => s.tool === o.plugin.id)} paused={paused.has(o.plugin.id)} nowReading={nowReading} account={accounts.get(o.plugin.id) === account ? undefined : accounts.get(o.plugin.id)} />);
  }
  if (lanes.length > 0 || timelineLeft > 0) add("timeline", "Last 24 hours", "wide", <Timeline24 lanes={lanes} totals={totals} title={tlTitle} left={timelineLeft} />);
  if (team && (checks.length > 0 || checksLeft > 0)) add("checks", "Health checks", "half", <ChecksCard checks={checks} left={checksLeft} />);
  if (activity.length > 0 || activityLeft > 0) add("activity", "Recent activity", "half", <ActivityCard events={activity} left={activityLeft} />);
  if (team) add("tools", ADD_TOOLS, "wide", <ToolCatalog me={me.data} compact={list.length > 0} />);

  // The header's "Something is broken" and "Something needs a look" lead here: a router link does not scroll to its mark by itself.
  const place = useLocation();
  useEffect(() => {
    const card = place.hash === "#now" ? "now" : place.hash === "#checks" ? "checks" : place.hash === "#needs-you" ? "needs" : "";
    if (card && !me.isLoading) document.querySelector(`[data-card="${card}"]`)?.scrollIntoView?.({ block: "center" });
  }, [place.key, place.hash, me.isLoading]);

  const { shown } = arrange(cards, layout);
  const nodes = new Map(cards.map((c) => [c.id, c.node]));
  // Needs you with the Weekly summary under it, and Now beside both, while they follow each other and nobody gave one of them a size of its own.
  const top = headOf(shown, layout);
  const draw = (c: HomeCard, span = "") => (
    <div key={c.id} data-card={c.id} className={cn("min-w-0", span)}>
      {/* One tool's card that cannot be drawn never takes the other tools' cards with it. */}
      <PartBoundary fallback={<Card className="p-5" aria-label={c.title}><h2 className="card-label">{c.title}</h2>
        <NoData className="py-0 pt-2" why="This card could not be drawn." next="A tool sent something the console cannot show. The other cards and pages still work." /></Card>}>
        {nodes.get(c.id)}
      </PartBoundary>
    </div>
  );

  // Before the console has said who this is there is nothing to greet or to show.
  if (me.isLoading) return <Loading what="Home" />;
  // No tool is on yet: Home is the list of tools to start with.
  if (team && !me.data?.sample && plugins.data && known && !list.length && !waiting && !setup) {
    if (catalog.isPending && catalog.fetchStatus !== "idle") return <Loading what="Home" />;
    const first = listedTools(me.data, catalog.data?.tools);
    if (first.length) return <FirstHome name={me.data?.identity === "owner" ? undefined : me.data?.person?.name} tools={first} plugins={plugins.data.plugins} />;
  }
  return (
    <div className="flex flex-col gap-5">
      <PageHead title={greeting(me.data?.person?.name, me.data?.identity === "owner")} sub={line} look={looks}
        under={account && <HomeAccount number={account} />}
        actions={me.data ? <Button onClick={() => setCustomizing(true)}><SlidersHorizontal aria-hidden />Customize</Button> : undefined} />
      {plugins.isLoading && !pluginsFailure && <Loading what="your tools" />}
      {!!pluginsFailure && (
        <CardFailed what="the tools" again={plugins.refetch} asking={plugins.isFetching} className="rounded-card border border-line bg-warn-soft px-4 py-3">
          <p className="text-[13.5px] text-warn" role="status">
            The list of plugged-in tools could not be read just now{plugins.data ? "; the cards below are from the last answer" : ", so their cards are missing"}.{because(pluginsFailure)}
          </p>
        </CardFailed>
      )}
      {waiting > 0 && (
        <p className="rounded-card border border-line bg-panel px-4 py-3 text-[13.5px] text-muted [overflow-wrap:anywhere]" role="status" data-testid="tools-waiting">
          {late.length ? `No answer yet from ${late.slice(0, 5).join(", ")}${late.length > 5 ? ` and ${late.length - 5} more` : ""}.`
            : waiting === 1 ? "One tool has not answered yet." : `${waiting} tools have not answered yet.`}
          {waiting === 1 ? " It may still be starting; it joins the menu by itself." : " They may still be starting; they join the menu by themselves."}
        </p>
      )}
      <NotTold />
      {/* What is made as admin has no person's name on it. */}
      {me.data?.identity === "owner" && order.signin?.on === true && !order.signin.from_settings && (
        <Card data-testid="as-admin" className="p-[18px]"><h2 className="font-semibold">{R.admin[0]}</h2><p className="mt-1 text-muted">{R.admin[1]}</p><Button className="mt-3" onClick={asYourself}>{R.admin[2]}</Button></Card>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-6">
        {shown.map((c) => {
          if (c.id === top[0]?.id) {
            const now = top.find((x) => x.id === "now"), left = top.filter((x) => x !== now);
            return (
              <div key="top" className={cn("grid min-w-0 items-start gap-5 lg:col-span-6", now && "lg:grid-cols-[minmax(0,2.1fr)_minmax(0,1fr)]")}>
                <div className="flex min-w-0 flex-col gap-5">{left.map((x) => draw(x))}</div>
                {now && draw(now)}
              </div>
            );
          }
          return top.includes(c) ? null : draw(c, SPAN[c.size]);
        })}
        {shown.length === 0 && <div className="lg:col-span-6"><Empty>Every card is hidden. Customize brings them back.</Empty></div>}
      </div>
      <CustomizeHome open={customizing} onOpenChange={setCustomizing} cards={cards} layout={layout} onChange={change} />
    </div>
  );
}