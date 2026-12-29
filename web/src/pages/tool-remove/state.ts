import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCatalog } from "@/components/blocks/tool-catalog";
import { ApiError, postJson } from "@/lib/api";
import { useOnce } from "@/lib/once";
import { isTeam, useMe } from "@/lib/queries";
import { toolPath } from "@/lib/tool-page";
import { askInstall, INSTALL_KEY, mayRestart, readInstall, TOOL_INSTALL } from "@/pages/setup/install/state";
import { R } from "./words";

/** A tool that can be removed. id: its name for the helper; "" when only the command can do it. */
export interface Removable { id: string; package: string; /** This computer has the helper. */ here: boolean }

/** How a plugged-in tool can be removed; null while that is not known, and for anyone but an admin: the server tells nobody else. */
export function useRemovable(plugin: string): Removable | null {
  const me = useMe().data;
  const may = isTeam(me) && !me?.sample;
  const listed = useCatalog(me).data?.tools.find((t) => t.id === plugin || t.ids?.includes(plugin));
  const now = useQuery({ queryKey: INSTALL_KEY, enabled: may, retry: false, staleTime: 10_000, queryFn: ({ signal }) => askInstall(signal) });
  if (!may || !now.data || now.isError) return null;
  const its = now.data.tools.find((t) => t.id === (listed?.id ?? plugin));
  const pack = its?.package ?? listed?.apt;
  return pack ? { id: now.data.here && its ? its.id : "", package: pack, here: now.data.here } : null;
}

/** A removal that was asked for: kept with the tool's page in the browser's history, so a reload shows how it went. */
export interface Leaving {
  id: string; full: string; /** It was connected to AWS, so it carries on with that. */ kept: boolean;
  /** When it was asked for. */ at: number; /** The server's no: why, in words. */ no?: string; /** Install was pressed after it. */ again?: boolean;
}
/** The tool that is being removed, from the server's answer; null when there is none. */
export function leavingOf(state: unknown): Leaving | null {
  const l = (state as { leaving?: Partial<Leaving> } | null)?.leaving;
  return l && typeof l === "object" && typeof l.id === "string" && typeof l.full === "string" && typeof l.at === "number"
    ? { id: l.id, full: l.full, at: l.at, kept: l.kept === true, no: typeof l.no === "string" ? l.no : undefined, again: l.again === true } : null;
}

/** Asks the server to remove a tool, and opens the tool's page, which shows how it goes. A refusal goes along to that page, so not usePressing (lib/once.ts). */
export function useRemove(plugin: string) {
  const qc = useQueryClient();
  const go = useNavigate();
  const once = useOnce();
  const [busy, setBusy] = useState(false);
  const remove = (tool: Pick<Leaving, "id" | "full" | "kept">, replace = false) => once(async () => {
    setBusy(true);
    let no: string | undefined;
    try {
      const said = readInstall(await postJson<unknown>(`${TOOL_INSTALL}/remove`, { tool: tool.id }));
      await qc.cancelQueries({ queryKey: INSTALL_KEY });
      if (said.tools.length) qc.setQueryData(INSTALL_KEY, said);
    } catch (e) {
      // No answer at all: it may have begun, so the page looks. A no holds only while the server says nothing runs.
      const status = e instanceof ApiError ? e.status : 0;
      if (status === 409) no = R.busy;
      else if (status === 502 || status === 503) no = R.other;
      else if (!mayRestart(e)) no = e instanceof Error && e.message ? e.message : R.other;
    }
    setBusy(false);
    const leaving: Leaving = { id: tool.id, full: tool.full, kept: tool.kept, at: Date.now(), ...(no && { no }) };
    go(toolPath(plugin), { replace, state: { leaving } });
  });
  return { busy, remove };
}
