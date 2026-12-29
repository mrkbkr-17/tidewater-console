import * as Dialog from "@radix-ui/react-dialog";
import { LogIn } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { useDialogFocus } from "@/components/ui/dialog-focus";
import { forgetDrafts } from "@/lib/drafts";
import { forgetPlaces } from "@/lib/places";
import { goOn, signInAgain, signInHasEnded, watchSignIn, whoIsIn } from "@/lib/api";

/** How often the page looks whether the person is signed in again (and at once when they come back to its tab). */
export const LOOK_EVERY = 5_000;
/** The sign-in for a new tab, which ends at SignedIn below. */
export const SIGN_IN_TAB = "/signin/start?next=" + encodeURIComponent("/app/signed-in");

/**
 * The one prompt when a sign-in ends on a page in use: it lies over the page and
 * any open card, which keep what was typed. Signing in happens in a new tab; this page then goes on by itself. If
 * someone else signed in, the page is loaded afresh, so nothing typed or shown for one person is left to another.
 * A page in display mode (a tablet on a wall, nobody there to press) with no card open goes to sign in by itself.
 */
export function SignInPrompt({ person, bare, wasAway }: { person?: string; bare: boolean;
  /** The console did not answer just before: it was most likely restarted, which ends every sign-in. */
  wasAway?: boolean }) {
  const ended = useSyncExternalStore(watchSignIn, signInHasEnded);
  const [ask, setAsk] = useState(false);
  const [unreached, setUnreached] = useState(false);
  const focus = useDialogFocus();
  useEffect(() => {
    if (!ended) { setAsk(false); setUnreached(false); return; }
    if (bare && !document.querySelector('[role="dialog"]')) { forgetDrafts(); window.location.assign(signInAgain()); return; }
    setAsk(true);
    let on = true;
    const look = async () => {
      if (document.visibilityState === "hidden") return;
      const now = await whoIsIn();
      if (!on) return;
      setUnreached(now === undefined);
      if (now === null || now === undefined) return;
      if (person && now !== person) { forgetDrafts(); forgetPlaces(); window.location.reload(); }
      else goOn();
    };
    const timer = setInterval(look, LOOK_EVERY);
    window.addEventListener("focus", look);
    window.addEventListener("online", look);
    window.addEventListener("offline", look);
    document.addEventListener("visibilitychange", look);
    return () => {
      on = false;
      clearInterval(timer);
      window.removeEventListener("focus", look);
      window.removeEventListener("online", look);
      window.removeEventListener("offline", look);
      document.removeEventListener("visibilitychange", look);
    };
  }, [ended, person, bare]);
  return (
    <Dialog.Root open={ask}>
      <Dialog.Portal>
        <Dialog.Overlay className="no-print fixed inset-0 z-[80] bg-black/35" />
        <Dialog.Content {...focus} data-testid="sign-in-prompt" aria-modal="true" onEscapeKeyDown={(e) => e.preventDefault()}
          className="no-print fixed left-1/2 top-1/2 z-[80] flex w-[calc(100%-24px)] max-w-[420px] -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-card border border-line bg-panel p-5 shadow-[var(--shadow)]">
          <Dialog.Title className="font-semibold">Your sign-in has ended</Dialog.Title>
          <Dialog.Description className="text-muted">
            {wasAway && "The console answers again. When it restarts, everyone has to sign in again. "}This page is kept as it is, with anything you typed. Sign in again in a new tab, then come back here to go on.
          </Dialog.Description>
          <p role="status" className="text-warn empty:hidden" data-testid="sign-in-unreached">{unreached
            ? "The console cannot be reached just now, so signing in may not work yet. Nothing typed is lost: this page keeps looking." : ""}</p>
          <div className="flex justify-end">
            <Button asChild variant="primary"><a href={SIGN_IN_TAB} target="_blank" rel="opener" data-initial-focus><LogIn aria-hidden />Sign in again</a></Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Where the new tab lands: it closes itself when the browser lets it, else says where to go. */
export function SignedIn() {
  useEffect(() => { document.title = "You are signed in"; if (window.opener) window.close(); }, []);
  return (
    <main className="mx-auto mt-[15vh] max-w-[420px] px-4">
      <h1 className="page-title text-title">You are signed in</h1>
      <p className="mt-2 text-muted">Close this tab and go back to the one you were working in. It goes on from where you were.</p>
      <p className="mt-2"><a className="text-accent underline" href="/app/">Open the console here instead</a></p>
    </main>
  );
}
