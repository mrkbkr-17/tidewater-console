import { formApi } from "@/lib/plugins";
import { isObj, wordIn, type Obj } from "@/lib/shape";

// Ways on from a plan (contract section 4, "Back and ways on from a plan"): the buttons a tool sends with a plan, or with the
// reason why it makes none. Read as far as they are sound: a button that leads nowhere the console can follow is left out.

/** Back to a form, with the answers the plan was made from. */
export interface Back { label: string; form: string; fields: Obj }
/** One button beside a plan: another way to what the person wants. */
export interface Way {
  key: string; label: string; title?: string; line?: string;
  /** Exactly one of these: the same request with another answer; a form of its own, and what is asked for once that is done;
   *  back to the form; why it cannot be pressed now. */
  plan?: Obj; form?: string; then?: Obj; back?: Back; notNow?: string;
}

const WAYS_MAX = 6;
const obj = (v: unknown): Obj | undefined => (isObj(v) ? v : undefined);
/** An address of one of the tool's own forms. */
const formOf = (plugin: string, v: unknown) => (typeof v === "string" && formApi(plugin, v) ? v : undefined);

/** The way back to the form, or undefined when it is not one of the tool's own forms. */
export function backOf(plugin: string, v: unknown): Back | undefined {
  const b = obj(v), form = formOf(plugin, b?.form), fields = obj(b?.fields);
  return b && form && fields ? { label: wordIn(b.label) || "Back", form, fields } : undefined;
}

/** The other ways on that are sound, at most six. */
export function waysOf(plugin: string, v: unknown): Way[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, WAYS_MAX).flatMap((raw, n): Way[] => {
    const w = obj(raw), label = wordIn(w?.label);
    if (!w || !label) return [];
    const said = { key: wordIn(w.key) || String(n), label, title: wordIn(w.title), line: wordIn(w.line) };
    const notNow = wordIn(w.not_now), plan = obj(w.plan), form = formOf(plugin, w.form), then = obj(w.then), back = backOf(plugin, w.back);
    if (notNow) return [{ ...said, notNow }];
    if (plan) return [{ ...said, plan }];
    if (form && then) return [{ ...said, form, then }];
    return back ? [{ ...said, back }] : [];
  });
}
