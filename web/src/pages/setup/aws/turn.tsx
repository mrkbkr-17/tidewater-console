import { useId, useLayoutEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, type ButtonProps } from "@/components/ui/button";

// Which button is blue on a page with steps to do in AWS: the next one to press, exactly one, in the order of the steps, and
// after them the page's own next button. Every button of a step says here what it is and whether it was pressed; no page decides a colour itself.
// The order is the one on the page. What is folded is for other cases: never blue. A dialog has an order of its own.

interface Entry { done: boolean; proves: boolean; last: boolean; press: () => void }
const entries = new Map<string, Entry>();
const hear = new Set<() => void>();
let blue: ReadonlySet<string> = new Set();
const AT = "data-turn", FOLD = "details";

function settle() {
  const pages = new Map<Element | null, Entry[]>(), ids = new Map<Entry, string>(), now = new Set<string>();
  for (const el of document.querySelectorAll(`[${AT}]`)) {
    const id = el.getAttribute(AT)!, e = entries.get(id);
    if (!e || el.closest(FOLD)) continue;
    const page = el.closest("[role=dialog], [role=alertdialog]");
    ids.set(e, id);
    pages.set(page, [...(pages.get(page) ?? []), e]);
  }
  for (const all of pages.values()) {
    const row = [...all.filter((e) => !e.last), ...all.filter((e) => e.last)];
    const from = row.reduce((at, e, n) => (e.proves ? n : at), 0), next = row.slice(from).find((e) => !e.done);
    if (next) now.add(ids.get(next)!);
  }
  if (now.size === blue.size && [...now].every((id) => blue.has(id))) return;
  blue = now;
  hear.forEach((f) => f());
}
const listen = (f: () => void) => { hear.add(f); return () => { hear.delete(f); }; };

/** What a button says of itself, so its turn can be worked out. */
export interface TurnOf {
  /** What it opens: a button that opens something else now was not pressed yet. */ what?: string;
  /** What it is for is there, however that came: the file was saved. It counts only once the buttons before it were pressed. */ done?: boolean;
  /** Then everything before it was done too: AWS's file is here, or the value to test is typed. */ proves?: boolean;
  /** The page's own next button, wherever it stands. */ last?: boolean;
  /** Another way for the step it is folded in: a press on it counts for that step's button. */ instead?: boolean;
}
/** What the button gets back. */
export interface Turn { /** Draw it blue. */ main: boolean; press: () => void; /** Goes on the button. */ at: Record<string, string> }

/** Puts a button in the order of its page and says whether it is the next one to press. */
export function useTurn({ what = "", done = false, proves = false, last = false, instead = false }: TurnOf = {}): Turn {
  const id = useId(), [pressed, setPressed] = useState<string | null>(null);
  const main = useSyncExternalStore(listen, () => blue.has(id));
  const mark = () => setPressed(what);
  useLayoutEffect(() => { entries.set(id, { done: done || pressed === what, proves, last, press: mark }); settle(); });
  useLayoutEffect(() => () => { entries.delete(id); settle(); }, [id]);
  const press = () => {
    mark();
    if (!instead) return;
    const step = document.querySelector(`[${AT}="${id}"]`)?.closest("ol > li");   // a step's own lines are items too
    const its = [...(step?.querySelectorAll(`[${AT}]`) ?? [])].find((el) => !el.closest(FOLD));
    entries.get(its?.getAttribute(AT) ?? "")?.press();
  };
  return { main, press, at: { [AT]: id } };
}

/** For a button of another make. */
export const InTurn = ({ children, ...of }: TurnOf & { children: (t: Turn) => ReactNode }) => <>{children(useTurn(of))}</>;

/** The page's own next button. ready: what it needs is here already, whatever was pressed. waits: it can't be pressed yet. */
export function NextButton({ ready, waits, ...props }: Omit<ButtonProps, "variant" | "asChild"> & { ready?: boolean; waits?: boolean }) {
  const t = useTurn({ last: true, proves: ready, done: waits });
  return <Button {...t.at} variant={t.main ? "primary" : "default"} {...props} />;
}

/** A button of a step that does something on this page. */
export function StepButton({ onClick, ...props }: Omit<ButtonProps, "variant" | "asChild">) {
  const t = useTurn();
  return <Button {...t.at} variant={t.main ? "primary" : "default"} onClick={(e) => { t.press(); onClick?.(e); }} {...props} />;
}
