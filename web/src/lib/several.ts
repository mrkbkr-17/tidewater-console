import { dollars } from "@/lib/format";
import { obj, objsIn, textsIn, wordIn } from "@/lib/shape";
import { busyWords } from "@/lib/busy";
import type { PageRow } from "@/lib/plugins";

// Several rows of a list with one plan (contract section 4, "Several at once"): what a tool's plan and its answer
// say about each thing, read as far as they are sound. The block is components/blocks/several.tsx.

/** One thing that can be done with the rows picked. */
export interface SeveralAction { key: string; label: string; doing?: string; did?: string; plan: Record<string, unknown> }
/** As sent: with a `form` in place of the plan, the ticks go to that form first (lib/several-form.ts). */
export type SentAction = Omit<SeveralAction, "plan"> & { plan?: SeveralAction["plan"]; form?: string };
/** On a list page. `by`: the facet a plan can hold only one value of; `most`: how many rows can be picked for one plan. */
export interface Several { by?: string; most?: number; actions: SentAction[] }
/** On a row: the name the tool is sent and the id its answers use, or why it can't be picked. */
export interface RowPick { name?: string; id?: string; not?: string; /** It has already what the form sets. */ has?: boolean }

/** One thing a plan is about. */
export interface Thing { id: string; name: string; where?: string; state?: string; to?: string; month?: number | null }
/** One thing left out, and why. */
export interface Left { id: string; name: string; why: string }
/** A plan for several rows of a list. */
export interface SeveralPlan {
  plan: Record<string, unknown>; things: Thing[]; left: Left[]; kind?: string;
  /** What it saves or costs together, in the tool's words, and its other notes. */
  sum?: string; notes: string[]; technical: string[];
}
/** How it went for one of them. */
export interface Went { id: string; name: string; ok: boolean; state?: string; why?: string }

const words = (v: unknown): string[] => textsIn(Array.isArray(v) ? v : [v], { trim: true });
const amount = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** "Together this saves about $43.90 a month if they stay stopped.", for a plan whose tool wrote no such line. */
export function together(things: Thing[], kind?: string): string | undefined {
  const known = things.map((t) => t.month).filter((v): v is number => typeof v === "number");
  if (!kind || !known.length) return undefined;
  const to = things[0]?.to, without = things.length - known.length;
  return `Together this ${kind} about ${dollars(known.reduce((a, b) => a + b, 0))} a month${to ? ` if they stay ${to}` : ""}.${without ? ` ${without} with no known price ${without === 1 ? "is" : "are"} not in it.` : ""}`;
}

/** A plan out of the tool's answer, with what the card says once and not twice. */
export function readPlan(answer: unknown): SeveralPlan {
  const a = obj(answer), money = obj(a.money);
  const things = objsIn(a.servers).filter((s) => wordIn(s.id)).map((s): Thing => ({ id: wordIn(s.id)!, name: wordIn(s.name) || wordIn(s.id)!,
    where: wordIn(s.region), state: wordIn(s.state), to: wordIn(s.to), month: amount(s.per_month) }));
  const left = objsIn(a.left_out).map((s): Left => ({ id: wordIn(s.id) || "", name: wordIn(s.name) || wordIn(s.id) || "", why: wordIn(s.why) || "" })).filter((l) => l.name);
  // The card lists what is left out itself, so a tool's lines about it, last of its notes, are not said twice.
  const all = words(a.notes), cut = left.length ? all.findIndex((n) => /^Left out, /.test(n)) : -1;
  const notes = cut < 0 ? all : all.slice(0, cut), kind = wordIn(money.kind);
  const sum = notes.find((n) => n.startsWith("Together ")) ?? together(things, kind);
  return { plan: obj(a.plan), things, left, kind, sum, notes: notes.filter((n) => n !== sum), technical: words(a.technical ?? a.details) };
}

/** The plan that puts back what changed: the tool's own, shown with what the console knows of its things. */
export function undoOf(before: SeveralPlan, went: Went[], undo: unknown): SeveralPlan | null {
  const plan = obj(undo), back = new Set(went.filter((w) => w.ok).map((w) => w.id));
  if (!Object.keys(plan).length || !back.size) return null;
  const things = before.things.filter((t) => back.has(t.id)).map((t) => ({ ...t, state: t.to, to: t.state }));
  const kind = before.kind === "saves" ? "costs" : before.kind === "costs" ? "saves" : undefined;
  return { plan, things, left: [], kind, sum: together(things, kind), notes: words(plan.notes), technical: [] };
}

const NOT_REACHED = /connect|timeout|timed.?out|endpoint|credential|token/i;
const AS_IT_IS = "It was left as it is.";

/** How it went for each, from the tool's answer to the apply. */
export function howItWent(things: Thing[], answer: unknown): Went[] {
  const a = obj(answer), result = obj(a.result), found = obj(result.found), calls = objsIn(result.calls);
  return things.map(({ id, name, to }): Went => {
    const state = wordIn(found[id]);
    if (a.status === "done" || (state && state === to)) return { id, name, ok: true, state: state ?? to };
    if (state) return { id, name, ok: false, state, why: `It is ${state}${to ? `, not ${to}` : ""}. Look again shortly.` };
    const call = calls.find((c) => c.instance === id);
    const error = call && call.ok !== true ? wordIn(call.error) : undefined;
    if (call?.ok === true) return { id, name, ok: false, why: "It was sent, but could not be read back. Look at it in the list." };
    return { id, name, ok: false, why: error ? `${NOT_REACHED.test(error) ? "AWS was not reached" : "AWS refused it"} (${error}). ${AS_IT_IS}` : AS_IT_IS };
  });
}

const stateOf = (r?: PageRow) => String(r?.facets?.state ?? r?.status ?? "").trim().toLowerCase();

/** How far a change is, from the list's own rows: whether any of its things is still on its way, and how each stands. */
export function fromRows(things: Thing[], rows: PageRow[]): { moving: boolean; went: Went[] } {
  const by = new Map(rows.map((r) => [r.pick?.id, r]));
  return {
    moving: things.some((t) => !!busyWords(by.get(t.id))),
    went: things.map(({ id, name, to }) => {
      const r = by.get(id), state = stateOf(r);
      const ok = !!to && !busyWords(r) && state.startsWith(to.toLowerCase());
      return { id, name, ok, state: ok ? to : state, why: ok ? undefined : state ? `It is ${state}. Look at it in the list.` : "It is not in the list any more." };
    }),
  };
}
