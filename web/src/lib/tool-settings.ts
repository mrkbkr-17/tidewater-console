import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { isObj, objsIn, textIn, type Obj } from "@/lib/shape";
import { ApiError, getJson } from "@/lib/api";
import { settingsApi } from "@/lib/plugins";

// The parts of its settings a tool answers itself (docs/console-plugins.md section 5): its settings page. What a
// tool sends is read part by part here: a part of another shape is left out, so the rest still draws.

/** A box with a button: something is wrong, or there is nothing to show. */
export interface Box { title: string; line: string; button: string; }
/** One switch, with the plan its button sends. */
export interface SwitchRow { key: string; label: string; line: string; why: string; button: string; plan: Obj; /** Grey for now. */ off: boolean }
/** The settings page a tool answers itself. */
export interface ToolSettings {
  state: "on" | "paused" | "left" | "off" | "another-way"; wrong: Box | null;
  level: { title: string; text: string; why: string } | null; /** What to know about the AWS account it works in. */ account: string;
  switches: SwitchRow[];
}

/** The tool's words, trimmed and cut at 600 letters where the part names no other length. */
const words = (v: unknown, max = 600) => textIn(v, { trim: true, max });
const box = (v: unknown): Box | null => (isObj(v) && words(v.title) ? { title: words(v.title), line: words(v.line), button: words(v.button, 60) } : null);
const STATES = ["on", "paused", "left", "off", "another-way"] as const;

/** That page out of the tool's answer; a state this console does not know counts as on, so nothing says the tool is off when it is not. */
export function cleanSettings(raw: unknown): ToolSettings {
  const r = isObj(raw) ? raw : {}, all = objsIn(r.settings, 500), one = (key: string) => all.find((s) => s.key === key);
  const level = one("level"), account = one("account_id"), said = words(level?.line);
  // "View. See servers and costs.": the level's name, then what it means.
  const cut = said.indexOf(". ");
  return {
    state: STATES.find((s) => s === r.state) ?? "on", wrong: box(r.wrong),
    level: said ? { title: words(level!.value) && cut > 0 ? said.slice(0, cut) : "", text: words(level!.value) && cut > 0 ? said.slice(cut + 2) : said, why: words(level!.why) } : null,
    account: [words(account?.line), words(account?.value) && words(account?.why)].filter(Boolean).join(" "),
    switches: all.flatMap((s) => {
      const b = s.button;
      return isObj(b) && isObj(b.plan) && words(b.label) && words(s.label) && words(s.key)
        ? [{ key: words(s.key), label: words(s.label), line: words(s.line), why: words(s.why), button: words(b.label, 60), plan: b.plan, off: !!words(b.not_now) }] : [];
    }),
  };
}

/** A sample's other states, by the address: ?example=empty or ?example=wrong. A real tool takes no notice of it. */
export const useExample = () => useSearchParams()[0].get("example") ?? "";
const address = (plugin: string, part: string, ask: Record<string, string>) => {
  const q = new URLSearchParams(Object.entries(ask).filter(([, v]) => v)).toString();
  return `${settingsApi(plugin)}/${part}${q ? `?${q}` : ""}`;
};

/** A tool from before its own settings page: it has no such address. */
export const olderTool = (e: unknown) => e instanceof ApiError && e.status === 404;

/** The key the settings page is kept under. */
export const pageKey = (plugin: string, example: string) => ["plugins", plugin, "tool-settings", example];
/** Reads the settings page; `again`: the tool looks anew first. */
export const readSettings = (plugin: string, example: string, again = false) =>
  getJson<unknown>(address(plugin, "page", { again: again ? "1" : "", example })).then(cleanSettings);
/** The settings page, in the state the address asks for. */
export const useToolSettings = (plugin: string, enabled: boolean) => {
  const example = useExample();
  return useQuery({ queryKey: pageKey(plugin, example), enabled, retry: false, queryFn: () => readSettings(plugin, example) });
};
