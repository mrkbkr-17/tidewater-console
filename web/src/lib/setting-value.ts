import type { SettingField } from "@/lib/plugins";

/** A setting's value in plain words, as the table shows it. */
export function shown(f: SettingField, v: unknown): string {
  const label = (x: unknown) => f.choices?.find((c) => c.value === x)?.label ?? String(x);
  if (f.kind === "toggle") return v ? "On" : "Off";
  if (f.kind === "list") return Array.isArray(v) && v.length ? v.map(label).join(", ") : "None";
  if (v === "" || v === null || v === undefined) return "Not set";
  if (f.kind === "choice") return label(v);
  if (f.kind === "number") return f.unit ? `${v} ${f.unit}`.replace(/ %$/, "%") : String(v);
  return String(v);
}

const PRIVATE = /secret|pass(word|phrase|code)|token|credential|e-?mail/i;
/** The value for the search box, or nothing: never one that may be a secret, a password or the address of a person. */
export function sayable(f: SettingField, v: unknown): string | undefined {
  if (PRIVATE.test(f.label) || PRIVATE.test(f.key)) return undefined;
  const said = shown(f, v);
  return said.includes("@") ? undefined : said;
}
