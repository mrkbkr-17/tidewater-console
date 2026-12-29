import { useQuery } from "@tanstack/react-query";
import { useMemo, type ReactNode } from "react";
import { HeaderPills, OwnPills } from "@/components/blocks/header-pills";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { CardList, ListView, type Run } from "@/components/blocks/plugin-kit";
import { useRefresh } from "@/components/blocks/refresh";
import { LeftOut, ReadProblem, TooLong, useFailure, Waiting } from "@/components/blocks/tool-read";
import { SubHead } from "@/components/ui/heading";
import { Said } from "@/components/ui/said";
import { busyPoll } from "@/lib/busy";
import { cantShowHelp } from "@/lib/cant-show";
import { getPage } from "@/lib/page-shape";
import { pageApi, type PageDoc, type PageLink } from "@/lib/plugins";

/** A list tab whose link `times` leads to a page of on and off times (lib/times.ts): that page is drawn on the tab, and what the tab
 *  sent itself comes under it, whole. When that page cannot be read, the tab's own part is still there. */
export function TimesTab({ plugin, name, source, tab, link, run, openNeeds, problem, children }: {
  plugin: string; name: string; source: string; tab: PageDoc; link: PageLink; run: Run; openNeeds?: () => void;
  /** The tab's own part could not be read again. */ problem?: ReactNode; children?: ReactNode;
}) {
  const open = link.open!, url = pageApi(plugin, open);
  const queryKey = ["plugins", plugin, "page", open];
  const page = useQuery<PageDoc>({ queryKey, enabled: !!url, retry: false, queryFn: () => getPage(url!), refetchInterval: busyPoll });
  const failure = useFailure(open, page);
  const doc = page.data?.kind === "list" ? page.data : undefined;
  // With nothing to list yet a tool may send a page that says what to do first.
  const words = page.data?.kind === "summary" ? page.data : undefined;
  const refresh = useRefresh(plugin, queryKey, doc);
  const rest = useMemo(() => ({ ...tab, links: tab.links?.filter((l) => l !== link) }), [tab, link]);
  const head = { ...tab.head, ...doc?.head };
  return (
    <div className="flex flex-col gap-5" data-unread={failure ? "" : undefined}>
      <PageHead title={(doc || words)?.title || link.label} pills={false} beside
        extra={tab.head || doc?.head ? <OwnPills head={head} run={run} refresh={refresh.button} openNeeds={openNeeds} /> : <HeaderPills openNeeds={openNeeds} />}
        sub={<><Said text={(doc || words)?.line} /><span className="text-caption text-muted">{(doc || words)?.line && " · "}<bdi>{(doc || words)?.line ? "from " : "From "}{name}</bdi></span></>} />
      {refresh.failed}
      {!!failure && <ReadProblem error={failure} again={page.refetch} asking={page.isFetching} />}
      {(!url || (page.data && !doc && !words)) && <Problem error={new Error(cantShowHelp("These times"))} />}
      {url && !page.data && !failure && <Waiting what={link.label} tool={name} />}
      {doc && <><TooLong doc={doc} /><LeftOut doc={doc} /><ListView plugin={plugin} doc={doc} run={run} source={open} /></>}
      {words && <CardList doc={{ ...words, line: undefined, example: undefined }} run={run} plugin={plugin} source={open} />}
      <section aria-label={tab.title} className="flex flex-col gap-3 border-t border-line pt-5" data-testid="tab-rest">
        <SubHead className="font-semibold">{tab.title}</SubHead>
        {problem}
        <CardList doc={rest} run={run} plugin={plugin} source={source} />
      </section>
      {children}
    </div>
  );
}
