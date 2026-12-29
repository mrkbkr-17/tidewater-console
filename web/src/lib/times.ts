import type { FieldDef, PageDoc, PageLink, PlanAnswer } from "@/lib/plugins";

// On and off times (contract section 4, "On and off times"): the parts of a tool's list, form and plan that the
// console knows by their shape, whatever the tool. Anything of another shape is drawn as every list, form and plan.

const DAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DAY = 24 * 60;
/** For each day from Monday: the hours from and to. */
export type Week = [from: number, to: number][][];

const minutes = (t: unknown): number | null => {
  const m = typeof t === "string" ? /^([01]\d|2[0-3]):([0-5]\d)$/.exec(t) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};

/** When it is on. Each time counts on the days picked, so one that goes off after midnight goes off on a picked day too. */
export function weekOf(days: unknown, on: unknown, off: unknown): Week | null {
  const start = minutes(on), stop = minutes(off);
  const picked = Array.isArray(days) ? DAYS.flatMap((d, n) => (days.includes(d) ? [n] : [])) : [];
  if (start === null || stop === null || start === stop || !picked.length) return null;
  const marks = picked.flatMap((d) => [{ at: d * DAY + start, on: true }, { at: d * DAY + stop, on: false }]).sort((a, b) => a.at - b.at);
  const week: Week = DAYS.map(() => []);
  let was = marks[marks.length - 1].on, since = 0;   // a week goes on as the one before it ended
  for (const m of [...marks, { at: 7 * DAY, on: false }]) {
    while (was && since < m.at) {
      const day = Math.floor(since / DAY), until = Math.min(m.at, (day + 1) * DAY);
      week[day].push([(since - day * DAY) / 60, (until - day * DAY) / 60]);
      since = until;
    }
    was = m.on; since = m.at;
  }
  return week;
}

/** The fields of a form of on and off times, each by what it is. */
export interface TimesForm { times: FieldDef; days: FieldDef; on: FieldDef; off: FieldDef; time_zone: FieldDef;
  /** For several at once: whether those that have times already are changed too. */ replace?: FieldDef }

/** The form's five fields, and the tick `replace` where it is sent, or null when it is another form: any other field more, and it is
 *  drawn as every form. */
export function timesForm(fields: FieldDef[]): TimesForm | null {
  const shown = fields.filter((f) => f.kind !== "hidden");
  const of = (key: string, kind: string) => shown.find((f) => f.key === key && f.kind === kind && !!f.choices?.length);
  const times = of("times", "choice"), days = of("days", "choices"), on = of("on", "choice"), off = of("off", "choice"), time_zone = of("time_zone", "choice");
  const replace = shown.find((f) => f.key === "replace" && f.kind === "check");
  if (shown.length !== (replace ? 6 : 5) || !times || !days || !on || !off || !time_zone) return null;
  const has = (f: FieldDef, v: string) => !!f.choices?.some((c) => c.value === v);
  return has(times, "nights") && has(times, "own") && has(times, "never") && days.choices!.every((c) => DAYS.includes(String(c.value)))
    ? { times, days, on, off, time_zone, ...(replace ? { replace } : {}) } : null;
}

/** The same five as one section of a larger form: `times` then stands under a group of its own. The other four are drawn with it. */
export function timesAmong(fields: FieldDef[]): TimesForm | null {
  const five = fields.filter((f) => ["times", "days", "on", "off", "time_zone"].includes(f.key));
  const group = five.find((f) => f.key === "times")?.group;
  if (!group || fields.some((f) => f.group === group && !five.includes(f))) return null;
  return timesForm(five);
}

/** "Never: it runs until ... (suggested)" as a title, a sentence and the mark. */
export function choiceWords(label: string): { title: string; line?: string; suggested: boolean } {
  const plain = label.replace(/\s*\(suggested\)\s*$/i, "");
  const at = plain.indexOf(": ");
  const line = at < 0 ? "" : plain.slice(at + 2).trim();
  return { title: at < 0 ? plain : plain.slice(0, at), suggested: plain !== label,
    ...(line ? { line: line[0].toUpperCase() + line.slice(1) + (/[.!?]$/.test(line) ? "" : ".") } : {}) };
}

/** What the answers mean: the week, or in words what is wrong, or that the person starts it. */
export function timesNow(form: TimesForm, values: Record<string, unknown>): { week?: Week; bad?: string; byHand?: string } {
  if (values.times === "own") {
    if (!Array.isArray(values.days) || !values.days.length) return { bad: "Pick at least one day." };
    if (values.on === values.off) return { bad: "The on and off time are the same. Change one of them." };
    if (values.on === "none" && minutes(values.off) !== null) return { byHand: String(values.off) };
    return { week: weekOf(values.days, values.on, values.off) || undefined };
  }
  if (values.times !== "nights") return {};
  // The tool's own words say its hours; in other words there is no picture, rather than a wrong one.
  const said = /Monday to Friday from (\d\d:\d\d) to (\d\d:\d\d)/.exec(form.times.choices!.find((c) => c.value === "nights")!.label);
  return { week: (said && weekOf(DAYS.slice(0, 5), said[1], said[2])) || undefined };
}

/** The plain parts of a plan for such times. */
export interface TimesPlanWords { will: string[]; wont: string[]; undo?: string; technical?: string }

/** The plain parts of a plan made from such a form (`asked`: what the plan was asked with), or null: then the usual plan card. */
export function timesPlan(a: PlanAnswer, asked: Record<string, unknown> | null): TimesPlanWords | null {
  const fields = asked?.fields as Record<string, unknown> | undefined;
  return fields && typeof fields === "object" && ["nights", "own", "never"].includes(String(fields.times)) ? plainPlan(a) : null;
}

/** The same parts of any plan that has them and asks for nothing more. */
export function plainPlan(a: PlanAnswer): TimesPlanWords | null {
  if (a.confirm_name || a.cost) return null;
  const sent = a as unknown as Record<string, unknown>;
  const lines = (v: unknown) => (Array.isArray(v) ? v : [v]).filter((x): x is string => typeof x === "string" && !!x.trim());
  const will = lines(sent.will), wont = lines(sent.wont);
  if (!will.length || !wont.length) return null;
  return { will, wont, undo: lines(sent.undo).join(" ") || undefined, technical: lines(sent.technical).join("\n") || undefined };
}

/** The link of a list tab to its page of times (on and off times, backup times): that page is then drawn on the tab itself. */
export const timesLink = (doc?: PageDoc): PageLink | undefined =>
  doc?.kind === "list" ? doc.links?.find((l) => /^([a-z]+-)?times$/.test(l.key || "") && typeof l.open === "string" && l.open.endsWith(`/${l.key}`)) : undefined;
