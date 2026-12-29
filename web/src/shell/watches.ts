import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { signedOutInOtherTab } from "@/lib/api";
import { forgetDrafts, watchLeaving } from "@/lib/drafts";
import { watchFocus } from "@/lib/focus";
import { forgetPlaces, placesAreFor } from "@/lib/places";
import { onTabEvent } from "@/lib/tabs";
import type { Me } from "@/lib/types";
import { inSight, onWake, watchWakes } from "@/lib/wake";

/** What the frame looks out for: the computer waking up, another tab, somebody else signed in. */
export function useWatches(me?: Me): void {
  const qc = useQueryClient();
  useEffect(watchFocus, []);
  useEffect(watchLeaving, []);
  // The computer slept, or nobody looked at this tab for a while: all the page shows is read again,
  // once. A read already on its way is joined, not asked twice; a tab still out of sight reads when it is looked at.
  useEffect(watchWakes, []);
  useEffect(() => onWake(() => {
    void qc.invalidateQueries({ refetchType: inSight() ? "active" : "none" }, { cancelRefetch: false });
  }), [qc]);
  // What another tab changes that this tab cannot see in localStorage: a sign-out
  // sends this tab to the signed-out page at once; a sign-in there makes this tab ask who is signed in; a
  // settings save there reads that settings page again now, so its values are in step before anyone presses Save.
  useEffect(() => onTabEvent((ev) => {
    if (ev.kind === "signout") { signedOutInOtherTab(); return; }
    if (ev.kind === "session") { void qc.invalidateQueries({ queryKey: ["me"] }); return; }
    if (ev.kind === "changed") { void qc.invalidateQueries({ queryKey: ["plugins", ev.plugin] }); void qc.invalidateQueries({ queryKey: ["plugins", "now"] }); return; }
    if (ev.area === "tags") for (const k of ["tag-rules", "tag-list"]) void qc.invalidateQueries({ queryKey: [k] });
    else if (ev.area === "naming") void qc.invalidateQueries({ queryKey: ["naming"] });
    else if (ev.area === "updates") void qc.invalidateQueries({ queryKey: ["updates"] });
    else if (ev.area === "plugin" && ev.plugin) {
      void qc.invalidateQueries({ queryKey: ["plugin-settings", ev.plugin], exact: true });
      void qc.invalidateQueries({ queryKey: ["plugins", "needs"] });
    }
  }), [qc]);
  // Back or Forward from another site may bring this page back as it was left, reads and all: they are read again.
  useEffect(() => {
    const shown = (e: PageTransitionEvent) => { if (e.persisted) void qc.invalidateQueries(); };
    // Two windows side by side are never hidden, so coming back to one is only a focus: who is signed in is asked again.
    const focused = () => { if (Date.now() - (qc.getQueryState(["me"])?.dataUpdatedAt ?? 0) > 2_000) void qc.invalidateQueries({ queryKey: ["me"] }); };
    window.addEventListener("pageshow", shown);
    window.addEventListener("focus", focused);
    return () => { window.removeEventListener("pageshow", shown); window.removeEventListener("focus", focused); };
  }, [qc]);
  // Someone else signed in, in another tab: as after a sign-in that ended, the page is loaded afresh, so nothing typed or
  // shown for one person is left to another or sent in their name.
  const person = me?.person?.id;
  const was = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!person || was.current === person) return;
    const first = !was.current;
    was.current = person;
    if (first) {
      // The same may have happened while this page was not there: the last sign-in ran out, and this one is somebody else's.
      if (placesAreFor(person)) window.location.reload();
      return;
    }
    forgetDrafts();
    forgetPlaces();
    window.location.reload();
  }, [person]);
}
