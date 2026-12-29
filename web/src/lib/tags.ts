import { useQuery } from "@tanstack/react-query";
import { getJson } from "@/lib/api";

// The one list of tags (Settings > Tags) as the forms and the page use it, and what is wrong with a tag: the same sentences as the
// toolkit's check_tags, which every tool asks again before it plans anything.

/** One tag of the list: whether it is a must, and what it may hold. */
export interface TagRule { key: string; rule: "required" | "suggested"; values: string[]; help: string; /** With values: people may type one that isn't there. */ new_values?: boolean }
/** GET /api/v1/tags. Not `listed`: there is no list (or it can't be read), so a form is drawn as its tool sent it. */
export interface TagList { listed: boolean; rules: TagRule[]; other_tags: boolean }
/** What the tag part of a form needs beside the field itself. */
export interface TagKit extends TagList { /** Values used before, by tag; the most used first. */ used: Record<string, string[]> }

const FIVE_MINUTES = 300_000;
/** The list of tags. */
export const useTagList = () => useQuery({ queryKey: ["tag-list"], queryFn: () => getJson<TagList>("/api/v1/tags"), staleTime: 10_000 });
/** Values used before, to be offered while somebody types. */
export const useUsedValues = () => useQuery({ queryKey: ["tag-values"], queryFn: () => getJson<{ values: Record<string, string[]> }>("/api/v1/tags/used"), staleTime: FIVE_MINUTES });

/** Every form asks for these three itself. */
export const BUILT_IN = ["Owner", "Project", "Environment"];
/** The list an admin starts with. */
export const SEED: TagRule[] = [
  { key: "Owner", rule: "required", values: [], help: "Who is responsible for it" },
  { key: "Project", rule: "required", values: [], help: "What it is for" },
  { key: "Environment", rule: "required", values: ["dev", "qa", "prod"], help: "Where it is used" },
];

const NAME = /^[\p{L}\p{N}_ .:/=+@-]+$/u;
/** Whether AWS takes these characters in a tag. */
export const goodWords = (v: string) => NAME.test(v);
/** A tag's name without capitals, spaces and signs, to find the same name spelled another way. */
export const plainName = (k: string) => k.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "") || k;
const OWN = new Set(["managedby", "datasensitivity", "createdby", "tidewaterbedrock"]);
/** A tag Tidewater adds by itself, in any spelling. */
export const isOwn = (k: string) => /^Tw[A-Z]/.test(k) || OWN.has(plainName(k));

/** The name on the list this one is another spelling of, if any. */
export function sameName(key: string, names: string[]): string | undefined {
  if (names.includes(key)) return undefined;
  const p = plainName(key);
  return names.find((n) => plainName(n) === p) ?? (p === "env" && names.includes("Environment") ? "Environment" : undefined);
}
/** As sameName, and a name that only starts the same: a guess, for "Looks like". */
export function looksLike(key: string, names: string[]): string | undefined {
  if (names.includes(key)) return undefined;
  const p = plainName(key);
  return sameName(key, names) ?? names.find((n) => {
    const q = plainName(n);
    return (p.length > 2 && q.startsWith(p)) || (q.length > 3 && p.startsWith(q) && p.length - q.length < 3);
  });
}

/** What the list says of this tag. */
export const ruleOf = (list: Pick<TagList, "rules">, key: string) => list.rules.find((r) => r.key === key);
/** People may type a value of their own. */
export const anyValue = (r?: TagRule) => !r || !r.values.length || !!r.new_values;
/** The names a tag may not be another spelling of: the list, and the three every form has. */
export const namesOf = (list: Pick<TagList, "rules">) => [...new Set([...list.rules.map((r) => r.key), ...BUILT_IN])];

const an = (w: string) => (/^[aeiou]/i.test(w) ? "an" : "a");
/** What is wrong with a value; `was`: the one it has in AWS now, which always stays allowed. */
export function valueTrouble(list: Pick<TagList, "rules">, key: string, value: string, was?: string): string {
  if (!value || value === was) return "";
  const rule = ruleOf(list, key);
  if (!goodWords(value)) return `Use letters, digits, spaces and + - = . _ : / @ for ${key}.`;
  if (value.length > 256) return `Use at most 256 characters for ${key}.`;
  return anyValue(rule) || rule!.values.includes(value) ? "" : `"${value}" is not a value for ${key}. Pick one from the list.`;
}
/** What is wrong with a required tag asked on top of a form. */
export function askTrouble(list: Pick<TagList, "rules">, key: string, value: string): string {
  return value.trim() ? valueTrouble(list, key, value.trim()) : `${ruleOf(list, key)?.values.length ? "Pick" : "Enter"} ${an(key)} ${key}.`;
}
/** One tag as it stands in a form. */
export interface TagRow { key: string; value: string }
/** What is wrong with one row of tags. `was`: every tag the thing has now (a change), `apart`: tags the form asks for elsewhere. */
export function rowTrouble(list: TagList, rows: TagRow[], row: TagRow, was: Record<string, string> = {}, apart: string[] = BUILT_IN): string {
  const key = row.key.trim(), value = row.value.trim(), had = Object.hasOwn(was, key);
  if (!key) return value ? `The value "${value}" needs a tag.` : "";
  if (rows.some((r) => r !== row && r.key.trim() === key)) return `${key} is there twice. Keep one.`;
  if (apart.includes(key)) return `${key} has its own place on this form. Pick another tag.`;
  const listed = !!ruleOf(list, key);
  if (!listed && !had) {
    if (isOwn(key)) return `Tidewater adds ${key} by itself. Pick another tag.`;
    const name = nameTrouble(key);
    if (name) return name;
    const other = sameName(key, namesOf(list));
    if (other) return `Use ${other}, so it's spelled the same everywhere.`;
    if (!list.other_tags) return `"${key}" is not on the list. Pick a tag from the list.`;
  }
  if (listed && !value && !(had && !was[key])) return `${ruleOf(list, key)!.values.length ? "Pick" : "Enter"} a value for ${key}, or remove it.`;
  return valueTrouble(list, key, value, had ? was[key] : undefined);
}
/** What is wrong with a tag's name; "" when nothing is. */
export function nameTrouble(key: string): string {
  if (/^aws:/i.test(key)) return "AWS keeps names that start with aws: for itself. Use another name.";
  if (!goodWords(key)) return "Use letters, digits, spaces and + - = . _ : / @ for the name.";
  return key.length > 128 ? "Use at most 128 characters for the name." : "";
}

/** One value to pick. */
export interface Choice { value: string; label: string }
/** The values to pick from: the list's, then those used before where people may type their own, then the one it has now. */
export function valuePicks(kit: TagKit, key: string, now?: string): Choice[] {
  const rule = ruleOf(kit, key), listed = rule?.values || [];
  const out: Choice[] = listed.map((v) => ({ value: v, label: v }));
  if (anyValue(rule)) for (const v of (Object.hasOwn(kit.used, key) ? kit.used[key] : [])) if (!listed.includes(v)) out.push({ value: v, label: `${v} · Used before` });
  if (now && !out.some((o) => o.value === now)) out.push({ value: now, label: `${now} · On it now, no longer on the list` });
  return out;
}
