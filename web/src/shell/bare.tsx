import { createContext, useContext, useLayoutEffect } from "react";

// A page drawn for a wall tablet (layout "display", lib/display.ts) takes the whole window: while it is on the screen the
// Shell leaves out the menu, the top bar and the tabs. Only such a page asks, so a page that failed keeps its menu.
export const BareContext = createContext<(on: boolean) => void>(() => {});

/** Leaves the console's frame out for as long as the calling component is on the page. */
export function useBare() {
  const set = useContext(BareContext);
  useLayoutEffect(() => {
    set(true);
    return () => set(false);
  }, [set]);
}
