import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { PairRow, TagPart } from "@/components/blocks/form-kit";
import type { FieldDef } from "@/lib/plugins";
import { anyValue, BUILT_IN, isOwn, namesOf, rowTrouble, ruleOf, sameName, useTagList, useUsedValues, valuePicks, valueTrouble, type TagKit, type TagList } from "@/lib/tags";

// The tag part of every form (contract section 4, "Tags from the one list"): a `pairs` field with `source: "tags"` is filled from
// Settings > Tags here, so no tool sends names, values or help, and it is the same on every form.

const isTags = (f: unknown) => !!f && typeof f === "object" && (f as FieldDef).source === "tags" && (f as FieldDef).pairs === true && (f as FieldDef).kind === "list";
/** Whether a form has a tags field that is filled from Settings > Tags. */
export const asksTags = (fields: unknown) => Array.isArray(fields) && fields.some(isTags);

/** The list for a form: undefined while it is read, null where there is none to use (the form is drawn as its tool sent it). */
export function useTagKit(): TagKit | null | undefined {
  const list = useTagList(), used = useUsedValues();
  if (list.data) return list.data.listed ? { ...list.data, used: used.data?.values || {} } : null;
  return list.isError ? null : undefined;
}

/** What the form asks for in other places: the three of every form, and what the tool says it fills in itself. */
export const apartOf = (f: FieldDef) => [...BUILT_IN, ...(f.skip || [])];
const text = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/** A tags field as the console draws it. New: the required tags as locked rows, asked on top, then Other tags. With `was`: the tags the
 *  thing has now, and nothing is required of it. */
export function fromList(f: FieldDef, list: TagList): FieldDef {
  if (!isTags(f)) return f;
  const apart = apartOf(f), sent = (f.rows || []).filter((r) => typeof r === "object" && !r.from && !apart.includes(r.key));
  const base = { ...f, tags: true, required: false, help: undefined, hint: undefined, missing: undefined, default: undefined, quick_keys: undefined, add_label: "Add a tag", more: false };
  if (f.was) return { ...base, label: "Tags", ask_first: undefined, rows: Object.entries(f.was).filter(([k]) => !apart.includes(k) && !isOwn(k)).map(([key, value]) => ({ key, value })) };
  const asked = list.rules.filter((r) => r.rule === "required" && !apart.includes(r.key));
  const given = (key: string) => text(sent.find((r) => r.key === key)?.value);
  return { ...base, label: "Other tags", ask_first: true,
    hint_first: asked.length === 1 ? "Your settings ask for this tag in every tool." : "Your settings ask for these tags in every tool.",
    rows: [...asked.map((r) => ({ key: r.key, value: given(r.key), locked: true })),
      ...sent.filter((r) => !r.locked && text(r.value) && !asked.some((a) => a.key === r.key)).map((r) => ({ key: r.key, value: text(r.value) }))] };
}

const toSettings = (q: Record<string, string>) => `/settings/tags?${new URLSearchParams(q)}`;
const LINK = "font-medium text-accent hover:underline";
const ASK = "Not on the list. Add it in Settings, Tags.";
/** Said in an open list of values when nothing in it matches. */
export const noValue = (kit: TagKit, key: string, words: string): ReactNode => (ruleOf(kit, key)
  ? <>Not a value for {key}. <Link className={LINK} to={toSettings({ edit: key, value: words })}>Add it in Settings, Tags</Link></> : ASK);

/** The first thing wrong with the rows. */
export function tagsTrouble(kit: TagKit, f: FieldDef, rows: PairRow[]): string | undefined {
  for (const r of rows) {
    if (r.locked) continue;
    const say = rowTrouble(kit, rows, r, f.was, apartOf(f));
    if (say) return say;
  }
  return undefined;
}

/** What the rows need to draw themselves. `all`: every row of the field, also those asked on top. `seen`: what is wrong is said. */
export function tagPart(kit: TagKit, f: FieldDef, all: PairRow[], seen: boolean): TagPart {
  const was = f.was, apart = apartOf(f), taken = new Set(all.map((r) => r.key.trim()));
  const left = kit.rules.filter((r) => !apart.includes(r.key) && !taken.has(r.key));
  const had = (k: string) => !!was && Object.hasOwn(was, k);
  const lacks = was ? kit.rules.filter((r) => r.rule === "required" && !apart.includes(r.key) && !all.some((x) => x.key === r.key && x.value.trim())).map((r) => r.key) : [];
  const it = lacks.length === 1 ? "it" : "them", full = !kit.other_tags && !left.length;
  return {
    fixed: was ? BUILT_IN.filter((k) => was[k]).map((key) => ({ key, value: was[key] })) : [],
    full, keeps: (key, value) => (ruleOf(kit, key) && valueTrouble(kit, key, value) ? "" : value),
    row: (r) => {
      const rule = ruleOf(kit, r.key), kept = had(r.key), now = kept ? was![r.key] : undefined;
      return { kept, anyKey: kit.other_tags, anyValue: anyValue(rule), trouble: seen ? rowTrouble(kit, all, r, was, apart) || undefined : undefined,
        keys: [...(rule ? [rule] : []), ...left].map((x) => ({ value: x.key, label: x.help ? `${x.key} · ${x.help}` : x.key })),
        picks: r.key ? valuePicks(kit, r.key, now) : [],
        note: kept && !rule ? "Not on your list. It stays until you remove it."
          : kept && now && r.value === now && !anyValue(rule) && !rule!.values.includes(now) ? `${now} is no longer on the list. It stays until you pick another.`
            : rule?.help ? `${rule.help}.` : undefined };
    },
    noKey: (words) => {
      const same = sameName(words, namesOf(kit));
      return same ? `Use ${same}, so it's spelled the same everywhere.` : <>Not on the list. <Link className={LINK} to={toSettings({ add: words })}>Add “{words}” in Settings, Tags</Link></>;
    },
    noValue: (key, words) => noValue(kit, key, words),
    offer: lacks.length ? `Your settings now ask for ${lacks.join(" and ")}. This one doesn't have ${it} yet. You can add ${it} here.` : undefined,
    foot: <>{full && "Every tag on the list is used. "}{was ? "Owner, Project and Environment are changed with the other settings." : "Owner, Project and Environment are saved as tags too."}{" "}
      <Link className={LINK} to="/settings/tags">Manage tags in Settings</Link></>,
  };
}
