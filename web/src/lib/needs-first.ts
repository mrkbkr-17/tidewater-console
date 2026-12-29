import { needsFirst } from "@/lib/page-shape";
import type { BoardRow, NeedsFirst, PageDoc } from "@/lib/plugins";

// "Needs you" at the top of a tool's own page (contract section 4, "Needs you first").

/** Costs answers in its own contract: the word stands beside its `data`, or in it. Null: an older tool. */
export function costsNeedsFirst(answer: unknown): NeedsFirst | null {
  const a = answer as { needs_first?: unknown; data?: { needs_first?: unknown } | null } | null | undefined;
  return (needsFirst(a?.needs_first ?? a?.data?.needs_first) as NeedsFirst | undefined) ?? null;
}

/** The page without the tool's own list and count of the same things, which the console now draws at its top. */
export function withoutOldNeeds(doc: PageDoc): PageDoc {
  if (!doc.needs_first) return doc;
  const board = doc.board?.flatMap((r): BoardRow[] => {
    const stays = r.panels.map((p) => p.old_needs !== true);
    if (stays.every(Boolean)) return [r];
    const panels = r.panels.filter((_, i) => stays[i]);
    return panels.length ? [{ ...r, panels, ...(r.widths ? { widths: r.widths.filter((_, i) => stays[i] ?? true) } : {}) }] : [];
  });
  return { ...doc, board, asks: undefined };
}
