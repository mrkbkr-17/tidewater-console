import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { getPage } from "@/lib/page-shape";
import { pageApi } from "@/lib/plugins";

/** One of a tool's screens, by the tool's own address of it. A tab's page is read under the same key, so it is asked once. Without an address, or with one
 *  that is not the tool's, nothing is asked. `keep`: the answer before stays while the next one is read, so a list does not blink at each search. */
export function useScreen(plugin: string, source: string | null, { keep = false }: { keep?: boolean } = {}) {
  const url = source ? pageApi(plugin, source) : null;
  return useQuery({ queryKey: ["plugins", plugin, "page", source], enabled: !!url, retry: false, placeholderData: keep ? keepPreviousData : undefined, queryFn: () => getPage(url!) });
}

/** Asks for one of a tool's screens anew, past the answer that is kept, for a card that has to know what is there now. Null when it can't be read:
 *  the card then goes on with what it has. */
export function useFresh(plugin: string) {
  const qc = useQueryClient();
  return (source: string): Promise<unknown> =>
    qc.fetchQuery({ queryKey: ["plugins", plugin, "page", source], staleTime: 0, retry: false, queryFn: () => getPage(pageApi(plugin, source)!) }).then((page) => page.answer, () => null);
}
