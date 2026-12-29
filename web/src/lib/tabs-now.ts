import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { PageDoc, PluginInfo } from "@/lib/plugins";

// Tabs that come and go (contract section 5). The tool list says which tabs show; a page's answer may say it sooner, and then the
// list is read again at once, so the tabs are there with the first thing made.

/** Whether the page's answer names other tabs than the menu shows now. */
export const otherTabs = (info: PluginInfo | undefined, now: string[] | undefined): boolean =>
  !!info?.away && !!now?.length && (info.tabs.some((t) => !now.includes(t.key)) || info.away.some((k) => now.includes(k)));

/** Reads the tool list again when the page says that it is out of date; once for each answer that differs. */
export function useTabsNow(info: PluginInfo | undefined, doc: PageDoc | undefined): void {
  const qc = useQueryClient(), asked = useRef("");
  const now = doc?.tabs_now, mark = otherTabs(info, now) ? JSON.stringify([info!.id, now, info!.tabs.map((t) => t.key)]) : "";
  useEffect(() => {
    if (mark && asked.current !== mark) void qc.invalidateQueries({ queryKey: ["plugins"], exact: true });
    asked.current = mark;
  }, [mark, qc]);
  // The other way round: the list has other tabs than before, and the page on the screen is from before the first thing. It is read again.
  const id = info?.id, tabs = info?.away && info.tabs.map((t) => t.key).join(" "), was = useRef({ id, tabs });
  useEffect(() => {
    const before = was.current;
    was.current = { id, tabs };
    if (mark && before.id === id && before.tabs !== undefined && before.tabs !== tabs) void qc.invalidateQueries({ queryKey: ["plugins", id, "page"] });
  }, [id, tabs, mark, qc]);
}
