import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useCopy } from "@/components/ui/copy-box";
import { SubHead } from "@/components/ui/heading";
import { linkUrl } from "@/lib/plugins";
import { OpenPage, type AwsStep } from "@/pages/setup/aws/AwsSteps";
import { StepsCard, useAccounts } from "@/pages/setup/aws/ToolSteps";
import { promptOf } from "@/pages/setup/aws/tool-words";
import { AskStar } from "@/pages/setup/HelpPair";
import { useToast } from "@/shell/toast";

// Parts of the AWS sign-in screens, used on a files page and in Settings.

/** The look of a screen's title in the AWS sign-in, one for all its screens. */
export const TITLE = "text-[17px] font-semibold";
/** The look of a button that reads as a link, on the same screens. */
export const TEXT_LINK = "touch-44 text-[13px] font-medium text-accent hover:underline disabled:text-muted disabled:no-underline";

/** The code to compare, and AWS's page to allow it on: the shared steps (pages/setup/aws). files: whose files are opened, by tool; without it
 *  this only tries the address, in the account of the sign-in. */
export function AllowInAws({ code, link, busy, cancel, files, children }: { code: string; link?: string; busy: boolean; cancel: () => void; files?: string; children?: ReactNode }) {
  const url = linkUrl(link), at = useAccounts(files);
  const steps: AwsStep[] = [
    { title: "Look at this code", line: <span className="mt-2 block font-mono text-[30px] font-medium leading-none tracking-[.06em] [overflow-wrap:anywhere]" data-testid="aws-code">{code}</span> },
    { title: ALLOW, does: url && <OpenPage href={url} words={ALLOW} /> },
    { title: "Check that AWS shows the same code, then choose the Allow button", line: "Another code? Close that page and choose Cancel here." },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between gap-3">
        <div><SubHead className={TITLE}>Allow Tidewater in AWS</SubHead>
          <p className="mt-1 text-muted">You sign in as yourself.{files !== undefined && " Tidewater then shows the files you may see."}</p></div>
        <AskStar task="Allow Tidewater in AWS" prompt={promptOf("Allow Tidewater in AWS", "allow Tidewater to sign me in to AWS as myself, after I checked that both pages show the same code", steps.map((s) => String(s.title)))} />
      </div>
      <StepsCard whose={files !== undefined ? "managed" : "sign-in"} at={at ?? NOT_YET} label={files !== undefined ? "For the files in this AWS account" : undefined}
        line={files !== undefined ? "AWS’s page doesn’t show this number. It asks you to sign in as yourself." : undefined} steps={steps}
        undo={<span role="status">This page moves on by itself. Nothing is made in AWS.{children && <> {children}</>}</span>} />
      <div><Button disabled={busy} onClick={cancel}>Cancel</Button></div>
    </div>
  );
}
const ALLOW = "Open the page Allow access in AWS", NOT_YET = { managed: null, signIn: null };

/** Copies a message for somebody else. When the browser does not allow it, the message is shown and left selected. */
export function CopyMessage({ text, label, asLink }: { text: string; label: string; asLink?: boolean }) {
  const { went, at, copy } = useCopy<HTMLSpanElement>(text, { stays: true }), show = went === "selected", toast = useToast();
  const press = () => void copy().then((how) => { if (how === "copied") toast("Copied.", "ok"); });
  return (
    <>
      {asLink ? <button type="button" className={TEXT_LINK} onClick={press}>{label}</button> : <Button onClick={press}>{label}</Button>}
      <span ref={at} aria-hidden={!show} className={show ? "mt-2 block w-full select-all rounded-tile border border-line bg-panel px-3 py-2" : "sr-only"}>{text}</span>
    </>
  );
}
