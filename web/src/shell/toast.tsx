import { CircleCheck, CircleAlert, Info, Undo2 } from "lucide-react";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Said } from "@/components/ui/said";
import { giveBack } from "@/lib/focus";

/** ok: it went through (the green tick, and only then). warn: refused, held or not taken, with a reason. crit: it broke. info: a
 *  plain note, neither. Every caller says which: a tone left out once drew a refusal with the green tick. */
type Tone = "ok" | "warn" | "crit" | "info";
/** An action that can be taken back: the toast offers Undo for a few seconds (console-layout.md "Ask first, undo after"). */
export interface ToastOptions { undo?: () => unknown | Promise<unknown>; undoLabel?: string; /** The toast has gone and Undo was not pressed. */ gone?: () => void }
/** One message on the screen. */
interface Toast { id: number; text: string; tone: Tone; undo?: ToastOptions["undo"]; undoLabel?: string; gone?: () => void }
/** Shows a message. */
type Show = (text: string, tone: Tone, opts?: ToastOptions) => void;
/** Outside ToastProvider nothing is shown. */
const Ctx = createContext<Show>(() => {});

/** How long a toast stays: an Undo toast stays longer so there is time to tap it. */
export const TOAST_MS = 4000;
/** The same with Undo. */
export const UNDO_MS = 8000;

/**
 * Short messages after an action, read out by screen readers. One with `undo` shows an Undo button; tapping it runs the
 * undo (the server still decides whether it may) and says what happened. Never a pop-up dialog.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const drop = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const show = useCallback<Show>((text, tone, opts = {}) => {
    const id = next.current++;
    setToasts((t) => [...t, { id, text, tone, undo: opts.undo, undoLabel: opts.undoLabel, gone: opts.gone }]);
  }, []);
  const undo = async (t: Toast) => {
    drop(t.id);
    try {
      await t.undo!();
      show("Undone.", "ok");
    } catch (e) {
      show(e instanceof Error && e.message ? `Could not undo: ${e.message}` : "Could not undo it.", "crit");
    }
  };
  return (
    <Ctx.Provider value={show}>
      {children}
      {/* Above the phone's bottom tab bar; bottom right on a computer. */}
      <div className="no-print pointer-events-none fixed inset-x-4 bottom-[76px] z-[60] flex flex-col items-end gap-2 sm:start-auto sm:end-6 md:bottom-4" role="status" aria-live="polite">
        {toasts.map((t) => <OneToast key={t.id} t={t} drop={drop} undo={undo} />)}
      </div>
    </Ctx.Provider>
  );
}

/** One message. It goes by itself. */
function OneToast({ t, drop, undo }: { t: Toast; drop: (id: number) => void; undo: (t: Toast) => void }) {
  // It never goes from under the keyboard or the mouse: its time starts again once they have left it.
  const [focused, setFocused] = useState(false);
  const [under, setUnder] = useState(false);
  const held = focused || under;
  const from = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (held) return;
    const timer = setTimeout(() => { drop(t.id); t.gone?.(); }, t.undo ? UNDO_MS : TOAST_MS);
    return () => clearTimeout(timer);
  }, [held, t, drop]);
  return (
    <div data-testid="toast" data-tone={t.tone} onFocus={(e) => { setFocused(true); from.current = e.relatedTarget instanceof HTMLElement ? e.relatedTarget : null; }} onBlur={() => setFocused(false)}
      onPointerEnter={(e) => { if (e.pointerType === "mouse") setUnder(true); }} onPointerLeave={() => setUnder(false)}
      className="pointer-events-auto flex w-full items-center gap-2 rounded-card border border-line bg-panel px-4 py-3 shadow-[var(--shadow)] sm:w-80">
      {t.tone === "ok" ? <CircleCheck className="size-4 shrink-0 text-ok" aria-hidden />
        : t.tone === "info" ? <Info className="size-4 shrink-0 text-muted" aria-hidden />
        : <CircleAlert className={`size-4 shrink-0 ${t.tone === "warn" ? "text-warn" : "text-crit"}`} aria-hidden />}
      <span className="min-w-0 flex-1"><Said text={t.text} /></span>
      {t.undo && (
        // Pressed by keyboard (detail 0) the button goes: the keyboard is back where it came from.
        <button type="button" onClick={(e) => { undo(t); if (!e.detail) giveBack([from.current]); }}
          className="touch-44 -my-1 inline-flex shrink-0 items-center gap-1 rounded-control px-2 py-1 text-[13px] font-medium text-accent hover:bg-accent-soft">
          <Undo2 className="size-3.5" aria-hidden />{t.undoLabel || "Undo"}
        </button>
      )}
    </div>
  );
}

/** Gives the function that shows a message. */
export const useToast = () => useContext(Ctx);
