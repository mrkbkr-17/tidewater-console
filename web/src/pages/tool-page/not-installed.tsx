import { useQueryClient } from "@tanstack/react-query";
import { lazy, useEffect } from "react";
import { pageCode } from "@/lib/page-code";

// What the two pages of a tool that is not installed share: its own page (ToolPage.tsx), and the one right after it was removed (tool-remove/Removal.tsx).

/** The page of a tool that is not here. Loaded only where one is missing: every tool's first tab loads the file that asks for it. */
export const Missing = lazy(() => pageCode(() => import("./Missing"), "tool-page/Missing").then((m) => ({ default: m.Missing })));

/** How often the console looks whether a tool came or went, while a page waits for it. */
const LOOK_EVERY = 5_000;

/** Reads `keys` of the page's store again every few seconds, while `on`. `now`: also at once. */
export function useLookAgain(keys: readonly string[], { on = true, now = false }: { on?: boolean; now?: boolean } = {}) {
  const qc = useQueryClient(), all = keys.join(" ");
  useEffect(() => {
    if (!on) return;
    const look = () => { for (const k of all.split(" ")) void qc.invalidateQueries({ queryKey: [k], exact: true }); };
    if (now) look();
    const every = setInterval(look, LOOK_EVERY);
    return () => clearInterval(every);
  }, [qc, all, on, now]);
}
