import type { ReactNode } from "react";
import { CountChip } from "@/components/blocks/list-search";
import { ButtonRow } from "@/components/ui/button-row";
import { ListPages } from "@/components/ui/list-pages";
import { SearchField } from "@/components/ui/search-field";
import { Sheet } from "@/components/ui/sheet";
import { rowsShown } from "@/lib/format";
import { fmt } from "@/lib/numbers";
import { useTypedSearch } from "@/lib/typed-search";
import { cn } from "@/lib/utils";
import { PLACES, whereOf, type Listed, type Message, type Place, type TellMe, type Typed } from "./words";

/** Said wherever something is typed in the sample. */
export const SAMPLE_NOTE = "This is the sample. Nothing is sent, and what you type here is not kept: use made-up words.";

/** Marks each place where something goes out of the computer. */
export const Leaves = () => <span className="whitespace-nowrap rounded-md bg-warn-soft px-1.5 py-0.5 text-[11.5px] font-semibold normal-case tracking-normal text-warn">Leaves this computer</span>;

const BOX = { crit: "border-crit/40 bg-crit-soft", warn: "border-warn/40 bg-warn-soft", ok: "border-ok/30 bg-ok-soft", plain: "border-line bg-panel" };
/** A message on the page, in the colour of its weight. */
export function Box({ tone, title, children, buttons }: { tone: keyof typeof BOX; title: string; children: ReactNode; buttons?: ReactNode }) {
  return (
    <div role={tone === "crit" ? "alert" : tone === "warn" ? "status" : undefined} className={cn("rounded-card border px-4 py-3", BOX[tone])}>
      <b className="font-semibold">{title}</b>
      <p className="[overflow-wrap:anywhere]">{children}</p>
      {buttons && <div className="mt-3 flex flex-wrap items-center gap-2">{buttons}</div>}
    </div>
  );
}

/** A short list under a title. */
export function Points({ title, lines }: { title: string; lines: ReactNode[] }) {
  return (
    <div className="rounded-tile border border-line px-3.5 py-2.5">
      <h3 className="mb-1 text-caption font-semibold text-muted">{title}</h3>
      {lines.length > 1 ? <ul className="list-disc ps-[18px]">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul> : <p>{lines[0]}</p>}
    </div>
  );
}

/** A message as it would be read, with the addresses above it. */
export function Shown({ message, place, to, from }: { message: Message; place: Place; to: string; from: string }) {
  return (
    <div className="overflow-hidden rounded-tile border border-line-2" data-testid="message">
      <div className="bg-panel-2 px-3.5 py-2 text-caption text-muted [overflow-wrap:anywhere] [&_b]:font-medium [&_b]:text-fg">
        {place === "email" ? <><div>From <b>{from}</b></div><div>To <b>{to}</b></div><div>Subject <b>{message.subject}</b></div></> : <div>To <b>one {PLACES[place].name} channel</b></div>}
      </div>
      <pre className="whitespace-pre-wrap px-3.5 py-3 font-mono text-[12.5px] leading-normal [overflow-wrap:anywhere]">{message.body}</pre>
    </div>
  );
}
/** The addresses above a message: as typed in the open card, else the ones that are set (the sample's are made up). */
export const addresses = (doc: TellMe, typed?: Typed) => { const at = whereOf(doc); return { to: typed?.to || at.to, from: typed?.from || at.from }; };

/** A question or a form in the one pop-up card. */
export function Card2({ title, close, footer, left, children }: { title: string; close: () => void; footer: ReactNode; left?: ReactNode; children: ReactNode }) {
  return (
    <Sheet open whole tall onOpenChange={(o) => { if (!o) close(); }} title={title}
      footer={<ButtonRow end>{left && <div className="me-auto">{left}</div>}{footer}</ButtonRow>}>
      <div className="flex flex-col gap-3">{children}</div>
    </Sheet>
  );
}

/** The search and the buttons with numbers over a list, and its pages under it. */
export function ListFrame<R>({ list, q, ask, label, chips, reading, children }: {
  list: Listed<R>; q: string; ask: (c: Record<string, string>) => void; label: string; chips: [string, string][]; reading: boolean; children: ReactNode;
}) {
  const [text, setText] = useTypedSearch(q, (words) => ask({ q: words }));
  return (
    <>
      <SearchField ground="soft" value={text} onChange={setText} placeholder={label} />
      <div className="my-3 flex flex-wrap gap-1.5" role="group" aria-label="Show">
        {chips.map(([key, name]) => <CountChip key={key} label={`${name} ${fmt(list.counts[key] ?? 0)}`} on={list.show === key} press={() => ask({ show: key === "all" ? "" : key })} />)}
      </div>
      {children}
      <ListPages says="status" size="text-[12px] leading-[1.4]" className="gap-2 border-t border-line pt-3"
        words={(list.total ? rowsShown(list.from, list.to, list.total) : "Nothing matches this search.") + (reading ? " · Reading…" : "")}
        previous={list.page > 1 ? () => ask({ page: list.page > 2 ? String(list.page - 1) : "" }) : undefined} next={list.to < list.total ? () => ask({ page: String(list.page + 1) }) : undefined} />
    </>
  );
}

/** One row of a list: beside each other on a computer, under each other on a phone with the button at the right. */
export const ROW = "grid items-center gap-x-3.5 gap-y-1 border-t border-line py-2.5 max-md:grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_96px] max-md:[&>*]:col-start-1 max-md:[&>:last-child]:col-start-2 max-md:[&>:last-child]:row-start-1 max-md:[&>:empty]:hidden [&>:last-child]:text-end";
/** The names over a list's three columns. Only for the eye: each row says them itself. */
export function RowHead({ names }: { names: [string, string, string] }) {
  return <div aria-hidden className={cn(ROW, "text-caption font-medium text-muted max-md:hidden")}>{names.map((n, i) => <span key={i}>{n}</span>)}<span /></div>;
}
