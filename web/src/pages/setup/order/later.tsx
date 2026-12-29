import { Link } from "react-router-dom";
import { keep, stored } from "@/lib/stored";
import { keepSetup, keptNow, LEFT_AT } from "@/pages/setup/kept";
import { LEFT, leaveSetup } from "@/pages/first-run/Nudge";
import { T } from "@/pages/setup/tools/words";
import { Button } from "@/components/ui/button";
import { useAround } from "@/pages/setup/aws/manage";

// "Finish later" on the pages that wait for AWS, or for somebody else. Nothing is sent: the setup file, its return key and the answers stay
// on the server as they are, and so does which page it was, for "Finish setup" on Home in any browser (setup/kept.ts).

/** The tools' part of the setup and nothing else: what is kept is never followed anywhere else. */
const PAGE = /^\/first-run(?:\?step=([A-Za-z0-9_-]{1,64})\/(?:aws-connect|turn-on)(?:#paste)?|#on)$/;

/** The page "Finish setup" opens for this tool: the one that was left, or the tool's own. */
export function leftAt(tool: string, step: string): string {
  const at = (keptNow() ? keptNow()!.left : stored(LEFT_AT)) ?? "", found = PAGE.exec(at);
  return found && (!found[1] || found[1] === tool) ? at : `/first-run?step=${encodeURIComponent(tool)}/${encodeURIComponent(step)}`;
}

/** ends: to "Tidewater is ready", which says what still waits. A tool that is added later leads Home. */
export function FinishLater({ at, ends }: { at: string; ends?: boolean }) {
  const first = !!useAround()?.first;
  return <div><Button asChild><Link {...(ends ?? first ? { to: "/first-run#on", state: { moved: true, later: true } } : { to: "/" + LEFT })} onClick={() => { leaveSetup(); if (!keepSetup({ left: at })) keep(LEFT_AT, at); }}>{T.later}</Link></Button></div>;
}
