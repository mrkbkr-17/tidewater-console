import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { keep, onStored, stored } from "@/lib/stored";

/** The menu's width in pixels: how it starts, and how far it can be dragged. Each browser keeps its own. */
export const MENU = { normal: 200, least: 180, most: 400, step: 16 };
/** Where this browser keeps the width. */
export const MENU_WIDTH_KEY = "tidewater.menu.width";
const VARIABLE = "--menu-width";

// The menu and the page beside it read the same variable, so they always meet. Never more than 40% of the window: a width chosen on
// a large screen leaves room for the page in a small window.
export const MENU_WIDTH = "md:w-[min(var(--menu-width,200px),40vw)]";
export const PAGE_BESIDE_MENU = "md:ps-[min(var(--menu-width,200px),40vw)]";

const within = (px: number) => Math.round(Math.min(MENU.most, Math.max(MENU.least, px)));
/** What this window has room for: past that the edge would stop following the pointer. */
const inWindow = (px: number) => within(Math.min(px, window.innerWidth * 0.4));

/** The width this browser keeps; the normal one when it keeps none, or something that is no number. */
export function keptWidth(): number {
  const px = Number(stored(MENU_WIDTH_KEY) || NaN);
  return Number.isFinite(px) ? within(px) : MENU.normal;
}

/** The menu's edge: drag it, or use the arrow keys, to make the menu wider or narrower. A double click brings the normal width back.
 *  It stands beside the menu and not in it, as the menu scrolls in a low window; most of it is over the page's empty margin, so the
 *  menu's scroll bar stays free. */
export function MenuEdge() {
  const [width, setWidth] = useState(keptWidth);
  const dragged = useRef<number | null>(null);   // the width while the edge is held; kept only when it is let go
  useLayoutEffect(() => { document.documentElement.style.setProperty(VARIABLE, `${width}px`); }, [width]);
  useEffect(() => onStored(MENU_WIDTH_KEY, () => setWidth(keptWidth())), []);

  const choose = useCallback((px: number) => {
    const next = inWindow(px);
    setWidth(next);
    keep(MENU_WIDTH_KEY, next === MENU.normal ? null : String(next));
  }, []);
  const rightToLeft = () => document.documentElement.dir === "rtl";

  const hold = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragged.current = width;
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (dragged.current === null) return;
    dragged.current = inWindow(rightToLeft() ? window.innerWidth - e.clientX : e.clientX);
    setWidth(dragged.current);
  };
  const letGo = () => {
    if (dragged.current !== null) choose(dragged.current);
    dragged.current = null;
  };
  const press = (e: KeyboardEvent) => {
    const wider = rightToLeft() ? "ArrowLeft" : "ArrowRight", narrower = rightToLeft() ? "ArrowRight" : "ArrowLeft";
    const next = { [wider]: width + MENU.step, [narrower]: width - MENU.step, Home: MENU.least, End: MENU.most }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    choose(next);
  };

  return (
    <div role="separator" aria-orientation="vertical" aria-label="Menu width" tabIndex={0}
      aria-valuemin={MENU.least} aria-valuemax={MENU.most} aria-valuenow={width} aria-valuetext={`${width} pixels`}
      title="Drag to resize the menu. Double-click for the normal width."
      onMouseDown={(e) => e.preventDefault()} /* no text is selected while dragging, and no keyboard mark is drawn */
      onPointerDown={hold} onPointerMove={move} onPointerUp={letGo} onPointerCancel={letGo} onDoubleClick={() => choose(MENU.normal)} onKeyDown={press}
      className="group/edge no-print fixed inset-y-0 start-[calc(min(var(--menu-width,200px),40vw)-3px)] z-30 hidden w-[12px] cursor-col-resize touch-none focus-visible:-outline-offset-2 md:block">
      <span aria-hidden className="absolute inset-y-0 start-[1px] w-[3px] rounded-full transition-colors group-hover/edge:bg-accent group-active/edge:bg-accent" />
    </div>
  );
}
