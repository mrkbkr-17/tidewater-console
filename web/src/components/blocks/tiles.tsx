import { ChevronDown, ChevronUp, ChevronsUpDown, type LucideIcon } from "lucide-react";
import { Children, Fragment, isValidElement, useEffect, useMemo, useState, type ReactElement, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { IconChip } from "@/components/ui/icon-chip";
import { fitSort, readSort, sortKey, sortRows, writeSort, type SortState } from "@/lib/table-sort";
import { onStored } from "@/lib/stored";
import { cn } from "@/lib/utils";
import { Spark } from "./charts";

type ToneName = "accent" | "ok" | "warn" | "crit" | "info" | "muted";

/** KPI tile: label, icon chip, 30 px number with a small unit, one-line context, sparkline at the bottom. */
export function Kpi({ label, value, unit, context, icon, tone = "accent", series, href }: {
  label: string; value: ReactNode; unit?: string; context?: ReactNode; icon: LucideIcon; tone?: ToneName;
  series?: number[]; href?: string;
}) {
  const body = (
    <Card className="kpi-card flex h-full flex-col gap-1 p-4 pb-3 transition-transform motion-safe:hover:-translate-y-px sm:p-4">
      <div className="flex items-start justify-between gap-2">
        <span className="kpi-label text-[12.5px] font-medium text-muted">{label}</span>
        <span className="kpi-icon"><IconChip icon={icon} tone={tone} /></span>
      </div>
      <div className="kpi-num text-[30px] readout leading-none tabular-nums">
        {value}{unit && <span className="kpi-unit ms-1 text-[14px] font-medium text-muted">{unit}</span>}
      </div>
      {context && <div className="text-caption font-medium text-muted">{context}</div>}
      {series && series.length > 1 && <div className="mt-auto pt-1"><Spark data={series} tone={tone === "muted" ? "accent" : tone} /></div>}
    </Card>
  );
  return href ? <Link to={href} className="block rounded-card">{body}</Link> : body;
}

/** A card with a title row (and optional right side) and rows that run edge to edge. */
export function ListCard({ title, mark, sub, right, children, className = "", id, setting }: {
  title: string; /** Beside the title: a count. */ mark?: ReactNode; sub?: ReactNode; right?: ReactNode; children: ReactNode; className?: string; id?: string;
  /** The setting it holds: the search opens the page at it. */ setting?: string;
}) {
  return (
    <section id={id} data-setting={setting} className={`overflow-hidden rounded-card border border-line bg-panel shadow-[var(--shadow)] ${className}`}>
      {/* With large text on a phone the buttons go under the title: beside it, the words had no room. */}
      <div className="flex flex-wrap items-start justify-between gap-3 px-[18px] pb-3 pt-4">
        <div className="min-w-0 flex-[1_1_8rem]">{mark ? <div className="flex items-center gap-2"><h2 className="card-label">{title}</h2>{mark}</div> : <h2 className="card-label">{title}</h2>}{sub && <p className="text-caption text-muted">{sub}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

/** What a cell shows as words, for sorting: strings and numbers as they are, parts joined with a space, a <time> by
 *  its dateTime, a Time by its `at`, and any element with `data-sort` (or `data-sort-value`) by that value. */
function nodeText(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === "boolean") return "";
  if (typeof node === "string") return node;
  if (typeof node === "number" || typeof node === "bigint") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).filter(Boolean).join(" ");
  if (!isValidElement(node)) return "";
  const p = node.props as Record<string, unknown>;
  if (p["data-sort-skip"] !== undefined) return "";
  const custom = p["data-sort"] ?? p["data-sort-value"];
  if (custom !== undefined && custom !== null) return String(custom);
  if (typeof p.dateTime === "string") return p.dateTime;
  if (typeof p.at === "string" || typeof p.at === "number") return String(p.at);
  return nodeText(p.children as ReactNode);
}

/** One row's value for a column: its cell's `data-sort` when given, else the words it draws. */
function cellValue(row: ReactElement, col: number): string {
  const cells = Children.toArray((row.props as { children?: ReactNode }).children);
  const cell = cells[col];
  if (cell === undefined || cell === null) return "";
  if (isValidElement(cell)) {
    const p = cell.props as Record<string, unknown>;
    const custom = p["data-sort"] ?? p["data-sort-value"];
    if (custom !== undefined && custom !== null) return String(custom);
  }
  return nodeText(cell as ReactNode);
}

/** A plain table: no header fill, sentence-case grey headers, 10 × 18 px cells, hairline rows. Every named column
 *  sorts when its header is pressed: once up, again down, again as the
 *  page sent it; an unnamed column (a row's button) is not sortable. Empty cells sort last both ways, numbers and
 *  dates by what they mean, ties keep the page's order (lib/table-sort.ts). `sortId` remembers the sort in this
 *  browser, so a reload keeps it. With `fold` each row is
 *  a small card below 1024 px (styles/index.css, .fold-table): the first cell its title, the last its button, the rest
 *  a line each with its `data-label`; the roles keep it a table to a screen reader. `cols` gives each header cell its own classes (a width, hidden on a phone), and
 *  `fixed` keeps those widths whatever the cells hold, so several tables on one page line up; `headRow` styles the
 *  header row (a grid on a phone, as the rows below it are). */
export function Table({ head, children, label, cols, fixed, headRow, fold, sortId, sorting, still }: {
  head: string[]; children: ReactNode; label?: string; cols?: string[]; fixed?: boolean; headRow?: string; fold?: boolean;
  /** Remember the sort across a reload in this browser only (localStorage); a stored sort that no longer fits is ignored. */
  sortId?: string;
  /** The page keeps the sort and sends its rows sorted (a list that draws only a part of them); the headers only pick it. */
  sorting?: { sort: SortState | null; setSort: (s: SortState | null) => void };
  /** No sorting: the rows are one page of many. */
  still?: boolean;
}) {
  const headKey = head.join("\u0000");
  const [own, setSort] = useState<SortState | null>(() => (sortId ? fitSort(readSort(sortId), head) : null));
  const sort = sorting ? sorting.sort : own, sent = !!sorting;
  useEffect(() => {
    setSort(sortId ? fitSort(readSort(sortId), head) : null);
  }, [sortId, headKey]); // eslint-disable-line react-hooks/exhaustive-deps
  // The sort picked in another tab of this browser shows here too.
  useEffect(() => (sortId ? onStored(sortKey(sortId), () => setSort(fitSort(readSort(sortId), head))) : undefined),
    [sortId, headKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = sort && sort.col < head.length && head[sort.col].trim() !== "" ? sort : null;
  const sortCol = active?.col, sortDir = active?.dir;
  const rows = useMemo(() => {
    const all = Children.toArray(children);
    if (sent || sortCol === undefined || sortDir === undefined) return all;
    return sortRows(all, (row, col) => (isValidElement(row) ? cellValue(row, col) : ""), sortCol, sortDir);
  }, [children, sent, sortCol, sortDir]);
  const toggle = (i: number) => {
    const next: SortState | null = !active || active.col !== i
      ? { col: i, label: head[i], dir: "asc" }
      : active.dir === "asc" ? { col: i, label: head[i], dir: "desc" } : null;
    if (sorting) { sorting.setSort(next); return; }
    setSort(next);
    if (sortId) writeSort(sortId, next);
  };
  return (
    <div className="overflow-x-auto">
      <table role="table" className={cn("w-full border-collapse text-start", fixed && "table-fixed", fold && "fold-table")} aria-label={label}>
        <thead>
          <tr className={headRow}>{head.map((h, i) => {
            const sorted = active?.col === i;
            return (
              <th key={`${i}:${h}`} scope="col" aria-sort={sorted ? (active!.dir === "asc" ? "ascending" : "descending") : undefined}
                className={cn("whitespace-nowrap px-[18px] py-2.5 text-caption font-medium text-muted", cols?.[i])}>
                {h.trim() && !still ? (
                  <>
                    <button type="button" onClick={() => toggle(i)}
                      className="sort-button inline-flex select-none items-center gap-1 rounded-[4px] font-medium text-muted hover:text-fg">
                      {h}
                      <span aria-hidden="true" className="inline-flex w-3 justify-center">
                        {sorted ? (active!.dir === "asc" ? <ChevronUp className="size-3.5 text-accent" aria-hidden /> : <ChevronDown className="size-3.5 text-accent" aria-hidden />)
                          : <ChevronsUpDown className="size-3.5 opacity-50" aria-hidden />}
                      </span>
                    </button>
                    <span className="sort-plain">{h}</span>
                  </>
                ) : h}
              </th>
            );
          })}</tr>
        </thead>
        <tbody className="[&>tr]:border-t [&>tr]:border-line [&>tr:hover]:bg-panel-2/60 [&_td]:px-[18px] [&_td]:py-2.5 [&_td]:align-middle">
          {rows.map((row, i) => (isValidElement(row) ? row : <Fragment key={`row-${i}`}>{row}</Fragment>))}
        </tbody>
      </table>
    </div>
  );
}

