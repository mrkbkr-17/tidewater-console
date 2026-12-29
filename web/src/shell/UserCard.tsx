import { LogOut } from "lucide-react";
import { useMe, useSignOut } from "@/lib/queries";
import { noAnswer } from "@/lib/lost";
import { forgetHere } from "@/pages/sign-in/state";
import { cn } from "@/lib/utils";
import { ThemeLink, useTheme } from "@/components/ui/theme-switch";
import { useToast } from "./toast";

/** Not "the change may still have gone through": what matters is that the person may still be signed in. Pressing again is safe. */
export const SIGN_OUT_LOST = "Could not reach the console, so you may still be signed in. Press Sign out again.";
/** Why signing out failed, in words. */
export const signOutWords = (e: Error) => (noAnswer(e) ? SIGN_OUT_LOST : e.message);

/** The first letters of the first two names, for the round mark. */
export function initials(name: string) {
  return name.split(" ").slice(0, 2).map((w) => w[0]).join("").toUpperCase();
}

/** The box's rows, Theme and Sign out: one look. */
const ROW = "touch-44 inline-flex h-[34px] items-center justify-center gap-1.5 rounded-control border border-line bg-panel px-2 text-[13px] font-medium hover:bg-panel-2";

/**
 * Who is signed in, Theme, and Sign out (the server ends the session and the browser goes on to the identity provider's
 * sign-out).
 */
export function UserCard({ compact = false, onGo }: { compact?: boolean; /** A link in it was pressed. */ onGo?: () => void }) {
  useTheme();   // on every page (the menu is), also before the person is known: a look picked or cleared in another tab shows here at once
  const me = useMe();
  const toast = useToast();
  const signOut = useSignOut(forgetHere);
  const person = me.data?.person;
  if (!person) return null;
  const frame = compact ? "flex items-center gap-2" : "flex flex-col gap-2.5 rounded-card border border-line bg-panel p-3 shadow-[var(--shadow)]";
  return (
    <div className={frame}>
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-xs font-semibold text-accent" aria-hidden>
          {initials(person.name)}
        </span>
        <div className="min-w-0 leading-tight">
          {!compact && <div className="text-[11px] text-muted">Signed in as</div>}
          <div className="truncate font-medium">{person.name}</div>
          <div className="truncate text-caption text-muted">{me.data?.identity === "owner" ? "Admin account" : "Admin"}</div>
        </div>
      </div>
      <ThemeLink onClick={onGo} iconOnly={compact} className={cn(ROW, compact ? "w-[34px] shrink-0" : "w-full")} />
      <div className={compact ? "w-[112px] shrink-0" : ""}>
        <button type="button" disabled={signOut.isPending}
          className={cn(ROW, "w-full")}
          onClick={() => signOut.mutate(undefined, { onError: (err) => { if (compact) toast(signOutWords(err), "crit"); } })}>
          <LogOut className="size-3.5" strokeWidth={1.6} aria-hidden />
          {signOut.isPending ? "Signing out…" : "Sign out"}
        </button>
        {/* Stays until the next press: a toast would be gone before someone walks away from the screen. */}
        {!compact && signOut.isError && <p role="alert" className="mt-1.5 text-caption text-crit">{signOutWords(signOut.error)}</p>}
      </div>
    </div>
  );
}
