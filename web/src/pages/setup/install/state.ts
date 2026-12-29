import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { ApiError, getJson, postJson } from "@/lib/api";

// Installing tools on this computer, as the console's server tells it (GET and POST /api/v1/setup/tool-install). The server asks a helper on
// this computer and never waits for it: these pages read again and again how far it is.

/** The installation on the server: read it, or start one. */
export const TOOL_INSTALL = "/api/v1/setup/tool-install";
/** Its key among the queries. */
export const INSTALL_KEY = ["setup-tool-install"];
const STATES = ["available", "waiting", "installing", "removing", "installed", "failed"] as const;
/** How a tool stands, in the server's word. */
export type ToolState = (typeof STATES)[number];
/** One tool of the list. */
export interface InstallTool { id: string; name: string; package: string; /** What it is for, from the list of tools. */ line?: string; state: ToolState; /** Only with failed. */ reason: string | null; /** This computer's own last lines. */ detail: string;
  /** It is still here because its last removal failed. */ notRemoved?: { reason: string; detail: string } }
/** here: this computer has the helper, and it is on. */
export interface ToolInstall { here: boolean; running: boolean; tools: InstallTool[] }

const text = (v: unknown) => (typeof v === "string" ? v : "");
/** A package's name goes into a command the person runs as root, so nothing else gets through. */
const PACKAGE = /^tidewater-[a-z0-9][a-z0-9-]*$/;
/** The server's answer. A tool without an id or with an odd package name is left out. */
export function readInstall(raw: unknown): ToolInstall {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const tools = (Array.isArray(o.tools) ? o.tools : []).flatMap((t: Record<string, unknown> | null): InstallTool[] => {
    if (!t || !text(t.id) || !PACKAGE.test(text(t.package))) return [];
    const state = STATES.find((s) => s === t.state) ?? "available";
    const still = state === "installed" && t.not_removed && typeof t.not_removed === "object" ? t.not_removed as Record<string, unknown> : null;
    return [{ id: text(t.id), name: text(t.name) || text(t.id), package: text(t.package), line: text(t.line), state, reason: state === "failed" ? text(t.reason) || "other" : null, detail: text(t.detail),
      ...(still && { notRemoved: { reason: text(still.reason) || "other", detail: text(still.detail) } }) }];
  });
  return { here: o.here === true, running: o.running === true, tools };
}

/** Rule E, the one switch: false when this computer has no helper and every offered tool is installed already. Then there is no install
 *  page, and the choice goes straight on. A server without this part counts as that too. */
export const hasInstallPage = (now: ToolInstall) => now.here || now.tools.some((t) => t.state !== "installed");

/** No answer, or none from the console itself: it may be restarting, as it does when a tool was installed. */
export const mayRestart = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status === 200 || (e.status >= 502 && e.status <= 504));

/** How often it is read while something is under way. */
export const EVERY_MS = 2_000;
/** A restart takes up to a minute. Only after this long without an answer does the page say so. */
export const PATIENT_MS = 90_000;
const READ_FOR = 10;   // seconds: a line that takes no answer must not hold the next look up

/** One look. A server without this part has no tools to install. */
export async function askInstall(signal?: AbortSignal): Promise<ToolInstall> {
  try { return readInstall(await getJson<unknown>(TOOL_INSTALL, signal, READ_FOR)); }
  catch (e) { if (e instanceof ApiError && e.status === 404) return readInstall(null); throw e; }
}

/** How it stands now. It asks again while `watch`, and always after a failed read. problem: to be shown, none while the console may be restarting. */
export function useToolInstall(watch = false) {
  const [opened] = useState(() => Date.now());
  const last = useRef<unknown>(null);   // a first read that is asked again has no error of its own meanwhile
  const q = useQuery<ToolInstall>({
    queryKey: INSTALL_KEY, retry: false, staleTime: 0, networkMode: "always", refetchIntervalInBackground: true,
    refetchInterval: (it) => (watch || it.state.status !== "success" ? EVERY_MS : false),
    queryFn: ({ signal }) => askInstall(signal),
  });
  if (q.isSuccess) last.current = null; else if (q.error) last.current = q.error;
  const e = last.current;
  const long = q.errorUpdatedAt - Math.max(q.dataUpdatedAt, opened) > PATIENT_MS;
  return { now: q.data, at: q.dataUpdatedAt, failing: !!e, problem: e && (long || !mayRestart(e)) ? e : null, read: q.refetch };
}
/** Asks the server to install these tools. The answer comes at once; the installation goes on. */
export const startInstall = (tools: string[]) => postJson<unknown>(TOOL_INSTALL, { tools });
