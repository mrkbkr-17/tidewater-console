import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getJson } from "@/lib/api";

// What the server says about people and the group for admins (tidewater_console/people_page.py), and where its changes go (people_groups.py).

/** The groups Tidewater knows: the one for admins. */
export type Which = "admins";
/** One person. last: the last sign-in, null for never. */
export interface Person { id: string; name: string; last: number | null; me: boolean; signed_in: boolean; gone: boolean; /** null: not known. */ in: Which[] | null }
/** One of those groups. people: null when it is not known. */
export interface Group { id: Which; name: string; people: number | null }
/** The whole answer. mode: how people sign in. read: how reading AWS's groups went. minutes: how long somebody may stay signed in after they were removed. */
export interface PeopleDoc {
  mode: "aws" | "password" | "file"; minutes: number; read: { state: "read" | "refused" | "failed" | "none"; why: string } | null; cut: boolean;
  groups: Group[]; people: Person[];
}
/** How the check of a new admins group stands. */
export interface NewAdmins { state: "none" | "waiting" | "in" | "not_in" | "someone_else" | "failed"; name: string; person: string; email: string; said: string }

/** The addresses of the pages. */
export const HOME = "/settings/people", CHECK = HOME + "/check", IN_AWS = HOME + "/in-aws";
/** Where a change of the groups goes. */
export const TO = "/api/v1/people/groups";
const LIST = "people-list";

/** The list, read again each time a page opens. */
export const usePeople = () => useQuery({ queryKey: [LIST], queryFn: ({ signal }) => getJson<PeopleDoc>("/api/v1/people/list", signal), staleTime: 0 });
/** Reads the list again after a change. */
export function useAgain() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: [LIST] });
}
