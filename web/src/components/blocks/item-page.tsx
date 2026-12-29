import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate, useNavigationType, useSearchParams } from "react-router-dom";
import { show } from "@/components/blocks/folded-fact";
import { State } from "@/components/blocks/list-table";
import { PageHead } from "@/components/blocks/page-head";
import { DetailLoader, DetailView, FactRow, FactValue, FROM_LIST, useSettled, type Run } from "@/components/blocks/plugin-kit";
import { RowActions, RowTrouble, useLight, type Act, type Light } from "@/components/blocks/row-actions";
import { CardProblem, useFailure, Waiting } from "@/components/blocks/tool-read";
import { actionsBeside, factsBeside } from "@/components/blocks/who-part";
import { Card } from "@/components/ui/card";
import { SubHead } from "@/components/ui/heading";
import { Said } from "@/components/ui/said";
import { busyPoll, busyWords } from "@/lib/busy";
import { focusPage, nowhere } from "@/lib/focus";
import { getPage } from "@/lib/page-shape";
import { pageApi, type Action, type Fact, type PageDoc, type PageRow } from "@/lib/plugins";
import { cn } from "@/lib/utils";
import { useItemName } from "@/shell/item-name";

// One row of a list as a page of its own (contract section 4, "One row as a page of its own"). It stands in the list's place at the list's address with ?open=<row key>; search words and filters stay in the address.

/** Technical words longer than this, or on several lines, are no line under a title: they stay folded at the page's foot. */
const SHORT_DETAILS = 200;
/** A value longer than this stands under its label, not at its right. */
const SHORT_VALUE = 48;

/** The buttons at the top: the row's own, then those only the page sends, behind "•••" when the row has its own. */
export function topActions(r: PageRow, doc?: PageDoc): Action[] {
  const own = r.actions?.length ? r.actions : r.action ? [r.action] : [];
  const more = doc && !doc.access ? actionsBeside(doc).filter((a) => !own.some((o) => o.key === a.key)) : [];
  return [...own, ...more.map((a) => ({ ...a, warn: a.warn || !!a.confirm_name, ...(own.length ? { menu: true } : {}) }))];
}

/** The facts by card, each group once, in the order they come; those without a group are "About". */
export function factCards(facts: Fact[]): { title: string; line?: string; facts: Fact[] }[] {
  const out = new Map<string, { title: string; line?: string; facts: Fact[] }>();
  for (const f of facts) {
    const title = f.group || "About";
    const c = out.get(title) || { title, facts: [] };
    c.facts.push(f);
    c.line ||= f.group_line;
    out.set(title, c);
  }
  return [...out.values()];
}

/** One row's page: its title and state, its buttons, and what the tool sends about it. `list` is the page the row is on, `source` that
 *  page's address. */
export function ItemPage({ plugin, list, r, run, source }: { plugin: string; list: PageDoc; r: PageRow; run: Run; source: string }) {
  const [, setParams] = useSearchParams();
  const navigate = useNavigate();
  const fromList = (useLocation().state as typeof FROM_LIST | null)?.fromList === true;
  // Pressed in the list, Back is the step before, so the list is as it was left; opened by a link, the list takes this page's place.
  const back = () => {
    if (fromList) return navigate(-1);
    const p = new URLSearchParams(window.location.search);
    p.delete("open");
    setParams(p, { replace: true });
  };
  // A page opened starts at its top and the keyboard with it; Back and Forward return to their place by themselves (lib/places.ts).
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (how !== "POP") window.scrollTo?.({ top: 0, behavior: "instant" });
    if (nowhere()) focusPage({ preventScroll: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const url = pageApi(plugin, r.open!);
  const q = useQuery({ queryKey: ["plugins", plugin, "page", r.open], enabled: !!url, retry: false, queryFn: () => getPage(url!), refetchInterval: busyPoll });
  const failure = useFailure(r.open!, q);
  const doc = q.data?.kind === "detail" ? q.data : undefined;
  const title = doc?.title || r.title;
  useItemName(title);
  useSettled([{ key: r.key, title, words: busyWords(r), status: r.status, tone: r.tone }]);
  // The list is read again while the row is on its way; the page's own facts follow each time its state is another.
  const state = `${busyWords(r)}\n${r.status}`, was = useRef(state);
  const refetch = q.refetch;
  useEffect(() => {
    if (was.current === state) return;
    was.current = state;
    void refetch();
  }, [state, refetch]);

  const held = busyWords(r) || busyWords(doc);
  const now = useRef({ run, source, key: r.key });
  useLayoutEffect(() => { now.current = { run, source, key: r.key }; });
  // Every button here, a fact's too, belongs to the row: its card waits while the row is busy.
  const act = useCallback<Act>((_, a) => now.current.run(a, { source: now.current.source, row: now.current.key }), []);
  const { light, trouble, clear } = useLight(plugin, source, act);
  const actions = topActions(r, doc);
  const details = doc ? doc.details : r.details, onTop = !!details && details.length <= SHORT_DETAILS && !details.includes("\n");
  const status = doc?.status || r.status;
  const cards = doc && !doc.access ? factCards(factsBeside(doc)) : [];
  const rest = doc && <DetailView doc={{ ...doc, details: onTop ? undefined : doc.details }} run={(a) => act(r, a)} plugin={plugin} source={r.open} rest />;

  return (
    <div className="flex flex-col gap-5" data-testid="item-page">
      <div className="flex flex-col gap-2">
        <PageHead title={title} pills={false} beside
          sub={onTop || doc?.line || status || held ? <>
            {onTop && <span className="block font-mono text-[13px] [overflow-wrap:anywhere]">{details}</span>}
            {doc?.line && <span className="mt-1 block"><Said text={doc.line} /></span>}
            {(status || held) && (
              <span className="mt-2 flex flex-wrap items-center gap-x-1.5" data-testid="item-state">
                <span className="text-fg"><State r={{ status, tone: doc?.status ? doc.tone || "idle" : r.tone, busy: held || false }} /></span>
                {!held && doc?.status_line && <Said text={doc.status_line} />}
              </span>
            )}
          </> : undefined}
          actions={actions.length ? <RowActions r={{ ...r, title, busy: held || false, actions }} act={act} light={light} className="flex-wrap max-sm:w-full" /> : undefined} />
        <button type="button" onClick={back} className="touch-44 inline-flex items-center gap-1 self-start font-medium text-accent hover:underline">
          <ChevronLeft className="rtl:-scale-x-100 size-4" aria-hidden />Back to {list.title}
        </button>
      </div>
      {trouble && <RowTrouble trouble={trouble} clear={clear} />}
      {!url ? <Card><CardProblem error={new Error("This row opens an address the console does not follow.")} again={q.refetch} asking={false} back={back} to={list.title} /></Card>
        : failure ? <Card><CardProblem error={failure} again={q.refetch} asking={q.isFetching} back={back} to={list.title} /></Card>
        : !q.data ? <Waiting what={title} />
        : !doc ? <Card><DetailLoader plugin={plugin} source={r.open!} run={run} back={back} to={list.title} /></Card> : (
          <>
            {cards.length > 0 && (
              <div className={cn("grid gap-4", cards.length > 1 && "md:grid-cols-2")}>
                {cards.map((c) => (
                  <Card key={c.title} aria-label={c.title} data-group={c.title}>
                    <SubHead className="card-label mb-2">{c.title}</SubHead>
                    <dl className="divide-y divide-line">
                      {c.facts.map((f, n) => <ItemFact key={`${f.label}-${n}`} f={f} held={held} act={act} light={light} />)}
                    </dl>
                    {c.line && <p className="mt-2 text-caption text-muted"><Said text={c.line} /></p>}
                  </Card>
                ))}
              </div>
            )}
            {doc.who || doc.access || doc.history?.length ? <Card className="p-5">{rest}</Card> : rest}
          </>
        )}
    </div>
  );
}

/** A fact on the page: its name and the small line under it at the left; its value, and its one button, at the right. The value takes
 *  the room it needs first, up to 60% of the row, and the name wraps: squeezed together, "4 tags" broke inside the word on a phone. */
function ItemFact({ f, held, act, light }: { f: Fact; held: string | null; act: Act; light: Light }) {
  if (f.fold || f.copy) return <FactRow f={f} />;
  const words = show(f.value), long = words.length > SHORT_VALUE, only = !!f.action && words === "—";
  return (
    <div className={cn("flex gap-x-3 gap-y-1 py-2", long ? "flex-col" : "items-center justify-between")}>
      <dt className="min-w-0 [overflow-wrap:anywhere]">
        {f.label}
        {f.details && <span className="block text-caption text-muted">{f.details}</span>}
      </dt>
      <dd className={cn("flex min-w-0 flex-wrap items-center gap-2", !long && "shrink-0 justify-end text-end", !long && !only && "max-w-[60%]")}>
        {!only && <span className={cn("min-w-0 [overflow-wrap:anywhere]", !long && "font-mono text-[13px]")}><FactValue v={f.value} /></span>}
        {f.action && <RowActions r={{ key: f.action.key, title: f.label, status: "", tone: "idle", busy: held || false, actions: [{ ...f.action, menu: undefined }] }} act={act} light={light} />}
      </dd>
    </div>
  );
}
