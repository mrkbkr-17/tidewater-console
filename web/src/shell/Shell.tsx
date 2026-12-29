import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { useScrollPlace } from "@/lib/places";
import { isTeam, useMe } from "@/lib/queries";
import { shortcutOf } from "@/lib/shortcuts";
import { OFF_FOR_NOW, usePaused } from "@/pages/aws-connection";
import { toolState, useCatalog } from "@/components/blocks/tool-catalog";
import { listedId, listedTools, menuName, offTools, toolPath, useToolStates } from "@/lib/tool-page";
import { T } from "@/pages/tool-page/words";
import { agentsOff, buildAgentRows, buildNav, buildSections, markOff, markWaiting, withWaiting, type WaitingTool } from "./nav";
import { listMark, pluginAgentRows, pluginHeadings, pluginSettings, pluginTabs, usePluginAgents, usePlugins } from "@/lib/plugins";
import { isHere } from "./NavLinkItem";
import { PageBoundary, PartBoundary } from "./ErrorBoundary";
import { useNeedsCount } from "@/components/blocks/needs-count";
import { useFailure } from "@/components/blocks/tool-read";
import { noAnswer } from "@/lib/lost";
import { cn } from "@/lib/utils";
import { AwayBar } from "./AwayBar";
import { BareContext } from "./bare";
import { ItemNameContext } from "./item-name";
import { CommandMenu } from "./CommandMenu";
import { SessionBanner, SettingsFileBanner } from "./SessionBanner";
import { SettingMark } from "./SettingMark";
import { ShortcutsHelp } from "./ShortcutsHelp";
import { MeProblem } from "./MeProblem";
import { SignInPrompt } from "./SignInPrompt";
import { ReportBug, ReportBugIcon } from "./ReportBug";
import { MenuEdge, PAGE_BESIDE_MENU } from "./menu-width";
import { SectionTabs, Sidebar, TabBar, sectionHere } from "./Sidebar";
import { NowButton } from "./NowButton";
import { TopBar } from "./TopBar";
import { windowTitle } from "./sample-words";
import { useWatches } from "./watches";
import { UserMenuButton } from "./UserMenuButton";

/** The console's frame: menu, top bar, command menu; on a phone the menu entries are a bottom tab bar. */
export function Shell({ children }: { children: ReactNode }) {
  const me = useMe();
  // Kept while it is asked again, so the frame does not go back and forth between the reason and "Loading".
  const meFailure = useFailure("me", me);
  // Search or the list of shortcuts, one at a time: the key of one closes the other.
  const [asked, setAsked] = useState<"search" | "help" | null>(null);
  // A page in display mode has the window to itself (contract section 4, "Display mode").
  const [bare, setBare] = useState(false);
  const location = useLocation();

  // Plug-ins (contract v1): their tabs, agent rows and Needs you items make up the console.
  const plugins = usePlugins(me.data);
  // Kept while it is asked again, or the search box would go from the reason to "Reading the tools…" and back.
  const pluginsFailure = useFailure("plugins", plugins);
  const pluginAgents = usePluginAgents(me.data);
  // A tool that came, went, stopped or is back: Needs you, Now and the agents are read again at once, so the menu and
  // Home agree with the tool list instead of catching up within a minute.
  const qc = useQueryClient();
  const mark = listMark(plugins.data);
  const marked = useRef(mark);
  useEffect(() => {
    if (mark === undefined || marked.current === mark) return;
    const first = marked.current === undefined;
    marked.current = mark;
    if (!first) for (const k of ["needs", "now", "agents"]) void qc.invalidateQueries({ queryKey: ["plugins", k], exact: true });
  }, [mark, qc]);
  // One count everywhere: Home's feed, the menu badge and the header pill.
  const needsYou = useNeedsCount().total || undefined;
  const product = me.data?.product?.name;
  const sample = me.data?.sample;
  const groups = useMemo(() => (me.data ? buildNav(me.data, { needsYou }) : []), [me.data, needsYou]);
  const paused = usePaused();   // off for now: the menu says so beside the tool and its agents
  // Tools with a page of their own: the ones not installed, and the ones installed and not turned on (docs/console-plugins.md section 5).
  const states = useToolStates(me.data, plugins.data).data;
  const listed = useCatalog(isTeam(me.data) && !sample ? me.data : undefined).data?.tools;
  const waiting = useMemo((): WaitingTool[] => {
    if (!plugins.data) return [];
    const here = plugins.data.plugins;
    const off = offTools(states);
    return [...here.filter((p) => p.setup_page && off.has(p.id)).map((p) => ({ plugin: p.id, label: p.section?.label || p.name, to: toolPath(p.id), words: T.off, missing: false })),
      ...listedTools(me.data, listed).filter((t) => (t.state === "available" || t.state === "coming") && !here.some((p) => t.ids?.includes(p.id)))
        .map((t) => ({ plugin: listedId(t), label: menuName(t.page!.name), to: toolPath(listedId(t)), words: t.state === "coming" ? toolState(t.state)[1] : T.notInstalled, missing: true }))];
  }, [me.data, plugins.data, states, listed]);
  // `sections` knows every listed tool, so the page of one that is not installed has its name in the breadcrumb and is found by searching.
  // The menu shows only what is on this computer; the others are under "Tools you can add" on Home and on Services.
  const [sections, menu] = useMemo(() => {
    const own = Object.fromEntries((plugins.data?.plugins ?? []).filter((p) => p.setup_page).map((p) => [p.id, toolPath(p.id)]));
    const order = listedTools(me.data, listed).map((t) => listedId(t, plugins.data?.plugins));
    const built = (off: WaitingTool[]) =>
      markOff(markWaiting(buildSections(groups, withWaiting(pluginTabs(plugins.data), off, order), pluginSettings(plugins.data)), off, own), paused, OFF_FOR_NOW);
    return [built(waiting), built(waiting.filter((w) => !w.missing))];
  }, [groups, plugins.data, paused, waiting, me.data, listed]);
  const team = isTeam(me.data);
  const agentRows = useMemo(() => (team ? agentsOff(buildAgentRows(pluginAgentRows(pluginAgents.data?.rows), pluginHeadings(plugins.data)), paused, OFF_FOR_NOW) : []),
    [team, pluginAgents.data, plugins.data, paused]);
  const section = sectionHere(sections, location.pathname, location.search);
  const tab = section?.tabs.find((t) => isHere(t.to, location.pathname, location.search));

  // A tool's own page says where it stands: "EC2 / Not turned on", or "EC2 / Coming" for a tool that isn't out yet.
  const missing = waiting.find((w) => w.missing && section?.key === `plugin:${w.plugin}`);
  const ownWord = !section?.own || !isHere(section.own, location.pathname, "") ? "" : !location.pathname.endsWith("/setup") ? (missing?.words ?? T.notOn)
    : states?.tools[section.key.slice("plugin:".length)]?.change ? T.mayDo : T.turnOnShort;
  // One row of a list on a page of its own (shell/item-name.tsx).
  const [item, setItem] = useState("");
  const place = /^\/week(\/|$)/.test(location.pathname) ? ["Weekly summary"] : section && ownWord ? [section.label, ownWord] : section ? (section.tabs.length > 1 && tab ? [section.label, tab.label] : [section.label]) : ["Console"];
  // What a bug report says about where the person is: the menu's names, and the versions. An item's own name (a bucket, a person) is no part of it.
  const tool = plugins.data?.plugins.find((p) => section?.key === `plugin:${p.id}`);
  const versions = [`Tidewater console ${me.data?.about?.console ?? ""}`.trim(), ...(tool ? [`${tool.name} ${tool.version}`] : [])];
  const crumbs = item ? [...place, item] : place;
  // The window's title names the page first ("Tags · Settings · Tidewater"), and a page opened from here is said aloud:
  // nothing else tells a screen reader that the page under it changed.
  const agent = agentRows.find((a) => a.to === location.pathname);
  const here = [...new Set(agent ? [agent.label, "Agents"] : [...crumbs].reverse())].join(" · ");
  const [said, setSaid] = useState("");
  const pageHere = `${location.pathname}\n${item}`;
  const saidFor = useRef(pageHere);
  useEffect(() => {
    if (!product) return;
    document.title = windowTitle(here, product, sample);
    if (saidFor.current !== pageHere) setSaid(here);
    saidFor.current = pageHere;
  }, [product, sample, here, pageHere]);

  useScrollPlace();
  useWatches(me.data);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const what = shortcutOf(e);
      if (!what) return;
      e.preventDefault();
      setAsked((now) => (now === what ? null : what));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <ReportBug page={place} versions={versions}>
    <div className="min-h-screen">
      <a href="#content" className="no-print sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-[70] focus:rounded-control focus:bg-panel focus:px-3 focus:py-2">
        Skip to the page
      </a>
      <div aria-live="polite" className="no-print sr-only" data-testid="page-said">{said}</div>
      {!bare && <Sidebar sections={menu} product={product} sample={sample} agents={agentRows} other={me.data?.other_screens || []} />}
      {!bare && <MenuEdge />}
      <div className={cn("print-page", !bare && PAGE_BESIDE_MENU)}>
        {!bare && <TopBar me={me.data} crumbs={crumbs} onSearch={() => setAsked("search")}
          now={<><PartBoundary fallback={null}><NowButton me={me.data} /></PartBoundary><ReportBugIcon /><UserMenuButton /></>} />}
        <SessionBanner me={me.data} />
        <SettingsFileBanner me={me.data} />
        {!bare && <SectionTabs sections={sections} />}
        <main id="content" tabIndex={-1} className={cn("outline-none", bare ? "px-4 py-5 md:px-8" : "mx-auto max-w-[1320px] px-4 py-6 pb-24 md:px-6 md:pb-16")}>
          {/* Once the person is known, a later failure to read them (the console restarting) never takes the page, and what
              was typed on it, away. That it does not answer is said by AwayBar, over an open card too. */}
          {!!meFailure && !(me.data && noAnswer(meFailure)) && <MeProblem error={meFailure} kept={!!me.data} again={me.refetch} asking={me.isFetching} />}
          {(!meFailure || me.data) && <PageBoundary resetKey={location.pathname} title={crumbs.at(-1)}><BareContext.Provider value={setBare}><ItemNameContext.Provider value={setItem}>{children}</ItemNameContext.Provider></BareContext.Provider></PageBoundary>}
        </main>
      </div>
      <SettingMark />
      <AwayBar />
      <SignInPrompt person={me.data?.person?.id} bare={bare} wasAway={!!me.data && noAnswer(me.error)} />
      {!bare && <TabBar sections={menu} />}
      <PartBoundary fallback={<p role="alert" className="no-print fixed inset-x-4 bottom-20 z-40 mx-auto max-w-[520px] rounded-card border border-line bg-panel p-4 shadow-[var(--shadow)] md:bottom-4">
        The search box, or the card opened from it, could not be drawn. The menu and the pages still work.</p>}>
        <CommandMenu open={asked === "search"} setOpen={(o) => setAsked(o ? "search" : null)} onHelp={() => setAsked("help")}
          sections={sections} plugins={plugins.data} toolsReading={plugins.data === undefined && !pluginsFailure}
          toolsFailed={plugins.data === undefined && pluginsFailure ? { error: pluginsFailure, again: plugins.refetch, asking: plugins.isFetching } : undefined} />
        <ShortcutsHelp open={asked === "help"} setOpen={(o) => setAsked(o ? "help" : null)} />
      </PartBoundary>
    </div>
    </ReportBug>
  );
}
