import { isObj, wordIn as word, type Obj } from "@/lib/shape";
import type { PageDoc, PageRow, PlanAnswer } from "@/lib/plugins";

// The rows ticked on a list go to a form first, and from there to one plan (contract section 4, "Several at once, with a form";
// first user Tidewater EC2). For any tool, known by its shape.

/** On a list page: the button for what is ticked, and the form it opens. */
export interface SeveralForm { key: string; label: string; form: string; most?: number; hint?: string }
/** What goes with an action opened for ticked rows. `body`: sent with its plan; `saved`: called once the change is made. */
export interface ForTicked { body?: Record<string, unknown>; saved: () => void }
/** `counted`: the form is told how many are ticked and the plan gets their keys; else the form itself gets the keys. */
export type FormButton = SeveralForm & { counted: boolean };

/** Both shapes a tool may send: `several_form`, and an action of `several` with a `form` in place of a `plan`. */
export function severalForms(doc: PageDoc): FormButton[] {
  if (doc.kind !== "list") return [];
  const own = (doc.several?.actions || []).flatMap((a) => (a.form ? [{ key: a.key, label: a.label, form: a.form, most: doc.several?.most, counted: false }] : []));
  return doc.several_form ? [...own, { ...doc.several_form, counted: true }] : own;
}

/** The form's address and what goes with its plan, for the rows ticked. */
export function forTicked(f: FormButton, rows: PageRow[]): { form: string; body?: Record<string, unknown> } {
  const add = f.form.includes("?") ? "&" : "?", keys = rows.map((r) => r.key);
  // The colon stays as it is: 200 long keys must fit into one address.
  if (!f.counted) return { form: `${f.form}${add}servers=${keys.map((k) => encodeURIComponent(k).replace(/%3A/g, ":")).join(",")}` };
  return { form: `${f.form}${add}servers=${rows.length}&with=${rows.filter((r) => r.pick?.has).length}`, body: { several: { keys } } };
}

/** The row's own button for the same thing: with one row ticked its form opens, as it starts with what the row has now. */
export const ownForm = (f: FormButton, r: PageRow) => {
  const forms = (r.actions || []).filter((a) => a.form && !a.not_now);
  return forms.find((a) => a.key === f.key) || forms[0];
};

/** One thing in a plan, by name. */
export interface Named { id: string; name: string; where?: string; why?: string }
/** A plan for several things: who is in it and who is not. */
export interface Many {
  go: Named[]; goTitle: string;
  left: Named[]; leftTitle: string;
  /** Those left out, by reason, in the order the reasons came. */ why: { why: string; names: Named[] }[];
  /** The plan can be looked at but not carried out. */ off?: { title: string; line?: string; open?: string };
}

const named = (v: unknown): Named[] => (Array.isArray(v) ? v : []).filter(isObj).flatMap((s) => {
  const id = word(s.id) || "", name = word(s.name) || id;
  return name ? [{ id, name, where: word(s.region), why: word(s.why) }] : [];
});

/** Who is in a plan and who is left out, or null for a plan that names nobody. */
export function readMany(a: PlanAnswer): Many | null {
  const sent = a as unknown as Obj;
  if (!Array.isArray(sent.servers)) return null;
  const go = named(sent.servers), left = named(sent.left_out);
  if (!go.length && !left.length) return null;
  const to = new Set(sent.servers.filter(isObj).map((s) => word(s.to))), [one] = to;
  const by = new Map<string, Named[]>();
  for (const l of left) by.set(l.why || "", [...(by.get(l.why || "") || []), l]);
  const off = isObj(sent.off) ? sent.off : {}, title = word(off.title);
  return {
    go, left, why: [...by].map(([why, names]) => ({ why, names })),
    goTitle: word(sent.go_title) || `${go.length} ${go.length === 1 ? "changes" : "change"}${to.size === 1 && one ? ` to ${one}` : ""}`,
    leftTitle: word(sent.left_title) || `${left.length} ${left.length === 1 ? "is" : "are"} left out, and nothing changes there`,
    ...(title ? { off: { title, line: word(off.line), open: word(off.open) } } : {}),
  };
}

/** The notes the card does not say already: a tool says for an older console, as a note, that the plan is off. */
export const otherNotes = (notes: string[] | undefined, m: Many) =>
  notes?.filter((n) => !m.off || !n.startsWith(m.off.title));

/** How it went: those that were done, those that were not and why, and the plan that takes it back. */
export interface ManyDone { go: Named[]; goTitle: string; not: Named[]; undo?: PlanAnswer }

/** How it went, with the plan that takes it back when the tool sent one; undefined for an answer that is about one thing. */
export function readDone(a: PlanAnswer, answer: unknown): ManyDone | undefined {
  const plan = readMany(a);
  if (!plan || !isObj(answer) || (answer.status !== "done" && answer.status !== "differs")) return undefined;
  const not = named(answer.not_done), bad = new Set(not.map((n) => n.id));
  const go = plan.go.filter((g) => !bad.has(g.id)), card = isObj(answer.undo_card) ? answer.undo_card : {};
  const undo = isObj(answer.undo_plan) && go.length ? {
    title: "Undo this?", will: ["What this changed goes back to what it was before."], confirm_label: "Undo it", ...card, status: "planned", plan: answer.undo_plan, undoes: true } as PlanAnswer : undefined;
  return { go, goTitle: not.length ? `${go.length} done` : plan.goTitle, not, undo };
}
