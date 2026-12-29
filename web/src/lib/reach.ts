import type { FieldDef } from "@/lib/plugins";

// Who inside a network can reach a new thing (contract section 4, "Who can reach it"): the fields the console knows by their
// shape, whatever the tool. A form of another shape is drawn as every form.

/** How the fields about who can reach a thing are drawn. */
export interface ReachForm { /** Drawn as cards, one under the other. */ cards: Set<string>; /** Asked for only with "a group you already have". */ wall?: FieldDef }

/** That, for a form whose fields have this shape; null for any other, which is drawn as every form. */
export function reachForm(fields: FieldDef[]): ReachForm | null {
  const of = (key: string) => fields.find((f) => f.key === key && f.kind === "choice" && !!f.choices?.length);
  const plain = (f?: FieldDef) => !!f && !f.search && !f.allow_other && f.choices!.length <= 4;
  const reach = of("reach"), wall = of("wall"), address = of("address");
  const has = (v: string) => !!reach?.choices!.some((c) => c.value === v);
  if (!plain(reach) || !has("default") || has("group") !== !!wall) return null;
  return { cards: new Set(["reach", ...(plain(address) ? ["address"] : [])]), wall };
}

/** The fields that do not count with the answers as they are: not drawn, not checked and not sent. */
export const unasked = (form: ReachForm | null, values: Record<string, unknown>): Set<string> =>
  new Set(form?.wall && values.reach !== "group" ? [form.wall.key] : []);
