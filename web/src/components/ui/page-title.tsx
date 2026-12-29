import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { useLocation } from "react-router-dom";
import { useWindowTitle } from "@/lib/title";

/** The look of a setup page's title, and of the line under it. */
export const TITLE = "page-title text-[26px] font-normal leading-[1.15] outline-none sm:text-[32px]";
export const LEAD = "mt-2 max-w-[620px] text-[15px] text-muted [&_b]:font-semibold [&_b]:text-fg";

/**
 * The title of a setup page, the line under it, and what stands beside both (its help). The title is the window's too. A page that a press
 * brought (`moved` in the router's state) starts with the keyboard and a screen reader at its title.
 * `shown`: the title as it is drawn, where that is more than words. `top`: the window goes to the top as well.
 * `eachTitle`: the same page starts anew when its title changes; without it a title that tells how far something is moves nobody.
 * The pages with tabs have another head, with pills and buttons: blocks/page-head.tsx.
 */
export function PageTitle({ title, shown = title, lead, beside, at, top = true, eachTitle = true }: {
  title: string; shown?: ReactNode; lead?: ReactNode; beside?: ReactNode; at?: RefObject<HTMLHeadingElement | null>; top?: boolean; eachTitle?: boolean;
}) {
  useWindowTitle(title);
  const own = useRef<HTMLHeadingElement>(null), head = at ?? own;
  const moved = (useLocation().state as { moved?: boolean } | null)?.moved, turn = eachTitle ? title : "";
  useEffect(() => {
    if (!moved) return;
    if (top) window.scrollTo?.(0, 0);
    head.current?.focus({ preventScroll: true });
  }, [moved, turn, top, head]);
  const words = <div className="min-w-0"><h1 ref={head} tabIndex={-1} className={TITLE}>{shown}</h1>{lead && <p className={LEAD}>{lead}</p>}</div>;
  return beside ? <div className="flex items-start justify-between gap-3">{words}{beside}</div> : words;
}
