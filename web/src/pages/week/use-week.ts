import { listed } from "@/lib/format";
import { programOf } from "@/lib/tool-program";
import { LEDGER } from "@/lib/ledger";
import { useQueries, useQuery } from "@tanstack/react-query";
import { overviewTab, useNeedsCount } from "@/components/blocks/needs-count";
import { notOn } from "@/components/blocks/plugin-kit";
import { OFF_WORDS } from "@/components/blocks/tool-off";
import { useFailure } from "@/components/blocks/tool-read";
import { ApiError, getJson } from "@/lib/api";
import { readWeek, WEEK as CATALOG_WEEK } from "@/lib/catalog-week";
import { fileApi, readPart } from "@/lib/list-file";
import { getPage } from "@/lib/page-shape";
import { pageApi, tabPath, usePluginNeeds, usePlugins, type BoardNote, type BoardRanked, type PageDoc, type PluginInfo } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { offTools, useToolStates } from "@/lib/tool-page";
import { brokeItems, brokeNotes, brokenFirst, brokeRuns, costWeek, moment, when, whoWeek, type Broke, type WhoWeek } from "@/lib/week";
import { W } from "./words";

// What the Weekly summary reads, from the tools this person may open. What broke comes from each tool that keeps it (Glue its runs, EC2 its own
// notes, Bedrock its days, Redshift and S3 their times), the changes from CloudTrail and Catalog, what each day cost from Costs. What no tool keeps is not known, and the page says so (docs/console-plugins.md, "The Weekly summary").

/** The tools the summary asks for by their id. */
export const GLUE = "glue", TRAIL = "cloudtrail", COSTS = LEDGER, CATALOG = "catalog";
/** These have nothing of their own that runs and can break. Every other tool may. */
const NOTHING_RUNS = [TRAIL, COSTS, CATALOG];
/** CloudTrail's list of changes for 168 hours, the 7 days. */
export const CHANGES = "/v1/pages/changes?day=168";
const RUNS = "/v1/pages/work/runs/csv", NOTES = "/v1/pages/csv/broke";
const WEEK = 7 * 86_400_000;
/** A tool that notes what broke and looked longer ago than this may have missed something. */
const STALE = 86_400_000;
/** At most this many parts of a tool's file: 20,000 rows. With more, the count is "At least". */
const PARTS = 4;
const KEEP = 5 * 60_000;

/** A tool's name as the menu has it. */
export const labelOf = (p: PluginInfo) => p.section?.label || p.name;
/** A tool's first page in the console. */
export const homeOf = (p: PluginInfo) => tabPath(p.id, overviewTab(p)?.key || p.tabs[0]?.key || "");
/** Where a tool's page stands in the console; its overview when it has no such tab. */
export const placeIn = (p: PluginInfo, source: string) => { const tab = p.tabs.find((t) => t.source.split("?")[0] === source); return tab ? tabPath(p.id, tab.key) : homeOf(p); };
/** The same for one thing of a list ("/v1/pages/buckets/NAME"): the list's tab with that thing's card open. */
export function thingIn(p: PluginInfo, source: string) {
  const cut = source.lastIndexOf("/"), list = p.tabs.find((t) => t.kind === "list" && t.source.split("?")[0] === source.slice(0, cut));
  if (!list || p.tabs.some((t) => t.source.split("?")[0] === source)) return placeIn(p, source);
  let key = source.slice(cut + 1);
  try { key = decodeURIComponent(key); } catch { /* as the tool sent it */ }
  return `${tabPath(p.id, list.key)}?${new URLSearchParams({ open: key })}`;
}

/** The tools that are here for this person and turned on. A tool with a page of its own says whether it is on; any other, or one that could not say, says it on
 *  its first page, as on its card on Home (the same read, one key). Until that page is here nothing more is asked of the tool (`asks`), and of one
 *  that is not connected never; the page is read again every minute, so one that is connected later is asked then. One that does not answer is asked, and said. */
export function useWeekTools() {
  const me = useMe().data, plugins = usePlugins(me), states = useToolStates(me, plugins.data);
  const off = offTools(states.data), known = !states.isPending || states.fetchStatus === "idle";
  const here = plugins.data?.plugins || [], may = here.filter((p) => !off.has(p.id) && (known || !p.setup_page));
  const look = may.filter((p) => states.data?.tools[p.id]?.on !== true && overviewTab(p));
  const first = useQueries({ queries: look.map((p) => { const source = overviewTab(p)!.source; return { queryKey: ["plugins", p.id, "page", source], enabled: known, retry: false, refetchInterval: 60_000,
    queryFn: ({ signal }: { signal: AbortSignal }) => getPage(pageApi(p.id, source)!, { left: signal }) }; }) });
  const not = new Set(look.filter((_, i) => { const doc = first[i].data as PageDoc | undefined; return !!doc && notOn(doc); }).map((p) => p.id));
  const waits = new Set(look.filter((_, i) => !first[i].data && !first[i].isError).map((p) => p.id));
  const tools = may.filter((p) => !not.has(p.id)), tool = (id: string) => tools.find((p) => p.id === id);
  return { tools, here, ready: !!plugins.data && known, tool, asks: (id: string) => !waits.has(id),
    /** Why a tool's part is not here: it is not turned on, or (`none`) not in this person's menu. */
    away: (id: string, none: string) => { const p = here.find((x) => x.id === id); return p && !tool(id) ? OFF_WORDS.notOn(labelOf(p)) : none; } };
}
/** What useWeekTools gives each part. */
type Tools = ReturnType<typeof useWeekTools>;

/** A part of the page: read, still reading, not here for this person, or not to be had (`old`: the tool is too old for it). */
export type Part<T> = { state: "ok"; data: T } | { state: "reading" | "away" | "failed" | "old" };
/** How a part stands, from its tool and its reading. */
function part<T>(ready: boolean, tool: PluginInfo | undefined, q: { data?: T | null; error: unknown; isError: boolean }): Part<T> {
  if (!ready) return { state: "reading" };
  if (!tool) return { state: "away" };
  if (q.data) return { state: "ok", data: q.data };
  if (q.isError) return { state: q.error instanceof ApiError && q.error.status === 404 ? "old" : "failed" };
  return { state: q.data === null ? "old" : "reading" };
}

/** What needs somebody now, and which tools could not say. */
export function useNeedsPart({ here }: Tools) {
  // A failure stays while it is asked again, as on Home's own card.
  const me = useMe().data, needs = usePluginNeeds(me), count = useNeedsCount(), failure = !!useFailure("week needs", needs);
  return { items: needs.data?.items || [], own: count.own, total: count.total, quiet: needs.data?.not_answering || [], starting: (needs.data?.starting || []).map((name) => programOf(here.find((p) => p.name === name) ?? { id: name })),
    at: needs.dataUpdatedAt, failed: failure && !needs.data, reading: !needs.data && !failure || (count.reading && !needs.data?.starting?.length),
    labelOf: (id: string, name: string) => { const p = here.find((x) => x.id === id); return p ? labelOf(p) : name; }, again: needs.refetch };
}

/** What one tool sent about the week. */
interface BrokeWeek { rows: Broke[]; /** The tool could not read its cloud just now: older ones, or not all. */ unread: string; /** There is more than was read. */ cut: boolean;
  /** For a tool that notes it itself: from when on (null: nothing noted yet), and when it last looked. Not there: it knows the whole week. */ notes?: { since: number | null; read: number | null } }
/** Asks one tool what broke; null: it is too old to say. */
type Asked = (id: string, signal: AbortSignal) => Promise<BrokeWeek | null>;

/** A tool's file of the last 7 days, read in parts and put together. */
async function weekFile(id: string, source: string, signal: AbortSignal) {
  const texts: string[] = [];
  let after: string | null = null, unread = "", since: string | undefined, read: string | undefined;
  for (let n = 0; n < PARTS; n++) {
    const got = await readPart(fileApi(id, source)!, [["days", "7"]], after, signal);
    texts.push(n ? got.text.slice(got.text.indexOf("\n") + 1) : got.text);
    unread = got.unread || unread;
    if (!n) { since = got.since; read = got.read_at; }
    after = got.rows ? got.after : null;
    if (after === null) break;
  }
  return { text: texts.join(""), unread, cut: after !== null, since, read };
}
const runs: Asked = async (id, signal) => { const f = await weekFile(id, RUNS, signal), rows = brokeRuns(f.text, id); return rows && { rows, unread: f.unread, cut: f.cut }; };
const notes: Asked = async (id, signal) => {
  const f = await weekFile(id, NOTES, signal), got = brokeNotes(f.text, id);
  return got && { rows: got.rows, unread: f.unread, cut: f.cut || got.left, notes: { since: moment(f.since)?.at ?? null, read: moment(f.read)?.at ?? null } };
};
const items: Asked = async (id, signal) => {
  const answer = await getJson<{ unread?: string; first?: string | null }>(`/api/v1/plugins/${encodeURIComponent(id)}/broke`, signal), got = brokeItems(answer, id);
  return got && { rows: got.rows, unread: answer.unread || "", cut: got.left,
    // Redshift and S3 say themselves, in `unread`, when they last looked too long ago.
    ...(answer.first === undefined ? {} : { notes: { since: moment(answer.first)?.at ?? null, read: null } }) };
};
/** How each tool that keeps what broke hands it out. An older one answers 404, and then counts as one that keeps nothing. "buckets": S3 under its first id. */
const KEEPS: Record<string, Asked> = { [GLUE]: runs, ec2: notes, redshift: items, bedrock: items, s3: items, buckets: items };

/** What broke in the 7 days, from every tool that keeps a list, and why there may be more. */
export function useBroke({ tools, ready, asks }: Tools) {
  const asked = tools.filter((p) => Object.hasOwn(KEEPS, p.id));
  const got = useQueries({ queries: asked.map((p) => ({ queryKey: ["plugins", p.id, "week", "broke"], enabled: ready && asks(p.id), retry: false, staleTime: KEEP,
    queryFn: ({ signal }: { signal: AbortSignal }) => KEEPS[p.id](p.id, signal) })) });
  // 409: the tool is not turned on, so it keeps nothing, and to try again would not help.
  const off = (e: unknown) => e instanceof ApiError && e.status === 409;
  const now = Date.now(), all = asked.map((p, i) => ({ id: p.id, name: labelOf(p), ...part(ready && asks(p.id), off(got[i].error) ? undefined : p, got[i]) }));
  const ok = all.flatMap((x) => (x.state === "ok" ? [x] : [])), failed = all.filter((x) => x.state === "failed").map((x) => x.name), old = all.filter((x) => x.state === "old");
  const others = tools.filter((p) => !NOTHING_RUNS.includes(p.id) && !ok.some((x) => x.id === p.id) && !failed.includes(labelOf(p)));
  // Why there may be more than is counted, in words, beside the tools that keep nothing.
  const says = ok.flatMap(({ name, data: { notes: n, rows, unread } }) => !n ? [] : n.since === null ? (unread ? [] : [rows.length ? `${name} has information for only part of these 7 days.` : `${name} has not recorded anything yet.`])
    : [...(n.since > now - WEEK ? [`${name} has records only since ${when(n.since, now).replace(/^Today/, "today")}.`] : []), ...(n.read !== null && n.read < now - STALE ? [`${name} last looked on ${when(n.read, now)}.`] : [])]);
  const keep = ok.map((x) => x.name);
  if (keep.length && others.length) says.unshift(`${keep.length > 1 ? `${listed(keep)} keep` : `Only ${keep[0]} keeps`} a list of what broke. ${others.length === 1 ? `${labelOf(others[0])} does not.` : `${others.length} other tools do not.`}`);
  const whole: Part<{ rows: Broke[] }> = !ready || all.some((x) => x.state === "reading") ? { state: "reading" } : ok.length ? { state: "ok", data: { rows: brokenFirst(ok.flatMap((x) => x.data.rows)) } }
    : { state: failed.length ? "failed" : old.length ? "old" : "away" };
  return { ...whole, failed, says: says.join(" "), unread: ok.flatMap((x) => (x.data.unread ? [{ name: x.name, words: x.data.unread }] : [])),
    /** The tools that did not answer, or are too old for it, when none sent anything. */
    name: listed(failed.length ? failed : old.map((x) => x.name)),
    /** Where nothing would have been missed in silence: the tools that sent what they know. */
    seen: listed(ok.filter((x) => x.data.notes?.since !== null).map((x) => x.name)),
    of: (id: string) => all.find((x) => x.id === id)?.state,
    again: () => Promise.all(got.map((q) => q.refetch())),
    /** More may have broken than is counted: a tool that keeps nothing for a week or did not answer, or a reading that is not whole. */
    least: others.length > 0 || failed.length > 0 || says.length > 0 || ok.some((x) => !!x.data.unread || x.data.cut) };
}

/** What was spent in the 7 days, beside the 7 before. */
export function useCost({ ready, tool, away }: Tools) {
  const costs = tool(COSTS), tab = costs && overviewTab(costs);
  // The same read as Home's card (one key). It never asks AWS: Costs answers from its last reading.
  const q = useQuery({ queryKey: ["plugins", COSTS, "page", tab?.source], enabled: ready && !!tab, retry: false, refetchInterval: 60_000,
    queryFn: ({ signal }) => getPage(pageApi(COSTS, tab!.source)!, { left: signal }) });
  const refused = q.error instanceof ApiError && (q.error.status === 401 || q.error.status === 403);
  const week = q.data && !refused ? costWeek(q.data.answer, Date.now()) : undefined;
  return { ...part(ready, tab && costs, { data: week, error: q.error, isError: q.isError }), away: away(COSTS, W.noCosts), again: q.refetch };
}

/** How many changes AWS noted. refused: those AWS said no to. */
export interface ChangedWeek { total: number; refused: number; people: number; /** Null: an older CloudTrail, which does not count people and programs apart. */ who: WhoWeek | null }
const pageOf = (source: string) => getPage(pageApi(TRAIL, source)!);
/** What was changed in AWS, from CloudTrail, and who changed most. */
export function useChanged({ ready: known, tool, asks, away }: Tools) {
  const ready = known && asks(TRAIL), trail = tool(TRAIL), tab = trail && overviewTab(trail);
  const q = useQuery({ queryKey: ["plugins", TRAIL, "week", "changes"], enabled: ready && !!trail, retry: false, staleTime: KEEP,
    queryFn: async (): Promise<ChangedWeek | null> => {
      const all = await pageOf(CHANGES), total = all.paged?.total;
      if (total === undefined || all.paged?.filters.find((f) => f.key === "day")?.picked !== "168") return null;
      const who = all.paged!.filters.find((f) => f.key === "person");
      return { total, who: whoWeek((all as { week?: unknown }).week), people: (who?.choices.length || 0) + (who?.more || 0), refused: total ? (await pageOf(`${CHANGES}&show=no`)).paged?.total ?? 0 : 0 };
    } });
  const over = useQuery({ queryKey: ["plugins", TRAIL, "page", tab?.source], enabled: ready && !!tab, retry: false, refetchInterval: 60_000,
    queryFn: ({ signal }) => getPage(pageApi(TRAIL, tab!.source)!, { left: signal }) });
  const panels = ((over.data as PageDoc | undefined)?.board || []).flatMap((r) => r.panels || []);
  const ranked = panels.find((p): p is BoardRanked => p.kind === "ranked" && /^who changed most/i.test(p.title || p.switch[0]?.title || ""));
  // CloudTrail says itself when a part could not be read.
  const note = panels.find((p): p is BoardNote => p.kind === "note" && p.tone === "attention" && /missing/i.test(p.title));
  const got = part(ready, trail, q);
  return { ...got, name: trail ? labelOf(trail) : "", away: away(TRAIL, W.noTrail), note: note?.line || "", least: !!note || (got.state === "ok" && got.data.who?.complete === false), unknown: got.state === "ok" && !got.data.total && !!note,
    top: (ranked?.switch[0]?.rows || []).flatMap((r) => (r.value === null ? [] : [{ who: r.label, n: r.value }])), again: () => { void over.refetch(); return q.refetch(); } };
}

/** What was changed in Catalog: descriptions, owners, marks, words, and columns that came or went. An older Catalog does not send it ("old"). */
export function useCatalogWeek({ ready: known, tool, asks }: Tools) {
  const ready = known && asks(CATALOG), catalog = tool(CATALOG);
  const q = useQuery({ queryKey: ["plugins", CATALOG, "week", "changes"], enabled: ready && !!catalog, retry: false, staleTime: KEEP,
    queryFn: async () => readWeek((await getPage(pageApi(CATALOG, CATALOG_WEEK)!)).answer) });
  const got = part(ready, catalog, q);
  // Its columns may be known for a part of the week only; it says since when.
  return { ...got, name: catalog ? labelOf(catalog) : "", least: got.state === "failed" || (got.state === "ok" && !!got.data.data.note), again: q.refetch };
}

/** Everything the page shows. */
export function useWeek() {
  const all = useWeekTools();
  return { ...all, needs: useNeedsPart(all), broke: useBroke(all), cost: useCost(all), changed: useChanged(all), catalog: useCatalogWeek(all) };
}
/** Everything the page draws from. */
export type Week = ReturnType<typeof useWeek>;
