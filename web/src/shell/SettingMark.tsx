import { useEffect } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/** How long a page may take to draw the setting, and how long the mark stays. */
const WAIT = 10_000, SHOWN = 4_000;
/** What a step of the router carries to open a page at a setting. */
export const atSetting = (setting: string) => ({ setting });

/**
 * A page opened from the search at one setting: the part that carries `data-setting` with that key is brought into view, takes the focus and is
 * framed for a moment (styles/index.css, [data-found]). It opens and changes nothing. A setting that is not drawn leaves the page as it is.
 */
export function SettingMark() {
  const { key, state } = useLocation();
  const how = useNavigationType();
  const said = (state as { setting?: unknown } | null)?.setting;
  const want = typeof said === "string" && /^[a-z0-9][a-z0-9_-]*$/.test(said) ? said : "";
  useEffect(() => {
    if (!want || how === "POP") return;   // Back and a reload go where the person was, not to the mark again
    let marked: HTMLElement | null = null;
    let gone: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      const el = document.querySelector<HTMLElement>(`#content [data-setting="${want}"]`);
      if (!el || marked) return;
      marked = el;
      watch.disconnect();
      if (!el.hasAttribute("tabindex")) el.tabIndex = -1;
      el.scrollIntoView?.({ block: "center", behavior: "instant" });
      el.focus({ preventScroll: true });
      el.dataset.found = "";
      gone = setTimeout(() => { delete el.dataset.found; }, SHOWN);
    };
    const watch = new MutationObserver(look);
    // After the box has closed and given the focus back.
    const first = setTimeout(() => {
      const page = document.getElementById("content");
      if (page) watch.observe(page, { childList: true, subtree: true });
      look();
    }, 50);
    const enough = setTimeout(() => watch.disconnect(), WAIT);
    return () => { clearTimeout(first); clearTimeout(enough); clearTimeout(gone); watch.disconnect(); if (marked) delete marked.dataset.found; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
