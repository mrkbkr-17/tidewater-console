import { Bug } from "lucide-react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Field, Full, inputClass } from "@/components/blocks/form-kit";
import { Button } from "@/components/ui/button";
import { CopySaid, useCopy } from "@/components/ui/copy-box";
import { OutLink } from "@/components/ui/out-link";
import { Sheet } from "@/components/ui/sheet";
import { BUG_LIST, BUGS_EMAIL, emailLink, issueLink, MAX, withoutPrivate, writeReport, type Details } from "@/lib/bug-report";
import { forgetDraft, handOver, keepDraft, keptDraft, useOnScreen } from "@/lib/drafts";
import { cn } from "@/lib/utils";

/** The button's name, everywhere it is. */
export const REPORT = "Report a bug";

/** The page that failed, when the report is about one. */
type Failed = Details["failed"];
/** How a button anywhere in the frame opens the card. */
const Opener = createContext<((failed?: Failed) => void) | null>(null);
/** Opens the card, or null outside the console's frame (the sign-in pages, the first setup). */
export const useReportBug = () => useContext(Opener);

/** What is kept while the card is closed, until the tab closes, someone else signs in, or Done. `from` is what the report was written from:
 *  as long as that is the same, the person's own changes to the report stay. */
interface Draft { what: string; want: string; title: string; report: string; took: string[]; from: string }
const EMPTY: Draft = { what: "", want: "", title: "", report: "", took: [], from: "" };
const KEY = "report-a-bug";

/** The card's pages: write it, check it, send it. */
type Step = "write" | "check" | "send";
const TITLES: Record<Step, string> = { write: REPORT, check: "Check your report", send: "Send it from your email" };
const LINK = "text-accent underline underline-offset-2";
const TEXT_BOX = "h-auto py-2 leading-normal";

/** Where the bugs known so far are listed. */
const BugList = () => <OutLink href={BUG_LIST} className={LINK}>See the bug reports on GitHub</OutLink>;

/** One press copies the title and the report. The text itself is out of sight: it is what the browser selects where it allows no copy. */
function CopyReport({ text }: { text: string }) {
  const { went, at, copy } = useCopy(text);
  return (
    <>
      <button type="button" onClick={() => void copy()} className={LINK}>{went === "copied" ? "Copied" : "Copy the report"}</button>
      <span ref={at} aria-hidden className="sr-only whitespace-pre-wrap">{text}</span>
      <CopySaid went={went} label="the report" />
    </>
  );
}

/** Around the console's frame: `useReportBug` opens the card from anywhere in it. `page` and `versions` are what the report says about where
 *  the person is: the menu's own names, never the address or a name of something in AWS. */
export function ReportBug({ page, versions, children }: Pick<Details, "page" | "versions"> & { children: ReactNode }) {
  const [step, setStep] = useState<Step | null>(null);
  const [draft, setDraft] = useState(EMPTY);
  const [failed, setFailed] = useState<Failed>();
  const [missing, setMissing] = useState(false);
  const what = useRef<HTMLTextAreaElement>(null);
  useOnScreen(step && draft.what ? KEY : null);   // the browser then asks before a reload

  const open = useCallback((why?: Failed) => {
    setDraft(keptDraft<Draft>(KEY) ?? EMPTY);
    setFailed(why);
    setMissing(false);
    setStep("write");
  }, []);
  const change = (part: Partial<Draft>) => {
    const now = { ...draft, ...part };
    setDraft(now);
    keepDraft(KEY, now);
  };
  const check = () => {
    if (!draft.what.trim()) { setMissing(true); what.current?.focus(); return; }
    const from = JSON.stringify([draft.what, draft.want, page, failed]);
    if (from !== draft.from) change({ ...writeReport(draft, { page, versions, failed }, navigator.userAgent), from });
    setStep("check");
  };
  const done = () => { forgetDraft(KEY); setStep(null); };

  // What someone types into the report itself is looked through as well: on leaving a box, so that they see it, and in all that is sent.
  const clean = () => {
    const took = new Set(draft.took), title = withoutPrivate(draft.title, took), report = withoutPrivate(draft.report, took);
    if (title !== draft.title || report !== draft.report) change({ title, report, took: [...took] });
  };
  const title = withoutPrivate(draft.title), report = withoutPrivate(draft.report);
  const email = emailLink(title, report), whole = `${title}\n\n${report}`;
  // After the press, not in it: the link must still be on the page when the browser follows it.
  const opened = () => { handOver(); setTimeout(() => setStep("send")); };
  const close = <Button onClick={() => setStep(null)}>Cancel</Button>;
  const buttons: Record<Step, ReactNode> = {
    write: <><Button variant="primary" onClick={check}>Check the report</Button>{close}</>,
    check: <><Button variant="primary" asChild><a href={email} onClick={opened}>Open my email</a></Button><Button onClick={() => setStep("write")}>Back</Button></>,
    send: <><Button variant="primary" onClick={done}>Done</Button><Button asChild><a href={email} onClick={handOver}>Open my email again</a></Button></>,
  };
  return (
    <Opener.Provider value={open}>
      {children}
      <Sheet open={!!step} onOpenChange={(o) => { if (!o) setStep(null); }} title={TITLES[step ?? "write"]} tall whole
        footer={step && <div className="flex flex-wrap items-center gap-2">{buttons[step]}</div>}>
        <div className="flex flex-col gap-4">
          {step === "write" && <>
            <p>Tell the people who make Tidewater what went wrong. You check the whole report before you send it.</p>
            <p>Someone may have reported it already. <BugList /></p>
            <Field id="bug-what" label="What went wrong?" error={missing ? "Write what went wrong first." : undefined}>
              <textarea id="bug-what" ref={what} data-initial-focus rows={4} maxLength={MAX.what} value={draft.what}
                aria-invalid={missing || undefined} aria-describedby={missing ? "bug-what-err" : undefined}
                onChange={(e) => { change({ what: e.target.value }); setMissing(false); }} className={cn(inputClass(missing), TEXT_BOX)} />
              <Full value={draft.what} max={MAX.what} />
            </Field>
            <Field id="bug-want" label="What did you expect?" mark="optional">
              <textarea id="bug-want" rows={2} maxLength={MAX.want} value={draft.want} onChange={(e) => change({ want: e.target.value })} className={cn(inputClass(false), TEXT_BOX)} />
              <Full value={draft.want} max={MAX.want} />
            </Field>
          </>}
          {step === "check" && <>
            <p>This is the whole report. You can change or delete anything. Take out any names of people, buckets or files that you don’t want to share.</p>
            {draft.took.length > 0 && <p role="status" className="rounded-control border border-warn px-3 py-2">Tidewater took this out of your text: {draft.took.join(", ")}.</p>}
            <Field id="bug-title" label="Title">
              <input id="bug-title" maxLength={MAX.title} value={draft.title} onChange={(e) => change({ title: e.target.value })} onBlur={clean} className={inputClass(false)} />
            </Field>
            <Field id="bug-report" label="Report">
              <textarea id="bug-report" rows={12} maxLength={MAX.report} value={draft.report} onChange={(e) => change({ report: e.target.value })} onBlur={clean} className={cn(inputClass(false), TEXT_BOX)} />
              <Full value={draft.report} max={MAX.report} />
            </Field>
            <p className="rounded-control bg-panel-2 px-3 py-2">Next, your email opens with this report filled in. Press <b>Send</b> there. We read every report and add the bug to our list on GitHub, without your name or email address.</p>
            <div><CopyReport text={whole} /></div>
          </>}
          {step === "send" && <>
            <p>Your report is in a new email to <b>{BUGS_EMAIL}</b>. It isn’t sent until you press <b>Send</b> there.</p>
            <p>You can follow it on GitHub. A new report can take a day or two to appear. <BugList /></p>
            <div className="flex flex-col gap-1.5 rounded-control bg-panel-2 px-3 py-2">
              <b>Did no email open, or is the report missing?</b>
              <div><CopyReport text={whole} /> and send it to {BUGS_EMAIL} yourself.</div>
              <p>Or <OutLink href={issueLink(title, report)} className={LINK}>report it on GitHub</OutLink>. The report is filled in there too. You need a free GitHub account, and everyone can read the report.</p>
            </div>
          </>}
        </div>
      </Sheet>
    </Opener.Provider>
  );
}

/** On a phone, where the menu is a bar of tabs: the same button in the top bar, only its picture. */
export function ReportBugIcon() {
  const report = useReportBug();
  return report && (
    <button type="button" onClick={() => report()} aria-haspopup="dialog" aria-label={REPORT} title={REPORT}
      className="touch-44 grid size-[34px] shrink-0 place-items-center rounded-control text-muted hover:bg-panel-2 hover:text-fg md:hidden">
      <Bug className="size-4" strokeWidth={1.5} aria-hidden />
    </button>
  );
}
