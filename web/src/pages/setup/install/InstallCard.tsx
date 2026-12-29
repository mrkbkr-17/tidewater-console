import { createContext, useContext, type ReactNode } from "react";
import { Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { programName } from "@/lib/tool-program";
import { Acts } from "@/pages/sign-in/parts";
import { ComputerSaid, toldOf, ToolPill, useFromTitle, type useInstalling } from "./progress";
import { I } from "./words";

/** The card stands under the title of "Confirm on AWS", which each kind of tool draws itself: those pages leave a place for it, empty outside the first setup. */
const Under = createContext<ReactNode>(null);
/** Puts the card in that place. */
export const UnderTitle = Under.Provider;
/** The place itself. */
export const InstallPlace = () => <>{useContext(Under)}</>;

/** How far each chosen tool is, while the person goes on with the steps under it. go: from useInstalling, which outlives the page the card stands on.
 *  steps: AWS's steps are under it. without: leaves these tools out. */
export function InstallCard({ go, steps, busy, without }: { go: ReturnType<typeof useInstalling>; steps: boolean; busy: boolean; without: (ids: string[]) => void }) {
  const { now, not, left, kind, going, none, wrongs, pill, checked, refused, problem } = go, picks = now?.tools.filter((t) => go.picks.includes(t)) ?? [];   // as in the list they were picked from
  const { head, press } = useFromTitle(`${kind} ${not.length}`);   // the card's buttons go with these
  if (none || !now) return problem ? <Problem error={problem} /> : null;
  const C = I.card, all = picks.map((t) => t.name), missing = not.map((t) => t.name), hand = kind === "hand";
  const title = hand ? I.hand.title : kind === "done" ? C.done(all) : C.installing(all);
  const told = toldOf(title, picks, pill, wrongs);
  return (
    <Card><div className="flex flex-col gap-3">
      <h2 ref={head} tabIndex={-1} className="font-semibold outline-none">{title}</h2>
      <p role="status" className="sr-only">{hand && checked !== "yes" ? "" : told}</p>
      {hand && <><p className="text-muted">{C.hand}{steps && ` ${C.handGo}`}</p>
        <CopyBox text={I.hand.command(left.map((t) => t.package))} wrap />
        {checked === "yes" && <p role="alert">{I.hand.missing(left.map((t) => t.name))}</p>}
        <Acts><Button disabled={checked === "asking"} onClick={press(go.check)}>{I.hand.check}</Button></Acts></>}
      {(!hand || checked === "yes") && <ul className="flex flex-wrap gap-x-6 gap-y-2">{picks.map((t) => { const s = pill(t); return (
        <li key={t.id} className="flex items-center gap-2"><span className="font-medium">{programName(t.name)}</span>
          <ToolPill shown={s} tone={s === "failed" ? "warn" : undefined} /></li>); })}</ul>}
      {!hand && not.length > 0 ? <div className="flex flex-col gap-2 rounded-tile bg-warn-soft px-4 py-3">
        <b className="font-semibold">{I.failed.title(missing)}</b>
        {wrongs.map(({ line, names, said }) => <div key={line} className="flex flex-col gap-2">{wrongs.length > 1 && <b className="font-medium">{names.join(", ")}</b>}<p>{line}</p>{said && <ComputerSaid said={said} />}</div>)}
        {refused != null && <Problem error={refused} />}
        <Acts><Button disabled={going || busy} onClick={press(go.again)}>{I.failed.again}</Button>
          <Button disabled={busy} onClick={press(() => without(not.map((t) => t.id)))}>{I.failed.without(missing)}</Button></Acts></div>
        : kind === "installing" && steps && <p className="text-caption text-muted">{C.go}</p>}
      {problem != null && <Problem error={problem} />}
    </div></Card>
  );
}
