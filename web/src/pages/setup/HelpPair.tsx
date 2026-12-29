import { useEffect, useRef, useState, type MouseEvent } from "react";
import { HelpHead, HelpRound, HelpSteps } from "@/components/blocks/help-card";
import { Button } from "@/components/ui/button";
import { ButtonRow } from "@/components/ui/button-row";
import { useCopy } from "@/components/ui/copy-box";
import { Sheet } from "@/components/ui/sheet";
import { ASSISTANTS, HELP_WORDS as W, PAGES as OWN_PAGES, PARTS as OWN_PARTS, type HelpPage as OwnPage, type HelpPart } from "./help-texts";
import { BUDGET_PAGES, BUDGET_PARTS } from "./help-texts-budget";
import { HelpDrawing } from "./HelpDrawing";

// The help on the setup pages: "?" opens the steps, the star a prompt to paste into an AI assistant. The words are in help-texts.ts.

const PAGES = { ...OWN_PAGES, ...BUDGET_PAGES }, PARTS = { ...OWN_PARTS, ...BUDGET_PARTS };
/** The pages that have help, by key. */
export type HelpPage = OwnPage | keyof typeof BUDGET_PAGES;
const LINK = "self-start text-left text-accent";

/** The sign on the button for the prompt. */
const Star = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true">
    <path d="M11 4l1.8 5.2L18 11l-5.2 1.8L11 18l-1.8-5.2L4 11l5.2-1.8z" /><path d="M19 15v5M16.500 17.500h5" />
  </svg>
);

/** One part of the help: its drawing, its steps and the way to the next part. */
function Steps({ parts, n, go, ask }: { parts: readonly HelpPart[]; n: number; go: (n: number) => void; ask: () => void }) {
  const part = parts[n];
  return (
    <>
      {parts.length > 1 && <p className="text-caption text-muted">{W.part(n + 1, parts.length)}</p>}
      {part.drawing && <HelpDrawing drawing={part.drawing} />}
      <HelpSteps steps={part.steps} />
      <HelpHead head={W.see}>{part.see}</HelpHead>
      <HelpHead head={W.different}>{part.different}</HelpHead>
      {parts.length > 1 && (
        <ButtonRow>
          {n + 1 < parts.length && <Button variant="primary" onClick={() => go(n + 1)}>{W.next(parts[n + 1].title)}</Button>}
          {n > 0 && <Button onClick={() => go(n - 1)}>{W.back}</Button>}
        </ButtonRow>)}
      <button type="button" className={LINK} onClick={ask}>{W.stuck}</button>
    </>
  );
}

/** The whole prompt to read, with buttons that copy it. Nothing is sent. */
function Prompt({ task, prompt, steps }: { task: string; prompt: string; /** Back to the steps, where the card has them. */ steps?: () => void }) {
  const { went: how, at: shown, copy: take } = useCopy<HTMLPreElement>(prompt, { stays: true });
  /** The button that was pressed last, by its name. */
  const [by, setBy] = useState("");
  /** Which button copied last; "refused" when the browser allowed no copy. */
  const went = !how || !by ? null : how === "copied" ? by : "refused";
  const copy = async (name: string) => {
    const now = await take();
    setBy(name);
    return now === "copied";
  };
  // Copied first, opened after: a new tab in front can make the browser refuse the copy. Refused: the person copies by hand, and
  // the next press is a plain link.
  const open = (e: MouseEvent<HTMLAnchorElement>, name: string, href: string) => {
    if (went === "refused") return;
    e.preventDefault();
    void copy(name).then((ok) => { if (ok) window.open(href, "_blank", "noopener,noreferrer"); });
  };
  return (
    <>
      <p>{W.whole(task)}</p>
      <pre ref={shown} tabIndex={0} role="region" aria-label={W.ask}
        className="max-h-[300px] shrink-0 overflow-y-auto whitespace-pre-wrap rounded-[10px] bg-panel-2 px-3.5 py-3 font-mono text-[12.5px] leading-[1.5] [overflow-wrap:anywhere]">{prompt}</pre>
      <ButtonRow>
        <Button variant="primary" onClick={() => void copy(W.copy)}>{went === W.copy ? W.copied : W.copy}</Button>
        {ASSISTANTS.map(([name, href]) => (
          <Button key={name} asChild>
            <a href={href} target="_blank" rel="noopener noreferrer" onClick={(e) => open(e, name, href)}>{went === name ? W.pasteInto(name) : W.copyOpen(name)}</a>
          </Button>))}
      </ButtonRow>
      {/* Always there, so a screen reader says what changes in it. */}
      <p role="status" className={went === "refused" ? "text-caption text-warn" : "sr-only"}>
        {went === null ? "" : went === "refused" ? W.byHand : went === W.copy ? W.copied : W.pasteInto(went)}
      </p>
      <p className="text-caption text-muted">{W.safe}</p>
      {steps && <button type="button" className={LINK} onClick={steps}>{W.steps}</button>}
    </>
  );
}

type View = number | "ask" | null;

/** The card with the steps, or the prompt. view null: closed. */
function HelpCard({ page, view, setView }: { page: HelpPage; view: View; setView: (v: View) => void }) {
  const parts: readonly HelpPart[] = PAGES[page].parts.map((k) => PARTS[k]);
  const top = useRef<HTMLDivElement>(null);
  const before = useRef(view);
  // Another part in the open card: read from its start, by eye and by screen reader. The card itself sees to the first one.
  useEffect(() => {
    if (before.current !== null && view !== null && before.current !== view) top.current?.focus();
    before.current = view;
  }, [view]);
  const title = typeof view === "number" ? parts[view].title : W.ask;
  return (
    <Sheet open={view !== null} onOpenChange={(o) => { if (!o) setView(null); }} title={title} tall>
      <div ref={top} tabIndex={-1} role="group" aria-label={title} className="flex flex-col gap-3.5 outline-none">
        {view === "ask" ? <Prompt task={PAGES[page].task} prompt={PAGES[page].prompt} steps={() => setView(0)} />
          : view !== null && <Steps parts={parts} n={view} go={setView} ask={() => setView("ask")} />}
      </div>
    </Sheet>
  );
}

/** "?" and the star beside a page's title. It takes the page's key and nothing else, so nothing of the person's can reach a prompt. */
export function HelpPair({ page, show }: { page: HelpPage; /** A link in the page asks for one part: its place, and a number that goes up with each press. */ show?: { part: number; n: number } }) {
  const [view, setView] = useState<View>(null);
  useEffect(() => { if (show?.n) setView(show.part); }, [show?.n]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="ml-auto inline-flex shrink-0 gap-1.5">
      <HelpRound label={W.how} onClick={() => setView(0)}>?</HelpRound>
      <HelpRound label={W.ask} onClick={() => setView("ask")}><Star /></HelpRound>
      <HelpCard page={page} view={view} setView={setView} />
    </span>
  );
}

/** The star alone, for a page that has its steps on it. The prompt is a fixed text: whoever calls puts no value of the person's in it. */
export function AskStar({ task, prompt }: { task: string; prompt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="ml-auto inline-flex shrink-0">
      <HelpRound label={W.ask} onClick={() => setOpen(true)}><Star /></HelpRound>
      <Sheet open={open} onOpenChange={setOpen} title={W.ask} tall><div className="flex flex-col gap-3.5"><Prompt task={task} prompt={prompt} /></div></Sheet>
    </span>
  );
}

/** The same card, opened from words on the page. */
export function HelpLink({ page, className, children }: { page: HelpPage; className?: string; children: string }) {
  const [view, setView] = useState<View>(null);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setView(0)}>{children}</button>
      <HelpCard page={page} view={view} setView={setView} />
    </>
  );
}
