import { ArrowDown, ArrowUp, RotateCcw } from "lucide-react";
import { useState, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { canKeep, keep } from "@/lib/stored";
import { NotKept } from "./not-kept";

// Customize Home: the cards in the person's own order, each wide or half, any hidden. Kept in this browser only; the
// server never sees it. Options open in a pop-up card with plain buttons, no drag.

/** "third": a tool's card until somebody picks a size, three beside each other on a computer. */
export type Size = "wide" | "half" | "third";
/** A card Home can draw, with the size it has until somebody picks another. */
export interface HomeCard { id: string; title: string; size: Size }
/** What a person changed on Home, by card id. Cards that are not named keep their default place and size. */
export interface Layout { order: string[]; hidden: string[]; size: Record<string, Size> }

/** Where the layout is kept in this browser's storage. */
export const LAYOUT_KEY = "tidewater.home.layout";

/** The layout kept in this browser. A part that is missing or odd counts as not changed. */
export function loadLayout(): Layout {
  try {
    const v = JSON.parse(localStorage.getItem(LAYOUT_KEY) || "{}");
    const list = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === "string") : []);
    const size: Record<string, Size> = {};
    if (v && typeof v.size === "object") for (const [k, s] of Object.entries(v.size)) if (s === "wide" || s === "half") size[k] = s;
    return { order: list(v?.order), hidden: list(v?.hidden), size };
  } catch {
    return { order: [], hidden: [], size: {} };
  }
}
/** Keeps the layout in this browser; null forgets it, so Home is as it comes. */
export function saveLayout(l: Layout | null): void {
  // Storage off or full: lasts until reload (lib/stored.ts).
  keep(LAYOUT_KEY, l ? JSON.stringify(l) : null);
}

/** Changes the layout stored right now, so a change made in another tab a moment ago is kept: each action changes
 *  only what it names (a card's hide, size or place). `fallback` is used when the browser will not store (private
 *  mode, or storage full). `null` resets to the default. Returns the layout now stored. */
export function changeLayout(change: (latest: Layout) => Layout | null, fallback?: Layout): Layout {
  // A browser that is not keeping it (storage off or full) has only this tab's layout: what is stored may be gone or old.
  const latest = canKeep() ? loadLayout() : fallback ?? loadLayout();
  const next = change(latest);
  saveLayout(next);
  return next ?? loadLayout();
}

/** The cards in the saved order: known ones first as saved, new ones after in their default place; sizes saved or default. */
export function arrange(cards: HomeCard[], l: Layout): { shown: HomeCard[]; hidden: HomeCard[]; all: HomeCard[] } {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const saved = l.order.filter((id) => byId.has(id));
  const fresh = cards.filter((c) => !saved.includes(c.id)).map((c) => c.id);
  const ids = [...saved];
  for (const id of fresh) {
    // a new card goes after the card it follows by default, so a tool plugged in later lands near its kind
    const before = cards.findIndex((c) => c.id === id) - 1;
    const anchor = before >= 0 ? ids.indexOf(cards[before].id) : -1;
    ids.splice(anchor + 1, 0, id);
  }
  const all = ids.map((id) => ({ ...byId.get(id)!, size: l.size[id] || byId.get(id)!.size }));
  return { all, shown: all.filter((c) => !l.hidden.includes(c.id)), hidden: all.filter((c) => l.hidden.includes(c.id)) };
}

/** The cards that stand at the top as one block: Needs you with the Weekly summary under it and Now beside them, whichever of the two follow it. None
 *  when nothing follows it, or when one of them has a size somebody picked. */
export function headOf(shown: HomeCard[], l: Layout): HomeCard[] {
  const at = shown.findIndex((c) => c.id === "needs"), head = at < 0 ? [] : [shown[at]];
  for (let i = at + 1; head.length && i < shown.length && ["week", "now"].includes(shown[i].id); i++) head.push(shown[i]);
  return head.length < 2 || head.some((c) => l.size[c.id]) ? [] : head;
}

/** The Customize card: each card of Home with its place, size and whether it is shown. `onChange` gets a change to make on the layout
 *  stored at that moment, not a whole new layout. */
export function CustomizeHome({ open, onOpenChange, cards, layout, onChange }: {
  open: boolean; onOpenChange: (o: boolean) => void; cards: HomeCard[]; layout: Layout;
  onChange: (change: (latest: Layout) => Layout | null) => void;
}) {
  const { all } = arrange(cards, layout);
  const [, bump] = useState(0);
  // Every change reads the layout stored now (changeLayout), so two tabs changing different cards or settings of Home
  // keep both changes instead of one putting the old layout back.
  const ordered = (latest: Layout): Layout => ({ ...latest, order: arrange(cards, latest).all.map((c) => c.id) });
  const put = (change: (latest: Layout) => Layout) => { onChange(change); bump((n) => n + 1); };
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= all.length) return;
    const a = all[i].id, b = all[j].id;
    put((latest) => {
      const ids = arrange(cards, latest).all.map((c) => c.id);
      const ia = ids.indexOf(a), ib = ids.indexOf(b);
      if (ia < 0 || ib < 0) return ordered(latest);
      [ids[ia], ids[ib]] = [ids[ib], ids[ia]];
      return { ...latest, order: ids };
    });
  };
  // At the top or the bottom the pressed arrow switches off: the keyboard goes on to the other one of the pair.
  const step = (e: MouseEvent<HTMLButtonElement>, i: number, by: -1 | 1) => {
    if (i + by === (by < 0 ? 0 : all.length - 1)) {
      const other = by < 0 ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
      // The other arrow is off too until the card has moved, when the card was last (or first).
      if (other instanceof HTMLButtonElement) { other.disabled = false; other.focus(); }
    }
    move(i, by);
  };
  return (
    <Sheet open={open} onOpenChange={onOpenChange} title="Customize Home" description="Order, size and show Home's cards; saved in this browser."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button onClick={() => { onChange(() => null); bump((n) => n + 1); }}><RotateCcw className="size-4" aria-hidden />Reset</Button>
          <Button variant="primary" onClick={() => onOpenChange(false)}>Done</Button>
        </div>
      }>
      <div className="flex flex-col gap-5">
        <p className="text-caption text-muted">Saved in this browser only. Other people and other browsers keep their own Home.</p>
        <NotKept after="After that, Home shows its cards in the usual order." />
        <fieldset className="min-w-0">
          <legend className="card-label mb-2">Cards</legend>
          <ol className="flex flex-col divide-y divide-line rounded-tile border border-line" aria-label="Home cards">
            {all.map((c, i) => {
              const hidden = layout.hidden.includes(c.id);
              return (
                <li key={c.id} className={cn("flex flex-wrap items-center gap-2 px-3 py-2", hidden && "bg-panel-2/60 text-muted")}>
                  <label className="flex min-w-0 flex-1 items-center gap-2 text-[13.5px] max-sm:basis-full">
                    <input type="checkbox" checked={!hidden} aria-label={`Show ${c.title}`}
                      onChange={(e) => { const show = e.target.checked; put((latest) => {
                        const cur = latest.hidden;
                        const next = show ? cur.filter((x) => x !== c.id) : (cur.includes(c.id) ? cur : [...cur, c.id]);
                        return { ...ordered(latest), hidden: next };
                      }); }} />
                    <span className="truncate max-sm:whitespace-normal">{c.title}</span>
                  </label>
                  <div className="inline-flex rounded-md border border-line-2 text-[12px]" role="group" aria-label={`Size of ${c.title}`}>
                    {(["half", "wide"] as Size[]).map((s) => (
                      <button key={s} type="button" aria-pressed={c.size === s} onClick={() => put((latest) => ({ ...ordered(latest), size: { ...latest.size, [c.id]: s } }))}
                        className={cn("px-2 py-1", c.size === s ? "bg-accent-soft font-medium text-accent" : "text-muted")}>
                        {s === "wide" ? "Wide" : "Half"}
                      </button>
                    ))}
                  </div>
                  <Button size="icon" aria-label={`Move ${c.title} up`} disabled={i === 0} onClick={(e) => step(e, i, -1)}><ArrowUp /></Button>
                  <Button size="icon" aria-label={`Move ${c.title} down`} disabled={i === all.length - 1} onClick={(e) => step(e, i, 1)}><ArrowDown /></Button>
                </li>
              );
            })}
          </ol>
        </fieldset>
      </div>
    </Sheet>
  );
}