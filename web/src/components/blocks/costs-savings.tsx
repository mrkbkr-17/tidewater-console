import { LEDGER_NAME } from "@/lib/ledger";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ToneBox } from "@/components/blocks/costs-budget";
import { option, tick, failedTone } from "@/components/blocks/costs-cards";
import { Chips, ListFoot, SearchBox, useAsked } from "@/components/blocks/costs-lists";
import { Facts, FiveColumns, known, NumberBox, Pill, usePress, type Pressing, type SendPlan } from "@/components/blocks/costs-press";
import { GoButton, goWay } from "@/components/blocks/costs-go";
import { Blank, toolLink } from "@/components/blocks/costs-view";
import { Problem } from "@/components/blocks/page-head";
import { Spinner } from "@/components/blocks/plugin-kit";
import { ReadProblem, Waiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { OutLink } from "@/components/ui/out-link";
import { Sheet } from "@/components/ui/sheet";
import { postJson } from "@/lib/api";
import { usd } from "@/lib/costs";
import { readSaving, readSavings, SAVINGS, type SavingChoice, type SavingLink, type SavingRow } from "@/lib/costs-savings";
import { useOnce } from "@/lib/once";
import { UNREADABLE } from "@/lib/page-shape";
import { awsConsoleUrl, type PluginInfo } from "@/lib/plugins";
import { useScreen } from "@/lib/use-screen";
import { cn } from "@/lib/utils";

// Savings: what every tool found that would lower the bill, the largest first, with what a person can say of it: put
// it off, or not for us. It takes the place of Not in use. Nothing here changes anything in AWS: a row leads to the tool that can, which asks first.

/** To the tool's own page, or to AWS's; nothing for a tool this person does not have, or for any other address. */
function OpenIt({ link, name, plugins, primary }: { link: SavingLink; name: string; plugins: PluginInfo[] | undefined; primary?: boolean }) {
  const page = toolLink(link.url, plugins), url = page ? null : awsConsoleUrl(link.url, { signIn: false }), looks = { variant: primary ? "primary" as const : undefined, size: primary ? undefined : "sm" as const };
  if (page) return <Button asChild {...looks}><Link to={page} aria-label={`${link.label}, ${name}`}>{link.label}</Link></Button>;
  return url ? <Button asChild {...looks}><OutLink href={url} aria-label={`${link.label}, ${name}`}>{link.label} <span aria-hidden>↗</span></OutLink></Button> : null;
}

/** Seconds after a press at which the page is read again: the tools are asked in the background, and one may take half a minute. */
export const LOOKS = [4, 10, 25, 60];

/** "Try again" beside a tool's old list, or beside what S3 and Redshift worked out: the console asks the tools anew, and the page is read again a few times. */
export function useListsAgain(plugin: string, read: () => Promise<unknown>) {
  const [state, setState] = useState<"asking" | "same" | Error | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]), once = useOnce();
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  const ask = () => once(async () => {
    setState("asking");
    try {
      await postJson(`/api/v1/plugins/${encodeURIComponent(plugin)}/lists/again`, {});
      timers.current = LOOKS.map((s, i) => setTimeout(() => void read().finally(() => { if (i === LOOKS.length - 1) setState("same"); }), s * 1000));
    } catch (e) {
      setState(e instanceof Error ? e : new Error("The tools could not be asked."));
    }
  });
  return { state, ask };
}

type Again = ReturnType<typeof useListsAgain>["state"];
/** What is said while the tools are asked again, and when they still say the same. */
export const ASKED_AGAIN = (state: Again) => (state === "asking" ? "Asking the tools again. This can take a minute." : state === "same" ? "The tools were asked again. They still say the same." : "");
/** Why the tools could not be asked again; nothing otherwise. */
export const ListsAgainFailed = ({ state }: { state: Again }) => (state instanceof Error ? <Problem error={state} tone={failedTone(state)} /> : null);

/** The tab Savings. The page before stays while a search or another page is read. */
export function SavingsView({ plugin, plugins, without, send }: { plugin: string; plugins: PluginInfo[] | undefined; without?: string; send: SendPlan }) {
  const asked = useAsked(plugin, SAVINGS, "todo"), { page } = asked, list = page.data && readSavings(page.data.answer);
  const [open, setOpen] = useState<SavingRow | null>(null);
  const pressing = usePress(send), { going, press, told } = pressing;
  const lists = useListsAgain(plugin, page.refetch), asking = lists.state === "asking";
  if (page.error) return <>{told}<ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /></>;
  if (!list) return list === null ? <Problem error={new Error(UNREADABLE)} /> : <Waiting what="the savings" tool={LEDGER_NAME} />;
  const { box, heads, empty } = list, nothing = !list.filters.some((f) => f.count) && !asked.words && !asked.tool;
  const blank = empty && <Blank title={empty.title} buttons={empty.button?.does === "clear" && <Button onClick={asked.widen}>{empty.button.label}</Button>}><p>{empty.text}</p></Blank>;
  return (
    <>
      {told}
      {box && (
        <ToneBox tone="warning" title={box.title} testId="savings-box" buttons={box.button?.does === "lists" && <Button disabled={asking} aria-busy={asking || undefined} onClick={lists.ask}>{asking && <Spinner />}{box.button.label}</Button>}>
          {box.text}
          <span role="status" className="mt-1 block empty:hidden">{ASKED_AGAIN(lists.state)}</span>
        </ToneBox>
      )}
      <ListsAgainFailed state={lists.state} />
      {list.left_out.map((b) => (
        <ToneBox key={b.title} tone="info" title={b.title} buttons={b.button?.does === "answers" && <Button disabled={asking} aria-busy={asking || undefined} aria-label={`${b.button.label}: ${b.title}`} onClick={lists.ask}>{asking && <Spinner />}{b.button.label}</Button>}>
          {b.text}{b.button && !box && <span role="status" className="mt-1 block empty:hidden">{ASKED_AGAIN(lists.state)}</span>}
        </ToneBox>
      ))}
      {nothing ? blank : (
        <>
          <div className="grid gap-2.5 md:grid-cols-3 md:gap-4" data-testid="savings-boxes">
            {list.tiles.map((t) => <NumberBox key={t.key} label={t.label} value={usd(t.amount)} small={t.unit}>{t.text}</NumberBox>)}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <SearchBox asked={asked} label={list.search} />
            {list.tools.length > 0 && (
              <select aria-label="Tool" value={asked.tool} onChange={(e) => asked.setTool(e.target.value)} className="h-[38px] rounded-control border border-line bg-panel px-3 max-md:w-full [@media(pointer:coarse)]:h-[46px]">
                {list.tools.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            )}
          </div>
          <div className="flex flex-wrap gap-2"><Chips asked={asked} items={list.filters.map((f) => [f.key, f.label, f.count])} /></div>
          {!list.rows.length ? blank : (
            <>
              <FiveColumns label="Savings" heads={[heads.what, heads.why, heads.pill, heads.amount]} waiting={page.isPlaceholderData} wide="lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1.35fr)_112px_132px_160px]"
                rows={list.rows.map((r) => ({
                  key: r.id, amount: r.amount_words || known(r.amount), mark: r.pill && <Pill tone={r.pill.tone}>{r.pill.label}</Pill>,
                  what: <>
                    <button type="button" disabled={!r.open} onClick={() => setOpen(r)} className="touch-44 text-start font-semibold underline decoration-line-2 underline-offset-[3px] [overflow-wrap:anywhere] hover:text-accent"><bdi>{r.name}</bdi></button>
                    <span className="block text-[13px] text-muted">{r.what}</span>
                  </>,
                  why: <>{r.why}{r.small && <span className="block text-[13px] text-muted">{r.small}</span>}</>,
                  act: r.go || r.more ? <span className="inline-flex flex-col items-end gap-1">{r.go && <GoButton go={r.go} name={r.name} plugins={plugins} />}{r.more && <GoButton look="link" go={r.more} name={r.name} plugins={plugins} />}</span>
                    : r.link ? <OpenIt link={r.link} name={r.name} plugins={plugins} />
                    : r.bring && <Button size="sm" disabled={!!going} aria-label={`${r.bring.label}, ${r.name}`} onClick={() => press(`bring ${r.id}`, r.bring!.label, r.bring!.plan)}>{going === `bring ${r.id}` && <Spinner />}{r.bring.label}</Button>,
                }))} />
              <ListFoot page={list} asked={asked} together="" />
            </>
          )}
        </>
      )}
      {[...list.notes, without].map((n) => n && <p key={n} className="text-[12.5px] text-muted">{n}</p>)}
      {open && <SavingCard plugin={plugin} plugins={plugins} row={open} pressing={pressing} close={() => setOpen(null)} />}
    </>
  );
}

/** One find: why, what a person can do, how sure; and from here Put off and Not for us, each with one thing to pick first. */
function SavingCard({ plugin, plugins, row, pressing: { going, press }, close }: { plugin: string; plugins: PluginInfo[] | undefined; row: SavingRow; pressing: Pressing; close: () => void }) {
  const page = useScreen(plugin, row.open);
  const one = page.data && readSaving(page.data.answer);
  const [choice, setChoice] = useState<SavingChoice | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<Error | null>(null);
  const pick = (c: SavingChoice | null) => { setChoice(c); setPicked(c?.chosen ?? null); setTrouble(null); };
  const make = (title: string, plan: Record<string, unknown>) => { setTrouble(null); press("card", title, plan, { done: close, failed: setTrouble }); };
  const plan = choice?.options.find((x) => x.key === picked)?.plan, busy = !!going;
  const foot = "flex flex-wrap justify-end gap-2 max-sm:[&>*]:flex-auto";
  return (
    <Sheet open whole onOpenChange={(is) => { if (!is) close(); }} title={choice?.title || one?.title || row.name} footer={choice ? (
      <div className={foot}>
        <Button className="sm:me-auto" disabled={busy} onClick={() => pick(null)}>Back</Button>
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={!plan || busy} aria-busy={busy || undefined} onClick={() => plan && make(choice.label, plan)}>{busy && <Spinner />}{choice.button}</Button>
      </div>
    ) : (
      <div className={foot}>
        {one && <div className="flex flex-wrap gap-2 empty:hidden sm:me-auto max-sm:[&>*]:flex-auto">
          {one.choices.map((c) => <Button key={c.key} onClick={() => pick(c)}>{c.label}</Button>)}
          {one.bring && <Button disabled={busy} aria-busy={busy || undefined} onClick={() => make(one.bring!.label, one.bring!.plan)}>{busy && <Spinner />}{one.bring.label}</Button>}
        </div>}
        {one?.go && goWay(one.go, plugins) ? <GoButton look="primary" go={one.go} name={one.title} plugins={plugins} /> : one?.link ? <OpenIt primary link={one.link} name={one.title} plugins={plugins} /> : <Button onClick={close}>Close</Button>}
      </div>
    )}>
      <div className="flex flex-col gap-3">
        {trouble && <Problem error={trouble} tone={failedTone(trouble)} />}
        {page.error ? <ReadProblem error={page.error} again={page.refetch} asking={page.isFetching} /> : !page.data ? <Waiting what="this find" tool={LEDGER_NAME} /> : !one ? <Problem error={new Error(UNREADABLE)} /> : choice ? (
          <>
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="sr-only">{choice.title}</legend>
              {choice.options.map((x) => (
                <label key={x.key} className={cn(option, x.key === picked ? "border-accent bg-accent-soft" : "border-line hover:border-accent")}>
                  <input type="radio" name="costs-saving" className={tick} checked={x.key === picked} onChange={() => setPicked(x.key)} />
                  <span><span className="font-medium">{x.label}</span>{x.suggested && <span className="ms-2 rounded-full bg-ok-soft px-2 py-px text-[11px] font-semibold text-ok">Suggested</span>}{x.text && <span className="block text-[12.5px] text-muted">{x.text}</span>}</span>
                </label>
              ))}
            </fieldset>
            {choice.note && <p className="text-[13px] text-muted">{choice.note}</p>}
          </>
        ) : (
          <>
            {one.small && <p className="text-muted">{one.small}</p>}
            <Facts facts={one.facts} />
            {one.parts.map((p) => (
              <section key={p.title} className="rounded-control border border-line px-3.5 py-3">
                <h3 className="mb-1 text-[13px] font-semibold text-muted">{p.title}</h3>
                {p.lines.length > 1 ? <ul className="list-disc ps-[18px]">{p.lines.map((l) => <li key={l}>{l}</li>)}</ul> : p.lines[0]}
              </section>
            ))}
            {one.more && <p className="empty:hidden"><GoButton look="link" go={one.more} name={one.title} plugins={plugins} /></p>}
            {one.help && <p className="text-[13px] text-muted">{one.help}</p>}
          </>
        )}
      </div>
    </Sheet>
  );
}
