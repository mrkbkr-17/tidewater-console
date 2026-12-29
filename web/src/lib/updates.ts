import { useQuery } from "@tanstack/react-query";
import { isObj, listIn, obj, textIn } from "@/lib/shape";
import { getJson } from "./api";
import { isTeam } from "./queries";
import type { Me } from "./types";

// Shape of GET /api/v1/updates (tidewater_console/update_check.py).

/** Which releases this console takes: the tried ones, or the newest. */
export type Channel = "stable" | "edge";
/** One part of an offered set, and what is new in it. */
export interface UpdatePart { part: string; from: string | null; to: string; notes: string }
/** A newer set that is out. */
export interface UpdateOffer {
  set: string; channel: Channel; security: boolean; parts: UpdatePart[];
  /** A set this console must be on before it can take the offered one. */
  needs_first: string | null;
}
/** One installed Tidewater package as apt on this computer has it; a version that could not be read is null. */
export interface AptPart { package: string; name: string; installed: string | null; candidate: string | null; newer: boolean }
/** What apt on this computer says (an apt install; tidewater_console/apt.py, facts). No call to the internet is made for it. */
export interface AptView {
  /** current: nothing newer. newer: some part has a newer version. stale: the list is over a week old. never: no refresh
   *  time. unknown: the list is fresh but apt's answer could not be read. */
  state: "current" | "newer" | "stale" | "never" | "unknown";
  parts: AptPart[];
  /** When this computer last refreshed its package list (seconds), and how many whole days ago that is. */
  refreshed_at: number | null;
  days: number | null;
  channel: Channel | null;
  /** The host name this computer installs Tidewater from. */
  source: string | null;
  command: string;
}
/** All that Settings, Updates draws. */
export interface UpdatesView {
  check: "daily" | "off";
  channel: Channel;
  sample: boolean;
  running: { set: string; channel: string } | null;
  console: string | null;
  problem: string | null;
  checked_at: number | null;
  /** Whether the last check read the published list; null before the first one. */
  reached: boolean | null;
  why: string;
  offer: UpdateOffer | null;
  command: string;
  /** apt installed this console, so apt updates it, and command is apt's. */
  by_apt: boolean;
  /** On an apt install: what apt on this computer says. The page then draws its own view (pages/UpdatesApt.tsx). */
  apt: AptView | null;
  /** The file with these choices is damaged: one plain line naming it and what is wrong. */
  file_problem?: string | null;
}
/** Where the server answers for updates. */
export const PATH = "/api/v1/updates";
const text = (v: unknown) => textIn(v, { trim: false });
const textOrNull = (v: unknown): string | null => text(v) || null;
const channel = (v: unknown): Channel => (v === "edge" ? "edge" : "stable");

const APT_STATES = ["current", "newer", "stale", "never", "unknown"] as const;
function cleanApt(raw: unknown): AptView | null {
  if (!isObj(raw)) return null;
  const d = raw;
  const parts = listIn(d.parts).map(obj).filter((p) => text(p.name));
  const state = APT_STATES.find((s) => s === d.state) || "unknown";
  return {
    state, refreshed_at: typeof d.refreshed_at === "number" ? d.refreshed_at : null,
    days: typeof d.days === "number" && d.days >= 0 ? Math.floor(d.days) : null,
    channel: d.channel === "edge" || d.channel === "stable" ? d.channel : null, source: textOrNull(d.source),
    command: text(d.command),
    parts: parts.map((p) => ({ package: text(p.package), name: text(p.name), installed: textOrNull(p.installed),
      candidate: textOrNull(p.candidate), newer: p.newer === true && !!textOrNull(p.candidate) })),
  };
}

/** The answer with every part in the shape the page draws, so an odd one never blanks Home or the page. */
export function cleanUpdates(raw: unknown): UpdatesView {
  const d = obj(raw);
  const o = obj(d.offer);
  const run = obj(d.running);
  const parts = listIn(o.parts).map(obj).filter((p) => text(p.part) && text(p.to));
  return {
    check: d.check === "off" ? "off" : "daily", channel: channel(d.channel), sample: d.sample === true,
    running: text(run.set) ? { set: text(run.set), channel: text(run.channel) } : null,
    console: textOrNull(d.console), problem: textOrNull(d.problem),
    checked_at: typeof d.checked_at === "number" ? d.checked_at : null,
    reached: typeof d.reached === "boolean" ? d.reached : null, why: text(d.why),
    offer: text(o.set) ? {
      set: text(o.set), channel: channel(o.channel), security: o.security === true, needs_first: textOrNull(o.needs_first),
      parts: parts.map((p) => ({ part: text(p.part), from: textOrNull(p.from), to: text(p.to), notes: text(p.notes) })),
    } : null,
    command: text(d.command), by_apt: d.by_apt === true,
    file_problem: textOrNull(d.file_problem), apt: d.by_apt === true ? cleanApt(d.apt) : null,
  };
}

/** What is out for this console (console team only). Read every ten minutes; the server asks outside once a day. */
export const useUpdates = (me?: Me) =>
  useQuery({ queryKey: ["updates"], enabled: isTeam(me), refetchInterval: 600_000,
    queryFn: () => getJson<unknown>(PATH).then(cleanUpdates) });
