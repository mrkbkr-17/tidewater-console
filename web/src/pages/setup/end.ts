import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { getJson } from "@/lib/api";
import { useMe } from "@/lib/queries";
import { LEFT, leaveSetup } from "@/pages/first-run/Nudge";
import { AWS_ON } from "@/pages/setup/AwsOnBox";
import { B } from "@/pages/setup/budget/words";
import { CHOICE, useSignInChoice, type SignInChoice } from "@/pages/sign-in/state";

/** The ordinary sign-in with AWS (signin/web.py), and Home after it. */
export const AS_YOURSELF = "/signin/external?next=" + encodeURIComponent("/app/" + LEFT);

/** Out of the finished setup, to Home. Somebody still on the admin account while AWS sign-in is on goes on as themself: through the ordinary
 *  sign-in, with all its checks. The admin account stays signed in until AWS's answer is good. Whether it is on is asked at the press. */
export function useOpenTidewater(): () => void {
  const me = useMe().data, go = useNavigate(), qc = useQueryClient();
  return () => {
    const home = () => go("/" + LEFT);
    if (me?.identity !== "owner") { home(); return; }
    void qc.fetchQuery({ queryKey: ["signin-choice"], queryFn: () => getJson<SignInChoice>(CHOICE), retry: false }).then((c) => {
      if (!c.on) { home(); return; }
      leaveSetup();
      window.location.assign(AS_YOURSELF);
    }, home);
  };
}

/** The words around the last page's button. Somebody still on the admin account while AWS sign-in is on is told that the button signs them in
 *  as themself, and the line about the admin password stands under the button; for everybody else it is above, when AWS sign-in is on. */
export function useEndWords(asks = true): { button: string; above?: string; under?: string } {
  const c = useSignInChoice(asks).data, me = useMe().data;
  if (!c?.on) return { button: B.confirm.done };
  if (me?.identity !== "owner") return { button: B.confirm.done, above: AWS_ON.line };
  return { button: c.person ? `${B.confirm.done} as ${c.person}` : B.confirm.done, above: STILL_ADMIN, under: AWS_ON.line };
}
/** The line above the last button for somebody on the admin account. */
export const STILL_ADMIN = "You’re still signed in with the admin account. The button below signs you in as yourself, with AWS.";
