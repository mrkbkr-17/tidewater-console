import { createContext, useContext, useLayoutEffect } from "react";

// One row of a list on a page of its own (contract section 4, "One row as a page of its own") has no menu entry, so the page tells the
// Shell its name: the last word of the breadcrumb, the first of the window's title.
export const ItemNameContext = createContext<(name: string) => void>(() => {});

/** Names the thing on the page for as long as the calling component is there. */
export function useItemName(name: string) {
  const set = useContext(ItemNameContext);
  useLayoutEffect(() => {
    set(name);
    return () => set("");
  }, [set, name]);
}
