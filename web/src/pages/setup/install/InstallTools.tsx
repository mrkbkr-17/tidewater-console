import { useEffect } from "react";
import { Loading, Problem } from "@/components/blocks/page-head";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CopyBox } from "@/components/ui/copy-box";
import { programName } from "@/lib/tool-program";
import { Acts, Labelled } from "@/pages/sign-in/parts";
import { Head } from "./parts";
import { ComputerSaid, toldOf, ToolPill, useFromTitle, useInstalling } from "./progress";
import { I } from "./words";

/** Installs the picked tools and shows how it goes. It starts by itself, as the choice was confirmed before, and only what is not installed yet.
 *  Closed and opened again, or with the console restarting in between, it shows how things stand. It never leads on by itself.
 *  onDone gets the ids that are installed: fewer after "Continue without", none when no other was picked, and at once when no tool was picked.
 *  alone: on a tool's own page, which goes on by itself once the tool answers: until then it is being installed, and no button leads on.
 *  lead: the line under the title while it is under way. onRefused: the server said no to a start.
 *  again: the title and the line once it is there, for a tool that was here before.
 *  awsSignIn: whether AWS sign-in is set up next (true) or the first tool is confirmed on AWS (false). next: the last button's words instead. */
export function InstallTools({ ids, onDone, awsSignIn, inAws, next, alone, lead: under, onRefused, again: before }: { ids: string[]; onDone: (ids: string[]) => void; alone?: boolean; lead?: string; onRefused?: (e: unknown) => void; awsSignIn?: boolean; /** Something is set up in AWS already. */ inAws?: boolean; next?: string; again?: { title: string; lead: string } }) {
  const go = useInstalling(ids, { alone, onRefused });
  const { now, picks, has, not, left: missingHere, kind, none, wrongs, pill, checked, refused, problem } = go;
  const { head, press } = useFromTitle(kind);
  useEffect(() => { if (none) onDone([]); }, [none]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (none) return null;
  if (!now) return problem ? <Problem error={problem} /> : <Loading />;

  const all = picks.map((t) => t.name), missing = not.map((t) => t.name), done = has.map((t) => t.id), left = missingHere.map((t) => t.name);
  const title = kind === "hand" ? I.hand.title : kind === "done" ? before?.title ?? I.done.title(all) : kind === "failed" ? I.failed.title(missing) : I.installing.title(all);
  const lead = kind === "hand" ? I.hand.lead : kind === "done" ? before?.lead ?? (inAws ? I.done.leadLater : I.done.lead) : kind === "failed" ? undefined : under ?? I.installing.lead;
  const again = press(go.again), check = press(go.check);
  const rows = (
    <ul className="flex flex-col">{picks.map((t) => { const s = pill(t); return (
      <li key={t.id} className="flex items-center gap-3 border-t border-line py-3 first:border-t-0 first:pt-0 last:pb-0"><b className="min-w-0 flex-1 font-semibold">{programName(t.name)}</b>
        <ToolPill shown={s} /></li>); })}</ul>
  );
  const told = kind === "hand" && checked !== "yes" ? "" : toldOf(title, picks, pill, kind === "failed" ? wrongs : []);
  return (
    <div className="flex flex-col gap-4">
      <Head title={title} lead={lead} at={head} />
      <p role="status" className="sr-only">{told}</p>
      {kind === "hand" ? <>
        <Labelled label={I.hand.label}><CopyBox text={I.hand.command(missingHere.map((t) => t.package))} wrap /></Labelled>
        {checked === "yes" && <><p role="alert">{I.hand.missing(left)}</p><Card>{rows}</Card></>}
      </> : (
        <Card>{rows}
          {kind === "failed" && wrongs.map(({ line, names, said }) => (
            <div key={line} className="mt-4 flex flex-col gap-2">{wrongs.length > 1 && <b className="font-semibold">{names.join(", ")}</b>}<p>{line}</p>{said && <ComputerSaid said={said} />}</div>))}
        </Card>
      )}
      {kind === "failed" && refused != null && <Problem error={refused} />}
      {problem != null && <Problem error={problem} />}
      {kind === "done" && <Acts><Button variant="primary" onClick={() => onDone(done)}>{next ?? (awsSignIn === undefined ? I.done.next : awsSignIn ? I.done.nextSignIn : I.done.nextAws(all[0]))}</Button></Acts>}
      {kind === "failed" && <Acts><Button variant="primary" onClick={again}>{I.failed.again}</Button>
        {!alone && <Button onClick={() => onDone(done)}>{I.failed.without(missing)}</Button>}</Acts>}
      {kind === "hand" && <Acts><Button variant="primary" disabled={checked === "asking"} onClick={check}>{I.hand.check}</Button>{!alone && <Button onClick={() => onDone(done)}>{I.failed.without(left)}</Button>}</Acts>}
    </div>
  );
}
