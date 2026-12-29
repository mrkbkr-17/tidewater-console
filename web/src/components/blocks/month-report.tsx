import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { save } from "@/lib/save";
import { fold, wordsOf } from "@/components/blocks/list-search";
import { Spinner } from "@/components/blocks/plugin-kit";
import { because, CardWaiting } from "@/components/blocks/tool-read";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Sheet } from "@/components/ui/sheet";
import { WordSwitch } from "@/components/ui/word-switch";
import { joined, readParts } from "@/lib/list-file";
import { MONTH_PARTS_MAX } from "@/lib/limits";
import { changeWords, money, monthApi, nameOf, readMonth, type Month, type MonthRow, type MonthSplit } from "@/lib/month-report";
import { cn } from "@/lib/utils";
import { useToast } from "@/shell/toast";

// The month report: a card on the tab where a tool's money is, and one month in a pop-up card. The same
// for every tool; the server puts each tool's answer in one shape. A page whose tool has no report has no card.

const PAGE = 25;
const FIELD = "h-[34px] min-w-0 rounded-control border border-line bg-panel px-2.5 [@media(pointer:coarse)]:h-[44px]";

/** The button for a tool's report of one month, and the card it opens: months to pick from, print, and the file to download. `source` is the
 *  report's address at the tool. */
export function MonthReport({ plugin, name, source, again }: {
  plugin: string; name: string; source: string;
  /** Opens the tool's own card that brings figures, for who may press it. */ again?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const api = monthApi(plugin, source);
  if (!api) return null;
  return (
    <Card className="flex flex-wrap items-center gap-x-5 gap-y-3" data-testid="month-report">
      <div className="min-w-0 flex-[1_1_260px]">
        <h2 className="text-[15px] font-semibold">Month report</h2>
        <p className="text-muted">What a whole month cost, and what went up.</p>
      </div>
      <Button onClick={() => setOpen(true)}>Open the report</Button>
      {open && <Report plugin={plugin} name={name} source={source} api={api} close={() => setOpen(false)} again={again && (() => { setOpen(false); again(); })} />}
    </Card>
  );
}

function Report({ plugin, name, source, api, close, again }: { plugin: string; name: string; source: string; api: { report: string; file: string }; close: () => void; again?: () => void }) {
  const qc = useQueryClient();
  const [asked, setAsked] = useState<string | null>(null);
  const [split, setSplit] = useState("");
  const [months, setMonths] = useState<string[]>([]);
  const keyOf = (month: string | null) => ["plugins", plugin, "month", source, month];
  // A tool may pay AWS for a month: it is asked once, not at every look at the window.
  const q = useQuery({ queryKey: keyOf(asked), retry: false, staleTime: 600_000, refetchOnWindowFocus: false, refetchOnReconnect: false,
    queryFn: async ({ signal }) => {
      const got = await readMonth(api.report, asked, signal);
      if (!asked) qc.setQueryData(keyOf(got.month), got);
      return got;
    } });
  const m = q.error ? undefined : q.data;
  useEffect(() => { if (q.data) setMonths(q.data.months); }, [q.data]);
  const at = asked ?? m?.month ?? "", place = months.indexOf(at);
  const go = (month: string | undefined) => { if (month) setAsked(month); };
  return (
    <Sheet open onOpenChange={(o) => { if (!o) close(); }} title={`Month report: ${name}`} whole wide tall footer={(
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="min-w-0 flex-1 text-caption text-muted max-sm:flex-[1_1_100%]">{m && !m.none ? m.foot : ""}</span>
        <MonthFile key={at} plugin={plugin} url={api.file} month={m && !m.none ? m : undefined} />
      </div>
    )}>
      {months.length > 0 && (
        <div className="grid w-fit max-w-full grid-cols-[auto_minmax(0,190px)_auto] gap-2">
          <Button disabled={place < 0 || !months[place + 1]} onClick={() => go(months[place + 1])}>Previous</Button>
          <select aria-label="Month" className={FIELD} value={at} onChange={(e) => go(e.target.value)}>
            {months.map((x) => <option key={x} value={x}>{nameOf(x)}{m && !m.finished && m.month === x && m.against !== "month" ? ", so far" : ` ${x.slice(0, 4)}`}</option>)}
          </select>
          <Button disabled={place < 1} onClick={() => go(months[place - 1])}>Next</Button>
        </div>
      )}
      {q.error ? (
        <>
          <div role="alert" className="mt-3.5 rounded-tile bg-crit-soft px-4 py-3">
            <h3 className="font-semibold">The report could not be read</h3>
            <p className="[overflow-wrap:anywhere]">{because(q.error).trim() || `${name} did not answer.`} Nothing has changed.</p>
          </div>
          <Button className="mt-3.5" disabled={q.isFetching} onClick={() => void q.refetch()}>{q.isFetching && <Spinner />}Try again</Button>
        </>
      ) : !m ? <CardWaiting what="the report" className="mt-4" />
        : m.none ? (
          <div className="px-5 py-10 text-center">
            <h3 className="text-[15px] font-semibold">{m.none.title}</h3>
            {m.none.line && <p className="mx-auto mt-1.5 max-w-[52ch] text-muted">{m.none.line}</p>}
            {m.none.read && again ? <Button className="mt-3.5" onClick={again}>Read again</Button> : m.none.who && <p className="mt-2 text-caption text-muted">{m.none.who}</p>}
          </div>
        ) : <Body key={m.month} m={m} split={split} setSplit={setSplit} />}
    </Sheet>
  );
}

function Body({ m, split, setSplit }: { m: Month; split: string; setSplit: (key: string) => void }) {
  const now = m.splits.find((s) => s.key === split) || m.splits[0];
  return (
    <>
      <p className="page-title mt-4 text-[36px] leading-[1.15] sm:text-[42px]" data-testid="month-total">
        {m.at_least && <span className="text-[0.6em] text-muted">At least </span>}{m.amount === null ? "Not known" : money(m.amount, m.currency)}
      </p>
      <p>{changeWords(m)}</p>
      {m.line ? <p className="text-caption text-muted">{m.line}</p>
        : !m.finished && m.against !== "month" && <p className="text-caption text-muted">{nameOf(m.month)} is not over. Only the days counted so far are in it.</p>}
      {m.missing.length > 0 && (
        <div className="mt-3.5 rounded-tile bg-warn-soft px-4 py-3">
          <h3 className="font-semibold">A part is missing</h3>
          {m.missing.map((x) => <p key={x} className="[overflow-wrap:anywhere]">{x}</p>)}
        </div>
      )}
      {m.facts.length > 0 && <div className="mt-3.5 grid gap-1.5">{m.facts.map((x) => <p key={x} className="[overflow-wrap:anywhere]">{x}</p>)}</div>}
      {m.splits.length > 0 && (
        <div className="mb-1.5 mt-[18px]"><WordSwitch scroll look="soft" label="Split" items={m.splits} value={now.key} onChange={setSplit} /></div>
      )}
      {now && (now.chart === "days" ? <Days key={now.key} m={m} rows={now.rows} /> : <Rows key={now.key} m={m} split={now} />)}
      {m.not_known.length > 0 && (
        <div className="mt-3.5 rounded-tile bg-panel-2 px-4 py-3 text-[13.5px]">
          <h3 className="font-semibold">Not known</h3>
          <ul className="list-disc ps-[17px]">{m.not_known.map((x) => <li key={x}>{x}</li>)}</ul>
        </div>
      )}
    </>
  );
}

const Unknown = () => <span className="text-muted">not known</span>;

function Change({ v, currency }: { v: number | null; currency: string }) {
  if (v === null) return <Unknown />;
  if (Math.abs(v) < 0.005) return <span className="text-muted">no change</span>;
  return v > 0 ? <b className="font-semibold"><span aria-hidden>▲ </span><span className="sr-only">up </span>{money(v, currency)}</b>
    : <span className="text-muted"><span aria-hidden>▼ </span><span className="sr-only">down </span>{money(-v, currency)}</span>;
}

/** One split, 25 rows at a time, with a search when there are more. */
function Rows({ m, split }: { m: Month; split: MonthSplit }) {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const folded = useMemo(() => split.rows.map((r) => fold(r.name)), [split]);
  const found = useMemo(() => { const words = wordsOf(q); return words.length ? split.rows.filter((_, i) => words.every((w) => folded[i].includes(w))) : split.rows; }, [split, folded, q]);
  const pages = Math.max(1, Math.ceil(found.length / PAGE)), at = Math.min(page, pages - 1);
  const long = split.rows.length > PAGE, ranked = split.rows.some((r) => r.change !== null);
  const head = "py-[7px] text-[13px] font-medium text-muted", cell = "border-t border-line py-[9px] align-top", figure = "ps-3.5 text-end font-mono text-[13px] whitespace-nowrap max-sm:ps-2 max-sm:text-[12.5px]";
  const month = nameOf(m.month), before = nameOf(m.before_month);
  if (!split.rows.length) return <p className="py-2 text-muted">{split.words || "Nothing to show here for this month."}</p>;
  return (
    <>
      {split.words && <p className="text-caption text-muted">{split.words}</p>}
      <p className="text-caption text-muted">{ranked ? "Biggest increase first" : split.change_words || "Biggest first. The changes are not known."}</p>
      {long && <input type="search" className={cn(FIELD, "mt-2 w-full")} placeholder="Search" aria-label={`Search, ${split.label.toLowerCase()}`} value={q} onChange={(e) => { setQ(e.target.value); setPage(0); }} />}
      {found.length ? (
        <table className="w-full border-collapse">
          <thead><tr>
            <th scope="col" className={cn(head, "text-start")}>{split.head}</th>
            <th scope="col" className={cn(head, "ps-3.5 text-end")}>{month}{m.against === "likely" && ", likely"}</th>
            <th scope="col" className={cn(head, "ps-3.5 text-end max-sm:hidden")}>{before}{m.against === "same_days" && ", same days"}</th>
            <th scope="col" className={cn(head, "ps-3.5 text-end")}>Change</th>
          </tr></thead>
          <tbody>{found.slice(at * PAGE, (at + 1) * PAGE).map((r, i) => (
            <tr key={`${at} ${i} ${r.name}`}>
              <td className={cn(cell, "[overflow-wrap:anywhere]", r.none && "text-muted")}>{r.name}</td>
              <td className={cn(cell, figure)}>{r.amount === null ? <Unknown /> : <>{r.at_least && <span className="text-muted">at least </span>}{money(r.amount, m.currency)}</>}</td>
              <td className={cn(cell, figure, "max-sm:hidden")}>{r.before === null ? <Unknown /> : money(r.before, m.currency)}</td>
              <td className={cn(cell, figure)}><Change v={r.change} currency={m.currency} /></td>
            </tr>
          ))}</tbody>
        </table>
      ) : <p className="py-6 text-center text-muted">Nothing fits. Try other words.</p>}
      {/* Apart from ListPages (ui/list-pages.tsx): the two buttons have names of their own for a screen reader. */}
      {pages > 1 && (
        <div className="flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <span className="flex-1 text-caption text-muted" role="status">Page {at + 1} of {pages.toLocaleString("en-US")}, {found.length.toLocaleString("en-US")} rows</span>
          <Button aria-label="Previous page" disabled={!at} onClick={() => setPage(at - 1)}>Previous</Button>
          <Button aria-label="Next page" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</Button>
        </div>
      )}
      {split.more > 0 && <p className="border-t border-line pt-2 text-caption text-muted">{split.more.toLocaleString("en-US")} more, not in this list.</p>}
    </>
  );
}

const dayWords = (day: string) => (/^\d{4}-\d{2}-\d{2}$/.test(day) ? `${nameOf(day).slice(0, 3)} ${Number(day.slice(8))}` : day);
/** The cost of each day, as bars; a day that is not known has only a mark. */
function Days({ m, rows }: { m: Month; rows: MonthRow[] }) {
  if (!rows.length) return <p className="py-2 text-muted">No day is counted yet.</p>;
  const most = Math.max(...rows.map((r) => r.amount ?? 0)), said = (r: MonthRow) => `${dayWords(r.name)}: ${r.amount === null ? "not known" : (r.at_least ? "at least " : "") + money(r.amount, m.currency)}`;
  return (
    <>
      <div className="mt-3.5 flex h-[120px] items-end gap-[3px] border-b border-line-2" role="img" aria-label={`Cost of each day of ${nameOf(m.month)}. ${rows.map(said).join(", ")}`}>
        {rows.map((r) => (
          <span key={r.name} title={said(r)} className={cn("min-w-0 flex-1 rounded-t-[3px]", r.amount === null ? "border border-b-0 border-dashed border-line-2" : "bg-chart")}
            style={{ height: `${r.amount === null ? 12 : most > 0 ? Math.max(2, Math.round((100 * r.amount) / most)) : 2}%` }} />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-caption text-muted" aria-hidden><span>{dayWords(rows[0].name)}</span>{rows.length > 1 && <span>{dayWords(rows[rows.length - 1].name)}</span>}</div>
    </>
  );
}

/** Download as CSV: the whole month, however many parts the tool sends it in. */
function MonthFile({ plugin, url, month }: { plugin: string; url: string; month?: Month }) {
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState("");
  const stop = useRef<AbortController | null>(null);
  const toast = useToast();
  useEffect(() => () => stop.current?.abort(), []);
  const load = async (m: Month) => {
    const left = new AbortController();
    stop.current = left;
    setBusy(true);
    setWrong("");
    try {
      const parts = await readParts({ url, asked: [["month", m.month]], signal: left.signal, most: MONTH_PARTS_MAX });
      if (!parts) return;
      const name = `${plugin.replace(/[^\w-]+/g, "-")}-${m.month}${m.finished ? "" : "-not-finished"}.csv`;
      save.csv(joined(parts), name);
      toast(`Downloaded ${name}.`, "ok");
    } catch (e) {
      if (!left.signal.aborted) setWrong(because(e).trim() || "The tool did not answer.");
    } finally {
      if (!left.signal.aborted) setBusy(false);
    }
  };
  return (
    <>
      <Button variant="primary" className="max-sm:flex-auto" disabled={!month || busy} aria-busy={busy || undefined} onClick={() => month && void load(month)}>
        {busy ? <Spinner /> : <Download aria-hidden />}Download as CSV
      </Button>
      {wrong && <p role="alert" className="w-full text-caption [overflow-wrap:anywhere]"><b className="font-semibold text-crit">The file could not be made.</b> {wrong}</p>}
    </>
  );
}
