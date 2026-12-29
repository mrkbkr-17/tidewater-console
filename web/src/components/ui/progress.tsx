/** How far something is: a bar, and what it says for a screen reader. The words beside it are the page's own.
 *  `of` null: nobody knows how much there is, so the bar stands half way and gives no number. `smooth`: it glides to its new length. */
export function Progress({ label, done, of, smooth = true }: { label: string; done: number; of: number | null; smooth?: boolean }) {
  const part = of === null ? 50 : of > 0 ? Math.min(100, (100 * done) / of) : 0;
  return (
    <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={of ?? undefined} aria-valuenow={of === null ? undefined : done} className="h-2 overflow-hidden rounded-full bg-panel-2">
      <span className={smooth ? "block h-full bg-accent transition-[width]" : "block h-full bg-accent"} style={{ width: `${part}%` }} />
    </div>
  );
}
