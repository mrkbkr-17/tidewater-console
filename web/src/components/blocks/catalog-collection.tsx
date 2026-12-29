import { useState } from "react";
import { Link } from "react-router-dom";
import { CollectionCard } from "@/components/blocks/catalog-collection-card";
import { IN, Searched, TableRows, Told, useNarrow, usePress } from "@/components/blocks/catalog-keep";
import { isOlder, link, Person, STARTS, TopTabs, useStarts, useTab } from "@/components/blocks/catalog-parts";
import { WordCard } from "@/components/blocks/catalog-words";
import { Blank, Tag } from "@/components/blocks/costs-view";
import { PageHead, Problem } from "@/components/blocks/page-head";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { roundWord } from "@/components/blocks/costs-cards";
import { onDay } from "@/lib/catalog";
import { collectionSource, readCollection } from "@/lib/catalog-collections";
import { UNREADABLE } from "@/lib/page-shape";
import type { PluginInfo } from "@/lib/plugins";
import { useScreen } from "@/lib/use-screen";
import { useItemName } from "@/shell/item-name";

// One collection: its tables in the order an editor gave them, who looks after it, and the words that belong to it.

/** The page of one collection: its tables, its words, who to ask, and for an editor the ways to change it. */
export function CollectionPage({ info, number }: { info: PluginInfo; number: number }) {
  const of = useNarrow(IN), page = useScreen(info.id, collectionSource(number, of.asked), { keep: true }), one = page.data && readCollection(page.data.answer), c = one?.data;
  const tab = useTab(), older = useStarts(info.id).data === false, { press, going } = usePress(info.id);
  const [pop, setPop] = useState<"edit" | number | null>(null), close = () => setPop(null);
  useItemName(c?.name ?? "");
  const may = one?.may_edit === true, on = c && onDay(c.at, one!.now), edit = () => setPop("edit");
  const change = (what: Record<string, unknown>) => press({ action: "collection", number, version: c!.version, ...what });
  return (
    <>
      <p><Link to={tab(STARTS)} className={link}>Back to Start here</Link></p>
      <TopTabs plugin={info.id} on="start" />
      {isOlder(page.error) ? (older ? <Blank title="Not here yet"><p>It comes with a newer version of Catalog.</p></Blank>
        : <Blank title="This collection is not there any more" buttons={<Button asChild variant="primary"><Link to={tab(STARTS)}>Back to Start here</Link></Button>}><p>Somebody removed it. Its tables are still in Find data.</p></Blank>)
        : page.error && <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} />}
      {one === null && <Problem error={new Error(UNREADABLE)} />}
      {!page.data && !page.error && <Waiting what="this collection" tool={info.name} />}
      {c && !page.error && (
        <>
          <PageHead title={c.name} pills={false} beside sub={c.text ?? undefined} extra={one!.example && <Tag dashed>Example data</Tag>} actions={(c.total > 0 || may) && (
            <>
              {c.total > 0 && <Button disabled={!c.to_save || going} onClick={() => press({ action: "save-to-list", collection: number })}>{c.to_save ? "Save all to my list" : "All on my list"}</Button>}
              {may && <Button onClick={edit}>Change it</Button>}
            </>
          )} />
          {c.box && <Told title={c.box.title}>{c.box.text}</Told>}
          <div className="grid items-start gap-4 min-[1000px]:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-4">
              {!c.total ? <Blank title={c.empty?.title ?? "No tables in it yet"} buttons={may && <Button variant="primary" onClick={edit}>Add tables</Button>}><p>{c.empty?.text}</p></Blank> : (
                <Searched of={of} words="Search these tables" filters={c.filters} data={c} nothing={c.nothing}>
                  <TableRows plugin={info.id} label="Tables" rows={c.rows} now={one!.now} out={(r) => may && <Button size="sm" disabled={going} aria-label={`Take it out: ${r.name}`} onClick={() => change({ take_out: r.id })}>Take it out</Button>} />
                </Searched>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-4">
              <Card data-testid="catalog-looks-after">
                <h2 className="card-label mb-2">Who is responsible for it</h2>
                {c.owner ? <Person name={c.owner} sub="Ask here first." /> : (
                  <>
                    <p className="text-muted">No one now, so no one keeps it up to date.</p>
                    {may && c.owners && <Button className="mt-2.5" variant="primary" disabled={going} onClick={() => change({ look_after: true })}>I am responsible for it</Button>}
                  </>
                )}
              </Card>
              <Card>
                <h2 className="card-label mb-2">Words that belong to it</h2>
                {c.words.length ? (
                  <div className="flex flex-wrap gap-2">
                    {c.words.map((w) => <button key={w.number} type="button" onClick={() => setPop(w.number)}
                      className={roundWord()}>{w.word}</button>)}
                  </div>
                ) : <p className="text-muted">None yet.</p>}
              </Card>
              {c.by && <p className="text-caption text-muted">Last changed by {c.by}{on ? `, ${on}` : ""}.</p>}
            </div>
          </div>
        </>
      )}
      {typeof pop === "number" && <WordCard plugin={info.id} number={pop} close={close} />}
      {pop === "edit" && <CollectionCard plugin={info.id} number={number} close={close} />}
    </>
  );
}
