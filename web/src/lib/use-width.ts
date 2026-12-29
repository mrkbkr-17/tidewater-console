import { useLayoutEffect, useState } from "react";

/** How wide a box is, kept up with the window, for charts that are drawn at the width they have. `first` holds until the box is measured, and while it
 *  has no width. `unit`: how many pixels one unit of the drawing takes. The box may come later than the page, so its ref is a state. */
export function useWidth(first: number, unit: () => number = one) {
  const [box, ref] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(first);
  useLayoutEffect(() => {
    if (!box) return;
    const read = () => { const w = box.clientWidth / unit(); if (w > 0) setWidth(w); };
    read();
    if (typeof ResizeObserver === "undefined") return;
    const seen = new ResizeObserver(read);
    seen.observe(box);
    return () => seen.disconnect();
  }, [box, unit]);
  return [ref, width, box] as const;
}
const one = () => 1;
