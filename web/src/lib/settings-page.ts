import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { ApiError, getJson } from "@/lib/api";
import { actionWithKey, exact, flag, num, obj, some, text, tone } from "@/lib/page-shape";
import type { Action, PluginTone } from "@/lib/plugins";

// A settings page the tool sends itself, as data (contract section 5, "A settings page the tool sends"): its connection, switches
// whose press is a plan, a list the tool searches and pages, and what may be kept. Drawn by components/blocks/settings-page.tsx.

/** `source`: a button that reads the page again, AWS and all ("Check again"). */
export type SentButton = Action & { source?: string };
export interface SentRow { key: string; title: string; line?: string; region?: string; open?: string; tone?: PluginTone; button?: SentButton }
export interface SentNote { title: string; line?: string; button?: SentButton }
export interface SentList { line?: string; rows: SentRow[]; q: string; page: number; pages: number; matched?: number; total?: number; note?: string; empty?: SentNote; button?: SentButton }
/** A page of settings the tool sends whole. */
export interface SentSettings {
  title: string; line?: string; pill?: { text: string; tone: PluginTone }; titles: Record<string, string>;
  empty?: SentNote; wrong?: SentNote; connection: { label: string; value: string }[];
  settings: { key: string; label: string; line?: string; why?: string; button?: SentButton }[];
  apps?: SentList; stored?: { rows: SentRow[]; empty?: SentNote }; not_yet?: string;
}

type Spec = (v: unknown) => unknown;
const rereads = obj({ label: text, source: exact }, ["label", "source"]);
/** A plan or a form as anywhere, or an address that reads the page again; a button that does nothing is not drawn. */
const button: Spec = (v) => {
  const a = actionWithKey(v) ?? rereads(v);
  return a && { ...(a as object), key: (a as Action).key ?? (a as Action).label };
};
const note = obj({ title: text, line: text, button }, ["title"]);
const row = obj({ key: exact, title: text, line: text, region: text, open: exact, tone, on: flag, button }, ["key", "title"]);
const titles: Spec = (v) => (v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, w]) => [k, text(w)]).filter(([, w]) => w)) : undefined);
const shape = obj({
  title: text, line: text, pill: obj({ text, tone }, ["text"], { tone: "idle" }), titles, empty: note, wrong: note, not_yet: text,
  connection: some(obj({ label: text, value: text }, ["label", "value"])),
  settings: some(obj({ key: exact, label: text, line: text, why: text, button }, ["key", "label"]), "key"),
  apps: obj({ line: text, rows: some(row, "key"), q: exact, page: num, pages: num, matched: num, total: num, note: text, empty: note, button }, [], { rows: [], q: "", page: 1, pages: 1 }),
  stored: obj({ rows: some(row, "key"), empty: note }, [], { rows: [] }),
}, [], { title: "", titles: {}, connection: [], settings: [] });

/** That page, cleaned; null when the answer is something else. */
export function cleanSettingsPage(raw: unknown): SentSettings | null {
  return raw && typeof raw === "object" && (raw as { kind?: unknown }).kind === "settings" ? shape(raw) as SentSettings : null;
}

/** What the page asks for: a search, a page of the list, and a sample's other state. */
export interface Asked { q: string; page: number; example?: string }
/** The key one such page is kept under. */
export const settingsPageKey = (plugin: string, a: Asked) => ["plugins", plugin, "settings-page", a.q, a.page, a.example || ""];

/** Reads it; `fresh`: the tool looks in AWS again first. */
export async function readSettingsPage(plugin: string, a: Asked, fresh = false): Promise<SentSettings> {
  const p = new URLSearchParams({ ...(a.q ? { q: a.q } : {}), ...(a.page > 1 ? { page: String(a.page) } : {}), ...(a.example ? { example: a.example } : {}), ...(fresh ? { fresh: "1" } : {}) });
  const doc = cleanSettingsPage(await getJson<unknown>(`/api/v1/plugins/${encodeURIComponent(plugin)}/settings-page${p.size ? `?${p}` : ""}`));
  if (!doc) throw new ApiError(502, "The tool sent settings the console cannot read.");
  return doc;
}

/** The page as it is asked for now. The one before stays while a search or another page of the same tool is read. */
export const useSettingsPage = (plugin: string, a: Asked, on: boolean) =>
  useQuery({ queryKey: settingsPageKey(plugin, a), enabled: on, retry: false, queryFn: () => readSettingsPage(plugin, a),
    placeholderData: (before, was) => (was?.queryKey[1] === plugin && was.queryKey[5] === (a.example || "") ? keepPreviousData(before) : undefined) });
