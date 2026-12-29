import { useDialogFocus } from "./dialog-focus";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { shutAList } from "@/lib/focus";
import { CardBox } from "@/lib/places";
import { cn } from "@/lib/utils";
import { Button, ButtonLook } from "./button";
import { HeadingLevel } from "./heading";

/** The open cards, the top one last. Radix learns which card is on top a moment after it is drawn, and until then gives Escape to the card
 *  behind: an Escape pressed as a help card comes up would close the form it belongs to. This list knows as the card is drawn. */
const openCards: { close: () => void }[] = [];

/**
 * The one pop-up card for every detail, option and ask-first step: a rounded card in the middle of a dimmed page, up to 560 px wide and 85% of the
 * screen high, nearly full width on a phone; Esc, a tap on the dimmed page and the close button close it. It scrolls
 * inside itself, so its header and buttons stay in view.
 */
export function Sheet({ open, onOpenChange, title, children, footer, tone, icon, description, wide, tall, huge, whole }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; children: ReactNode; footer?: ReactNode;
  /** "crit" for a panel that stops something (a red line at its top), never for plain detail. */
  tone?: "crit"; icon?: ReactNode; description?: string;
  /** Up to 720 px wide instead of 560 (a card of copy boxes holding code, opened from a page link). */
  wide?: boolean;
  /** Up to the window's height less 32 px instead of 85 % (a form card: more of the form in view). */
  tall?: boolean;
  /** Up to 1080 px wide and the window's height less 32 px (the charts over time). */
  huge?: boolean;
  /** The title wraps instead of being cut: a name that is the point of the card. */
  whole?: boolean;
}) {
  const focus = useDialogFocus(), setup = useContext(ButtonLook);
  const tell = useRef(onOpenChange), mine = useRef<(typeof openCards)[number] | null>(null);
  useLayoutEffect(() => { tell.current = onOpenChange; });
  useLayoutEffect(() => {
    if (!open) return;
    const me = mine.current = { close: () => tell.current(false) };
    openCards.push(me);
    return () => { openCards.splice(openCards.indexOf(me), 1); };
  }, [open]);
  // The part that scrolls, for what keeps how far down it one was (lib/places.ts, KeptScroll).
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  // Every dialog needs a name for a screen reader, even when a tool sends an empty title (contract section 5).
  const name = title.trim() || "Details";
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay data-testid="sheet-dim" className="no-print fixed inset-0 z-50 bg-black/35" />
        <Dialog.Content {...focus} data-testid="sheet" aria-modal="true"
          onEscapeKeyDown={(event) => {
            // Radix listens in capture. Let an open picker handle Escape first.
            if (event.target instanceof Element && event.target.matches('[role="combobox"][aria-expanded="true"], [data-own-escape]')) { event.preventDefault(); return; }
            const top = openCards.at(-1);
            if (top && top !== mine.current) { event.preventDefault(); top.close(); }
          }}
          onPointerDownOutside={(event) => { if (shutAList.has(event.detail.originalEvent)) event.preventDefault(); }}
          className={cn("print-card fixed left-1/2 top-1/2 z-50 flex w-[calc(100%-24px)] -translate-x-1/2 -translate-y-1/2",
            tall || huge ? "max-h-[calc(100dvh-32px)]" : "max-h-[85vh]",
            huge ? "max-w-[1080px]" : wide ? "max-w-[720px]" : "max-w-[560px]",
            "has-[.files-wide]:max-w-[860px]",   // a tool's files page (blocks/files-view.tsx)
            "flex-col overflow-hidden rounded-card border border-line bg-panel shadow-[var(--shadow)]",
            tone === "crit" && "border-t-2 border-t-crit")}>
          <div className={cn("flex shrink-0 items-center justify-between gap-3 border-b border-line px-5", whole ? "min-h-[56px] py-2.5" : tall || huge ? "h-[48px]" : "h-[56px]")}>
            <Dialog.Title className="flex min-w-0 items-center gap-2 font-semibold"><>{icon}</><span className={cn(whole ? "[overflow-wrap:anywhere]" : "truncate", setup && "page-title text-[24px] font-normal leading-[1.2]")}>{name}</span></Dialog.Title>
            <Dialog.Close asChild><Button size="icon" aria-label="Close"><X /></Button></Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">{description || name}</Dialog.Description>
          {/* With no control in it and more than fits, it is a Tab stop, for the arrows to scroll: its ring lies inside the card. */}
          {/* relative: words kept for a screen reader only (sr-only, placed absolutely) stay inside this part and scroll with it. Without it
              they hang from the card itself, and a refused field brought into sight pushes the whole card up. */}
          <div ref={setBox} className={cn("relative flex-1 overflow-y-auto p-5 focus-visible:-outline-offset-2", tall ? "scroll-pb-20" : "scroll-pb-4")}><CardBox.Provider value={box}><HeadingLevel.Provider value={3}>{children}</HeadingLevel.Provider></CardBox.Provider></div>
          {footer && <div className="print-card-foot shrink-0 border-t border-line p-4">{footer}</div>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
