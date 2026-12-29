import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { at } from "@/lib/addresses";
import { getJson, postJson } from "@/lib/api";
import type { PageDoc } from "@/lib/plugins";
import { useMe } from "@/lib/queries";
import { stopAllUploads } from "@/lib/uploads";

// Whose AWS sign-in a files page works with (contract section 4, "Files"). The one place for it on the page. The sign-in itself
// is the server's (plugins/files_signin.py): the browser gets the code to compare and where it stands, never the access.

/** Where a sign-in to AWS stands, as the server says it. */
export interface AwsSignInState {
  state: "out" | "code" | "role" | "in" | "ended" | "refused";
  /** While it waits for Allow in AWS: the code to compare, and AWS's page. */
  code?: string; link?: string;
  /** Why it ended or was refused. */
  message?: string;
  /** The refusals with a page of their own: another person allowed it, or AWS did not say who did. */
  why?: string;
  /** To pick from; in_use: the one the sign-in there is has; gone: the one used last time, which AWS gives no more. */
  roles?: string[]; in_use?: string; gone?: string;
  /** Nobody is signed in: the role kept for next time. */
  role?: string;
  /** This changes the role; the sign-in there was goes on until it is done. */
  changing?: boolean;
}
/** How often the page asks whether the code was allowed; the server asks AWS no more often than AWS says. */
export const LOOK_MS = 3_000;
const api = (plugin: string, call = "") => `${at.tool(plugin)}/aws-sign-in${call}`;
const key = (plugin: string) => ["aws-sign-in", plugin];
/** The files pages are read again: they show another sign-in's files now, or none. */
const readAgain = (qc: QueryClient, plugin: string) => qc.invalidateQueries({ queryKey: ["plugins", plugin, "page"] });

/** For the card that asks for the sign-in: where it stands, and the presses. */
export function useSigningIn(plugin: string) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: key(plugin), retry: false, staleTime: 0, gcTime: 0,
    queryFn: async () => {
      const now = await getJson<AwsSignInState>(api(plugin));
      if (now.state === "in") void readAgain(qc, plugin);
      return now;
    },
    refetchInterval: (x) => (x.state.data?.state === "code" ? LOOK_MS : false) });
  const press = async (call: string, body: object = {}) => {
    await qc.cancelQueries({ queryKey: key(plugin) });
    let now: AwsSignInState;
    try { now = await postJson<AwsSignInState>(api(plugin, call), body); }
    catch (e) { void qc.invalidateQueries({ queryKey: key(plugin) }); throw e; }   // it may have ended meanwhile: the screen shows where it stands
    qc.setQueryData(key(plugin), now);
    if (now.state !== "code") void readAgain(qc, plugin);   // other files now, or the page that asks, without the reason it gave before
    return now;
  };
  return { now: q.data, error: q.error,
    /** another: do not use the kept role by itself. change: beside the sign-in there is. */
    start: (how: { another?: true; change?: true } = {}) => press("", how),
    pick: (role: string, keep: boolean) => press("/role", { role, keep }),
    cancel: () => press("/end"), keepRole: () => press("/keep") };
}

/** What a files page shows of the AWS sign-in it works with. */
export interface AwsSignIn {
  /** "Signed in to AWS as Sam Rivera"; nothing when nobody is. */
  words?: string;
  /** The role in use, and whether there is another to change to. */
  role?: string; canChange?: boolean;
  /** Ends it, and any upload that runs on it. */
  signOut?: () => Promise<void>;
}

/** The AWS sign-in of a files page, from the page the tool sent. Empty when nobody is signed in to AWS. */
export function useAwsSignIn(doc: PageDoc, plugin: string): AwsSignIn {
  const qc = useQueryClient();
  const me = useMe().data;
  // Made up, and only in sample mode beside the tool's own example data: a real console never claims a sign-in nobody made.
  if (doc.example && me?.sample && me.person) return { words: `Signed in to AWS as ${me.person.name}` };
  if (doc.sign_in?.state !== "signed-in") return {};
  return { words: doc.sign_in.line?.replace(/\.$/, "") || "Signed in to AWS", role: doc.sign_in.role, canChange: !!doc.sign_in.change_role,
    signOut: async () => {
      await stopAllUploads(plugin);   // first, while the sign-in can still clear their pieces
      await postJson(api(plugin, "/end"), {});
      await readAgain(qc, plugin);
    } };
}
