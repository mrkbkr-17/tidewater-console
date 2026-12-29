import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { ApiError, getJson, patchJson } from "@/lib/api";
import { keep, stored } from "@/lib/stored";
import { placeInBrowser, PLACE } from "@/pages/sign-in/state";

// Where the person is in the setup. The Tidewater computer keeps it (tidewater_console/setup_choices/kept.py), so the setup carries on in any
// browser. This page has a copy, read before a page of the setup is drawn; a change counts here at once and is sent. A server without this
// part, or somebody who may not run the setup: then this browser keeps it, as before.

/** The place on the server. */
export const KEPT = "/api/v1/setup/place";
/** What an older console kept in the browser. */
export const LEFT_AT = "tw_setup_left", BUDGET_ASKED = "tw_budget_asked";
const FIELDS = ["left", "fits", "page", "apart", "link", "signin", "way", "region", "main", "part", "budget"] as const;
type Field = (typeof FIELDS)[number];
/** What is kept; a field that is missing or null is not set. */
export type Kept = Partial<Record<Field, string | null>>;

let here: Kept | null = null, unsent: Kept = {}, sending = false, changes = 0;
const listeners = new Set<() => void>();
const put = (now: Kept | null) => { here = now; listeners.forEach((f) => f()); };
const follow = (f: () => void) => { listeners.add(f); return () => { listeners.delete(f); }; };

/** The copy of what the server keeps; null: this browser keeps it. */
export const keptNow = () => here;

async function send(): Promise<void> {
  if (sending) return;
  sending = true;
  try {
    while (Object.keys(unsent).length) {
      const now = unsent;
      unsent = {};
      try { await patchJson(KEPT, now); } catch (e) {
        if (!(e instanceof ApiError && e.status === 422)) unsent = { ...now, ...unsent };   // goes along with the next change
        return;
      }
    }
    for (const key of [PLACE, LEFT_AT, BUDGET_ASKED]) if (stored(key) !== null) keep(key, null);   // the server has it now
  } finally { sending = false; }
}

/** Keeps these fields on the server; null or undefined takes one away. False: this browser has to keep them. */
export function keepSetup(what: Kept): boolean {
  if (!here) return false;
  const now = here, fresh = Object.fromEntries(Object.entries(what).map(([k, v]) => [k, v || null]).filter(([k, v]) => (now[k as Field] ?? null) !== v)) as Kept;
  if (!Object.keys(fresh).length) return true;
  changes++;
  unsent = { ...unsent, ...fresh };
  put({ ...now, ...fresh });
  void send();
  return true;
}
/** Signed out: nothing of it stays in this browser. The server still has it. */
export const dropCopy = () => { unsent = {}; put(null); };

function read(raw: unknown): Kept | null | undefined {
  const doc = raw as { v?: unknown; kept?: unknown } | null;
  if (doc?.v !== 1 || doc.kept === undefined) return undefined;
  if (doc.kept === null || typeof doc.kept !== "object") return null;
  const all = doc.kept as Record<string, unknown>;
  return Object.fromEntries(FIELDS.flatMap((k) => (typeof all[k] === "string" ? [[k, all[k]]] : [])));
}
async function load(): Promise<boolean> {
  const before = changes;
  let got: Kept | null | undefined;
  try { got = read(await getJson(KEPT)); } catch (e) {
    if (!(e instanceof ApiError && [403, 404, 409].includes(e.status))) throw e;
  }
  if (got === undefined) { put(null); return false; }
  if (here && (sending || before !== changes)) return true;   // changed here meanwhile: that is newer
  if (got) { put({ ...got, ...unsent }); void send(); return true; }
  // Nothing was ever kept there: what this browser has from an older console goes up, once.
  put(here ?? {});
  const { fits, page, apart, link, part } = placeInBrowser();
  keepSetup({ fits, page, apart, link, part, left: stored(LEFT_AT), budget: stored(BUDGET_ASKED) });
  return true;
}

/** Reads it, and draws again when it changes. isPending: not known yet. */
export function useKept(enabled: boolean) {
  useSyncExternalStore(follow, keptNow);
  return useQuery({ queryKey: ["setup-place"], enabled, retry: false, queryFn: load });
}
