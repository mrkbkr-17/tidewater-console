import { AmberBox } from "@/components/ui/amber-box";
import { RoundFilter } from "@/components/ui/round-filter";
import type { Asked, CatalogRow, Filter, Late } from "@/lib/catalog";
import { called, readAt } from "@/lib/catalog";

// "Find data, with Glue": the parts of the list that Catalog words itself, tool by tool. An older Catalog
// sends none of them, and the list draws its own as before.

/** The buttons in the tool's order, each with its number. On a phone they stand in one line that moves sideways. */
export function Filters({ filters, asked, ask }: { filters: Filter[]; asked: Asked; ask: (change: Pick<Asked, "show" | "tool">) => void }) {
  return (
    <span role="group" aria-label="Show" className="flex flex-wrap gap-2 max-sm:-my-1.5 max-sm:w-full max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:py-1.5">
      {filters.map((f) => (
        <RoundFilter key={`${f.show} ${f.tool}`} on={asked.show === f.show && asked.tool === f.tool} press={() => ask({ show: f.show, tool: f.tool })} count={f.count} className="shrink-0 whitespace-nowrap">{f.label}</RoundFilter>
      ))}
    </span>
  );
}

/** Amber, for each tool whose last look did not work: what is shown is of the look before. */
export function LateBoxes({ late, now }: { late: Late[]; now: string | null }) {
  return late.map((l) => {
    const at = readAt(l.read_at, now), name = called(l.tool, l.name);
    return (
      <AmberBox key={l.tool} title={at ? `${name} was last read at ${at}.` : `${name} could not be read.`} testId="catalog-late">{l.says}</AmberBox>
    );
  });
}

/** The tool's line on where a thing is, with the name at its end (a warehouse, a region, a Glue database) as names are drawn. */
export function Where({ of: { where, place, database } }: { of: Pick<CatalogRow, "place" | "database"> & { where: string } }) {
  const name = [place, database].find((n) => n && where.endsWith(` ${n}`));
  return name ? <>{where.slice(0, -name.length)}<bdi className="font-mono [overflow-wrap:anywhere]">{name}</bdi></> : <>{where}</>;
}
