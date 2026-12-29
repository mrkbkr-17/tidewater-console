import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { settingsPath } from "@/lib/plugins";

// "Look in another region" on a tool's page (docs/console-plugins.md, `go: "region"`): the tool's settings, at its region.

/** The word a tool's button or a note's link sends. */
export const REGION = "region";
/** The row "Region" in a tool's settings. */
export const regionPath = (tool: string) => `${settingsPath(tool)}#${REGION}`;

/** Opened by such a button, the settings show the row of the region, with the keyboard on its button. there: the rows are drawn. */
export function useRegionRow(there: boolean) {
  const wanted = useLocation().hash === `#${REGION}`;
  useEffect(() => {
    const row = wanted && there ? document.querySelector<HTMLElement>(`[data-setting="${REGION}"]`) : null;
    row?.scrollIntoView?.({ block: "center" });
    row?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
  }, [wanted, there]);
}
