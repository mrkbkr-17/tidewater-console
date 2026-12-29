import { useRef, type RefObject } from "react";
import type { ToolView } from "@/lib/tool-page";
import { C } from "@/pages/first-run/connect-words";
import { AtTitle, Title } from "@/pages/setup/tools/parts";

// Two pages of one setup: AWS's link opens a second one, in AWS's window. The first, left waiting for AWS, then only says to carry on
// there, as Amazon S3's does (first-run/ConnectAws.tsx), wherever the setup has got to since, until it is refreshed. So it never looks
// stuck, and the connection is tested from one page. (Two tests at once: the server takes one at a time, and none once the tool is on.)

/** Whether AWS's answer arrived by another page while this one waited for it. own: this page's own last press may have brought it (useRun). */
export function useElsewhere(view: ToolView | undefined, own: RefObject<boolean>): boolean {
  const waits = useRef(false), there = useRef(false);
  // While drawing, not after: the page that comes next may test by itself as soon as it is on the screen.
  if (view && !there.current) {
    const s = view.state, on = view.page.on === true;
    if (s?.begun ? s.back || s.done || s.step > 5 || (on && !s.change) : on) {
      there.current = waits.current && !own.current;
      waits.current = own.current = false;
    } else waits.current = !!s?.begun && s.step === 5 && s.got;
  }
  return there.current;
}

/** Those words and nothing else: no button. */
export const Elsewhere = () =>
  <AtTitle><Title title={C.firstTab.title} lead={C.firstTab.lead} /><p className="max-w-[58ch] text-muted">{C.firstTab.closed}</p></AtTitle>;
