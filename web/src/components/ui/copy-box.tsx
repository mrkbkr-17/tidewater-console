import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { copyText, type Copied } from "@/lib/copy";
import { cn } from "@/lib/utils";

const COPIED_MS = 2000;
/** Said when the browser allows no copy and the text was selected instead. */
export const BY_HAND = "The browser did not let the console copy. The text is selected: press Ctrl+C (Cmd+C on a Mac), or hold it and pick Copy.";

/** Copying a text: what came of the last press, and the press itself, which answers the same. `at` holds the text on the page, selected when the browser
 *  allows no copy. `stays`: what was said stays, for a button whose own words say it.
 *  `shown`: finds the text where it already stands on the page, in place of `at`. */
export function useCopy<E extends HTMLElement = HTMLElement>(text: string, { stays = false, shown }: { stays?: boolean; shown?: () => HTMLElement | null | undefined } = {}) {
  const [went, setWent] = useState<Copied | null>(null);
  const at = useRef<E>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const press = useRef(0);
  // Another text in the same place (the page was read again): what was said is about the old one.
  useEffect(() => {
    setWent(null);
    return () => { ++press.current; clearTimeout(timer.current); };
  }, [text]);
  const copy = async () => {
    const mine = ++press.current;
    clearTimeout(timer.current);
    const how = await copyText(text, shown?.() ?? at.current!);
    if (mine !== press.current) return how;
    setWent(how);
    if (how === "copied" && !stays) timer.current = setTimeout(() => setWent(null), COPIED_MS);
    return how;
  };
  return { went, at, copy };
}

/** The Copy button; it says Copied only once it is. */
export const CopyButton = ({ name, went, copy, className }: { name: string; went: Copied | null; copy: () => Promise<unknown>; className?: string }) => (
  <button type="button" onClick={() => void copy()} className={cn("no-print inline-flex shrink-0 items-center gap-1 text-caption text-accent", className)}
    aria-label={`Copy ${name}`}>
    {went === "copied" ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}{went === "copied" ? "Copied" : "Copy"}
  </button>
);

/** Always there, so a screen reader says what changes in it; the button's own name stays the same. */
export const CopySaid = ({ went, label }: { went: Copied | null; label?: string }) => (
  <p role="status" className={went === "selected" ? "no-print text-caption text-warn" : "sr-only"}>
    {went === "selected" ? BY_HAND : went === "copied" ? `Copied${label ? " " + label : ""}.` : ""}
  </p>
);

/** A whole button that copies a text which stands elsewhere on the page. `shown` finds it there; a text that stands nowhere is held unseen beside the
 *  button. `done`: once it is copied, such as a short message. When the browser allows no copy, the text is selected and a line says what to press. */
export function CopyTextButton({ text, label, shown, primary, done }: { text: string; label: string; shown?: () => HTMLElement | null | undefined; primary?: boolean; done?: () => void }) {
  const { went, at, copy } = useCopy(text, { stays: true, shown });
  return (
    <>
      <Button variant={primary ? "primary" : "default"} onClick={() => void copy().then((how) => { if (how === "copied") done?.(); })}>{label}</Button>
      <span ref={at} aria-hidden className="sr-only whitespace-pre-wrap">{shown ? "" : text}</span>
      {went === "selected" && <p role="status" className="basis-full text-caption text-warn">{BY_HAND}</p>}
    </>
  );
}

/**
 * A copy box: text in monospace with a Copy button (a command on the tools list, a plug-in fact with copy: true).
 * The text is shown and copied exactly, its spaces and line breaks kept; it scrolls sideways instead of wrapping, unless
 * `wrap`: then a long line wraps inside the box (a tool's fact in a pop-up card), and is copied unbroken.
 * The button says Copied only once it is; when the browser allows no copy, the text is selected and a line says so.
 */
export function CopyBox({ text, label, wrap }: { text: string; label?: string; wrap?: boolean }) {
  const { went, at, copy } = useCopy(text);
  const lines = /[\r\n]/.test(text);
  const flow = wrap ? "whitespace-pre-wrap [overflow-wrap:anywhere]" : "overflow-x-auto whitespace-pre";
  const shown = <code ref={at} className={lines ? undefined : `block min-w-0 flex-1 ${flow} font-mono text-[12.5px]`}>{text}</code>;
  return (
    <div className="relative flex min-w-0 flex-col gap-1">
      <div className={cn("flex gap-2 rounded-[10px] border border-line bg-[var(--bg)] px-3 py-2", lines ? "items-start" : "items-center")}
        data-testid="copy-box" dir="ltr">
        {lines ? <pre className={`m-0 min-w-0 flex-1 ${flow} font-mono text-[12.5px] leading-[1.55]`}>{shown}</pre> : shown}
        <CopyButton name={label || text} went={went} copy={copy} />
      </div>
      <CopySaid went={went} label={label} />
    </div>
  );
}
