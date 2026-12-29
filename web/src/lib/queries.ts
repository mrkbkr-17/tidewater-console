import { useMutation, useQuery } from "@tanstack/react-query";
import { at } from "./addresses";
import { getJson, LOOK_SECONDS, postJson, READ_SECONDS } from "./api";
import { FAILED_POLL } from "./busy";
import { noAnswer } from "./lost";
import { forgetDrafts } from "./drafts";
import { forgetPlaces } from "./places";
import { sendTabEvent } from "./tabs";
import type { Me } from "./types";

/** How often a page in sight looks whether the console is there, and how often while it is not. */
export const LOOK_POLL = 20_000, AWAY_POLL = 5_000;
/** Seconds a look waits for its answer: long when the page opens, shorter on a page in use, shortest while the console is away. */
function lookFor(was?: { dataUpdatedAt: number; errorUpdatedAt: number }): number {
  if (was && was.errorUpdatedAt > was.dataUpdatedAt) return LOOK_SECONDS;
  return was?.dataUpdatedAt ? READ_SECONDS / 2 : READ_SECONDS;
}

/** Asked again each time the person comes back to this tab: they may have signed in as someone else in another one. */
export const useMe = () => useQuery({ queryKey: ["me"], queryFn: ({ client }) => getJson<unknown>(at.me, undefined, lookFor(client.getQueryState(["me"]))).then((answer) => cleanMe(at.readMe(answer))), refetchOnWindowFocus: "always",
  refetchInterval: (q) => (q.state.status !== "error" ? LOOK_POLL : noAnswer(q.state.error) ? AWAY_POLL : FAILED_POLL) });

/**
 * Who is signed in, with roles always a list of words: an answer with no roles list (or roles of another shape)
 * blanked the whole console; it now reads as a person with no role.
 */
export function cleanMe(me: Me): Me {
  const raw: unknown = (me as { roles?: unknown })?.roles;
  const roles = Array.isArray(raw) ? [...new Set(raw.filter((r): r is string => typeof r === "string" && r !== ""))] : [];
  const team = typeof me?.team_role === "string" ? me.team_role : "";
  return { ...me, roles, team_role: team };
}

/** Whether this person is on the console team (sees every tool, agent rows and Now). */
export const isTeam = (me?: Me) => !!me && !!me.team_role && Array.isArray(me.roles) && me.roles.includes(me.team_role);

/** Sign out: the server ends the session and says where to go next (the identity provider's sign-out). before: what this browser forgets first. */
export function useSignOut(before?: () => void) {
  return useMutation({
    mutationFn: () => postJson<{ signed_out: boolean; next: string }>(at.signOut, {}),
    onSuccess: (r) => {
      before?.();
      sendTabEvent({ kind: "signout" });  // every other tab goes to the signed-out page at once
      forgetDrafts();
      forgetPlaces();
      window.location.assign(r.next || at.signedOut);
    },
  });
}
