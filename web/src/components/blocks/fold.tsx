import { useKept } from "@/lib/places";

// Long lists on Home, cut to their first rows until the rest is asked for.

/** Rows a card on Home shows before the rest is folded: every tool adds its own, so twenty tools sent sixty checks. */
export const FOLD_FROM = 12;

/**
 * Folds a long card: the first rows stay, at least `always` of them, and a button shows
 * the rest. `away(i)` is the class of row i; the button is null when nothing is folded. What is folded is still
 * printed (.folded, styles/index.css), and Back brings the card back as it was left.
 */
export function useFold(name: string, count: number, what: string, always = 0) {
  const [all, setAll] = useKept<boolean>(`all:${name}`, false, (v) => typeof v === "boolean");
  const room = Math.max(FOLD_FROM, always);
  const folds = count > room;
  return {
    away: (i: number) => (folds && !all && i >= room ? "folded" : undefined),
    button: folds ? (
      <button type="button" aria-expanded={all} onClick={() => setAll(!all)}
        className="no-print touch-44 self-start rounded-[4px] text-caption font-medium text-accent hover:underline">
        {all ? `Show the first ${room} ${what}` : `Show all ${count} ${what}`}
      </button>
    ) : null,
  };
}
