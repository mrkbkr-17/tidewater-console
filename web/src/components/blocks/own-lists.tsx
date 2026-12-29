import { useQuery } from "@tanstack/react-query";
import { Problem } from "@/components/blocks/page-head";
import { PageWays } from "@/components/blocks/page-ways";
import { CardList, type Run } from "@/components/blocks/plugin-kit";
import { ReadProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { cantShowHelp } from "@/lib/cant-show";
import { getPage } from "@/lib/page-shape";
import { pageApi, type OwnList } from "@/lib/plugins";
import { pagePoll } from "@/lib/running";

// Lists on a card of their own under a page (contract section 4, "A list on a card of its own"): each is asked for by itself, so one that cannot be read
// says so in its place and the page above it stays.

/** Draws a page's own lists under it. They get no page ways, so a search or a filter in one never changes the address of the page above. */
export function OwnLists({ plugin, lists, run }: { plugin: string; lists?: OwnList[]; run: Run }) {
  return <PageWays.Provider value={null}>{lists?.map((l) => <One key={l.source} plugin={plugin} source={l.source} run={run} />)}</PageWays.Provider>;
}

function One({ plugin, source, run }: { plugin: string; source: string; run: Run }) {
  const url = pageApi(plugin, source);
  const q = useQuery({ queryKey: ["plugins", plugin, "page", source], enabled: !!url, retry: false, queryFn: () => getPage(url!), refetchInterval: pagePoll });
  const failure = useFailure(source, q);
  if (!url || (q.data && q.data.kind !== "list")) return <Problem error={new Error(cantShowHelp("This list"))} />;
  if (failure && !q.data) return <ReadProblem error={failure} again={q.refetch} asking={q.isFetching} />;
  if (!q.data) return <Waiting what="this list" />;
  return <section aria-label={q.data.title} data-testid="own-list" data-unread={failure ? "" : undefined}><CardList own doc={q.data} run={run} plugin={plugin} source={source} /></section>;
}
