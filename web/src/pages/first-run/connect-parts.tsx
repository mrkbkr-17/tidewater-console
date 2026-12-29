import * as Dialog from "@radix-ui/react-dialog";
import { Check, Minus, X } from "lucide-react";
import { type ButtonHTMLAttributes, type HTMLAttributes, type ReactNode } from "react";
import { AccountNames } from "@/components/ui/account-names";
import { withNumbers } from "@/components/ui/account-number";
import { ButtonRow } from "@/components/ui/button-row";
import { useCopy } from "@/components/ui/copy-box";
import { useDialogFocus } from "@/components/ui/dialog-focus";
import { cn } from "@/lib/utils";
import { PlainSteps } from "@/pages/setup/look";
import { C, type Help, type Part } from "./connect-words";

// The pieces the Connect AWS pages are drawn with. The colours are the console's own, so every theme draws them.

/** A text of connect-words.ts: **bold** and `a name in AWS`. */
export function Rich({ text, strong = "font-medium" }: { text: string; strong?: string }) {
  return <>{text.split(/(\*\*[^*]+\*\*|`[^`]+`)/).map((t, i) => t.startsWith("**") ? <b key={i} className={strong}>{t.slice(2, -2)}</b>
    : t.startsWith("`") && t.length > 1 ? <span key={i} className="font-mono">{t.slice(1, -1)}</span> : <AccountNames key={i}>{t}</AccountNames>)}</>;
}

/** The look of a button on these pages, also for a link that is drawn as one. */
export const BTN = "inline-flex min-h-[46px] items-center justify-center rounded-[9px] border border-line-2 bg-panel px-5 py-[9px] font-medium text-fg " +
  "hover:border-muted max-[480px]:flex-[1_1_100%]";
/** Added to BTN for the one button to press next. */
export const PRIMARY = "border-accent-solid bg-accent text-on-accent hover:border-accent-solid hover:bg-[color-mix(in_srgb,rgb(var(--accent-solid))_88%,rgb(var(--fg)))]";

/** A button of these pages. */
export function Btn({ primary, className, type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  return <button type={type} className={cn(BTN, primary && PRIMARY, className)} {...props} />;
}
/** A link in the page's words that does something on the page. */
export function LinkBtn({ className, flat, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { /** Inside a sentence. */ flat?: boolean }) {
  return <button type="button" className={cn("text-left font-medium text-accent", !flat && "py-2.5", className)} {...props} />;
}
/** A framed part of a page. */
export function Box({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <section className={cn("rounded-[14px] border border-line bg-panel p-6 max-[860px]:p-[18px] [&+section]:mt-4", className)} {...props} />;
}
/** The heading in a Box. */
export function BoxTitle({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("mb-3.5 text-[17px] font-semibold", className)}>{children}</h2>;
}
/** The row of buttons at the end of a page. */
export const Buttons = ({ children, className }: { children: ReactNode; className?: string }) => <ButtonRow className={cn("mt-6 items-center gap-3", className)}>{children}</ButtonRow>;
/** A line to notice, on a soft ground; warn: amber. */
export function Note({ children, warn, className }: { children: ReactNode; warn?: boolean; className?: string }) {
  return <p className={cn("rounded-[12px] px-4 py-3.5 text-[15px]", warn ? "bg-warn-soft" : "bg-panel-2", className)}>{children}</p>;
}

/** What it can do, what it can't, what the test found: a tick or a cross, a line, and a line under it. `ok: null` is a test
 *  that could not be tried yet: neither a tick nor a cross. */
export function Rows({ rows, label }: { rows: readonly { ok: boolean | null; title: string; text?: string }[]; label: string }) {
  return (
    <ul aria-label={label || undefined}>
      {rows.map((r) => (
        <li key={r.title} className="grid grid-cols-[30px_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-line py-3.5 first:border-t-0 first:pt-0 last:pb-0">
          <span className={cn("row-span-2 grid size-[26px] place-items-center rounded-full", r.ok ? "bg-ok-soft text-ok" : r.ok === null ? "bg-panel-2 text-muted" : "bg-crit-soft text-crit")}>
            {r.ok ? <Check className="size-3.5" strokeWidth={2.6} aria-hidden /> : r.ok === null ? <Minus className="size-3.5" strokeWidth={2.6} aria-hidden />
              : <X className="size-3" strokeWidth={2.8} aria-hidden />}
            <span className="sr-only">{r.ok ? "Yes:" : r.ok === null ? "Not tried yet:" : "No:"}</span>
          </span>
          <b className="font-medium">{r.title}</b>
          {r.text && <p className="col-start-2 text-[15px] text-muted">{r.text}</p>}
        </li>
      ))}
    </ul>
  );
}

/** Things to do on AWS, in order. why: one sentence, right under the title. */
export const Todo = ({ rows }: { rows: readonly (readonly [title: string, line: string, why?: string])[] }) => (
  <PlainSteps steps={rows.map(([title, line, why]) => ({ title, why, line: withNumbers(line) }))} />
);

/** What the stack makes, one to a line: what it is, its cost, its name in AWS. */
export function MadeList({ rows }: { rows: readonly (readonly [what: string, name: string, cost: string])[] }) {
  return (
    <ul>
      {rows.map(([what, name, cost]) => (
        <li key={what} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 border-t border-line py-3 first:border-t-0 first:pt-0">
          <b className="font-medium">{what}</b>
          <span className="col-start-2 row-start-1 text-[15px] text-muted">{cost}</span>
          <span className="col-start-1 font-mono text-[14px] text-muted [overflow-wrap:anywhere]">{name}</span>
        </li>
      ))}
    </ul>
  );
}

/** An exact text with its Copy button. When the browser refuses, the text is left selected and the button says so. */
function CopyPart({ text }: { text: string }) {
  const { went, at, copy } = useCopy<HTMLPreElement>(text, { stays: true });
  return (
    <>
      <div><Btn primary onClick={() => void copy()}>{went === null ? C.copy : went === "copied" ? C.copied : C.selectIt}</Btn></div>
      <p role="status" className="sr-only">{went === "copied" ? C.copied : ""}</p>
      <pre ref={at} className={PRE}>{text}</pre>
    </>
  );
}

/** A message to somebody else and its button under it, as on the sign-in setup's page for who does not manage AWS: the same
 *  button and words. Where the browser refuses to copy, the text is left marked for the person to copy. */
const PRE = "mt-1.5 whitespace-pre-wrap rounded-[10px] bg-panel-2 px-3.5 py-3 font-mono text-[14px] leading-[1.6] [overflow-wrap:anywhere]";

/** Draws one part of a help dialog (Part in connect-words.ts). */
function part(one: Part, i: number) {
  if (one[0] === "rows") return <Rows key={i} label="" rows={one[1].map(([title, text]) => ({ ok: true, title, text }))} />;
  const [kind, text] = one;
  if (kind === "h2") return <h3 key={i} className="text-[17px] font-semibold">{text}</h3>;
  if (kind === "pre") return <pre key={i} className={PRE}>{text}</pre>;
  if (kind === "copy") return <div key={i} className="grid gap-[18px]"><CopyPart text={text} /></div>;
  if (kind === "b") return <b key={i} className="font-medium">{text}</b>;
  return <p key={i} className={cn(kind === "muted" && "text-muted")}><Rich text={text} strong="font-semibold" /></p>;
}

/** The help dialog: a card over the dimmed page with its title, Close, and what it says. Esc and a press beside it close it. */
export function HelpDialog({ help, onClose }: { help: Help | null; onClose: () => void }) {
  const focus = useDialogFocus();
  return (
    <Dialog.Root open={!!help} onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#16171a80]" />
        <Dialog.Content {...focus} aria-describedby={undefined} aria-modal="true"
          className="fixed left-1/2 top-1/2 z-50 max-h-[82vh] w-[min(680px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[14px] bg-panel text-[16px] leading-[1.5] text-fg shadow-[0_24px_70px_#0004]">
          <div className="sticky top-0 flex items-center justify-between gap-4 border-b border-line bg-panel px-6 py-[18px]">
            <Dialog.Title className="text-[17px] font-semibold">{help?.title}</Dialog.Title>
            <Dialog.Close asChild><Btn className="max-[480px]:flex-none">{C.close}</Btn></Dialog.Close>
          </div>
          <div className="grid gap-[18px] px-6 pb-[26px] pt-5">
            {help?.body.map((group, n) => (group.length === 1 ? part(group[0], n) : <div key={n}>{group.map(part)}</div>))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
