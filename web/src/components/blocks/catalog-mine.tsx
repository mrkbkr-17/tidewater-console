import { useState } from "react";
import { Link } from "react-router-dom";
import { SaveTablesCard } from "@/components/blocks/catalog-collection-card";
import { Searched, TableRows, useNarrow } from "@/components/blocks/catalog-keep";
import { NotAnswering } from "@/components/blocks/catalog-my-card";
import { FIND, isOlder, link, STARTS, TopTabs, useTab } from "@/components/blocks/catalog-parts";
import { Blank, Tag } from "@/components/blocks/costs-view";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { count, dayName } from "@/lib/catalog";
import { mineSource, readMine } from "@/lib/catalog-collections";
import { UNREADABLE } from "@/lib/page-shape";
import type { PluginInfo } from "@/lib/plugins";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";
import { useItemName } from "@/shell/item-name";

// My list, one press away from its card on Start here and no tab of its own: the tables this person saved, and what changed in them in the last 7 days. The
// tool keeps a list for each person and never answers with another's. No message is sent: changes are seen when the page is opened.

/** The tables a person saved for themselves, with what changed in them since they last looked. */
export function MyList({ info }: { info: PluginInfo }) {
  const of = useNarrow("mine"), page = useScreen(info.id, mineSource(of.asked), { keep: true }), list = page.data && readMine(page.data.answer), d = list?.data;
  const tab = useTab(), [adding, setAdding] = useState(false), add = () => setAdding(true);
  useItemName("My list");
  const figure = (n: number, words: string, warn?: boolean) => <p><b className={cn("readout block text-[26px] font-medium leading-tight", warn && "text-warn")}>{count(n)}</b><span className="text-muted">{words}</span></p>;
  return (
    <>
      <p><Link to={tab(STARTS)} className={link}>Back to Start here</Link></p>
      <TopTabs plugin={info.id} on="start" />
      <PageHead title="My list" pills={false} beside sub="Tables you saved, and what changed in them since last week. Only you see this list." extra={list?.example && <Tag dashed>Example data</Tag>}
        actions={d && d.counts.saved > 0 ? <Button variant="primary" onClick={add}>Save a table</Button> : undefined} />
      {isOlder(page.error) ? <Blank title="Not here yet"><p>It comes with a newer version of Catalog.</p></Blank> : page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {list === null && <Problem error={new Error(UNREADABLE)} />}
      {!page.data && !page.error && <Waiting what="your list" tool={info.name} />}
      {d && !d.counts.saved && (
        <Blank title={d.empty?.title ?? "Your list is empty"} buttons={(
          <>
            {d.empty?.collections ? <Button asChild variant="primary"><Link to={tab(STARTS)}>Open Start here</Link></Button> : <Button variant="primary" onClick={add}>Save a table</Button>}
            <Button asChild><Link to={tab(FIND)}>Find data</Link></Button>
          </>
        )}><p>{d.empty?.text}</p></Blank>
      )}
      {d && d.counts.saved > 0 && (
        <>
          <NotAnswering late={d.late} now={list!.now} again={page.refetch} asking={page.isFetching} />
          <Card data-testid="catalog-my-counts">
            <div className="flex flex-wrap gap-x-8 gap-y-1.5">
              {figure(d.counts.changed, d.since ? `changed since ${dayName(d.since)}` : "changed")}
              {figure(d.counts.same, "as they were")}
              {d.counts.gone > 0 && figure(d.counts.gone, "gone for now", true)}
            </div>
            {d.note && <p className="mt-2 text-caption text-muted">{d.note}</p>}
          </Card>
          <Searched of={of} words="Search my list" filters={d.filters} data={d} nothing={d.nothing}><TableRows plugin={info.id} label="My list" rows={d.rows} now={list!.now} mine /></Searched>
        </>
      )}
      {adding && <SaveTablesCard plugin={info.id} close={() => setAdding(false)} />}
    </>
  );
}
