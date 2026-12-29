import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { getJson, postJson, putJson } from "@/lib/api";
import { useOnce } from "@/lib/once";
import { isTeam } from "@/lib/queries";
import type { Me } from "@/lib/types";
import { useToast } from "@/shell/toast";
import type { Choices, Place, TellMe, TestAnswer, Typed } from "./words";

const AT = "/api/v1/settings/tell-me";
/** Asked for the console team only: nobody else is told how messages go out. */
export const useTellMe = (me?: Me) => useQuery({ queryKey: ["tell-me", "now"], enabled: !!me && isTeam(me), retry: false, queryFn: () => getJson<TellMe>(AT) });

/** What may be changed. What is typed in the form (an address, a password) has no place in it: use is the word a test was answered with. */
export interface Change { on?: boolean; choices?: Partial<Choices>; forget?: true; use?: string }

/** A real console's test: the one call that carries what was typed. Without anything typed it goes to the place that is set. */
export const sendTest = (asked: { place: Place; typed: Partial<Typed>; home: boolean; plain: boolean } | null) => postJson<TestAnswer>(`${AT}/test`, asked ?? {});

/** Keeps changes to Tell me, one at a time. A failure is said in a toast, and the page then reads again how it stands. */
export function useTellChange() {
  const qc = useQueryClient(), toast = useToast(), once = useOnce();
  const m = useMutation({
    mutationFn: ({ path, body }: { path: string; body: unknown }) => putJson<TellMe>(AT + path, body),
    onSuccess: (now) => { qc.setQueryData(["tell-me", "now"], now); },
    onError: (e) => toast(e instanceof Error ? e.message : "This could not be saved.", "crit"),
    onSettled: () => qc.invalidateQueries({ queryKey: ["tell-me"] }),
  });
  const send = (path: string, body: unknown, done?: () => void) => once(async () => { await m.mutateAsync({ path, body }); done?.(); });
  return { busy: m.isPending, change: (c: Change, done?: () => void) => send("", c, done),
    pick: (kind: string, on: boolean, done?: () => void) => send(`/kinds/${encodeURIComponent(kind)}`, { on }, done),
    show: (shows: TellMe["shows"]) => send("/shows", { shows }) };
}

/** A list in pages. The search, the button pressed and the page stand in the console's address, so Back, a reload and a link keep them. */
export function useListed<T>(what: "kinds" | "sent", on: boolean) {
  const [params, setParams] = useSearchParams();
  const asked = new URLSearchParams([...params].filter(([k]) => ["q", "show", "page"].includes(k))).toString();
  const query = useQuery({ queryKey: ["tell-me", what, asked], enabled: on, retry: false, placeholderData: keepPreviousData,
    queryFn: () => getJson<T>(`${AT}/${what}${asked ? `?${asked}` : ""}`) });
  const ask = (changes: Record<string, string>) => setParams((was) => {
    const next = new URLSearchParams(was);
    if (!("page" in changes)) next.delete("page");
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k); }
    return next;
  }, { replace: "q" in changes });
  return { query, ask, q: params.get("q") ?? "" };
}
