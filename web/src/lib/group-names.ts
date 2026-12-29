import { useQuery } from "@tanstack/react-query";
import { getJson } from "@/lib/api";

/** How AWS names a group at sign-in: a long ID (people.py, LONG_ID). */
const LONG_ID = /^([0-9a-f]{10}-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Whether a group is given by AWS's own long ID, which nobody can read, and not by a name. */
export const isLongId = (group: string) => LONG_ID.test(group);

/** The names of groups that came as long IDs, from where Settings > People has them (people_page.py). AWS is asked only when there is
 *  such an ID; one with no known name stays the ID. */
export function useGroupNames(groups: string[]) {
  const ids = groups.filter(isLongId);
  const q = useQuery({ queryKey: ["group-names", ...ids], enabled: ids.length > 0, retry: false,
    queryFn: ({ signal }) => getJson<{ names: Record<string, string>; aws?: string[] }>("/api/v1/people/group-names?" + new URLSearchParams(ids.map((g) => ["group", g])), signal) });
  return { asking: ids.length > 0 && q.isPending, nameOf: (g: string) => q.data?.names?.[g] ?? g, /** AWS itself named it just now; else its name is an older or a typed one. */ byAws: (g: string) => !!q.data?.aws?.includes(g) };
}
