import { useQuery } from "@tanstack/react-query";
import { getJson } from "@/lib/api";

// The page of a tool before it is installed, as the tool's own package describes it (tidewater_console/tool_pages.py). The server has checked
// every value; here only the shape and the colour are looked at again, as the colour is set on the page.

/** A picture of the tool, sent by the tool. */
export interface Shot { label: string; alt: string; src: string; width: number; height: number }
/** One thing the tool can do. */
export interface Feature { title: string; text: string; /** Left out with a tick, or where the tool has one level only. */ level?: string; /** Off until it is turned on in Settings. */ off?: boolean; /** The setup has a tick of its own for it. */ tick?: boolean; /** A few words of the tool's own beside the level, such as "Fixed size only". */ label?: string }
/** What a tool says about itself before it is installed. */
export interface BeforePage {
  name: string; title: string; lead: string; /** #rrggbb, dark enough for white text on it. */ color: string; shots: Shot[];
  groups: { title: string; features: Feature[] }[]; levels: { title: string; text: string }[]; /** Which things it may change. */ which: string;
  /** For a tool without levels: its own line about the labels, and the start of the last card. */ intro?: string; how?: { title: string; text: string };
}
/** none: the tool sends no page. unread: this computer has no list of Tidewater's tools yet. */
export type Before = { state: "ready"; page: BeforePage } | { state: "none" | "unread" };

const NONE: Before = { state: "none" };
const COLOR = /^#[0-9a-f]{6}$/i;
/** Only this console's own address: a picture never comes from anywhere else. */
const PICTURE = /^\/api\/v1\/tool-pages\/[a-z0-9-]+\/[0-9a-f]{64}\.png$/;

/** Reads the server's answer about a tool that is not installed; a page that is not whole counts as none. */
export function readBefore(raw: unknown): Before {
  const doc = raw as { state?: unknown; page?: BeforePage } | null;
  if (doc?.state === "unread") return { state: "unread" };
  const p = doc?.state === "ready" ? doc.page : undefined;
  if (!p || !COLOR.test(p.color) || !Array.isArray(p.groups) || !Array.isArray(p.levels)) return NONE;
  return { state: "ready", page: { ...p, shots: (Array.isArray(p.shots) ? p.shots : []).filter((s) => PICTURE.test(s.src)) } };
}

/** Asked once while a page is open: the server reads the package list again when it has changed. */
export function useBefore(tool: string, on = true) {
  const q = useQuery({ queryKey: ["tool-before", tool], enabled: on, retry: false, staleTime: 60_000, networkMode: "always",
    queryFn: async ({ signal }) => readBefore(await getJson<unknown>(`/api/v1/tool-pages/${encodeURIComponent(tool)}`, signal)) });
  const before = q.data ?? NONE;   // a server without this part, or one that can't say: the page there was before
  return { waiting: on && q.isPending, page: before.state === "ready" ? before.page : null, unread: before.state === "unread", again: q.refetch, asking: q.isFetching };
}
