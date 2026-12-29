import { listRows } from "@/components/blocks/list-search";
import type { PageDoc } from "@/lib/plugins";

/** The page without the rows that have a card of their own under it (contract section 4, "A list on a card of its own"). An address that opens one of
 *  those rows (`openKey`) still finds it here, so an older link keeps working. */
export function apart(doc: PageDoc, openKey: string | null): PageDoc {
  const cut = (doc.own_lists ?? []).flatMap((o) => (o.instead_of ? [o.instead_of] : []));
  if (doc.kind !== "list" || !cut.length) return doc;
  const rows = listRows(doc), goes = new Set(rows.filter((r) => cut.some((c) => r.facets?.[c.filter] === c.value)).map((r) => r.key));
  if (!goes.size || (openKey && goes.has(openKey))) return doc;
  const left = rows.filter((r) => !goes.has(r.key));
  const filters = doc.filters?.map((f) => ({ ...f, values: f.values?.filter((v) => !cut.some((c) => c.filter === f.key && c.value === v)) }))
    .filter((f, i) => !cut.some((c) => c.filter === f.key) || !doc.filters![i].values || f.values!.length > 1);
  return { ...doc, rows: left, filters, ...(left.length ? {} : { empty: "Nothing else to list here." }) };
}
