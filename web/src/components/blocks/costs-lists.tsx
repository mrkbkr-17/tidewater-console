import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ToneBox } from "@/components/blocks/costs-budget";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { ListPages } from "@/components/ui/list-pages";
import { RoundFilter } from "@/components/ui/round-filter";
import { SearchField } from "@/components/ui/search-field";
import type { OldNumbers } from "@/lib/costs-lists";
import { rowsShown } from "@/lib/format";
import { useMe } from "@/lib/queries";
import { askSource } from "@/lib/paged";
import { useTypedSearch } from "@/lib/typed-search";
import { useScreen } from "@/lib/use-screen";

// What Costs' two long lists share (Project and owner, What changed): the tool does the search, the buttons and the pages, so a list of thousands stays quick.

/** One page of a list, as it is searched and narrowed now. The page before stays while the next one is read. */
export function useAsked(plugin: string, screen: string, start = "all") {
  const [asked, setAsked] = useState({ q: "", show: start, tool: "", skip: 0 });
  const [words, setWords, empty] = useTypedSearch(asked.q, (q) => setAsked((a) => ({ ...a, q, skip: 0 })));
  const page = useScreen(plugin, askSource(screen, [["q", asked.q], ["show", asked.show !== start && asked.show], ["tool", asked.tool], ["skip", asked.skip > 0 && asked.skip]]), { keep: true });
  return {
    page, words, setWords, show: asked.show, tool: asked.tool, narrowed: !!asked.q || asked.show !== start,
    setShow: (show: string) => setAsked((a) => ({ ...a, show, skip: 0 })),
    /** Only what this tool found; "": all of them. */
    setTool: (tool: string) => setAsked((a) => ({ ...a, tool, skip: 0 })),
    go: (skip: number) => { setAsked((a) => ({ ...a, skip })); window.scrollTo?.({ top: 0, behavior: "instant" }); },
    clear: () => { empty(); setAsked({ q: "", show: start, tool: "", skip: 0 }); },
    /** No search and no tool any more; the pressed button stays. */
    widen: () => { empty(); setAsked((a) => ({ ...a, q: "", tool: "", skip: 0 })); },
  };
}
type Asked = ReturnType<typeof useAsked>;

/** The search over a list; the tool does the search. */
export const SearchBox = ({ asked, label }: { asked: Pick<Asked, "words" | "setWords">; label: string }) => (
  <SearchField value={asked.words} onChange={asked.setWords} placeholder={label} className="flex-[1_1_220px]" />
);

/** The buttons that narrow a list, each with how many it would show. */
export const Chips = ({ asked, items }: { asked: Pick<Asked, "show" | "setShow">; items: [key: string, words: string, count?: number | null][] }) => items.map(([key, words, count]) => (
  <RoundFilter key={key} on={asked.show === key} press={() => asked.setShow(key)} count={count} size="text-[12px]">{words}</RoundFilter>
));

/** Which rows these are, the way to the others, and the sum of all that were found. */
export function ListFoot({ page, asked, together }: { page: { rows: unknown[] | null; count: number | null; size: number; skip: number; previous: number | null; next: number | null }; asked: Pick<Asked, "go">; together: string }) {
  const { rows, count, size, skip, previous, next } = page, n = rows?.length ?? 0;
  return (
    <ListPages words={n > 0 && `${rowsShown(skip + 1, skip + n, count ?? skip + n)}. ${size} on a page.`} after={together} one={previous === null && next === null}
      previous={previous === null ? undefined : () => asked.go(previous)} next={next === null ? undefined : () => asked.go(next)} />
  );
}

/** Nothing newer has come: the box over old numbers with the tool's reason in it, or that reason alone. Red, or `amber` where the numbers still hold for
 *  what the page is about. `again`: reads them anew, with a button, where the tool says that may help. */
export function OldBox({ old, said = "", amber, again, testId = "costs-old" }: { old: (OldNumbers & { again?: boolean }) | null; said?: string; amber?: boolean; again?: () => void; testId?: string }) {
  const me = useMe().data;
  if (!old) return said ? <Problem error={new Error(said)} tone="warn" /> : null;
  const connect = old.connection && !!(me?.aws_disconnect_page || me?.aws_address), retry = !!old.again && !!again;
  const words = <>{old.words}{said && <span className="mt-1 block">{said}</span>}</>;
  const open = <Link to="/settings/aws">Open AWS connection</Link>;
  if (amber) return (
    <ToneBox tone="warning" title={old.title} testId={testId} buttons={(connect || retry) && <>
      {connect && <Button variant="primary" asChild>{open}</Button>}
      {retry && <Button variant={old.connection ? undefined : "primary"} onClick={again}>Try again</Button>}
    </>}>{words}</ToneBox>
  );
  return (
    <div role="alert" data-testid={testId} className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-card border border-crit/40 bg-crit-soft px-[18px] py-4">
      <div className="min-w-0 flex-[1_1_340px]"><b className="mb-0.5 block text-[15px] font-semibold text-crit">{old.title}</b>{words}</div>
      {connect && <Button variant="primary" asChild className="max-md:flex-[1_1_100%]">{open}</Button>}
    </div>
  );
}

/** The tool's sentence with one part of it in bold. */
export function Strong({ text, strong }: { text: string; strong: string }): ReactNode {
  const at = strong ? text.indexOf(strong) : -1;
  return at < 0 ? text : <>{text.slice(0, at)}<b className="font-semibold">{strong}</b>{text.slice(at + strong.length)}</>;
}
