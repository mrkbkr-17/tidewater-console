import { Check, CircleAlert, ExternalLink, Lock, Plus, Search, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type InputHTMLAttributes, type ReactNode } from "react";
import { fold, wordsOf } from "@/components/blocks/list-search";
import { Label } from "@/components/blocks/page-head";
import { OutLink } from "@/components/ui/out-link";
import { onceLeft, shutAList, useOnRelease } from "@/lib/focus";
import { awsConsoleUrl, type HelpLinkDef } from "@/lib/plugins";
import { cn } from "@/lib/utils";

// Form pieces for the request pages (the same look as the New bucket page, bucket-request-form.md section 5):
// a label, the control, then its help or its problem in words (never colour alone); 44 px choices.

/** Words from a tool as a sentence: a capital first and a full stop at the end. */
export function sentence(m: string) {
  return m ? m.charAt(0).toUpperCase() + m.slice(1) + (/[.!?]$/.test(m) ? "" : ".") : m;
}

/** The same on a calm form, where the tool sends whole sentences: words that end with an example ("... and dashes. For example: crm") stay as sent,
 *  and so does a sentence that starts with an ID ("usw2-az1 is not a zone of us-east-1.") or with a tag's name ("cost-center is already on the list."). */
export const asSaid = (m: string) => (/^[^a-z].*[.!?]\s+\S/.test(m) || (/^[a-z]\S*\d/.test(m) && /[.!?]$/.test(m)) || / (is already on the list|has its own place on this form)\./.test(m) ? m : sentence(m));

/** Help is one line under the field, cut with "more" when it does not fit: the console's own pages, and the line under a group's heading. Without
 *  layout (tests) help longer than this counts as not fitting. */
const HELP_SHORT = 70;
/** Under a tool's field (its forms and its settings card: FieldInput in plugin-kit.tsx) help that fits on two lines is
 *  shown whole, and "more" is kept for longer texts. Without layout (tests) two lines are this many letters. */
const HELP_TWO_LINES = 140;

/** Control height: 36 px with a mouse, 44 px on a touch screen (the touch-44 rule). */
export const CONTROL_H = "min-h-9 [@media(pointer:coarse)]:min-h-[44px]";

/** The line of help under a field, cut with "more" where it does not fit, so a long form stays short. */
export function Help({ id, text, whole, lines = 1 }: { id?: string; text: ReactNode; /** Shown whole, with no "more": the setup pages, read once. */ whole?: boolean;
  /** How many lines are shown before "more" (2: under a tool's field). */ lines?: 1 | 2 }) {
  const two = lines === 2;
  const [opened, setAll] = useState(false);
  const all = whole || opened;
  const ref = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState<boolean | null>(null);
  // Measured in a browser (the one line really overflows); without layout (tests), by length.
  useEffect(() => {
    const el = ref.current;
    if (!el || el.clientWidth <= 0 || all) return;
    if (!two) { setClipped(el.scrollWidth > el.clientWidth + 1); return; }
    // Two lines are asked at the full width: "more" beside the words takes room from them, and help that fills two
    // lines without the button would be cut because the button is there. The button is put back before anything is drawn.
    const more = el.nextElementSibling instanceof HTMLElement ? el.nextElementSibling : null;
    const was = more?.style.display;
    if (more) more.style.display = "none";
    const cut = el.scrollHeight > el.clientHeight + 1;
    if (more) more.style.display = was ?? "";
    setClipped(cut);
  }, [text, all, two]);
  const long = !whole && typeof text === "string" && (clipped ?? text.length > (two ? HELP_TWO_LINES : HELP_SHORT));
  return (
    <span id={id} className={cn("text-caption leading-snug text-muted", !all && "flex min-w-0 gap-1", !all && (two ? "items-end" : "items-baseline"))}>
      <span ref={ref} className={cn(!all && (two ? "line-clamp-2 min-w-0" : "min-w-0 truncate"))} title={long && !all && typeof text === "string" ? text : undefined}>{text}</span>
      {long && (
        <button type="button" className="no-print ms-0.5 shrink-0 text-caption font-medium text-accent hover:underline" aria-expanded={all}
          onClick={() => setAll(!all)}>{all ? "less" : "more"}</button>
      )}
    </span>
  );
}

/** One link beside a field's help, to a page of AWS's own console, in a new window that cannot reach back into the
 *  console. The address is a tool's, so it is checked here, where it is drawn: one that is refused (another site,
 *  not https, a script) leaves the label as plain words, never a link. */
export function HelpLink({ link }: { link: HelpLinkDef }) {
  const href = awsConsoleUrl(link.url);
  if (!href) return <span className="min-w-0 max-w-full text-caption leading-snug text-muted [overflow-wrap:anywhere]" data-testid="help-link-plain">{link.label}</span>;
  return (
    <OutLink href={href} className="touch-44 inline-flex min-w-0 max-w-full items-center gap-1 text-caption font-medium leading-snug text-accent hover:underline [overflow-wrap:anywhere]">
      <span className="min-w-0">{link.label}</span><ExternalLink className="size-3 shrink-0" aria-hidden /><span className="sr-only"> (opens in a new window)</span>
    </OutLink>
  );
}

/** What is wrong with a field, right under it. */
export function Wrong({ id, text, calm }: { id: string; text: string; calm?: boolean }) {
  return (
    <span id={id} className="flex items-start gap-1.5 text-caption text-crit">
      <CircleAlert className="mt-px size-3.5 shrink-0" aria-hidden /><span className="min-w-0 [overflow-wrap:anywhere]">{calm ? asSaid(text) : sentence(text)}</span>
    </span>
  );
}

/** Beside the button of a form that was refused: the reason stands further up, maybe out of sight. The part itself is always on
 *  the page, empty until then, so that a screen reader says the line when it comes. */
export function NeedsLook({ on, className }: { on: boolean; className?: string }) {
  return (
    <p role="status" className={cn("min-w-0 text-[13px] text-crit", className)} data-testid="needs-look">
      {on && <span className="inline-flex items-start gap-1.5"><CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />Something above needs a look.</span>}
    </p>
  );
}

/** A field with its label over it, and its help or what is wrong with it under it. The ids tie them together for a screen reader. */
export function Field({ label, mark, unmarked, beside, id, help, helpLink, wholeHelp, helpLines, error, children, quietLabel, group }: {
  label: string; /** "Required" or "Optional", in quiet words after the label (a calm form). */ mark?: string; /** The mark is not said here. */ unmarked?: boolean; /** After the label, and no part of it: the "?" of a field's help card. */ beside?: ReactNode; id: string; help?: ReactNode; error?: string; children: ReactNode;
  /** One link after the help: beside it when both fit on the line, else under it. */
  helpLink?: HelpLinkDef;
  /** The help is shown whole, not cut to one line. */
  wholeHelp?: boolean;
  /** Lines of help shown before "more" (one unless said). */
  helpLines?: 1 | 2;
  /** Read out but not shown (the section heading above already says it). */
  quietLabel?: boolean;
  /** The control is a group with a name of its own (radio buttons, check boxes, rows): the words are no label for one box. */
  group?: boolean;
}) {
  const words = <><Label className="text-fg">{label}</Label>{mark && !unmarked && <span className="text-caption font-normal text-muted"> {mark}</span>}</>;
  const named = group ? <span className={cn(quietLabel && "sr-only")}>{words}</span> : <label htmlFor={id} className={cn(quietLabel && "sr-only")}>{words}</label>;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {beside ? <div className="flex items-center gap-2">{named}{beside}</div> : named}
      {children}
      {error ? (
        <Wrong id={`${id}-err`} text={error} calm={!!mark} />
      ) : helpLink ? (
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
          {help ? <span className="min-w-0 max-w-full"><Help id={`${id}-help`} text={help} whole={wholeHelp} lines={helpLines} /></span> : null}
          <HelpLink link={helpLink} />
        </span>
      ) : help ? <Help id={`${id}-help`} text={help} whole={wholeHelp} lines={helpLines} /> : null}
    </div>
  );
}

/** Said under a box that takes no more letters, so typing that stops is not a mystery. */
export function Full({ value, max }: { value: string; max: number }) {
  return value.length < max ? null
    : <p role="status" className="text-caption text-warn">That is all that fits here ({max.toLocaleString("en-US")} characters).</p>;
}

/** A group of choices shown as buttons, one picked (radio semantics). */
export function Choice<T extends string>({ label, options, value, onPick, onClear, name, describedBy, bad }: {
  /** Takes the pick back: a quiet "Clear" after the buttons. */ onClear?: () => void;
  label: string; name: string; describedBy?: string; bad?: boolean; value: T; onPick: (v: T) => void; options: { value: T; label: ReactNode; sub?: ReactNode; disabled?: boolean }[];
}) {
  return (
    <div id={name} role="radiogroup" aria-label={label} aria-describedby={describedBy} aria-invalid={bad || undefined} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <label key={o.value} className={cn(
            "flex min-w-[56px] max-w-full cursor-pointer items-center justify-center gap-2 rounded-control border px-3 py-1 text-[13px] font-medium", CONTROL_H,
            "focus-within:ring-2 focus-within:ring-accent",
            on ? "border-accent bg-accent/10 text-fg" : "border-line bg-panel text-muted hover:border-accent/50",
            o.disabled && "cursor-not-allowed border-dashed hover:border-line")}>
            <input type="radio" className="sr-only" name={name} value={o.value} checked={on} disabled={o.disabled}
              onChange={() => onPick(o.value)} />
            {on && <Check className="size-3.5 shrink-0 text-accent" aria-hidden />}
            <span className="min-w-0 [overflow-wrap:anywhere]">{o.label}</span>
            {o.sub && <span className="text-caption font-normal text-muted">{o.sub}</span>}
          </label>
        );
      })}
      {onClear && (
        // Clear goes away with the pick, so the keyboard moves to the first button.
        <button type="button" aria-label={`Clear ${inSentence(label)}`} className="touch-44 min-h-6 rounded-[4px] px-1 text-[13px] font-medium text-accent hover:underline"
          onClick={(e) => { e.currentTarget.parentElement?.querySelector<HTMLInputElement>("input:not(:disabled)")?.focus(); onClear(); }}>Clear</button>
      )}
    </div>
  );
}

/** Words typed in a searchable list: every word must appear in the choice's label or value, compared as a list's search does (any case, accents or not). */
export const matches = (q: string, o: { value: string; label: string }) => holds(wordsOf(q), o);
function holds(words: string[], o: { value: string; label: string }) {
  const hay = fold(o.label + "\n" + o.value);
  return words.every((w) => hay.includes(w));
}

const SHOW_AT_MOST = 50;

/** What a picked choice shows in its closed box: the choice's `short` if sent, else its label up to the first " · "
 *  (a label like "Ana Diaz (you) · person · ana · 2 buckets" shows "Ana Diaz (you)"). The open list keeps the whole label. */
export function shortLabel(o: { label: string; short?: string }) {
  return (o.short || o.label.split(" · ")[0]).trim() || o.label;
}

/** The open list's most height (six names of 44 px and a part of the seventh, so it is seen to go on), its gap to the box
 *  and to the screen's edge. */
const LIST_MOST = 288, LIST_GAP = 4, LIST_EDGE = 8, ROW = 44;

/** On a form's row of buttons (Cancel and the main one): an open list keeps clear of it. */
export const FORM_BUTTONS = { "data-form-buttons": "" };

/** In a pop-up card, or in a form with its buttons marked, the open list is lifted above everything (the browser's top layer), or a short card would cut it off:
 *  under the box, or over it when there is more room there (a phone's keyboard counts as no room, and so do the form's buttons:
 *  the list never lies over them). It stays the card's own child, so the card's keys, presses and scrolling treat it as before.
 *  Anywhere else, and in a browser that cannot lift, it hangs under the box as it always did. */
function useLifted(open: boolean, total: number) {
  const box = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  useLayoutEffect(() => {
    const el = box.current, ul = list.current;
    if (!open || !el || !ul || typeof ul.showPopover !== "function" ) return;
    const buttons = el.closest("form")?.querySelector("[data-form-buttons]");
    if (!buttons && !el.closest('[role="dialog"]')) return;
    let around: HTMLElement | null = el.parentElement;
    while (around && !/auto|scroll/.test(getComputedStyle(around).overflowY)) around = around.parentElement;
    // Asked of all the choices, not of those left while typing: the list does not jump to the other side.
    const wants = Math.min(LIST_MOST, total * ROW + 10);
    const place = () => {
      const at = el.getBoundingClientRect(), seen = window.visualViewport;
      const top = seen?.offsetTop ?? 0, bottom = top + (seen?.height ?? window.innerHeight);
      const foot = buttons?.getBoundingClientRect();
      const floor = foot && foot.height && foot.top >= at.bottom ? Math.min(bottom - LIST_EDGE, foot.top - LIST_GAP) : bottom - LIST_EDGE;
      const under = floor - at.bottom - LIST_GAP, over = at.top - top - LIST_GAP - LIST_EDGE;
      const down = under >= wants || under >= over;
      const part = around?.getBoundingClientRect();
      Object.assign(ul.style, {
        position: "fixed", margin: "0", right: "auto", left: `${at.left}px`, width: `${at.width}px`,
        top: down ? `${at.bottom + LIST_GAP}px` : "auto",
        bottom: down ? "auto" : `${document.documentElement.clientHeight - at.top + LIST_GAP}px`,
        maxHeight: `${Math.max(ROW, Math.min(LIST_MOST, down ? under : over))}px`,
        // The box scrolled out of the card's sight takes its list along.
        visibility: part && (at.bottom <= part.top || at.top >= part.bottom) ? "hidden" : "",
      });
    };
    ul.setAttribute("popover", "manual");
    ul.showPopover();
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    window.visualViewport?.addEventListener("resize", place);
    window.visualViewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("resize", place);
      window.visualViewport?.removeEventListener("scroll", place);
    };
  }, [open, total]);
  return { box, list };
}

/** A type-to-filter list (a field's `search: true`, contract section 4): a text box that narrows the choices as the
 *  person types; arrows move, Enter picks, Escape closes. With `allow_other`, typed words that match no choice can be
 *  used as they are ("Use …" row, or leaving the box). Leaving the box without typing keeps what was picked. A choice
 *  with `disabled` is grey: seen and found, never picked here (one the form came with stays, for the tool to answer). */
export function SearchChoice({ id, label, options, value, onPick, allowOther, keepWords, none, bare, placeholder, bad, describedBy }: {
  id: string; label: string; options: { value: string; label: string; short?: string; disabled?: boolean }[]; value: string; onPick: (v: string) => void;
  allowOther?: boolean; placeholder?: string; bad?: boolean; describedBy?: string;
  /** Words that match no choice stay in the box when it is left, though they may not be used: the form says what is wrong with them. */
  keepWords?: boolean;
  /** Said in place of "Nothing matches", with the words typed. */
  none?: (words: string) => ReactNode;
  /** No label stands beside the box: `label` is its name. */
  bare?: boolean;
}) {
  const [q, setQ] = useState("");
  const [typing, setTyping] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const { box, list } = useLifted(open, options.length);
  const listId = `${id}-list`;
  const picked = value === "" ? undefined : options.find((o) => o.value === value);
  const shown = value === "" ? "" : picked ? shortLabel(picked) : value;
  const words = typing ? wordsOf(q) : [];
  const hits = words.length ? options.filter((o) => holds(words, o)) : options;
  const own = q.trim();
  const exact = own && options.find((o) => o.value.toLowerCase() === own.toLowerCase() || o.label.toLowerCase() === own.toLowerCase());
  const rows: { value: string; label: ReactNode; key: string; full?: string; off?: boolean }[] = hits.slice(0, SHOW_AT_MOST).map((o) => {
    // The name first, the rest of the label (kind, slug, buckets) quieter after it.
    const at = o.label.indexOf(" · ");
    const name = at < 0 ? o.label : o.label.slice(0, at);
    const rest = at < 0 ? "" : o.label.slice(at + 3);
    return { value: o.value, key: o.value, full: o.label, off: o.disabled, label: rest ? <>{name}<span className="text-muted"> · {rest}</span></> : o.label };
  });
  if (allowOther && typing && own && !exact) rows.push({ value: own, key: "__own", label: <>Use “{own}”</> });
  const more = hits.length - Math.min(hits.length, SHOW_AT_MOST);
  const close = () => { setOpen(false); setTyping(false); setQ(""); };
  const pick = (v: string) => { onPick(v); close(); };
  const leave = () => {
    if (typing) {
      if (exact) { if (!exact.disabled) onPick(exact.value); }
      else if (!own) onPick("");
      else if (allowOther || keepWords) onPick(own);
    }
    close();
  };
  // A press anywhere else shuts the list, also where the box keeps the keyboard (a phone, on a part that takes none).
  const leaving = useRef(leave);
  leaving.current = leave;
  useEffect(() => {
    if (!open) return;
    const pressed = (e: PointerEvent) => {
      const to = e.target as Node;
      if (box.current?.contains(to) || list.current?.contains(to)) return;
      shutAList.add(e);
      leaving.current();
    };
    document.addEventListener("pointerdown", pressed, true);
    return () => document.removeEventListener("pointerdown", pressed, true);
  }, [open, box, list]);
  // The marked row is never a grey one: the next that can be picked, else the last before it, else none (-1).
  const after = (i: number) => rows.findIndex((r, n) => n >= i && !r.off);
  const before = (i: number) => { let n = Math.min(i, rows.length - 1); while (n >= 0 && rows[n].off) n--; return n; };
  const next = after(active), at = next >= 0 ? next : before(active);
  const key = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); const n = after(at + 1); if (n >= 0) setActive(n); }
    else if (e.key === "ArrowUp") { e.preventDefault(); const n = before(at - 1); if (n >= 0) setActive(n); }
    else if (e.key === "Enter" && open) { e.preventDefault(); if (rows[at]) pick(rows[at].value); }
    else if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(); }
  };
  useEffect(() => {
    if (open && at >= 0) document.getElementById(`${id}-opt-${at}`)?.scrollIntoView?.({ block: "nearest" });
  }, [id, open, at]);
  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
        <input ref={box} id={id} role="combobox" aria-label={bare ? label : undefined} aria-expanded={open} aria-controls={open ? listId : undefined} aria-autocomplete="list" autoComplete="off"
          aria-activedescendant={open && at >= 0 ? `${id}-opt-${at}` : undefined} aria-describedby={describedBy} aria-invalid={bad || undefined}
          className={cn(inputClass(!!bad), "ps-9 text-ellipsis")} title={!typing && picked ? picked.label : undefined} placeholder={placeholder || `Search ${label.toLowerCase()}`}
          value={typing ? q : shown}
          // With a problem under it the list stays shut until it is pressed or typed in: it would cover the reason.
          onFocus={(e) => { e.target.select(); setOpen(!bad); setActive(Math.max(0, options.findIndex((o) => o.value === value))); }}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            // Typing after the picked words (the cursor was at the end) starts a fresh search with only the new letters.
            const raw = e.target.value;
            setTyping(true); setQ(!typing && shown && raw.startsWith(shown) ? raw.slice(shown.length) : raw); setOpen(true); setActive(0); }}
          onBlur={onceLeft(leave)} onKeyDown={key} />
      </div>
      {open && (
        <ul ref={list} id={listId} role="listbox" aria-label={label} tabIndex={-1}   // a box that scrolls is a Tab stop otherwise; the arrows move in it
          className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-control border border-line bg-panel py-1 shadow-lg">
          {rows.map((r, i) => (
            <li key={r.key} id={`${id}-opt-${i}`} role="option" aria-selected={r.value === value} aria-disabled={r.off || undefined}
              title={r.full} onMouseDown={(e) => e.preventDefault()} onClick={() => { if (!r.off) pick(r.value); }} onMouseEnter={() => { if (!r.off) setActive(i); }}
              className={cn("flex min-h-[44px] items-center gap-2 px-3 text-[13px]", r.off ? "cursor-not-allowed" : "cursor-pointer",
                r.off ? "text-muted opacity-70" : i === at ? "bg-accent/10 text-fg ring-1 ring-inset ring-accent" : "text-fg", r.key === "__own" && "italic text-muted")}>
              <Check className={cn("size-3.5 shrink-0 text-accent", r.value === value ? "visible" : "invisible")} aria-hidden />
              <span className="truncate">{r.label}</span>
            </li>
          ))}
          {!rows.length && own && none ? <li className="px-3 py-2.5 text-caption text-muted" onMouseDown={(e) => e.preventDefault()}>{none(own)}</li>
            : !rows.length && <li className="px-3 py-2.5 text-caption text-muted"><p>{own ? <>Nothing matches “{own}”.</> : "Nothing to pick from yet."}</p><p>{own ? "Try fewer letters." : "It fills in once the tool has some."}</p></li>}
          {more > 0 && <li className="px-3 py-2 text-caption text-muted">{more} more; type to narrow the list.</li>}
        </ul>
      )}
    </div>
  );
}

/** One Key and Value row of a `pairs: true` list (contract section 4, "Key and value rows"). `locked`: the key is
 *  fixed and the row cannot be removed (a required tag). `from`: the value is another field's while that field has
 *  one. `choices`: the only values allowed (a list to pick from). `id` is the console's own, never sent. */
export interface PairRow {
  id: number; key: string; value: string; locked?: boolean; from?: string;
  choices?: (string | { value: string; label: string })[];
}

let nextRowId = 1;
/** A new id for a row: a row keeps its boxes, and the keyboard in them, when others come and go. */
export const newRowId = () => nextRowId++;

/** Rows from what the tool sent: `rows` when given, else the text default (one key=value per line or comma). */
export function startRows(rows: unknown, fallback: unknown): PairRow[] {
  const given = Array.isArray(rows) ? rows : typeof fallback === "string" ? fallback.split(/[\n,]/) : Array.isArray(fallback) ? fallback : [];
  const out: PairRow[] = [];
  for (const r of given) {
    if (r && typeof r === "object") {
      const o = r as Record<string, unknown>;
      out.push({ id: newRowId(), key: String(o.key ?? ""), value: o.value == null ? "" : String(o.value),
        ...(o.locked ? { locked: true } : {}), ...(typeof o.from === "string" ? { from: o.from } : {}),
        ...(Array.isArray(o.choices) ? { choices: o.choices as PairRow["choices"] } : {}) });
    } else if (typeof r === "string" && r.trim()) {
      const at = r.indexOf("=");
      out.push({ id: newRowId(), key: (at < 0 ? r : r.slice(0, at)).trim(), value: at < 0 ? "" : r.slice(at + 1).trim() });
    }
  }
  return out;
}

/** What a `pairs` field sends: [{key, value}] in order, a `from` row taking its field's value, empty rows dropped. */
export function sendRows(rows: PairRow[], values: Record<string, unknown>): { key: string; value: string }[] {
  return rows.map((r) => ({ key: r.key.trim(), value: (fromValue(r, values) ?? r.value).trim() })).filter((r) => r.key || r.value);
}

/** A row with a value and no key: it cannot be sent as it is. */
export const keyless = (r: PairRow) => !r.locked && !r.key.trim() && !!r.value.trim();

function fromValue(r: PairRow, values: Record<string, unknown>): string | undefined {
  if (!r.from) return undefined;
  const v = values[r.from];
  return v === undefined || v === null || v === "" ? undefined : String(v);
}

const PHONE = "(max-width: 639.98px)";
const isPhone = () => !!window.matchMedia?.(PHONE).matches;
const watchPhone = (told: () => void) => {
  const m = window.matchMedia?.(PHONE);
  m?.addEventListener("change", told);
  return () => m?.removeEventListener("change", told);
};

/** One box of a Key and Value row. On a phone (below 640 px) half a card is too narrow for most names and a line of input cannot wrap: there it is
 *  a text box as high as its words, which lie unseen under it. It still takes one line: Enter sends the
 *  form and pasted lines are joined, as in the input it is everywhere else. */
function RowBox({ className, value, onText, ...rest }: Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange"> & { "data-focus"?: string; value: string; onText?: (text: string) => void }) {
  const phone = useSyncExternalStore(watchPhone, isPhone);
  if (!phone) return <input {...rest} className={className} value={value} onChange={(e) => onText?.(e.target.value)} />;
  const box = cn(className, ROW_PHONE, "block whitespace-pre-wrap py-[7px] leading-5 [overflow-wrap:anywhere] [@media(pointer:coarse)]:py-[11px]");
  const { title, readOnly, autoComplete, "aria-label": name, "aria-invalid": invalid } = rest;
  return (
    <div className="relative min-w-0">
      <div aria-hidden className={cn(box, "invisible")}>{value || " "}</div>
      <textarea rows={1} data-paste="line" data-focus={rest["data-focus"]} aria-label={name} aria-invalid={invalid} title={title}
        readOnly={readOnly} autoComplete={autoComplete} className={cn(box, "absolute inset-0 h-full resize-none overflow-hidden")} value={value}
        onChange={(e) => onText?.(e.target.value.replace(/\s*[\r\n]+\s*/g, " "))}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          e.currentTarget.form?.querySelector<HTMLButtonElement>('button[type="submit"]')?.click();
        }} />
    </div>
  );
}
/** Less space at the sides of a row's boxes on a phone, so that a long name breaks later. */
const ROW_PHONE = "max-sm:px-2";
const ROW_GRID = "grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_44px] gap-2 max-sm:gap-1.5";

/** What the tag part of a form adds to the rows (blocks/tag-part.tsx makes it). */
export interface TagPart {
  /** Owner, Project and Environment of something that exists: shown, changed elsewhere. */
  fixed: { key: string; value: string }[];
  row: (r: PairRow) => { /** The tag is on it in AWS already: its name stays. */ kept: boolean; keys: { value: string; label: string }[]; anyKey: boolean;
    picks: { value: string; label: string }[]; anyValue: boolean; trouble?: string; note?: string };
  /** The value a row keeps when its tag becomes another one. */
  keeps: (key: string, value: string) => string;
  noKey: (words: string) => ReactNode; noValue: (key: string, words: string) => ReactNode;
  offer?: string; foot: ReactNode; /** Nothing is left to add. */ full: boolean;
}

/** Key and Value rows (a `list` field with `pairs: true`): Add, remove, quick picks for common keys. */
export function PairRows({ id, label, rows, onRows, values, fieldLabels, keyLabel = "Key", valueLabel = "Value",
  addLabel = "Add tag", quickKeys = [], bad, describedBy, tags }: {
  id: string; label: string; rows: PairRow[]; onRows: (rows: PairRow[]) => void; values: Record<string, unknown>;
  fieldLabels: Record<string, string>; keyLabel?: string; valueLabel?: string; addLabel?: string; quickKeys?: string[];
  bad?: boolean; describedBy?: string;
  /** Tags from the one list (contract section 4, "Tags from the one list"): both boxes are pull-downs filled from it. */
  tags?: TagPart;
}) {
  // After Add or a quick pick the new row's box takes the focus; after a remove, the Add button.
  const [focus, setFocus] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!focus) return;
    (box.current?.querySelector(`[data-focus="${focus}"], [data-focus-in="${focus}"] input`) as HTMLElement | null)?.focus();
    setFocus(null);
  }, [focus]);
  const have = new Set(rows.map((r) => r.key.trim().toLowerCase()));
  const picks = quickKeys.filter((k, i) => k.trim() && !have.has(k.trim().toLowerCase()) && quickKeys.indexOf(k) === i);
  const change = (rid: number, part: Partial<PairRow>) => onRows(rows.map((r) => (r.id === rid ? { ...r, ...part } : r)));
  const add = (key = "") => {
    const row = { id: newRowId(), key, value: "" };
    onRows([...rows, row]);
    setFocus(key ? `v-${row.id}` : `k-${row.id}`);
  };
  const remove = (rid: number) => { onRows(rows.filter((r) => r.id !== rid)); setFocus("add"); };
  const cell = (b: boolean) => cn(inputClass(b), "min-w-0", ROW_PHONE);
  return (
    <div ref={box} id={id} role="group" aria-label={label} aria-describedby={describedBy} className="flex flex-col gap-2">
      {tags?.fixed.map((t) => (
        <div key={t.key} className={cn(ROW_GRID, "items-center")} data-row={t.key}>
          <RowBox aria-label={t.key} readOnly value={t.key} className={cn(cell(false), "bg-panel-2 font-medium text-fg")} />
          <div className="col-span-2 min-w-0"><RowBox aria-label={`Value of ${t.key}`} readOnly value={t.value} className={cn(cell(false), "bg-panel-2 text-fg")} /></div>
        </div>
      ))}
      {rows.length > 0 && !tags && (
        <div className={`${ROW_GRID} text-caption text-muted`} aria-hidden>
          <span>{keyLabel}</span><span>{valueLabel}</span><span />
        </div>
      )}
      {rows.map((r, n) => {
        const from = fromValue(r, values);
        const fromLabel = r.from ? fieldLabels[r.from] || r.from : "";
        const name = r.key.trim() || `row ${n + 1}`;
        const opts = (r.choices || []).map((c) => (typeof c === "string" ? { value: c, label: c } : { value: String(c.value), label: c.label }));
        if (tags) {
          const t = tags.row(r), said = `${id}-${r.id}-said`, about = t.trouble || t.note ? said : undefined;
          return (
            <div key={r.id} className="flex flex-col gap-1">
              <div className={cn(ROW_GRID, "items-center")} data-row={r.key}>
                {t.kept ? <RowBox aria-label={`Tag ${n + 1}`} readOnly value={r.key} className={cn(cell(false), "bg-panel-2 font-medium text-fg")} /> : (
                  <div className="min-w-0" data-focus-in={`k-${r.id}`}>
                    <SearchChoice id={`${id}-k${r.id}`} label={`Tag ${n + 1}`} bare options={t.keys} value={r.key} allowOther={t.anyKey} keepWords none={tags.noKey}
                      placeholder="Pick a tag" bad={!!t.trouble} describedBy={about} onPick={(key) => { if (key !== r.key) change(r.id, { key, value: tags.keeps(key, r.value) }); }} />
                  </div>
                )}
                <div className="min-w-0" data-focus-in={`v-${r.id}`}>
                  <SearchChoice id={`${id}-v${r.id}`} label={r.key ? `Value for ${r.key}` : `Value ${n + 1}`} bare options={t.picks} value={r.value} allowOther={t.anyValue} keepWords
                    none={(w) => tags.noValue(r.key, w)} placeholder="Value" bad={!!t.trouble} describedBy={about} onPick={(value) => { if (value !== r.value) change(r.id, { value }); }} />
                </div>
                <button type="button" aria-label={r.key ? `Remove ${r.key}` : "Remove this row"} onClick={() => remove(r.id)}
                  className="no-print flex size-9 items-center justify-center rounded-control border border-line text-muted hover:border-crit hover:text-crit [@media(pointer:coarse)]:size-11">
                  <X className="size-4" aria-hidden />
                </button>
              </div>
              {t.trouble ? <Wrong id={said} text={t.trouble} calm /> : t.note ? <p id={said} className="text-caption text-muted">{t.note}</p> : null}
            </div>
          );
        }
        return (
          <div key={r.id} className={cn(ROW_GRID, "items-center")} data-row={r.key}>
            {r.locked ? (
              <RowBox aria-label={`${keyLabel} ${n + 1}`} readOnly value={r.key} title="Required: this key stays"
                className={cn(cell(false), "bg-panel-2 font-medium text-fg")} />
            ) : (
              <RowBox aria-label={`${keyLabel} ${n + 1}`} data-focus={`k-${r.id}`} className={cell(!!bad && keyless(r))} aria-invalid={(bad && keyless(r)) || undefined}
                value={r.key} autoComplete="off" onText={(key) => change(r.id, { key })} />
            )}
            {from !== undefined ? (
              // On a phone the value stands whole, on more lines if it is long, with "from ..." under it. One
              // line of input cannot wrap, so there it lies unseen over the drawn box, for the keyboard and the screen reader.
              // From 640 px up that box is no box (contents): the input shows, with "from ..." at its end.
              <div className="relative min-w-0">
                <input aria-label={`${valueLabel} ${n + 1} (${name}), set by the ${fromLabel} field`} readOnly value={from}
                  className={cn(cell(false), "peer bg-panel-2 text-fg max-sm:absolute max-sm:inset-0 max-sm:h-full max-sm:opacity-0 sm:pe-24")} />
                <div aria-hidden className={cn(cell(false), "pointer-events-none flex flex-col justify-center bg-panel-2 py-1.5 [overflow-wrap:anywhere] peer-focus:border-accent peer-focus:ring-1 peer-focus:ring-accent sm:contents")}>
                  <span data-testid="from-value" className="sm:hidden">{from}</span>
                  <span className="text-caption text-muted sm:absolute sm:end-3 sm:top-1/2 sm:-translate-y-1/2 sm:truncate">from {fromLabel}</span>
                </div>
              </div>
            ) : opts.length ? (
              <select aria-label={`${valueLabel} ${n + 1} (${name})`} data-focus={`v-${r.id}`} className={cell(false)} value={r.value}
                onChange={(e) => change(r.id, { value: e.target.value })}>
                <option value="">Choose…</option>
                {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            ) : (
              <RowBox aria-label={`${valueLabel} ${n + 1} (${name})`} data-focus={`v-${r.id}`} className={cell(false)} value={r.value}
                autoComplete="off" onText={(value) => change(r.id, { value })} />
            )}
            {r.locked ? (
              <span className="flex size-9 items-center justify-center text-muted [@media(pointer:coarse)]:size-11" title="Required tag: it cannot be removed">
                <Lock className="size-4" aria-hidden /><span className="sr-only">{name} is required and cannot be removed</span>
              </span>
            ) : (
              <button type="button" aria-label={`Remove ${name}`} onClick={() => remove(r.id)}
                className="no-print flex size-9 items-center justify-center rounded-control border border-line text-muted hover:border-crit hover:text-crit [@media(pointer:coarse)]:size-11">
                <X className="size-4" aria-hidden />
              </button>
            )}
          </div>
        );
      })}
      {tags?.offer && <p className="rounded-tile border border-warn/40 bg-warn-soft px-4 py-3 text-[13px]">{tags.offer}</p>}
      <div className={cn("no-print flex flex-wrap items-center gap-2", tags?.full && "hidden")}>
        <button type="button" data-focus="add" onClick={() => add()}
          className={cn("flex items-center gap-1.5 rounded-control border border-line bg-panel px-3.5 text-[13px] font-medium text-fg hover:border-accent/60", CONTROL_H)}>
          <Plus className="size-4 text-accent" aria-hidden />{addLabel}
        </button>
        {picks.length > 0 && <span className="text-caption text-muted">or add</span>}
        {picks.map((k) => (
          <button key={k} type="button" aria-label={`${addLabel}: ${k}`} onClick={() => add(k)}
            className="flex min-h-[36px] items-center gap-1 rounded-full border border-dashed border-line px-3 text-[13px] text-muted hover:border-accent/60 hover:text-fg">
            <Plus className="size-3" aria-hidden />{k}
          </button>
        ))}
      </div>
      {tags && <p className="text-caption leading-snug text-muted">{tags.foot}</p>}
    </div>
  );
}

/** A tool's own words for the last entry of a pull-down that takes a new answer (a field's `other`, contract section 4).
 *  Sending `other` at all, even empty, is what asks for this drawing; `allow_other` alone keeps "Other…". */
export interface OtherWords { entry?: string; label?: string; placeholder?: string; help?: string; wrong?: string }

/** A field's label as it reads inside a sentence: "Project" is "project", "AWS region" stays "AWS region". */
export const inSentence = (label: string) => label.trim().split(/\s+/)
  .map((w) => (w.length > 1 && w === w.toUpperCase() ? w : w.charAt(0).toLowerCase() + w.slice(1))).join(" ");

/** Whether typed words fit a field's `pattern`; a pattern this browser cannot read is left to the tool. */
export function fits(pattern: string | undefined, words: string): boolean {
  if (!pattern) return true;
  try { return new RegExp(pattern).test(words); } catch { return true; }
}

const ADD_NEW = "__other";

/** The answer typed words come to in the Add box: a choice they name, else the words when they fit; "" when they do not. */
export function ownAnswer(options: { value: string; label: string }[], pattern: string | undefined, text: string): string {
  const typed = text.trim();
  if (!typed) return "";
  const same = options.find((o) => o.value.toLowerCase() === typed.toLowerCase() || o.label.toLowerCase() === typed.toLowerCase());
  return same ? same.value : fits(pattern, typed) ? typed : fits(pattern, typed.toLowerCase()) ? typed.toLowerCase() : "";
}

/** What a calm form (contract section 4, "A calmer form") does for a field's Add box: it says itself what is wrong there. */
export interface OwnBox {
  /** The words in the open box; undefined once it is shut. */
  words: (text: string | undefined) => void;
  /** Add was pressed with words that cannot be used. */
  tried: () => void;
}

/** A pull-down whose last entry adds an answer of the person's own (a `choice` with `allow_other` and `other`, first
 *  user: Tidewater S3's Project): "Add a new project…" opens a text box with Add. Until Add (or Enter, or leaving the
 *  box with words in it) the earlier pick stands; Escape, or leaving it empty, goes back to that pick. A new answer
 *  joins the list and is picked. Words that do not fit the field's `pattern` are said in red and are not added. */
export function AddChoice({ id, label, options, value, onPick, words = {}, pattern, bad, describedBy, onOpen, calm }: {
  id: string; label: string; options: { value: string; label: string }[]; value: string; onPick: (v: string) => void;
  words?: OtherWords; pattern?: string; bad?: boolean; describedBy?: string;
  /** Told when the text box opens and closes (the field shows the box's own help meanwhile). */
  onOpen?: (open: boolean) => void;
  /** On a calm form: left with nothing or with wrong words in it the box stays, and the form says why. */
  calm?: OwnBox;
}) {
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState("");
  const [added, setAdded] = useState<string[]>([]);
  const list = useRef<HTMLSelectElement>(null);
  const box = useRef<HTMLInputElement>(null);
  // Arrow keys on a closed list walk through its entries: reaching the last one must not pull the keyboard away.
  const byKeys = useRef(false);
  const onRelease = useOnRelease();
  const noun = inSentence(label);
  const held = value.trim();
  const known = (v: string) => options.some((o) => o.value === v);
  // The person's own answers sit after the tool's: the ones added here, and one the form came with.
  const own = [...added, ...(adding ? [] : [held])].filter((v, i, all) => v && !known(v) && all.indexOf(v) === i);
  const open = (now: boolean) => { setAdding(now); onOpen?.(now); calm?.words(now ? "" : undefined); if (!now) { setText(""); setProblem(""); } };
  // Taken off the page with its box open (its row is shut): the earlier pick stands.
  const gone = useRef(calm);
  gone.current = calm;
  useEffect(() => () => gone.current?.words(undefined), []);
  useEffect(() => { if (adding && !byKeys.current) box.current?.focus(); }, [adding]);
  /** Takes the typed words. `leaving`: the person has moved on, so words that do not fit go to the tool to refuse
   *  (the plan must not quietly use the earlier pick while a new name is in the box). */
  const take = (leaving: boolean) => {
    const typed = text.trim();
    const use = ownAnswer(options, pattern, typed);
    if (calm && !use) { if (!leaving) { calm.tried(); box.current?.focus(); } return; }
    if (!typed) { if (leaving) open(false); else box.current?.focus(); return; }
    if (!use) {
      setProblem(words.wrong || `That cannot be used as a ${noun}.`);
      if (leaving) onPick(typed); else box.current?.focus();
      return;
    }
    if (!known(use)) setAdded((a) => (a.includes(use) ? a : [...a, use]));
    onPick(use);
    open(false);
    if (!leaving) list.current?.focus();
  };
  const boxId = `${id}-own`;
  return (
    <div className="flex flex-col gap-2" onBlur={(e) => { if (adding && !e.currentTarget.contains(e.relatedTarget as Node | null)) onRelease(() => take(true)); }}>
      <select ref={list} id={id} aria-describedby={describedBy} aria-invalid={(bad && !(calm && adding)) || undefined} className={inputClass(!!bad && !(calm && adding))}
        value={adding ? ADD_NEW : held}
        onKeyDown={() => { byKeys.current = true; }} onPointerDown={() => { byKeys.current = false; }}
        onChange={(e) => {
          if (e.target.value === ADD_NEW) { open(true); return; }
          open(false); onPick(e.target.value);
        }}>
        <option value="">Choose…</option>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        {own.map((v) => <option key={`own-${v}`} value={v}>{v}</option>)}
        <option value={ADD_NEW}>＋ {words.entry || `Add a new ${noun}…`}</option>
      </select>
      {adding && (
        <div className="flex flex-col gap-1" data-testid={`${id}-add`}>
          <label htmlFor={boxId}><Label className="text-fg">{words.label || `New ${noun}`}</Label></label>
          <div className="flex items-start gap-2">
            <input ref={box} id={boxId} type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} data-own-escape
              className={cn(inputClass(!!problem || (!!calm && !!bad)), "min-w-0 flex-1")} placeholder={words.placeholder} value={text}
              aria-invalid={!!problem || (!!calm && !!bad) || undefined} aria-describedby={problem ? `${boxId}-err` : describedBy}
              onChange={(e) => { setText(e.target.value); setProblem(""); calm?.words(e.target.value); }}
              onKeyDown={(e) => {
                // Enter adds and never sends the form; Escape goes back to the earlier pick and leaves the card open.
                if (e.key === "Enter") { e.preventDefault(); take(false); }
                else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); open(false); list.current?.focus(); }
              }} />
            <button type="button" onClick={() => take(false)}
              className={cn(CONTROL_H, "touch-44 shrink-0 rounded-control border border-line bg-panel px-3.5 text-[13px] font-medium text-fg hover:border-accent/50")}>
              Add
            </button>
          </div>
          {problem && <Wrong id={`${boxId}-err`} text={problem} />}
        </div>
      )}
    </div>
  );
}

/** The look of every text box and pull-down of a form; `bad`: with a red border. */
export const inputClass = (bad: boolean) =>
  cn(CONTROL_H, "w-full rounded-control border bg-panel px-3 text-fg outline-none focus:border-accent focus:ring-1 focus:ring-accent", bad ? "border-crit" : "border-line");

