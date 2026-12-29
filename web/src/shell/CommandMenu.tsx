import { useDialogFocus } from "@/components/ui/dialog-focus";
import * as Dialog from "@radix-ui/react-dialog";
import { useQueries } from "@tanstack/react-query";
import { ArrowRight, Boxes, Play, Search, SlidersHorizontal } from "lucide-react";
import { useDeferredValue, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { haystack, listRows, whole, wordsOf } from "@/components/blocks/list-search";
import { usePluginActions } from "@/components/blocks/plugin-kit";
import { because, CardFailed, leftOutOf, useFailures, useSlow, type Again } from "@/components/blocks/tool-read";
import { ApiError, getJson } from "@/lib/api";
import { SEARCH_MAX } from "@/lib/limits";
import { getPage } from "@/lib/page-shape";
import { pagePlace } from "@/lib/own-page";
import { formApi, pageApi, settingsApi, settingsPath, tabPath, type PageDoc, type PluginList, type SettingsDoc } from "@/lib/plugins";
import { isTeam, useMe } from "@/lib/queries";
import { sayable } from "@/lib/setting-value";
import { isOwnSearchKey } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { isSlow, slowPath, slowTab } from "@/lib/why-slow";
import type { NavSection } from "./nav";
import { best, EACH, entry, EXACT, inOrder, lately, openedNow, rowScore, score, spread, type Entry, type Found, type Group, type Kind, type Start } from "./search-find";
import { ownSettings, ownTasks, PAGE_WORDS } from "./search-own";
import { atSetting } from "./SettingMark";

/** What the box says it finds. */
const HINT = "Search tasks, settings, pages and names";
/** Names said in the line about lists not read; the rest are counted. */
const NAMED = 3;

/** A list's rows and the words each is found by, worked out once for each answer: with forty lists coming in one after
 *  another, all of them were gone through again each time. */
const known = new WeakMap<PageDoc, { rows: ReturnType<typeof listRows>; hays: string[] }>();
function readList(doc?: PageDoc) {
  if (!doc) return { rows: [], hays: [] };
  let got = known.get(doc);
  if (!got) { const rows = listRows(doc); got = { rows, hays: rows.map(haystack) }; known.set(doc, got); }
  return got;
}

/** The list tabs whose rows Ctrl K finds: a tool marks them `find: true` in its manifest (contract section 3). */
function findTabs(plugins?: PluginList, sections: NavSection[] = []) {
  const seen = new Set(sections.flatMap((s) => s.tabs.map((t) => t.to)));
  return (plugins?.plugins || []).flatMap((p) => p.tabs
    .filter((t) => t.find && t.kind === "list" && seen.has(tabPath(p.id, t.key)))
    .map((t) => ({ plugin: p.id, tab: t.key, label: t.label, section: p.section?.label || p.name, source: t.source, url: pageApi(p.id, t.source) }))
    .filter((t): t is typeof t & { url: string } => !!t.url));
}

const words = (v: unknown): string[] => (Array.isArray(v) ? v.filter((w): w is string => typeof w === "string") : []);

/**
 * What each tool lets a person do from the box: its tasks (manifest), its request types, and the buttons at the top of its findable lists,
 * which are read anyway. The same form is one line, with the task's words, run as its button would be. `docs` goes with `lists`.
 */
function toolTasks(plugins: PluginList | undefined, sections: NavSection[], lists: ReturnType<typeof findTabs>, docs: (PageDoc | undefined)[]) {
  const seen = new Set(sections.flatMap((s) => s.tabs.map((t) => t.to)));
  return (plugins?.plugins || []).map((p) => {
    const where = p.section?.label || p.name;
    const found: { f: Found; more: string[]; common: boolean; task: boolean }[] = [];
    const add = (id: string, label: string, rest: Partial<Found>, more: string[] = [], common = false, task = false) =>
      found.push({ f: { id, kind: "task", label, where, to: "", ...rest }, more, common, task });
    for (const t of Array.isArray(p.tasks) ? p.tasks : []) {
      const o = t?.opens;
      if (!o || typeof t.label !== "string" || !t.label.trim()) continue;
      const id = `task:${p.id}:${t.key}`, line = typeof t.line === "string" ? t.line : undefined, put = (rest: Partial<Found>) => add(id, t.label, { line, ...rest }, words(t.words), t.common === true, true);
      if (o.form) { if (formApi(p.id, o.form)) put({ start: { plugin: p.id, action: { key: String(t.key), label: t.label, form: o.form } } }); }
      else if (o.tab) { if (seen.has(tabPath(p.id, o.tab))) put({ to: tabPath(p.id, o.tab) }); }
      else if (o.setting) { if (seen.has(settingsPath(p.id))) put({ to: settingsPath(p.id), setting: o.setting }); }
      else if (isSlow(o.page)) { const tab = slowTab(p); if (tab && seen.has(tabPath(p.id, tab.key))) put({ to: slowPath(p.id, tab.key) }); }
      else if (o.page) { const to = pagePlace(p.id, p.tabs, o.page); if (to) put({ to }); }
    }
    const withForm = (form: string) => found.find((x) => x.f.start?.action.form === form);
    for (const r of p.request_types) {
      if (typeof r?.label !== "string" || !r.label.trim() || typeof r.form !== "string" || !formApi(p.id, r.form)) continue;
      const same = withForm(r.form);
      if (!same) add(`act:${p.id}:${r.form}`, r.label, { start: { plugin: p.id, action: { key: String(r.key), label: r.label, form: r.form } } });
      else if (same.task) same.more.push(r.label);
    }
    lists.forEach((l, n) => {
      if (l.plugin !== p.id) return;
      for (const a of docs[n]?.actions || []) {
        if (a.form ? !formApi(p.id, a.form) : !a.plan) continue;
        const from = { source: l.source };
        const same = a.form ? withForm(a.form) : undefined;
        if (!same) add(`act:${p.id}:${a.form ?? a.key}`, a.label, { start: { plugin: p.id, action: a, from } });
        // The task's or the request type's words stay, so the line does not change under the person once the list is read.
        else if (!same.f.start!.from) { same.f = { ...same.f, start: { plugin: p.id, from, action: { ...a, label: same.f.label } } }; same.more.push(a.label); }
      }
    });
    return { plugin: p.id, tasks: found.map((x) => ({ e: entry(x.f, { words: x.more }), common: x.common })) };
  });
}

/** Every setting a tool describes, with its value once read. A tool that does not answer has its settings here, and no values. */
function toolSettings(docs: (SettingsDoc | undefined)[]): Entry[] {
  return docs.flatMap((d) => (!d?.plugin || !Array.isArray(d.sections) ? [] : d.sections.flatMap((s) => s.fields.map((f) => entry(
    { id: `set:${d.plugin.id}:${f.key}`, kind: "set", label: f.label, line: f.help, where: `Settings · ${d.plugin.label} · ${s.label}`, to: settingsPath(d.plugin.id), setting: f.key,
      now: d.answering && !d.problem && d.values ? sayable(f, d.values[f.key]) : undefined },
    { place: `${d.plugin.label}\n${d.plugin.name}\n${s.label}`, words: words(f.words) })))));
}

/** Every page in this person's menu, with the words its tool or the console finds it by. */
function pageEntries(plugins: PluginList | undefined, sections: NavSection[]): Entry[] {
  const said = new Map((plugins?.plugins || []).flatMap((p) => p.tabs.map((t) => [tabPath(p.id, t.key), words(t.words)] as const)));
  return sections.flatMap((s) => s.tabs.map((t, n) => entry({ id: `page:${t.to}`, kind: "page", label: t.label, where: s.label, to: t.to },
    { words: said.get(t.to) ?? PAGE_WORDS[t.to], lead: n === 0 && s.key.startsWith("plugin:") ? s.label : undefined })));
}

/** The tools whose lists are buckets or servers: with one of them the rows' group is called that. */
const BUCKETS_OR_SERVERS = ["s3", "buckets", "ec2"];
const TITLE: Record<Exclude<Kind, "row">, string> = { task: "Tasks", set: "Settings", page: "Pages" };
const ICON = { task: Play, set: SlidersHorizontal, page: ArrowRight, row: Boxes };

/** The first typed word found in a name, marked. */
function Marked({ text, typed }: { text: string; typed: string[] }) {
  const small = text.toLowerCase();
  const w = small.length === text.length ? typed.find((x) => x.length > 1 && small.includes(x)) : undefined;
  if (!w) return <>{text}</>;
  const at = small.indexOf(w);
  return <>{text.slice(0, at)}<span className="rounded-[3px] bg-accent-soft">{text.slice(at, at + w.length)}</span>{text.slice(at + w.length)}</>;
}

/** The height in sight: on a phone the keyboard takes half the screen, and the box ends above it. What the box's own lines take of it is
 *  in its classes, so that it grows with the reader's text (at twice the size it would be higher than the window). */
function useSight(open: boolean): number | undefined {
  const [sight, setSight] = useState<number>();
  useEffect(() => {
    const seen = window.visualViewport;
    if (!open || !seen) return;
    const look = () => setSight(Math.round(seen.height));
    look();
    seen.addEventListener("resize", look);
    return () => seen.removeEventListener("resize", look);
  }, [open]);
  return sight;
}

/** While the lists are read; says so when a tool is slow, since what it lists is not found yet. */
function Reading() {
  return <>{useSlow() ? "Still reading the lists. A tool is slow to answer; its rows show once it does." : "Reading the lists…"}</>;
}

/** The tool list itself could not be read. Nothing found (q given): that is said first, as the words may well be a tool's.
 *  Something found among the console's own pages: said at the foot of the box, as what is found is not all there is.
 *  `id` names the sentence, so the search box can be described by it: a screen reader says it with the box, and would pass the
 *  foot in silence, as it is there when the box opens and does not change. */
function ToolsNotRead({ id, q, error, again, asking }: { id: string; q?: string; error: unknown; again: Again; asking: boolean }) {
  const words = <p id={id} className="text-warn">The list of your tools can’t be read right now, so this search doesn’t cover them.{because(error)}</p>;
  return (
    <CardFailed what="the tools" className={q === undefined ? "mb-2" : "items-center"} again={again} asking={asking}>
      {q === undefined ? <div data-testid="tools-not-searched">{words}</div>
        : <div role="status">{words}<p className="mt-1 text-caption">No other page matches “{q}”.</p></div>}
    </CardFailed>
  );
}

/** The card of an action picked in Ctrl K, over whatever page is open: the same form, plan and confirm as its button. */
function StartCard({ start }: { start: Start }) {
  const { run, panel } = usePluginActions(start.plugin);
  const began = useRef(false);
  useEffect(() => {
    if (began.current) return;
    began.current = true;
    run(start.action, start.from);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return panel;
}

/**
 * Ctrl K, ⌘K or /: finds the tasks, settings and pages this person may open, by their names and by everyday words, and the rows (a bucket, a
 * server) of the lists marked find. It opens things and changes nothing.
 */
export function CommandMenu({ open, setOpen, onHelp, sections, plugins, toolsReading = false, toolsFailed }: {
  open: boolean; setOpen: (o: boolean) => void; onHelp: () => void; sections: NavSection[]; plugins?: PluginList;
  /** The tool list itself is not read yet (the first moment of a page load): the tools' pages, actions and rows are not known. */
  toolsReading?: boolean;
  /** The tool list could not be read and there is no earlier answer: said in the box, since the tools were never looked through. */
  toolsFailed?: { error: unknown; again: Again; asking: boolean };
}) {
  const [q, setQ] = useState("");
  const [ix, setIx] = useState(0);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [started, setStarted] = useState<{ n: number; start: Start } | null>(null);
  // An action's card belongs to the page it was opened over: it goes when that page does, as a page's own cards do.
  useEffect(() => setStarted(null), [pathname]);

  // The words Enter was pressed on while they found nothing and the reading was not over: what they find opens once it is.
  const [held, setHeld] = useState<string | null>(null);

  useEffect(() => { setHeld(null); if (open) { setQ(""); setIx(0); } }, [open]);

  // The same cache as the tab's own page, so an open list costs nothing and a fresh one is read once. Only while the box
  // is open: a list still on its way when it closes is given up.
  const lists = findTabs(plugins, sections);
  const pages = useQueries({ queries: (open ? lists : []).map((l) => ({
    queryKey: ["plugins", l.plugin, "page", l.source], retry: false, staleTime: 30_000,
    queryFn: ({ signal }) => getPage(l.url, { left: signal }),
  })) });
  const docs = pages.map((p) => p.data);
  const stamp = pages.map((p) => p.dataUpdatedAt).join(",");
  // The tools' settings and their values: only once the box is open, and only for somebody who has them in the menu. A tool that has only a
  // settings page of its own is not asked (it would answer 404); that page is found as a page.
  const me = useMe().data, team = isTeam(me), person = me?.person?.id;
  const inMenu = new Set(sections.flatMap((s) => s.tabs.map((t) => t.to)));
  const withSettings = team ? (plugins?.plugins || []).filter((p) => p.settings && !p.only_own_page && inMenu.has(settingsPath(p.id))) : [];
  const asked = useQueries({ queries: (open ? withSettings : []).map((p) => ({
    queryKey: ["plugin-settings", p.id], retry: false, staleTime: 30_000,
    queryFn: () => getJson<SettingsDoc>(settingsApi(p.id)),
  })) });
  // "It has none" is an answer too, where the tool list does not say so.
  const none = (e: unknown) => e instanceof ApiError && e.status === 404;
  const settingsStamp = asked.map((s) => s.dataUpdatedAt).join(",");

  const byTool = useMemo(() => toolTasks(plugins, sections, lists, docs), [plugins, sections, stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  const own = useMemo(() => ownTasks(sections, team), [sections, team]);
  const entries = useMemo(() => ({
    task: [...byTool.flatMap((t) => t.tasks.map((x) => x.e)), ...own.map((x) => x.e)],
    set: [...toolSettings(asked.map((s) => s.data)), ...ownSettings(sections)],
    page: pageEntries(plugins, sections),
  }), [byTool, own, settingsStamp, sections, plugins, open]); // eslint-disable-line react-hooks/exhaustive-deps
  // Lists that could not be read are named, so finding nothing in them is not read as nothing there.
  const failures = useFailures([...lists.map((l, n) => ({ key: `${l.plugin} ${l.source}`, error: pages[n]?.error, data: pages[n]?.data })),
    ...withSettings.map((p, n) => ({ key: `${p.id} settings`, error: none(asked[n]?.error) ? null : asked[n]?.error, data: asked[n]?.data }))]);
  const reads = [...pages, ...asked];
  const failed = reads.filter((_, n) => !!failures[n]);
  const unread = [...lists.map((l) => `${l.label} (${l.section})`), ...withSettings.map((p) => `Settings (${p.section?.label || p.name})`)].filter((_, n) => !!failures[n]);
  const lookFor = useDeferredValue(q);

  const rowOf = (l: (typeof lists)[number], r: ReturnType<typeof listRows>[number]): Found => {
    const at = tabPath(l.plugin, l.tab);
    return { id: `row:${l.plugin}/${l.tab}/${r.key}`, kind: "row", label: r.title, where: `${l.section} · ${l.label}`, line: r.line || r.status || undefined,
      to: r.open ? `${at}?open=${encodeURIComponent(whole(r.key))}` : `${at}?q=${encodeURIComponent(whole(r.title))}` };
  };
  /** What was opened from the box before, as long as this person may still open it. */
  const again = (id: string): Found | undefined => {
    if (!id.startsWith("row:")) return [...entries.task, ...entries.set, ...entries.page].find((e) => e.f.id === id)?.f;
    const n = lists.findIndex((l) => id.startsWith(`row:${l.plugin}/${l.tab}/`));
    const r = n < 0 ? undefined : readList(docs[n]).rows.find((x) => id === `row:${lists[n].plugin}/${lists[n].tab}/${x.key}`);
    return r && rowOf(lists[n], r);
  };
  /** The rows' group: buckets and servers, or the names of the lists they were found in. */
  const rowsTitle = (from: string[]) => {
    const kinds = [...new Set(from)];
    return lists.some((l) => BUCKETS_OR_SERVERS.includes(l.plugin)) ? "Buckets and servers" : kinds.slice(0, NAMED).join(", ") + (kinds.length > NAMED ? " and more" : "");
  };

  // What a query finds, in its groups. Before anything is typed: what was opened lately, common tasks, and each entry's first page.
  const search = (text: string): Group[] => {
    const typed = wordsOf(text);
    if (!typed.length) {
      const group = (kind: Group["kind"], title: string, items: Found[]): Group => ({ kind, title, items, all: items.length, best: 0 });
      const menu = sections.flatMap((s) => (s.key.startsWith("plugin:") ? [s.key.slice("plugin:".length)] : []));
      const common = [...menu.map((id) => byTool.find((t) => t.plugin === id)?.tasks ?? []), own].map((t) => t.filter((x) => x.common).map((x) => x.e.f));
      const first = new Set(sections.filter((s) => !s.dim).map((s) => s.tabs[0]?.to));   // a tool that is not installed: only when it is searched for
      return [group("lately", "Opened lately", lately(person).map(again).filter((f): f is Found => !!f)), group("common", "Common tasks", spread(common)),
        group("page", "Pages", entries.page.map((e) => e.f).filter((f) => first.has(f.to)))].filter((g) => g.items.length);
    }
    const groups = (["task", "set", "page"] as const).map((kind) => {
      const hits = entries[kind].flatMap((e) => { const s = score(e, typed); return s ? [{ s, f: e.f }] : []; });
      return { kind, title: TITLE[kind], all: hits.length, ...best(hits) };
    });
    const rows = lists.flatMap((l, n) => {
      const { rows: all, hays } = readList(docs[n]);
      return all.flatMap((r, i) => { const s = rowScore(hays[i], typed); return s ? [{ s, f: { l, r } }] : []; });
    });
    const top = best(rows);
    return inOrder([...groups, { kind: "row", title: rowsTitle(rows.map((x) => x.f.l.label)), all: rows.length, best: top.best, items: top.items.map(({ l, r }) => rowOf(l, r)) }]);
  };
  const groups = useMemo(() => search(lookFor), [sections, lookFor, entries, stamp, open, person]); // eslint-disable-line react-hooks/exhaustive-deps
  const items = useMemo(() => groups.flatMap((g) => g.items), [groups]);
  const reading = open && reads.some((p, n) => p.isLoading && !failures[n]);
  // The picked option, kept on the list as it changes: an arrow pressed on no results, or rows that arrive or go while
  // the lists are read, must not leave nothing picked, or Enter does nothing.
  const sel = items.length ? Math.min(Math.max(ix, 0), items.length - 1) : -1;
  const focus = useDialogFocus();
  const id = useId();
  const optionId = (k: number) => `${id}-o${k}`;
  const listRef = useRef<HTMLDivElement>(null);
  // The arrows move past the bottom of the box: the picked option is scrolled into view.
  useEffect(() => {
    if (sel >= 0) listRef.current?.querySelector(`[id="${optionId(sel)}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [sel, items]); // eslint-disable-line react-hooks/exhaustive-deps

  const run = (i: Found) => {
    setHeld(null);
    openedNow(person, i.id, (id) => reading || toolsReading || !!again(id));
    setOpen(false);
    setStarted((s) => (i.start ? { n: (s?.n || 0) + 1, start: i.start } : null));
    if (!i.start) navigate(i.to, i.setting ? { state: atSetting(i.setting) } : undefined);
  };
  // Enter pressed before the tools or their lists were read would find nothing and be lost. It is kept:
  // the first thing the same words find opens, once it is sure to be the first. A page with that very name is, as soon as the tools are read
  // (nothing stands before it); anything else only when every list and setting is read, since one still on its way may put a better name
  // before it. Nothing found at the end says so, as ever. Other words, or the box closed, let it go.
  useEffect(() => {
    if (held === null || lookFor !== q) return;
    if (!open || held !== q) { setHeld(null); return; }
    if (toolsReading) return;
    const first = items[0];
    if (first && (!reading || (first.kind === "page" && groups[0].best >= EXACT))) run(first);
    else if (!reading) setHeld(null);
  }, [held, open, q, lookFor, items, toolsReading, reading]); // eslint-disable-line react-hooks/exhaustive-deps
  const waiting = held !== null && held === q;
  // The sentence about the tools is on screen (at the foot, or where the results would be): the box is described by it.
  const toolsSaid = !toolsReading && !!toolsFailed && (items.length > 0 || !waiting);
  // Rows a list holds that the console cannot draw are not searched either, and that is said too.
  const lostRows = lists.map((_, n) => leftOutOf(docs[n], ["rows"]));
  const lostIn = lists.filter((_, n) => lostRows[n] > 0).map((l) => `${l.label} (${l.section})`);

  const typed = useMemo(() => wordsOf(lookFor), [lookFor]);
  const sight = useSight(open);
  let k = -1;   // each option's place among all of them, over the groups

  return (
    <>
    {started && <StartCard key={started.n} start={started.start} />}
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="no-print fixed inset-0 z-50 bg-black/35 backdrop-blur-[3px]" />
        <Dialog.Content {...focus} aria-modal="true" aria-label="Command menu" style={sight ? { "--sight": `${sight}px` } as CSSProperties : undefined}
          className="no-print fixed left-1/2 top-2 z-50 flex max-h-[calc(var(--sight,100dvh)-16px)] flex-col md:top-[12vh] md:max-h-[calc(var(--sight,100dvh)-12vh-8px)] w-[calc(100%-2rem)] max-w-[560px] -translate-x-1/2 overflow-hidden rounded-card border border-line bg-panel shadow-[var(--shadow)]">
          <Dialog.Title className="sr-only">Command menu</Dialog.Title>
          <Dialog.Description className="sr-only">{HINT}. Shows only what you may open.</Dialog.Description>
          <div className="flex shrink-0 items-center gap-2 border-b border-line px-4 focus-within:border-accent focus-within:shadow-[inset_0_-1px_0_rgb(var(--accent))]">
            <Search className="size-4 text-muted" aria-hidden />
            <input data-initial-focus value={q} maxLength={SEARCH_MAX} placeholder={HINT}
              aria-label={HINT} role="combobox" aria-expanded aria-autocomplete="list"
              aria-controls={`${id}-list`} aria-describedby={toolsSaid ? `${id}-tools` : undefined} aria-activedescendant={sel >= 0 ? optionId(sel) : undefined}
              className="h-12 min-w-0 flex-1 bg-transparent text-[15px] outline-none"
              onChange={(e) => { setQ(e.target.value); setIx(0); setHeld(null); }}
              onKeyDown={(e) => {
                // Half-made letters (Japanese, Chinese): Enter and the arrows are the writing aid's.
                if (e.nativeEvent.isComposing) return;
                // The one box its own shortcut works in: the same keys close it again.
                if (isOwnSearchKey(e.nativeEvent)) { e.preventDefault(); if (!e.repeat) setOpen(false); return; }
                if (e.key === "ArrowDown") { e.preventDefault(); setIx(Math.max(Math.min(sel + 1, items.length - 1), 0)); }
                if (e.key === "ArrowUp") { e.preventDefault(); setIx(Math.max(sel - 1, 0)); }
                // Enter opens what the words typed so far find, even when the list on screen is a moment behind
                // (found by the browser tests: typing fast and pressing Enter opened Home).
                if (e.key === "Enter") {
                  const now = lookFor === q ? items : search(q).flatMap((g) => g.items);
                  const pick = now[lookFor === q ? sel : 0];
                  if (pick) { e.preventDefault(); run(pick); }
                  // Nothing yet, and not everything is read: it says so and waits, where the key was lost before.
                  else if (toolsReading || reading) { e.preventDefault(); setHeld(q); }
                }
              }} />
            <kbd className="hidden text-[11px] text-muted md:inline">Esc</kbd>
            <Dialog.Close className="touch-44 shrink-0 rounded-control px-2 py-1 text-[14px] font-medium text-accent md:hidden">Close</Dialog.Close>
          </div>
          {/* No Tab stop of its own, as a box that scrolls is otherwise: the search box's arrows move in it. */}
          <div ref={listRef} id={`${id}-list`} tabIndex={-1} className="max-h-[max(120px,calc(var(--sight,100dvh)-130px))] min-h-[80px] overflow-y-auto overflow-x-hidden p-2 outline-none md:max-h-[min(52vh,max(120px,calc(var(--sight,100dvh)-130px)))]" role="listbox" aria-label="Results">
            {items.length === 0 && <div className="p-6 text-center text-muted">{waiting ? <div role="status"><p>Still reading. What “{q}” finds opens once it is read.</p><p className="mt-1 text-caption">Change the words, or press Esc, to stay here.</p></div>
              : toolsReading ? "Reading the tools…" : toolsFailed ? <ToolsNotRead id={`${id}-tools`} q={q} {...toolsFailed} /> : reading ? <Reading /> : <><p className="font-medium text-fg">Nothing found for “{q}”.</p><p className="mt-1 text-caption">Try another word, for example “cost”, “access” or the name of a bucket.</p></>}</div>}
            {groups.map((g, n) => (
              <div key={g.kind} role="group" aria-labelledby={`${id}-g${n}`}>
                <div id={`${id}-g${n}`} className="px-2 pb-1 pt-2 text-caption font-medium text-muted">{g.title}{g.all > g.items.length && `, ${EACH} of ${g.all}`}</div>
                {g.items.map((i) => {
                  const at = ++k, Icon = ICON[i.kind];
                  return (
                    <button key={i.id} id={optionId(at)} type="button" role="option" aria-selected={at === sel} tabIndex={-1}
                      // Said whole: the letters marked in a name would be read as pieces.
                      aria-label={[i.label, i.line, i.where, i.now && `Now: ${i.now}`].filter(Boolean).join(", ")}
                      onMouseEnter={() => setIx(at)} onClick={() => run(i)}
                      className={cn("touch-44 flex min-h-10 w-full items-center gap-3 rounded-control px-2 py-1.5 text-start", at === sel && "bg-panel-2 ring-1 ring-inset ring-accent")}>
                      <Icon className={cn("size-4 shrink-0 text-muted", i.kind === "page" && "rtl:-scale-x-100")} aria-hidden />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate", i.kind === "row" && "font-mono text-[13px]")}><Marked text={i.label} typed={typed} /></span>
                        {i.line && <span className="block truncate text-caption text-muted">{i.line}</span>}
                      </span>
                      {/* Where it is never takes more than its share: the name before it is what tells the results apart. */}
                      <span className="max-w-[45%] shrink-0 text-end text-caption text-muted">
                        <span className="block truncate">{i.where}</span>{i.now && <span className="block truncate">Now: {i.now}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="flex shrink-0 items-end justify-between gap-3 border-t border-line px-4 py-2 text-caption text-muted">
          <div role="status" className="min-w-0">
            {unread.length > 0 && (
              <CardFailed what="the lists not read" className="mb-2" asking={failed.some((p) => p.isFetching)} again={(how) => Promise.all(failed.map((p) => p.refetch(how))).then((r) => ({ isError: r.some((x) => x.isError) }))}>
                <div className="text-warn">{unread.slice(0, NAMED).join(", ")}{unread.length > NAMED && ` and ${unread.length - NAMED} more`} could not be read; {unread.length > 1 ? "their" : "its"} rows are not searched.</div>
              </CardFailed>
            )}
            {lostIn.length > 0 && (
              <div className="mb-2 text-warn" data-testid="rows-left-out">
                Part of {lostIn.slice(0, NAMED).join(", ")}{lostIn.length > NAMED && ` and ${lostIn.length - NAMED} more`} is not in this search. Look under Settings &gt; Updates.
              </div>
            )}
            {items.length > 0 && !toolsReading && toolsFailed && <ToolsNotRead id={`${id}-tools`} {...toolsFailed} />}
            {items.length > 0 && (toolsReading ? <div>Reading the tools…</div> : reading && <div><Reading /></div>)}
            <span className="max-md:hidden">↑ ↓ to move · Enter to open</span><span className="block">Shows only what you may open</span>
          </div>
          {/* Not on a phone, which has no such keys. */}
          <button type="button" onClick={onHelp} className="hidden shrink-0 rounded-[4px] underline hover:text-fg md:inline">Keyboard shortcuts</button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
    </>
  );
}
