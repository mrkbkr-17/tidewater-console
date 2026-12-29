import { useRef, useState } from "react";

// One press, one send. A button is switched off while its change is on the way, but
// only from the next drawing of the page on: a second press before that, or while the page looks at something first,
// sent the same change twice.

/** Runs a send unless one with the same key is still on its way. The send says itself how it went. */
export function useOnce() {
  const going = useRef(new Set<string>());
  return (send: () => Promise<unknown>, key = ""): void => {
    if (going.current.has(key)) return;
    going.current.add(key);
    const over = () => { going.current.delete(key); };
    // A send that fails is not said here on purpose: every send given to this says itself how it went (its own catch,
    // or the mutation's onError), and saying it here too would say it twice. Either way the key is free again.
    send().then(over, over);
  };
}

/**
 * One press at a time, with what a page shows of it: whether one is on its way, and what went wrong with the last one, for the page to say.
 * `press` answers what the work brought, or undefined when it failed or another press was still on its way.
 * `key`: which button it was, for a page that marks only that one (`pressed`). `stays`: the work leads to another page, so the buttons stay off
 * after it went well.
 */
export function usePressing() {
  const [pressed, setPressed] = useState("");
  const [problem, setProblem] = useState<unknown>(null);
  const under = useRef(false);   // known at once, not only from the next drawing of the page on
  const press = async <T,>(work: () => Promise<T>, { key = "press", stays = false }: { key?: string; stays?: boolean } = {}): Promise<T | undefined> => {
    if (under.current) return undefined;
    under.current = true;
    setPressed(key);
    setProblem(null);
    let over = !stays;
    try {
      return await work();
    } catch (e) {
      over = true;
      setProblem(e);
      return undefined;
    } finally {
      if (over) { under.current = false; setPressed(""); }
    }
  };
  return { busy: !!pressed, pressed, problem, setProblem, press };
}
