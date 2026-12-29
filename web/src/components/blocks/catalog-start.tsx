import { useState } from "react";
import { Link } from "react-router-dom";
import { CollectionCard } from "@/components/blocks/catalog-collection-card";
import { nameLink, Searched, Told, useCollection, useNarrow } from "@/components/blocks/catalog-keep";
import { MyCard, NotAnswering } from "@/components/blocks/catalog-my-card";
import { Chip, FIND, isOlder, link, TopTabs, useStarts, useTab } from "@/components/blocks/catalog-parts";
import { Blank, Tag } from "@/components/blocks/costs-view";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { count } from "@/lib/catalog";
import { readStart, startSource, tablesOf, type CollectionRow } from "@/lib/catalog-collections";
import { UNREADABLE } from "@/lib/page-shape";
import type { PluginInfo } from "@/lib/plugins";
import { useScreen } from "@/lib/use-screen";

// The Catalog's first tab: small sets of tables with a short text, for somebody new. Editors make them,
// everybody reads them. A collection only points at tables: it gives nobody access to them.

/** The Catalog's first page: the collections editors made, for who does not know yet what to search for. */
export function Start({ info }: { info: PluginInfo }) {
  const of = useNarrow("start"), page = useScreen(info.id, startSource(of.asked), { keep: true }), list = page.data && readStart(page.data.answer), d = list?.data;
  const to = useCollection(), tab = useTab(), starts = useStarts(info.id), [making, setMaking] = useState(false);
  const may = list?.may_edit === true, make = () => setMaking(true), again = () => { if (starts.data === null) starts.refetch(); return page.refetch(); };
  const under = (c: CollectionRow) => <><span>{tablesOf(c.tables)}</span><span>{c.owner ?? "No owner"}</span></>;
  const find = (first: boolean) => <Button asChild variant={first ? "primary" : undefined}><Link to={tab(FIND)}>Find data</Link></Button>;
  return (
    <>
      <TopTabs plugin={info.id} on="start" />
      <PageHead title="Start here" pills={false} beside sub="Small sets of tables, picked by people who know them. And the tables you saved." extra={list?.example && <Tag dashed>Example data</Tag>}
        actions={may && d!.total > 0 ? <Button variant="primary" onClick={make}>Make a collection</Button> : undefined} />
      {isOlder(page.error) ? <Blank title="Not here yet" buttons={<Button asChild><Link to={tab(null)}>Find data</Link></Button>}><p>It comes with a newer version of Catalog.</p></Blank>
        : page.error && <ReadProblem error={page.error} again={again} asking={page.isFetching} />}
      {list === null && <Problem error={new Error(UNREADABLE)} />}
      {!page.data && !page.error && <Waiting what="the collections" tool={info.name} />}
      {d && (
        <>
          <NotAnswering late={d.late} now={list!.now} again={page.refetch} asking={page.isFetching} />
          <MyCard info={info} mine={d.mine} late={d.late} now={list!.now} />
        </>
      )}
      {d && !d.total && (
        <Blank title={d.empty?.title ?? "No collections yet"} buttons={may ? <><Button variant="primary" onClick={make}>Make the first collection</Button>{find(false)}</> : find(true)}><p>{d.empty?.text}</p></Blank>
      )}
      {d && d.total > 0 && (
        <>
          {d.box && <Told title={d.box.title}>{d.box.collections.map((c, i) => <span key={c.number}>{i > 0 && ", "}<Link to={to(c.number)} className={link}>{c.name}</Link></span>)}{d.box.more > 0 && ` and ${count(d.box.more)} more`}. {d.box.text}</Told>}
          {d.top.length > 0 && (
            <section>
              <h2 className="mb-2.5 text-[15px] font-semibold">Good first choices</h2>
              <ul aria-label="Good first choices" className="grid gap-4 sm:grid-cols-2 min-[1000px]:grid-cols-3">
                {d.top.map((c) => (
                  <li key={c.number} className="min-w-0">
                    <Card className="flex h-full flex-col gap-1.5">
                      <Link to={to(c.number)} className={nameLink}>{c.name}</Link>
                      {c.text && <p className="text-muted [overflow-wrap:anywhere]">{c.text}</p>}
                      <p className="mt-auto flex flex-wrap gap-x-4 pt-1.5 text-caption text-muted [overflow-wrap:anywhere]">{under(c)}</p>
                    </Card>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <h2 className="-mb-2 text-[15px] font-semibold">All collections</h2>
          <Searched of={of} words="Search collections, their tables, words and owners" filters={d.filters} data={d} nothing={d.nothing}>
            <Card className="py-1 sm:py-1">
              <ul aria-label="All collections">
                {d.rows.map((c) => (
                  <li key={c.number} className="border-t border-line py-3 [overflow-wrap:anywhere] first:border-t-0">
                    <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1"><Link to={to(c.number)} className={nameLink}>{c.name}</Link>{c.gone > 0 && <Chip tone="warn">A table is gone</Chip>}</span>
                    {c.text && <span className="mt-[3px] block max-w-[70ch] text-muted">{c.text}</span>}
                    <span className="mt-1 flex flex-wrap gap-x-4 text-caption text-muted">{under(c)}{c.changed > 0 && <span>{count(c.changed)} changed since last week</span>}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </Searched>
        </>
      )}
      {making && <CollectionCard plugin={info.id} number={null} close={() => setMaking(false)} />}
    </>
  );
}
