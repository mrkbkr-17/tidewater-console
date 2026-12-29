import { BACK_WORDS } from "@/lib/drafts";

// What a settings card says about words that were typed earlier and not saved.

/** At the top of a settings card: that what was typed is back, or that the thing was saved elsewhere meanwhile. */
export function DraftNote({ back, moved }: { back: boolean; moved: string }) {
  return (
    <>
      {back && <p role="status" className="text-caption text-muted" data-testid="draft-back">{BACK_WORDS} Cancel drops it.</p>}
      {moved && <p role="alert" className="rounded-tile bg-warn-soft px-3 py-2 text-[13px] text-warn" data-testid="draft-moved">{moved}</p>}
    </>
  );
}
