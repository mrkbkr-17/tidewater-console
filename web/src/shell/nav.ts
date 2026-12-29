import { Archive, BellRing, BookOpen, Boxes, CircleArrowUp, CircleDollarSign, Cloud, DatabaseSearch, House, KeyRound, Palette, ScrollText, Server, Settings, SlidersHorizontal, Sparkles, Tags, Type, Users, Wallet, Warehouse, Workflow, type LucideIcon } from "lucide-react";
import type { Me } from "@/lib/types";
import { keep } from "@/lib/stored";
import { OPERATE } from "@/lib/menu-places";

/** One page in the menu: a tab of its section. */
export interface NavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  /** A route of the console. */
  to: string;
  count?: number;
}
/** The console's own pages, as buildNav groups them. */
export interface NavGroup {
  label: string;
  items: NavItem[];
}

/**
 * The framework's own pages: Home, Operate, and Settings. Only admins get this menu. Everything else is a tab a plug-in adds. The server refuses anything a person may
 * not do, whatever the menu shows.
 */
export function buildNav(me: Me, counts: { needsYou?: number } = {}): NavGroup[] {
  const groups: NavGroup[] = [{ label: "Work", items: [
    { key: "home", label: "Home", icon: House, to: "/", count: counts.needsYou || undefined }] }];
  groups.push({ label: OPERATE, items: [{ key: "services", label: "Services", icon: Server, to: "/services" }] });
  groups.push({ label: "Settings", items: [{ key: "tags", label: "Tags", icon: Tags, to: "/settings/tags" },
    { key: "naming", label: "Naming", icon: Type, to: "/settings/naming" },
    // Sample mode signs in one made-up admin: there is no sign-in to set up.
    ...(me.sample ? [] : [{ key: "sign-in", label: "Sign-in", icon: KeyRound, to: "/settings/sign-in" }]),
    ...(me.sample ? [] : [{ key: "people", label: "People", icon: Users, to: "/settings/people" }]),
    { key: "updates", label: "Updates", icon: CircleArrowUp, to: "/settings/updates" },
    { key: "tell-me", label: "Tell me", icon: BellRing, to: "/settings/tell-me" },
    ...(me.sample ? [] : [{ key: "budget", label: "Budget", icon: CircleDollarSign, to: "/settings/budget" }]),
    // The team's AWS sign-in is there also when the console's setting switches the tools' part off.
    ...(me.aws_disconnect_page || me.aws_address ? [{ key: "aws", label: "AWS connection", icon: Cloud, to: "/settings/aws" }] : []),
    { key: "appearance", label: "Appearance", icon: Palette, to: "/settings/appearance" }] });
  return groups;
}

// ---------------------------------------------------------------- the menu: Home, one entry per tool, Operate

/** One entry of the menu, with its pages as tabs. */
export interface NavSection {
  key: string;
  label: string;
  icon: LucideIcon;
  /** The pages this person may see in this section, in tab order. */
  tabs: NavItem[];
  count?: number;
  /** The small heading drawn above this entry: set on the first entry of a run of tools with the same group. */
  heading?: string;
  /** Words under a tool's name while it is off for now or not turned on. */
  off?: string;
  /** Not installed: the menu leaves it out (Shell.tsx). */
  dim?: boolean;
  /** The tool's own page (/tools/<tool>), which belongs to this entry whatever its tabs are. */
  own?: string;
}

/** A tool with a page of its own (lib/tool-page.ts) that is not installed, or installed and not turned on. */
export interface WaitingTool { plugin: string; label: string; to: string; words: string; missing: boolean }
/** Its menu entry opens its own page: its tabs have nothing to show yet. A tool that is not here gets an entry under "AWS". */
export function withWaiting(tabs: PluginTab[], waiting: WaitingTool[], order: string[] = []): PluginTab[] {
  const off = new Map(waiting.map((w) => [w.plugin, w]));
  const seen = new Set<string>();
  const kept = tabs.flatMap((t) => {
    const w = off.get(t.plugin);
    if (!w) return [t];
    if (seen.has(t.plugin)) return [];
    seen.add(t.plugin);
    return [{ ...t, key: "own", label: t.sectionLabel, to: w.to, count: undefined }];
  });
  const aws = kept.find((t) => t.group?.toUpperCase() === "AWS")?.group ?? "AWS";
  const all: PluginTab[] = [...kept, ...waiting.filter((w) => w.missing).map((w) => ({ plugin: w.plugin, sectionLabel: w.label, group: aws, key: "own", label: w.label, to: w.to }))];
  // An entry keeps its place when its tool is installed: the listed tools stand in the list's order.
  const at = (t: PluginTab) => (order.includes(t.plugin) ? order.indexOf(t.plugin) : order.length);
  const sorted = all.filter((t) => t.group === aws).sort((a, b) => at(a) - at(b));
  return all.map((t) => (t.group === aws ? sorted.shift()! : t));
}
/** Says beside a tool's menu entry that it is off or not installed. pages: the page of its own each tool has, by its id. */
export const markWaiting = (sections: NavSection[], waiting: WaitingTool[], pages: Record<string, string>): NavSection[] =>
  sections.map((s) => {
    const id = s.key.startsWith("plugin:") ? s.key.slice("plugin:".length) : "";
    const w = waiting.find((x) => x.plugin === id);
    return !id || (!w && !pages[id]) ? s : { ...s, own: w?.to ?? pages[id], ...(w ? { off: w.words, dim: w.missing || undefined } : {}) };
  });

/**
 * The framework's own menu entries. Every plug-in gets an entry of its own between them; Home's
 * Needs you feed, the Now box and the agent rows stay shared.
 */
export const SECTIONS: { key: string; label: string; icon: LucideIcon; pages: string[] }[] = [
  { key: "home", label: "Home", icon: House, pages: ["home"] },
  { key: "operate", label: OPERATE, icon: Server, pages: ["services"] },
  { key: "settings", label: "Settings", icon: Settings, pages: ["tags", "naming", "sign-in", "people", "updates", "tell-me", "budget", "aws", "appearance"] },
];

/** Each tool's own icon, in the menu and on its Home card. */
const TOOL_ICONS: Record<string, LucideIcon> = { ec2: Server, s3: Archive, buckets: Archive, redshift: Warehouse, ledger: Wallet, glue: Workflow, catalog: BookOpen, bedrock: Sparkles, cloudtrail: ScrollText, athena: DatabaseSearch };
/** A tool's icon; one the console does not know gets a plain one. */
export const toolIcon = (plugin: string): LucideIcon => (Object.hasOwn(TOOL_ICONS, plugin) ? TOOL_ICONS[plugin] : Boxes);

/** A tab a plug-in adds (console-plugins.md section 3: `tabs` in its manifest), inside the plug-in's own entry. */
export interface PluginTab {
  plugin: string;
  /** The plug-in's menu entry (manifest `section.label`, else its name). */
  sectionLabel: string;
  /** The heading the plug-in's entry sits under (manifest `section.group`), like "AWS". */
  group?: string;
  key: string;
  label: string;
  /** The console address of its page (drawn from the four page kinds). */
  to: string;
  icon?: LucideIcon;
  count?: number;
}

/** Whether a plug-in tab can be shown: it must open a console address. A plain reason when not. */
export function checkPluginTab(t: PluginTab): string | null {
  if (!t.to.startsWith("/")) return `${t.plugin}: tab "${t.key}" must open a console address`;
  return null;
}

/**
 * Home, then one entry per plug-in (its tabs inside, in manifest order), then Operate and Settings for the console
 * team. Settings holds the shared things (Tags, Naming, Sign-in, People, Updates, Budget, AWS connection), then one page per tool that has settings, then Appearance (everyone's, last).
 */
export function buildSections(groups: NavGroup[], pluginTabs: PluginTab[] = [],
  toolSettings: { plugin: string; label: string; to: string }[] = []): NavSection[] {
  const items = groups.flatMap((g) => g.items);
  const own = (key: string): NavSection => {
    const s = SECTIONS.find((x) => x.key === key)!;
    const tabs = s.pages.map((k) => items.find((i) => i.key === k)).filter((i): i is NavItem => !!i);
    return { key: s.key, label: s.label, icon: s.icon, tabs };
  };
  const tools: NavSection[] = [];
  for (const t of pluginTabs) {
    if (checkPluginTab(t)) continue;
    const key = `plugin:${t.plugin}`;
    let sec = tools.find((x) => x.key === key);
    if (!sec) { sec = { key, label: t.sectionLabel, icon: toolIcon(t.plugin), tabs: [], heading: t.group || undefined }; tools.push(sec); }
    sec.tabs.push({ key: `${key}:${t.key}`, label: t.label, icon: t.icon || toolIcon(t.plugin), to: t.to, count: t.count || undefined });
  }
  const settings = own("settings");
  if (settings.tabs.some((t) => t.key !== "appearance")) {
    const at = settings.tabs.findIndex((t) => t.key === "appearance");
    settings.tabs.splice(at < 0 ? settings.tabs.length : at, 0, ...toolSettings.filter((t) => t.to.startsWith("/")).map((t) => ({
      key: `settings:${t.plugin}`, label: t.label, icon: SlidersHorizontal, to: t.to })));
  }
  // Tools without a group first, then each group's tools together under its heading (the AWS
  // tools under "AWS"); once a heading is drawn, Operate and Settings get one of their own ("Console").
  const headings = [...new Set(tools.map((s) => s.heading).filter((h): h is string => !!h))];
  const ordered = [...tools.filter((s) => !s.heading), ...headings.flatMap((g) => tools.filter((s) => s.heading === g)
    .map((s, i) => (i === 0 ? s : { ...s, heading: undefined })))];
  const operate = own("operate");
  const after = [operate, settings].filter((s) => s.tabs.length);
  if (headings.length && after.length) after[0] = { ...after[0], heading: "Console" };
  return [own("home"), ...ordered, ...after].filter((s) => s.tabs.length)
    .map((s) => ({ ...s, count: s.tabs.reduce((a, t) => a + (t.count || 0), 0) || undefined }));
}

// ---------------------------------------------------------------- agent rows and Other screens

/** The dot beside an agent in the menu: red failed, amber needs a look, green fine, grey not set up. */
export type AgentDot = "failed" | "held" | "fine" | "off";

/** One row under Agents in the menu: a plug-in's agent (manifest `agents`). */
export interface AgentRow {
  key: string;
  label: string;
  to: string;
  dot: AgentDot;
  /** Plain words for the dot, read out by screen readers ("Failed", "Held", "Fine"). */
  words: string;
  plugin?: string;
  /** The heading the row sits under ("AWS", a tool's menu name); the menu says "<heading> agents". */
  heading?: string;
}

/**
 * The agent rows: every plug-in's, under its tool's heading, the headings in menu order (pluginHeadings); within a
 * tool, in the order the tool gives them. Without headings, in the order the tools answer.
 */
export function buildAgentRows(pluginRows: AgentRow[] = [], headings: { plugin: string; heading: string }[] = []): AgentRow[] {
  const order = new Map<string, number>();
  for (const h of headings) if (!order.has(h.heading)) order.set(h.heading, order.size);
  const headingOf = new Map(headings.map((h) => [h.plugin, h.heading]));
  const rows = pluginRows.map((r) => ({ ...r, key: `plugin:${r.plugin}:${r.key}`,
    heading: (r.plugin && headingOf.get(r.plugin)) || undefined }));
  const rank = (r: AgentRow) => (r.heading !== undefined ? order.get(r.heading)! : order.size);
  return rows.map((r, i) => [r, i] as const).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([r]) => r);
}

/** The menu's entries and agents of the tools that are off for now say so, in those words. */
export const markOff = (sections: NavSection[], off: ReadonlySet<string>, words: string): NavSection[] =>
  (off.size ? sections.map((s) => (s.key.startsWith("plugin:") && off.has(s.key.slice("plugin:".length)) ? { ...s, off: words } : s)) : sections);
/** The same for the agents of those tools: a grey dot. */
export const agentsOff = (rows: AgentRow[], off: ReadonlySet<string>, words: string): AgentRow[] =>
  (off.size ? rows.map((r) => (r.plugin && off.has(r.plugin) ? { ...r, dot: "off" as const, words } : r)) : rows);

/** A link under Other screens (buyer setting `TIDEWATER_CONSOLE_OTHER_SCREENS`, empty by default). Opens in a new tab. */
export interface OtherScreen { label: string; url: string }

// Agents hidden from the menu, kept in this browser only (the Agents page still lists every one).
export const HIDDEN_KEY = "tidewater.menu.hidden-agents";
/** The agents hidden from the menu, by key; none when what is kept can't be read. */
export function hiddenAgents(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(HIDDEN_KEY) || "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}
/** Keeps that list. */
export function saveHiddenAgents(keys: string[]): void {
  // Storage off or full: the choice lasts until reload (lib/stored.ts).
  keep(HIDDEN_KEY, keys.length ? JSON.stringify([...new Set(keys)]) : null);
}
