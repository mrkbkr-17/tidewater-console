import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { TONE_DOT as DOT, TONE_TEXT } from "@/lib/plugins";
import { INK as METER_INK, MeterBar } from "@/components/blocks/meter-bar";
import { StepBar } from "@/components/blocks/step-flow";
import { RowActions, type Act, type Light } from "@/components/blocks/row-actions";
import { PickNot, Tick, type Ticks } from "@/components/blocks/several";
import { Table } from "@/components/blocks/tiles";
import { Button } from "@/components/ui/button";
import { Said, Whole } from "@/components/ui/said";
import { busyWords } from "@/lib/busy";
import { fmt } from "@/lib/numbers";
import type { Meter, PageColumn, PageDoc, PageRow, PageSum } from "@/lib/plugins";
import { onStored } from "@/lib/stored";
import { fitSort, readSort, sortKey, sortRows, writeSort, type SortState } from "@/lib/table-sort";
import { cn } from "@/lib/utils";

// A list with columns (contract section 4, "Row buttons and columns"): the console's own table, sorted by its
// headers over every row found, not only those drawn. Below 1024 px each row is a small card. Above it no word breaks inside, and
// the columns there is no room for stand under the name.

/** The columns drawn: the name first and, when a row has one, the state, also when the tool did not list them. */
export function columnsOf(doc: PageDoc): PageColumn[] {
  const sent = doc.columns || [];
  const has = (key: string) => sent.some((c) => c.key === key);
  const state = !has("status") && (doc.rows || []).some((r) => r.status) ? [{ key: "status", label: "State" }] : [];
  const title = sent.find((c) => c.key === "title") || { key: "title", label: "Name" };
  return [title, ...state, ...sent.filter((c) => c.key !== "title")];
}

/** What a row holds in a column: the words drawn and what it sorts by. */
export function cellOf(r: PageRow, key: string): { text: string; sort: string | number; label?: string; meter?: Meter; warn?: string; parts?: string[] } {
  if (key === "title") return { text: r.title, sort: r.title };
  if (key === "status") return { text: r.status, sort: busyWords(r) || r.status };
  const c = r.cells && Object.hasOwn(r.cells, key) ? r.cells[key] : undefined;
  if (c === undefined || c === null || c === "") return { text: "", sort: "" };
  if (typeof c === "object") return { text: c.text, sort: c.sort ?? c.text, label: c.label, meter: c.meter, warn: c.warn, parts: c.parts };
  return { text: typeof c === "number" ? fmt(c) : c, sort: c };
}

/** The sort picked on a list, kept in this browser under `id` as every table's is. With none picked, rows the tool sent in the order
 *  of their names are said to be: the header has its arrow. */
export function useListSort(id: string, columns: PageColumn[], rows: PageRow[]) {
  const head = columns.map((c) => c.label), headKey = head.join("\n");
  const [kept, setKept] = useState<SortState | null>(() => readSort(id));
  useEffect(() => onStored(sortKey(id), () => setKept(readSort(id))), [id]);
  const picked = useMemo(() => fitSort(kept, head), [kept, headKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const sent = useMemo((): SortState | null => {
    const col = columns.findIndex((c) => c.key === "title");
    if (col < 0 || rows.length < 2) return null;
    const byName: SortState = { col, label: columns[col].label, dir: "asc" };
    return sortList(rows, columns, byName).every((r, i) => r === rows[i]) ? byName : null;
  }, [columns, rows]);
  const sort = picked || sent;
  return { sort, setSort: (s: SortState | null) => { setKept(s); writeSort(id, s); } };
}

/** The rows in the order of a sort, by what each cell sorts by; as they came when nothing is sorted. */
export const sortList = (rows: PageRow[], columns: PageColumn[], sort: SortState | null): PageRow[] =>
  (sort ? sortRows(rows, (r, col) => cellOf(r, columns[col].key).sort, sort.col, sort.dir) : rows);

/** A state in a column: a dot and its word; while it is on its way the dot moves. */
export function State({ r }: { r: Pick<PageRow, "status" | "tone" | "busy"> }) {
  const busy = busyWords(r);
  if (!busy && !r.status) return <>–</>;
  return (
    <span className="inline-flex items-center gap-1.5" role={busy ? "status" : undefined}>
      <span className={cn("size-2 shrink-0 rounded-full", busy ? "state-moving bg-warn" : DOT[r.tone] || "bg-muted")} data-moving={busy ? "" : undefined} aria-hidden />
      {busy || r.status}
    </span>
  );
}

/** An amount with its bar before it: how much of the largest one it is. */
function Metered({ r, meter }: { r: PageRow; meter: NonNullable<PageRow["meter"]> }) {
  const part = meter.of > 0 ? Math.min(1, Math.max(0, meter.value / meter.of)) : 0;
  return (
    <span className="inline-flex items-center justify-end gap-3">
      <span className="block h-[7px] w-16 shrink-0 overflow-hidden rounded-full bg-panel-2 sm:w-40 xl:w-64" data-testid="row-meter" aria-hidden>
        <span className={cn("block h-full rounded-full", METER_INK[meter.tone || "ok"])} style={{ width: `${(part * 100).toFixed(1)}%` }} />
      </span>
      <span className="min-w-[64px] text-end font-mono text-[13px] tabular-nums">{r.status}</span>
    </span>
  );
}

/** A text this short stays on one line in its column; a longer one wraps between its words. */
const SHORT = 32;
/** One longer than this is a sentence or two: it gets a wider column, and on a phone the whole width under its label. */
const LONG = 60;

/** The columns in the order they leave for the line under the name: from the last to the first, those set to the right (amounts)
 *  after the others, the sorted one at the very end. The name and the state always stay. */
export function leaving(columns: PageColumn[], sorted?: string): string[] {
  const can = columns.filter((c) => c.key !== "title" && c.key !== "status").reverse();
  const order = [...can.filter((c) => !c.end), ...can.filter((c) => c.end)].map((c) => c.key);
  return sorted && order.includes(sorted) ? [...order.filter((k) => k !== sorted), sorted] : order;
}

/** How many columns have left, so that the table fits its box: measured before it is painted, and again from none when the box, the
 *  rows or the columns are others. */
function useFit(content: string, most: number) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [, again] = useState(0);
  const key = `${width}\n${content}`;
  const [fit, setFit] = useState({ key, gone: 0 });
  const gone = fit.key === key ? Math.min(fit.gone, most) : 0;
  useLayoutEffect(() => {
    const scroll = box.current?.firstElementChild, table = scroll?.firstElementChild;
    if (!scroll || !table || gone >= most || getComputedStyle(table).display !== "table") return;
    if (scroll.scrollWidth > scroll.clientWidth) setFit({ key, gone: gone + 1 });
  });
  useEffect(() => {
    const scroll = box.current?.firstElementChild, table = scroll?.firstElementChild;
    if (!scroll || !table || typeof ResizeObserver === "undefined") return;
    // The table itself is watched too: its letters may load late, and a row that asks has other buttons.
    const seen = new ResizeObserver(() => { setWidth(scroll.clientWidth); again((n) => n + 1); });
    seen.observe(scroll); seen.observe(table);
    return () => seen.disconnect();
  }, []);
  return { box, gone };
}

/** The room a name asks for: its longest part that cannot wrap, up to 240 px. */
const nameRoom = (title: string) => `min(${Math.max(...title.split(/[\s-]+/).map((w) => w.length)) + 1}ch, 240px)`;

/** A list's rows as a table with the tool's columns, or as small cards on a narrow screen. `rows` are sorted already: the headers only pick
 *  the sort. `still`: no sorting, as the rows are one page of many. */
export function ListTable({ doc, columns, rows, sort, setSort, open, act, light, ticks, still }: {
  doc: PageDoc; columns: PageColumn[]; rows: PageRow[]; sort: SortState | null; setSort: (s: SortState | null) => void;
  open: (r: PageRow) => void; act: Act; light: Light; ticks?: Ticks;
  /** The rows are one page of many, so the headers do not sort. */
  still?: boolean;
}) {
  const buttons = (doc.rows || []).some((r) => r.actions?.length || r.action || (r.open && r.open_label));
  const order = leaving(columns, sort ? columns[sort.col]?.key : undefined);
  const content = useMemo(() => JSON.stringify([order, rows.map((r) => [r.key, r.busy, r.actions?.length, r.open_label, r.status_line, !!r.meter, ...columns.map((c) => { const x = cellOf(r, c.key); return [x.text, x.warn]; })])]),
    [order.join("\n"), rows, columns]); // eslint-disable-line react-hooks/exhaustive-deps
  const { box, gone } = useFit(content, order.length);
  const under = new Set(order.slice(0, gone));
  const drawn = columns.filter((c) => !under.has(c.key)), below = columns.filter((c) => under.has(c.key));
  // The headers count the columns drawn, the kept sort all of them.
  const at = sort ? drawn.indexOf(columns[sort.col]) : -1;
  const sorting = { sort: sort && at >= 0 ? { ...sort, col: at } : null, setSort: (s: SortState | null) => setSort(s && { ...s, col: columns.indexOf(drawn[s.col]) }) };
  const end = drawn.map((c) => (c.end ? "text-end" : "text-start"));
  return (
    <div ref={box} className="list-table">
    <Table label={doc.title} fold still={still} sorting={sorting} head={[...drawn.map((c) => c.label), ...(buttons ? [""] : [])]} cols={end}>
      {rows.map((r) => (
        <tr key={r.key} className={ticks?.on.has(r.key) ? "bg-accent-soft" : undefined}>
          {drawn.map((c, i) => {
            if (c.key === "title") return (
              <td key={c.key} className="lg:w-full lg:min-w-[150px]">
                <div className={cn(ticks && "flex items-start gap-3")}>
                {ticks && <Tick r={r} ticks={ticks} className="mt-0.5" />}
                <div className="min-w-0 lg:min-w-[var(--name-room)]" style={{ "--name-room": nameRoom(r.title) } as CSSProperties}>
                  {r.open ? <button type="button" onClick={() => open(r)} className="touch-44 text-start font-semibold [overflow-wrap:anywhere] hover:text-accent hover:underline">{r.title}</button>
                    : <span className="font-semibold [overflow-wrap:anywhere]">{r.title}</span>}
                  {r.flag && <div className={cn("text-caption", TONE_TEXT[r.flag.tone] || "text-muted")}>{r.flag.label}</div>}
                  {r.line && <div className="text-caption text-muted"><bdi><Said text={r.line} /></bdi></div>}
                  <PickNot r={r} ticks={ticks} />
                  {below.length > 0 && <Below r={r} columns={below} />}
                  {r.details && <div className="font-mono text-[11.5px] text-muted [overflow-wrap:anywhere]"><Whole text={r.details} /></div>}
                </div>
                </div>
              </td>
            );
            if (c.key === "status") return (
              <td key={c.key} className={cn("fold-side whitespace-nowrap", r.meter && r.status_line && !busyWords(r) && "fold-line", end[i])}>
                {r.meter && !busyWords(r) ? <Metered r={r} meter={r.meter} /> : <State r={r} />}
                {r.status_line && <div className="text-caption text-muted"><Said text={r.status_line} /></div>}
              </td>
            );
            const { text, label, meter, warn, parts } = cellOf(r, c.key), long = !!warn || text.length > LONG;
            return <td key={c.key} data-label={label || c.label} className={cn(end[i], "lg:[overflow-wrap:normal]", long ? "fold-long lg:min-w-[300px]" : text.length <= SHORT ? "lg:whitespace-nowrap" : "lg:min-w-[200px]", c.mono && "font-mono text-[12px]")}>{text && parts ? <span className="inline-block max-w-full"><StepBar parts={parts} /><Whole text={text} /></span> : text && meter ? <span className="inline-block max-w-full"><Whole text={text} /><MeterBar m={meter} /></span> : text ? <span><Whole text={text} /></span> : "–"}{warn && <span className="mt-0.5 block text-[13px] text-crit" data-testid="cell-warn"><Whole text={warn} /></span>}</td>;
          })}
          {buttons && (
            <td className="fold-acts">
              {r.actions?.length || r.action ? <RowActions r={r.actions?.length ? r : { ...r, actions: [r.action!] }} act={act} light={light} className="max-lg:w-full" />
                : r.open && r.open_label && (
                  <div className="flex justify-end max-lg:w-full"><Button size="sm" className="max-lg:flex-1" aria-label={`${r.open_label}: ${r.title}`} onClick={() => open(r)}>{r.open_label}</Button></div>
                )}
            </td>
          )}
        </tr>
      ))}
    </Table>
    </div>
  );
}

/** The columns with no room of their own, each with its name in front; an empty one is left out. */
function Below({ r, columns }: { r: PageRow; columns: PageColumn[] }) {
  const has = columns.map((c) => ({ c, ...cellOf(r, c.key) })).filter((x) => x.text);
  if (!has.length) return null;
  return (
    <div className="flex flex-wrap gap-x-3 text-caption text-muted" data-testid="under-name">
      {has.map(({ c, text, label, meter, warn, parts }) => (
        <span key={c.key} className={cn("min-w-0", text.length <= SHORT && "whitespace-nowrap")}>{label || c.label} <span className={cn("text-fg", c.mono && "font-mono text-[12px]")}>{text}</span>{warn && <span className="block text-crit">{warn}</span>}<MeterBar m={meter} className="mt-1" /><StepBar parts={parts} /></span>
      ))}
    </div>
  );
}

/** Under every list: how many of its rows are drawn and, when the tool asks for one, the sum. */
export function ListFoot({ shown, all, sum, rows }: { shown: number; all: number; sum?: PageSum; rows: PageRow[] }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-line px-[18px] py-3 text-caption text-muted" data-testid="list-foot">
      <p>Showing {fmt(shown)} of {fmt(all)}</p>
      {sum && <ListSum sum={sum} rows={rows} />}
    </div>
  );
}

/** The sum of a column over the rows found; rows with no number there are named, never counted as 0. */
function ListSum({ sum, rows }: { sum: PageSum; rows: PageRow[] }) {
  const found = rows.map((r) => cellOf(r, sum.column).sort).filter((v): v is number => typeof v === "number");
  if (!found.length) return null;
  const total = found.reduce((a, b) => a + b, 0), digits = Math.min(6, Math.max(0, Math.round(sum.digits ?? 0)));
  const said = sum.digits === undefined ? fmt(Number(total.toPrecision(12)))
    : total.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const without = rows.length - found.length;
  return (
    <p data-testid="list-sum">
      {sum.label || "Together"} <b className="font-medium text-fg">{sum.before}{said}{sum.after}</b>{without ? `, without ${without} with no number` : ""}.{sum.line ? ` ${sum.line}` : ""}
    </p>
  );
}
