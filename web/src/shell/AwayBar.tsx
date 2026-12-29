import { useQueryClient } from "@tanstack/react-query";
import { CloudOff } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { signInHasEnded, watchSignIn } from "@/lib/api";
import { noAnswer } from "@/lib/lost";
import { NO_CODE } from "@/lib/page-code";
import { useMe } from "@/lib/queries";
import { useToast } from "./toast";

/** What the bar says, in its order: away, what is kept, and back again. */
export const AWAY_WORDS = "The console is not answering. It may be restarting, or the connection dropped.";
export const AWAY_KEPT = "This page and what you typed stay as they are; it keeps looking.";
export const BACK_AGAIN = "The console answers again.";

/**
 * The console went away while a page is open: its server stopped, or the network dropped. One
 * line over everything, an open card too, for as long as it lasts; taps go through it. Once the console answers, all the page
 * shows is read again at once, so nothing that failed meanwhile waits for its own next look. No change is ever sent again. A console
 * that was started anew has ended every sign-in: SignInPrompt takes over from this line then.
 */
export function AwayBar() {
  const me = useMe();
  const qc = useQueryClient();
  const toast = useToast();
  // With no answer yet at all, the page itself says so (MeProblem.tsx); an ended sign-in has its own prompt.
  const ended = useSyncExternalStore(watchSignIn, signInHasEnded);
  // Signed in again, the page has not asked yet: the failure from before the prompt says nothing any more.
  const old = useRef(0);
  useEffect(() => { if (ended) old.current = me.errorUpdatedAt; }, [ended, me.errorUpdatedAt]);
  const away = !ended && !!me.data && me.isError && noAnswer(me.error) && me.errorUpdatedAt !== old.current;
  // The browser knows at once that the network is gone. It is asked all the same: a console on this computer needs no network.
  useEffect(() => {
    const look = () => { void qc.refetchQueries({ queryKey: ["me"], exact: true, type: "active" }, { cancelRefetch: false }); };
    window.addEventListener("offline", look);
    window.addEventListener(NO_CODE, look);
    return () => { window.removeEventListener("offline", look); window.removeEventListener(NO_CODE, look); };
  }, [qc]);
  const was = useRef(false);
  useEffect(() => {
    if (away) document.documentElement.dataset.away = "";
    else delete document.documentElement.dataset.away;
    if (was.current && !away) {
      void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "me" }, { cancelRefetch: false });
      if (me.isSuccess) toast(BACK_AGAIN, "ok");
    }
    was.current = away;
    return () => { delete document.documentElement.dataset.away; };
  }, [away, me.isSuccess, qc, toast]);
  return (
    // aria-live stays in the page: an open card hides everything else from a screen reader, but not a live part.
    <div aria-live="polite" data-testid="console-away" className="no-print pointer-events-none fixed inset-x-3 top-2 z-[70] flex justify-center">
      {away && (
        <p className="flex max-w-[600px] items-start gap-2 rounded-card border border-warn/60 bg-panel px-4 py-2 text-[13px] text-warn shadow-[var(--shadow)]">
          <CloudOff className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span><strong className="font-semibold">{AWAY_WORDS}</strong> {AWAY_KEPT}</span>
        </p>
      )}
    </div>
  );
}
