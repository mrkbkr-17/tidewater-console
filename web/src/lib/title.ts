import { useEffect } from "react";
import { useMe } from "./queries";
import { windowTitle } from "@/shell/sample-words";

/** The window's title for a page drawn outside the console's frame (setup, the example): "<name> · <product>" ("Sample" first in a sample console), set
 *  each time the name changes. Every such page sets its own, so a title from a page left before never stays behind
 *  (the frame's pages get theirs from Shell). null: leave the title as it is (nothing is known yet). */
export function useWindowTitle(name: string | null) {
  const me = useMe();
  const product = me.data?.product?.name || "Tidewater";
  useEffect(() => {
    if (name && me.data) document.title = windowTitle(name, product, me.data.sample);
  }, [name, product, me.data]);
}
