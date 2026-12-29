import { LEDGER } from "@/lib/ledger";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { awsExpects, readEarly } from "@/lib/costs-budget";
import { clock, day, when } from "@/lib/format";
import { useHiddenNeeds } from "@/lib/not-now";
import { getPage } from "@/lib/page-shape";
import { offTools, useToolStates } from "@/lib/tool-page";
import { pageApi, tabPath, usePluginNeeds, usePlugins, type PageDoc, type PluginInfo } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { programOf } from "@/lib/tool-program";
import { useUpdates } from "@/lib/updates";

// One count of what needs this person, for the menu, Home and the header: the open Needs you items.
// The console adds what no tool asks: a tool that does not answer, a security update, and a month over budget.

/** The page a tool's Home card draws from: the tab it names to lead Home (manifest home.lead), else its first summary tab. */
export const overviewTab = (p: PluginInfo) =>
  p.tabs.find((t) => t.key === p.home?.lead && t.kind === "summary") || p.tabs.find((t) => t.kind === "summary");

/** An item the console adds itself, for people who may act on it. `to`: where its button leads; without it a card opens. */
export interface OwnNeed { key: string; kind: "down" | "security" | "budget"; tone: "broken" | "attention"; title: string; why: string; button: string; to?: string; /** The tool it is about. */ plugin?: string; /** Its name, or the console's. */ from: string }

const COSTS = LEDGER;
/** The ids of Costs' own items about the budget, and what hides the console's item while one of them is hidden. */
export const BUDGET_ITEM = /^budget(-|$)/, ANY_BUDGET = "own/budget";
/** The console's own words; a budget already passed, or another warning, has the tool's own. */
const LIKELY_OVER = "This month will likely go over budget";

function useOwnNeeds(): { own: OwnNeed[]; reading: boolean } {
  const me = useMe().data, team = isTeam(me), qc = useQueryClient(), hidden = useHiddenNeeds();
  const plugins = usePlugins(me), needs = usePluginNeeds(me), states = useToolStates(me, plugins.data).data, updates = useUpdates(me);
  const list = plugins.data?.plugins || [], off = offTools(states), label = (p: PluginInfo) => p.section?.label || p.name;
  const costs = list.find((p) => p.id === COSTS && p.answering && (!p.setup_page || states?.tools[p.id]?.on)), tab = costs && overviewTab(costs);
  // The same read as Home's card (one key). It never asks AWS.
  const page = useQuery({ queryKey: ["plugins", COSTS, "page", tab?.source], enabled: !!tab, retry: false, refetchInterval: 60_000,
    queryFn: ({ signal }) => getPage(pageApi(COSTS, tab!.source)!, { left: signal }) });
  const all: OwnNeed[] = [];
  if (team) for (const p of list.filter((x) => x.answering === false && !off.has(x.id))) {
    const at = qc.getQueryState(["plugins", p.id, "page", overviewTab(p)?.source])?.dataUpdatedAt;
    all.push({ key: `own/down/${p.id}`, kind: "down", tone: "broken", title: `${programOf(p)} is not answering`, button: "See what to do", plugin: p.id, from: label(p),
      why: at ? `The last answer was at ${day(at) === day(Date.now()) ? clock(at) : when(at)}. The numbers on its card are from then.` : "The console asks again every minute." });
  }
  const offer = updates.data?.offer, uses = updates.data?.running?.set;
  if (offer?.security) all.push({ key: `own/security/${offer.set}`, kind: "security", tone: "broken", title: "A security update for Tidewater is ready", button: "See the update", to: "/settings/updates",
    from: "Tidewater", why: `Version ${offer.set} fixes a security problem.${uses ? ` You have ${uses}.` : ""}` });
  // Only who may press "Got it" there may act on it; once somebody has, the tool sends no box. An item of Costs' own about the budget goes before this one.
  const early = page.isError ? null : readEarly((page.data as PageDoc | undefined)?.answer), over = early?.state === "likely" || early?.state === "passed";
  if (costs && early?.box && early.seen && over && !hidden.has(ANY_BUDGET) && !needs.data?.items?.some((n) => n.plugin === COSTS && BUDGET_ITEM.test(n.id))) {
    const changed = costs.tabs.find((t) => t.source.split("?")[0] === "/v1/pages/changed") || tab!;
    all.push({ key: `own/budget/${early.box.id}`, kind: "budget", tone: "attention", title: early.state === "likely" && /likely/i.test(early.box.title) ? LIKELY_OVER : early.box.title,
      why: awsExpects(early.over) || early.home?.context || early.box.words, button: "See what changed", to: tabPath(COSTS, changed.key), plugin: COSTS, from: label(costs) });
  }
  return { own: all.filter((n) => !hidden.has(n.key)), reading: (team && updates.isLoading) || page.isLoading };
}

/** How many things need the person, over all tools, with the console's own among them (`own`). The one count for the pill, the menu and Home. */
export function useNeedsCount() {
  const me = useMe();
  const { own, reading: ownReading } = useOwnNeeds();
  const needs = usePluginNeeds(me.data);
  const starting = needs.data?.starting || [];
  return { total: needs.data ? needs.data.total + own.length : 0, own,
    /** Not all read yet: "nothing needs you" is not known. */
    reading: starting.length > 0 || ownReading };
}
