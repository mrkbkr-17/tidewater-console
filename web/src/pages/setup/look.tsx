import { Check } from "lucide-react";
import type { ReactNode } from "react";
import { AccountNames } from "@/components/ui/account-names";
import { AccountNumber } from "@/components/ui/account-number";
import { ChoiceBoxes, type Choice } from "@/components/ui/choice-boxes";
import { CopyBox } from "@/components/ui/copy-box";
import { FoldedText } from "@/components/ui/folded";
import { StatusPill } from "@/components/ui/status-pill";
import { cn } from "@/lib/utils";
import { useAccounts } from "./accounts";

// The parts every page of the setup is made of: the step cards with their place, "You should see",
// the closed fold "Something looks different?", the option cards and the level cards with their table. The frame around them is SetupFrame.tsx;
// inside it every button has a ground of its own (ui/button.tsx, ButtonLook), and a pop-up card is ui/sheet.tsx.

/** The two headings every step uses. */
export const DIFFERENT = "Something looks different?", SEE = "You should see";
/** The look of a page's title, and of the line under it. */
export { TITLE as H1, LEAD } from "@/components/ui/page-title";

/** Where a step is done. */
export type Where = "main" | "tidewater" | "here" | "browser" | "terminal" | "portal" | "email" | "aws";
const PLACES: Record<Exclude<Where, "main" | "tidewater">, string> = { here: "Here, in Tidewater", browser: "In your browser", terminal: "In the terminal", portal: "Your AWS sign-in page", email: "In your email", aws: "On AWS" };
const DOT: Partial<Record<Where, string>> = { main: "--place-sign-in", tidewater: "--place-tools", here: "--place-here" };

/** The place of a step, in words. number: also its number, on the first step of a run. */
export function PlaceLabel({ where, number }: { where: Where; number?: boolean }) {
  const a = useAccounts(), own = where === "main" || where === "tidewater", n = own && number ? a[where] : null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-line-2 px-[9px] py-0.5 text-[12px] font-medium sm:whitespace-nowrap">
      <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: `rgb(var(${DOT[where] ?? "--cat-7"}))` }} />
      <span>{own ? a.name(where) : PLACES[where]}{n && <> <AccountNumber number={n} plain /></>}</span>
    </span>
  );
}

/** What the person sees when the step went well. */
export const See = ({ children }: { children: ReactNode | readonly ReactNode[] }) => (
  <div className="rounded-md border-l-[3px] bg-panel-2 px-3 py-2 text-[14px]" style={{ borderColor: "rgb(var(--ok-solid))" }}>
    <span className="block text-[12px] font-medium text-ok">{SEE}</span>
    <ul className="flex flex-col gap-1">{(Array.isArray(children) ? children : [children]).map((x: ReactNode, n: number) => (
      <li key={n} className="flex gap-2"><Check aria-hidden className="mt-[3px] size-4 shrink-0 text-ok" /><span className="min-w-0 [overflow-wrap:anywhere]"><AccountNames>{x}</AccountNames></span></li>))}</ul>
  </div>
);

/** A closed fold. */
export const Fold = ({ title, children }: { title: ReactNode; children: ReactNode }) => (
  <FoldedText title={title} summary="w-fit text-[14px] font-medium text-accent" body="mt-2 flex flex-col gap-2 text-[14px]"><AccountNames>{children}</AccountNames></FoldedText>
);
/** Every "what if" of a step, in one closed fold: a bold question, then its answer. */
export type WhatIf = readonly [question: ReactNode, answer: ReactNode];
/** That fold; nothing without rows. */
export const Different = ({ rows }: { rows: readonly WhatIf[] }) => rows.length === 0 ? null : (
  <Fold title={DIFFERENT}><ul className="rounded-[10px] border border-line bg-panel-2 px-3.5">{rows.map(([q, a], n) => (
    <li key={n} className="flex flex-col items-start gap-1.5 border-t border-line py-3 first:border-t-0"><b className="font-semibold">{q}</b><div className="flex min-w-0 max-w-full flex-col items-start gap-2"><AccountNames>{a}</AccountNames></div></li>))}</ul></Fold>
);

/** Why a step is there: one sentence under its title, before what to do. No label; the thin line at its side sets it apart. Nothing without words. */
export const StepWhy = ({ children }: { children?: ReactNode }) => !children ? null : (
  <p data-testid="step-why" className="border-s-2 border-line-2 ps-2.5 text-[13.5px] leading-snug text-muted"><AccountNames>{children}</AccountNames></p>
);

/** Numbered lines without a card around each, for steps that stand in a box or a fold already. The steps of a page are StepCards. low: closer together, as in a fold. */
export const PlainSteps = ({ steps, low }: { steps: readonly { title: ReactNode; why?: ReactNode; line?: ReactNode; does?: ReactNode }[]; low?: boolean }) => (
  <ol className="flex flex-col">{steps.map((s, n) => (
    <li key={n} className={cn("flex gap-2.5 border-t border-line first:border-t-0", low ? "py-2" : "py-2.5")}><span aria-hidden className="w-5 shrink-0 font-mono text-accent">{n + 1}</span>
      <div className="min-w-0 flex-1"><b className="block font-semibold">{s.title}</b><StepWhy>{s.why}</StepWhy>{s.line}{s.does && <div className="mt-2.5">{s.does}</div>}</div></li>))}</ol>
);

/** The heading of a page's reason. */
export const WHY = "Why you’re doing this";
/** Why a page is there, right under its title: one or more short paragraphs. Nothing without words, so a page can always have it. */
export function WhyBox({ text }: { text?: string | readonly string[] }) {
  const said = (typeof text === "string" ? [text] : text ?? []).filter(Boolean);
  return said.length === 0 ? null : (
    <section aria-label={WHY} className="flex max-w-[820px] flex-col gap-2 rounded-area border border-line bg-panel-2 px-4 py-3.5">
      <h2 className="text-[15px] font-semibold">{WHY}</h2>
      {said.map((p, n) => <p key={n} className="text-[14px] text-muted"><AccountNames>{p}</AccountNames></p>)}
    </section>
  );
}

/** One step of a page. */
export interface SetupStep {
  title: ReactNode; where?: Where; /** Why it is there, in one sentence (StepWhy). */ why?: ReactNode; /** Under the title. */ line?: ReactNode;
  /** One action a line. A button stands in the line it belongs to: put it here in the place of the words. */ lines?: readonly ReactNode[];
  /** Its button, a box to type in, or another part. */ does?: ReactNode; /** A name to copy, in a box. */ copy?: string; after?: ReactNode;
  see?: ReactNode | readonly ReactNode[]; /** "Something looks different?" */ different?: readonly WhatIf[]; /** Another fold. */ more?: ReactNode;
}
/** Steps whose texts name each other's numbers. make gets numberOf, which reads a step's number from the finished list by the step's key, so a step
 *  added before it keeps every text right. It is called twice: once to see the order, once with the numbers. */
export function numbered<K extends string>(make: (numberOf: (key: K) => number) => readonly (SetupStep & { key?: K })[]): readonly SetupStep[] {
  const order = make(() => 0).map((s) => s.key);
  return make((key) => order.indexOf(key) + 1);
}
/** The steps of a page, each a card with its number and its place. where: of every step that says none itself. */
export function StepCards({ steps, where }: { steps: readonly SetupStep[]; where?: Where }) {
  return (
    <ol className="flex flex-col gap-3">{steps.map((s, n) => {
      const at = s.where ?? where, first = at !== (n ? steps[n - 1].where ?? where : undefined);
      return (
        <li key={n} className="grid grid-cols-[24px_minmax(0,1fr)] gap-3 rounded-area border border-line bg-panel px-4 py-3.5">
          <span aria-hidden className="grid size-6 place-items-center rounded-full bg-accent text-[13px] font-semibold text-on-accent">{n + 1}</span>
          <div className="flex min-w-0 flex-col gap-2.5 [overflow-wrap:anywhere]">
            <div className="flex flex-col-reverse items-start gap-1.5 sm:flex-row sm:justify-between sm:gap-3.5"><b className="min-w-0 text-[15px] font-semibold">{s.title}</b>{at && <PlaceLabel where={at} number={first} />}</div>
            <StepWhy>{s.why}</StepWhy>
            {s.line && <div className="text-[14px]"><AccountNames>{s.line}</AccountNames></div>}
            {!!s.lines?.length && <ul className="flex flex-col gap-2 text-[14px]">{s.lines.map((x, i) => <li key={i}><AccountNames>{x}</AccountNames></li>)}</ul>}
            {s.does && <div>{s.does}</div>}
            {s.copy && <CopyBox text={s.copy} />}
            {s.after && <div className="text-[14px] text-muted"><AccountNames>{s.after}</AccountNames></div>}
            {s.different && <Different rows={s.different} />}
            {s.more}
            {s.see && <See>{s.see}</See>}
          </div>
        </li>);
    })}</ol>
  );
}

/** The account to be in, on top of the steps of the setup's own pages: a quiet grey box, where the steps on AWS have the large blue one (aws/AwsSteps.tsx, AwsAccount). unknown: the label and the words while its number is not known. */
export function UseAccount({ where, unknown, children }: { where: "main" | "tidewater"; unknown?: readonly [label: string, words: string]; children?: ReactNode }) {
  const a = useAccounts(), n = a[where];
  return (
    <div className="rounded-area border border-line bg-panel-2 px-4 py-3">
      <p className="text-[13px] text-muted">{!n && unknown ? unknown[0] : a.use(where)}</p>
      <p className="my-0.5 text-[20px] leading-snug">{n ? <AccountNumber number={n} size="box" /> : <span className="font-semibold">{unknown ? unknown[1] : where === "main" ? "The account that has IAM Identity Center" : "The one you want Tidewater to manage"}</span>}</p>
      {children && <div className="text-[13px] text-muted"><AccountNames>{children}</AccountNames></div>}
    </div>
  );
}

/** Radio buttons, or boxes to tick, as cards. more: under the card while it is picked, such as a tool's levels. Account numbers under a title are drawn as such. */
export const OptionCards = <T extends string>({ options, ...rest }: { name: string; label: string; kind?: "radio" | "checkbox"; picked: readonly T[]; onPick: (v: T) => void; busy?: boolean; options: readonly Choice<T>[] }) => (
  <ChoiceBoxes {...rest} options={options.map((o) => ({ ...o, text: o.text && <AccountNames>{o.text}</AccountNames> }))} />
);

/** The block under a chosen tool: what it may do. */
export const LevelBlock = ({ title, line, children }: { title: string; line?: string; children: ReactNode }) => (
  <section aria-label={title} className="flex flex-col gap-3 rounded-area border border-line bg-panel p-4 sm:ms-[30px]"><div><h3 className="text-[15px] font-semibold">{title}</h3>{line && <p className="text-[14px] text-muted">{line}</p>}</div>{children}</section>
);
/** The levels side by side, each with its mark over its words; so not ChoiceBoxes (ui/choice-boxes.tsx), whose boxes stand under each other. several: each is ticked by itself. */
export function LevelCards<T extends string>({ name, label, levels, picked, onPick, several, busy }: { name: string; label: string; levels: readonly { value: T; title: string; text?: ReactNode; suggested?: boolean }[]; picked: readonly T[]; onPick: (v: T) => void; several?: boolean; busy?: boolean }) {
  return (
    <div role={several ? "group" : "radiogroup"} aria-label={label} className="grid gap-2.5 sm:grid-flow-col sm:auto-cols-fr">{levels.map((l) => {
      const on = picked.includes(l.value), id = `${name}-${l.value}`;
      return (
        <label key={l.value} className={cn("flex cursor-pointer flex-col items-start gap-1 rounded-[10px] border px-3.5 py-3 has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent", on ? "border-accent bg-accent-soft ring-1 ring-accent" : "border-line hover:border-accent/50")}>
          <span className="flex flex-wrap items-center gap-2"><input type={several ? "checkbox" : "radio"} name={name} value={l.value} checked={on} disabled={busy} onChange={() => onPick(l.value)} aria-labelledby={id} aria-describedby={l.text ? id + "-more" : undefined} className="size-4 accent-accent-solid outline-none" />
            <b id={id} className="text-[15px] font-semibold">{l.title}</b>{l.suggested && <StatusPill tone="muted">Suggested</StatusPill>}</span>
          {l.text && <span id={id + "-more"} className="text-[13px] text-muted">{l.text}</span>}
        </label>);
    })}</div>
  );
}
/** What each level holds. has: one a column. never: what no level does. picked: the columns that are chosen. */
export function LevelTable({ label, columns, rows, never = [], picked }: { label: string; columns: readonly string[]; rows: readonly { name: string; text?: ReactNode; has: readonly boolean[] }[]; never?: readonly { name: string; text?: ReactNode }[]; picked: readonly number[] }) {
  const cell = (n: number) => cn("w-[62px] px-0.5 py-2 text-center align-top sm:w-[104px]", picked.includes(n) && "bg-accent-soft");
  const name = (r: { name: string; text?: ReactNode }) => <th scope="row" className="py-2 pe-3 text-start font-normal"><b className="block font-medium">{r.name}</b>{r.text && <span className="block text-[13px] text-muted">{r.text}</span>}</th>;
  return (
    <div className="overflow-x-auto"><table aria-label={label} className="w-full border-collapse text-[14px]">
      <thead><tr className="border-b border-line"><td />{columns.map((c, n) => <th key={c} scope="col" className={cn(cell(n), "text-[11px] font-semibold sm:text-[13px]")}>{c}</th>)}</tr></thead>
      <tbody>{rows.map((r) => <tr key={r.name} className="border-b border-line">{name(r)}{columns.map((c, n) => <td key={c} className={cell(n)}>{r.has[n] ? <Check role="img" aria-label="Yes" className="mx-auto size-4 text-ok" /> : <span role="img" aria-label="No" className="text-faint">–</span>}</td>)}</tr>)}
        {never.map((r) => <tr key={"never-" + r.name} className="border-b border-line">{name(r)}{columns.map((c, n) => <td key={c} className={cn(cell(n), "text-[12px] text-muted")}>Never</td>)}</tr>)}</tbody>
    </table></div>
  );
}

/** Facts, and what was chosen: a name, its value, a button. */
export const FactRows = ({ rows }: { rows: readonly { name: ReactNode; value: ReactNode; does?: ReactNode; note?: ReactNode }[] }) => (
  <dl className="flex flex-col">{rows.map((r, n) => (
    <div key={n} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3.5 gap-y-0.5 border-t border-line py-[11px] first:border-t-0 sm:grid-cols-[150px_minmax(0,1fr)_auto]">
      <dt className="col-span-2 text-[15px] font-semibold sm:col-span-1">{r.name}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{r.value}{r.note && <span className="block text-[14px] text-muted">{r.note}</span>}</dd>{r.does && <div>{r.does}</div>}
    </div>))}</dl>
);
